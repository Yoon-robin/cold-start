import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CAR } from '../sim/car.ts';
import { clamp, lerp, noise1, noise2, smoothstep } from '../sim/random.ts';

// 뒤따르는 차의 전조등을 똑바로 받는 면이라 실제 색보다 어둡게 둬야 꼬리등이 묻히지 않아요.
const PAINT = 0x1c364d, GLASS = 0x0c0f13, SKY = 0x1d242c, PLASTIC = 0x16181b, RUBBER = 0x0e0f11, STEEL = 0x6d747b, SNOW = 0xb8c3cc, SALT = 0x6c747c, PLATE = 0x3f5a48, CHALK = 0x9aa39c;
/** 뒤 판과 범퍼 끝의 자리(m). 앞이 -z예요. */
const BACK = 2.12, BUMPER = 2.2;
type Point = readonly [number, number, number];
type Hue = number | ((x: number, y: number, z: number) => THREE.Color);

// 같은 면의 이웃끼리만 법선을 나눠야 모서리에서 반사광이 꺾여요.
function grid(cols: number, rows: number, point: (u: number, v: number) => Point, flip = false): THREE.BufferGeometry {
  const count = (cols + 1) * (rows + 1), xyz = new Float32Array(count * 3), uv = new Float32Array(count * 2);
  const indices = new Uint16Array(cols * rows * 6);
  let next = 0;
  for (let j = 0; j <= rows; j++) for (let i = 0; i <= cols; i++) {
    const k = j * (cols + 1) + i;
    xyz.set(point(i / cols, j / rows), k * 3);
    uv[k * 2] = i / cols;
    uv[k * 2 + 1] = j / rows;
    if (i && j) {
      const a = k - cols - 2, b = a + 1, d = k - 1;
      indices[next++] = a;
      indices[next++] = flip ? d : b;
      indices[next++] = flip ? b : d;
      indices[next++] = b;
      indices[next++] = flip ? d : k;
      indices[next++] = flip ? k : d;
    }
  }
  const g = new THREE.BufferGeometry().setIndex(new THREE.BufferAttribute(indices, 1)).setAttribute('position', new THREE.BufferAttribute(xyz, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  // 격자의 대각선 방향이 차체에 사선으로 비치지 않도록 두 축의 접선으로 법선을 구해요.
  const normals = new Float32Array(xyz.length), across = new THREE.Vector3(), up = new THREE.Vector3(), p = new THREE.Vector3();
  for (let j = 0; j <= rows; j++) for (let i = 0; i <= cols; i++) {
    const k = j * (cols + 1) + i, left = k - Number(i > 0), right = k + Number(i < cols);
    const below = j ? k - cols - 1 : k, above = j < rows ? k + cols + 1 : k;
    across.fromArray(xyz, 3 * right).sub(p.fromArray(xyz, 3 * left));
    up.fromArray(xyz, 3 * above).sub(p.fromArray(xyz, 3 * below));
    // 회전체의 꼭짓점에서는 한 줄 안쪽의 접선을 써요.
    if (!across.lengthSq()) {
      const step = j ? -cols - 1 : cols + 1;
      across.fromArray(xyz, 3 * (right + step)).sub(p.fromArray(xyz, 3 * (left + step)));
    }
    (flip ? up.cross(across) : across.cross(up)).normalize().toArray(normals, 3 * k);
  }
  return g.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
}

/** 색을 입히고, 한 덩어리로 합칠 수 있게 속성을 맞춰요. */
function tint(g: THREE.BufferGeometry, hue: Hue, gloss = hue === PAINT ? 1 : hue === STEEL ? .55 : 0): THREE.BufferGeometry {
  const at = g.getAttribute('position'), color = new Float32Array(at.count * 3);
  if (typeof hue === 'number') {
    const flat = new THREE.Color(hue);
    for (let i = 0; i < at.count; i++) flat.toArray(color, i * 3);
  } else {
    for (let i = 0; i < at.count; i++) hue(at.getX(i), at.getY(i), at.getZ(i)).toArray(color, i * 3);
  }
  if (!g.hasAttribute('uv')) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(at.count * 2), 2));
  g.setAttribute('gloss', new THREE.BufferAttribute(new Float32Array(at.count).fill(gloss), 1));
  return g.setAttribute('color', new THREE.BufferAttribute(color, 3));
}

const mix = (from: number, to: number, t: number) => new THREE.Color(from).lerp(new THREE.Color(to), t);
/** 바퀴가 튀긴 눈과 염화칼슘이 아래쪽과 뒤쪽부터 말라붙어요. */
const paint = new THREE.Color(PAINT), salt = new THREE.Color(SALT);
function grimy(x: number, y: number, z: number) {
  if (y >= .54) return paint;
  const spray = smoothstep(.54, .21, y) * lerp(.05, .12, smoothstep(.5, 2.1, z));
  return paint.clone().lerp(salt, spray * (.55 + .45 * noise2(x * 3.1 + z * 2.3, y * 6, 21)));
}

const box = (w: number, h: number, l: number, x: number, y: number, z: number, hue: Hue) => tint(new THREE.BoxGeometry(w, h, l).translate(x, y, z), hue);
const pair = (build: (side: number) => THREE.BufferGeometry[]) => [-1, 1].flatMap(build);

function drift(w: number, from: number, to: number, h: number, roof: boolean): THREE.BufferGeometry {
  const seed = roof ? 3 : 7;
  // 끝으로 갈수록 점을 촘촘히 둬야 얇게 녹은 자락도 둥글게 말려요.
  const g = grid(26, 14, (u, v) => {
    const a = -Math.cos(Math.PI * u), b = -Math.cos(Math.PI * v), edge = Math.max(Math.abs(a), Math.abs(b));
    const x = a * (w + .036 * noise1(b * 6 + a, seed) - .065 * b ** 6 + .012 * noise1(b * 27, seed));
    const z = lerp(from, to, .5 + .5 * b) + .034 * noise1(a * 7 + b, seed) + .012 * noise1(a * 31, seed);
    const base = roof ? belt(1, z) + (.043 + .023 * (1 - b * b)) * (1 - (x / post(1, z)) ** 2) : crown(x, z);
    const lump = .73 + .36 * noise2(a * 3, b * 3, seed) + .18 * noise2(a * 11, b * 9, seed);
    return [x, base - .005 + h * lump * (1 - edge ** 6) ** .76, z];
  }, true);
  return tint(g, (x, y, z) => mix(0x788594, SNOW, .65 + .28 * noise2(x * 9 + y, z * 7, seed)), -.1);
}

/** 번호판 숫자의 획. 칸은 가로 4, 세로 7이에요. */
const DIGITS: readonly number[][] = [
  [0, 1, 0, 6, 1, 7, 3, 7, 4, 6, 4, 1, 3, 0, 1, 0, 0, 1],
  [.6, 5.6, 2, 7, 2, 0],
  [0, 6, 1, 7, 3, 7, 4, 6, 4, 5, 0, .3, 4, .3],
  [0, 6.5, 1, 7, 3, 7, 4, 6, 4, 4.5, 2, 3.7, 4, 3, 4, 1, 3, 0, 1, 0, 0, .6],
  [3, 0, 3, 7, -.3, 2, 4.2, 2],
  [4, 7, .4, 7, 0, 3.8, 1, 4.3, 3, 4.3, 4, 3.3, 4, 1, 3, 0, 1, 0, 0, .7],
  [3.7, 6.6, 3, 7, 1, 7, 0, 5.5, 0, 1, 1, 0, 3, 0, 4, 1, 4, 3, 3, 4, 1, 4, 0, 3],
  [0, 7, 4, 7, 1, 0],
  [1, 3.7, 0, 4.7, 0, 6, 1, 7, 3, 7, 4, 6, 4, 4.7, 3, 3.7, 1, 3.7, 0, 2.7, 0, 1, 1, 0, 3, 0, 4, 1, 4, 2.7, 3, 3.7],
  [.3, .4, 1, 0, 3, 0, 4, 1.5, 4, 6, 3, 7, 1, 7, 0, 6, 0, 4, 1, 3, 3, 3, 4, 4],
];
/** 내 차의 번호 */
export const MY_NUMBER = '3402';

// 번호판은 앞뒤에 같은 글자를 써요. 가는 획마다 상자를 만들면 차 한 대에 수백 면이 더 들어요.
function plate(front: boolean, number: string): THREE.BufferGeometry {
  const xyz: number[] = [], indices: number[] = [];
  const z = front ? -2.22 : BACK + .017, y = front ? .4 : .685, side = front ? -1 : 1;
  const stroke = (x: number, h: number, scale: number, path: number[]) => {
    for (let i = 2; i < path.length; i += 2) {
      const a = path[i - 2], b = path[i - 1], c = path[i], d = path[i + 1];
      const length = Math.hypot(c - a, d - b), dx = (c - a) * .54 / length, dy = (d - b) * .54 / length;
      const k = xyz.length / 3;
      for (const [u, v] of [[a - dx, b - dy], [c + dx, d + dy]]) {
        for (const sign of [-1, 1]) xyz.push(side * (x + scale * (u - sign * dy)), y + h + scale * (v + sign * dx), z);
      }
      indices.push(k, k + 2, k + 1, k + 1, k + 2, k + 3);
    }
  };
  stroke(-.024, .031, .0044, DIGITS[2]);
  stroke(.009, .031, .0044, DIGITS[7]);
  stroke(-.138, -.044, .007, [0, 5, 3, 5, 2.8, 2, 0, 0]);
  stroke(-.138, -.044, .007, [5, 6, 5, -1]);
  stroke(-.138, -.044, .007, [5, 2, 6.5, 2]);
  for (const [i, x] of [-.058, -.002, .051, .106].entries()) stroke(x, -.051, .009, DIGITS[Number(number[i])]);
  stroke(0, 0, .002, [-85, -33, 85, -33, 85, 33, -85, 33, -85, -33]);
  const g = new THREE.BufferGeometry().setIndex(indices).setAttribute('position', new THREE.Float32BufferAttribute(xyz, 3));
  g.computeVertexNormals();
  return tint(g, CHALK);
}

const plates = new Map<string, THREE.BufferGeometry>();
/** 앞뒤 번호판의 글자. 같은 번호는 하나를 함께 써요. */
export function buildPlates(number: string): THREE.BufferGeometry {
  const made = plates.get(number) ?? mergeGeometries([plate(true, number), plate(false, number)]);
  plates.set(number, made);
  return made;
}

const AXLES = [-CAR.front, CAR.rear];
const FLOOR = .205, GAP = .37;
const height = (z: number) => .911 + .016 * z - .13 * Math.max(0, -z - .95) ** 2 - .025 * smoothstep(1.72, BACK, z) - .025 * smoothstep(2.07, BACK, z);
const width = (z: number) => CAR.halfWidth - .012 * (z / 2) ** 2 - .058 * smoothstep(1.78, BACK, Math.abs(z));
const flank = (y: number, z: number) => {
  const arch = Math.hypot(z - (z < 0 ? -CAR.front : CAR.rear), Math.max(0, y - .332) * 1.065);
  return width(z) - .056 * ((y - .57) / .43) ** 2 + .023 * smoothstep(.49, .35, arch);
};
const crown = (x: number, z: number) => {
  const t = Math.abs(x) / (width(z) - .085);
  const rib = (t - .61 + .12 * (z + 1)) * 9;
  return height(z) + .045 * (1 - t * t) + .017 * Math.exp(-rib * rib) * smoothstep(-.92, -1.25, z);
};

/** 바퀴집 둘레를 나눈 수. 적으면 다시 보기에서 둘레가 각져 보여요. */
const ARCH = 24;

// 개구부를 따라 단면의 시작 높이를 바꿔요. 바퀴 뒤까지 판이 남으면 조향할 때 타이어를 잘라요.
function buildBody(): THREE.BufferGeometry[] {
  const sections: Point[][] = [], parts: THREE.BufferGeometry[] = [];
  const section = (z: number, bottom = FLOOR) => {
    const w = width(z), h = height(z), crease = h - .105;
    const row: Point[] = [0, .07, .25, .54, .78, 1].map(t => {
      const y = lerp(bottom, crease, t);
      return [t === 1 ? w - .012 : flank(y, z), y, z];
    });
    row.push([w - .006, h - .089, z], [w - .007, h - .078, z], [w - .031, h - .024, z], [w - .058, h - .006, z], [w - .085, h, z]);
    sections.push(row);
  };
  section(-BACK, .31);
  section(-2.065, .27);
  section(-1.93, .24);
  section(-1.72, .22);
  section(-1.649, .209);
  for (const axle of AXLES) {
    if (axle > 0) for (const z of [-.794, -.705, -.4, .12, .46, .82, .934]) section(z);
    const start = sections.length;
    section(axle - GAP);
    for (let i = 0; i <= ARCH; i++) {
      const angle = Math.PI * i / ARCH;
      section(axle - .362 * Math.cos(angle), .337 + .34 * Math.sin(angle));
    }
    section(axle + GAP);
    for (const side of [-1, 1]) {
      const arch = (u: number, v: number): Point => {
        const [x, y, z] = sections[start + Math.round(u * (ARCH + 2))][0];
        const h = y + v * (y - .33) * .071, at = z + v * (z - axle) * .068;
        const bulge = v === .5 ? .006 : 0;
        return [side * (v ? flank(h, at) + bulge : x), h, at];
      };
      parts.push(tint(grid(ARCH + 2, 2, arch, side > 0), PAINT, 1.23));
      parts.push(tint(grid(ARCH + 2, 2, (u, v) => {
        const [x, y, z] = arch(u, 0);
        const t = 1 - .051 * v;
        return [x - side * .032 * v * v, .33 + (y - .33) * t, axle + (z - axle) * t];
      }, side < 0), 0x101219, .135));
      parts.push(tint(grid(ARCH + 2, 1, (u, v) => {
        const [x, y, z] = arch(u, 0);
        return [lerp(side * .56, x - side * .032, v), .33 + (y - .33) * .949, axle + (z - axle) * .949];
      }, side > 0), 0x0a0b0e));
    }
  }
  section(1.788, .22);
  section(1.86, .235);
  section(1.98, .26);
  section(2.07, .29);
  section(2.099, .301);
  section(BACK, .31);
  const count = sections.length - 1;
  for (const side of [-1, 1]) {
    parts.push(tint(grid(count, 10, (u, v) => {
      const [x, y, z] = sections[Math.round(u * count)][Math.round(v * 10)];
      return [side * x, y, z];
    }, side > 0), grimy, 1.15));
    const end = side < 0 ? sections[0] : sections[count];
    parts.push(tint(grid(1, 10, (u, v) => {
      const [x, y, z] = end[Math.round(v * 10)];
      return [(2 * u - 1) * x, y, z];
    }, side < 0), grimy, .8));
    const z = side * BACK;
    parts.push(tint(grid(16, 1, (u, v) => {
      const x = (u * 2 - 1) * (width(z) - .085);
      return [x, lerp(height(z) - .001, crown(x, z), v), z];
    }, side < 0), PAINT));
  }
  const deck = [-BACK, -2.065, -1.93, -1.73, -1.46, -1.22, -1, -.82, 0, .85, 1.29, 1.52, 1.73, 1.88, 1.98, 2.07, 2.099, BACK];
  parts.push(tint(grid(16, deck.length - 1, (u, v) => {
    const z = deck[Math.round(v * (deck.length - 1))], x = (2 * u - 1) * (width(z) - .085);
    return [x, crown(x, z), z];
  }, true), PAINT));
  parts.push(box(1.18, .49, 4.02, 0, .42, 0, 0x08090a));
  return parts;
}

const roofEnd = (end: number, v: number) => end < 0 ? lerp(-1.075, -.29, v) - .076 * Math.sin(Math.PI * v)
  : lerp(1.545, .905, v) + .066 * Math.sin(Math.PI * v);
const post = (v: number, z: number) => .785 - .153 * v + .024 * Math.sin(v * Math.PI) - .014 * (z - .2) ** 2;
const belt = (v: number, z: number) => lerp(.875 + .016 * z, 1.355 - .068 * (z - .31) ** 2, v);

type Surface = (u: number, v: number) => Point;

function buildCabin(parts: THREE.BufferGeometry[], panes: THREE.BufferGeometry[]) {
  // 창틀과 유리는 같은 경계점을 써요. 앞차는 유리까지 닫힌 한 덩어리로 그려요.
  function pane(n: number, flip: boolean, outside: Surface, seal: Surface, glass: Surface) {
    const band = (a: Surface, b: Surface, hue: number) => {
      for (const edge of [0, 1]) {
        for (const across of [true, false]) {
          parts.push(tint(grid(across ? n : 6, 1, (u, v) =>
            (v ? b : a)(across ? u : edge, across ? edge : u), flip !== (across ? edge === 1 : edge === 0)), hue));
        }
      }
    };
    band(outside, seal, PAINT);
    band(seal, glass, RUBBER);
    panes.push(tint(grid(n, 6, glass, flip), GLASS, 1.33));
  }
  for (const side of [-1, 1]) {
    const window = (v: number, z: number, lift: number): Point => [side * (post(v, z) + lift), belt(v, z), z];
    for (const front of [true, false]) {
      const face = (inset: number, pad: number, lift: number): Surface => (u, t) => {
        const v = lerp(inset, 1 - inset * .57, t), mid = .147 + .075 * v;
        const corner = pad * (.63 * t ** 12 + .23 * (1 - t) ** 12);
        const left = front ? roofEnd(-1, v) + pad + corner : mid + pad * .43;
        const right = front ? mid - pad * .43 : roofEnd(1, v) - 2.25 * pad - corner;
        return window(v, lerp(left, right, u), lift + .017 * Math.sin(Math.PI * u) * Math.sin(Math.PI * t));
      };
      pane(5, side > 0, face(0, 0, 0), face(.084, .069, .004), face(.111, .087, -.005));
    }
    parts.push(tint(grid(12, 2, (u, v) => {
      const z = lerp(roofEnd(-1, 1), roofEnd(1, 1), u);
      return [side * (post(1, z) + .01 - .024 * v * v), belt(1, z) - .012 + .017 * Math.sin(v * 1.72), z];
    }, side > 0), PAINT, 1.23));
    parts.push(tint(grid(12, 1, (u, v) => window(.082 + v * .014, lerp(-.925, 1.326, u), .009), side > 0), STEEL));
    parts.push(tint(grid(1, 6, (u, v) => window(.106 + .831 * v, 1.025 - .296 * v + .016 * u, .006 + .014 * Math.sin(Math.PI * v)), side > 0), PLASTIC));

    const screen = (u: number, v: number, lift: number): Point => {
      const z = roofEnd(side, v), bow = 1 - u * u;
      return [post(v, z) * u, belt(v, z) + bow * (.043 + .019 * (1 - v)) + lift,
        z + side * (bow * (.022 + .083 * (1 - v)) + lift)];
    };
    const face = (pad: number, lift: number): Surface => (u, v) =>
      screen((2 * u - 1) * (1 - pad * (1 + .64 * (2 * v - 1) ** 10)), lerp(pad * 1.18, 1 - pad * .48, v), lift);
    pane(10, side < 0, face(0, 0), face(.045, .004), face(.069, 0));
    if (side < 0) {
      for (const offset of [-.43, .38]) {
        parts.push(tint(grid(8, 1, (u, v) => screen(offset + (u - .5) * .76, .133 + .043 * u + .016 * v, .005), true), PLASTIC));
        parts.push(tint(grid(5, 1, (u, v) => screen(offset - .33 * (1 - u), .059 + .095 * u + .013 * v, .009), true), RUBBER));
      }
    }
  }
  parts.push(tint(grid(10, 5, (u, v) => {
    const t = u * 2 - 1, bow = 1 - t * t;
    const z = lerp(-.29 - .022 * bow, .905 + .022 * bow, v);
    return [t * post(1, z), belt(1, z) + bow * (.043 + .023 * Math.sin(Math.PI * v)), z];
  }, true), PAINT));
}

function buildInterior() {
  const cloth = 0x35363a;
  const parts = [
    box(1.34, .07, 2.06, 0, .936, .15, 0x101215),
    box(1.28, .085, .31, 0, .967, -.73, PLASTIC),
    box(.219, .051, .026, 0, 1.243, -.405, PLASTIC),
    box(.019, .071, .021, 0, 1.272, -.397, RUBBER),
    tint(new THREE.TorusGeometry(.169, .017, 5, 24).rotateX(-.43).translate(-.347, .972, -.404), 0x262627, .16),
    box(.289, .07, .056, -.347, .987, -.414, PLASTIC),
  ];
  for (const side of [-1, 1]) for (const rear of [true, false]) {
    const x = side * .353, z = rear ? .923 : .075, y = rear ? 1.112 : 1.157;
    const cushion = (w: number, h: number, d: number, at: number, offset: number) =>
      tint(grid(12, 6, (u, v) => {
        const a = u * Math.PI * 2, b = [-1, -.94, -.68, 0, .68, .94, 1][v * 6];
        const r = [0, .79, .96, 1, .96, .79, 0][v * 6];
        const round = (k: number) => Math.sign(k) * Math.sqrt(Math.abs(k));
        return [x + w * r * round(Math.cos(a)), at + b * h, z + offset + b * h * .22 + d * r * round(Math.sin(a))];
      }, true), cloth);
    parts.push(cushion(.235, .162, .098, y - .25, -.047), cushion(.131, .073, .067, y, 0));
    for (const dx of [-.066, .066]) parts.push(box(.009, .053, .009, x + dx, y - .09, z - .015, 0x4c4f52));
  }
  return parts;
}

/** 운전석에 앉은 사람. 창 너머로 어둡게 비치기만 해서 머리와 몸, 핸들을 쥔 팔이면 돼요. */
export function buildDriver(): THREE.BufferGeometry {
  const coat = 0x15191f, x = -.347;
  const lump = (w: number, h: number, l: number, y: number, z: number, hue: Hue) => tint(new THREE.SphereGeometry(1, 14, 10).scale(w, h, l).translate(x, y, z), hue);
  const arm = (side: number, from: Point, to: Point) => {
    const a = new THREE.Vector3(...from), b = new THREE.Vector3(...to), turn = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
    return tint(new THREE.CylinderGeometry(.034, .05, a.distanceTo(b), 7).applyQuaternion(turn).translate(x + side * (a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2), coat);
  };
  return mergeGeometries([
    // 얼굴은 앞쪽 아래, 나머지는 머리카락이에요.
    lump(.077, .115, .097, 1.17, -.075, (_x, y, z) => mix(0x0c0b0b, 0x59402f, smoothstep(-.09, -.12, z) * smoothstep(1.24, 1.2, y))),
    lump(.05, .08, .055, 1.06, -.05, 0x3a2a20), lump(.205, .1, .115, .985, -.02, coat), lump(.17, .24, .12, .83, 0, coat),
    ...[-1, 1].flatMap((side) => [arm(side, [.175, .98, -.03], [.205, .87, -.21]), arm(side, [.205, .87, -.21], [.15, .985, -.39])]),
  ]);
}

function buildDoors(side: number): THREE.BufferGeometry[] {
  const parts: THREE.BufferGeometry[] = [];
  const strip = (from: number, to: number, y: number, h: number, lift: number, hue: Hue) =>
    tint(grid(4, 1, (u, v) => {
      const z = lerp(from, to, u), at = y + .012 * z + v * h;
      return [side * (flank(at, z) + lift), at, z];
    }, side > 0), hue);
  parts.push(strip(-.855, .986, .49, .058, .011, 0x1e2125), strip(-.855, .986, .541, .007, .013, 0x595b5e));
  parts.push(strip(-.85, .988, .236, .041, .009, PLASTIC), strip(-.85, .988, .28, .009, .009, STEEL));
  parts.push(tint(grid(36, 2, (u, v) => {
    const z = lerp(-.84, .98, u), chunk = noise1(28 * u, 4) + .53 * noise1(9 * u, 11);
    const y = .211 + .012 * z + v * (.017 + .011 * chunk + .018 * (2 * u - 1) ** 6);
    return [side * (flank(y, z) + .009 + (.009 + .008 * chunk) * Math.sin(Math.PI * v)), y, z];
  }, side > 0), (_x, y, z) => mix(0x343840, 0xabb4bc, .43 + .36 * noise2(y * 38, z * 14, 7))));
  for (const door of [-1, 0, 1]) {
    const seam = grid(3, 20, (u, t) => {
      const v = 1 - (1 - t) ** 1.42;
      const z = (door < 0 ? -.743 + .027 * (v - .46) ** 2 * 5 : door === 0 ? .132 + .022 * v :
        .911 + .29 * smoothstep(.47, .94, v)) + (u - .5) * .008;
      const h = height(z), y = lerp(.274 + .012 * z, h, v);
      const inset = Math.max(.006, .042 + .45 * (y - h), .067 + 1.5 * (y - h), .085 + 4.5 * (y - h));
      const x = lerp(flank(y, z), width(z) - inset, smoothstep(h - .145, h - .088, y));
      return [side * (x + .004 + .001 * u), y, z];
    }, side > 0);
    const line = tint(seam, 0x030405);
    for (let i = 3; i < line.attributes.color.count; i += 4) line.attributes.color.setXYZ(i, .027, .033, .04);
    parts.push(line);
  }
  for (const z of [.002, .959]) {
    const y = .748 + .016 * z;
    parts.push(tint(grid(8, 4, (u, v) => {
      const t = 2 * u - 1;
      const at = y + (v - .5) * .073 * Math.sqrt(1.04 - t ** 6);
      return [side * (flank(at, z) + .004 + .006 * (2 * v - 1) ** 2), at, z + .103 * t];
    }, side > 0), (_x, at) => mix(RUBBER, PAINT, smoothstep(y, y - .038, at)), .12));
    parts.push(tint(grid(8, 3, (u, v) => {
      const t = 2 * u - 1, at = y + .001 + .024 * v;
      return [side * (flank(at, z) + .005 + (.027 - .009 * (2 * v - 1) ** 2) * (1 - t ** 6)), at, z + .087 * t];
    }, side > 0), (_x, at) => mix(PLASTIC, STEEL, smoothstep(y + .01, y + .025, at)), .66));
  }
  for (const end of [-1, 1]) {
    parts.push(tint(grid(1, 16, (u, v) => {
      const z = end * lerp(end < 0 ? 1 : 1.38, BACK, v);
      const x = side * (lerp(.734, .605, v) + (u - .5) * .012);
      return [x, crown(x, z) + .003, z];
    }, side === end), RUBBER));
  }
  // 거울의 바깥 모서리부터 둥글게 말아서, 옆에서 봐도 두께가 보여요.
  const mirror = (u: number, v: number, back: boolean): Point => {
    const t = 2 * u - 1, h = 2 * v - 1;
    return [side * (.908 + .105 * t), 1.007 + .059 * h * Math.sqrt(1.03 - .74 * t ** 6) + .009 * t,
      -.664 + .029 * t + (back ? .002 : -.09 * (1 - .56 * t ** 2) * (1 - .55 * h ** 2))];
  };
  for (const edge of [0, 1]) {
    const rim = (u: number, v: number, top: boolean): Point => {
      const [x, y, z] = top ? mirror(u, edge, false) : mirror(edge, u, false);
      return [x, y, lerp(z, -.662 + .029 * (top ? 2 * u - 1 : 2 * edge - 1), v)];
    };
    parts.push(tint(grid(8, 1, (u, v) => rim(u, v, true), side * (edge - .5) > 0), PLASTIC));
    parts.push(tint(grid(4, 1, (u, v) => rim(u, v, false), side * (edge - .5) < 0), PLASTIC));
  }
  parts.push(box(.096, .052, .08, side * .795, .974, -.695, PLASTIC));
  parts.push(tint(grid(8, 5, (u, v) => mirror(u, v, false), side > 0), PAINT));
  parts.push(tint(grid(6, 2, (u, v) => mirror(u, v, true), side < 0), RUBBER));
  parts.push(tint(grid(6, 2, (u, v) => {
    const [x, y, z] = mirror(.06 + .88 * u, .085 + .83 * v, true);
    return [x, y, z + .004 + .009 * v * (1 - v) + .008 * u * (1 - u)];
  }, side < 0), SKY, 1.5));
  parts.push(box(.176, .209, .032, side * .759, .225, CAR.rear + .403, RUBBER));
  return parts;
}

function buildBumper(end: number): THREE.BufferGeometry[] {
  const outline = [[.869, 1.773], [.864, 1.97], [.847, 2.076], [.813, 2.134], [.758, 2.166], [.634, 2.184], [.39, 2.196], [0, BUMPER]];
  const path = [...outline.map(([x, z]) => [-x, z]), ...outline.slice(0, -1).reverse()];
  const strip = (profile: number[][], color: Hue, gloss: number) => tint(grid(path.length - 1, profile.length - 1, (u, v) => {
    const [x, z] = path[Math.round(u * (path.length - 1))];
    const [y, inset] = profile[Math.round(v * (profile.length - 1))];
    return [x * (1 - inset * 1.18), y + (end > 0 ? .037 : 0), end * (z - inset * .91)];
  }, end < 0), color, gloss);
  return [
    strip([[.195, .084], [.213, .04], [.241, .025], [.254, .023], [.265, .028], [.286, .021], [.354, .007], [.397, .004], [.439, .004], [.493, .009], [.516, .018], [.537, .044], [.537, .125]], grimy, .75),
    strip([[.395, .005], [.399, -.003], [.446, -.003], [.453, .006]], PLASTIC, .17),
    strip([[.446, -.003], [.452, 0]], STEEL, .46),
    strip([[.178, .062], [.2, .039], [.216, .034]], PLASTIC, .1),
  ];
}

const lampPoint = (side: number, u: number, v: number, lift: number): Point => [
  side * (.393 + .329 * u + .013 * (1 - v)),
  .547 + .133 * v + .012 * u - .014 * u * v,
  -2.15 + .024 * u ** 2 + .006 * v - lift,
];

function buildNose(): THREE.BufferGeometry[] {
  const parts = [
    box(.794, .149, .029, 0, .616, -2.134, 0x08090a),
    box(.803, .014, .03, 0, .693, -2.146, STEEL),
    box(.801, .01, .028, 0, .543, -2.143, 0x555a5d),
    box(1.06, .109, .024, 0, .316, -2.18, 0x08090a),
    box(1.04, .009, .023, 0, .31, -2.186, 0x424648),
    box(.388, .161, .02, 0, .402, -2.204, PLASTIC),
    box(.36, .144, .009, 0, .402, -2.213, PLATE),
  ];
  for (let i = 0; i < 4; i++) {
    parts.push(box(.768, .012, .012, 0, .572 + .03 * i, -2.155, 0x464d52));
  }
  for (const side of [-1, 1]) {
    parts.push(box(.016, .144, .028, side * .391, .619, -2.143, STEEL));
    parts.push(box(.017, .108, .015, side * .357, .316, -2.192, PLASTIC));
    parts.push(tint(grid(6, 2, (u, v) => lampPoint(side, 1.08 * u - .035, 1.14 * v - .07, 0), side > 0), RUBBER));
    parts.push(tint(grid(6, 2, (u, v) => lampPoint(side, 1.03 * u - .015, 1.06 * v - .03, .003), side > 0), STEEL));
    for (const x of [.082, .193, .305]) parts.push(box(.007, .137, .004, side * x, .614, -2.15, 0x2e3339));
    parts.push(box(.096, .123, .043, side * .753, .62, -2.108, RUBBER));
    const corner = [[.731, -2.129], [.787, -2.122], [.815, -2.09], [.841, -2.02], [.851, -1.952]];
    parts.push(tint(grid(4, 1, (u, v) => {
      const [x, z] = corner[Math.round(4 * u)];
      return [side * (x - .016 * v), .556 + .022 * u, z + .027 * v];
    }, side < 0), RUBBER));
    parts.push(tint(grid(1, 1, (u, v) => [
      side * (.851 - .01 * v - .058 * u), .643 + (v - .5) * .13, -1.952 + .019 * u,
    ], side > 0), RUBBER));
    for (const seal of [true, false]) {
      const indicator = grid(12, 4, (u, v) => {
        const i = Math.min(3, Math.floor(4 * u)), t = 4 * u - i;
        const x = lerp(corner[i][0], corner[i + 1][0], t);
        const z = lerp(corner[i][1], corner[i + 1][1], t);
        const lift = seal ? 0 : .005;
        return [side * (x - .01 * v + lift), .621 + (v - .5) * (seal ? .13 : .11) + .022 * u, z - lift];
      }, side > 0);
      parts.push(tint(indicator, seal ? RUBBER : (x, y, z) => mix(0x6d2f0f, 0xf0a045,
        .35 + .17 * Math.cos(218 * (Math.abs(x) + z)) + .28 * Math.cos(65 * (y - .628))), seal ? .04 : .75));
    }
    parts.push(box(.146, .074, .018, side * .611, .319, -2.177, PLASTIC));
    parts.push(tint(grid(8, 3, (u, v) => [side * (.552 + .117 * u), .296 + .046 * v, -2.196 + .008 * u], side > 0), (x, y) => mix(0x383733, 0x9c9682, .5 + .24 * Math.sin(x * 237) + .25 * Math.cos(112 * (y - .32))), .42));
  }
  return parts;
}

/** 앞유리 아래. 여기서 앞쪽(m)만 찌그러져요. */
const DENT_FROM = 0.8;

function buildRear() {
  const parts = [
    box(1.61, .171, .012, 0, .69, BACK, RUBBER),
    box(.398, .17, .012, 0, .684, BACK + .004, 0x060709),
    box(.36, .155, .012, 0, .685, BACK + .008, PLATE),
    box(1.54, .012, .014, 0, .794, BACK - .002, RUBBER),
    box(1.51, .005, .014, 0, .806, BACK, STEEL),
    box(.414, .027, .043, 0, .782, BACK + .014, PLASTIC),
    box(.393, .007, .006, 0, .791, BACK + .037, STEEL),
    box(1.56, .018, .015, 0, .589, BACK, 0x060607),
    box(1.43, .007, .024, 0, .571, BACK + .008, STEEL),
    box(.158, .104, .29, .461, .218, 1.955, 0x15191b),
    tint(new THREE.CylinderGeometry(.036, .034, .22, 16, 1, true).rotateX(Math.PI / 2).translate(.461, .207, 2.101), STEEL),
    tint(new THREE.RingGeometry(.03, .036, 16).translate(.461, .207, 2.211), 0x929599, .64),
    tint(new THREE.CircleGeometry(.03, 16).translate(.461, .207, 2.21), 0x030305),
  ];
  for (const side of [-1, 1]) {
    parts.push(
      box(.071, .006, .01, side * .11, .767, BACK + .027, CHALK),
      tint(new THREE.CircleGeometry(.006, 8).translate(side * .145, .73, BACK + .018), STEEL),
      tint(grid(1, 6, (u, v) => {
        const x = side * (.6 + .009 * u - .019 * (1 - v));
        return [x, lerp(.796, crown(x, BACK), v), BACK + .002];
      }, side < 0), RUBBER),
      tint(grid(8, 2, (u, v) => [
        side * (.203 + .147 * u), .69 + .126 * (v - .5), BACK + .012 - .005 * (2 * v - 1) ** 2,
      ], side < 0), (x, y) => mix(0x170809, 0x692021, .48 + .22 * Math.cos(x * 150) + .22 * Math.cos(y * 175)), .49),
    );
    for (const x of [.397, .484]) {
      parts.push(tint(grid(8, 6, (u, v) => [
        side * (x + (u - .5) * (x === .397 ? .079 : .089)), .69 + .123 * (v - .5), BACK + .018 - .008 * (2 * v - 1) ** 2,
      ], side < 0), (a, y) => mix(0x171416, x === .397 ? 0xc0d1da : 0xe56610,
        (.46 + .17 * Math.cos((Math.abs(a) - x) * 295) + .24 * Math.cos((y - .69) * 143)) * smoothstep(.066, .042, Math.abs(y - .69))), .39));
    }
  }
  return parts;
}

function buildPanels() {
  return [
    ...buildBody(), ...buildNose(), ...buildRear(), ...pair(buildBumper), ...pair(buildDoors),
    drift(.568, -.226, .856, .033, true), drift(.65, 1.638, 2.051, .026, false),
  ];
}

/** number가 없으면 번호판의 글자를 비워 둬요. */
export function buildShell(number?: string): THREE.BufferGeometry {
  const parts = buildPanels();
  if (number) parts.push(buildPlates(number));
  buildCabin(parts, parts);
  return mergeGeometries(parts);
}

const painted = new WeakMap<THREE.BufferGeometry, Map<number, THREE.BufferGeometry>>();
/** 칠만 다른 색으로 바꾼 차체. 모양은 함께 쓰고, 칠에 말라붙은 소금기는 그대로 남겨요. 한 번 칠한 것은 다시 써요. */
export function repaint(shell: THREE.BufferGeometry, hue: number): THREE.BufferGeometry {
  const made = painted.get(shell) ?? new Map<number, THREE.BufferGeometry>();
  painted.set(shell, made);
  if (!made.has(hue)) made.set(hue, mixPaint(shell, hue));
  return made.get(hue)!;
}

function mixPaint(shell: THREE.BufferGeometry, hue: number): THREE.BufferGeometry {
  const from = shell.getAttribute('color'), gloss = shell.getAttribute('gloss'), to = from.clone(), fresh = new THREE.Color(hue);
  for (let i = 0; i < from.count; i++) {
    // 윤이 나는 곳만 칠이에요. 유리와 고무와 눈은 윤이 없어요.
    if (gloss.getX(i) < .7) continue;
    const crust = clamp((from.getX(i) - paint.r) / (salt.r - paint.r), 0, 1);
    fresh.clone().lerp(salt, crust).toArray(to.array, i * 3);
  }
  const fresher = new THREE.BufferGeometry().setIndex(shell.index);
  for (const [name, attribute] of Object.entries(shell.attributes)) fresher.setAttribute(name, name === 'color' ? to : attribute);
  return fresher;
}

/** 내 차만 창 너머가 보여요. 실내와 창틀은 양면으로, 유리는 먼 쪽부터 따로 그려요. */
export function buildOwnShell() {
  const frame: THREE.BufferGeometry[] = [], glass: THREE.BufferGeometry[] = [];
  buildCabin(frame, glass);
  return { body: mergeGeometries(buildPanels()), cabin: mergeGeometries([...frame, ...buildInterior()]), glass: mergeGeometries(glass) };
}

/** 차 밑 그늘. 바퀴가 땅에 닿는 곳은 더 짙고 좁아요. */
export function buildShade(): THREE.BufferGeometry {
  // 바퀴 둘레는 촘촘하고 멀수록 성긴 판이에요.
  const g = new THREE.PlaneGeometry(2, 2, 44, 52).rotateX(-Math.PI / 2).translate(0, .023, 0);
  const at = g.getAttribute('position'), colors = new Float32Array(at.count * 4);
  for (let i = 0; i < at.count; i++) {
    const u = at.getX(i), v = at.getZ(i);
    at.setX(i, 1.1 * u + 1.2 * u ** 7);
    at.setZ(i, 2.3 * v + 1.3 * v ** 9);
    const x = Math.abs(at.getX(i)), z = at.getZ(i);
    const edge = Math.hypot(Math.max(0, x - .49), Math.max(0, Math.abs(z) - 1.67));
    const tread = Math.hypot(Math.max(0, x - .85), (z + (z < 0 ? CAR.front : -CAR.rear)) * .73);
    // 차 옆에서는 차체가 하늘을 가린 만큼 어두워요. 높이 0.9 m의 벽이 가리는 몫이고, 판의 끝에서는 0이 돼요.
    const away = Math.hypot(Math.max(0, x - .84), Math.max(0, Math.abs(z) - 2.1));
    const wall = .42 * (1 - away / Math.hypot(away, .9)) * smoothstep(1.4, .7, away);
    colors[4 * i + 3] = Math.max(.94 * smoothstep(.72, .095, edge), smoothstep(.236, .054, tread), wall);
  }
  return g.setAttribute('color', new THREE.BufferAttribute(colors, 4));
}

/** 다져진 눈길에 바퀴가 묻히는 깊이(m). 바닥에 딱 맞춰 세우면 눈 위에 얹어 놓은 것 같아요. */
export const SUNK = 0.022;
/** 휠 덮개의 홈 수. 홈이 있어야 구르는 것이 보여요. */
export const SLOTS = 5;
/** 한 장에 이보다 많이 구르면(rad) 홈이 다음 홈 자리를 지나쳐서 거꾸로 도는 것처럼 보여요. */
export const MOST_ROLL = (0.35 * 2 * Math.PI) / SLOTS;

/** 바퀴 하나. 굴대가 x축이고 바깥쪽이 +x예요. */
export function buildWheel(): THREE.BufferGeometry {
  const r = CAR.wheelRadius;
  // 단면을 안에서 바깥으로 돌려요. 타이어와 림이 만나는 턱은 따로 꺾어요.
  const turn = (profile: number[][], color: Hue, gloss: number) => {
    const g = grid(32, profile.length - 1, (u, v) => {
      const [x, radius] = profile[Math.round(v * (profile.length - 1))], a = u * Math.PI * 2;
      return [x, radius * Math.cos(a), radius * Math.sin(a)];
    });
    return tint(g, color, gloss);
  };
  const parts = [
    turn([[-.09, .001], [-.087, .283], [-.063, r], [.064, r], [.09, .292], [.103, .259], [.102, .24], [.099, .215], [.093, .202]],
      (_x, y, z) => mix(0x26282d, 0x86878a, smoothstep(.29, .31, Math.hypot(y, z)) * (.27 + .24 * noise2(y * 31, z * 31, 4))), .065),
    turn([[.092, .203], [.105, .197], [.105, .19], [.086, .175]], 0x929aa4, .83),
    turn([[.088, .075], [.105, .06], [.105, 0]], 0x67717c, .44),
  ];
  // 휠 덮개를 한 장으로 눌러 찍어요. 홈 안쪽은 빛이 거의 닿지 않아요.
  const cover = grid(8 * SLOTS, 6, (u, v) => {
    const k = Math.round(6 * v), step = Math.round(8 * SLOTS * u), i = step % 8 - 4, d = Math.abs(i);
    const angle = (step - i + Math.sign(i) * [0, 1.14, 1.34, 1.62, 4][d]) * Math.PI / (4 * SLOTS);
    const radius = [.061, .092, .105, .115, .153, .164, .183][k] + (d === 1 || d === 2 ? [0, 0, .004, .006, -.005, -.004, 0][k] : 0);
    const pocket = [0, 0, .002, .037, .04, .003, 0][k] * [1, 1, .13, 0, 0][d];
    const x = [.101, .112, .114, .112, .105, .101, .087][k] - pocket;
    return [x, radius * Math.cos(angle), radius * Math.sin(angle)];
  }, true);
  parts.push(tint(cover, x => mix(0x060709, 0x919aa1, smoothstep(.084, .106, x)), .55));
  // 홈에 낀 눈은 바퀴와 함께 돌아요.
  parts.push(tint(grid(40, 2, (u, v) => {
    // 고르게 두르면 병뚜껑처럼 보여요. 두껍게 뭉친 데와 거의 떨어져 나간 데가 섞여요.
    const a = u * 2 * Math.PI, x = Math.cos(a), y = Math.sin(a);
    const clump = smoothstep(.12, .62, noise2(x * 1.7 + 4, y * 1.7, 5)) * (.75 + .25 * noise2(x * 5, y * 5, 9));
    const radius = .195 - (.002 + .019 * clump) * v;
    return [.096 + (.002 + .017 * clump) * Math.sin(v * Math.PI) + .006 * clump - .012 * v, radius * Math.cos(a), radius * Math.sin(a)];
  }), (_x, y, z) => mix(0x505357, SNOW, .52 + .46 * noise2(y * 44, z * 44, 2))));
  for (let i = 0; i < SLOTS; i++) {
    const angle = (i * Math.PI * 2) / SLOTS;
    parts.push(tint(new THREE.CylinderGeometry(.009, .016, .009, 6).rotateZ(-Math.PI / 2).translate(.109, .045, 0), x => mix(0x0a0b0d, 0x77797e, smoothstep(.112, .114, x)), .43).rotateX(angle));
  }
  return mergeGeometries(parts);
}

const turn = new THREE.Matrix4();
/** i번째 바퀴(앞 왼쪽, 앞 오른쪽, 뒤 왼쪽, 뒤 오른쪽)의 자리. steer는 오른쪽으로 꺾은 각, roll은 앞으로 구른 각이에요. */
export function poseWheel(pose: THREE.Matrix4, i: number, steer: number, roll: number): THREE.Matrix4 {
  const side = i % 2 ? 1 : -1, isFront = i < 2;
  // 왼쪽 바퀴는 돌려 세워서 바깥쪽이 밖을 봐요. 그래서 구르는 쪽도 뒤집혀요.
  return pose.makeRotationY((side < 0 ? Math.PI : 0) - (isFront ? steer : 0)).multiply(turn.makeRotationX(-side * roll))
    .setPosition(side * 0.78, CAR.wheelRadius, isFront ? -CAR.front : CAR.rear);
}

// 전구를 둘러싼 반사경 두 개와 그 위에 눌러 찍은 가로 결이 따로 보여야 해요.
const lens = (side: number) => (x: number, y: number) => {
  const u = (x * side - .67) / .135, v = (y - .69) / .064;
  const d = Math.hypot((u - .315) * 2.2, v), inner = Math.hypot((u + .59) * 2.8, v);
  const bulb = Math.exp(-10 * d * d);
  const rim = smoothstep(1, .78, Math.abs(u)) * smoothstep(1, .73, Math.abs(v));
  const rib = (.78 + .22 * Math.cos(u * 13 * Math.PI)) * (.72 + .28 * Math.cos(v * 6 * Math.PI));
  const cup = .345 + .97 * Math.exp(-42 * (d - .64) ** 2) + .66 * Math.exp(-23 * (inner - .56) ** 2);
  const shine = .14 * smoothstep(.56, .79, v) * rim;
  const red = .044 + rim * rib * (cup + 4.7 * bulb + .29 / (1 + inner * inner));
  return new THREE.Color(red, red * (.31 + bulb * 4.6) + shine * 6, .39 * red + shine * 8);
};
/** 뒤쪽의 켜지는 등 한 쌍. 한쪽에서만 보이는 판이라, 차체가 옅어져도 앞 등이 뒤로 비치지 않아요. */
export const buildTails = () => mergeGeometries(pair(side => [
  tint(grid(32, 12, (u, v) => {
    const t = 2 * v - 1;
    return [side * (.534 + .271 * u - .005 * u * t ** 6), .69 + t * (.066 - .005 * u), BACK + .026 - .01 * t * t - .008 * u ** 4];
  }, side < 0), lens(side)),
  tint(grid(5, 10, (u, v) => {
    const [x, z] = [[.805, BACK + .018], [.819, 2.122], [.832, 2.087], [.842, 2.034], [.849, 1.98], [.852, 1.929]][Math.round(5 * u)];
    const t = 2 * v - 1;
    return [side * (x - .005 * t ** 6), .69 + t * (.061 - .011 * u), z - .01 * t * t];
  }, side < 0), (_x, y, z) => new THREE.Color().setScalar((.23 + .085 * Math.cos((y - .69) * 251)) * smoothstep(.062, .041, Math.abs(y - .69)) * smoothstep(1.91, 2.13, z))),
]));

// 반사경 둘의 밝기와 색온도가 달라야 등갓의 세로 결이 빛 옆에 남아요.
export const buildHeadlamps = () => mergeGeometries(pair(side => {
  const g = grid(32, 6, (u, v) => lampPoint(side, u, v, .008), side > 0);
  return [tint(g, (x, y) => {
    const v = (y - .62) / .067, u = (side * x - .399) / .329;
    const beam = Math.exp(-42 * (u - .67) ** 2 - 4 * v * v);
    const reflector = Math.exp(-55 * (u - .235) ** 2 - 3 * v * v);
    const flute = .74 + .26 * Math.cos(32 * Math.PI * u);
    const edge = smoothstep(1.03, .54, Math.abs(v)) * smoothstep(.51, .4, Math.abs(u - .5));
    return new THREE.Color(1, .82 + .18 * beam, .61 + .39 * beam).multiplyScalar(
      .014 + edge * (.097 + reflector * .24 + beam * 1.74) * flute);
  })];
}));

/** 정면으로 박아 앞이 찌그러진 차체. at은 부딪힌 자리(차 가운데에서 오른쪽으로 m), amount는 0..1이에요. */
export function dent(whole: THREE.BufferGeometry, at: number, amount: number): THREE.BufferGeometry {
  const g = whole.clone(), p = g.getAttribute('position'), before = whole.getAttribute('position'), old = whole.getAttribute('normal');
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), t = clamp((-z - DENT_FROM) / 1.3, 0, 1);
    if (!t) continue;
    const near = Math.exp(-(((x - at) / 0.42) ** 2)), top = smoothstep(0.6, 0.74, y), rise = t < 0.45 ? t / 0.45 : (1 - t) / 0.55;
    const crease = noise1(x * 5 + y * 3, 51) * smoothstep(0.35, 0.9, t);
    p.setXYZ(i, x * (1 + 0.05 * t * amount), y + amount * (top * rise * 0.2 * (0.35 + 0.65 * near) + crease * 0.025 - 0.05 * t ** 3), z + amount * (0.42 * t ** 2.2 * (0.3 + 0.7 * near) + crease * 0.05));
  }
  g.computeVertexNormals();
  // 찌그러지지 않은 뒤쪽은 빛을 받는 결까지 그대로 둬요.
  const fresh = g.getAttribute('normal');
  for (let i = 0; i < p.count; i++) if (-before.getZ(i) < DENT_FROM) fresh.setXYZ(i, old.getX(i), old.getY(i), old.getZ(i));
  return g;
}

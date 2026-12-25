import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CAR } from '../sim/car.ts';
import { clamp, lerp, noise1, noise2, smoothstep } from '../sim/random.ts';

// 뒤따르는 차의 전조등을 똑바로 받는 면이라 실제 색보다 어둡게 둬야 꼬리등이 묻히지 않아요.
const PAINT = 0x35404b, GLASS = 0x0c0f13, SKY = 0x1d242c, PLASTIC = 0x16181b, RUBBER = 0x0e0f11, STEEL = 0x6d747b, SNOW = 0xb8c3cc, SALT = 0x6c747c, PLATE = 0x3f5a48, CHALK = 0x9aa39c;
/** 뒤 판과 범퍼 끝의 자리(m). 앞이 -z예요. */
const BACK = 2.12, BUMPER = 2.2;
type Point = readonly [number, number, number];
type Hue = number | ((x: number, y: number, z: number) => THREE.Color);

// 같은 면의 이웃끼리만 법선을 나눠야 모서리에서 반사광이 꺾여요.
function grid(cols: number, rows: number, point: (u: number, v: number) => Point, flip = false): THREE.BufferGeometry {
  const xyz = new Float32Array((cols + 1) * (rows + 1) * 3), uv = new Float32Array((cols + 1) * (rows + 1) * 2), indices: number[] = [];
  for (let j = 0; j <= rows; j++) for (let i = 0; i <= cols; i++) {
    const k = j * (cols + 1) + i;
    xyz.set(point(i / cols, j / rows), k * 3);
    uv.set([i / cols, j / rows], k * 2);
    if (i && j) {
      const a = k - cols - 2, b = a + 1, d = k - 1;
      if (flip) indices.push(a, d, b, b, d, k);
      else indices.push(a, b, d, b, k, d);
    }
  }
  const g = new THREE.BufferGeometry().setIndex(indices).setAttribute('position', new THREE.BufferAttribute(xyz, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.computeVertexNormals();
  return g;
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
const grimy = (hex: number) => (x: number, y: number, z: number) =>
  mix(hex, SALT, smoothstep(.71, .28, y) * lerp(.12, .26, smoothstep(.5, 2.1, z)) * (.55 + .45 * noise2(x * 3.1 + z * 2.3, y * 6, 21)));

const box = (w: number, h: number, l: number, x: number, y: number, z: number, hue: Hue) => tint(new THREE.BoxGeometry(w, h, l).translate(x, y, z), hue);
const pair = (build: (side: number) => THREE.BufferGeometry[]) => [-1, 1].flatMap(build);

function drift(w: number, from: number, to: number, h: number, roof: boolean): THREE.BufferGeometry {
  const seed = roof ? 3 : 7;
  // 끝으로 갈수록 점을 촘촘히 둬야 얇게 녹은 자락도 둥글게 말려요.
  const g = grid(28, 16, (u, v) => {
    const a = -Math.cos(Math.PI * u), b = -Math.cos(Math.PI * v), edge = Math.max(Math.abs(a), Math.abs(b));
    const x = a * (w + .036 * noise1(b * 6 + a, seed) - .065 * b ** 6 + .012 * noise1(b * 27, seed));
    const z = lerp(from, to, .5 + .5 * b) + .034 * noise1(a * 7 + b, seed) + .012 * noise1(a * 31, seed);
    const base = roof ? belt(1, z) + (.044 + .012 * (1 - b * b)) * (1 - (x / post(1, z)) ** 2) : crown(x, z);
    const lump = .84 + .24 * noise2(a * 3, b * 3, seed) + .085 * noise2(a * 11, b * 9, seed);
    return [x, base - .005 + h * lump * (1 - edge ** 6) ** .76, z];
  }, true);
  return tint(g, (x, y, z) => mix(0x788594, SNOW, .65 + .28 * noise2(x * 9 + y, z * 7, seed)), -.1);
}

// 번호판은 앞뒤에 같은 글자를 써요. 가는 획마다 상자를 만들면 차 한 대에 수백 면이 더 들어요.
function plate(front: boolean): THREE.BufferGeometry {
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
  const two = [0, 6, 1, 7, 3, 7, 4, 6, 4, 5, 0, .3, 4, .3];
  stroke(-.024, .031, .0044, two);
  stroke(.009, .031, .0044, [0, 7, 4, 7, 1, 0]);
  stroke(-.138, -.044, .007, [0, 5, 3, 5, 2.8, 2, 0, 0]);
  stroke(-.138, -.044, .007, [5, 6, 5, -1]);
  stroke(-.138, -.044, .007, [5, 2, 6.5, 2]);
  stroke(-.058, -.051, .009, [0, 6.5, 1, 7, 3, 7, 4, 6, 4, 4.5, 2, 3.7, 4, 3, 4, 1, 3, 0, 1, 0, 0, .6]);
  stroke(-.002, -.051, .009, [3, 0, 3, 7, -.3, 2, 4.2, 2]);
  stroke(.051, -.051, .009, [0, 1, 0, 6, 1, 7, 3, 7, 4, 6, 4, 1, 3, 0, 1, 0, 0, 1]);
  stroke(.106, -.051, .009, two);
  stroke(0, 0, .002, [-85, -33, 85, -33, 85, 33, -85, 33, -85, -33]);
  const g = new THREE.BufferGeometry().setIndex(indices).setAttribute('position', new THREE.Float32BufferAttribute(xyz, 3));
  g.computeVertexNormals();
  return tint(g, CHALK);
}

const AXLES = [-CAR.front, CAR.rear];
const FLOOR = .205, GAP = .37;
const height = (z: number) => .911 + .016 * z - .13 * Math.max(0, -z - .95) ** 2 - .042 * smoothstep(1.72, BACK, z);
const width = (z: number) => CAR.halfWidth - .012 * (z / 2) ** 2 - .058 * smoothstep(1.78, BACK, Math.abs(z));
const flank = (y: number, z: number) => width(z) - .048 * ((y - .61) / .43) ** 2;
const crown = (x: number, z: number) => {
  const t = Math.abs(x) / (width(z) - .085);
  return height(z) + .036 * (1 - t * t) + .012 * Math.exp(-(((t - .69) * 10) ** 2)) * smoothstep(-.92, -1.25, z);
};

/** 바퀴집 둘레를 나눈 수. 적으면 다시 보기에서 둘레가 각져 보여요. */
const ARCH = 28;

// 개구부를 따라 단면의 시작 높이를 바꿔요. 바퀴 뒤까지 판이 남으면 조향할 때 타이어를 잘라요.
function buildBody(): THREE.BufferGeometry[] {
  const sections: Point[][] = [], parts: THREE.BufferGeometry[] = [];
  const section = (z: number, bottom = FLOOR, lip = 0) => {
    const w = width(z), h = height(z), crease = h - .105;
    const row: Point[] = [0, .07, .25, .54, .78, 1].map(t => {
      const y = lerp(bottom, crease, t);
      return [flank(y, z) + lip * (1 - t) ** 3, y, z];
    });
    row.push([w - .002, h - .089, z], [w - .005, h - .078, z], [w - .031, h - .024, z], [w - .058, h - .006, z], [w - .085, h, z]);
    sections.push(row);
  };
  section(-BACK, .31);
  section(-2.065, .27);
  section(-1.93, .24);
  section(-1.72, .22);
  for (const axle of AXLES) {
    if (axle > 0) for (const z of [-.71, -.45, -.15, .17, .48, .76, .86]) section(z);
    const start = sections.length;
    section(axle - GAP, FLOOR, .025);
    for (let i = 0; i <= ARCH; i++) {
      const angle = Math.PI * i / ARCH;
      section(axle - .362 * Math.cos(angle), .337 + .34 * Math.sin(angle), .021);
    }
    section(axle + GAP, FLOOR, .025);
    for (const side of [-1, 1]) {
      const arch = (u: number, v: number): Point => {
        const [x, y, z] = sections[start + Math.round(u * (ARCH + 2))][0];
        return [side * (x + v * .005), y + v * (y - .33) * .036, z + v * (z - axle) * .034];
      };
      parts.push(tint(grid(ARCH + 2, 1, arch, side > 0), PAINT));
      parts.push(tint(grid(ARCH + 2, 2, (u, v) => {
        const [x, y, z] = arch(u, 0);
        const t = 1 - .051 * v;
        return [x - side * .018 * v * v, .33 + (y - .33) * t, axle + (z - axle) * t];
      }, side < 0), 0x111318, .055));
      parts.push(tint(grid(ARCH + 2, 1, (u, v) => {
        const [x, y, z] = arch(u, 0);
        return [lerp(side * .56, x - side * .018, v), .33 + (y - .33) * .949, axle + (z - axle) * .949];
      }, side > 0), 0x0a0b0e));
    }
  }
  section(1.83, .235);
  section(1.98, .26);
  section(2.07, .29);
  section(BACK, .31);
  const count = sections.length - 1;
  for (const side of [-1, 1]) {
    parts.push(tint(grid(count, 10, (u, v) => {
      const [x, y, z] = sections[Math.round(u * count)][Math.round(v * 10)];
      return [side * x, y, z];
    }, side > 0), grimy(PAINT), 1.15));
    const end = side < 0 ? sections[0] : sections[count];
    parts.push(tint(grid(1, 10, (u, v) => {
      const [x, y, z] = end[Math.round(v * 10)];
      return [(2 * u - 1) * x, y, z];
    }, side < 0), grimy(PAINT), .8));
    const z = side * BACK;
    parts.push(tint(grid(16, 1, (u, v) => {
      const x = (u * 2 - 1) * (width(z) - .085);
      return [x, lerp(height(z), crown(x, z), v), z];
    }, side < 0), PAINT));
  }
  const deck = [-BACK, -2.065, -1.93, -1.73, -1.46, -1.22, -1, -.82, 0, .85, 1.29, 1.52, 1.73, 1.88, 1.98, 2.07, BACK];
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

function buildCabin(): THREE.BufferGeometry[] {
  const parts: THREE.BufferGeometry[] = [];
  for (const side of [-1, 1]) {
    const window = (v: number, z: number, lift: number): Point => [side * (post(v, z) + lift), belt(v, z), z];
    parts.push(tint(grid(5, 7, (u, v) => window(v, lerp(roofEnd(-1, v), roofEnd(1, v), u), 0), side > 0), PAINT));
    // 가운데 기둥은 앞뒤 창이 함께 써서 높이에 따라 폭이 달라지지 않아요.
    for (const front of [true, false]) {
      for (const seal of [true, false]) {
        const pad = seal ? 0 : .019;
        const glass = grid(4, 7, (u, t) => {
          const v = lerp(.095 + pad * 1.9, .945 - pad * 2, t);
          const corner = .042 * (t ** 14 + (1 - t) ** 14);
          const left = front ? roofEnd(-1, v) + .087 + corner : .182 + .079 * v;
          const right = front ? .109 + .079 * v : roofEnd(1, v) - .21 - corner;
          return window(v, lerp(left + pad, right - pad, u), seal ? .007 : .012);
        }, side > 0);
        parts.push(tint(glass, seal ? RUBBER : GLASS, seal ? .08 : 1.33));
      }
    }
    parts.push(tint(grid(12, 1, (u, v) => window(.101 + v * .015, lerp(-.909, 1.31, u), .014), side > 0), STEEL));
    parts.push(tint(grid(1, 6, (u, v) => window(.112 + .766 * v, 1.012 - .296 * v + .019 * u, .019), side > 0), PLASTIC));

    const screen = (u: number, v: number, lift: number): Point => {
      const z = roofEnd(side, v), bow = 1 - u * u;
      return [post(v, z) * u, belt(v, z) + bow * (.043 + .019 * (1 - v)) + lift,
        z + side * (bow * (.022 + .083 * (1 - v)) + lift)];
    };
    parts.push(tint(grid(8, 5, (u, v) => screen(u * 2 - 1, v, 0), side < 0), PAINT));
    for (const seal of [true, false]) {
      const pad = seal ? 0 : .03;
      parts.push(tint(grid(10, 5, (u, v) => screen((2 * u - 1) * (.95 - pad - .04 * (2 * v - 1) ** 10),
        lerp(.076 + pad, .992 - pad, v), seal ? .007 : .013), side < 0), seal ? RUBBER : GLASS, seal ? .06 : 1.33));
    }
    if (side < 0) {
      for (const offset of [-.43, .38]) {
        parts.push(tint(grid(8, 1, (u, v) => screen(offset + (u - .5) * .76, .144 + .035 * u + .018 * v, .021), true), PLASTIC));
      }
    } else {
      parts.push(tint(grid(16, 2, (u, v) => screen((2 * u - 1) * .87, .056 + v * (.118 + .043 * noise1(u * 12, 17)), .019), false), SNOW));
    }
  }
  parts.push(tint(grid(8, 5, (u, v) => {
    const t = u * 2 - 1, bow = 1 - t * t;
    const z = lerp(-.29 - .022 * bow, .905 + .022 * bow, v);
    // 가장자리는 옆판의 윗선과 똑같은 점을 지나야 틈이 없어요.
    return [t * post(1, z), belt(1, z) + bow * (.044 + .012 * Math.sin(Math.PI * v)), z];
  }, true), PAINT));
  return parts;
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
  parts.push(tint(grid(52, 3, (u, v) => {
    const z = lerp(-.84, .98, u), chunk = noise1(28 * u, 4) + .53 * noise1(9 * u, 11);
    const y = .211 + .012 * z + v * (.036 + .019 * chunk + .027 * (2 * u - 1) ** 6);
    return [side * (flank(y, z) + .009 + (.019 + .009 * chunk) * Math.sin(Math.PI * v)), y, z];
  }, side > 0), (_x, y, z) => mix(0x343840, 0xabb4bc, .43 + .36 * noise2(y * 38, z * 14, 7))));
  for (const door of [-1, 0, 1]) {
    const seam = grid(3, 26, (u, v) => {
      const z = (door < 0 ? -.743 + .027 * (v - .46) ** 2 * 5 : door === 0 ? .132 + .022 * v :
        .911 + .29 * smoothstep(.47, .94, v)) + (u - .5) * .008;
      const h = height(z), y = lerp(.274 + .012 * z, h, v);
      const x = Math.min(flank(y, z) + .017 * smoothstep(h - .116, h - .089, y),
        width(z) - Math.max(.002, .043 + .5 * (y - h), .071 + 2 * (y - h)));
      return [side * (x + .004 + .003 * u), y, z];
    }, side > 0);
    const line = tint(seam, 0x050608);
    for (let i = 3; i < line.attributes.color.count; i += 4) line.attributes.color.setXYZ(i, .12, .14, .16);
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
    return [x, y, z + .004];
  }, side < 0), SKY, 1.5));
  parts.push(box(.183, .178, .016, side * .777, .184, CAR.rear + .384, RUBBER));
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
    strip([[.195, .084], [.213, .04], [.241, .025], [.254, .023], [.265, .028], [.286, .021], [.354, .007], [.397, .004], [.439, .004], [.493, .009], [.516, .018], [.537, .044], [.537, .125]], grimy(PAINT), .75),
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
    plate(true),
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
    const corner = [[.731, -2.129], [.787, -2.122], [.815, -2.09], [.841, -2.02], [.851, -1.952]];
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

/** 바퀴와 켜지는 등은 따로 움직여요. */
/** 앞유리 아래. 여기서 앞쪽(m)만 찌그러져요. */
const DENT_FROM = 0.8;

export function buildShell(): THREE.BufferGeometry {
  return mergeGeometries([
    ...buildBody(), ...buildNose(), ...buildCabin(), ...pair(buildBumper), ...pair(buildDoors),
    // 뒤 판: 등 사이의 검은 띠, 번호판, 짐칸 덮개의 틈, 손잡이
    box(1.62, 0.17, 0.012, 0, 0.69, BACK, PLASTIC),
    box(0.36, 0.155, 0.012, 0, 0.685, BACK + 0.008, PLATE),
    box(1.5, 0.014, 0.012, 0, 0.8, BACK - 0.002, RUBBER),
    box(1.46, .006, .009, 0, .812, BACK, 0x555c61),
    box(0.4, 0.025, 0.02, 0, 0.785, BACK + 0.004, STEEL),
    plate(false),
    tint(new THREE.CylinderGeometry(.029, .029, .19, 12, 1, true).rotateX(Math.PI / 2).translate(.48, .22, BUMPER - .084), STEEL),
    drift(.591, -.29, .923, .072, true), drift(.694, 1.452, 2.078, .057, false),
    ...pair(side => [
      ...[.4, .485].map(x => tint(grid(10, 6, (u, v) => [
        side * (x + (u - .5) * (x === .4 ? .075 : .09)), .69 + .12 * (v - .5), BACK + .011 - .004 * (2 * v - 1) ** 2,
      ], side < 0), (a, y) => mix(0x19191b, x === .4 ? 0xabb6bf : 0xbf5618,
        (.54 + .24 * Math.cos((Math.abs(a) - x) * 350) + .16 * Math.cos((y - .69) * 157)) * smoothstep(.065, .039, Math.abs(y - .69))), .22)),
    ]),
  ]);
}

/** 차 밑 그늘. 바퀴가 땅에 닿는 곳은 더 짙고 좁아요. */
export function buildShade(): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(2.65, 5.3, 28, 42).rotateX(-Math.PI / 2).translate(0, .023, 0);
  const at = g.getAttribute('position'), colors = new Float32Array(at.count * 4);
  for (let i = 0; i < at.count; i++) {
    const x = Math.abs(at.getX(i)), z = at.getZ(i);
    const edge = Math.hypot(Math.max(0, x - .49), Math.max(0, Math.abs(z) - 1.67));
    const tread = Math.hypot(Math.max(0, x - .85), (z + (z < 0 ? CAR.front : -CAR.rear)) * .73);
    colors[4 * i + 3] = Math.max(.94 * smoothstep(.72, .095, edge), smoothstep(.236, .054, tread));
  }
  return g.setAttribute('color', new THREE.BufferAttribute(colors, 4));
}

/** 휠 덮개의 홈 수. 홈이 있어야 구르는 것이 보여요. */
const SLOTS = 5;
/** 한 장에 이보다 많이 구르면(rad) 홈이 다음 홈 자리를 지나쳐서 거꾸로 도는 것처럼 보여요. */
export const MOST_ROLL = (0.35 * 2 * Math.PI) / SLOTS;

/** 바퀴 하나. 굴대가 x축이고 바깥쪽이 +x예요. */
export function buildWheel(): THREE.BufferGeometry {
  const r = CAR.wheelRadius;
  // 단면을 안에서 바깥으로 돌려요. 타이어와 림이 만나는 턱은 따로 꺾어요.
  const turn = (profile: number[][], color: Hue, gloss: number) => {
    const g = grid(40, profile.length - 1, (u, v) => {
      const [x, radius] = profile[Math.round(v * (profile.length - 1))], a = u * Math.PI * 2;
      return [x, radius * Math.cos(a), radius * Math.sin(a)];
    });
    return tint(g, color, gloss);
  };
  const parts = [
    turn([[-.09, .001], [-.09, .276], [-.081, .301], [-.063, r], [.064, r], [.084, .301], [.096, .281], [.099, .271], [.097, .267], [.101, .247], [.095, .212], [.089, .194]],
      (_x, y, z) => mix(0x151619, 0x83868a, smoothstep(.272, .31, Math.hypot(y, z)) * (.27 + .24 * noise2(y * 31, z * 31, 4))), .065),
    turn([[.092, .203], [.105, .197], [.105, .19], [.086, .175]], 0x96989a, .77),
    turn([[.091, .078], [.111, .062], [.115, 0]], 0x747779, .73),
  ];
  // 휠 덮개를 한 장으로 눌러 찍어요. 홈 안쪽은 빛이 거의 닿지 않아요.
  const cover = grid(8 * SLOTS, 5, (u, v) => {
    const k = Math.round(5 * v), d = Math.abs(Math.round(8 * SLOTS * u) % 8 - 4);
    const rim = [.059, .096, .115, .152, .17, .184][k];
    const radius = rim + (d === 2 ? [0, 0, .009, -.004, -.002, 0][k] : 0);
    const angle = u * 2 * Math.PI;
    const pocket = [0, .003, .036, .038, .006, 0][k] * [1, 1, .8, 0, 0][d];
    const x = [.106, .111, .11, .106, .101, .091][k] - pocket;
    return [x, radius * Math.cos(angle), radius * Math.sin(angle)];
  }, true);
  parts.push(tint(cover, x => mix(0x0b0c0f, 0x828589, smoothstep(.081, .108, x)), .52));
  // 홈에 낀 눈은 바퀴와 함께 돌아요.
  parts.push(tint(grid(80, 3, (u, v) => {
    // 고르게 두르면 병뚜껑처럼 보여요. 두껍게 뭉친 데와 거의 떨어져 나간 데가 섞여요.
    const a = u * 2 * Math.PI, x = Math.cos(a), y = Math.sin(a);
    const clump = smoothstep(.12, .62, noise2(x * 1.7 + 4, y * 1.7, 5)) * (.75 + .25 * noise2(x * 5, y * 5, 9));
    const radius = .198 - (.005 + .036 * clump) * v;
    return [.101 + (.003 + .013 * clump) * Math.sin(v * Math.PI) + .006 * clump - .012 * v, radius * Math.cos(a), radius * Math.sin(a)];
  }), (_x, y, z) => mix(0x505357, SNOW, .52 + .46 * noise2(y * 44, z * 44, 2))));
  for (let i = 0; i < SLOTS; i++) {
    const angle = (i * Math.PI * 2) / SLOTS;
    parts.push(tint(new THREE.CylinderGeometry(.012, .016, .007, 6).rotateZ(-Math.PI / 2).translate(.112, .048, 0), 0x222529, .65).rotateX(angle));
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

/** 등갓. 전구가 있는 가운데가 밝고, 세로 결이 있고, 가장자리로 갈수록 어두워요. */
const lens = (side: number) => (x: number, y: number) => {
  const u = (x * side - .67) / .135, v = (y - .69) / .0625;
  const bulb = Math.exp(-18 * (u - .125) ** 2 - 5 * v * v);
  const rim = smoothstep(1, .71, Math.abs(u)) * smoothstep(1, .57, Math.abs(v));
  const rib = (.76 + .24 * Math.cos(u * 16 * Math.PI)) * (.82 + .18 * Math.cos(v * 5 * Math.PI));
  const cup = .48 + .34 * Math.cos(8 * u - 1) ** 2 + .42 * Math.cos(5 * v) ** 2;
  return new THREE.Color(1, .58 + 2.8 * bulb, .7 + .65 * bulb).multiplyScalar(.073 + rim * rib * (cup + 4.4 * bulb));
};
/** 뒤쪽의 켜지는 등 한 쌍. 한쪽에서만 보이는 판이라, 차체가 옅어져도 앞 등이 뒤로 비치지 않아요. */
export const buildTails = () => mergeGeometries(pair(side => [
  tint(new THREE.PlaneGeometry(.27, .125, 32, 10).translate(side * .67, .69, BACK + .012), lens(side)),
  tint(grid(3, 10, (u, v) => {
    const [x, z] = [[.805, BACK + .012], [.822, 2.097], [.842, 2.02], [.852, 1.945]][3 * u];
    return [side * x, .69 + (v - .5) * (.125 - .025 * u), z];
  }, side < 0), (_x, y, z) => new THREE.Color().setScalar((.46 + .18 * Math.cos((y - .69) * 251)) * smoothstep(.063, .042, Math.abs(y - .69)) * smoothstep(1.91, 2.13, z))),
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

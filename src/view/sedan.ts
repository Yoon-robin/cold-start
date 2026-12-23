import * as THREE from 'three';
import { mergeGeometries, toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { CAR } from '../sim/car.ts';
import { lerp, noise1, noise2, smoothstep } from '../sim/random.ts';

// 뒤따르는 차의 전조등을 똑바로 받는 면이라 실제 색보다 어둡게 둬야 꼬리등이 묻히지 않아요.
const PAINT = 0x35404b, GLASS = 0x0c0f13, SKY = 0x1d242c, PLASTIC = 0x16181b, RUBBER = 0x0e0f11, STEEL = 0x6d747b, SNOW = 0xb8c3cc, SALT = 0x6c747c, PLATE = 0x3f5a48, CHALK = 0x9aa39c;
/** 뒤 판과 범퍼 끝의 자리(m). 앞이 -z예요. */
const BACK = 2.12, BUMPER = 2.2;
/** 유리창이 붙는 자리: 창틀 밑과 지붕의 높이, 너비의 절반, 앞뒤 끝 */
const SILL = { y: 0.9, w: 0.77, front: -0.98, back: 1.44 } as const, ROOF = { y: 1.35, w: 0.6, front: -0.26, back: 0.94 } as const;

type Point = readonly [number, number, number];
type Hue = number | ((x: number, y: number, z: number) => THREE.Color);

/** 색을 입히고, 한 덩어리로 합칠 수 있게 속성을 맞춰요. */
function tint(source: THREE.BufferGeometry, hue: Hue): THREE.BufferGeometry {
  const g = source.index ? source.toNonIndexed() : source, at = g.getAttribute('position'), color = new Float32Array(at.count * 3);
  const flat = typeof hue === 'number' ? new THREE.Color(hue) : null;
  for (let i = 0; i < at.count; i++) (flat ?? (hue as Exclude<Hue, number>)(at.getX(i), at.getY(i), at.getZ(i))).toArray(color, i * 3);
  g.deleteAttribute('uv');
  return g.setAttribute('color', new THREE.BufferAttribute(color, 3));
}

const mix = (from: number, to: number, t: number) => new THREE.Color(from).lerp(new THREE.Color(to), t);
/** 바퀴가 튀긴 눈과 염화칼슘이 아래쪽과 뒤쪽부터 말라붙어요. */
const grimy = (hex: number) => (x: number, y: number, z: number) =>
  mix(hex, SALT, smoothstep(0.78, 0.3, y) * lerp(0.35, 0.8, smoothstep(0.5, 2.1, z)) * (0.55 + 0.45 * noise2(x * 3.1 + z * 2.3, y * 6, 21)));

const box = (w: number, h: number, l: number, x: number, y: number, z: number, hue: Hue) => tint(new THREE.BoxGeometry(w, h, l).translate(x, y, z), hue);
const pair = (build: (side: number) => THREE.BufferGeometry[]) => [-1, 1].flatMap(build);

/** 네 귀퉁이(왼쪽 아래, 오른쪽 아래, 오른쪽 위, 왼쪽 위) 판에서 가로 u, 세로 v 구간만 떼어 바깥으로 살짝 띄운 판 */
function pane(corners: readonly [Point, Point, Point, Point], [u0, u1]: [number, number], [v0, v1]: [number, number], lift: number, hue: Hue): THREE.BufferGeometry {
  const [a, b, c, d] = corners.map((p) => new THREE.Vector3(...p));
  const out = b.clone().sub(a).cross(d.clone().sub(a)).normalize().multiplyScalar(lift);
  const at = (u: number, v: number) => a.clone().lerp(b, u).lerp(d.clone().lerp(c, u), v).add(out);
  const g = new THREE.BufferGeometry().setFromPoints([at(u0, v0), at(u1, v0), at(u1, v1), at(u0, v0), at(u1, v1), at(u0, v1)]);
  g.computeVertexNormals();
  return tint(g, hue);
}

/** 앞에서 뒤로 [z, 밑, 위, 너비의 절반, 가운데가 솟은 높이]의 단면을 이은 덩어리 */
function loft(stations: readonly (readonly [number, number, number, number, number])[], hue: Hue): THREE.BufferGeometry {
  const rings = stations.map(([z, low, top, w, crown]) => {
    const half: [number, number][] = [[w * 0.97, low], [w, lerp(low, top, 0.4)], [w * 0.99, top - 0.07], [w * 0.965, top - 0.02], [w * 0.92, top], [w * 0.5, top + crown * 0.75], [0, top + crown]];
    return [...half.map(([x, y]) => [-x, y, z] as Point), ...half.slice(0, -1).reverse().map(([x, y]) => [x, y, z] as Point)];
  });
  const at: number[] = [], add = (...points: Point[]) => { for (const p of points) at.push(...p); };
  for (let i = 0; i + 1 < rings.length; i++) for (let j = 0; j + 1 < rings[i].length; j++) {
    const a = rings[i][j], b = rings[i][j + 1], c = rings[i + 1][j + 1], d = rings[i + 1][j];
    add(a, c, b, a, d, c);
  }
  // 앞뒤 끝은 막아요.
  const first = rings[0], last = rings[rings.length - 1];
  for (let j = 1; j + 1 < first.length; j++) { add(first[0], first[j], first[j + 1]); add(last[0], last[j + 1], last[j]); }
  return tint(toCreasedNormals(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(at, 3)), 0.6), hue);
}

/** 판판한 곳에 쌓인 눈. 가장자리는 들쭉날쭉하고 얇아져요. */
function drift(w: number, from: number, to: number, y: number, h: number, seed: number): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(2, 2, 18, 12).rotateX(-Math.PI / 2), at = g.getAttribute('position');
  for (let i = 0; i < at.count; i++) {
    const u = at.getX(i), v = at.getZ(i), rag = 0.1 * noise1((Math.abs(u) > Math.abs(v) ? v : u) * 4 + Math.sign(u + v) * 9, seed);
    const edge = Math.max(Math.abs(u), Math.abs(v)), lump = 0.75 + 0.25 * noise2(u * 3, v * 3, seed);
    at.setXYZ(i, u * w * (1 + rag * edge), y + h * lump * Math.sqrt(1 - edge ** 4) - 0.004, lerp(from, to, v / 2 + 0.5) + rag * edge * Math.sign(v) * 0.2);
  }
  g.computeVertexNormals();
  return tint(g, SNOW);
}

/** 일곱 획으로 쓰는 숫자. 획은 위, 오른쪽 위, 오른쪽 아래, 밑, 왼쪽 아래, 왼쪽 위, 가운데 차례예요. */
const STROKES: Record<string, string> = { 0: '1111110', 2: '1101101', 3: '1111001', 4: '0110011', 7: '1110000' };
/** 번호판의 글씨 */
function letter(text: string, x: number, y: number, h: number): THREE.BufferGeometry[] {
  const w = h * 0.5, t = h * 0.17;
  const at = [[0, h / 2, w], [w / 2, h / 4, 0], [w / 2, -h / 4, 0], [0, -h / 2, w], [-w / 2, -h / 4, 0], [-w / 2, h / 4, 0], [0, 0, w]];
  return [...text].flatMap((digit, i) => at.flatMap(([dx, dy, long], k) => STROKES[digit][k] === '1'
    ? [box(long ? long + t : t, long ? t : h / 2 + t, 0.004, x + (i - (text.length - 1) / 2) * h * 0.86 + dx, y + dy, BACK + 0.016, CHALK)] : []));
}

/** 유리에는 위쪽부터 밤하늘이 비쳐요. */
const shine = (_x: number, y: number) => mix(GLASS, SKY, smoothstep(SILL.y, ROOF.y, y));

/** 창이 달린 윗부분: 칠한 기둥 위에 유리를 얹어요. */
function buildCabin(): THREE.BufferGeometry[] {
  const back = [[-SILL.w, SILL.y, SILL.back], [SILL.w, SILL.y, SILL.back], [ROOF.w, ROOF.y, ROOF.back], [-ROOF.w, ROOF.y, ROOF.back]] as const;
  const front = [[SILL.w, SILL.y, SILL.front], [-SILL.w, SILL.y, SILL.front], [-ROOF.w, ROOF.y, ROOF.front], [ROOF.w, ROOF.y, ROOF.front]] as const;
  const right = [back[1], front[0], front[3], back[2]] as const, left = [front[1], back[0], back[3], front[2]] as const;
  const all: [number, number] = [0, 1];
  return [
    ...[back, front, right, left].map((face) => pane(face, all, all, 0, PAINT)),
    loft([[ROOF.front - 0.05, ROOF.y - 0.02, ROOF.y + 0.005, ROOF.w - 0.03, 0.01], [ROOF.front + 0.06, ROOF.y - 0.03, ROOF.y + 0.03, ROOF.w + 0.012, 0.025],
      [ROOF.back - 0.08, ROOF.y - 0.03, ROOF.y + 0.03, ROOF.w + 0.012, 0.025], [ROOF.back + 0.04, ROOF.y - 0.02, ROOF.y + 0.005, ROOF.w - 0.03, 0.01]], PAINT),
    // 고무 테두리와 유리. 뒤 유리 밑동에는 눈이 남아 있어요.
    pane(back, [0.075, 0.925], [0.05, 0.95], 0.004, RUBBER), pane(back, [0.1, 0.9], [0.1, 0.91], 0.007, shine), pane(back, [0.1, 0.9], [0.05, 0.17], 0.012, SNOW),
    pane(front, [0.07, 0.93], [0.06, 0.94], 0.005, shine),
    ...([[right, [0.2, 0.5], [0.54, 0.86]], [left, [0.5, 0.8], [0.14, 0.46]]] as const).flatMap(([face, ...doors]) => doors.map((door) => pane(face, [...door], [0.09, 0.9], 0.005, shine))),
  ];
}

/** 뒤에서 본 90년대 세단의 차체. 바퀴와 등은 빼요. */
export function buildShell(): THREE.BufferGeometry {
  const w = CAR.halfWidth;
  return mergeGeometries([
    loft([[-2.12, 0.36, 0.68, 0.76, 0.01], [-2.06, 0.3, 0.74, 0.82, 0.015], [-1.6, 0.24, 0.83, w - 0.005, 0.03], [-0.95, 0.22, 0.89, w, 0.03], [0.2, 0.22, 0.91, w, 0], [1.4, 0.22, 0.92, w, 0.01],
      [1.8, 0.24, 0.92, w - 0.004, 0.018], [2.04, 0.28, 0.905, w - 0.015, 0.018], [BACK, 0.32, 0.875, w - 0.035, 0.01]], grimy(PAINT)),
    ...buildCabin(),
    // 앞뒤 범퍼와 옆 몰딩
    loft([[BACK - 0.16, 0.33, 0.555, w - 0.01, 0], [BUMPER - 0.03, 0.31, 0.56, w - 0.012, 0], [BUMPER, 0.34, 0.53, w - 0.05, 0]], grimy(PAINT)),
    box(1.6, 0.055, 0.02, 0, 0.455, BUMPER, PLASTIC),
    loft([[-BUMPER, 0.33, 0.5, w - 0.08, 0], [-2.16, 0.31, 0.53, w - 0.02, 0], [-1.96, 0.33, 0.52, w, 0]], grimy(PLASTIC)),
    // 뒤 판: 등 사이의 검은 띠, 번호판, 짐칸 덮개의 틈, 손잡이
    box(1.62, 0.17, 0.012, 0, 0.69, BACK, PLASTIC), box(0.36, 0.155, 0.012, 0, 0.685, BACK + 0.008, PLATE), box(1.5, 0.014, 0.012, 0, 0.8, BACK - 0.002, RUBBER), box(0.4, 0.025, 0.02, 0, 0.785, BACK + 0.004, STEEL),
    ...letter('27', 0, 0.735, 0.026), ...letter('3402', 0, 0.67, 0.06),
    // 바닥 밑과 배기관
    box(1.5, 0.16, 3.9, 0, 0.25, 0, RUBBER), tint(new THREE.CylinderGeometry(0.028, 0.028, 0.16, 10).rotateX(Math.PI / 2).translate(0.48, 0.27, BUMPER - 0.07), STEEL),
    drift(ROOF.w - 0.03, ROOF.front + 0.04, ROOF.back - 0.04, ROOF.y + 0.045, 0.1, 3), drift(0.72, SILL.back + 0.02, BACK - 0.05, 0.925, 0.07, 7),
    ...pair((side) => [
      box(0.012, 0.05, 2.9, side * w, 0.55, 0.05, PLASTIC),
      // 깜빡이와 후진등. 빨간 등은 켜지는 것이라 따로 있어요.
      box(0.09, 0.115, 0.012, side * 0.485, 0.69, BACK + 0.004, 0x6b3413), box(0.075, 0.115, 0.012, side * 0.4, 0.69, BACK + 0.004, 0x757b80),
      // 바퀴 집, 흙받기, 옆거울
      ...[-CAR.front, CAR.rear].map((z) => tint(new THREE.CircleGeometry(0.385, 24).rotateY((side * Math.PI) / 2).translate(side * (w + 0.004), CAR.wheelRadius + 0.01, z), RUBBER)),
      box(0.2, 0.24, 0.015, side * 0.77, 0.2, CAR.rear + 0.4, RUBBER), box(0.17, 0.11, 0.09, side * 0.92, 0.955, -0.66, PAINT), box(0.14, 0.08, 0.01, side * 0.925, 0.955, -0.612, SKY),
    ]),
  ]);
}

/** 차 밑 그늘. 없으면 눈 위에 떠 보여요. */
export const buildShade = () => tint(new THREE.PlaneGeometry(1.75, 4.3).rotateX(-Math.PI / 2).translate(0, 0.05, 0), 0x000000);

/** 휠 덮개의 홈 수. 홈이 있어야 구르는 것이 보여요. */
export const SLOTS = 5;
/** 한 장에 이보다 많이 구르면(rad) 홈이 다음 홈 자리를 지나쳐서 거꾸로 도는 것처럼 보여요. */
export const MOST_ROLL = (0.35 * 2 * Math.PI) / SLOTS;
/** 바퀴 하나. 굴대가 x축이고 바깥쪽이 +x예요. */
export function buildWheel(): THREE.BufferGeometry {
  const r = CAR.wheelRadius, steel = mix(STEEL, SALT, 0.5).multiplyScalar(0.8).getHex();
  return mergeGeometries([
    tint(new THREE.CylinderGeometry(r, r, 0.2, 22).rotateZ(Math.PI / 2), RUBBER),
    tint(new THREE.CylinderGeometry(0.15, r * 0.63, 0.02, 20).rotateZ(-Math.PI / 2).translate(0.105, 0, 0), steel),
    ...Array.from({ length: SLOTS }, (_, i) => box(0.006, 0.075, 0.05, 0.113, 0.118, 0, RUBBER).rotateX((i * 2 * Math.PI) / SLOTS)),
  ]);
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
  const u = (x * side - 0.67) / 0.135, v = (y - 0.69) / 0.0625;
  return new THREE.Color().setScalar((0.95 + 1.7 * Math.exp(-2.6 * u * u - 1.3 * v * v)) * (0.86 + 0.14 * Math.cos(u * 6 * Math.PI)));
};
/** 뒤쪽의 켜지는 등 한 쌍. 한쪽에서만 보이는 판이라, 차체가 옅어져도 앞 등이 뒤로 비치지 않아요. */
export const buildTails = () => mergeGeometries([-1, 1].map((side) => tint(new THREE.PlaneGeometry(0.27, 0.125, 24, 6).translate(side * 0.67, 0.69, BACK + 0.012), lens(side))));
export const buildHeadlamps = () => mergeGeometries([-1, 1].map((side) => new THREE.PlaneGeometry(0.3, 0.14).rotateY(Math.PI).translate(side * 0.6, 0.62, -2.135)));

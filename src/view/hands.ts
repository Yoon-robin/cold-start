import * as THREE from 'three';
import { batch, group, part, range, skin, TAU, tube, type Point } from './cabin-parts.ts';
import type { Finishes } from './cabin-finish.ts';
import { smoothstep } from '../sim/random.ts';

/**
 * 핸들을 감는 두 손(rad). 언제나 한 손은 테를 쥐고 같이 돌아요.
 * 도는 쪽 손이 pull까지 끌어내리고, 반대 손은 both까지 같이 가다가 테를 흘려보내고, push부터 다시 쥐고 밀어 올려요.
 */
const GRIP = { both: 0.25, push: 1.25, pull: 1.35, ease: 0.15 } as const;
/** 테를 흘려보내는 손이 떨어지는 거리(mm) */
const LOOSE = 9;
const UP = new THREE.Vector3(0, 1, 0);
const WRIST = new THREE.Vector3(44, -47, 44);
/** 기어봉을 쥔 손의 방향(핸들 축에서 본). 핸들이 누운 만큼 세워요. */
const AT_LEVER = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.3, 0, -0.12));
/** 기어봉으로 갈 때 팔꿈치가 물러나는 만큼 */
const ELBOW_BACK = new THREE.Vector3(135, -15, 120);
type Section = [x: number, y: number, z: number, width: number, depth: number];

// x는 테 바깥쪽, y는 검지 쪽, z는 운전자 쪽이에요. 엄지와 손끝은 테의 곡률을 따라가요.
function glove(m: Finishes, radius: number) {
  const g = new THREE.Group();
  const hide = 0x57392a, piping = 0x34201a, thread = 0xc1926a;
  // 손 안쪽은 테에 눌리므로 중심선에서 가죽 두께만큼 거리를 남겨요.
  function contact(x: number, y: number, z: number): Point {
    const r = Math.hypot(radius + x, y);
    const distance = Math.hypot(r - radius, z);
    if (distance >= 16.2) return [x, y, z];
    const k = 16.2 / distance;
    const scale = (radius + (r - radius) * k) / r;
    return [(radius + x) * scale - radius, y * scale, z * k];
  }
  const palm: Section[] = [
    [44, -59, 46, 19, 15], [43, -53, 45, 30, 22], [41, -45, 39, 33, 25],
    [38, -41, 36, 31, 23], [37, -38, 35, 33, 25], [34, -33, 30, 33, 25],
    [32, -27, 25, 32, 25], [31, -20, 21, 31, 24], [30, -14, 18, 30, 24],
    [29, -6, 16, 29, 24], [28, 3, 14, 28, 24], [26, 10, 12, 27, 23],
    [25, 18, 10, 25, 22], [23, 25, 8, 21, 19], [22, 31, 7, 17, 16],
    [21, 35, 6, 12, 12], [20, 37, 6, 6, 7], [20, 38, 6, 1, 1],
  ];
  const back = (i: number, a: number, lift = 0): Point => {
    const [x, y, z, w, d] = palm[i];
    const crease = 1.3 * Math.sin(i * 2.36 + a * 2) + 0.7 * Math.sin(a * 6 + i * 0.48);
    const dx = (w + lift + crease) * Math.cos(a), dz = (d + lift + crease) * Math.sin(a);
    const X = x + dx * 0.72 + dz * 0.69, Z = z - dx * 0.69 + dz * 0.72;
    return contact(X, y + Math.sin(a * 3 + i) * 0.8, Z);
  };
  part(g, m.hide, skin(palm.map((_, i) => range(23).map(t => back(i, t * TAU * 23 / 24))), true, true), hide);
  for (const a of [0.58, 1.94]) {
    const line = palm.slice(1, 16).map((_, i) => back(i + 1, a + Math.sin(i * 0.38) * 0.12, 0.3));
    part(g, m.hide, tube(line, 0.77, 5, 22), piping);
    part(g, m.hide, tube(line.map(([x, y, z]) => [x - 0.8, y, z + 0.7]), 0.36, 4, 22), thread);
  }
  for (let i = 6; i < 14; i++) for (let j = 0; j < 3; j++) {
    part(g, m.hide, new THREE.SphereGeometry(0.96, 6, 4).translate(...back(i, 0.99 + j * 0.26 + 0.08 * (i % 2), 0.05)), 0x190f0c);
  }
  for (const i of [3, 4, 7, 10, 13]) {
    part(g, m.hide, tube(range(10).map(t => back(i, 0.3 + t * (i < 5 ? 2.4 : 0.85), 0.35)), i < 5 ? 0.9 : 0.55, 5), 0x442c21);
  }

  // 마디마다 두께와 굽힘 방향을 따로 잡아 접히는 쪽에 주름을 만들어요.
  function finger(sections: Section[], axis: THREE.Vector3, isThumb: boolean) {
    const centres = sections.map(([x, y, z]) => new THREE.Vector3(x - y * y / (2 * radius), y, z));
    const rings = sections.map(([, , , w, d], i) => {
      const tangent = centres[Math.min(i + 1, centres.length - 1)].clone().sub(centres[Math.max(i - 1, 0)]).normalize();
      const b = tangent.clone().cross(axis).normalize(), a = b.clone().cross(tangent);
      return range(13).map(t => {
        const angle = t * TAU * 13 / 14;
        const p = centres[i].clone().addScaledVector(a, Math.cos(angle) * w).addScaledVector(b, Math.sin(angle) * d);
        return contact(p.x, p.y, p.z);
      });
    });
    part(g, m.hide, skin(rings, true, true), isThumb ? 0x694936 : 0x50352a);
    for (const j of isThumb ? [1, 6] : [0]) {
      const edge = rings.map(row => row[j]);
      part(g, m.hide, tube(edge, 0.62, 5, 18), piping);
      if (isThumb) part(g, m.hide, tube(edge.map(([x, y, z]) => [x, y, z + 0.5]), 0.3, 4, 18), thread);
    }
    if (isThumb) {
      const seam = rings.slice(2, 14).map(row => row[11]);
      part(g, m.hide, tube(seam, 0.75, 5, 18), piping);
      part(g, m.hide, tube(seam.map(([x, y, z]) => [x + 0.4, y, z + 0.62]), 0.39, 4, 18), thread);
      for (const i of [5, 8, 9]) {
        const fold = rings[i].slice(11).concat(rings[i + 1].slice(0, 2));
        part(g, m.hide, tube(fold, 0.44, 4, 6), 0x4c3022);
      }
    }
  }
  [27, 8, -11, -29].forEach((y, i) => {
    const l = [0, 2, 0, -3][i], r = [10.8, 11, 10.4, 9.4][i];
    finger([
      [33, y, 12, r, 13], [33, y, 1, r, 13], [29, y, -11, r, 12], [23, y, -18, r, 11],
      [13, y, -24, r, 10], [5, y, -25, r - 0.7, 9.2], [-1, y, -25, r, 10],
      [-12 - l, y, -22, r, 10], [-18 - l, y, -17, r - 0.8, 9], [-22 - l, y, -10, r, 9],
      [-24 - l, y, -4, r - 1, 8], [-24 - l, y, 1, r - 2, 6.5], [-23 - l, y, 4, 5, 4], [-23 - l, y, 5, 1, 1],
    ], UP, false);
  });
  finger([
    [28, -23, 28, 18, 14], [21, -12, 29, 20, 16], [14, 0, 28, 19, 16], [6, 10, 27, 16, 14],
    [1, 17, 26, 14, 12], [-2, 20, 26, 14.5, 13], [-6, 26, 25, 13.3, 12], [-9, 33, 23, 12.6, 11],
    [-10, 37, 22, 12, 10], [-11, 40, 21, 12.7, 11], [-15, 47, 19, 12, 10.5],
    [-17, 53, 17, 11, 10], [-19, 58, 14, 8.6, 8], [-20, 61, 12, 6, 5], [-21, 63, 11, 1, 1],
  ], new THREE.Vector3(1, 0, 0), true);
  batch(g);
  return g;
}

function sleeve(m: Finishes, side: number) {
  const arm = new THREE.Group();
  const ring = (height: number, radius: number, folds: number, n = 32) =>
    Array.from({ length: n }, (_, j): Point => {
      const a = j * TAU / n;
      const t = height * 0.026 + side * 1.7;
      const wave = Math.sin(a * 3 + t) * 0.58 + Math.sin(5 * a - t * 0.68) * 0.32 + Math.cos(8 * a + t * 1.7) * 0.22;
      const r = radius + folds * wave;
      return [Math.cos(a) * r, (height + folds * (Math.sin(a * 2 + t * 0.6) + 0.6 * Math.cos(a - t))) / 410, Math.sin(a) * r * 0.92];
    });
  const cuff = [[-12, 24], [-10, 32], [-6, 35], [-3, 34], [2, 35], [26, 34], [29, 36], [35, 34], [40, 31]];
  part(arm, m.cloth, skin(cuff.map(([h, r]) => ring(h, r, 1)), true, true), 0x282a2c);
  const rows = [[25, 32, 1], [27, 40, 2], [32, 44, 3], [36, 43, 3], [39, 46, 3], [51, 49, 5], [62, 48, 6],
    [69, 44, 6], [76, 50, 7], [94, 55, 8], [108, 54, 9], [118, 48, 9], [123, 47, 9], [129, 52, 9],
    [149, 57, 10], [175, 60, 8], [190, 56, 8], [196, 53, 8], [203, 58, 8], [241, 64, 7], [264, 63, 8],
    [278, 58, 8], [286, 61, 7], [311, 69, 8], [347, 71, 9], [374, 66, 9], [394, 69, 8], [430, 72, 8]];
  const surface = rows.map(([h, r, f]) => ring(h, r, f));
  const jacket = skin(surface, true);
  surface.forEach((row, i) => row.forEach(([, y], j) => {
    jacket.attributes.uv.setXY(i * row.length + j, j / row.length * 3, y * 4.1);
  }));
  part(arm, m.nylon, jacket, 0x414b57);
  for (const j of side < 0 ? [5, 6] : [10, 11]) {
    const welt = surface.map(row => [row[j], row[j + 1]].map(([x, y, z], k): Point => {
      const blend = k ? 0.19 : 0;
      return [x * blend + row[j][0] * (1.014 - blend), y * blend + row[j][1] * (1 - blend), z * blend + row[j][2] * (1.014 - blend)];
    }));
    part(arm, m.cloth, skin(welt), 0x242c33);
  }
  for (const i of [2, 4, 12, 17]) part(arm, m.cloth, skin([ring(rows[i][0], rows[i][1] + 0.65, rows[i][2]), ring(rows[i][0] + 1.5, rows[i][1] + 1, rows[i][2])], true), 0x192430);
  batch(arm);
  return arm;
}

/** 핸들이 spin만큼 돌았을 때 그 손이 제자리에서 간 각과, 테를 놓은 정도 0..1 */
export function gripAt(spin: number, isRight: boolean): { turn: number; loose: number } {
  const t = Math.abs(spin), { both, push, pull, ease } = GRIP;
  const isPulling = isRight === spin < 0;
  const turn = isPulling ? Math.min(t, pull) : Math.min(t, both) + Math.max(0, t - push);
  const loose = isPulling ? smoothstep(pull, pull + ease, t) : smoothstep(both, both + ease, t) * smoothstep(push, push - ease, t);
  return { turn: Math.sign(spin) * turn, loose };
}

export class Hands {
  readonly group = new THREE.Group();
  private readonly sides: { angle: number; elbow: THREE.Vector3; hand: THREE.Group; arm: THREE.Group }[];
  private readonly radius: number;

  constructor(radius: number, m: Finishes) {
    this.radius = radius;
    const right = glove(m, radius);
    this.sides = [-1, 1].map(side => {
      const hand = group(this.group);
      const palm = side < 0 ? right.clone() : right;
      palm.scale.y = side;
      hand.add(palm);
      const arm = sleeve(m, side);
      this.group.add(arm);
      return { angle: side < 0 ? Math.PI - 0.62 : 0.585, elbow: new THREE.Vector3(side * 295, -315, 300), hand, arm };
    });
    this.update(0, 0, new THREE.Vector3());
  }

  /** reach는 오른손이 핸들(0)에서 기어봉(1)까지 간 정도, lever는 기어봉의 자리(핸들 축에서 본) */
  update(spin: number, reach: number, lever: THREE.Vector3) {
    for (const { angle, elbow, hand, arm } of this.sides) {
      const isRight = angle < 1.5;
      const { turn, loose } = gripAt(spin, isRight), at = angle + turn, out = this.radius + LOOSE * loose;
      hand.position.set(Math.cos(at) * out, Math.sin(at) * out, 0);
      hand.rotation.set(0, 0, at);
      if (isRight && reach > 0) {
        // 테와 계기판을 뚫지 않게 운전자 쪽으로 둥글게 떼어 옮겨요.
        hand.position.lerp(lever, reach).z += 200 * reach * (1 - reach);
        hand.quaternion.slerp(AT_LEVER, reach);
      }
      arm.position.copy(WRIST);
      if (!isRight) arm.position.y *= -1;
      arm.position.applyQuaternion(hand.quaternion).add(hand.position);
      const way = elbow.clone();
      if (isRight) way.addScaledVector(ELBOW_BACK, reach);
      way.sub(arm.position);
      arm.scale.y = way.length();
      arm.quaternion.setFromUnitVectors(UP, way.normalize());
    }
  }
}

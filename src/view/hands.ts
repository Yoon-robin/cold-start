import * as THREE from 'three';
import { batch, group, part, skin, TAU, tube, type Point } from './cabin-parts.ts';
import type { Finishes } from './cabin-finish.ts';
import { gloveSkin, seam, WRIST } from './glove.ts';
import { smoothstep } from '../sim/random.ts';

/**
 * 핸들을 감는 두 손(rad). 언제나 한 손은 테를 쥐고 같이 돌아요.
 * 도는 쪽 손이 pull까지 끌어내리고, 반대 손은 both까지 같이 가다가 테를 흘려보내고, push부터 다시 쥐고 밀어 올려요.
 */
const GRIP = { both: 0.25, push: 1.25, pull: 1.35, ease: 0.15 } as const;
/** 테를 흘려보내는 손이 떨어지는 거리(mm) */
const LOOSE = 9;
const UP = new THREE.Vector3(0, 1, 0);
/** 기어봉을 쥔 손의 방향(핸들 축에서 본). 핸들이 누운 만큼 세워요. */
const AT_LEVER = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.3, 0, -0.12));
/** 기어봉으로 갈 때 팔꿈치가 물러나는 만큼 */
const ELBOW_BACK = new THREE.Vector3(135, -15, 120);

/** 까만 가죽과 천도 빛의 3~4%는 되비춰요. 이보다 어두우면 주름이 다 사라져서 까만 덩어리로 보여요. */
const LEATHER = 0x303237, FABRIC = 0x3b3d43, SUIT = 0x242832;

function glove(m: Finishes, radius: number) {
  const g = new THREE.Group();
  part(g, m.cloth, gloveSkin(radius, new THREE.Color(LEATHER), new THREE.Color(FABRIC)));
  for (const a of [20, 1, -17]) part(g, m.cloth, tube(seam(radius, a, -66, -4), 1.1, 4, 16), 0x6f6a5e);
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
  // 장갑의 덮개. 손목에서 나팔처럼 벌어져 소매를 덮고, 손등 쪽에 띠를 둘렀어요.
  const cuff: [rings: number[][], tint: number][] = [
    [[[-14, 23], [-10, 31], [-4, 33], [8, 33], [20, 37], [30, 42]], LEATHER], [[[30, 42.4], [39, 46.4]], 0x62656b], [[[39, 46.4], [45, 49]], 0x5a1210],
    [[[45, 49], [54, 53]], 0x62656b], [[[54, 52.6], [66, 57], [68, 56], [66, 54], [48, 46]], LEATHER],
  ];
  for (const [rings, tint] of cuff) part(arm, m.cloth, skin(rings.map(([h, r]) => ring(h, r, 1.6)), true), tint);
  const rows = [[44, 38, 2], [56, 44, 4], [66, 47, 5], [76, 50, 7], [94, 55, 8], [108, 54, 9], [118, 48, 9], [123, 47, 9], [129, 52, 9],
    [149, 57, 10], [175, 60, 8], [190, 56, 8], [196, 53, 8], [203, 58, 8], [241, 64, 7], [264, 63, 8],
    [278, 58, 8], [286, 61, 7], [311, 69, 8], [347, 71, 9], [374, 66, 9], [394, 69, 8], [430, 72, 8]];
  const surface = rows.map(([h, r, f]) => ring(h, r, f));
  const jacket = skin(surface, true);
  surface.forEach((row, i) => row.forEach(([, y], j) => {
    jacket.attributes.uv.setXY(i * row.length + j, j / row.length * 3, y * 4.1);
  }));
  part(arm, m.cloth, jacket, SUIT);
  for (const j of [22, 23, 24]) {
    const welt = surface.map(row => [row[j], row[j + 1]].map(([x, y, z], k): Point => {
      const blend = k ? 1 : 0;
      return [x * blend + row[j][0] * (1.014 - blend), y * blend + row[j][1] * (1 - blend), z * blend + row[j][2] * (1.014 - blend)];
    }));
    part(arm, m.cloth, skin(welt), 0x3f100d);
  }
  for (const i of [7, 12]) part(arm, m.cloth, skin([ring(rows[i][0], rows[i][1] + 0.65, rows[i][2]), ring(rows[i][0] + 1.5, rows[i][1] + 1, rows[i][2])], true), 0x1c1f27);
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
      return { angle: side < 0 ? Math.PI - 0.51 : 0.47, elbow: new THREE.Vector3(side * 295, -315, 300), hand, arm };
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

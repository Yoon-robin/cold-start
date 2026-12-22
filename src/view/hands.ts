import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const UP = new THREE.Vector3(0, 1, 0);
/** 핸들을 크게 돌려도 손은 이만큼만 따라가고, 그다음은 고쳐 잡아요. */
const FOLLOW = 0.36;

type Point = [number, number, number];
/** 손의 뼈대: 굵기와 두 끝(m). 테의 한 점이 원점이고 x가 바깥쪽, y가 테를 따라 위쪽, z가 운전자 쪽이에요. */
const BONES: [radius: number, from: Point, to: Point][] = [
  [0.0185, [0.024, 0.016, 0.006], [0.026, -0.022, 0.008]],
  [0.0145, [0.03, 0.02, 0.0], [0.031, -0.024, 0.0]],
  // 손가락은 테 뒤로 감아 돌아서 끝만 안쪽에 보여요.
  ...[0.027, 0.0095, -0.008, -0.025].flatMap((y, i): [number, Point, Point][] => {
    const long = [0.94, 1, 0.97, 0.86][i];
    return [[0.0105, [0.03, y, 0.004], [0.016, y, -0.021]], [0.0102, [0.016, y, -0.021], [-0.013 * long, y, -0.02]], [0.0094, [-0.013 * long, y, -0.02], [-0.021 * long, y - 0.001, -0.004]]];
  }),
  [0.0135, [0.027, 0.0, 0.019], [0.01, 0.034, 0.0195]],
  [0.0112, [0.01, 0.034, 0.0195], [0.0, 0.062, 0.016]],
  [0.0225, [0.027, -0.02, 0.01], [0.046, -0.05, 0.028]],
  // 소맷부리로 들어가는 장갑 끝단
  [0.0265, [0.047, -0.049, 0.029], [0.052, -0.057, 0.034]],
];

/** 뼈마다 만든 알약 모양을, 모두를 부드럽게 이은 한 겉면 위로 옮겨요. 마디가 끊겨 보이지 않아요. */
function buildGlove(): THREE.BufferGeometry {
  const bones = BONES.map(([radius, from, to]) => ({ radius, from: new THREE.Vector3(...from), way: new THREE.Vector3(...to).sub(new THREE.Vector3(...from)) }));
  const v = new THREE.Vector3();
  const far = (p: THREE.Vector3): number => {
    let sum = 0;
    for (const { radius, from, way } of bones) {
      v.copy(p).sub(from);
      sum += Math.exp(-(v.addScaledVector(way, -THREE.MathUtils.clamp(v.dot(way) / way.lengthSq(), 0, 1)).length() - radius) / 0.0021);
    }
    return -Math.log(sum) * 0.0021;
  };
  const slope = (p: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 => {
    const q = p.clone(), e = 0.0006;
    for (const axis of ['x', 'y', 'z'] as const) { q[axis] += e; out[axis] = far(q); q[axis] -= 2 * e; out[axis] -= far(q); q[axis] += e; }
    return out.normalize();
  };
  const glove = mergeGeometries(bones.map(({ radius, from, way }) => new THREE.CapsuleGeometry(radius, way.length(), 8, 16, 5)
    .applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, way.clone().normalize())).translate(from.x + way.x / 2, from.y + way.y / 2, from.z + way.z / 2)));
  const { position, normal } = glove.attributes, p = new THREE.Vector3(), n = new THREE.Vector3();
  for (let i = 0; i < position.count; i++) {
    p.fromBufferAttribute(position, i);
    for (let k = 0; k < 3; k++) p.addScaledVector(slope(p, n), -far(p));
    position.setXYZ(i, p.x, p.y, p.z);
    slope(p, n);
    normal.setXYZ(i, n.x, n.y, n.z);
  }
  return glove;
}

/** 핸들을 잡은 두 손과 팔 */
export class Hands {
  readonly group = new THREE.Group();
  private readonly sides: { angle: number; elbow: THREE.Vector3; hand: THREE.Group; arm: THREE.Mesh }[];
  private readonly centre: THREE.Vector3;
  private readonly tilt: number;
  private readonly radius: number;

  constructor(centre: THREE.Vector3, tilt: number, radius: number) {
    this.centre = centre;
    this.tilt = tilt;
    this.radius = radius;
    const leather = new THREE.MeshStandardMaterial({ color: 0x4d3526, emissive: 0x4d3526, emissiveIntensity: 0.012, roughness: 0.82 });
    const jacket = new THREE.MeshStandardMaterial({ color: 0x2b3446, emissive: 0x2b3446, emissiveIntensity: 0.012, roughness: 0.95 });
    const glove = buildGlove();
    // 소매: 좁은 소맷부리에서 부풀어 팔꿈치로 갈수록 굵어지고, 누빈 주름이 져요.
    const sleeve = new THREE.LatheGeometry(Array.from({ length: 33 }, (_, i) => new THREE.Vector2(i < 4 ? 0.031 + (i % 2) * 0.0015 : 0.038 + i * 0.0008 + Math.sqrt(Math.abs(Math.sin(i * 0.62))) * 0.006, i / 32)), 20);
    this.sides = ([[-1, 2.72], [1, 0.42]] as const).map(([side, angle]) => {
      const hand = new THREE.Group();
      hand.add(new THREE.Mesh(side > 0 ? glove : glove.clone().scale(1, -1, 1), leather));
      // 뒤집은 왼손은 면의 앞뒤도 뒤집혀요.
      if (side < 0) { const { index } = (hand.children[0] as THREE.Mesh).geometry as THREE.BufferGeometry; index?.array.reverse(); }
      const arm = new THREE.Mesh(sleeve, jacket);
      this.group.add(hand, arm);
      return { angle, elbow: new THREE.Vector3(centre.x + side * 0.31, centre.y - 0.17, centre.z + 0.4), hand, arm };
    });
    this.update(0);
  }

  /** spin은 핸들이 돌아간 각(rad) */
  update(spin: number): void {
    const place = (angle: number, radius: number, z: number) => new THREE.Vector3(Math.cos(angle) * radius, Math.sin(angle) * radius, z).applyAxisAngle(new THREE.Vector3(1, 0, 0), this.tilt).add(this.centre);
    for (const { angle, elbow, hand, arm } of this.sides) {
      const at = angle + spin * FOLLOW;
      hand.position.copy(place(at, this.radius, 0));
      hand.rotation.set(this.tilt, 0, at);
      const isLeft = angle > 1.5;
      const wrist = new THREE.Vector3(0.044, isLeft ? 0.045 : -0.045, 0.027).applyEuler(hand.rotation).add(hand.position);
      const way = elbow.clone().sub(wrist);
      arm.position.copy(wrist);
      arm.scale.set(1, way.length(), 1);
      arm.quaternion.setFromUnitVectors(UP, way.normalize());
    }
  }
}

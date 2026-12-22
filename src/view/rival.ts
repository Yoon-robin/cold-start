import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CAR } from '../sim/car.ts';
import { smoothstep } from '../sim/random.ts';
import type { Road } from '../sim/road.ts';
import { findMark } from '../sim/trace.ts';

// 뒤따르는 차의 전조등을 똑바로 받는 면이라 실제 색보다 어둡게 둬야 꼬리등이 묻히지 않아요.
const PAINT = 0x121a22, GLASS = 0x050608, RUBBER = 0x070708, SNOW = 0x4c5864, PLATE = 0x3d4f45;

function tint(g: THREE.BufferGeometry, hex: number): THREE.BufferGeometry {
  const { r, g: green, b } = new THREE.Color(hex);
  const n = g.getAttribute('position').count;
  return g.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: n }, () => [r, green, b]).flat(), 3));
}

/** 옆모습 [뒤쪽 z, 높이 y]를 차 너비로 늘린 덩어리 */
function slab(side: [number, number][], halfWidth: number, hex: number, bevel = 0.05): THREE.BufferGeometry {
  const shape = new THREE.Shape(side.map(([z, y]) => new THREE.Vector2(z, y)));
  return tint(new THREE.ExtrudeGeometry(shape, { depth: (halfWidth - bevel) * 2, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2 })
    .translate(0, 0, bevel - halfWidth).rotateY(-Math.PI / 2), hex);
}

/** 내 최고 기록의 차. 부딪히지 않고, 겹치면 앞이 안 보이니 가까워질수록 옅어져요. */
export class Rival {
  readonly group = new THREE.Group();
  trace: readonly number[] = [];
  private readonly shell = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, transparent: true });
  private readonly red = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.9, 0.05, 0.03), transparent: true });
  private readonly white = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.6, 2.3, 1.7), transparent: true });

  constructor() {
    // 한쪽에서만 보이는 판이라, 차체가 옅어져도 앞 등이 뒤로 비치지 않아요.
    const lamps = (w: number, h: number) => mergeGeometries([-1, 1].map((side) => new THREE.PlaneGeometry(w, h).translate(side * (CAR.halfWidth - w / 2 - 0.06), 0, 0)));
    const wheels = [-CAR.front, CAR.rear].flatMap((z) => [-1, 1].map((side) => tint(
      new THREE.CylinderGeometry(CAR.wheelRadius, CAR.wheelRadius, 0.2, 18).rotateZ(Math.PI / 2).translate(side * 0.75, CAR.wheelRadius, z).toNonIndexed(), RUBBER)));
    const shell = mergeGeometries([
      slab([[-2.1, 0.28], [2.1, 0.28], [2.13, 0.8], [1.45, 0.88], [-0.95, 0.86], [-2.05, 0.72]], CAR.halfWidth, PAINT),
      slab([[-0.98, 0.86], [1.5, 0.88], [1.02, 1.3], [-0.28, 1.32]], CAR.halfWidth - 0.13, GLASS),
      slab([[-0.3, 1.33], [1.04, 1.31], [0.98, 1.4], [-0.2, 1.42]], CAR.halfWidth - 0.17, SNOW, 0.04),
      slab([[1.62, 0.9], [2.1, 0.84], [2.06, 0.9], [1.66, 0.96]], CAR.halfWidth - 0.12, SNOW, 0.03),
      slab([[-2.18, 0.34], [2.18, 0.34], [2.18, 0.48], [-2.18, 0.48]], CAR.halfWidth, RUBBER, 0.02),
      tint(new THREE.PlaneGeometry(0.36, 0.15).toNonIndexed().translate(0, 0.62, 2.2), PLATE),
      ...wheels,
    ]);
    this.group.add(
      new THREE.Mesh(shell, this.shell),
      new THREE.Mesh(lamps(0.36, 0.13).translate(0, 0.69, 2.21), this.red),
      new THREE.Mesh(lamps(0.3, 0.14).rotateY(Math.PI).translate(0, 0.6, -2.21), this.white),
    );
    this.group.rotation.order = 'YXZ';
    this.group.visible = false;
  }

  update(road: Road, time: number, mine: number): void {
    const mark = findMark(this.trace, time);
    const gap = mark ? Math.abs(mark.s - mine) : 0;
    const shown = smoothstep(3.5, 8, gap);
    this.group.visible = shown > 0 && mark !== null && mark.s < road.end;
    if (!mark || !this.group.visible) return;
    const p = road.at(mark.s), psi = p.psi + mark.turn;
    const x = p.x + Math.cos(p.psi) * mark.lat, z = p.z + Math.sin(p.psi) * mark.lat;
    const height = (ahead: number) => road.height(x + Math.sin(psi) * ahead, z - Math.cos(psi) * ahead, { s: mark.s + ahead, lat: mark.lat, index: 0 });
    const front = height(CAR.front), rear = height(-CAR.rear);
    this.group.position.set(x, (front + rear) / 2, z);
    this.group.rotation.set(Math.atan2(front - rear, CAR.front + CAR.rear), -psi, 0);
    this.shell.opacity = this.red.opacity = this.white.opacity = shown;
  }
}

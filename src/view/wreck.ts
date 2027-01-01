import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CAR } from '../sim/car.ts';
import { noise1, smoothstep } from '../sim/random.ts';
import { findRest, type Road } from '../sim/road.ts';
import { FULL_BEAM } from './other.ts';
import type { Lamp } from './roadside.ts';
import { livery, MY_NUMBER, buildShell, buildTails } from './rally.ts';
import { SHINE } from './snowfall.ts';
import { paintGlow } from './textures.ts';

const AMBER = new THREE.Color(1, 0.36, 0.03), DRIFT = 0xc3ccd6;

/** 눈이 쌓인 둔덕. 가운데(x, y, z)에서 w·h·l만큼 퍼져요. */
function mound(x: number, y: number, z: number, w: number, h: number, l: number): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(2, 2, 22, 22).rotateX(-Math.PI / 2), at = g.getAttribute('position');
  for (let i = 0; i < at.count; i++) {
    const u = at.getX(i), v = at.getZ(i), lump = 0.8 + 0.3 * noise1(u * 2.3 + v * 1.7 + x * 9, 4) + 0.14 * noise1(u * 5 - v * 6 + z * 7, 8);
    at.setXYZ(i, x + u * w, y + h * lump * smoothstep(1, 0.15, Math.hypot(u, v)) - 0.03, z + v * l);
  }
  g.computeVertexNormals();
  return g;
}

/** "무한 주행"에서 지난번에 가장 멀리 간 자리. 눈에 묻힌 내 차가 비상등을 깜박이며 서 있어요. */
export class Wreck {
  readonly group = new THREE.Group();
  private s = 0;
  /** 아직 거기까지 놓이지 않은 길 */
  private road: Road | null = null;
  private readonly shell = new THREE.MeshLambertMaterial({ vertexColors: true, map: livery(), transparent: true });
  private readonly snow = new THREE.MeshLambertMaterial({ color: DRIFT, transparent: true });
  private readonly lamp = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true });
  private readonly glow = new THREE.SpriteMaterial({ map: paintGlow(), ...SHINE, depthWrite: false, fog: true });
  private readonly halos: THREE.Sprite[];

  constructor() {
    // 지붕, 앞 덮개, 뒷유리 아래와 차 둘레
    const snow = [mound(0, 1.401, 0.49, 0.62, 0.062, 0.61), mound(0, 0.8, -1.5, 0.95, 0.34, 0.95), mound(0, 0.975, 1.775, 0.71, 0.123, 0.265),
      mound(-1, 0.05, -0.5, 1.15, 0.72, 3), mound(1, 0.05, 0.2, 1.2, 0.85, 3.2), mound(0, 0.05, -2.4, 1.8, 0.85, 1.5), mound(0.25, 0.05, 2.7, 1.5, 0.42, 1.1)];
    this.halos = [-1, 1].map((side) => new THREE.Sprite(this.glow).translateX(side * 0.65).translateY(0.79).translateZ(2.13));
    this.group.add(new THREE.Mesh(buildShell(MY_NUMBER), this.shell), new THREE.Mesh(mergeGeometries(snow), this.snow), new THREE.Mesh(buildTails(), this.lamp), ...this.halos);
    this.group.rotation.order = 'YXZ';
    this.group.visible = false;
  }

  /** distance(m)는 지난번에 간 거리. 0이면 아무것도 세우지 않아요. */
  place(road: Road, distance: number): void {
    this.s = distance;
    this.road = distance ? road : null;
    this.group.visible = false;
  }

  /** 길이 그 자리까지 놓인 뒤에 세워요. 출발하기 전에 먼 길을 한꺼번에 놓으면 오래 멈춰요. */
  private settle(road: Road): void {
    const { s, lat } = findRest(road, this.s), p = road.at(s);
    this.road = null;
    this.s = s;
    const x = p.x + Math.cos(p.psi) * lat, z = p.z + Math.sin(p.psi) * lat;
    const y = (ahead: number) => road.height(x + Math.sin(p.psi) * ahead, z - Math.cos(p.psi) * ahead, { s: s + ahead, lat, index: 0 });
    this.group.position.set(x, (y(CAR.front) + y(-CAR.rear)) / 2 - 0.16, z);
    // 길가로 미끄러져 앞머리가 비탈에 박힌 모습
    this.group.rotation.set(Math.atan2(y(CAR.front) - y(-CAR.rear), CAR.front + CAR.rear) + 0.05, -p.psi - Math.sign(lat) * 0.16, -Math.sign(lat) * 0.07);
    this.group.updateMatrixWorld();
  }

  /** 비상등이 내는 빛. 흔들림을 끈 사람에게는 깜박이지 않아요. */
  update(now: number, eye: THREE.Vector3, s: number, shake: number): Lamp[] {
    if (this.road && this.road.end > this.s + 20) this.settle(this.road);
    if (this.road) return [];
    const gap = this.group.position.distanceTo(eye), shown = smoothstep(2.5, 5, gap);
    this.group.visible = this.s > 0 && Math.abs(this.s - s) < 260 && shown > 0;
    if (!this.group.visible) return [];
    const beat = (now * 1.35) % 1, lit = shake ? smoothstep(0, 0.07, beat) * smoothstep(0.62, 0.48, beat) : 0.8;
    this.lamp.color.copy(AMBER).multiplyScalar(0.25 + 3.4 * lit);
    this.glow.color.copy(AMBER).multiplyScalar(2.6 * lit * shown);
    for (const halo of this.halos) halo.scale.setScalar(0.8 + gap * 0.035);
    this.shell.color.setScalar(Math.min(1, 0.12 + (gap / FULL_BEAM) ** 1.45));
    this.snow.color.set(DRIFT).multiplyScalar(Math.min(1, 0.3 + gap / FULL_BEAM));
    this.shell.opacity = this.snow.opacity = this.lamp.opacity = shown;
    const at = new THREE.Vector3(0, 1.9, 3.4).applyMatrix4(this.group.matrixWorld);
    return lit > 0 ? [{ at, color: AMBER, power: 13 * lit, d: Math.abs(this.s - s) }] : [];
  }
}

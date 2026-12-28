import * as THREE from 'three';
import type { Course } from '../sim/drive.ts';
import { DEER, deerInSight, isFleeing, SCARE, type Deer as Place } from '../sim/deer.ts';
import { clamp, smoothstep } from '../sim/random.ts';
import type { Burst } from './burst.ts';
import { poseDeer, buildDeer, type DeerModel } from './deerModel.ts';
import { SHINE } from './snowfall.ts';
import { paintGlow } from './textures.ts';

const SEEN = 190;

/** 길가에 나온 고라니. 멀리서는 눈만 반짝이고, 다가가면 고개를 들었다가 길을 건너 숲으로 뛰어들어요. */
export class Deer {
  readonly group = new THREE.Group();
  private readonly model: DeerModel;
  private readonly shine: THREE.SpriteMaterial;
  private readonly eyes: THREE.Sprite[];
  private place: Place | null = null;
  private course: Course | null = null;
  /** 놀란 뒤 지난 시간(초)과 그때 차까지의 거리(m). 가만히 있으면 null */
  private scare: { time: number; gap: number } | null = null;
  private alert = 0;

  constructor() {
    this.model = buildDeer();
    this.shine = new THREE.SpriteMaterial({ map: paintGlow(), ...SHINE, depthWrite: false, fog: true });
    this.eyes = this.model.eyes.map(() => new THREE.Sprite(this.shine));
    this.group.add(this.model.group, ...this.eyes);
    this.model.group.rotation.order = 'YXZ';
  }

  /** 그림자 재질을 입힌 견본. 셰이더를 미리 준비하는 데 써요. */
  buildSample(): THREE.Mesh { return new THREE.Mesh(new THREE.PlaneGeometry(), this.model.shade); }

  /** beam은 전조등의 세기 0..1, eye는 카메라의 자리, cars는 함께 달리는 차들이에요. */
  update(dt: number, now: number, course: Course, s: number, speed: number, beam: number, eye: THREE.Vector3, cars: readonly THREE.Object3D[], burst: Burst): void {
    const place = deerInSight(course.road, course.forest, s);
    if (place !== this.place || course !== this.course) { this.scare = null; this.alert = 0; }
    this.place = place;
    this.course = course;
    const gap = place ? place.s - s : Infinity;
    if (this.scare && gap > this.scare.gap + 5) this.scare = null;
    const { scare } = this, run = scare ? Math.max(0, scare.time - SCARE.crouch) * SCARE.speed : 0;
    this.group.visible = gap < SEEN && gap > -60 && run < DEER.run;
    if (!place || !this.group.visible) return;
    this.alert += (Number(gap < 105) - this.alert) * Math.min(1, dt * 4);
    const { road } = course, p = road.at(place.s);
    if (scare) scare.time += dt;
    else if (isFleeing(gap, speed, cars.map(({ position: at }) => (at.x - place.x) * Math.sin(p.psi) - (at.z - place.z) * Math.cos(p.psi)))) this.scare = { time: 0, gap };
    const dx = Math.sin(place.psi), dz = -Math.cos(place.psi), { group } = this.model;
    const ground = (d: number) => { const x = place.x + dx * d, z = place.z + dz * d; return road.height(x, z, road.locate(x, z, Math.round((place.s + 80) / 2))); };
    const facing = place.psi, look = Math.atan2(eye.x - place.x, -(eye.z - place.z)) - facing;
    group.position.set(place.x + dx * run, ground(run), place.z + dz * run);
    group.rotation.set(Math.atan2(ground(run + 0.4) - ground(run - 0.4), 0.8) * 0.7, -facing, 0);
    const steps = poseDeer(this.model, { alert: this.alert, look: clamp(Math.atan2(Math.sin(look), Math.cos(look)), -2.2, 2.2), run: scare ? scare.time : null, crouch: SCARE.crouch, speed: SCARE.speed, now });
    group.updateMatrixWorld();
    // 발굽이 차올린 눈. 많으면 몸을 가려요.
    if (steps) burst.wake(group.position.x, ground(run), group.position.z, dx * 2, dz * 2, 14 * dt, 0.15);
    const far = group.position.distanceTo(eye), blink = Number(now % 3.7 > 0.13);
    this.shine.color.setRGB(0.82, 1, 0.72).multiplyScalar(5 * beam * blink * smoothstep(SEEN, 120, far) * smoothstep(8, 30, far));
    for (const [i, sprite] of this.eyes.entries()) {
      // 눈은 차를 볼 때만 되비쳐요.
      const { at, way } = this.model.eyes[i];
      sprite.position.copy(at).applyMatrix4(this.model.head.matrixWorld);
      const toEye = eye.clone().sub(sprite.position).normalize(), front = way.clone().transformDirection(this.model.head.matrixWorld).dot(toEye);
      sprite.visible = front > 0.1;
      sprite.position.addScaledVector(toEye, 0.03);
      sprite.scale.setScalar((0.012 + far * 0.0055) * smoothstep(0.1, 0.8, front));
      sprite.updateMatrixWorld();
    }
  }
}

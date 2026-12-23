import * as THREE from 'three';
import { CAR } from '../sim/car.ts';
import { clamp, lerp, noise1, smoothstep } from '../sim/random.ts';
import { SPRINT, type Drive } from '../sim/drive.ts';
import { findMark, findPull, findSteer, isBraking, stayAhead } from '../sim/trace.ts';
import type { Burst } from './burst.ts';
import { SHINE } from './snowfall.ts';
import { buildHeadlamps, buildShade, buildShell, buildTails, buildWheel, poseWheel, SLOTS } from './sedan.ts';
import { paintGlow } from './textures.ts';

// 멀리서도 켜진 줄 알아보게, 브레이크를 밟을 때만 빛이 번져요.
const GLOW = new THREE.Color(1.7, 0.07, 0.04);
/** 앞차의 전조등: 색, 세기, 닿는 거리(m). 빛의 무늬가 없어서 내 전조등(1900)보다 훨씬 작은 값으로도 비슷하게 밝아요. */
const BEAM = new THREE.Color(1, 0.88, 0.72), POWER = 260, THROW = 70;
/** 이보다 가까우면(m) 차체가 전조등에 타지 않게 어둡게 해요. */
export const FULL_BEAM = 40;
/** 방향을 따라가는 용수철의 세기(1/초) */
const HEAVE = 16;
const TAIL = new THREE.Color(1.9, 0.05, 0.03);
/** 한 장에 이보다 많이 구르면(rad) 홈이 다음 홈 자리를 지나쳐서 거꾸로 도는 것처럼 보여요. */
const BLUR = (0.35 * 2 * Math.PI) / SLOTS;

/** 함께 달리는 차: 내 최고 기록, 없으면 다음 목표. 아직 기록이 하나도 없는 사람에게는 길을 보여 주는 앞차예요. 부딪히지 않고, 겹치면 앞이 안 보이니 가까워질수록 옅어져요. */
export class Rival {
  readonly group = new THREE.Group();
  /** 바퀴 위의 차체. 용수철 위에서 따로 기울어요. */
  private readonly body = new THREE.Group();
  private trace: readonly number[] = [];
  private isGuide = false;
  private ahead = 0;
  private brake = 0;
  private psi = 0;
  private spin = 0;
  private roll = 0;
  private nod = 0;
  private steer = 0;
  /** 바퀴가 구른 각 */
  private wheel = 0;
  // 판판한 뒷면이 전조등을 그대로 되비추면 하얗게 타서, 윤이 없는 재질을 써요.
  private readonly shell = new THREE.MeshLambertMaterial({ vertexColors: true, transparent: true });
  private readonly wheels: readonly THREE.Mesh[];
  private readonly red = new THREE.MeshBasicMaterial({ color: TAIL, vertexColors: true, transparent: true });
  private readonly white = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.6, 2.3, 1.7), transparent: true });

  private readonly glow = new THREE.SpriteMaterial({ map: paintGlow(), ...SHINE, depthWrite: false, fog: true });
  private readonly halos = [-1, 1].map((side) => {
    const halo = new THREE.Sprite(this.glow);
    halo.position.set(side * (CAR.halfWidth - 0.19), 0.69, 2.4);
    return halo;
  });

  /** 앞차가 비추는 앞길. 등의 수가 바뀌면 셰이더를 다시 만드느라 멈칫하니, 차가 없을 때도 끄지 않고 세기만 0으로 둬요. */
  readonly beam = new THREE.SpotLight(BEAM, 0, THROW, 0.6, 0.85, 1.3);
  /** 앞차의 불빛이 눈안개에 번진 것과, 브레이크등이 뒤쪽 눈길을 물들인 것 */
  private readonly haze = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glow.map, ...SHINE, depthWrite: false, fog: true }));
  private readonly pool = new THREE.Mesh(
    new THREE.PlaneGeometry(5.5, 9).rotateX(-Math.PI / 2).translate(0, 0.15, CAR.rear + 2),
    new THREE.MeshBasicMaterial({ map: this.glow.map, ...SHINE, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }),
  );

  constructor() {
    this.haze.position.set(0, 1, -6);
    this.haze.scale.set(9, 5, 1);
    this.body.add(
      new THREE.Mesh(buildShell(), this.shell),
      new THREE.Mesh(buildTails(), this.red),
      new THREE.Mesh(buildHeadlamps(), this.white),
      ...this.halos,
    );
    const wheel = buildWheel();
    this.wheels = Array.from({ length: 4 }, () => new THREE.Mesh(wheel, this.shell));
    for (const each of this.wheels) each.matrixAutoUpdate = false;
    this.group.add(this.body, this.haze, this.pool, ...this.wheels, new THREE.Mesh(buildShade(), this.shell));
    this.group.rotation.order = 'YXZ';
    this.group.visible = false;
  }

  /** 새 판에서 함께 달릴 차. isGuide면 시계 대신 내 앞을 지켜요. */
  follow(trace: readonly number[], isGuide: boolean): void {
    this.trace = trace;
    this.isGuide = isGuide;
    this.ahead = this.brake = this.roll = this.nod = this.steer = 0;
  }

  /** snow는 화질에 따라 날리는 눈의 양(0~1)이에요. */
  update(dt: number, { road, time: clock, distance, spot, speed }: Drive, burst: Burst, snow: number): void {
    if (this.isGuide && this.trace.length) this.ahead = stayAhead(this.trace, this.ahead, distance, dt);
    const time = this.isGuide ? this.ahead : clock;
    const mark = findMark(this.trace, time);
    const gap = mark ? Math.abs(mark.s - spot.s) : 0;
    // 자취가 끝나는 정상에서는 뚝 사라지지 않게 옅어져요.
    const shown = smoothstep(3.5, 8, gap) * (mark ? smoothstep(SPRINT - 2, SPRINT - 22, mark.s) : 0);
    const wasShown = this.group.visible;
    this.group.visible = shown > 0 && mark !== null && mark.s < road.end;
    this.beam.intensity = 0;
    if (!mark || !this.group.visible) return;
    const p = road.at(mark.s), aim = p.psi + mark.turn;
    // 길의 방향은 표본마다 조금씩 꺾여요. 무게가 있는 차처럼 용수철로 따라가야 떨리지 않아요.
    if (!wasShown || Math.abs(aim - this.psi) > 0.6) { this.psi = aim; this.spin = 0; }
    this.spin += (HEAVE ** 2 * (aim - this.psi) - 2 * HEAVE * this.spin) * dt;
    const psi = this.psi += this.spin * dt;
    const x = p.x + Math.cos(p.psi) * mark.lat, z = p.z + Math.sin(p.psi) * mark.lat;
    const height = (ahead: number) => road.height(x + Math.sin(psi) * ahead, z - Math.cos(psi) * ahead, { s: mark.s + ahead, lat: mark.lat, index: 0 });
    const front = height(CAR.front), rear = height(-CAR.rear);
    this.group.position.set(x, (front + rear) / 2, z);
    this.group.rotation.set(Math.atan2(front - rear, CAR.front + CAR.rear), -psi, 0);
    this.group.updateMatrixWorld();
    this.beam.position.set(0, 0.7, -2.1).applyMatrix4(this.group.matrixWorld);
    this.beam.target.position.set(0, 0.5, -20).applyMatrix4(this.group.matrixWorld);
    // 앞에 있을 때만 비춰요. 뒤에서 비추면 내 차를 뚫고 계기판까지 밝아지고 거울이 온통 뿌예져요.
    const lit = mark.s > spot.s ? shown : 0;
    this.beam.intensity = POWER * lit;
    this.haze.material.color.copy(BEAM).multiplyScalar(0.16 * lit * (1 - p.tunnel));
    const pace = findPull(this.trace, time);
    // 앞차는 내가 멈추면 같이 멈춰요.
    const v = this.isGuide && speed < 1 ? 0 : pace.speed, settle = Math.min(1, dt * 5);
    this.roll += (clamp((p.k * v * v) / 9.81, -0.7, 0.7) * 0.11 - this.roll) * settle;
    this.nod += (clamp(v && pace.pull / 9.81, -0.5, 0.5) * 0.12 - this.nod) * settle;
    this.body.rotation.set(this.nod, 0, this.roll);
    if (v > 1) this.steer += (findSteer(mark.turn, pace, this.spin) - this.steer) * Math.min(1, dt * 12);
    this.wheel = (this.wheel + Math.min(BLUR, (v * dt) / CAR.wheelRadius)) % (2 * Math.PI);
    for (const [i, each] of this.wheels.entries()) poseWheel(each.matrix, i, this.steer, this.wheel);
    this.body.position.y = noise1(mark.s * 0.35, 5) * 0.018;
    if (p.tunnel <= 0 && gap < 90) for (const side of [-1, 1]) {
      const c = Math.cos(psi), s = Math.sin(psi), back = CAR.rear + 0.3;
      burst.wake(x + c * side * 0.75 - s * back, rear, z + s * side * 0.75 + c * back, s * v, -c * v, shown * smoothstep(4, 18, v) * 90 * snow * dt);
    }
    const isSlowing = isBraking(this.trace, time) || (this.isGuide && speed < 1);
    this.brake += (Number(isSlowing) - this.brake) * Math.min(1, dt * 14);
    this.red.color.copy(TAIL).multiplyScalar(lerp(0.3, 3, this.brake));
    this.glow.color.copy(GLOW).multiplyScalar(this.brake * shown);
    this.pool.material.color.copy(GLOW).multiplyScalar(2 * this.brake * shown);
    this.pool.visible = this.brake > 0.02;
    for (const halo of this.halos) {
      halo.visible = this.brake > 0.02;
      halo.scale.setScalar(0.8 + gap * 0.03);
    }
    // 전조등은 가까울수록 세서(거리의 1.45제곱) 그대로 두면 앞차가 하얗게 타요.
    this.shell.color.setScalar(Math.min(1, (gap / FULL_BEAM) ** 1.45));
    this.shell.opacity = this.red.opacity = this.white.opacity = shown;
  }
}

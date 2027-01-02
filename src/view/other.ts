import * as THREE from 'three';
import { CAR } from '../sim/car.ts';
import type { Drive } from '../sim/drive.ts';
import { clamp, lerp, noise1, smoothstep } from '../sim/random.ts';
import { findSteer } from '../sim/trace.ts';
import { LED } from './beam.ts';
import type { Burst } from './burst.ts';
import { SHINE } from './snowfall.ts';
import { HALF_TRACK, livery, buildHeadlamps, buildPlates, buildShade, buildShell, buildTails, buildWheel, MOST_ROLL, MY_NUMBER, poseWheel, repaint, SUNK } from './rally.ts';
import { ORDER, placeShade } from './own.ts';
import { paintGlow, paintGrain } from './textures.ts';
import { cast } from './shadows.ts';

// 미등은 늘 옅게 번지고, 브레이크를 밟으면 확 밝아져요. 번짐이 없으면 멀리 있는 차의 꽁무니가 까맣게 꺼져 보여요.
const GLOW = new THREE.Color(1.7, 0.07, 0.04);
/** 앞차의 전조등: 세기, 닿는 거리(m). 빛의 무늬가 없어서 내 전조등(world.ts의 BEAM)보다 훨씬 작은 값으로도 비슷하게 밝아요. */
const POWER = 90, THROW = 70;
/** 이보다 가까우면(m) 차체가 전조등에 타지 않게 어둡게 해요. */
export const FULL_BEAM = 40;
/** 방향을 따라가는 용수철의 세기(1/초) */
const HEAVE = 16;
/** 브레이크를 안 밟았을 때 번지는 정도 */
const REST = 0.16;
const TAIL = new THREE.Color(1.9, 0.05, 0.03);

/** 여러 대가 함께 쓰는 모양 */
export const buildParts = () => ({
  shell: buildShell(), tails: buildTails(), headlamps: buildHeadlamps(), wheel: buildWheel(true), shade: buildShade(), glow: paintGlow(), grain: paintGrain(),
  pool: new THREE.PlaneGeometry(5.5, 9).rotateX(-Math.PI / 2).translate(0, 0.15, CAR.rear + 2),
});
export type Parts = ReturnType<typeof buildParts>;

/**
 * 눈길을 달리는 차의 겉. 바퀴가 차 올린 눈이 꽁무니와 바퀴 뒤 옆구리에 얼어붙고, 타이어는 눈에 파묻혀요. 매끈한 차는 눈 위에 얹은 모형처럼 보여요.
 * 판판한 뒷면이 전조등을 그대로 되비추면 하얗게 타서, 윤이 없는 재질을 써요. 유리에는 하늘만 비춰요. 안 그러면 멀리서 까만 판으로 보여요.
 */
export function createCoat(grain: THREE.Texture): THREE.MeshLambertMaterial {
  const coat = new THREE.MeshLambertMaterial({ vertexColors: true, map: livery(), transparent: true });
  coat.onBeforeCompile = (shader) => {
    shader.uniforms.grain = { value: grain };
    shader.vertexShader = 'attribute float gloss; varying vec3 vBody; varying float vRise, vGloss;\n' + shader.vertexShader
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n vBody = position; vRise = (mat3(modelMatrix) * position).y; vGloss = gloss;');
    shader.fragmentShader = 'varying vec3 vBody; varying float vRise, vGloss; uniform sampler2D grain;\n' + shader.fragmentShader
      .replace('#include <color_fragment>', CRUST).replace('#include <opaque_fragment>', PANE);
  };
  return coat;
}
const CRUST = /* glsl */ `#include <color_fragment>
  const vec3 RIME = vec3(.6, .64, .71);
  bool isPane = vGloss > 1.25;
  float hub = length(vBody.yz);
  if (abs(vBody.x) < .12 && hub < .34) {
    // 골에 낀 눈과, 파묻힌 아랫도리
    float speck = texture2D(grain, vec2(vBody.x * .8, atan(vBody.y, vBody.z) * .33)).r;
    float caked = .4 * smoothstep(.27, .3, hub) * smoothstep(.45, .7, speck);
    diffuseColor.rgb = mix(diffuseColor.rgb, diffuse * RIME, max(caked, 1. - smoothstep(-.285, -.25, vRise + .07 * (speck - .5))));
  } else if (vBody.y > .06) {
    // 옆면에서 뒷면으로 돌아가는 길이를 그대로 따라가요.
    vec2 at = vec2(vBody.z + (.91 - abs(vBody.x)) * smoothstep(0., 1.2, abs(vBody.z)) * sign(vBody.z), vBody.y);
    float apart = vBody.x * .14, back = smoothstep(.62, 2.01, at.x), trail = at.x - (at.x < 1.36 ? -.87 : 1.71);
    float wake = smoothstep(-.13, .035, trail) * (1. - smoothstep(.06, 1.22, trail));
    float dust = mix(texture2D(grain, (at + vec2(0., apart)) * vec2(.031, .067)).r, texture2D(grain, (at + vec2(0., apart)) * vec2(.11, .19)).r, .4), speck = texture2D(grain, at * vec2(.62, 1.2)).r;
    // 움푹한 데와 뜨거운 배기구에는 덜 붙어요.
    float bold = smoothstep(.015, .12, dot(diffuseColor.rgb, vec3(.3, .6, .1)) / max(diffuse.r, .001)) * smoothstep(.1, .34, length(vec2(vBody.x, vBody.y - .36)) + step(vBody.z, 1.6));
    float caught = max(wake * (1. - smoothstep(.27, .74, at.y)), back * (1. - smoothstep(.36, .92, at.y)));
    float hold = mix(.9, .4, caught), cake = smoothstep(hold, hold + .09, .5 * dust + .5 * speck) * mix(.08, 1., bold);
    float film = (.12 + .4 * back + .35 * wake) * (1. - smoothstep(.36, .9 + .2 * back, at.y)) * (.3 + .7 * dust) * mix(.14, 1., bold);
    // 뒷유리에는 와이퍼가 없어서, 말려 올라온 눈이 아래쪽부터 덮어요.
    if (isPane) film = .62 * step(.9, vBody.z) * (1. - smoothstep(.86, 1.34, vBody.y + .5 * (dust - .5))) * (.45 + .55 * speck);
    diffuseColor.rgb = mix(diffuseColor.rgb, diffuse * RIME, max(cake, film)) * mix(.25, 1., smoothstep(.13, .36, vBody.y));
  }`;
/** 유리에 비친 하늘. 안개의 빛깔이 지평선의 하늘빛이에요. */
const PANE = /* glsl */ `
  #ifdef USE_FOG
    if (isPane) {
      vec3 look = normalize(vViewPosition), sky = inverseTransformDirection(reflect(-look, normal), viewMatrix);
      float edge = 1. - clamp(dot(look, normal), 0., 1.);
      outgoingLight += fogColor * (.08 + .9 * edge * edge * edge * edge * edge) * mix(.5, 1.1, smoothstep(-.1, .1, sky.y)) * (1. - .4 * smoothstep(.2, .9, sky.y));
    }
  #endif
  #include <opaque_fragment>`;

/** 앞차가 비추는 앞길. 등의 수가 바뀌면 셰이더를 다시 만드느라 멈칫하니, 한 등을 함께 쓰고 차가 없을 때도 끄지 않고 세기만 0으로 둬요. */
export const createBeam = () => new THREE.SpotLight(LED, 0, THROW, 0.6, 0.85, 1.3);

/** 길을 기준으로 본 차의 움직임. speed는 길을 따라, side는 길 오른쪽으로 가는 빠르기(m/s), pull은 밟거나(+) 줄이는(−) 세기(m/s²)예요. */
interface Motion { s: number; lat: number; turn: number; speed: number; side: number; pull: number; isBraking: boolean }
/** 눈길에 자국을 남기며 앞서가는 차의 자리 */
export type Leader = Pick<Motion, 's' | 'lat' | 'turn'>;
/** shown은 옅어지지 않은 정도, shade는 내 전조등을 받아 차체가 밝은 정도, lit은 이 차의 전조등이 보이는 정도(모두 0..1)예요. */
interface Look { shown: number; shade: number; lit: number }

/** 길에 있는 다른 차 한 대의 모습 */
export class Other {
  readonly group = new THREE.Group();
  /** 바퀴 위의 차체. 용수철 위에서 따로 기울어요. */
  private readonly body = new THREE.Group();
  private brake = 0;
  private psi = 0;
  private spin = 0;
  private roll = 0;
  private nod = 0;
  /** 길이 옆으로 기운 만큼 차도 기운 각 */
  private lean = 0;
  private steer = 0;
  /** 바퀴가 구른 각 */
  private wheel = 0;
  private readonly shell: THREE.MeshLambertMaterial;
  private readonly shade: THREE.Mesh;
  private readonly wheels: readonly THREE.Mesh[];
  private readonly red = new THREE.MeshBasicMaterial({ color: TAIL, vertexColors: true, transparent: true });
  private readonly white = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.6, 2.3, 1.7), transparent: true });
  private readonly glow: THREE.SpriteMaterial;
  private readonly halos: readonly THREE.Sprite[];
  /** 앞차의 불빛이 눈안개에 번진 것과, 브레이크등이 뒤쪽 눈길을 물들인 것 */
  private readonly haze: THREE.Sprite;
  private readonly pool: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;

  /** paint와 number가 없으면 내 차와 같은 차예요. */
  constructor(parts: Parts, paint?: number, number = MY_NUMBER) {
    this.shell = createCoat(parts.grain);
    this.glow = new THREE.SpriteMaterial({ map: parts.glow, ...SHINE, depthWrite: false, fog: true });
    this.halos = [-1, 1].map((side) => {
      const halo = new THREE.Sprite(this.glow);
      halo.position.set(side * 0.65, 0.79, 2.13);
      return halo;
    });
    this.haze = new THREE.Sprite(this.glow.clone());
    this.haze.position.set(0, 1, -6);
    this.haze.scale.set(9, 5, 1);
    this.pool = new THREE.Mesh(parts.pool, new THREE.MeshBasicMaterial({ map: parts.glow, ...SHINE, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
    this.body.add(new THREE.Mesh(paint === undefined ? parts.shell : repaint(parts.shell, paint), this.shell), new THREE.Mesh(buildPlates(number), this.shell), new THREE.Mesh(parts.tails, this.red), new THREE.Mesh(parts.headlamps, this.white), ...this.halos);
    this.wheels = Array.from({ length: 4 }, () => new THREE.Mesh(parts.wheel, this.shell));
    this.shade = new THREE.Mesh(parts.shade, this.shell);
    for (const each of [this.shade, ...this.wheels]) each.matrixAutoUpdate = false;
    this.shade.renderOrder = ORDER.shade;
    for (const each of [...this.body.children, ...this.wheels]) each.renderOrder = ORDER.car;
    for (const mesh of [this.body.children[0], ...this.wheels]) cast(mesh, 'moon');
    this.group.add(this.body, this.haze, this.pool, ...this.wheels, this.shade);
    this.group.rotation.order = 'YXZ';
    this.group.visible = false;
  }

  /** 새 판을 위해 흔들림을 재워요. */
  settle(): void { this.brake = this.roll = this.nod = this.steer = 0; }
  hide(): void { this.group.visible = false; }

  /** 이 차의 전조등으로 앞길을 비춰요. show한 뒤에 불러요. */
  shine(beam: THREE.SpotLight, lit: number): void {
    beam.position.set(0, 0.72, -2.02).applyMatrix4(this.group.matrixWorld);
    beam.target.position.set(0, 0.5, -20).applyMatrix4(this.group.matrixWorld);
    beam.intensity = POWER * lit;
  }

  /** snow는 화질에 따라 날리는 눈의 양(0~1)이에요. */
  show(dt: number, { s, lat, turn, speed: v, side, pull, isBraking }: Motion, { shown, shade, lit }: Look, { road, spot }: Drive, burst: Burst, snow: number): void {
    const wasShown = this.group.visible, gap = Math.abs(s - spot.s);
    this.group.visible = true;
    const p = road.at(s), aim = p.psi + turn;
    // 길의 방향은 표본마다 조금씩 꺾여요. 무게가 있는 차처럼 용수철로 따라가야 떨리지 않아요.
    if (!wasShown || Math.abs(aim - this.psi) > 0.6) { this.psi = aim; this.spin = 0; }
    this.spin += (HEAVE ** 2 * (aim - this.psi) - 2 * HEAVE * this.spin) * dt;
    const psi = this.psi += this.spin * dt;
    const x = p.x + Math.cos(p.psi) * lat, z = p.z + Math.sin(p.psi) * lat;
    const ground = (gx: number, gz: number) => road.height(gx, gz, { s: s + (gx - x) * Math.sin(p.psi) - (gz - z) * Math.cos(p.psi), lat: lat + (gx - x) * Math.cos(p.psi) + (gz - z) * Math.sin(p.psi), index: 0 });
    const height = (ahead: number, right: number) => ground(x + Math.sin(psi) * ahead + Math.cos(psi) * right, z - Math.cos(psi) * ahead + Math.sin(psi) * right);
    const fl = height(CAR.front, -HALF_TRACK), fr = height(CAR.front, HALF_TRACK), rl = height(-CAR.rear, -HALF_TRACK), rr = height(-CAR.rear, HALF_TRACK), front = (fl + fr) / 2, rear = (rl + rr) / 2;
    const lean = Math.atan2(fr + rr - fl - rl, 4 * HALF_TRACK);
    this.lean = wasShown ? this.lean + (lean - this.lean) * Math.min(1, dt * 12) : lean;
    this.group.position.set(x, (front + rear) / 2, z);
    this.group.rotation.set(Math.atan2(front - rear, CAR.front + CAR.rear), -psi, this.lean);
    this.group.updateMatrixWorld();
    placeShade(this.group, this.shade, ground);
    this.haze.material.color.copy(LED).multiplyScalar(0.16 * lit * (1 - p.tunnel));
    const settle = Math.min(1, dt * 5);
    this.roll += (clamp((p.k * v * v) / 9.81, -0.7, 0.7) * 0.11 - this.roll) * settle;
    this.nod += (clamp(pull / 9.81, -0.5, 0.5) * 0.12 - this.nod) * settle;
    this.body.rotation.set(this.nod, 0, this.roll);
    if (v > 1) this.steer += (findSteer(turn, { speed: v, side }, this.spin) - this.steer) * Math.min(1, dt * 12);
    this.wheel = (this.wheel + Math.min(MOST_ROLL, (v * dt) / CAR.wheelRadius)) % (2 * Math.PI);
    for (const [i, each] of this.wheels.entries()) poseWheel(each.matrix, i, this.steer, this.wheel).elements[13] -= SUNK;
    this.body.position.y = noise1(s * 0.35, 5) * 0.018 - SUNK;
    if (p.tunnel <= 0 && gap < 90) for (const edge of [-1, 1]) {
      const c = Math.cos(psi), n = Math.sin(psi), back = CAR.rear + 0.3;
      // 뒤따르며 보면 눈가루가 겹겹이 쌓여요. 내 차만큼 피우면 브레이크등까지 가려서, 바퀴 높이로만 깔아요.
      burst.wake(x + c * edge * HALF_TRACK - n * back, rear, z + n * edge * HALF_TRACK + c * back, n * v, -c * v, shown * smoothstep(4, 18, v) * 90 * snow * dt, 0, 0.2);
    }
    this.brake += (Number(isBraking) - this.brake) * Math.min(1, dt * 14);
    this.red.color.copy(TAIL).multiplyScalar(lerp(0.6, 3, this.brake));
    this.glow.color.copy(GLOW).multiplyScalar(lerp(REST, 1, this.brake) * shown);
    this.pool.material.color.copy(GLOW).multiplyScalar(1.2 * this.brake * shown);
    this.pool.visible = this.brake > 0.02;
    for (const halo of this.halos) halo.scale.setScalar(0.8 + gap * 0.03);
    this.shell.color.setScalar(shade);
    this.shell.opacity = this.red.opacity = this.white.opacity = shown;
  }

  /** 이 차만의 재질을 버려요. 모양은 여럿이 함께 써서 그대로 둬요. */
  dispose(): void {
    for (const material of [this.shell, this.red, this.white, this.glow, this.haze.material, this.pool.material]) material.dispose();
  }
}

/** 전조등은 가까울수록 세서(거리의 1.45제곱) 그대로 두면 앞차가 하얗게 타요. */
export const shadeAt = (gap: number) => Math.min(1, (gap / FULL_BEAM) ** 1.45);

import * as THREE from 'three';
import { CAR } from '../sim/car.ts';
import type { Drive } from '../sim/drive.ts';
import { clamp, lerp, noise1, smoothstep } from '../sim/random.ts';
import { Cabin, EYE, HOOD_EYE } from './cabin.ts';
import { createSky, LAMP_REACH } from './haze.ts';
import { Post } from './post.ts';
import { Rival } from './rival.ts';
import { findLamps, Roadside, SODIUM } from './roadside.ts';
import { LAMPS, Snowfall } from './snowfall.ts';
import { Terrain } from './terrain.ts';
import { paintBeam } from './textures.ts';
import { Trees } from './trees.ts';

export type View = 'cabin' | 'hood';
export type Quality = 'low' | 'high';
const FOG = new THREE.Color(0.0105, 0.0165, 0.0255);

// 전조등은 등 하나가 점이 아니라 넓은 반사경이에요. 가까운 눈벽을 하얗게 태워 굽이 표지를 가리지 않도록 18 m 안쪽에서는 거의 더 밝아지지 않게 해요.
const FALLOFF = 'getDistanceAttenuation( lightDistance, spotLight.distance';
if (!THREE.ShaderChunk.lights_pars_begin.includes(FALLOFF)) throw new Error('three.js의 전조등 셰이더가 바뀌었어요');
THREE.ShaderChunk.lights_pars_begin = THREE.ShaderChunk.lights_pars_begin.replace(FALLOFF,
  'getDistanceAttenuation( spotLight.distance > 100. ? length( vec2( lightDistance, 18. ) ) : lightDistance, spotLight.distance');

const PRESET = {
  low: { trees: 105, land: 125, ahead: 200, shadow: 1024, samples: 0, snow: 5500, ratio: 1, mirrorEvery: 3 },
  high: { trees: 165, land: 190, ahead: 300, shadow: 2048, samples: 4, snow: 16000, ratio: 2, mirrorEvery: 2 },
} as const;

/** 주행 상태를 읽어 화면을 그려요. 주행을 바꾸지는 않아요. */
export class World {
  view: View = 'cabin';
  shake = 1;
  /** 세로 시야(도). 빠르면 여기서 조금 더 넓어져요. */
  sight = 58;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly preset: (typeof PRESET)[Quality];
  readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.06, 700);
  private readonly rearCamera = new THREE.PerspectiveCamera(17, 4.2, 0.5, 200);
  private readonly rearTarget = new THREE.WebGLRenderTarget(420, 100, { type: THREE.HalfFloatType });
  private readonly post: Post;
  private readonly cabin: Cabin;
  private readonly body = new THREE.Group();
  private readonly headlight: THREE.SpotLight;
  /** 뒤쪽만 비춰요. 점광원이면 실내까지 빨개져요. */
  private readonly tail = new THREE.SpotLight(0xff1a08, 3, 30, 1.25, 0.6, 1.6);
  private readonly lamps: THREE.PointLight[] = [];
  private readonly hemi = new THREE.HemisphereLight(0x6d8fc4, 0x27303f, 0.1);
  private readonly moon = new THREE.DirectionalLight(0x86a8e0, 0.14);
  private readonly fog = new THREE.FogExp2(FOG, 0.0105);
  private readonly snowfall: Snowfall;
  private readonly rival = new Rival();
  private readonly sky = createSky();
  private drive!: Drive;
  private readonly terrain: Terrain;
  private readonly roadside: Roadside;
  private readonly trees: Trees;
  private readonly suspension = { y: 0, vy: 0, pitch: 0, vp: 0, roll: 0, vr: 0 };
  /** 둘러보는 각. 보는 쪽으로 부드럽게 따라가요. */
  glance: { readonly x: number; readonly y: number } = { x: 0, y: 0 };
  private readonly turned = { x: 0, y: 0 };
  private jolt = 0;
  private look = 0;
  private now = 0;
  private frame = 0;
  private fade = 0;
  /** 눈보라에 덮이는 정도 0..1 */
  private buried = 0;
  private scale = 1;
  private readonly pace = { time: 0, frames: 0, before: 0, isDone: false };

  constructor(canvas: HTMLCanvasElement, quality: Quality) {
    this.preset = PRESET[quality];
    this.renderer = new THREE.WebGLRenderer({ canvas, powerPreference: 'high-performance', antialias: false });
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    this.scene.background = this.fog.color;
    this.scene.fog = this.fog;
    this.cabin = new Cabin(this.rearTarget.texture);
    this.body.add(this.cabin.group);
    this.headlight = new THREE.SpotLight(0xffe9cc, 1350, 190, 0.66, 0.3, 1.45);
    this.headlight.map = paintBeam();
    this.headlight.castShadow = true;
    this.headlight.shadow.mapSize.setScalar(this.preset.shadow);
    this.headlight.shadow.camera.near = 0.6;
    this.headlight.shadow.bias = -0.0006;
    this.headlight.shadow.normalBias = 0.03;
    this.headlight.position.set(0, 0.72, -2.15);
    this.headlight.target.position.set(0, 0.52, -22);
    this.tail.position.set(0, 0.8, 2.2);
    this.tail.target.position.set(0, 0.5, 8);
    // 계기판 불빛이 운전자 쪽에서 되비친 빛. 핸들과 대시보드의 형태를 드러내요.
    const dash = new THREE.PointLight(0x9fe0cc, 0.3, 0.75, 1.5);
    dash.position.set(-0.33, 0.95, -0.3);
    this.body.add(this.headlight, this.headlight.target, this.tail, this.tail.target, dash);
    this.moon.position.set(-0.5, 1, 0.35);
    for (let i = 0; i < LAMPS; i++) {
      const lamp = new THREE.PointLight(SODIUM, 0, LAMP_REACH, 1.7);
      this.lamps.push(lamp);
      this.scene.add(lamp);
    }
    this.snowfall = new Snowfall(this.preset.snow);
    this.terrain = new Terrain(this.preset.land);
    this.roadside = new Roadside(this.preset.ahead);
    this.trees = new Trees(this.preset.trees);
    this.scene.add(this.body, this.hemi, this.moon, this.snowfall.mesh, this.terrain.group, this.roadside.group, this.trees.group, this.rival.group, this.sky);
    this.post = new Post(this.renderer, this.scene, this.camera, this.preset.samples);
    this.rearCamera.position.set(0, 1.2, 2.4);
    this.rearCamera.rotation.set(0.05, Math.PI, 0, 'YXZ');
    this.body.add(this.rearCamera);
    this.body.rotation.order = 'YXZ';
    this.resize();
    // 터널이나 내 기록의 차가 처음 보이는 순간 멈칫하지 않게 해요.
    this.renderer.setRenderTarget(this.rearTarget);
    this.renderer.compile(this.roadside.buildSamples(), this.camera, this.scene);
    this.renderer.compile(this.rival.group, this.camera, this.scene);
    this.renderer.setRenderTarget(null);
  }

  /** 새 주행을 보여 줘요. 길이 바뀌었을 때만 풍경을 비우고 다시 채워요. trace는 함께 달릴 차의 자취예요. */
  show(drive: Drive, trace: readonly number[]): void {
    this.rival.trace = trace;
    const isSame = this.drive && this.drive.course === drive.course && this.drive.mode === drive.mode;
    this.drive = drive;
    if (!isSame) {
      this.terrain.reset(drive.road);
      this.roadside.reset(drive.road, drive.mode);
      this.trees.reset(drive.course.forest);
    }
    this.settle();
    this.fade = 0;
  }

  set hasWipers(isOn: boolean) { this.cabin.hasWipers = isOn; }
  get hasWipers(): boolean { return this.cabin.hasWipers; }

  /** 카스테레오 화면에 곡 이름을 띄워요. 없으면 라디오 주파수 */
  setSong(title: string | null): void { this.cabin.paintRadio(title); }

  setLens(isOn: boolean): void { this.post.setLens(isOn, this.preset.samples > 0); }

  get gl(): WebGLRenderingContext | WebGL2RenderingContext { return this.renderer.getContext(); }

  /** 차가 있는 자리의 풍경을 한꺼번에 채우고 흔들림을 재워요. */
  settle(): void {
    const { drive } = this;
    const { car } = drive;
    drive.road.extend(drive.spot.s + 700, car.z - 420);
    this.terrain.update(car.x, car.z, Infinity);
    this.roadside.update(drive.spot.s, Infinity);
    this.trees.update(car.x, car.z);
    Object.assign(this.suspension, { y: drive.height(car.x, car.z), vy: 0, pitch: 0, vp: 0, roll: 0, vr: 0 });
    this.jolt = this.look = 0;
  }

  resize(): void {
    const { clientWidth: width, clientHeight: height } = this.renderer.domElement;
    if (!width || !height) return;
    const ratio = Math.min(devicePixelRatio, this.preset.ratio) * this.scale;
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(width, height, false);
    this.post.resize(width, height, ratio);
    this.camera.aspect = width / height;
  }

  render(dt: number): void {
    // 해상도를 바꾸면 캔버스가 지워지니 그리기 전에 해요.
    this.adapt(dt);
    const { drive } = this;
    const { car, road, spot } = drive;
    this.now += dt;
    this.frame++;
    this.fade = Math.min(1, this.fade + dt * 2.2);
    const speed = drive.speed;
    const tunnel = smoothstep(-2, 10, this.tunnelDepth());

    this.terrain.update(car.x, car.z, 1);
    this.roadside.update(spot.s, 1);
    this.trees.update(car.x, car.z);
    this.moveBody(dt, speed);
    this.moveCamera(dt, speed);
    this.rival.update(road, drive.time, spot.s);

    const isCaught = drive.outcome?.kind === 'crash' && drive.outcome.cause === 'storm';
    this.buried = isCaught ? Math.min(1, this.buried + dt * 1.6) : 0;
    const storm = Math.min(1, drive.storm + drive.chase * 0.4 + this.buried);
    // 눈이 짙을수록 빛이 퍼져 먼 곳과 하늘이 희뿌예져요.
    this.fog.color.copy(FOG).multiplyScalar(1 + storm * storm * 1.6 + this.buried * 9);
    this.fog.density = lerp(0.0105 + storm * 0.0125, 0.0045, tunnel) + this.buried ** 2 * 0.25;
    this.hemi.intensity = lerp(0.1, 0.03, tunnel);
    this.moon.intensity = 0.14 * (1 - tunnel);
    const spots = findLamps(road, spot.s, LAMPS);
    this.lamps.forEach((lamp, i) => {
      const at = spots[i];
      lamp.intensity = at ? lerp(105, 20, tunnel) : 0;
      if (at) lamp.position.copy(at);
    });
    const isBraking = car.gear >= 0 && drive.speed > 1 && car.ax < -2.2;
    this.tail.intensity = isBraking ? 44 : 8;

    this.body.updateMatrixWorld(true);
    const eye = this.camera.getWorldPosition(new THREE.Vector3());
    const s = Math.sin(car.psi), c = Math.cos(car.psi);
    const velocity = new THREE.Vector3(car.vx * s + car.vy * c, 0, -car.vx * c + car.vy * s);
    const carInverse = this.body.matrixWorld.clone().invert();
    this.roadside.setCar(carInverse);
    this.snowfall.update(dt, eye, carInverse, velocity,
      this.lamps.map((l) => new THREE.Vector4(l.position.x, l.position.y, l.position.z, l.intensity ? 1 : 0)), tunnel, storm);

    let lampLight = 0;
    for (const at of spots) lampLight += 16 / (10 + at.distanceToSquared(eye));
    const light = new THREE.Color(0.05, 0.062, 0.08).add(SODIUM.clone().multiplyScalar(lampLight * 0.42));
    this.cabin.isInside = this.view === 'cabin';
    this.cabin.update({
      hand: car.hand, kmh: speed * 3.6, rpm: car.rpm, now: this.now, light,
      gust: { x: car.ay, z: -car.ax }, wetness: (0.45 + storm * 0.4) * (1 - tunnel),
    }, dt);

    this.renderer.shadowMap.needsUpdate = true;
    if (this.view === 'cabin' && this.frame % this.preset.mirrorEvery === 0) this.renderRear();
    this.post.render(dt, this.fade, speed, car.r);
  }

  addJolt(speed: number): void { this.jolt = Math.min(1.6, this.jolt + speed * 0.12); }

  private tunnelDepth(): number {
    const s = this.drive.spot.s;
    for (const n of this.drive.road.notes) if (n.kind === 'tunnel' && n.end > s - 40 && n.s < s + 40) return Math.min(s - n.s, n.end - s);
    return -40;
  }

  private moveBody(dt: number, speed: number): void {
    const { car } = this.drive;
    const b = this.suspension;
    const s = Math.sin(car.psi), c = Math.cos(car.psi);
    const h = (f: number, r: number) => this.drive.height(car.x + s * f + c * r, car.z - c * f + s * r);
    const fl = h(CAR.front, -0.7), fr = h(CAR.front, 0.7), rl = h(-CAR.rear, -0.7), rr = h(-CAR.rear, 0.7);
    const rough = this.shake * clamp(speed / 26, 0, 1) * (0.35 + 1.5 * smoothstep(3.6, 5.2, Math.abs(this.drive.spot.lat)));
    const bump = (seed: number) => noise1(this.now * 9 + speed * 0.01, seed) * rough;
    const target = {
      y: (fl + fr + rl + rr) / 4 + bump(1) * 0.012,
      pitch: Math.atan2(fl + fr - rl - rr, 2 * (CAR.front + CAR.rear)) + clamp(car.ax, -8, 5) * 0.0042 + bump(2) * 0.004,
      roll: Math.atan2(fr + rr - fl - rl, 2.8) + clamp(car.ay, -8, 8) * 0.0075 + bump(3) * 0.007,
    };
    // 용수철이 튀지 않게 잘게 나눠 풀어요.
    const n = Math.ceil(dt / 0.006), step = dt / n;
    for (let i = 0; i < n; i++) {
      b.vy += ((target.y - b.y) * 420 - b.vy * 27) * step; b.y += b.vy * step;
      b.vp += ((target.pitch - b.pitch) * 170 - b.vp * 17) * step; b.pitch += b.vp * step;
      b.vr += ((target.roll - b.roll) * 170 - b.vr * 17) * step; b.roll += b.vr * step;
    }
    this.body.position.set(car.x, b.y, car.z);
    this.body.rotation.set(b.pitch, -car.psi, b.roll);
    this.body.updateMatrixWorld(true);
  }

  private moveCamera(dt: number, speed: number): void {
    const { car } = this.drive;
    const isCabin = this.view === 'cabin';
    // 미끄러질 때는 차 앞이 아니라 가는 쪽을 봐요.
    const drift = car.vx > 3 ? Math.atan2(car.vy, car.vx) : 0;
    this.look += (clamp(drift * 0.55 + car.steer * 0.22, -0.4, 0.4) - this.look) * Math.min(1, 5 * dt);
    this.jolt *= Math.exp(-5 * dt);
    for (const axis of ['x', 'y'] as const) this.turned[axis] += (this.glance[axis] - this.turned[axis]) * Math.min(1, 12 * dt);
    const kick = this.jolt * this.shake;
    const eye = isCabin ? EYE : HOOD_EYE;
    const local = new THREE.Vector3(
      eye.x - clamp(car.ay, -7, 7) * 0.0045 + noise1(this.now * 24, 5) * 0.03 * kick,
      eye.y + noise1(this.now * 22, 6) * 0.03 * kick,
      eye.z - clamp(car.ax, -7, 5) * 0.004,
    );
    this.camera.position.copy(local).applyMatrix4(this.body.matrixWorld);
    const turn = new THREE.Quaternion().setFromEuler(new THREE.Euler(
      (isCabin ? -0.1 : -0.06) + this.turned.y + noise1(this.now * 20, 7) * 0.03 * kick, this.turned.x - this.look, noise1(this.now * 19, 8) * 0.04 * kick - this.suspension.roll * 0.4, 'YXZ'));
    this.camera.quaternion.copy(this.body.quaternion).multiply(turn);
    this.sky.position.copy(this.camera.position);
    const wide = (this.sight + smoothstep(12, 36, speed) * 7) * (Math.PI / 180);
    // 세로 화면에서는 가로로 너무 좁아지지 않게 해요.
    const vertical = Math.max(wide, 2 * Math.atan(Math.tan(0.56) / this.camera.aspect));
    this.camera.fov = (Math.min(vertical, 1.75) * 180) / Math.PI;
    this.camera.updateProjectionMatrix();
  }

  private renderRear(): void {
    // 뒤따라오는 눈보라는 거울에 먼저 보여요.
    const { density } = this.fog, color = this.fog.color.clone(), chase = this.drive.chase * (1 - this.buried);
    this.fog.density += chase * 0.07;
    this.fog.color.multiplyScalar(1 + chase * 4);
    this.cabin.group.visible = false;
    this.snowfall.mesh.visible = false;
    this.renderer.setRenderTarget(this.rearTarget);
    this.renderer.render(this.scene, this.rearCamera);
    this.renderer.setRenderTarget(null);
    this.cabin.group.visible = true;
    this.snowfall.mesh.visible = true;
    this.fog.density = density;
    this.fog.color.copy(color);
    this.renderer.shadowMap.needsUpdate = false;
  }

  /** 느리면 해상도를 한 단계씩 낮춰요. 낮춰도 빨라지지 않으면(화면 갱신이 묶인 경우) 되돌리고 그만해요. */
  private adapt(dt: number): void {
    const { pace } = this;
    if (pace.isDone || this.now < 3 || dt < 0.001) return;
    pace.time += dt;
    pace.frames++;
    if (pace.time < 2.5) return;
    const mean = pace.time / pace.frames;
    pace.time = pace.frames = 0;
    if (pace.before && mean > pace.before * 0.93) {
      this.scale += 0.15;
      pace.isDone = true;
    } else if (mean > 1 / 48 && this.scale > 0.6) {
      pace.before = mean;
      this.scale -= 0.15;
    } else {
      pace.before = 0;
      return;
    }
    this.resize();
  }
}

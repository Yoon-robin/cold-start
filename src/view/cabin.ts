import * as THREE from 'three';
import { CAR } from '../sim/car.ts';
import { clamp, smoothstep } from '../sim/random.ts';
import { displays } from './cabin-console.ts';
import { dashboard } from './cabin-dash.ts';
import { finishes } from './cabin-finish.ts';
import { bonnet, buckle, cracks, CYCLE, STROKE, sideGlass, windscreen, wiperAngle, wipers } from './cabin-glass.ts';
import { instruments, SWEEP } from './cabin-instruments.ts';
import { mirrors } from './cabin-mirrors.ts';
import { batch, group } from './cabin-parts.ts';
import { LEVER_TILT, trim } from './cabin-trim.ts';
import { steering } from './cabin-wheel.ts';
import type { Hands } from './hands.ts';
import type { SnowLight } from './snowfall.ts';

export const EYE = new THREE.Vector3(-0.37, 1.15, 0.3);
/** 손이 기어봉에 닿고, 쥐고 있다가, 핸들로 돌아오는 시간(초) */
const SHIFT = { go: 0.15, hold: 0.3, back: 0.3 } as const;
/** 기어봉을 쥐는 자리(기어봉을 따라 잰 mm) */
const KNOB = 152;
/** 앞바퀴 1rad에 핸들이 도는 만큼(ratio). 손목이 꺾이지 않게 most(rad)에 다가갈수록 덜 돌아요. pace는 손이 따라가는 빠르기(매 초) */
const WHEEL = { ratio: 8, most: 2.05, pace: 20 } as const;
const needleTurn = (t: number) => SWEEP / 2 - clamp(t, 0, 1.03) * SWEEP;

/** steer는 앞바퀴의 각(rad, 오른쪽이 +) */
interface CabinState { steer: number; gear: number; kmh: number; rpm: number; gust: { x: number; z: number }; wetness: number; light: THREE.Color; now: number }

/** 이름 없는 90년대 세단의 운전석 */
export class Cabin {
  readonly group = new THREE.Group();
  /** 보닛 시점에서는 숨겨요. */
  private readonly inside = new THREE.Group();
  private readonly outside = new THREE.Color();
  private readonly spin: THREE.Group;
  private readonly hands: Hands;
  private readonly lever: THREE.Group;
  /** 오른손이 기어봉에 간 정도 0..1과, 기어가 바뀐 뒤 지난 시간 */
  private readonly shift = { gear: 0, reach: 0, since: Infinity };
  /** 스스로 빛나는 눈금, 바늘, 화면과 저마다의 원래 밝기 */
  private readonly lit: { color: THREE.Color; full: THREE.Color }[];
  private readonly tach: THREE.Object3D;
  private readonly speed: THREE.Object3D;
  private readonly charm: THREE.Group;
  private readonly swing = { x: 0, z: 0, vx: 0, vz: 0 };
  private readonly wipers: THREE.Object3D[];
  private readonly glass: THREE.ShaderMaterial;
  private readonly sideGlass: THREE.ShaderMaterial;
  readonly cracks: ReturnType<typeof cracks>;
  private readonly hood: { mesh: THREE.Mesh; whole: THREE.BufferGeometry }[];
  private readonly screens = displays();
  private minute = -1;
  private isWiping = true;
  /** 막 켜서 바로 쓸 차례인지 */
  private isDue = false;
  /** 와이퍼가 쓸기 시작할 때마다 불러요. stroke는 한 번 가는 데 걸리는 시간(초)이고, 바로 되돌아와요. */
  onWipe: ((stroke: number) => void) | null = null;
  private cycle = 0;

  constructor(rear: THREE.Texture, lamps: SnowLight) {
    const mm = group(this.inside);
    mm.scale.setScalar(0.001);
    const m = finishes(this.group, this.outside);
    const dash = group(mm);
    const { wheel, hands } = steering(mm, dash, m);
    this.spin = wheel;
    this.hands = hands;
    dashboard(dash, m, this.screens.material);
    const { tach, speed, marks } = instruments(dash, mm, m);
    this.lit = [marks, m.glow, this.screens.material].map(({ color }) => ({ color, full: color.clone() }));
    this.tach = tach;
    this.speed = speed;
    batch(tach);
    batch(speed);
    this.lever = trim(dash, mm, m).lever;
    this.charm = mirrors(dash, mm, m, rear);
    batch(dash);

    const exterior = group(this.group);
    exterior.scale.setScalar(0.001);
    const hood = group(exterior);
    bonnet(hood, m);
    batch(hood);
    this.hood = hood.children.filter((o): o is THREE.Mesh => o instanceof THREE.Mesh).map((mesh) => ({ mesh, whole: mesh.geometry }));
    this.wipers = wipers(exterior, m);
    this.glass = windscreen(this.inside, this.outside, lamps.uLamps, lamps.uTints);
    this.group.add(this.inside);
    // 차 안은 투명도를 0으로 남겨서, 빠를 때 바깥만 흐려지게 해요. 보닛은 0보다 낮아요(lacquer).
    const seen = new Set<THREE.Material>();
    this.group.traverse((o) => {
      if (!(o instanceof THREE.Mesh) || o.material === this.glass || seen.has(o.material)) return;
      seen.add(o.material);
      const material: THREE.Material = o.material;
      const setup = material.onBeforeCompile;
      material.onBeforeCompile = (shader, renderer) => {
        setup.call(material, shader, renderer);
        shader.fragmentShader = shader.fragmentShader.replace('#include <dithering_fragment>', '#include <dithering_fragment>\ngl_FragColor.a = ' + (material.userData.alpha ?? '0.') + ';');
      };
    });
    this.cracks = cracks(this.inside, this.outside);
    this.sideGlass = sideGlass(this.inside, this.outside);
  }

  /** 정면으로 박은 만큼(0..1) 보닛을 꺾어요. 0이면 멀쩡한 보닛으로 되돌려요. */
  crumple(amount: number): void {
    for (const { mesh, whole } of this.hood) {
      if (mesh.geometry !== whole) mesh.geometry.dispose();
      mesh.geometry = amount ? buckle(whole, amount) : whole;
    }
  }

  set isInside(value: boolean) { this.inside.visible = value; }

  /** 새 주행을 시작할 때: 손을 핸들에 두고 기어봉을 그 단에 놓아요. 앞유리에 쌓인 눈도 지워요. */
  settle(gear: number): void {
    Object.assign(this.shift, { gear, reach: 0, since: Infinity });
    this.spin.rotation.z = 0;
    // 막 한 번 쓸고 멈춘 때예요. 처음부터 두면 꺼 둔 와이퍼도 한 번 움직여요.
    this.cycle = 2 * STROKE;
    this.isDue = false;
    this.turnLever(1);
  }

  /** 끄면 앞유리에 눈이 쌓여요. 다시 켜면 곧바로 한 번 쓸어요. */
  get hasWipers(): boolean { return this.isWiping; }
  set hasWipers(isOn: boolean) {
    if (isOn && !this.isWiping) this.isDue = this.cycle >= 2 * STROKE;
    this.isWiping = isOn;
  }

  /** 앞뒤와 옆으로 놓인 1~5단과 후진의 자리로 기어봉을 k만큼 옮겨요. */
  private turnLever(k: number): void {
    const { gear } = this.shift, slot = gear < 0 ? 5 : gear;
    this.lever.rotation.x += (LEVER_TILT + (slot % 2 ? 0.12 : -0.12) - this.lever.rotation.x) * k;
    this.lever.rotation.y += ((Math.floor(slot / 2) - 1) * 0.1 - this.lever.rotation.y) * k;
  }

  private shiftGear(gear: number, dt: number): THREE.Vector3 {
    const { shift } = this;
    if (gear !== shift.gear) Object.assign(shift, { gear, since: 0 });
    shift.since += dt;
    shift.reach = clamp(shift.reach + (shift.since < SHIFT.hold ? dt / SHIFT.go : -dt / SHIFT.back), 0, 1);
    if (shift.reach === 1) this.turnLever(1 - Math.exp(-30 * dt));
    return this.hands.group.worldToLocal(this.lever.localToWorld(new THREE.Vector3(0, 0, KNOB)));
  }

  paintRadio(title: string | null): void {
    this.screens.radio(title);
  }

  update(state: CabinState, dt: number): void {
    this.outside.copy(state.light);
    // 밖이 밝으면 조리개가 조여서 계기판 불빛이 묻혀요.
    for (const { color, full } of this.lit) color.copy(full).multiplyScalar(1 / (1 + 4 * state.light.r));
    // 누른 쪽이 아니라 앞바퀴를 따라가요. 드리프트하면 차가 도는 반대로 핸들이 감겨요.
    const turned = -WHEEL.most * Math.tanh((state.steer * WHEEL.ratio) / WHEEL.most);
    this.spin.rotation.z += (turned - this.spin.rotation.z) * (1 - Math.exp(-WHEEL.pace * dt));
    const lever = this.shiftGear(state.gear, dt);
    this.hands.update(this.spin.rotation.z, smoothstep(0, 1, this.shift.reach), lever);
    this.tach.rotation.z = needleTurn(state.rpm / 8000);
    this.speed.rotation.z = needleTurn(state.kmh / 200);
    const s = this.swing;
    for (const [axis, v] of [['x', 'vx'], ['z', 'vz']] as const) {
      s[v] += (-state.gust[axis] * 5.5 - s[axis] * 62 - s[v] * 1.6) * dt;
      s[axis] = clamp(s[axis] + s[v] * dt, -0.9, 0.9);
    }
    this.charm.rotation.set(-s.z, 0, s.x);
    this.cycle += dt;
    if (this.isWiping && (this.isDue || this.cycle >= CYCLE)) { this.glass.uniforms.uPeriod.value = this.cycle; this.cycle = 0; this.isDue = false; this.onWipe?.(STROKE); }
    for (const blade of this.wipers) blade.rotation.z = wiperAngle(this.cycle);
    this.cracks.update(dt);
    this.glass.uniforms.uCycle.value = this.cycle;
    this.glass.uniforms.uWet.value = state.wetness;
    // 터널에 들어가도 맺힌 방울은 천천히 말라요.
    const { uWet, uCrawl } = this.sideGlass.uniforms;
    uWet.value += (state.wetness - uWet.value) * Math.min(1, dt * 0.08);
    uCrawl.value += Math.max(0, state.kmh - 30) * 0.012 * dt;
    const date = new Date();
    if (date.getMinutes() !== this.minute) {
      this.minute = date.getMinutes();
      // 밤길에 낮 시각이 뜨지 않게, 그 시절 차 시계처럼 열두 시간으로 보여 줘요.
      this.screens.clock(date.getHours() % 12 || 12, this.minute);
    }
  }
}

export const HOOD_EYE = new THREE.Vector3(0, CAR.height + 0.68, -0.98);

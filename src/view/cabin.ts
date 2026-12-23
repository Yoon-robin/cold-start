import * as THREE from 'three';
import { CAR } from '../sim/car.ts';
import { clamp, smoothstep } from '../sim/random.ts';
import { displays } from './cabin-console.ts';
import { dashboard } from './cabin-dash.ts';
import { finishes } from './cabin-finish.ts';
import { bonnet, cracks, windscreen, wiperAngle, wipers } from './cabin-glass.ts';
import { instruments, SWEEP } from './cabin-instruments.ts';
import { mirrors } from './cabin-mirrors.ts';
import { batch, group } from './cabin-parts.ts';
import { LEVER_TILT, trim } from './cabin-trim.ts';
import { steering } from './cabin-wheel.ts';
import type { Hands } from './hands.ts';

export const EYE = new THREE.Vector3(-0.37, 1.15, 0.3);
/** 손이 기어봉에 닿고, 쥐고 있다가, 핸들로 돌아오는 시간(초) */
const SHIFT = { go: 0.15, hold: 0.3, back: 0.3 } as const;
/** 기어봉을 쥐는 자리(기어봉을 따라 잰 mm) */
const KNOB = 152;
/** 와이퍼가 한쪽으로 쓸고 가는 시간(초). 유리 셰이더의 눈 지우기와 맞춰요. */
const STROKE = 0.55;
const needleTurn = (t: number) => SWEEP / 2 - clamp(t, 0, 1.03) * SWEEP;

export interface CabinState { hand: number; gear: number; kmh: number; rpm: number; gust: { x: number; z: number }; wetness: number; light: THREE.Color; now: number }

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
  private readonly tach: THREE.Object3D;
  private readonly speed: THREE.Object3D;
  private readonly charm: THREE.Group;
  private readonly swing = { x: 0, z: 0, vx: 0, vz: 0 };
  private readonly wipers: THREE.Object3D[];
  private readonly glass: THREE.ShaderMaterial;
  readonly cracks: ReturnType<typeof cracks>;
  private readonly screens = displays();
  private minute = -1;
  /** 끄면 앞유리에 눈이 쌓여요. */
  hasWipers = true;
  /** 와이퍼가 쓸기 시작할 때마다 불러요. stroke는 한 번 가는 데 걸리는 시간(초)이고, 바로 되돌아와요. */
  onWipe: ((stroke: number) => void) | null = null;
  private cycle = 0;

  constructor(rear: THREE.Texture) {
    const mm = group(this.inside);
    mm.scale.setScalar(0.001);
    const m = finishes(this.group, this.outside);
    const dash = group(mm);
    const { wheel, hands } = steering(mm, dash, m);
    this.spin = wheel;
    this.hands = hands;
    dashboard(dash, m, this.screens.material);
    const { tach, speed } = instruments(dash, mm, m);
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
    this.wipers = wipers(exterior, m);
    this.glass = windscreen(this.inside, this.outside);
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
  }

  set isInside(value: boolean) { this.inside.visible = value; }

  /** 새 주행을 시작할 때: 손을 핸들에 두고 기어봉을 그 단에 놓아요. */
  settle(gear: number): void {
    Object.assign(this.shift, { gear, reach: 0, since: Infinity });
    this.turnLever(1);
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
    this.spin.rotation.z = -state.hand * 2.5;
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
    if (this.hasWipers && this.cycle >= 3) { this.cycle %= 3; this.onWipe?.(STROKE); }
    const { cycle } = this;
    const sweep = cycle < STROKE ? cycle / STROKE : cycle < 2 * STROKE ? 2 - cycle / STROKE : 0;
    for (const blade of this.wipers) blade.rotation.z = wiperAngle(sweep);
    this.cracks.update(dt);
    this.glass.uniforms.uTime.value = state.now;
    this.glass.uniforms.uCycle.value = cycle;
    this.glass.uniforms.uWet.value = state.wetness;
    const date = new Date();
    if (date.getMinutes() !== this.minute) {
      this.minute = date.getMinutes();
      this.screens.clock(date.getHours(), this.minute);
    }
  }
}

export const HOOD_EYE = new THREE.Vector3(0, CAR.height + 0.68, -0.98);

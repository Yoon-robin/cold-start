import * as THREE from 'three';
import { CAR } from '../sim/car.ts';
import { clamp } from '../sim/random.ts';
import { displays } from './cabin-console.ts';
import { dashboard } from './cabin-dash.ts';
import { finishes } from './cabin-finish.ts';
import { bonnet, windscreen, wiperAngle, wipers } from './cabin-glass.ts';
import { instruments, SWEEP } from './cabin-instruments.ts';
import { mirrors } from './cabin-mirrors.ts';
import { batch, group } from './cabin-parts.ts';
import { trim } from './cabin-trim.ts';
import { steering } from './cabin-wheel.ts';
import type { Hands } from './hands.ts';

export const EYE = new THREE.Vector3(-0.37, 1.15, 0.3);
const needleTurn = (t: number) => SWEEP / 2 - clamp(t, 0, 1.03) * SWEEP;

export interface CabinState { hand: number; kmh: number; rpm: number; gust: { x: number; z: number }; wetness: number; light: THREE.Color; now: number }

/** 이름 없는 90년대 세단의 운전석 */
export class Cabin {
  readonly group = new THREE.Group();
  /** 보닛 시점에서는 숨겨요. */
  private readonly inside = new THREE.Group();
  private readonly outside = new THREE.Color();
  private readonly spin: THREE.Group;
  private readonly hands: Hands;
  private readonly tach: THREE.Object3D;
  private readonly speed: THREE.Object3D;
  private readonly charm: THREE.Group;
  private readonly swing = { x: 0, z: 0, vx: 0, vz: 0 };
  private readonly wipers: THREE.Object3D[];
  private readonly glass: THREE.ShaderMaterial;
  private readonly screens = displays();
  private minute = -1;
  /** 끄면 앞유리에 눈이 쌓여요. */
  hasWipers = true;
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
    trim(dash, m);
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
    // 차 안은 투명도를 0으로 남겨서, 빠를 때 바깥만 흐려지게 해요.
    const seen = new Set<THREE.Material>();
    this.group.traverse((o) => {
      if (!(o instanceof THREE.Mesh) || o.material === this.glass || seen.has(o.material)) return;
      seen.add(o.material);
      const material: THREE.Material = o.material;
      const setup = material.onBeforeCompile;
      material.onBeforeCompile = (shader, renderer) => {
        setup.call(material, shader, renderer);
        shader.fragmentShader = shader.fragmentShader.replace('#include <dithering_fragment>', '#include <dithering_fragment>\ngl_FragColor.a = 0.;');
      };
    });
  }

  set isInside(value: boolean) { this.inside.visible = value; }

  paintRadio(title: string | null): void {
    this.screens.radio(title);
  }

  update(state: CabinState, dt: number): void {
    this.outside.copy(state.light);
    this.spin.rotation.z = -state.hand * 2.5;
    this.hands.update(this.spin.rotation.z);
    this.tach.rotation.z = needleTurn(state.rpm / 8000);
    this.speed.rotation.z = needleTurn(state.kmh / 200);
    const s = this.swing;
    for (const [axis, v] of [['x', 'vx'], ['z', 'vz']] as const) {
      s[v] += (-state.gust[axis] * 5.5 - s[axis] * 62 - s[v] * 1.6) * dt;
      s[axis] = clamp(s[axis] + s[v] * dt, -0.9, 0.9);
    }
    this.charm.rotation.set(-s.z, 0, s.x);
    this.cycle += dt;
    if (this.hasWipers && this.cycle >= 3) this.cycle %= 3;
    const { cycle } = this;
    const sweep = cycle < 0.55 ? cycle / 0.55 : cycle < 1.1 ? 2 - cycle / 0.55 : 0;
    for (const blade of this.wipers) blade.rotation.z = wiperAngle(sweep);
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

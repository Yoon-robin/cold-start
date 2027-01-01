import * as THREE from 'three';
import { CAR } from '../sim/car.ts';
import { crackOf, INTACT, wearOf, type Damage } from '../sim/damage.ts';
import { clamp, smoothstep } from '../sim/random.ts';
import { dashboard, displays, type Readout } from './cabin-console.ts';
import { finishes } from './cabin-finish.ts';
import { bonnet, buckle, cracks, CYCLE, STROKE, sideGlass, windscreen, wiperAngle, wipers } from './cabin-glass.ts';
import { navigatorSeat } from './cabin-rear.ts';
import { mirrors } from './cabin-mirrors.ts';
import { batch, group } from './cabin-parts.ts';
import { trim } from './cabin-trim.ts';
import { steering } from './cabin-wheel.ts';
import type { Hands } from './hands.ts';
import type { SnowLight } from './snowfall.ts';

export const EYE = new THREE.Vector3(-0.37, 1.15, 0.3);
/** 운전석의 눈 자리. 세로 화면에서는 앞유리에 다가앉아요. 제자리에 앉으면 까만 천장과 핸들이 화면의 3분의 2를 가려요. */
export function eyeAt(aspect: number): THREE.Vector3 {
  return EYE.clone().setZ(EYE.z - 0.2 * (1 - smoothstep(0.6, 1.1, aspect)));
}
/** 앞바퀴 1rad에 핸들이 도는 만큼(ratio). 손목이 꺾이지 않게 most(rad)에 다가갈수록 덜 돌아요. pace는 손이 따라가는 빠르기(매 초) */
const WHEEL = { ratio: 6, most: 2.05, pace: 20 } as const;
/** 손 브레이크 손잡이가 서 있는 각과 다 당겼을 때 운전자 쪽으로 눕는 각(rad) */
const BRAKE_LEVER = { rest: -0.12, throw: 0.3 } as const;
/** 핸들을 쥔 손이 기어봉까지 가는 시간(초) */
export const REACH = 0.15;
/** steer는 앞바퀴의 각(rad, 오른쪽이 +) */
interface CabinState extends Readout {
  /** next는 REACH초 뒤의 기어, pull은 손 브레이크를 당긴 만큼 0..1 */
  steer: number; next: number; pull: number; gust: { x: number; z: number }; wetness: number;
  /** 둘레의 빛과, 그 가운데 하늘에서만 오는 빛 */
  light: THREE.Color; sky: THREE.Color;
}

export class Cabin {
  readonly group = new THREE.Group();
  /** 보닛 시점에서는 숨겨요. */
  private readonly inside = new THREE.Group();
  private readonly outside = new THREE.Color();
  private readonly sky = new THREE.Color();
  private readonly spin: THREE.Group;
  private readonly hands: Hands;
  private readonly lever: THREE.Group;
  private readonly brake: THREE.Group;
  /** 기어가 바뀐 뒤 지난 시간과 봉을 당기는 방향, 손이 봉까지 간 정도예요. */
  private readonly shift = { gear: 0, direction: 0, since: Infinity, reach: 0 };
  private readonly navigator: ReturnType<typeof navigatorSeat>;
  private readonly wipe: ReturnType<typeof wipers>;
  private readonly glass: THREE.ShaderMaterial;
  private readonly sideGlass: THREE.ShaderMaterial;
  private readonly cracks: ReturnType<typeof cracks>;
  /** 지금 보여 주는 파손 */
  private damage = INTACT;
  private readonly hood: { mesh: THREE.Mesh; whole: THREE.BufferGeometry }[];
  private readonly screens: ReturnType<typeof displays>;
  private isWiping = true;
  /** 막 켜서 바로 쓸 차례인지 */
  private isDue = false;
  /** 와이퍼가 쓸기 시작할 때마다 불러요. stroke는 한 번 가는 데 걸리는 시간(초)이고, 바로 되돌아와요. */
  onWipe: ((stroke: number) => void) | null = null;
  private cycle = 0;

  constructor(rear: THREE.Texture, lamps: SnowLight) {
    const mm = group(this.inside);
    mm.scale.setScalar(0.001);
    const m = finishes(this.group, this.outside, this.sky, lamps.uBeam);
    this.screens = displays(m);
    const dash = group(mm);
    const { wheel, hands } = steering(mm, dash, m);
    this.spin = wheel;
    this.hands = hands;
    dashboard(dash, m, this.screens.material);
    ({ lever: this.lever, brake: this.brake } = trim(dash, mm, m));
    this.navigator = navigatorSeat(dash, mm, m);
    mirrors(dash, m, rear);
    batch(dash);

    const exterior = group(this.group);
    exterior.scale.setScalar(0.001);
    const hood = group(exterior);
    bonnet(hood, m);
    batch(hood);
    this.hood = hood.children.filter((o): o is THREE.Mesh => o instanceof THREE.Mesh).map((mesh) => ({ mesh, whole: mesh.geometry }));
    this.wipe = wipers(exterior, m);
    this.wipe(wiperAngle(2 * STROKE));
    this.glass = windscreen(this.inside, this.outside, lamps.uLamps, lamps.uTints, lamps.uBeam);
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

  /** 망가진 만큼 보닛을 꺾고 앞유리에 금을 내요. isOld면 금이 벌써 다 퍼져 있어요. */
  wear(damage: Damage, isOld: boolean): void {
    if (damage.dents === this.damage.dents) return;
    const before = crackOf(this.damage), crack = crackOf(damage), amount = wearOf(damage, 'front');
    this.damage = damage;
    for (const { mesh, whole } of this.hood) {
      if (mesh.geometry !== whole) mesh.geometry.dispose();
      mesh.geometry = amount ? buckle(whole, amount) : whole;
    }
    if (!crack) this.cracks.close();
    else if (crack.size !== before?.size) this.cracks.open(crack.x, crack.size, isOld);
  }

  /** 실내가 보이는지. 안 보이는 동안에는 손과 계기판을 새로 그리지 않아요. */
  get isInside(): boolean { return this.inside.visible; }
  set isInside(value: boolean) { this.inside.visible = value; }

  /** 새 주행을 시작할 때: 손을 핸들에 두고 기어봉을 가운데 놓아요. 앞유리에 쌓인 눈도 지워요. */
  settle(gear: number): void {
    Object.assign(this.shift, { gear, since: Infinity, reach: 0 });
    this.spin.rotation.z = 0;
    // 막 한 번 쓸고 멈춘 때예요. 처음부터 두면 꺼 둔 와이퍼도 한 번 움직여요.
    this.cycle = 2 * STROKE;
    this.isDue = false;
    this.moveHand({ gear, next: gear, pull: 0 }, 0);
    this.screens.reset();
  }

  /** 끄면 앞유리에 눈이 쌓여요. 다시 켜면 곧바로 한 번 쓸어요. */
  get hasWipers(): boolean { return this.isWiping; }
  set hasWipers(isOn: boolean) {
    if (isOn && !this.isWiping) this.isDue = this.cycle >= 2 * STROKE;
    this.isWiping = isOn;
  }

  /** 오른손: 기어가 바뀌기 REACH초 전부터 기어봉으로 가고, 손 브레이크를 당기는 동안에는 그 손잡이를 쥐어요. */
  private moveHand({ gear, next, pull }: Pick<CabinState, 'gear' | 'next' | 'pull'>, dt: number): void {
    const { shift } = this;
    if (gear !== shift.gear) Object.assign(shift, { direction: Math.sign(gear - shift.gear), gear, since: 0 });
    else shift.since += dt;
    const isBusy = next !== gear || shift.since < .1, t = shift.since;
    shift.reach = clamp(shift.reach + (isBusy ? dt / (REACH * .85) : -dt / .24), 0, 1);
    // 봉을 당기는 순간 힘이 끊기고 톱니가 물려요. 소리(sound.ts의 GATE)와 회전수도 이때예요.
    this.lever.rotation.x = shift.direction * .18 * (smoothstep(-.02, .035, t) - smoothstep(.07, .16, t));
    this.brake.rotation.x = BRAKE_LEVER.rest + BRAKE_LEVER.throw * smoothstep(.4, 1, pull);
    if (!this.isInside) return;
    const grip = pull > shift.reach ? this.brake.localToWorld(new THREE.Vector3(0, 290, 0)) : this.lever.localToWorld(new THREE.Vector3(0, 240, 0));
    this.hands.update(this.spin.rotation.z, smoothstep(0, 1, Math.max(shift.reach, pull)), this.hands.group.worldToLocal(grip));
  }

  paintRadio(title: string | null): void {
    this.screens.radio(title);
  }

  update(state: CabinState, dt: number): void {
    this.outside.copy(state.light);
    this.sky.copy(state.sky);
    this.screens.update(state, dt, this.isInside);
    if (this.isInside) this.navigator(state.now, state.gust.z);
    // 누른 쪽이 아니라 앞바퀴를 따라가요. 드리프트하면 차가 도는 반대로 핸들이 감겨요.
    const turned = -WHEEL.most * Math.tanh((state.steer * WHEEL.ratio) / WHEEL.most);
    this.spin.rotation.z += (turned - this.spin.rotation.z) * (1 - Math.exp(-WHEEL.pace * dt));
    this.moveHand(state, dt);
    this.cycle += dt;
    if (this.isWiping && (this.isDue || this.cycle >= CYCLE)) { this.glass.uniforms.uPeriod.value = this.cycle; this.cycle = 0; this.isDue = false; this.onWipe?.(STROKE); }
    this.wipe(wiperAngle(this.cycle));
    this.cracks.update(dt);
    this.glass.uniforms.uCycle.value = this.cycle;
    this.glass.uniforms.uWet.value = state.wetness;
    // 터널에 들어가도 맺힌 방울은 천천히 말라요.
    const { uWet, uCrawl } = this.sideGlass.uniforms;
    uWet.value += (state.wetness - uWet.value) * Math.min(1, dt * 0.08);
    uCrawl.value += Math.max(0, state.kmh - 30) * 0.012 * dt;
  }
}

export const HOOD_EYE = new THREE.Vector3(0, CAR.height + 0.68, -0.98);

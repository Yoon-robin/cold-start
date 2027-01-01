import { CAR } from './car.ts';
import { clamp, lerp, smoothstep } from './random.ts';

/** off는 부딪혀도 멀쩡하고, looks는 겉만, full은 달리는 힘까지 망가져요. */
export type DamageMode = 'off' | 'looks' | 'full';

/** 눌린 자리 하나. 차체에서 잰 자리(x는 오른쪽, z는 뒤로, m)와 밀려 들어온 쪽(nx, nz), 깊이(m)예요. */
export interface Dent { readonly x: number; readonly z: number; readonly nx: number; readonly nz: number; readonly deep: number }

/** 차가 망가진 정도. 고치지 않고 늘 새로 만들어서, 다시 보기가 그때의 것을 그대로 들고 있어요. */
export interface Damage {
  readonly dents: readonly Dent[];
  /** 난간과 벽에 쓸린 정도 0..1: 왼쪽, 오른쪽 */
  readonly rubs: readonly [number, number];
}
export const INTACT: Damage = { dents: [], rubs: [0, 0] };

/**
 * soft(m/s)보다 살살 닿으면 자국이 없고, 그 위로는 1 m/s마다 give(m)씩, 가장 깊어도 most(m)까지 눌려요.
 * 같은 쪽을 within(m) 안에서 또 박으면 한 자리로 합쳐요. 너무 많은 자리는 화면만 느리게 해서 얕은 것부터 잊어요.
 */
const DENT = { soft: 1.5, give: 0.035, most: 0.42, within: 0.5, count: 8 } as const;
/** 옆면이 다 긁히도록 쓸리는 길이(m) */
const RUB = 60;

const deepOf = (speed: number) => clamp((speed - DENT.soft) * DENT.give, 0, DENT.most);
/** 빠르기 speed(m/s)로 부딪혀 눌리는 정도 0..1 */
export const crushOf = (speed: number): number => deepOf(speed) / DENT.most;

/** 빠르기 speed(m/s)로 부딪힌 자리를 더해요. 눈에 띄게 달라지지 않으면 받은 것을 그대로 돌려줘요. */
export function addDent(damage: Damage, x: number, z: number, nx: number, nz: number, speed: number): Damage {
  const deep = deepOf(speed);
  if (deep < 0.01) return damage;
  const near = damage.dents.find((d) => d.nx * nx + d.nz * nz > 0.7 && Math.hypot(d.x - x, d.z - z) < DENT.within);
  if (!near) {
    const dents = [...damage.dents, { x, z, nx, nz, deep }];
    if (dents.length > DENT.count) dents.splice(dents.reduce((least, d, i) => (d.deep < dents[least].deep ? i : least), 0), 1);
    return { ...damage, dents };
  }
  // 구기는 데 드는 힘은 깊이의 제곱만큼이라, 거듭 박아도 길이를 그대로 더하지 않아요.
  const sum = Math.min(DENT.most, Math.hypot(near.deep, deep));
  if (sum - near.deep < 0.01) return damage;
  const k = deep / (deep + near.deep), dent = { x: lerp(near.x, x, k), z: lerp(near.z, z, k), nx: near.nx, nz: near.nz, deep: sum };
  return { ...damage, dents: damage.dents.map((d) => (d === near ? dent : d)) };
}

/** side(-1 왼쪽, 1 오른쪽)를 대고 length(m)만큼 쓸렸어요. */
export function addRub(damage: Damage, side: number, length: number): Damage {
  const [left, right] = damage.rubs, more = length / RUB;
  return { ...damage, rubs: side < 0 ? [Math.min(1, left + more), right] : [left, Math.min(1, right + more)] };
}

export type Zone = 'front' | 'rear' | 'left' | 'right';
const INWARD: Record<Zone, readonly [number, number]> = { front: [0, 1], rear: [0, -1], left: [1, 0], right: [-1, 0] };

/** 그쪽이 망가진 정도 0..1. 옆은 긁히기만 해도 조금 세요. */
export function wearOf({ dents, rubs }: Damage, zone: Zone): number {
  const [nx, nz] = INWARD[zone], deep = Math.hypot(...dents.map((d) => d.deep * Math.max(0, d.nx * nx + d.nz * nz))) / DENT.most;
  return Math.min(1, deep + (zone === 'left' ? 0.2 * rubs[0] : zone === 'right' ? 0.2 * rubs[1] : 0));
}

/** 바퀴 가까이를 박아 축이 휜 정도 0..1. i는 앞 왼쪽, 앞 오른쪽, 뒤 왼쪽, 뒤 오른쪽 차례예요. */
export function bendOf({ dents }: Damage, i: number): number {
  const x = i % 2 ? CAR.halfWidth : -CAR.halfWidth, z = i < 2 ? -CAR.front : CAR.rear;
  return Math.min(1, Math.hypot(...dents.map((d) => d.deep * smoothstep(1.35, 0.45, Math.hypot(d.x - x, d.z - z)))) / 0.3);
}

/** 차 가운데에서 오른쪽으로 x(m)에 있는 등이 깨졌는지. end는 -1이면 앞, 1이면 뒤예요. */
export function isLampBroken({ dents }: Damage, x: number, end: number): boolean {
  return dents.some((d) => d.deep > 0.09 && d.z * end > 1.6 && Math.abs(d.x - x) < 0.3 + 0.6 * d.deep);
}

/** 앞유리에 간 금: 차 가운데에서 잰 자리와 퍼진 거리(m). 앞을 깊이 박았을 때만 가요. */
export function crackOf({ dents }: Damage): { x: number; size: number } | null {
  const worst = dents.filter((d) => d.nz > 0.5 && d.deep > 0.2).sort((a, b) => b.deep - a.deep)[0];
  return worst ? { x: clamp(worst.x * 0.7, -0.5, 0.5), size: 0.35 + 1.5 * worst.deep } : null;
}

/** 떨어져 나가는 것들 */
export type Part = 'mirrorLeft' | 'mirrorRight' | 'lip' | 'wing';
export function isLost(damage: Damage, part: Part): boolean {
  const { dents } = damage;
  if (part === 'lip') return wearOf(damage, 'front') > 0.55;
  if (part === 'wing') return wearOf(damage, 'rear') > 0.45;
  const side = part === 'mirrorLeft' ? -1 : 1;
  return dents.some((d) => d.x * side > 0.3 && d.deep > 0.07 && Math.abs(d.nx) > 0.5 && d.z < 0.5);
}

/** 망가져서 줄어든 달리는 힘. 1이면 멀쩡해요. */
export interface Fitness { readonly power: number; readonly gripFront: number; readonly gripRear: number }
/**
 * 아무리 망가져도 정상까지는 갈 수 있게 남겨요. 한쪽으로 저절로 쏠리면 잡을 수 없는 고장처럼 느껴져서, 휜 바퀴는 잡는 힘만 줄여요.
 */
const LEAST: Fitness = { power: 0.6, gripFront: 0.82, gripRear: 0.9 };

export function fitnessOf(damage: Damage): Fitness {
  const bend = (a: number, b: number) => Math.max(bendOf(damage, a), bendOf(damage, b));
  return {
    power: lerp(1, LEAST.power, smoothstep(0.15, 1, wearOf(damage, 'front'))),
    gripFront: lerp(1, LEAST.gripFront, bend(0, 1)),
    gripRear: lerp(1, LEAST.gripRear, bend(2, 3)),
  };
}

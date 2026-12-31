import { clamp, createRng, hash, noise1, smoothstep } from './random.ts';
import type { Side } from './road.ts';

/** 길 둘레의 땅. 숲이 바탕이고, 나무 없는 고원 목장, 언 호숫가, 산골 마을이 사이사이에 나와요. */
export type LandKind = 'forest' | 'field' | 'lake' | 'village';
/** 길을 따라 from에서 to(m)까지 이어지는 땅 하나. 호수는 side 쪽에 있고 얼음의 높이가 level(m)이에요. */
export interface Land { kind: LandKind; from: number; to: number; side: Side; level: number }

/** 첫 땅이 시작되는 자리, 땅 하나의 길이, 옆 땅과 섞이는 길이, 호수를 놓는 가장 짧은 길이(m) */
const FIRST = 130, LONG = 380, BLEND = 40, SHORTEST = 170;
/** 호수가 길 가운데보다 이만큼(m) 낮아요. 길이 오르내리니 가장 낮은 곳에서 재요. */
const BELOW = 2.1;
/** 길이 가장 낮은 곳보다 이만큼(m) 넘게 오르면 얼음이 까마득해져서 거기서 호수를 끝내요. */
const CLIMB = 6.5;
/** 호수 쪽 비탈이 이보다 오르막이면 물이 있을 자리가 아니에요. */
const UPHILL = 0.1;
/** 호수 양 끝의 둔덕이 이어지는 길이와, 길 가장자리에서 건너편 물가까지의 거리(m) */
const RIDGE = 38, ACROSS = 112;

/** 산비탈 기울기. +면 오른쪽이 높아요. */
export const slopeAt = (seed: number, s: number) => clamp(noise1(s / 210, seed + 4) * 1.5, -0.75, 0.75);

const ORDERS: readonly (readonly LandKind[])[] = [
  ['field', 'lake', 'village'], ['lake', 'village', 'field'], ['village', 'field', 'lake'],
  ['field', 'village', 'lake'], ['lake', 'field', 'village'], ['village', 'lake', 'field'],
];

/** s가 몇 번째 땅인지. 출발선 둘레는 -1이에요. */
export const landIndex = (s: number) => Math.max(-1, Math.floor((s - FIRST) / LONG));

/** 땅을 정할 때 이미 알고 있는 길: 앞으로 갈 높이, 터널이 없는 자리(m), 같은 묶음에서 이미 나온 땅 */
export interface Ahead { heightAt: (s: number) => number; open: readonly [number, number]; past: readonly LandKind[] }

/** n번째 땅. 네 번째마다 숲이고 그 사이의 셋은 서로 달라요. 정상 휴게소(3 km)도 늘 숲이에요. 호수는 놓을 자리가 있을 때만 나와요. */
export function buildLand(seed: number, n: number, { heightAt, open, past }: Ahead): Land {
  const from = FIRST + n * LONG, to = from + LONG;
  if (n < 0 || n % 4 === 3) return { kind: 'forest', from, to, side: 1, level: 0 };
  const shore = past.includes('lake') ? null : findShore(seed, Math.max(from + RIDGE, open[0]), Math.min(to - RIDGE, open[1]));
  const order = ORDERS[Math.floor(hash(Math.floor(n / 4), 31, seed) * ORDERS.length)];
  const kind = order.find((kind) => !past.includes(kind) && (kind !== 'lake' || shore)) ?? (past.at(-1) === 'field' ? 'village' : 'field');
  return kind === 'lake' ? { kind, ...findLevel(shore!, heightAt) } : { kind, from, to, side: 1, level: 0 };
}

/** 길이 덜 오르내리는 쪽만 남긴 호숫가와 얼음의 높이 */
function findLevel({ from, to, side }: { from: number; to: number; side: Side }, heightAt: (s: number) => number): Omit<Land, 'kind'> {
  const heights: number[] = [];
  for (let s = from; s <= to; s += 10) heights.push(heightAt(s));
  let a = 0, b = heights.length - 1;
  while ((b - a) * 10 > SHORTEST && Math.max(...heights.slice(a, b + 1)) - Math.min(...heights.slice(a, b + 1)) > CLIMB) if (heights[a] > heights[b]) a++; else b--;
  return { from: from + a * 10, to: from + b * 10, side, level: Math.min(...heights.slice(a, b + 1)) - BELOW };
}

/** 한쪽이 산으로 오르지 않는 가장 긴 곳. 그쪽 아래에 호수가 있어요. */
function findShore(seed: number, from: number, to: number): { from: number; to: number; side: Side } | null {
  let best = { from, to: from, side: 1 as Side };
  for (const side of [1, -1] as const) for (let s = from, start = from; s <= to; s += 4) {
    if (slopeAt(seed, s) * side > UPHILL) start = s + 4;
    else if (s - start > best.to - best.from) best = { from: start, to: s, side };
  }
  return best.to - best.from >= SHORTEST ? best : null;
}

/** 이 땅다운 정도 0..1. 끝에서는 숲이 있는 산비탈로 돌아가요. */
export const easeOf = ({ kind, from, to }: Land, s: number) => {
  const blend = kind === 'lake' ? BLEND / 2 : BLEND;
  return kind === 'forest' ? 0 : smoothstep(from, from + blend, s) * smoothstep(to, to - blend, s);
};

/** 호수 끝에 가까운 정도 0..1. 여기부터 둔덕이 솟아 물이 갇혀요. */
export const ridgeOf = ({ kind, from, to }: Land, s: number) => (kind === 'lake' ? smoothstep(from - RIDGE, from - RIDGE / 3, s) * smoothstep(to + RIDGE, to + RIDGE / 3, s) : 0);

/** 길 가장자리에서 건너편 물가까지의 거리(m). 물가는 들쭉날쭉해요. */
export const acrossOf = (seed: number, s: number) => ACROSS + noise1(s / 46, seed + 13) * 20 + noise1(s / 15, seed + 14) * 5;

/** 나무 자리마다 정해진 값 0..1. 숲을 솎을 때 써요. */
export const thin = (x: number, z: number, seed: number) => hash(Math.round(x * 10), Math.round(z * 10), seed + 12);

export type HouseKind = 'house' | 'block' | 'shop' | 'church';
/** 마을의 집 한 채. psi는 길 쪽을 보는 앞면의 방향이고, 바닥이 y예요. */
export interface House { kind: HouseKind; s: number; side: Side; x: number; y: number; z: number; psi: number; variant: number }
/** 집을 놓을 때 비우는 앞뒤와 옆의 절반(m), 길 가운데에서 떨어지는 거리(m) */
export const HOUSE = { wide: 5.6, deep: 4.2, near: 15.5, spread: 5, church: 32 } as const;
/** 집 둘레에 나무를 심지 않는 거리(m) */
export const HOUSE_CLEAR = 9;

interface Ground { extend(s: number): void; at(s: number): { x: number; y: number; z: number; psi: number; tunnel: number; ease: number }; survey(x: number, z: number): { y: number; gap: number } }

const built = new WeakMap<Land, House[]>();

/** 마을의 집들. 길에서 물러나 있고, 굽은 길이 집을 지나가지 않아요. */
export function housesOf(road: Ground, land: Land): House[] {
  if (land.kind !== 'village') return [];
  let list = built.get(land);
  if (list) return list;
  built.set(land, (list = []));
  road.extend(land.to + 90);
  const rng = createRng(Math.floor(hash(land.from, 5, Math.round(road.at(land.from).x)) * 2 ** 31));
  const kinds: HouseKind[] = ['house', 'shop', 'house', 'block', 'house', 'block', 'house', 'house'];
  for (let s = land.from + BLEND; s < land.to - BLEND; s += 11 + rng() * 5) {
    const side: Side = rng() < 0.5 ? -1 : 1, lat = HOUSE.near + rng() * HOUSE.spread, turn = (rng() - 0.5) * 0.3, variant = rng();
    add(kinds[list.length % kinds.length], s, side, lat, turn, variant);
  }
  // 교회는 집들 뒤에 한 채. 첨탑의 빨간 십자가가 멀리서 먼저 보여요.
  for (let i = 0; i < 12 && !list.some((house) => house.kind === 'church'); i++) add('church', land.from + 110 + i * 14, i % 2 ? -1 : 1, HOUSE.church, 0, rng());
  return list;

  function add(kind: HouseKind, s: number, side: Side, lat: number, turn: number, variant: number) {
    const p = road.at(s), c = Math.cos(p.psi), d = Math.sin(p.psi), x = p.x + c * lat * side, z = p.z + d * lat * side;
    if (p.tunnel || p.ease < 0.9 || list!.some((house) => Math.hypot(house.x - x, house.z - z) < 14.5)) return;
    const floors: number[] = [];
    for (const along of [-HOUSE.wide, HOUSE.wide]) for (const out of [-HOUSE.deep, HOUSE.deep]) {
      const { y, gap } = road.survey(x + d * along + c * out, z - c * along + d * out);
      if (gap < lat - HOUSE.deep - 1.5) return;
      floors.push(y);
    }
    const low = Math.min(...floors), high = Math.max(...floors);
    if (high - low > 2.6) return;
    // 앞면의 +z가 길 쪽이에요(stops.ts와 같아요).
    list!.push({ kind, s, side, x, y: (low + high) / 2 + 0.2, z, psi: -p.psi - side * Math.PI / 2 + turn, variant });
  }
}

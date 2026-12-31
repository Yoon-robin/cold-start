import { CELL, type Forest } from './forest.ts';
import { housesOf } from './land.ts';
import { LAMP_GAP, lampSide, STEP, type Road, type Side } from './road.ts';

/** 길가에서 만나는 불 켜진 자리. 정류장과 제설차가 번갈아 나와요. */
export type StopKind = 'bus' | 'plough';
export interface Stop { s: number; side: Side; kind: StopKind }

/**
 * 1 km마다 한 곳. 길을 따라 long(m), 길 가운데에서 near~far(m)를 차지해요.
 * 땅과 나무를 건드리면 남의 기록과 자취가 어긋나서, 이미 평평하고 나무가 없는 곳을 찾아서 써요.
 */
export const STOP = { every: 1000, from: 200, to: 950, long: 6.4, near: 7.9, far: 10.5, level: 0.9 } as const;

/** 차가 부딪히는 몸통: 자리 가운데에서 길을 따라 at(m)만큼 떨어진 둥근 기둥들 */
export const STOP_POSTS = { lat: 9.3, radius: 1.2, at: [-2, 0, 2] } as const;

const found = new WeakMap<Road, (Stop | null)[]>();

/** n번째 1 km에 있는 자리. 평평한 곳이 없으면 null이에요. */
export function stopAt(road: Road, forest: Forest, n: number): Stop | null {
  if (n < 0) return null;
  const list = found.get(road) ?? [];
  found.set(road, list);
  if (list[n] === undefined) list[n] = find(road, forest, n);
  return list[n];
}

/** s에서 눈에 걸리는 자리. 지나친 자리는 50 m 뒤로 물러날 때까지 두고, 다음 자리는 130 m 넘게 일찍 찾아 둬요. */
export function stopInSight(road: Road, forest: Forest, s: number): Stop | null {
  const n = Math.floor((s + 130) / STOP.every), last = s < n * STOP.every ? stopAt(road, forest, n - 1) : null;
  return last && s < last.s + 50 ? last : stopAt(road, forest, n);
}

function find(road: Road, forest: Forest, n: number): Stop | null {
  const base = n * STOP.every, half = STOP.long / 2;
  road.extend(base + STOP.to + 60);
  // 나무는 둘레의 길을 보고 심어요. 길이 덜 이어진 채로 심으면 숲이 달라져서 넉넉히 이어 둬요.
  road.extend(0, road.at(base + STOP.to).z - 160);
  const kind: StopKind = (road.seed + n) % 2 ? 'bus' : 'plough';
  for (let s = base + STOP.from; s < base + STOP.to; s += STEP) {
    // 지나치기 전에 알아보게, 다가오는 동안 곧은 곳이어야 해요.
    if (Math.abs(road.at(s).k) > 0.012 || Math.abs(road.at(s - 24).k) > 0.03) continue;
    const up: Side = road.at(s).slope < 0 ? -1 : 1;
    const side = ([up, -up] as Side[]).find((side) => isOpen(road, forest, s, side, half));
    if (side) return { s, side, kind };
  }
  return null;
}

/** from에서 every(m)마다 되풀이되는 곳까지 떨어진 거리(m) */
const apart = (s: number, from: number, every: number) => Math.abs((((s - from + every / 2) % every) + every) % every - every / 2);

function isOpen(road: Road, forest: Forest, s: number, side: Side, half: number): boolean {
  const lamp = road.at(Math.round(s / LAMP_GAP) * LAMP_GAP);
  if (lampSide(lamp) === side && Math.abs(lamp.s - s) < half + 1) return false;
  // 오른쪽 전봇대(verge.ts의 poles)와 양쪽 모래함(grit)이 서는 곳도 비켜요.
  if (side > 0 && apart(s, 8, 32) < half + 0.6 || apart(s, 28, 40) < half + 1.4) return false;
  for (let at = -half - 8; at <= half + 8; at += 2) {
    const p = road.at(s + at);
    if (p.tunnel || p.rail === side) return false;
    if (Math.abs(at) > half) continue;
    for (const lat of [STOP.near, STOP.far]) {
      const x = p.x + Math.cos(p.psi) * lat * side, z = p.z + Math.sin(p.psi) * lat * side, ground = road.survey(x, z);
      if (ground.gap < lat - 0.6 || Math.abs(ground.y - road.at(s).y) > STOP.level) return false;
    }
  }
  const p = road.at(s), c = Math.cos(p.psi), d = Math.sin(p.psi), lat = side * (STOP.near + STOP.far) / 2, x = p.x + c * lat, z = p.z + d * lat;
  if (housesOf(road, p.land).some((house) => Math.hypot(house.x - x, house.z - z) < 13)) return false;
  const ix = Math.floor(x / CELL), iz = Math.floor(z / CELL);
  for (let i = ix - 1; i <= ix + 1; i++) for (let j = iz - 1; j <= iz + 1; j++) for (const tree of forest.cell(i, j)) {
    const dx = tree.x - x, dz = tree.z - z;
    if (Math.abs(dx * d - dz * c) < half + 0.4 && Math.abs(dx * c + dz * d) < (STOP.far - STOP.near) / 2 + 0.5) return false;
  }
  return true;
}

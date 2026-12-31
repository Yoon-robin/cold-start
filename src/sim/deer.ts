import { CELL, type Forest } from './forest.ts';
import { hash } from './random.ts';
import { STEP, YARD, type Road, type Side } from './road.ts';
import { stopInSight } from './stops.ts';

/** 길가에 나온 고라니. side 쪽 (x, z)에 서 있다가 길을 가로질러 psi 쪽 숲으로 달아나요. psi는 길의 방향과 같은 눈금이에요. */
export interface Deer { s: number; side: Side; x: number; z: number; psi: number }

/** every(m)마다 한 마리까지. lat은 서 있는 자리, run은 달아나는 거리(m), rise는 달아나는 땅의 가장 큰 기울기예요. */
export const DEER = { every: 1500, from: 260, lat: 4.1, run: 32, rise: 0.6 } as const;
/** 차가 time(초) 뒤에 닿을 만큼 오거나 near(m) 안이면 놀라서, crouch(초) 웅크렸다가 speed(m/s)로 뛰어요. late(초)와 앞머리만큼도 안 남았으면 건너지 않아요. */
export const SCARE = { time: 1.75, near: 17, late: 1.2, crouch: 0.2, speed: 11 } as const;

/**
 * 지금 길을 건너기 시작할지. gap(m)은 내 차까지의 거리, others는 함께 달리는 차들이 고라니를 지난 거리(m)예요.
 * 다른 차가 막 지나가는 중이거나 이미 늦었으면 전조등 앞에 얼어붙은 채 차를 보내요.
 */
export function isFleeing(gap: number, speed: number, others: readonly number[]): boolean {
  if (gap < 0) return gap < -4;
  const least = Math.max(8, 3 + speed * SCARE.late);
  return gap < Math.max(SCARE.near, speed * SCARE.time) && gap > least && others.every((past) => past > 5 || past < -least);
}
/** 앞에서 볼 수 있는 곧은 길, 불 켜진 자리와 떨어진 거리(m) */
const VIEW = 60, APART = 90;
/** 길을 곧게 건너는 방향에서 차가 가는 쪽으로 돌린 각. 옆모습이 잘 보이는 쪽부터 봐요. */
const TURNS = [0.3, 0.15, 0.45, 0, 0.6];

const found = new WeakMap<Road, (Deer | null)[]>();

/** n번째 구간에 나온 고라니. 나올 만한 곳이 없으면 null이에요. 부딪히지 않아서 기록과는 상관없어요. */
export function deerAt(road: Road, forest: Forest, n: number): Deer | null {
  if (n < 0) return null;
  const list = found.get(road) ?? [];
  found.set(road, list);
  if (list[n] === undefined) list[n] = find(road, forest, n);
  return list[n];
}

/** s에서 눈에 걸리는 고라니. 지나쳐서 50 m 갈 때까지 둬요. */
export function deerInSight(road: Road, forest: Forest, s: number): Deer | null {
  const n = Math.floor((s + 200) / DEER.every), last = deerAt(road, forest, n - 1);
  return last && s < last.s + 50 ? last : deerAt(road, forest, n);
}

function find(road: Road, forest: Forest, n: number): Deer | null {
  const base = n * DEER.every, to = base + DEER.every;
  road.extend(to + VIEW);
  // 숲이 달라지지 않게 길을 넉넉히 이어 두고 찾아요(stops.ts).
  road.extend(0, road.at(to).z - 160);
  // 어느 길에서나 같은 거리에 나오면 외워 버려요.
  const from = base + (n ? 200 : DEER.from) + Math.floor(hash(n, 3, road.seed) * 120) * STEP;
  for (let s = from; s < to; s += STEP) {
    if (s > YARD.from - APART && s < YARD.to + APART) continue;
    if (Math.abs(road.at(s).k) > 0.014 || Math.abs(road.at(s - VIEW / 2).k) > 0.014 || Math.abs(road.at(s - VIEW).k) > 0.02) continue;
    const stop = stopInSight(road, forest, s);
    if (stop && Math.abs(stop.s - s) < APART) continue;
    const first: Side = hash(s, 5, road.seed) < 0.5 ? -1 : 1;
    for (const side of [first, -first] as Side[]) {
      const psi = findWay(road, forest, s, side);
      if (psi === null) continue;
      const p = road.at(s);
      return { s, side, x: p.x + Math.cos(p.psi) * DEER.lat * side, z: p.z + Math.sin(p.psi) * DEER.lat * side, psi };
    }
  }
  return null;
}

/** 나무와 가파른 비탈을 비켜 숲으로 들어가는 방향 */
function findWay(road: Road, forest: Forest, s: number, side: Side): number | null {
  const p = road.at(s);
  for (let at = -10; at <= 20; at += 5) { const q = road.at(s + at); if (q.tunnel || q.rail === -side || (q.ease && (q.land.kind === 'village' || q.land.side === -side && q.land.kind === 'lake'))) return null; }
  const x = p.x + Math.cos(p.psi) * DEER.lat * side, z = p.z + Math.sin(p.psi) * DEER.lat * side;
  for (const turn of TURNS) {
    const psi = p.psi - side * (Math.PI / 2 - turn), dx = Math.sin(psi), dz = -Math.cos(psi);
    let last = p.y, isOpen = true;
    for (let d = 10; d <= DEER.run && isOpen; d += 2) {
      const { y, gap } = road.survey(x + dx * d, z + dz * d);
      isOpen = Math.abs(y - last) < 2 * DEER.rise && gap > DEER.lat;
      last = y;
    }
    if (isOpen && isClear(forest, x, z, dx, dz)) return psi;
  }
  return null;
}

/** 달아나는 길에서 0.7 m 안에 나무가 없는지 */
function isClear(forest: Forest, x: number, z: number, dx: number, dz: number): boolean {
  const cells = new Set<string>();
  for (let d = 0; d <= DEER.run; d += 4) for (const i of [-1, 1]) for (const j of [-1, 1]) cells.add(`${Math.floor((x + dx * d + i) / CELL)},${Math.floor((z + dz * d + j) / CELL)}`);
  for (const key of cells) {
    const [ix, iz] = key.split(',').map(Number);
    for (const tree of forest.cell(ix, iz)) {
      const ax = tree.x - x, az = tree.z - z, along = ax * dx + az * dz;
      if (along > -1 && along < DEER.run && Math.abs(ax * dz - az * dx) < 0.7 + tree.radius) return false;
    }
  }
  return true;
}

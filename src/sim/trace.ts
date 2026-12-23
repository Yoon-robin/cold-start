import { CAR } from './car.ts';
import type { Corner } from './notes.ts';
import type { Road, Spot } from './road.ts';

/** 자취를 남기는 간격(초) */
export const TRACE_STEP = 0.25;
const FINE = 100;

/** 길 위의 자리와, 길이 뻗은 쪽에서 차가 돌아간 각도 */
export interface Mark { s: number; lat: number; turn: number }

/** 자취는 (s, lat, turn)을 100배 한 정수를 차례로 이어 적은 줄이에요. 길을 기준으로 적어서 굽이 사이를 이어도 길을 따라가요. */
export function addMark(trace: number[], road: Road, spot: Spot, psi: number): void {
  trace.push(Math.round(spot.s * FINE), Math.round(spot.lat * FINE), Math.round((psi - road.at(spot.s).psi) * FINE));
}

/** 달린 지 time초일 때의 자리. 자취가 거기까지 없으면 null. 곧은 선으로 이으면 점마다 방향이 뚝 꺾여 보여서, 앞뒤 점까지 보고 둥글게 이어요. */
export function findMark(trace: readonly number[], time: number): Mark | null {
  const at = time / TRACE_STEP, i = Math.floor(at) * 3, t = at % 1;
  if (i < 0 || i + 5 >= trace.length) return null;
  const mix = (k: number) => {
    const b = trace[i + k], c = trace[i + 3 + k], a = trace[i - 3 + k] ?? 2 * b - c, d = trace[i + 6 + k] ?? 2 * c - b;
    return (b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)))) / FINE;
  };
  return { s: mix(0), lat: mix(1), turn: mix(2) };
}

/** 앞차는 이만큼 먼저(초) 달리고, 느릴 때도 이만큼은(m) 떨어져 있어요. */
const LEAD = 2, ROOM = 18;

/** 길을 보여 주는 앞차가 자취의 어디쯤인지(초). 시계가 아니라 내가 온 거리를 따라가서, 내가 늦거나 멈추면 기다려 줘요. */
const timeAhead = (trace: readonly number[], mine: number): number => Math.max(timeAt(trace, mine) + LEAD, timeAt(trace, mine + ROOM));

/** 앞차가 다음 순간에 있을 때(초). 내가 갑자기 멈추거나 튀어 나가도 부드럽게 맞추고, 내가 후진해도 뒤로 오지 않아요. 새 판(ahead 0)에서는 곧바로 제자리에 서요. */
export function stayAhead(trace: readonly number[], ahead: number, mine: number, dt: number): number {
  const late = timeAhead(trace, mine) - ahead;
  return ahead + Math.max(0, !ahead || late > 3 ? late : late * Math.min(1, dt * 4));
}

/** 자취의 차가 time초에 달리는 빠르기와 길 오른쪽으로 옮겨 가는 빠르기(m/s), 밟거나(+) 줄이는(−) 세기(m/s²). 자취의 양 끝에서는 0이에요. */
export function findPull(trace: readonly number[], time: number): { speed: number; side: number; pull: number } {
  const [a, b, c] = [-TRACE_STEP, 0, TRACE_STEP].map((step) => findMark(trace, time + step));
  return a && b && c ? { speed: (c.s - a.s) / (2 * TRACE_STEP), side: (c.lat - a.lat) / (2 * TRACE_STEP), pull: (a.s + c.s - 2 * b.s) / TRACE_STEP ** 2 } : { speed: 0, side: 0, pull: 0 };
}

/** 앞바퀴는 이보다 더 꺾이지 않아요(rad). */
const LOCK = 0.6;
/** 앞바퀴를 오른쪽으로 꺾은 각. 미끄러지는 차의 앞바퀴는 머리가 아니라 앞 굴대가 실제로 가는 쪽을 봐요. yaw는 차가 도는 빠르기(rad/s)예요. */
export function findSteer(turn: number, { speed, side }: { speed: number; side: number }, yaw: number): number {
  return Math.max(-LOCK, Math.min(LOCK, Math.atan2(side, speed) - turn + Math.atan2(CAR.front * yaw, speed)));
}

/** 자취의 차가 time초에 브레이크를 밟고 있는지 */
export const isBraking = (trace: readonly number[], time: number): boolean => findPull(trace, time).pull < -1.3;

/** 굽이 앞에서 브레이크를 밟는 거리(m). 여기서부터 다음 굽이의 몫이에요. */
const APPROACH = 40;

/** 굽이 하나와 거기서 이어지는 길(from..to m)에서, 견준 자취보다 몇 초 빠르고(−) 늦었는지(+) */
export interface Bend { note: Corner; from: number; to: number; gap: number }

/** 처음으로 s에 닿은 때(초). 되돌아간 적이 있어도 처음 닿은 때를 봐요. */
function timeAt(trace: readonly number[], s: number): number {
  let i = 0;
  while (i + 3 < trace.length && trace[i + 3] < s * FINE) i += 3;
  const from = trace[i], to = trace[i + 3] ?? from;
  return (i / 3 + (to > from ? Math.min(1, Math.max(0, (s * FINE - from) / (to - from))) : 0)) * TRACE_STEP;
}

const reachOf = (trace: readonly number[]) => trace.reduce((far, v, i) => (i % 3 ? far : Math.max(far, v)), 0) / FINE;

/** 둘 다 끝까지 지나온 굽이만 견줘요. */
export function compareBends(road: Road, trace: readonly number[], other: readonly number[]): Bend[] {
  const reach = Math.min(reachOf(trace), reachOf(other)), corners = road.notes.filter((note): note is Corner => note.kind === 'corner' && note.end < reach);
  let from = 0, lead = 0;
  return corners.map((note, i) => {
    const to = Math.min(reach, Math.max(note.end, (corners[i + 1]?.s ?? Infinity) - APPROACH));
    const late = timeAt(trace, to) - timeAt(other, to), bend = { note, from, to, gap: late - lead };
    from = to;
    lead = late;
    return bend;
  });
}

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

/** 달린 지 time초일 때의 자리. 자취가 거기까지 없으면 null */
export function findMark(trace: readonly number[], time: number): Mark | null {
  const at = time / TRACE_STEP, i = Math.floor(at) * 3, t = at % 1;
  if (i < 0 || i + 5 >= trace.length) return null;
  const mix = (k: number) => (trace[i + k] + (trace[i + 3 + k] - trace[i + k]) * t) / FINE;
  return { s: mix(0), lat: mix(1), turn: mix(2) };
}

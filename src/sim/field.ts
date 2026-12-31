import type { Goal } from './goal.ts';
import { hash } from './random.ts';

/** 순위표의 한 줄. isMe면 방금 달린 나예요. */
export interface Row { place: number; number: number; name: string; time: number; isMe: boolean }

/** 같은 길을 먼저 달린 선수들. 모두 지어낸 이름이에요. */
const RUNNERS: readonly (readonly [number: number, name: string])[] = [
  [4, 'M. Laaksonen'], [18, 'E. Sandberg'], [7, 'T. Kaneda'], [33, 'P. Novotny'], [12, 'L. Ferrand'], [21, 'J. Virta'], [9, 'R. Castell'], [40, 'S. Brandt'], [16, 'K. Ohara'],
];
export const MY_CAR = 27;

/** 빠른 차례로 선 선수들의 기록. 목표 다섯에 한 명씩, 그 사이마다 한 명씩이라 목표를 하나 넘을 때마다 두 자리쯤 올라가요. */
export function buildField(goals: readonly Goal[], code: number): Row[] {
  const times: number[] = [];
  for (const [i, { time }] of goals.entries()) {
    // 목표를 딱 맞춰 넘으면 그 선수도 앞질러요.
    times.push(time + 0.01 + hash(code, i, 31) * 0.05);
    const next = goals[i + 1];
    if (next) times.push(time + (next.time - time) * (0.35 + hash(code, i, 32) * 0.3) + hash(code, i, 33) * 0.9);
  }
  const from = Math.floor(hash(code, 0, 34) * RUNNERS.length);
  return times.sort((a, b) => a - b).map((time, i) => { const [number, name] = RUNNERS[(from + i * 4) % RUNNERS.length]; return { place: i + 1, number, name, time, isMe: false }; });
}

/** 내 기록을 끼워 넣은 순위. 같은 기록이면 내가 앞이에요. */
export function rankIn(field: readonly Row[], time: number): Row[] {
  const at = field.filter((row) => row.time < time).length, me = { number: MY_CAR, name: '나', time, isMe: true, place: 0 };
  return [...field.slice(0, at), me, ...field.slice(at)].map((row, i) => ({ ...row, place: i + 1 }));
}

/** 좁은 자리에 보일 줄: 선두와, 내 둘레의 선수들 */
export function trimRows(rows: readonly Row[], most: number): Row[] {
  const at = rows.findIndex((row) => row.isMe), from = Math.max(1, Math.min(rows.length - most + 1, at - Math.floor((most - 2) / 2)));
  return [rows[0], ...rows.slice(from, from + most - 1)];
}

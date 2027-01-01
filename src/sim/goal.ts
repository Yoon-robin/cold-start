import { SPLIT, SPRINT } from './drive.ts';
import { paceOf } from './notes.ts';
import { clamp } from './random.ts';
import type { Road } from './road.ts';
import { addMark, TRACE_STEP } from './trace.ts';

/** "정상까지"의 목표 시간 하나. splits와 trace는 그 시간에 딱 맞춰 달리는 차의 구간 기록과 자취예요. */
export interface Goal { time: number; splits: number[]; trace: number[] }

/** "정상까지"에서 지금 이길 상대. 링크로 받은 친구 기록, 내 최고 기록, 다음 목표 가운데 하나예요. */
export interface Target extends Goal { name: '친구' | '기록' | '목표' }

/** 쉬운 목표부터, 굽이에서 옆으로 버티는 힘(g). 사람을 흉내 낸 시험 운전자는 대개 둘째 칸까지 넘어요. */
const GRIPS = [0.16, 0.28, 0.32, 0.48, 0.62];
/** 처음 온 사람 앞에서 길을 보여 주는 차가 달리는 목표. 굽이에는 표지의 권장 속도로 들어가요. 안 그러면 앞차는 안 밟는데 표지만 빨개져서 서로 다른 말을 해요. */
export const GUIDE = 1;
const GAP = 4, PULL = 2.6, TOP = 34, READY = 8, COUNT = SPRINT / GAP;
/** 받은 시간에 맞추려고 찾아보는 grip의 범위. 느린 쪽은 한 시간 넘게 걸린 기록까지 맞춰요. */
const SLOWEST = 0.00015, FASTEST = 4;

/** 굽이마다 버틸 수 있는 속도로 돌고(빙판은 곧은 길에만 있어요), 그 사이에서는 PULL(m/s²)로 밟고 줄이며 정상까지 가는 차. 길의 모양만 보니 어느 길에서나 어려움이 같아요. paces는 자리마다 넘지 않을 빠르기(m/s)예요. */
function findSpeeds(bends: readonly number[], grip: number, paces?: readonly number[]): number[] {
  const speeds = bends.map((k, i) => Math.min(paces?.[i] ?? TOP, Math.sqrt((grip * 9.81) / Math.max(Math.abs(k), 1e-4))));
  speeds[0] = 0;
  for (let i = 1; i <= COUNT; i++) speeds[i] = Math.min(speeds[i], Math.sqrt(speeds[i - 1] ** 2 + 2 * PULL * GAP));
  for (let i = COUNT - 1; i > 0; i--) speeds[i] = Math.min(speeds[i], Math.sqrt(speeds[i + 1] ** 2 + 2 * PULL * GAP));
  return speeds;
}

/** 길을 GAP(m)마다 끊어 본 굽은 정도 */
function findBends(road: Road): number[] {
  road.extend(SPRINT + 20);
  return Array.from({ length: COUNT + 1 }, (_, i) => road.at(i * GAP).k);
}

function buildGoal(road: Road, speeds: readonly number[]): Goal {
  const splits: number[] = [], trace: number[] = [];
  let time = 0;
  for (let i = 0; i < COUNT; i++) {
    const v = speeds[i], span = (2 * GAP) / (v + speeds[i + 1]), pull = (speeds[i + 1] - v) / span;
    for (let at = (trace.length / 3) * TRACE_STEP; at < time + span; at += TRACE_STEP) {
      const t = at - time, s = i * GAP + v * t + (pull * t * t) / 2, p = road.at(s);
      // 굽이에서는 드리프트하는 차처럼 안쪽을 봐요.
      addMark(trace, road, { s, lat: 1.1, index: 0 }, p.psi + clamp((p.k * (v + pull * t) ** 2) / 9.81, -0.5, 0.5) * 0.6);
    }
    time += span;
    if (((i + 1) * GAP) % SPLIT === 0) splits.push(time);
  }
  return { time, splits, trace };
}

export function buildGoals(road: Road): Goal[] {
  const bends = findBends(road);
  const paces = bends.map(() => TOP);
  for (const note of road.notes) {
    if (note.kind !== 'corner') continue;
    // 표지는 반응하는 시간까지 셈하니, 굽이 조금 앞(READY m)에서 다 줄여 놓아야 빨개지지 않아요.
    for (let i = Math.max(0, Math.floor((note.s - READY) / GAP)); i <= COUNT && i * GAP < note.end; i++) paces[i] = Math.min(paces[i], paceOf(note) / 3.6);
  }
  return GRIPS.map((grip, i) => { const goal = buildGoal(road, findSpeeds(bends, grip, i === GUIDE ? paces : undefined)); return { ...goal, time: Math.ceil(goal.time) }; });
}

/** 받은 기록과 같은 시간에 정상에 닿는 차. 진짜로 달린 자취는 링크에 담기에는 길어서, 길의 모양으로 맞춰요. 이 길에서 나올 수 없는 시간이면 null이에요. */
export function buildMatch(road: Road, time: number): Goal | null {
  const bends = findBends(road);
  const lap = (grip: number) => findSpeeds(bends, grip).reduce((sum, v, i, all) => sum + (i ? (2 * GAP) / (v + all[i - 1]) : 0), 0);
  let slow = SLOWEST, fast = FASTEST;
  if (time > lap(slow) || time < lap(fast)) return null;
  for (let i = 0; i < 40; i++) { const grip = (slow + fast) / 2; if (lap(grip) > time) slow = grip; else fast = grip; }
  return { ...buildGoal(road, findSpeeds(bends, fast)), time };
}

/** 화면에 보이는 1/100초의 수. 150.14 × 100은 15013.999…라서, 그냥 버림하면 링크를 오갈 때마다 0.01초씩 빨라져요. */
export const toHundredths = (seconds: number) => Math.floor(seconds * 100 + 1e-6);
/** 화면에 보이는 1/100초까지만 견줘요. 2:38.00으로 보이는데 2:38을 못 넘었다고 하지 않게요. */
export const gapTo = (goal: Goal, time: number) => toHundredths(time) / 100 - goal.time;

/** 마지막으로 지난 구간까지 target보다 몇 초 늦은지. 정상에서는 결과 창과 같은 셈을 써서, 깬 목표보다 늦었다고 하지 않아요. */
export function gapOver(target: Target, splits: readonly number[]): number {
  const last = splits.length - 1;
  if (last === target.splits.length - 1 && target.name !== '기록') return gapTo(target, splits[last]);
  return splits[last] - target.splits[last];
}

/** 아직 못 넘은 목표 가운데 가장 쉬운 것. 모두 넘었으면 undefined */
export const findGoal = (goals: readonly Goal[], time = Infinity): Goal | undefined => goals.find((goal) => gapTo(goal, time) > 0);

/** 목표 한 칸. had는 전에 넘은 것, new는 이번에 처음 넘은 것, next는 이제 넘을 것, left는 그 위에 남은 것이에요. */
type Step = 'had' | 'new' | 'next' | 'left';
/** 전의 최고 기록(record)과 이번 시간으로 본 목표 칸들 */
export function buildSteps(goals: readonly Goal[], record: number, time = record): Step[] {
  const next = findGoal(goals, Math.min(record, time));
  return goals.map((goal) => gapTo(goal, record) <= 0 ? 'had' : gapTo(goal, time) <= 0 ? 'new' : goal === next ? 'next' : 'left');
}

/** 친구 기록이 있으면 그것부터 이겨요. 넘고 나면 내 최고 기록과, 아직 기록이 없으면 다음 목표와 겨뤄요. */
export function chooseTarget({ sprint, trace }: { sprint: number[] | null; trace: number[] }, goals: readonly Goal[], friend: Goal | null): Target | undefined {
  const time = sprint?.at(-1) ?? Infinity, goal = findGoal(goals, time);
  if (friend && gapTo(friend, time) > 0) return { name: '친구', ...friend };
  if (sprint && (trace.length || !goal)) return { name: '기록', time, splits: sprint, trace };
  return goal && { name: '목표', ...goal };
}

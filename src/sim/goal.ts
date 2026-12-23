import { SPLIT, SPRINT } from './drive.ts';
import { clamp } from './random.ts';
import type { Road } from './road.ts';
import { addMark, TRACE_STEP } from './trace.ts';

/** "정상"의 목표 시간 하나. splits와 trace는 그 시간에 딱 맞춰 달리는 차의 구간 기록과 자취예요. */
export interface Goal { time: number; splits: number[]; trace: number[] }

/** 쉬운 목표부터, 굽이에서 옆으로 버티는 힘(g). 사람을 흉내 낸 시험 운전자는 대개 둘째 칸까지 넘어요. */
const GRIPS = [0.2, 0.28, 0.36, 0.45, 0.55];
/** 처음 온 사람 앞에서 길을 보여 주는 차가 달리는 목표. 더 빠른 목표를 고르면 앞차는 안 밟는데 표지만 빨개져서 서로 다른 말을 해요. */
export const GUIDE = 1;
const GAP = 4, PULL = 2.6, TOP = 34;

/** 굽이마다 버틸 수 있는 속도로 돌고(빙판은 곧은 길에만 있어요), 그 사이에서는 PULL(m/s²)로 밟고 줄이며 정상까지 가는 차. 길의 모양만 보니 어느 길에서나 어려움이 같아요. */
function buildGoal(road: Road, grip: number): Goal {
  const count = SPRINT / GAP;
  const speeds = Array.from({ length: count + 1 }, (_, i) => Math.min(TOP, Math.sqrt((grip * 9.81) / Math.max(Math.abs(road.at(i * GAP).k), 1e-4))));
  speeds[0] = 0;
  for (let i = 1; i <= count; i++) speeds[i] = Math.min(speeds[i], Math.sqrt(speeds[i - 1] ** 2 + 2 * PULL * GAP));
  for (let i = count - 1; i > 0; i--) speeds[i] = Math.min(speeds[i], Math.sqrt(speeds[i + 1] ** 2 + 2 * PULL * GAP));
  const splits: number[] = [], trace: number[] = [];
  let time = 0;
  for (let i = 0; i < count; i++) {
    const v = speeds[i], span = (2 * GAP) / (v + speeds[i + 1]), pull = (speeds[i + 1] - v) / span;
    for (let at = (trace.length / 3) * TRACE_STEP; at < time + span; at += TRACE_STEP) {
      const t = at - time, s = i * GAP + v * t + (pull * t * t) / 2, p = road.at(s);
      // 굽이에서는 드리프트하는 차처럼 안쪽을 봐요.
      addMark(trace, road, { s, lat: 1.1, index: 0 }, p.psi + clamp((p.k * (v + pull * t) ** 2) / 9.81, -0.5, 0.5) * 0.6);
    }
    time += span;
    if (((i + 1) * GAP) % SPLIT === 0) splits.push(time);
  }
  return { time: Math.ceil(time), splits, trace };
}

export function buildGoals(road: Road): Goal[] {
  road.extend(SPRINT + 20);
  return GRIPS.map((grip) => buildGoal(road, grip));
}

/** 화면에 보이는 1/100초까지만 견줘요. 2:38.00으로 보이는데 2:38을 못 넘었다고 하지 않게요. */
export const gapTo = (goal: Goal, time: number) => Math.floor(time * 100) / 100 - goal.time;

/** 아직 못 넘은 목표 가운데 가장 쉬운 것. 모두 넘었으면 undefined */
export const findGoal = (goals: readonly Goal[], time = Infinity): Goal | undefined => goals.find((goal) => gapTo(goal, time) > 0);

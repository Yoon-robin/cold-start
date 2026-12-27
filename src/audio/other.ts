import { CAR, wheelRpmAt } from '../sim/car.ts';
import type { Drive } from '../sim/drive.ts';
import { clamp, smoothstep } from '../sim/random.ts';
import { stopInSight, STOP_POSTS } from '../sim/stops.ts';

/** 내 가까이 달리는 차. 앞(+)뒤와 오른쪽(+)왼쪽으로 떨어진 거리(m), 길을 따라 가는 빠르기와 나에게 다가오는 빠르기(m/s), 밟거나(+) 줄이는(−) 세기(m/s²)예요. 서서 일하는 차는 idle이 엔진에 걸린 힘(0..1)이에요. */
export interface Neighbour { ahead: number; side: number; speed: number; closing: number; pull: number; idle?: number }

/** 이보다 멀면(m) 내 엔진과 바람에 묻혀 안 들려요. */
export const EARSHOT = 45;

/** 나와 다른 차의 앞뒤·옆 거리로 다가오는 빠르기까지 셈해요. */
export function placeNeighbour(mine: { s: number; lat: number; speed: number }, other: { s: number; lat: number; along: number; pull: number }): Neighbour {
  const ahead = other.s - mine.s, side = other.lat - mine.lat;
  return { ahead, side, speed: Math.max(0, other.along), closing: (ahead * (mine.speed - other.along)) / Math.max(1, Math.hypot(ahead, side)), pull: other.pull };
}

/** 길가에 시동을 켜고 선 제설차. 들릴 만큼 가깝지 않으면 null이에요. */
export function findPlough({ road, course, spot, speed }: Drive): Neighbour | null {
  const stop = stopInSight(road, course.forest, spot.s);
  if (stop?.kind !== 'plough' || Math.abs(stop.s - spot.s) > EARSHOT) return null;
  return { ...placeNeighbour({ s: spot.s, lat: spot.lat, speed }, { s: stop.s, lat: stop.side * STOP_POSTS.lat, along: 0, pull: 0 }), idle: 0.7 };
}

/** 전해 듣는 것은 빠르기뿐이라 기어는 짐작해요. 올릴 때와 내릴 때를 벌려 두어야 한 빠르기에서 오락가락하지 않아요. */
export function guessGear(speed: number, gear: number): number {
  if (gear < CAR.gears.length - 1 && wheelRpmAt(speed, gear) > 5700) return gear + 1;
  if (gear > 0 && wheelRpmAt(speed, gear - 1) < 4300) return gear - 1;
  return gear;
}

/** 옆 차가 운전석에서 어떻게 들리는지. size는 크기 0..1, pan은 왼쪽(−1)..오른쪽(1), bend는 다가올 때 높아지는 배수예요. */
export function hearNeighbour({ ahead, side, speed, closing, pull, idle }: Neighbour, gear: number): { size: number; pan: number; bend: number; rpm: number; load: number } {
  const far = Math.hypot(ahead, side);
  return {
    size: (1 / (1 + (far / 8) ** 1.5)) * smoothstep(EARSHOT, EARSHOT * 0.6, far),
    pan: clamp(side / Math.max(3, far), -1, 1),
    bend: 340 / (340 - clamp(closing, -40, 40)),
    rpm: Math.max(CAR.idle, wheelRpmAt(speed, gear)),
    // 빠를수록 같은 빠르기를 지키는 데도 더 밟아야 해요.
    load: idle ?? clamp(0.25 + speed / 90 + pull / 5, 0, 1) * smoothstep(0.5, 4, speed),
  };
}

import { clamp } from '../sim/random.ts';

/** 용수철 위에 얹힌 차체. 높이(m)와 앞뒤·좌우 기울기(rad), 그리고 저마다의 빠르기예요. */
export interface Body { y: number; vy: number; pitch: number; vp: number; roll: number; vr: number }
/** 길보다 가파른 눈둑까지 따라 오르면 차가 튀어 올라요. */
const STEEPEST = 0.1;

/** 용수철이 튀지 않게 잘게 나눠 풀어요. */
function split(dt: number): { count: number; step: number } {
  const count = Math.ceil(dt / 0.006);
  return { count, step: dt / count };
}

/** target은 땅에 맞춘 자리, slope는 나아가는 쪽 땅의 오르막(높이/길이), speed는 앞으로 가는 빠르기(m/s)예요. */
export function settle(body: Body, target: { y: number; pitch: number; roll: number }, slope: number, speed: number, dt: number): void {
  // 땅을 따라 오르는 빠르기까지 붙잡으면, 빠를수록 차가 길에 파묻혀요.
  const climb = speed * clamp(slope, -STEEPEST, STEEPEST), { count, step } = split(dt);
  for (let i = 0; i < count; i++) {
    body.vy += ((target.y + climb * (i * step - dt) - body.y) * 420 - (body.vy - climb) * 27) * step; body.y += body.vy * step;
    body.vp += ((target.pitch - body.pitch) * 170 - body.vp * 17) * step; body.pitch += body.vp * step;
    body.vr += ((target.roll - body.roll) * 170 - body.vr * 17) * step; body.roll += body.vr * step;
  }
}

import { clamp } from '../sim/random.ts';

/** 용수철 위에 얹힌 차체. 높이(m)와 앞뒤·좌우 기울기(rad), 그리고 저마다의 빠르기예요. */
export interface Body { y: number; vy: number; pitch: number; vp: number; roll: number; vr: number }
/** 자리에서 쏠린 머리(m). 앞과 오른쪽이 +예요. */
export interface Lean { right: number; ahead: number; vr: number; va: number }

/** 안전띠가 붙잡는 데까지(m). 여기서 더 나가면 얼굴이 핸들을 뚫어요. */
const BELT = 0.38;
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

/** 몸은 제자리에 남으려고 해요. 밟으면 등받이로 눌리고, 브레이크엔 앞으로, 굽이에선 바깥으로 쏠려요. ax와 ay는 차의 가속(m/s², 앞과 오른쪽이 +)이에요. */
export function sway(lean: Lean, ax: number, ay: number, dt: number): void {
  const right = clamp(ay, -7, 7) * -0.0045, ahead = clamp(ax, -7, 5) * -0.0032, { count, step } = split(dt);
  for (let i = 0; i < count; i++) {
    lean.vr += ((right - lean.right) * 150 - lean.vr * 13) * step; lean.right += lean.vr * step;
    lean.va += ((ahead - lean.ahead) * 150 - lean.va * 13) * step; lean.ahead += lean.va * step;
    if (lean.ahead > BELT) { lean.ahead = BELT; lean.va *= -0.2; }
  }
}

/** 부딪히면 차만 서고 머리는 가던 쪽으로 던져져요. right와 ahead는 차가 밀려난 쪽(합치면 길이 1), speed는 부딪힌 빠르기(m/s)예요. */
export function knock(lean: Lean, right: number, ahead: number, speed: number): void {
  const push = Math.min(speed, 18);
  lean.vr = clamp(lean.vr - right * push * 0.13, -2.4, 2.4);
  // 살짝 스칠 때는 움찔하고, 세게 박을수록 훨씬 크게 숙여져요.
  lean.va = clamp(lean.va - ahead * push * (0.13 + 0.024 * push), -2.4, 11);
}

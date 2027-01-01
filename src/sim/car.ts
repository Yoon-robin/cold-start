import { clamp, lerp, smoothstep } from './random.ts';
import type { Fitness } from './damage.ts';

/** 네바퀴굴림 랠리차. 앞이 +vx, 오른쪽이 +vy, 오른쪽으로 도는 각속도가 +r. */
export const CAR = {
  mass: 1240, inertia: 1750, front: 1.22, rear: 1.36, height: 0.5,
  halfWidth: 0.86, halfLength: 2.2, wheelRadius: 0.31,
  gears: [3.65, 2.2, 1.52, 1.14, 0.88], final: 4.3, idle: 850, redline: 6700,
} as const;
const G = 9.81;
const wheelbase = CAR.front + CAR.rear;
/** 출발할 때 힘을 셈하려고 붙잡아 두는 회전수(공회전에 보태는 rpm)와, 귀에 들리는 클러치가 물리는 회전수, 다 붙어서 바퀴와 같아지는 회전수 */
const CLUTCH = { hold: 1500, bite: 1550, free: 3200 } as const;

/**
 * 가운데 차동 장치가 앞바퀴에 보내는 힘의 몫. 곧게 밟으면 앞뒤를 묶어 튀어 나가고, 꺾는 동안에는 앞을 풀어 뒤가 돌아요.
 * 키를 놓고 밟으면 조금(EASE) 묶고, 크게 누우면 다시 꽉 묶어서 앞바퀴가 차를 펴며 끌고 나가요.
 * 꺾는 동안에도 앞으로 보내면 각이 10도를 못 넘고, 놓았을 때 더 묶으면 빨라진 채로 다음 굽이에 들어가서 처음 온 사람이 박아요.
 */
const LOCKED = 0.45, EASE = 0.2;
function frontShare(hand: number, drift: number, speed: number): number {
  const angle = Math.abs(drift);
  const turning = Math.max(smoothstep(0, 0.1, Math.abs(hand)), (1 - EASE) * smoothstep(0, 0.02, angle));
  return LOCKED * Math.max(1 - turning, smoothstep(0.55, 1.2, angle), 0.7 * (1 - smoothstep(4, 12, speed)));
}

/** 운전 보조. high는 처음 온 사람이 미끄러짐을 쉽게 잡게 해요. */
export type Assist = 'off' | 'normal' | 'high';
/** 보조가 high일 때: 옆으로 흐르는 동안 맞대는 데 더하는, 돌던 기세(초)와 가속을 뗐을 때 엔진이 붙잡는 배율. 둘은 짝이에요. 옆으로 덜 누우면 그만큼 덜 느려져서, 브레이크를 안 밟는 사람은 오히려 더 박아요. */
const CALM = { lead: 0.25, coast: 3 } as const;

export interface Controls { steer: number; throttle: number; brake: number }
export interface Surface {
  mu: number;
  /** 깊은 눈이 붙잡는 힘(m/s² 매 m/s) */
  drag: number;
  /** 차 앞쪽·오른쪽으로 갈 때 땅이 높아지는 비율 */
  riseAhead: number; riseRight: number;
  /** 고갯마루에서 가벼워지는 하중 배율 */
  load: number;
}
const FIT: Fitness = { power: 1, gripFront: 1, gripRear: 1 };

export interface Car {
  x: number; z: number; psi: number;
  vx: number; vy: number; r: number;
  steer: number; hand: number;
  /** brake는 밟은 만큼 0..1. 후진은 제외해요. */
  throttle: number; brake: number; gear: number; shift: number; rpm: number; wheelspin: number;
  /** 뒷바퀴와 앞바퀴의 미끄럼 정도 0..1+ (소리·눈보라용) */
  slipRear: number; slipFront: number;
  ax: number; ay: number;
  /** 방금(0.6초쯤)까지 옆으로 흐르던 각(rad). 반대쪽으로 넘어온 드리프트인지 알려고요. */
  sway: number;
}

export function createCar(x: number, z: number, psi: number): Car {
  return { x, z, psi, vx: 0, vy: 0, r: 0, steer: 0, hand: 0, throttle: 0, brake: 0, gear: 0, shift: 0, rpm: CAR.idle, wheelspin: 0, slipRear: 0, slipFront: 0, ax: 0, ay: 0, sway: 0 };
}

const ratioOf = (gear: number): number => (gear < 0 ? 3.4 : CAR.gears[gear]) * CAR.final;
/** 그 빠르기(m/s)와 기어로 바퀴에 꼭 맞물린 엔진의 회전수 */
export const wheelRpmAt = (speed: number, gear: number): number => (Math.abs(speed) / CAR.wheelRadius) * ratioOf(gear) * 9.549;
const wheelRpm = (car: Car): number => wheelRpmAt(car.vx, car.gear);

/**
 * 클러치가 미끄러지는 동안 귀와 계기판에 보태는 회전수. 달리는 힘은 붙잡아 둔 car.rpm으로 셈하지만,
 * 그대로 들려주면 출발할 때마다 한 음에 1초 넘게 멈춰 있어요. 낮게 물려서 차가 가는 만큼 올라가요.
 */
export function clutchSlip(car: Car): number {
  if (car.gear > 0) return 0;
  const wheel = wheelRpm(car);
  if (wheel >= CLUTCH.free) return 0;
  return car.throttle * (lerp(CLUTCH.bite, CLUTCH.free, wheel / CLUTCH.free) - Math.max(CAR.idle + CLUTCH.hold, wheel));
}

function torque(rpm: number): number {
  const t = rpm / 1000;
  return clamp(95 + 52 * t - 6 * t * t, 60, 208) * (rpm > CAR.redline ? 0 : 1);
}

// 눈길 타이어: 봉우리가 넓고, 넘어서도 천천히 떨어져서 미끄러진 채로 조종할 수 있어요.
const lateral = (slip: number) => Math.sin(1.38 * Math.atan(8.5 * slip));

const approach = (from: number, to: number, step: number) => from + clamp(to - from, -step, step);

function steeringAngle(car: Car, speed: number, drift: number, mu: number, assist: Assist): number {
  const hasAssist = assist !== 'off';
  const { hand, throttle, brake, r, sway } = car;
  const angle = Math.abs(drift);
  const counter = hand * drift > 0;
  const limit = Math.min(0.4, wheelbase * mu * G / Math.max(speed * speed, 1) + (hasAssist ? 0.12 : 0.135));
  if (!hasAssist) {
    const lock = limit + (counter ? angle * 0.72 + 0.1 : 0);
    return hand * lock + drift * 0.74 - r * 0.045 * clamp(speed / 4, 0, 1);
  }

  // 앞바퀴가 진행 방향을 따라가되 옆힘을 낼 미끄럼은 남겨요.
  const power = throttle * (1 - brake);
  const slip = lerp(0.145 - 0.05 * brake, 0.115, power) * Math.tanh(drift * 7);
  // 옆으로 많이 흐르면 돌던 기세만큼 일찍 맞대요. 줄이면 계속 누를 때 65도를 넘어 돌아 버려요(spill과 짝이에요).
  const lead = lerp(0.17 - 0.055 * brake, 0.075, power) + 0.8 * smoothstep(0.53, 1.2, angle);
  // 빙판에서 옆으로 밀릴 때는 속도가 낮아져도 맞대야 해요.
  const follow = Math.max(smoothstep(0.3, 0.9, angle), smoothstep(1, 5, speed));
  // 잡은 차가 반대쪽으로 넘어올 때 키를 놓거나 맞대면 돌던 기세를 더 받아요. 아니면 늦게 놓는 사람은 곧은 길에서도 계속 휘청여요.
  // 새로 던진 드리프트나 반대로 누르고 있을 때까지 받으면 관성으로 흐르는 맛이 없어져요. 빠를 때 받으면 이어지는 굽이를 못 돌아요.
  const settle = 0.4 * power * (1 - Math.max(0, hand * Math.sign(r))) * smoothstep(0.02, 0.1, sway * Math.sign(r)) * (1 - smoothstep(15, 22, speed));
  const calm = assist === 'high' ? CALM.lead * smoothstep(0.03, 0.12, angle) : 0;
  const caster = (drift - slip - (lead + Math.max(settle, calm)) * r) * follow;

  // 고속 타력 주행에서는 덜 꺾어도 맞대는 쪽은 끝까지 쓸 수 있어요.
  const coast = smoothstep(10, 20, speed) * (1 - throttle) * (1 - brake);
  const lock = counter ? limit + 0.03 : (limit - 0.08 * coast) * (1 - (1 - power) * smoothstep(0.02, 0.24, angle));
  return hand * lock * (0.7 + 0.3 * Math.abs(hand)) + caster;
}

export function stepCar(car: Car, input: Controls, ground: Surface, assist: Assist, dt: number, fit = FIT): void {
  const hasAssist = assist !== 'off';
  const speed = Math.hypot(car.vx, car.vy);
  const roll = clamp(speed / 4, 0, 1);

  const target = clamp(input.steer, -1, 1);
  const rate = Math.abs(target) < Math.abs(car.hand) || target * car.hand < 0 ? 13 : 3.6;
  car.hand = approach(car.hand, target, rate * dt);
  const drift = Math.atan2(car.vy, car.vx) * smoothstep(0, 4, speed) * smoothstep(0, 1, car.vx);
  car.sway += (drift - car.sway) * Math.min(1, dt / 0.6);

  const weight = CAR.mass * G * ground.load;
  // 차체 전체가 받는 눈의 저항은 앞뒤 하중을 옮기지 않아요.
  const traction = car.ax + ground.drag * car.vx;
  const shift = clamp((CAR.mass * traction * CAR.height) / wheelbase, -weight * 0.2, weight * 0.2);
  const loadF = (weight * CAR.rear) / wheelbase - shift;
  const loadR = (weight * CAR.front) / wheelbase + shift;
  const gripF = ground.mu * loadF * fit.gripFront, gripR = ground.mu * loadR * fit.gripRear;

  // 변속기와 엔진
  const isReverse = car.gear < 0;
  let gas = input.throttle, stop = input.brake;
  // 뒤로 미끄러지는 중이면 먼저 브레이크로 세우고 나서 후진해요.
  if (Math.abs(car.vx) < 0.6 && stop > 0.1 && gas < 0.1) car.gear = -1;
  else if (isReverse && (gas > 0.1 || car.vx > 0.8)) car.gear = 0;
  if (car.gear < 0) { gas = input.brake; stop = 0; }
  car.brake = stop;
  car.throttle = approach(car.throttle, gas, 8 * dt);

  const wanted = steeringAngle(car, speed, drift, ground.mu, assist);
  car.steer = approach(car.steer, clamp(wanted, -1.05, 1.05), 8 * dt);

  const ratio = ratioOf(car.gear), wheel = wheelRpm(car);
  // 출발할 때는 바퀴가 따라올 때까지 클러치를 미끄러뜨려 회전수를 붙잡아요.
  const targetRpm = Math.max(CAR.idle + car.throttle * CLUTCH.hold, wheel) * (1 + car.wheelspin * 0.55);
  car.rpm += (Math.min(targetRpm, CAR.redline + 150) - car.rpm) * Math.min(1, 14 * dt);
  car.shift = Math.max(0, car.shift - dt);
  if (car.gear >= 0 && car.shift === 0) {
    if (wheel > 5900 && car.gear < CAR.gears.length - 1) { car.gear++; car.shift = 0.24; }
    else if (car.gear > 0) {
      const lower = (wheel * CAR.gears[car.gear - 1]) / CAR.gears[car.gear];
      if (lower < (car.throttle > 0.5 ? 4700 : 3400)) { car.gear--; car.shift = 0.16; }
    }
  }
  const share = frontShare(car.hand, drift, speed);
  const clutch = car.shift > 0 ? 0.1 : 1;
  let drive = ((torque(car.rpm) * fit.power * car.throttle * ratio) / CAR.wheelRadius) * clutch * 0.88;
  if (hasAssist) {
    // 빙판과 저속에서는 꺾을 때 뒷바퀴의 옆힘을 더 남겨요.
    const grip = smoothstep(0.24, 0.6, ground.mu * ground.load) * smoothstep(4, 10, speed);
    const turn = smoothstep(0.3, 0.9, Math.abs(car.hand) + Math.abs(drift));
    // 맞대어 잡는 동안 밟고 있으면 힘을 덜어요. 다 실리면 잡은 차가 그대로 반대쪽으로 넘어가 좌우로 흔들려요.
    const catching = smoothstep(0, 0.6, car.hand * Math.sign(drift)) * smoothstep(0.05, 0.25, Math.abs(drift));
    drive = Math.min(drive, (gripR / (1 - share)) * (0.99 - 0.33 * (1 - grip) * turn)) * (1 - 0.8 * catching);
  }
  if (car.gear < 0) drive *= car.vx < -7 ? 0 : -0.8;
  const engineBrake = (1 - car.throttle) * (260 + car.rpm * 0.11) * (assist === 'high' ? CALM.coast : 1) * Math.sign(car.vx) * clamp(Math.abs(car.vx), 0, 1);

  const grab = clamp(car.vx / 0.4, -1, 1);
  // 제동력은 진행을 거슬러 작용하고, 회전은 두 축의 옆힘으로 정해요.
  const braking = stop * ground.mu * weight * 0.93;
  const brakeX = braking * Math.cos(drift);
  let forceF = -brakeX * 0.62 * grab;
  let forceR = (drive - engineBrake) * (1 - share) - brakeX * 0.38 * grab;
  // 앞바퀴가 끄는 힘은 바퀴가 보는 쪽으로 작용해요. 맞댄 채 밟으면 차가 가던 쪽으로 펴져요.
  let pull = (drive - engineBrake) * share;
  const useF = clamp(Math.hypot(forceF, pull) / gripF, 0, 1.4) * (hasAssist ? 1 - 0.42 * stop * Math.abs(car.hand) : 1);
  const useR = Math.min(1, Math.abs(forceR) / gripR);
  // 크게 누운 채 헛도는 바퀴는 미는 힘과 옆힘을 같이 잃어요. 그래서 빨라지지 않고, 밟고 있으면 누운 채로 이어져요.
  // useR보다 먼저 덜면 옆힘이 도로 살아나 차가 저절로 펴져요. 얕은 각까지 걸면 처음 온 사람이 굽이를 못 빠져나와요.
  const spill = smoothstep(0.35, 0.9, Math.abs(drift));
  forceR -= 0.8 * spill * drive * (1 - share);
  pull -= 0.3 * spill * drive * share;
  car.wheelspin += (clamp(drive / (gripF + gripR) - 1, 0, 1) - car.wheelspin) * Math.min(1, 9 * dt);
  forceF = clamp(forceF, -gripF, gripF);
  forceR = clamp(forceR, -gripR, gripR);
  pull = clamp(pull, -gripF, gripF);

  // 옆힘: 앞뒤로 쓴 만큼 옆으로 버틸 힘이 줄어요(마찰원).
  const along = Math.max(Math.abs(car.vx), 1.6);
  const dir = car.vx >= 0 ? 1 : -1;
  const slipF = Math.atan2(car.vy + CAR.front * car.r, along) - car.steer * dir * roll;
  const slipR = Math.atan2(car.vy - CAR.rear * car.r, along);
  const sideF = -gripF * lateral(slipF) * Math.sqrt(Math.max(0.2, 1 - Math.min(1, useF) ** 2));
  const sideR = -gripR * lateral(slipR) * Math.sqrt(Math.max(0.24 + 0.22 * stop, 1 - useR ** 2 * (0.66 + 0.2 * spill)));
  car.slipFront = Math.abs(slipF) * roll;
  car.slipRear = Math.abs(slipR) * roll + car.wheelspin * 0.5;

  const cos = Math.cos(car.steer), sin = Math.sin(car.steer);
  const resist = 0.42 * car.vx * Math.abs(car.vx) + car.vx * (12 + ground.drag * CAR.mass);
  const pushX = forceF + pull * cos - sideF * sin + forceR - resist;
  const pushY = -braking * Math.sin(drift) + pull * sin + sideF * cos + sideR - car.vy * ground.drag * CAR.mass;
  car.ax = pushX / CAR.mass;
  car.ay = pushY / CAR.mass;
  const moment = CAR.front * (pull * sin + sideF * cos) - CAR.rear * sideR;

  // 서 있을 때는 비탈에서도 마찰로 버텨요.
  const holds = speed < 0.35 && gas < 0.05 && stop < 0.05 && Math.hypot(ground.riseAhead, ground.riseRight) < 0.3;
  const dvx = car.ax - G * ground.riseAhead + car.vy * car.r;
  const dvy = car.ay - G * ground.riseRight - car.vx * car.r;
  car.vx += dvx * dt;
  car.vy += dvy * dt;
  car.r += (moment / CAR.inertia) * dt;
  if (speed < 2) {
    // 아주 느릴 때는 바퀴가 구르는 대로만 움직여요. 옆 떨림이 없어져요.
    const blend = Math.min(1, 9 * dt) * (1 - speed / 2);
    car.vy -= car.vy * blend;
    car.r += ((car.vx * Math.tan(car.steer)) / wheelbase - car.r) * blend;
  }
  if (holds) { car.vx = 0; car.vy = 0; car.r = 0; }

  car.psi += car.r * dt;
  const s = Math.sin(car.psi), c = Math.cos(car.psi);
  car.x += (car.vx * s + car.vy * c) * dt;
  car.z += (-car.vx * c + car.vy * s) * dt;
}

/** 차체의 한 점(앞 fx, 오른쪽 fy)이 법선 n(세계 좌표)을 가진 단단한 것에 부딪힘. 부딪힌 속도를 돌려줘요. */
export function hit(car: Car, fx: number, fy: number, nx: number, nz: number, depth: number, bounce: number, scrape: number): number {
  const s = Math.sin(car.psi), c = Math.cos(car.psi);
  // 겹친 만큼은 여러 걸음에 나눠 밀어내요. 한 번에 옮기면 순간 이동처럼 보여요.
  const push = Math.min(depth, 0.03);
  car.x += nx * push;
  car.z += nz * push;
  const ahead = nx * s - nz * c, right = nx * c + nz * s;
  const px = car.vx - car.r * fy, py = car.vy + car.r * fx;
  const closing = px * ahead + py * right;
  if (closing >= 0) return 0;
  const arm = fx * right - fy * ahead;
  const impulse = -(1 + bounce) * closing / (1 + arm * arm * CAR.mass / CAR.inertia);
  // 회전을 제한해도 차체가 계속 파고들어 연달아 부딪히지 않게 해요.
  const jolt = Math.max(impulse, -car.vx * ahead - car.vy * right);
  const rub = clamp(car.vy * ahead - car.vx * right, -scrape * jolt, scrape * jolt);
  car.vx += jolt * ahead + rub * right;
  car.vy += jolt * right - rub * ahead;
  car.r = clamp(car.r + (impulse * arm * CAR.mass) / CAR.inertia, -1.6, 1.6);
  return -closing;
}

import { clamp, lerp, smoothstep } from './random.ts';

/** 뒷바퀴굴림 세단. 앞이 +vx, 오른쪽이 +vy, 오른쪽으로 도는 각속도가 +r. */
export const CAR = {
  mass: 1240, inertia: 1750, front: 1.22, rear: 1.36, height: 0.5,
  halfWidth: 0.86, halfLength: 2.2, wheelRadius: 0.31,
  gears: [3.65, 2.2, 1.52, 1.14, 0.88], final: 4.3, idle: 850, redline: 6700,
} as const;
const G = 9.81;

/**
 * 드리프트가 기본이에요. 핸들을 끝까지 꺾은 채 밟으면 power, 떼면 coast(rad)까지 흘러요.
 * 브레이크를 밟으면 무게가 앞으로 쏠려 뒤가 가벼워지니 brake까지 흘러요. 굽이 앞에서 밟으며 꺾으면 차를 안쪽으로 던질 수 있어요.
 * 뒤는 from에서 풀리기 시작해 to에서 다 풀려요. pull은 그 각으로 끄는 힘, calm은 빠를수록 도는 기세를 누르는 힘이에요.
 * 진짜 타이어처럼 끝까지 밟으면 핸들이 거의 안 먹어서, 밟으며 꺾은 만큼 앞바퀴의 옆힘을 abs(몫)만큼 남겨 줘요. 서는 거리는 그대로예요.
 * recover는 가속을 완전히 뗐을 때 접지 효과가 사라지기까지 걸리는 초예요.
 * swing은 풀린 뒤가 다시 붙기까지 걸리는 초예요. S자 굽이에서 반대로 넘길 때 차가 펴지는 순간 뒤가 붙어 버리면 돌던 기세가 끊겨요.
 * 한쪽으로 throw초쯤 버티면 무게가 다 실리고, 가속을 떼며 반대로 넘기면 그 무게가 spring초 안에 튕기며 뒤를 kick(rad/s²)으로 날려요.
 * 가속을 밟은 채 넘길 때는 튕기지 않아요. 놀라서 좌우로 고쳐 잡는 사람까지 휘청거려요.
 * 가속하며 핸들을 놓으면 keep(rad)보다 크게 흐르던 차는 계속 흐르고, straight보다 작게 흐르던 차는 rest초의 절반이 지난 뒤부터 스스로 펴져요.
 * 바로 펴지면 핸들을 톡톡 눌러 각을 버틸 수 없고, 짧게 맞댄 드리프트도 이어지지 않아요.
 */
const SLIDE = { power: 0.72, coast: 0.1, brake: 0.24, abs: 0.25, from: 0.04, to: 0.22, pull: 4, calm: 0.25, recover: 1, swing: 1, throw: 0.5, spring: 1, kick: 10, straight: 0.23, keep: 0.38, rest: 0.8 } as const;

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

export interface Car {
  x: number; z: number; psi: number;
  vx: number; vy: number; r: number;
  steer: number; hand: number;
  /** brake는 밟은 만큼 0..1. 후진하느라 밟은 것은 세지 않아요. free는 핸들을 놓고 지난 만큼 0..1. lean은 무게가 실린 쪽 -1..1. */
  bite: number; loose: number; lean: number; free: number; throttle: number; brake: number; gear: number; shift: number; rpm: number; wheelspin: number;
  /** 뒷바퀴와 앞바퀴의 미끄럼 정도 0..1+ (소리·눈보라용) */
  slipRear: number; slipFront: number;
  ax: number; ay: number;
}

export function createCar(x: number, z: number, psi: number): Car {
  return { x, z, psi, vx: 0, vy: 0, r: 0, steer: 0, hand: 0, bite: 0, loose: 0, lean: 0, free: 0, throttle: 0, brake: 0, gear: 0, shift: 0, rpm: CAR.idle, wheelspin: 0, slipRear: 0, slipFront: 0, ax: 0, ay: 0 };
}

function torque(rpm: number): number {
  const t = rpm / 1000;
  return clamp(95 + 52 * t - 6 * t * t, 60, 208) * (rpm > CAR.redline ? 0 : 1);
}

// 눈길 타이어: 봉우리가 넓고, 넘어서도 천천히 떨어져서 미끄러진 채로 조종할 수 있어요.
const lateral = (slip: number) => Math.sin(1.38 * Math.atan(8.5 * slip));

const approach = (from: number, to: number, step: number) => from + clamp(to - from, -step, step);

export function stepCar(car: Car, input: Controls, ground: Surface, hasAssist: boolean, dt: number): void {
  const speed = Math.hypot(car.vx, car.vy);
  const roll = clamp(speed / 4, 0, 1);

  // 조향: 손은 천천히 감고, 빠를수록 적게 꺾여요. 앞바퀴는 캐스터 때문에 가는 쪽을 따라가려 해요.
  const target = clamp(input.steer, -1, 1);
  const quick = Math.abs(target) < Math.abs(car.hand) || target * car.hand < 0 ? 9 : 5;
  car.hand = approach(car.hand, target, quick * dt);
  // 그 속도에서 접지력으로 돌 수 있는 만큼에, 타이어가 가장 잘 버티는 미끄럼각만 더해요.
  const base = CAR.front + CAR.rear;
  const limit = Math.min(0.56, (base * ground.mu * G) / Math.max(speed * speed, 1) + (hasAssist ? 0.13 : 0.19));
  const drift = Math.atan2(car.vy, car.vx) * smoothstep(0, 4, car.vx);
  // 맞댈 때 보조까지 앞바퀴를 더 꺾으면 짧게 눌러도 반대쪽으로 튀어요.
  const counter = car.hand * drift > 0;
  const extra = Math.abs(drift) * 0.75;
  const lock = counter ? Math.min(0.6, hasAssist ? Math.max(limit, extra) : limit + extra) : limit;
  car.free = car.hand === 0 ? Math.min(1, car.free + dt / SLIDE.rest) : 0;
  // 가속만 밟은 채 흐르는 차를 그대로 두는 정도
  const cruise = car.throttle * (1 - Math.abs(car.hand)) * lerp(1, smoothstep(SLIDE.straight, SLIDE.keep, Math.abs(drift)), smoothstep(0.5, 1, car.free));
  const follow = cruise + (counter ? Math.abs(car.hand) : 0);
  const wanted = clamp(car.hand * lock + drift * (hasAssist ? lerp(0.82, 0.55, follow) : 0.45) * roll, -0.75, 0.75);
  car.steer = approach(car.steer, wanted, 8 * dt);

  const weight = CAR.mass * G * ground.load;
  const shift = clamp((CAR.mass * car.ax * CAR.height) / base, -weight * 0.2, weight * 0.2);
  const loadF = (weight * CAR.rear) / base - shift;
  const loadR = (weight * CAR.front) / base + shift;
  const gripF = ground.mu * loadF, gripR = ground.mu * loadR;

  // 변속기와 엔진
  const isReverse = car.gear < 0;
  let gas = input.throttle, stop = input.brake;
  // 뒤로 미끄러지는 중이면 먼저 브레이크로 세우고 나서 후진해요.
  if (Math.abs(car.vx) < 0.6 && stop > 0.1 && gas < 0.1) car.gear = -1;
  else if (isReverse && (gas > 0.1 || car.vx > 0.8)) car.gear = 0;
  if (car.gear < 0) { gas = input.brake; stop = 0; }
  car.brake = stop;
  // 미끄러지며 가속을 뗀 만큼만 잠시 접지를 되찾아요. 직선에서 연타해도 쌓이지 않아요.
  const loose = smoothstep(SLIDE.from, SLIDE.to, Math.abs(drift));
  const moving = smoothstep(4, 10, car.vx);
  car.lean = approach(car.lean, car.hand, dt / (car.lean * car.hand >= 0 && Math.abs(car.hand) > Math.abs(car.lean) ? SLIDE.throw : SLIDE.spring));
  const thrown = smoothstep(0.5, 0.85, -car.lean * Math.sign(car.hand)) * Math.max(1 - car.throttle, stop) * moving;
  // 핸들이 가운데를 스치기만 해도 다 풀리지 않게, 넘긴 만큼만 풀어요.
  car.loose = Math.max(loose, thrown * Math.min(1, Math.abs(car.hand) * 3), car.loose - dt / SLIDE.swing);
  const previous = car.throttle;
  car.throttle = approach(previous, gas, 6 * dt);
  const lift = Math.max(0, previous - car.throttle) * loose * moving;
  car.bite = clamp(car.bite + lift - dt / SLIDE.recover, 0, 1);
  const bite = car.bite * car.throttle * moving;
  const ratio = (car.gear < 0 ? 3.4 : CAR.gears[car.gear]) * CAR.final;
  const wheelRpm = (Math.abs(car.vx) / CAR.wheelRadius) * ratio * 9.549;
  // 출발할 때는 바퀴가 따라올 때까지 클러치를 미끄러뜨려 회전수를 붙잡아요.
  const targetRpm = Math.max(CAR.idle + car.throttle * 1500, wheelRpm) * (1 + car.wheelspin * 0.55);
  car.rpm += (Math.min(targetRpm, CAR.redline + 150) - car.rpm) * Math.min(1, 14 * dt);
  car.shift = Math.max(0, car.shift - dt);
  if (car.gear >= 0 && car.shift === 0) {
    if (wheelRpm > 5900 && car.gear < CAR.gears.length - 1) { car.gear++; car.shift = 0.24; }
    else if (car.gear > 0) {
      const lower = (wheelRpm * CAR.gears[car.gear - 1]) / CAR.gears[car.gear];
      if (lower < (car.throttle > 0.5 ? 4700 : 3400)) { car.gear--; car.shift = 0.16; }
    }
  }
  const clutch = car.shift > 0 ? 0.1 : 1;
  let drive = ((torque(car.rpm) * car.throttle * ratio) / CAR.wheelRadius) * clutch * 0.88;
  if (hasAssist) {
    // 접지력을 살짝 넘기는 데까지만 허락해요. 크게 미끄러질수록 덜어서, 드리프트하면 속도가 조금 빠지고 안쪽으로 더 돌아요.
    drive = Math.min(drive, gripR * lerp(0.97, 0.7, clamp((Math.abs(drift) - 0.15) / 0.4, 0, 1)));
  }
  if (car.gear < 0) drive *= car.vx < -7 ? 0 : -0.8;
  const engineBrake = (1 - car.throttle) * (260 + car.rpm * 0.11) * Math.sign(car.vx) * clamp(Math.abs(car.vx), 0, 1);

  const grab = clamp(car.vx / 0.4, -1, 1);
  // 옆으로 흐르는 바퀴는 가는 쪽을 거슬러 버텨요. 차 방향으로만 세우면 흐르며 밟을 때 길이 거꾸로 휘어요.
  const brakeForce = stop * ground.mu * weight * 0.93 * Math.cos(drift) ** 2;
  let forceF = -brakeForce * 0.62 * grab;
  let forceR = drive - engineBrake - brakeForce * 0.38 * grab;
  const useF = clamp(Math.abs(forceF) / gripF, 0, 1.4) * (hasAssist ? 1 - SLIDE.abs * stop * Math.abs(car.hand) : 1), useR = clamp(Math.abs(forceR) / gripR, 0, 2.2);
  car.wheelspin += (clamp(drive / gripR - 1, 0, 1) - car.wheelspin) * Math.min(1, 9 * dt);
  forceF = clamp(forceF, -gripF, gripF);
  forceR = clamp(forceR, -gripR, gripR);

  // 옆힘: 앞뒤로 쓴 만큼 옆으로 버틸 힘이 줄어요(마찰원).
  const along = Math.max(Math.abs(car.vx), 1.6);
  const dir = car.vx >= 0 ? 1 : -1;
  const slipF = Math.atan2(car.vy + CAR.front * car.r, along) - car.steer * dir * roll;
  const slipR = Math.atan2(car.vy - CAR.rear * car.r, along);
  const sideF = -gripF * lateral(slipF) * Math.sqrt(Math.max(0.2, 1 - Math.min(1, useF) ** 2));
  const sideR = -gripR * lateral(slipR) * Math.sqrt(Math.max(0.24, 1 - Math.min(1, useR) ** 2 * 0.86));
  car.slipFront = Math.abs(slipF) * roll;
  car.slipRear = Math.abs(slipR) * roll + car.wheelspin * 0.5;

  const cos = Math.cos(car.steer), sin = Math.sin(car.steer);
  const resist = 0.42 * car.vx * Math.abs(car.vx) + car.vx * (12 + ground.drag * CAR.mass);
  const pushX = forceF * cos - sideF * sin + forceR - resist;
  const pushY = forceF * sin + sideF * cos + sideR - car.vy * ground.drag * CAR.mass;
  car.ax = pushX / CAR.mass;
  car.ay = pushY / CAR.mass;
  let moment = CAR.front * (forceF * sin + sideF * cos) - CAR.rear * sideR;
  // 돌던 기세는 늘 조금 눌러 줘요. 보조가 켜져 있으면 핸들과 가속이 고른 각까지만 흘러요. 돌아 버리지 않아요.
  // 진행 방향과 나란한 눈의 저항은 차를 돌리지 않아요.
  const path = clamp((car.ay + car.vy * ground.drag) / Math.max(speed, 3), -1, 1);
  // 반대로 넘기는 동안: 차는 펴졌지만 뒤는 아직 풀려 있고, 새 쪽으로 핸들과 가속을 버티고 있을 때
  const carry = counter ? 0 : (car.loose - loose) * Math.abs(car.hand) * car.throttle;
  let turn = SLIDE.calm * speed * (path - car.r) * (hasAssist ? 1 - carry : 0.4);
  if (hasAssist) {
    // 톡 누르면 얌전하고, 버티면 뒤가 풀리면서 확 흘러요.
    const power = counter ? 0 : car.throttle * car.loose * (1 - bite) * moving;
    const goal = -car.hand * Math.max(lerp(SLIDE.coast, SLIDE.power, power), counter ? 0 : SLIDE.brake * stop);
    turn += SLIDE.kick * thrown * car.hand * (counter ? 1 - loose : 1);
    turn += SLIDE.pull * (1 + 1.5 * stop) * (1 - cruise * (1 - bite)) * (drift - goal);
  }
  moment += CAR.inertia * turn * roll;

  // 서 있을 때는 비탈에서도 마찰로 버텨요.
  const holds = speed < 0.35 && gas < 0.05 && stop < 0.05 && Math.hypot(ground.riseAhead, ground.riseRight) < 0.3;
  // 재가속할 때 속도에 수직으로만 힘을 줘서 옆으로 가던 속도를 앞으로 돌려요.
  const hook = bite * ground.mu * ground.load * clamp(car.vy / SLIDE.recover, -G, G) / Math.max(speed, 1);
  const dvx = car.ax - G * ground.riseAhead + car.vy * (car.r + hook);
  const dvy = car.ay - G * ground.riseRight - car.vx * (car.r + hook);
  car.vx += dvx * dt;
  car.vy += dvy * dt;
  car.r += (moment / CAR.inertia) * dt;
  if (speed < 2) {
    // 아주 느릴 때는 바퀴가 구르는 대로만 움직여요. 옆 떨림이 없어져요.
    const calm = Math.min(1, 9 * dt) * (1 - speed / 2);
    car.vy -= car.vy * calm;
    car.r += ((car.vx * Math.tan(car.steer)) / base - car.r) * calm;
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

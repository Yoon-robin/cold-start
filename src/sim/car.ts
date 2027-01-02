import { clamp, lerp, smoothstep } from './random.ts';
import type { Fitness } from './damage.ts';

/** 차의 물리 버전. 같은 솜씨로 달린 시간이 달라질 만큼 바꾸면 올려요. 기록과 공유 링크, 같이 달리는 방이 이 번호로 예전 차와 나뉘어요. */
export const MODEL: number = 2;

/** 네바퀴굴림 랠리차. 앞이 +vx, 오른쪽이 +vy, 오른쪽으로 도는 각속도가 +r. track은 바퀴까지의 반 폭(m)이에요. */
export const CAR = {
  mass: 1240, inertia: 1750, front: 1.22, rear: 1.36, height: 0.5, track: 0.78,
  halfWidth: 0.86, halfLength: 2.2, wheelRadius: 0.31,
  gears: [3.65, 2.2, 1.52, 1.14, 0.88], final: 4.3, idle: 850, redline: 6700,
} as const;
const G = 9.81;
const wheelbase = CAR.front + CAR.rear;
/** 출발할 때 힘을 셈하려고 붙잡아 두는 회전수(공회전에 보태는 rpm)와, 귀에 들리는 클러치가 물리는 회전수, 다 붙어서 바퀴와 같아지는 회전수 */
const CLUTCH = { hold: 1500, bite: 1550, free: 3200 } as const;

/**
 * 구동계. 가운데 차동 장치 없이 앞뒤가 한 축처럼 묶여 돌고, 손 브레이크를 당기는 동안에만 뒤가 떨어져요. Rally2 차의 짜임이에요.
 * 좌우는 판이 맞물리는 차동 제한이라 바퀴의 빠르기 차이를 slack만큼만 봐줘요. most(N m)와 kw는 그 등급 차의 엔진이 내는 힘이에요.
 * wheel(축 하나)과 engine은 도는 무게(kg m²), up과 down은 기어를 바꾸느라 힘이 끊기는 시간(초)이에요.
 */
const LINE = { slack: 0.7, most: 425, kw: 214, loss: 0.88, wheel: 2.2, engine: 0.11, up: 0.08, down: 0.1 } as const;
/** 브레이크가 차 무게의 몇 배까지 무는지와 앞바퀴의 몫, 손 브레이크가 뒷바퀴를 무는 힘 */
const BRAKE = { power: 0.91, front: 0.6, hand: 0.5 } as const;
/** 하중이 앞뒤로 옮겨 가는 데 걸리는 시간(초)과, 옆으로 기울 때 안쪽이 들려 뒤가 앞보다 덜 무는 만큼 */
const BODY = { squat: 0.13, tail: 0.94 } as const;
/** 앞바퀴가 꺾이는 끝(rad), 후진할 때 꺾는 끝(rad), 손이 꺾을 수 있는 빠르기(rad/s). 랠리 핸들은 두 바퀴가 안 되게 끝까지 돌고, 사람은 1초에 세 바퀴를 못 돌려요. */
const STEER = { lock: 0.66, back: 0.4, rate: 2.2 } as const;

/** 운전 보조. high는 처음 온 사람이 미끄러짐을 쉽게 잡게 해요. */
export type Assist = 'off' | 'normal' | 'high';
/**
 * 보조는 손과 발을 거들 뿐이고 차의 물리는 보조를 몰라요. off면 아무것도 거들지 않아요.
 * bite: 꺾으면 앞바퀴를 먼저 이만큼(rad)만 꺾어요. 눈을 가장 잘 무는 0.25 rad에 조금 못 미쳐요. 차가 눕기 시작하면 누운 각의 follow배를 더 꺾어요.
 * calm: 차가 pace(rad/s)보다 빨리 돌면 넘친 만큼의 calm배로 꺾은 손을 풀어요. 굽이를 도는 데 드는 만큼은 미끄러짐이 아니라서 HANDS.swing(rad/s)을 더해 봐줘요. 헤어핀은 천천히 가도 빨리 돌아요. hold: 차가 이만큼(rad) 누워 갈수록 손을 풀어서 돌아 버리지 않게 해요.
 * lead: 놓은 핸들이 도는 기세(초)만큼 앞질러 맞대요.
 * spin, lock: 바퀴가 이만큼 헛돌거나 잠기면 페달을 덜어요. 진짜 차의 TC와 ABS예요. coast: 가속을 떼면 브레이크를 이만큼 밟아요.
 */
interface Help { bite: number; follow: number; pace: number; calm: number; hold: number; lead: number; spin: number; lock: number; coast: number }
/** 닿을 일이 없는 한도: 거들지 않아요. */
const FREE = 99;
const HELP: Record<Assist, Help> = {
  off: { bite: FREE, follow: 0, pace: FREE, calm: 0, hold: FREE, lead: 0, spin: FREE, lock: FREE, coast: 0 },
  normal: { bite: 0.15, follow: 2, pace: 0.4, calm: 1, hold: 1, lead: 0.4, spin: 0.2, lock: 0.13, coast: 0 },
  high: { bite: 0.15, follow: 2, pace: 0.4, calm: 1, hold: 0.7, lead: 0.4, spin: 0.14, lock: 0.16, coast: 0.06 },
};
/** 보조가 누운 차를 붙드는 손: 남은 각의 firm배를 꺾고, 도는 기세는 feel(초)만큼 앞질러 봐요. 브레이크를 밟는 동안에는 braking배만 눕혀요. 지나치면 counter(rad)까지 맞대요. */
const HANDS = { firm: 2, feel: 0.7, braking: 0.6, counter: 0.25, swing: 0.1 } as const;

/**
 * 핸들을 꺾고 푸는 손의 빠르기(1/s). 보조가 없을 때 키로 꺾으면 tap까지만 바로 꺾고(눈을 잘 무는 각), 누르고 있는 동안 wind로 천천히 끝까지 감아요.
 * 안 그러면 톡 눌러도 끝까지 꺾여서, 스틱으로는 잘 달리는 차를 키로는 몰 수 없어요. 보조가 있으면 꺾을 각을 보조가 정해요.
 */
const HAND = { turn: 3.6, free: 13, tap: 0.24, wind: 0.4 } as const;
/** 손 브레이크를 당기거나 놓는 빠르기(1/s) */
const HAND_PULL = 6;

/** handbrake는 당긴 만큼 0..1이에요. isKey는 스틱과 달리 조금만 꺾을 길이 없는 키나 화면 단추로 꺾었는지예요. */
export interface Controls { steer: number; throttle: number; brake: number; handbrake?: number; isKey?: boolean }
/** 앞 왼쪽, 앞 오른쪽, 뒤 왼쪽, 뒤 오른쪽 바퀴 */
export type Wheels = readonly [number, number, number, number];
export interface Surface {
  mu: Wheels;
  /** 깊은 눈이 바퀴를 붙잡는 힘(m/s² 매 m/s) */
  drag: Wheels;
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
  /** brake는 밟은 만큼, pull은 손 브레이크를 당긴 만큼 0..1. 후진은 제외해요. */
  throttle: number; brake: number; pull: number;
  /** 보조가 덜어 낸 가속(tc)과 브레이크(abs)의 몫 0..1 */
  tc: number; abs: number;
  gear: number; shift: number; rpm: number;
  /** 앞뒤 바퀴가 구르는 빠르기(m/s). 헛돌면 차보다 빠르고 잠기면 0이에요. */
  rollFront: number; rollRear: number;
  /** 앞에서 뒤로 옮겨 간 하중(N) */
  squat: number;
  /** 바퀴가 향한 쪽과 가는 쪽이 벌어진 각(rad) */
  slipRear: number; slipFront: number;
  ax: number; ay: number;
}

export function createCar(x: number, z: number, psi: number): Car {
  return { x, z, psi, vx: 0, vy: 0, r: 0, steer: 0, hand: 0, throttle: 0, brake: 0, pull: 0, tc: 0, abs: 0, gear: 0, shift: 0, rpm: CAR.idle, rollFront: 0, rollRear: 0, squat: 0, slipRear: 0, slipFront: 0, ax: 0, ay: 0 };
}

const ratioOf = (gear: number): number => (gear < 0 ? 3.4 : CAR.gears[gear]) * CAR.final;
/** 그 빠르기(m/s)와 기어로 바퀴에 꼭 맞물린 엔진의 회전수 */
export const wheelRpmAt = (speed: number, gear: number): number => (Math.abs(speed) / CAR.wheelRadius) * ratioOf(gear) * 9.549;

/** 미끄러지는 빠르기(m/s). from까지는 구르는 타이어가 늘 조금 미끄러지는 것이라 못 느끼고, most면 다 미끄러진 것이에요. */
const SKID = { from: 1, most: 9 } as const;
/** 앞뒤 바퀴가 땅 위에서 미끄러지는 정도 0..1. 잠기거나, 헛돌거나, 옆으로 쓸리면 커져요. */
export function skidOf(car: Pick<Car, 'vx' | 'vy' | 'rollFront' | 'rollRear' | 'slipFront' | 'slipRear'>): { front: number; rear: number } {
  const of = (roll: number, slip: number) => clamp((Math.hypot(roll - car.vx, Math.hypot(car.vx, car.vy) * Math.sin(slip)) - SKID.from) / (SKID.most - SKID.from), 0, 1);
  return { front: of(car.rollFront, car.slipFront), rear: of(car.rollRear, car.slipRear) };
}

/** 바퀴가 이만큼 돌면 올리고, 내려서 이만큼도 안 돌면 내리는 회전수(rpm) */
const SHIFT = { up: 5900, down: 3400 } as const;
/** 지금처럼 빨라지거나 느려지면 soon초 뒤에 물려 있을 기어 */
export function gearIn(car: Car, soon = 0): number {
  if (car.gear < 0) return car.gear;
  const more = car.ax * soon, speed = Math.hypot(car.vx, car.vy) + more;
  // 헛도는 바퀴를 본 대로 믿으면 얼음에서 출발하다 5단까지 가요. 내리는 문턱은 올린 바로 뒤의 차 빠르기보다 낮아야 두 기어를 오가지 않아요.
  const spinning = Math.max(speed, Math.min(Math.abs(car.rollFront) + more, speed * 1.5 + 1));
  if (wheelRpmAt(spinning, car.gear) > SHIFT.up) return Math.min(car.gear + 1, CAR.gears.length - 1);
  return car.gear > 0 && wheelRpmAt(speed, car.gear - 1) < SHIFT.down ? car.gear - 1 : car.gear;
}

/**
 * 클러치가 미끄러지는 동안 귀와 계기판에 보태는 회전수. 달리는 힘은 붙잡아 둔 car.rpm으로 셈하지만,
 * 그대로 들려주면 출발할 때마다 한 음에 1초 넘게 멈춰 있어요. 낮게 물려서 차가 가는 만큼 올라가요.
 */
export function clutchSlip(car: Car): number {
  if (car.gear > 0) return 0;
  const wheel = wheelRpmAt(car.rollFront, car.gear);
  if (wheel >= CLUTCH.free) return 0;
  return car.throttle * (lerp(CLUTCH.bite, CLUTCH.free, wheel / CLUTCH.free) - Math.max(CAR.idle + CLUTCH.hold, wheel));
}

/** 끝까지 밟았을 때 터보 엔진이 내는 힘(N m). 3천 rpm부터 다 나오고, 높은 회전에서는 흡기 제한에 막혀요. */
const torque = (rpm: number): number => Math.min(lerp(230, LINE.most, smoothstep(1200, 3000, rpm)), (LINE.kw * 9549) / rpm);
/** 발을 뗐을 때 엔진이 버티는 힘(N m) */
const friction = (rpm: number): number => 14 + rpm * 0.0062;

/** 눈길 타이어가 미끄러진 만큼 내는 힘. 봉우리가 넓고, 넘어서도 천천히 떨어져서 미끄러진 채로 조종할 수 있어요. 잔 미끄러짐에서는 GRIP_SLOPE배예요. */
const gripAt = (slip: number) => Math.sin(1.38 * Math.atan(8.5 * slip));
const GRIP_SLOPE = 1.38 * 8.5;

const approach = (from: number, to: number, step: number) => from + clamp(to - from, -step, step);
/** 페달을 덜기 시작하는 미끄럼 from을 넘을수록 남는 몫 1..0 */
const ease = (slip: number, from: number) => 1 - smoothstep(from, from * 1.8, slip);

/**
 * 손이 앞바퀴를 어디로 꺾으려 하는지(rad). 놓은 핸들은 바퀴가 가는 쪽으로 스스로 돌아가고(캐스터), 누른 만큼 그쪽 끝까지 꺾여요.
 * 힘이 돌아오는 핸들이 없는 키와 스틱에서는 각을 그대로 정하면 미끄러질 때 얼마나 맞대야 하는지 알 길이 없어요.
 */
function aimWheels(car: Car, help: Help): number {
  // 뒤로 갈 때는 앞바퀴가 끌려가서 놓아두면 차가 돌아요. 사람처럼 핸들을 쥐고 누른 만큼만 꺾어요.
  if (car.gear < 0) return car.hand * STEER.back;
  const way = Math.sign(car.vx || 1), side = Math.sign(car.hand), ahead = Math.max(Math.abs(car.vx), 2);
  const going = Math.atan2(car.vy + CAR.front * car.r, ahead) * way;
  // 꺾은 쪽으로 차가 이미 누운 각
  const lying = -side * Math.atan2(car.vy, ahead) * way;
  const room = HANDS.firm * (help.hold * lerp(1, HANDS.braking, car.brake) - lying - HANDS.feel * side * car.r);
  // 옆힘이 차를 길을 따라 돌리는 빠르기
  const turning = (side * car.ay) / (ahead * way);
  const most = help.bite + help.follow * Math.max(0, lying) - help.calm * Math.max(0, side * car.r - Math.max(help.pace, turning + HANDS.swing));
  const inward = clamp(room, -HANDS.counter, Math.max(-HANDS.counter, most));
  const turned = clamp(going + side * inward, -STEER.lock, STEER.lock), loose = clamp(going - help.lead * car.r, -STEER.lock, STEER.lock);
  return lerp(loose, turned, Math.abs(car.hand));
}

export function stepCar(car: Car, input: Controls, ground: Surface, assist: Assist, dt: number, fit = FIT): void {
  const help = HELP[assist];
  const speed = Math.hypot(car.vx, car.vy);

  const target = clamp(input.steer, -1, 1);
  const isFreed = Math.abs(target) < Math.abs(car.hand) || target * car.hand < 0, isWinding = input.isKey && help.bite === FREE && Math.abs(car.hand) >= HAND.tap;
  car.hand = approach(car.hand, target, (isFreed ? HAND.free : isWinding ? HAND.wind : HAND.turn) * dt);
  car.steer = approach(car.steer, aimWheels(car, help), STEER.rate * dt);

  // 변속기와 엔진
  car.pull = approach(car.pull, clamp(input.handbrake ?? 0, 0, 1), HAND_PULL * dt);
  let gas = input.throttle, stop = input.brake;
  // 미끄러지는 중이면 먼저 브레이크로 세우고 나서 후진해요.
  if (speed < 0.6 && stop > 0.1 && gas < 0.1) car.gear = -1;
  else if (car.gear < 0 && (gas > 0.1 || car.vx > 0.8)) car.gear = 0;
  const isReverse = car.gear < 0, way = isReverse ? -1 : 1;
  if (isReverse) { gas = input.brake; stop = 0; }
  car.brake = stop;
  car.throttle = approach(car.throttle, gas, 8 * dt);
  const ratio = ratioOf(car.gear);
  // 출발할 때는 바퀴가 따라올 때까지 클러치를 미끄러뜨려 회전수를 붙잡아요.
  const held = Math.max(CAR.idle + car.throttle * CLUTCH.hold, wheelRpmAt(car.rollFront, car.gear));
  car.rpm += (Math.min(held, CAR.redline + 50) - car.rpm) * Math.min(1, 25 * dt);
  car.shift = Math.max(0, car.shift - dt);
  const gear = car.shift > 0 ? car.gear : gearIn(car);
  if (gear !== car.gear) { car.shift = gear > car.gear ? LINE.up : LINE.down; car.gear = gear; }

  const weight = CAR.mass * G * ground.load;
  const shifted = clamp(car.squat, -weight * 0.2, weight * 0.2);
  const loadFront = (((weight * CAR.rear) / wheelbase - shifted) / 2) * fit.gripFront, loadRear = (((weight * CAR.front) / wheelbase + shifted) / 2) * fit.gripRear * BODY.tail;
  const cos = Math.cos(car.steer), sin = Math.sin(car.steer);

  // 바퀴 넷이 저마다 제자리의 빠르기로 미끄러져요. 힘은 미끄러지는 쪽을 거스르고, 그 크기는 하중과 마찰을 넘지 못해요.
  let pushX = 0, pushY = 0, moment = 0, asideFront = 0, asideRear = 0;
  /** 축마다 바퀴가 땅을 미는 힘(N), 구르는 빠르기가 1 m/s 달라질 때 바뀌는 힘, 앞뒤와 옆으로 미끄러진 몫 */
  const front = { pull: 0, stiff: 0, spun: 0, aside: 0 }, rear = { pull: 0, stiff: 0, spun: 0, aside: 0 };
  for (let i = 0; i < 4; i++) {
    const isFront = i < 2, axle = isFront ? front : rear, arm = isFront ? CAR.front : -CAR.rear, across = i % 2 ? CAR.track : -CAR.track;
    const wx = car.vx - car.r * across, wy = car.vy + car.r * arm;
    const c = isFront ? cos : 1, s = isFront ? sin : 0;
    const along = wx * c + wy * s, aside = wy * c - wx * s;
    // 차동 장치가 봐주는 만큼은 안쪽 바퀴가 천천히 돌아요.
    const turn = (isFront ? car.rollFront : car.rollRear) - LINE.slack * car.r * across;
    const base = Math.max(Math.abs(along), Math.abs(turn), 2);
    const sx = (turn - along) / base, sy = -aside / base, slip = Math.hypot(sx, sy);
    const force = ground.mu[i] * (isFront ? loadFront : loadRear) * (slip > 1e-6 ? gripAt(slip) / slip : GRIP_SLOPE);
    const fx = force * sx, fy = force * sy, snow = (ground.drag[i] * CAR.mass) / 4;
    const px = fx * c - fy * s - snow * wx, py = fx * s + fy * c - snow * wy;
    pushX += px;
    pushY += py;
    moment += arm * py - across * px;
    axle.pull += fx;
    axle.stiff += force / base;
    axle.spun += sx / 2;
    axle.aside += sy / 2;
    const skid = Math.abs(aside) / Math.max(Math.abs(along), 2);
    if (isFront) asideFront = Math.max(asideFront, skid);
    else asideRear = Math.max(asideRear, skid);
  }

  // 엔진은 묶인 네 바퀴를 함께 돌리고 브레이크는 축마다 붙잡아요. 바퀴는 가벼워서 땅의 힘이 달라지는 것까지 넣어 풀어야 떨지 않아요.
  const isSplit = car.pull > 0.05, clutch = car.shift > 0 ? 0.1 : 1, gearing = (clutch * ratio) / CAR.wheelRadius;
  const spun = Math.max(front.spun, isSplit ? 0 : rear.spun, 0) * (isReverse ? 0 : 1) + (isReverse ? Math.max(-front.spun, -rear.spun, 0) : 0);
  const isOver = car.rpm > CAR.redline || (isReverse && car.vx < -7);
  const drawn = ease(spun, help.spin);
  car.tc = car.throttle * (1 - drawn);
  const push = isOver ? 0 : way * torque(car.rpm) * fit.power * LINE.loss * car.throttle * drawn;
  const back = friction(car.rpm) * (1 - car.throttle) * clamp(car.rollFront, -1, 1);
  const press = Math.max(stop, isReverse ? 0 : help.coast * (1 - car.throttle)) * BRAKE.power * CAR.mass * G;
  /** 한 축의 바퀴가 dt 뒤에 구르는 빠르기와 도는 무게. 브레이크는 바퀴를 세우기만 하고 거꾸로 돌리지는 못해요. */
  const turn = (roll: number, axle: typeof front, drive: number, stop: number, spinning: number) => {
    const heavy = (LINE.wheel + spinning) / CAR.wheelRadius ** 2 + dt * axle.stiff;
    return { heavy, roll: approach(roll + (dt * (drive - axle.pull)) / heavy, 0, (dt * stop) / heavy) };
  };
  const bitten = (axle: typeof front) => ease(Math.hypot(Math.max(0, -axle.spun * Math.sign(car.vx)), axle.aside), help.lock), bites = [bitten(front), bitten(rear)];
  car.abs = stop * (1 - Math.min(...bites));
  const engine = LINE.engine * ratio * ratio * clutch, drive = gearing * (push - back);
  const a = turn(car.rollFront, front, isSplit ? drive : drive / 2, press * BRAKE.front * bites[0], isSplit ? engine : engine / 2);
  const b = turn(car.rollRear, rear, isSplit ? 0 : drive / 2, press * (1 - BRAKE.front) * bites[1] + car.pull * BRAKE.hand * CAR.mass * G, isSplit ? 0 : engine / 2);
  const both = (a.roll * a.heavy + b.roll * b.heavy) / (a.heavy + b.heavy);
  car.rollFront = isSplit ? a.roll : both;
  car.rollRear = isSplit ? b.roll : both;

  const roll = clamp(speed / 4, 0, 1);
  car.slipFront = Math.atan(asideFront) * roll;
  car.slipRear = Math.atan(asideRear) * roll;

  car.squat += ((pushX * CAR.height) / wheelbase - car.squat) * Math.min(1, dt / BODY.squat);
  pushX -= 0.42 * car.vx * Math.abs(car.vx) + car.vx * 12;
  car.ax = pushX / CAR.mass;
  car.ay = pushY / CAR.mass;

  // 서 있을 때는 비탈에서도 마찰로 버텨요.
  const holds = speed < 0.35 && gas < 0.05 && stop < 0.05 && Math.hypot(ground.riseAhead, ground.riseRight) < 0.3;
  const dvx = car.ax - G * ground.riseAhead + car.vy * car.r;
  const dvy = car.ay - G * ground.riseRight - car.vx * car.r;
  car.vx += dvx * dt;
  car.vy += dvy * dt;
  car.r += (moment / CAR.inertia) * dt;
  if (holds) car.vx = car.vy = car.r = car.rollFront = car.rollRear = 0;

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

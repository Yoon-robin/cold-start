import type { Car } from '../sim/car.ts';
import { clamp, lerp } from '../sim/random.ts';

/** 바퀴가 땅 위에서 미끄러지는 빠르기(m/s). from까지는 구르는 타이어가 늘 조금 미끄러지는 것이라 안 들리고, most면 가장 크게 긁어요. */
const SKID = { from: 1, most: 9 } as const;
/** 긁는 높이(Hz). 앞은 눈을 밀며 거칠게, 뒤는 쓸고 지나가며 높게 나요. 그래서 앞이 밀리는지 뒤가 도는지 귀로 갈려요. */
const PITCH = { front: [820, 620], rear: [1150, 1800] } as const;
/** 브레이크를 밟은 앞바퀴가 눈을 미는 몫, 그냥 구를 때 자글거리는 몫 */
const PRESS = 0.16, ROLL = 0.0275;

/** 한 축이 긁는 크기 0..1과 높이(Hz) */
interface Scrub { size: number; pitch: number }

/**
 * 바퀴가 내는 소리의 크기와 높이. 차의 빠르기가 아니라 바퀴가 정말 구르고 미끄러지는 빠르기로 정해서,
 * 잠기면 구르는 울림이 사라지며 긁고, 헛돌면 차가 안 나가도 울림이 올라가요.
 */
export function hearTyres(car: Pick<Car, 'vx' | 'vy' | 'brake' | 'rollFront' | 'rollRear' | 'slipFront' | 'slipRear'>): { hum: number; front: Scrub; rear: Scrub } {
  const speed = Math.hypot(car.vx, car.vy);
  const scrub = (roll: number, slip: number, [low, high]: readonly [number, number]): Scrub => {
    const size = clamp((Math.hypot(roll - car.vx, speed * Math.sin(slip)) - SKID.from) / (SKID.most - SKID.from), 0, 1);
    return { size, pitch: lerp(low, high, size) };
  };
  const front = scrub(car.rollFront, car.slipFront, PITCH.front), rear = scrub(car.rollRear, car.slipRear, PITCH.rear);
  const fast = clamp(speed / 28, 0, 1), roll = ROLL * fast, push = front.size + PRESS * car.brake * clamp(speed / 9, 0, 1), all = push + roll;
  // 그냥 구르면 빠를수록 높게 자글거리다가, 눈을 밀고 긁을수록 거친 쪽으로 옮겨 가요.
  const pitch = all > 0 ? (push * front.pitch + roll * lerp(650, 1350, fast)) / all : front.pitch;
  return { hum: (Math.abs(car.rollFront) + Math.abs(car.rollRear)) / 2, front: { size: all, pitch }, rear };
}

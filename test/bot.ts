import type { Controls } from '../src/sim/car.ts';
import { steerAlong, type Drive } from '../src/sim/drive.ts';
import { clamp } from '../src/sim/random.ts';

/** 앞을 보고 굽이에 맞춰 속도를 줄이는 시험용 운전자 */
export function botInput(drive: Drive, grip = 0.4): Controls {
  const { car, road, spot } = drive;
  const v = drive.speed;
  let limit = 40;
  for (let d = 0; d < 110; d += 4) {
    const q = road.at(spot.s + d);
    const mu = grip * (q.ice > 0.3 ? 0.45 : 1);
    const corner = Math.sqrt((mu * 9.81) / Math.max(Math.abs(q.k), 1e-4));
    limit = Math.min(limit, Math.sqrt(corner * corner + 2 * 2.6 * d));
  }
  return { steer: steerAlong(road, car, spot.s), throttle: clamp((limit - v) * 0.5, 0, 1), brake: clamp((v - limit) * 0.35, 0, 1) };
}

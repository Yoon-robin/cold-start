import type { Controls } from '../src/sim/car.ts';
import type { Drive } from '../src/sim/drive.ts';
import { clamp } from '../src/sim/random.ts';

/** 앞을 보고 굽이에 맞춰 속도를 줄이는 시험용 운전자 */
export function botInput(drive: Drive, grip = 0.4): Controls {
  const { car, road, spot } = drive;
  const v = drive.speed;
  const p = road.at(spot.s + 5 + v * 0.55);
  const want = Math.atan2(p.x - car.x, -(p.z - car.z));
  const drift = car.vx > 3 ? Math.atan2(car.vy, car.vx) : 0;
  const off = Math.atan2(Math.sin(want - car.psi - drift), Math.cos(want - car.psi - drift));
  let limit = 40;
  for (let d = 0; d < 110; d += 4) {
    const q = road.at(spot.s + d);
    const mu = grip * (q.ice > 0.3 ? 0.45 : 1);
    const corner = Math.sqrt((mu * 9.81) / Math.max(Math.abs(q.k), 1e-4));
    limit = Math.min(limit, Math.sqrt(corner * corner + 2 * 2.6 * d));
  }
  return { steer: clamp(off * 3.2, -1, 1), throttle: clamp((limit - v) * 0.5, 0, 1), brake: clamp((v - limit) * 0.35, 0, 1), handbrake: false };
}

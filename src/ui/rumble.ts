import { skidOf } from '../sim/car.ts';
import type { Drive } from '../sim/drive.ts';
import { clamp, smoothstep } from '../sim/random.ts';

/** 게임패드의 묵직한 모터와 잔떨림 모터의 세기 0..1 */
export interface Shake { heavy: number; light: number }
export const STILL: Shake = { heavy: 0, light: 0 };

/** 차가 하는 일을 손으로 느끼게 해요. 곧게 달릴 때는 조용해야 미끄러지기 시작한 것을 알아채요. */
export class Rumble {
  private knock = 0;

  update(drive: Drive, dt: number): Shake {
    const { spot, speed } = drive, scrape = drive.scrape.force * smoothstep(1, 10, speed);
    this.knock *= Math.exp(-7 * dt);
    for (const { what, speed: force } of drive.impacts) this.knock = Math.max(this.knock, what === 'post' ? 0.35 : clamp(force / 9, 0.15, 1));
    const knock = this.knock < 0.03 ? 0 : this.knock;
    if (drive.outcome) return { heavy: knock, light: knock * 0.6 };
    // 앞이 밀리면 핸들이 무겁게 울고, 뒤가 쓸리면 잘게 떨려요.
    const { front, rear } = skidOf(drive.car);
    const bank = Math.max(smoothstep(3.6, 5.2, Math.abs(spot.lat)) * (1 - drive.road.at(spot.s).tunnel) * smoothstep(1, 14, speed), Math.abs(drive.lean));
    const engine = drive.isCranking ? 0.3 : 0;
    return { heavy: Math.max(knock, front * 0.3, bank * 0.4, scrape * 0.35, engine * 0.5), light: Math.max(knock * 0.6, rear * 0.5, front * 0.25, bank * 0.3, scrape * 0.7, drive.gust * 0.25, engine) };
  }
}

import { SPRINT, type Drive } from '../sim/drive.ts';
import { smoothstep } from '../sim/random.ts';
import { findMark, findPull, isBraking, stayAhead } from '../sim/trace.ts';
import type { Burst } from './burst.ts';
import { createBeam, Other, shadeAt, type Leader, type Parts } from './other.ts';

/** 내 차와 헷갈리지 않는 칠 */
const PAINT = 0xb98a2c;

/** 함께 달리는 차: 내 최고 기록, 없으면 다음 목표. 아직 기록이 하나도 없는 사람에게는 길을 보여 주는 앞차예요. 부딪히지 않고, 겹치면 앞이 안 보이니 가까워질수록 옅어져요. */
export class Rival {
  readonly beam = createBeam();
  private readonly car: Other;
  private trace: readonly number[] = [];
  private isGuide = false;
  private ahead = 0;
  /** 이번 장면에 이 차가 있는 자리. 안 보이면 null */
  leader: Leader | null = null;

  constructor(parts: Parts) { this.car = new Other(parts, PAINT, '7'); }

  get group() { return this.car.group; }

  /** 새 판에서 함께 달릴 차. isGuide면 시계 대신 내 앞을 지켜요. */
  follow(trace: readonly number[], isGuide: boolean): void {
    this.trace = trace;
    this.isGuide = isGuide;
    this.ahead = 0;
    this.car.settle();
  }

  /** 다시 보는 장면에는 내 차만 나와요(isHidden). 길가의 카메라가 앞차의 전조등 앞에 서면 화면이 하얗게 타고 내 차가 가려져요. */
  update(dt: number, drive: Drive, burst: Burst, snow: number, isHidden: boolean): void {
    this.beam.intensity = 0;
    this.leader = null;
    if (isHidden) return this.car.hide();
    const { road, time: clock, distance, spot, speed } = drive;
    const before = this.ahead;
    if (this.isGuide && this.trace.length) this.ahead = stayAhead(this.trace, this.ahead, distance, dt);
    const time = this.isGuide ? this.ahead : clock;
    const mark = findMark(this.trace, time);
    const gap = mark ? Math.abs(mark.s - spot.s) : 0;
    // 자취가 끝나는 정상에서는 뚝 사라지지 않게 옅어져요.
    const shown = smoothstep(3.5, 8, gap) * (mark ? smoothstep(SPRINT - 2, SPRINT - 22, mark.s) : 0);
    if (!mark || !shown || mark.s >= road.end) return this.car.hide();
    // 앞차는 내가 멈추거나 후진하면 그 자리에 서요.
    const pace = findPull(this.trace, time), rate = !this.isGuide ? 1 : before && Math.min(1, (this.ahead - before) / Math.max(dt, 1e-4)), isWaiting = this.isGuide && (speed < 1 || rate < 0.01);
    // 앞에 있을 때만 비춰요. 뒤에서 비추면 내 차를 뚫고 계기판까지 밝아지고 거울이 온통 뿌예져요.
    const lit = mark.s > spot.s ? shown : 0;
    this.car.show(dt, { ...mark, ...pace, speed: pace.speed * rate, ...(isWaiting && { pull: 0 }), isBraking: isWaiting || isBraking(this.trace, time) }, { shown, shade: shadeAt(gap), lit }, drive, burst, snow);
    this.car.shine(this.beam, lit);
    this.leader = mark;
  }
}

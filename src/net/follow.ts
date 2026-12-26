import type { Drive } from '../sim/drive.ts';
import type { Mark } from './protocol.ts';

/** 출발한 지 t초인 지금 내 차의 자리와 움직임 */
export function toMark({ car, road, spot }: Drive, t: number): Mark {
  const turn = car.psi - road.at(spot.s).psi, s = Math.sin(turn), c = Math.cos(turn);
  return { t, s: spot.s, lat: spot.lat, turn: Math.atan2(s, c), along: car.vx * c - car.vy * s, side: car.vx * s + car.vy * c, brake: Number(car.brake > 0.1 && car.gear >= 0) };
}

/** 소식이 끊겨도 이만큼(초)은 달리던 대로 이어 가요. 더 가면 없는 사고를 지어내요. */
const LONGEST = 1;
/** 옆으로 가는 것은 굽이마다 바뀌어서 짧게만(초) 이어 가요. */
const LONGEST_SIDE = 0.25;
/** 셈이 틀렸을 때 바로잡는 빠르기(1/초)와, 이보다 크게(m) 틀리면 잇지 않고 옮겨요. */
const CATCH_UP = 9, JUMP = 20;

/** 조금 전 자리만 전해 듣는 차가 지금 어디 있을지. 길을 따라 잰 자리라, 소식이 늦어도 곧게 튀어 나가지 않고 굽이를 따라가요. */
export class Follower {
  private last: Mark | null = null;
  private pull = 0;
  private off = { s: 0, lat: 0, turn: 0 };

  /** 새 소식. clock은 내 시계로 출발한 지 몇 초인지예요. */
  hear(mark: Mark, clock: number): void {
    const { last } = this;
    if (last && mark.t <= last.t) return;
    const was = last && this.guess(clock);
    if (last) this.pull = (mark.along - last.along) / (mark.t - last.t);
    this.last = mark;
    if (!was) return;
    const is = this.guess(clock)!;
    this.off = Math.abs(was.s + this.off.s - is.s) > JUMP ? { s: 0, lat: 0, turn: 0 }
      : { s: was.s + this.off.s - is.s, lat: was.lat + this.off.lat - is.lat, turn: was.turn + this.off.turn - is.turn };
  }

  /** 지금 자리. 아직 아무 소식이 없으면 null */
  at(clock: number, dt: number): (Mark & { pull: number }) | null {
    const is = this.guess(clock);
    if (!is) return null;
    const left = Math.exp(-CATCH_UP * dt);
    this.off = { s: this.off.s * left, lat: this.off.lat * left, turn: this.off.turn * left };
    const isStale = clock - is.t > LONGEST;
    return { ...is, s: is.s + this.off.s, lat: is.lat + this.off.lat, turn: is.turn + this.off.turn, along: isStale ? 0 : is.along, side: isStale ? 0 : is.side, pull: isStale ? 0 : this.pull };
  }

  /** 방을 나간 사람의 차는 사라져요. */
  lose(): void { this.last = null; }

  /** 부드럽게 잇기 전의, 셈으로만 본 지금 자리 */
  guess(clock: number): Mark | null {
    const { last } = this;
    if (!last) return null;
    const ahead = Math.min(LONGEST, Math.max(-0.2, clock - last.t));
    return { ...last, s: last.s + last.along * ahead, lat: last.lat + last.side * Math.min(LONGEST_SIDE, ahead) };
  }
}

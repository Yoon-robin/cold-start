import type { Drive, Impact } from './drive.ts';
import { lerp } from './random.ts';

/** 남겨 두는 길이(초)와, 더 자주 와도 적지 않는 간격(초) */
const LONG = 7, GAP = 1 / 90;
/** 이만큼(초) 서 있으면 다시 움직일 때까지 적지 않아요. 눈에 박혀 서 있던 동안만 되풀이하면 어떻게 박혔는지 볼 수 없어요. "무한 주행"은 서 있는 동안에도 눈보라가 다가오니 다 적어요. */
const REST = 1;

/** 되풀이해 보는 테이프와, 처음부터 센 지금 보는 때(초) */
export interface Reel { readonly tape: Tape; at: number }

interface Still { at: number; drive: Drive; impacts: Impact[] }

/** 달린 모습의 마지막 몇 초. 판이 끝나면 화면이 이걸 읽어 다시 보여 줘요. */
export class Tape {
  private readonly stills: Still[] = [];
  private now = 0;
  private rest = 0;
  private impacts: Impact[] = [];

  record(drive: Drive, dt: number): void {
    this.rest = drive.speed < 0.5 ? this.rest + dt : 0;
    if (this.rest > REST && drive.mode !== 'endless') return;
    this.now += dt;
    this.impacts.push(...drive.impacts);
    const last = this.stills.at(-1);
    if (last && this.now - last.at < GAP) return;
    this.stills.push({ at: this.now, drive: drive.copy(), impacts: this.impacts });
    this.impacts = [];
    while (this.stills[0].at < this.now - LONG) this.stills.shift();
  }

  /** 담긴 길이(초) */
  get length(): number { return this.stills.length ? this.stills.at(-1)!.at - this.stills[0].at : 0; }

  /** 처음부터 t초 뒤의 모습. 끝을 넘기면 마지막 모습이에요. 적은 간격과 보여 주는 간격이 달라도 떨리지 않게 사이를 이어요. */
  at(t: number): Drive {
    const { stills } = this, time = Math.min(stills[0].at + t, stills.at(-1)!.at);
    const i = Math.max(1, stills.findIndex((still) => still.at >= time)), a = stills[i - 1], b = stills[i] ?? a;
    const k = b.at > a.at ? Math.max(0, Math.min(1, (time - a.at) / (b.at - a.at))) : 0, still = b.drive.copy();
    for (const key of ['x', 'z', 'psi'] as const) still.car[key] = lerp(a.drive.car[key], b.drive.car[key], k);
    return still;
  }

  /** from초를 지나 to초까지 부딪힌 것 */
  impactsIn(from: number, to: number): Impact[] {
    const start = this.stills[0].at;
    return this.stills.filter(({ at }) => at - start > from && at - start <= to).flatMap(({ impacts }) => impacts);
  }
}

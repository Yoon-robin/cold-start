import { clamp } from '../sim/random.ts';

/** 한 장 동안 몸이 받는 것. ax와 ay는 차의 가속(m/s², 앞과 오른쪽이 +), y는 자리의 높이(m), 나머지는 차체가 바라보는 각(rad)이에요. */
export interface Ride { ax: number; ay: number; y: number; yaw: number; pitch: number; roll: number }

/** 자리에서 벗어난 만큼(m)과 그 빠르기 */
interface Spring { at: number; v: number }
const spring = (): Spring => ({ at: 0, v: 0 });

/** 안전띠가 붙잡는 데까지(m). 여기서 더 나가면 얼굴이 핸들을 뚫어요. */
const BELT = 0.38;
/** 머리 받침까지(m) */
const REST = 0.045;
/** 목은 1초에 두 번쯤 흔들려요. 처음에는 throw만큼 쏠리고, tense(초) 뒤에는 힘을 줘 hold까지 되돌아와요(m, 가속 1 m/s²마다). */
const NECK = { stiff: 150, damp: 11.5, tense: 0.4, side: { throw: 0.0105, hold: 0.006 }, ahead: { throw: 0.0085, hold: 0.0045 } } as const;
/** 1 m 쏠릴 때 숙이고 기울이는 각(rad), 가속 1 m/s²를 버티며 안쪽으로 기울이는 각 */
const TIP = { nod: 0.8, tilt: 1.1, brace: 0.0042 } as const;
/** 엉덩이와 허리가 받치는 위아래 */
const SPINE = { stiff: 160, damp: 9, most: 0.045 } as const;
/** 차체가 기우는 축에서 머리까지(m). 차가 기우뚱하면 자리가 옆으로 밀리고 머리는 늦게 따라가요. */
const RISE = 0.7;
/** 눈은 차가 아니라 길에 붙어 있어요. 차가 갑자기 돌거나 까딱이면 keep만큼 되돌려 보다가 back초에 걸쳐 따라가요. */
const EYES = { yaw: { back: 0.28, keep: 0.8, most: 0.2 }, pitch: { back: 0.55, keep: 0.85, most: 0.08 }, roll: { back: 0.5, keep: 0.8, most: 0.06 } } as const;
/** 굽이처럼 고르게 도는 것은 이만큼(초) 지나면 익숙해져서 되돌리지 않아요. 안 그러면 굽이에서 내내 바깥을 봐요. */
const LEARN = 0.3;
type Axis = keyof typeof EYES;

/** 용수철이 튀지 않게 잘게 나눠 풀어요. seat는 자리가 움직이는 빠르기(m/s), least와 most는 띠와 받침이 막는 데예요. 막히면 자리 쪽으로 조금 튕겨요. */
function pull(s: Spring, to: number, { stiff, damp }: { stiff: number; damp: number }, dt: number, seat = 0, least = -Infinity, most = Infinity): void {
  const count = Math.ceil(dt / 0.006), step = dt / count;
  for (let i = 0; i < count; i++) {
    s.v += ((to - s.at) * stiff - (s.v - seat) * damp) * step;
    s.at += (s.v - seat) * step;
    if (s.at < least || s.at > most) { s.at = clamp(s.at, least, most); s.v = seat - (s.v - seat) * 0.2; }
  }
}

/** 고개를 돌리는 빠르기(1/s). 천천히 떼고 천천히 멈춰서, 넘어가지 않아요. */
const TURN = { gaze: 8.5, glance: 20 } as const;
const turnTo = (s: Spring, to: number, haste: number, dt: number) => pull(s, to, { stiff: haste * haste, damp: 2 * haste }, dt);

/** 두 각의 차이를 -π..π로 */
const between = (a: number, b: number) => Math.atan2(Math.sin(a - b), Math.cos(a - b));

/** 운전자의 목. 몸은 차에 묶여 있고, 머리는 그 위에서 늦게 따라오고, 눈은 길을 놓치지 않아요. */
export class Neck {
  /** 자리에서 벗어난 머리(m) */
  readonly right = spring();
  readonly ahead = spring();
  readonly up = spring();
  /** 차체가 바라보는 쪽에서 눈이 되돌려 보는 각(rad) */
  readonly steady: Record<Axis, number> = { yaw: 0, pitch: 0, roll: 0 };
  /** 저절로 길을 보는 각(오른쪽이 +)과 둘러보는 각(왼쪽과 위가 +). 부르는 쪽에서 turnHead로 합쳐요. */
  readonly gaze = spring();
  readonly glance = { x: spring(), y: spring() };
  /** 익숙해진 도는 빠르기(rad/s) */
  private used = 0;
  private readonly tense = { right: 0, ahead: 0 };
  private last: Ride | null = null;
  /** 막 자리에 앉아서, 차가 오르는 빠르기를 아직 몰라요. */
  private isFresh = true;

  reset(): void {
    for (const s of [this.right, this.ahead, this.up, this.gaze, this.glance.x, this.glance.y]) s.at = s.v = 0;
    this.steady.yaw = this.steady.pitch = this.steady.roll = this.used = 0;
    this.tense.right = this.tense.ahead = 0;
    this.last = null;
    this.isFresh = true;
  }

  update(ride: Ride, dt: number): void {
    if (dt <= 0) return;
    const ax = clamp(ride.ax, -7, 5), ay = clamp(ride.ay, -7, 7), { tense, right, ahead, up } = this, firm = 1 - Math.exp(-dt / NECK.tense);
    tense.right += (ay - tense.right) * firm; tense.ahead += (ax - tense.ahead) * firm;
    const lean = ({ throw: loose, hold }: { throw: number; hold: number }, now: number, held: number) => held * (loose - hold) - now * loose;
    const last = this.last ?? ride, rate = (axis: 'y' | 'pitch' | 'roll') => (ride[axis] - last[axis]) / dt;
    if (this.isFresh) { up.v = rate('y'); this.isFresh = this.last === null; }
    pull(right, lean(NECK.side, ay, tense.right), NECK, dt, -rate('roll') * RISE);
    pull(ahead, lean(NECK.ahead, ax, tense.ahead), NECK, dt, -rate('pitch') * RISE, -REST, BELT);
    // 자리가 솟으면 머리는 그 자리에 남으려다 뒤늦게 따라 올라가요.
    pull(up, 0, SPINE, dt, rate('y'), -SPINE.most, SPINE.most);
    this.follow('yaw', this.surprise(between(ride.yaw, last.yaw), dt), dt);
    for (const axis of ['pitch', 'roll'] as const) this.follow(axis, ride[axis] - last[axis], dt);
    this.last = { ...ride };
  }

  /** 숙인 각(rad). 앞이 +예요. */
  get nod(): number { return this.ahead.at * TIP.nod; }
  /** 왼쪽으로 기울인 각(rad). 쏠린 쪽으로 젖혀졌다가, 힘을 주며 굽이 안쪽으로 세워요. */
  get tilt(): number { return -this.right.at * TIP.tilt - this.tense.right * TIP.brace; }

  /** 고개를 돌려요. isEasy면 천천히 돌려요. */
  face(gaze: number, glance: { readonly x: number; readonly y: number }, isEasy: boolean, dt: number): void {
    if (dt <= 0) return;
    turnTo(this.gaze, gaze, isEasy ? TURN.gaze / 2.5 : TURN.gaze, dt);
    for (const axis of ['x', 'y'] as const) turnTo(this.glance[axis], glance[axis], TURN.glance, dt);
  }

  private follow(axis: Axis, turned: number, dt: number): void {
    const { back, keep, most } = EYES[axis];
    this.steady[axis] = clamp((this.steady[axis] - turned * keep) * Math.exp(-dt / back), -most, most);
  }

  /** 익숙해진 만큼 뺀, 차가 갑자기 돈 각 */
  private surprise(turned: number, dt: number): number {
    const rate = turned / dt;
    this.used += (rate - this.used) * (1 - Math.exp(-dt / LEARN));
    // 도는 것보다 더 빼지는 않아요. 그러면 차가 다 돈 뒤에 시선이 반대쪽으로 넘어가요.
    return turned - clamp(this.used, Math.min(0, rate), Math.max(0, rate)) * dt;
  }

  /** 부딪히면 차만 서고 머리는 가던 쪽으로 던져져요. right와 ahead는 차가 밀려난 쪽(합치면 길이 1), speed는 부딪힌 빠르기(m/s)예요. */
  knock(right: number, ahead: number, speed: number): void {
    const push = Math.min(speed, 18);
    this.right.v = clamp(this.right.v - right * push * 0.13, -2.4, 2.4);
    // 살짝 스칠 때는 움찔하고, 세게 박을수록 훨씬 크게 숙여져요.
    this.ahead.v = clamp(this.ahead.v - ahead * push * (0.13 + 0.024 * push), -2.4, 11);
  }
}

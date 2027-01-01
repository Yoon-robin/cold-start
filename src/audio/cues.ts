import { createRng } from '../sim/random.ts';

/**
 * 조작과 기록을 알리는 짧은 소리. 재료는 둘이에요: 계기판 스위치와 문을 만지는 소리(걸러 낸 잡음)와 출발선에 세운 시계의 음(사인).
 * 음은 모두 라장조의 레, 파#, 라라서 둘이 겹쳐도 어울려요.
 */
interface Part {
  /** 처음과 끝의 높이(Hz) */
  readonly hz: readonly [from: number, to: number];
  /** 잡음을 거르는 뾰족함. 없으면 사인이에요. */
  readonly Q?: number;
  readonly size: number;
  /** 커지고, 머물고, 잦아드는 시간(ms) */
  readonly rise: number;
  readonly hold?: number;
  readonly fall: number;
  /** 이 높이(Hz) 위는 깎아요. 높은 결이 남으면 귀를 찔러요. */
  readonly low?: number;
}
const note = (hz: number, size: number, fall: number, rise = 5): Part => ({ hz: [hz, hz], size, rise, fall });
const PARTS = {
  tip: { hz: [1450, 1450], Q: 1.5, size: 0.38, rise: 1.2, fall: 24, low: 3600 },
  push: { hz: [520, 440], Q: 1.2, size: 0.58, rise: 2, fall: 48, low: 1800 },
  spring: { hz: [1850, 1650], Q: 1.8, size: 0.19, rise: 1.5, fall: 20, low: 3700 },
  dial: { hz: [980, 900], Q: 1.6, size: 0.32, rise: 1, fall: 21, low: 2700 },
  rub: { hz: [1350, 1150], Q: 1.1, size: 0.21, rise: 2, fall: 16, low: 2500 },
  latch: { hz: [1250, 900], Q: 1.7, size: 0.62, rise: 1.8, fall: 42, low: 3200 },
  slab: { hz: [170, 105], Q: 1.1, size: 0.95, rise: 4, fall: 160, low: 650 },
  boom: { hz: [91, 73.42], size: 0.67, rise: 5, fall: 190 },
  shutter: { hz: [2400, 1800], Q: 1.4, size: 0.43, rise: 1, fall: 25, low: 4200 },
  body: note(146.83, 0.46, 83), D4: note(293.66, 0.43, 110), F4: note(369.99, 0.34, 115), A4: note(440, 0.4, 135), D5: note(587.33, 0.35, 170), A5: note(880, 0.35, 160), D6: note(1174.66, 0.35, 170), F6: note(1479.98, 0.32, 180),
  // 시계는 눌린 만큼 또렷하게 머물다 그쳐요.
  clock: { hz: [880, 880], size: 0.72, rise: 4, hold: 35, fall: 88 }, clockRing: { hz: [1760, 1760], size: 0.075, rise: 5, hold: 35, fall: 60 },
  go: { hz: [1760, 1760], size: 0.5, rise: 6, hold: 95, fall: 225 }, goBody: { hz: [880, 880], size: 0.4, rise: 5, hold: 95, fall: 200 },
} satisfies Record<string, Part>;

/** [재료, 크기 배수, 늦게 시작하는 시간(ms)] */
type Layer = readonly [part: keyof typeof PARTS, size?: number, at?: number];
/** peak는 음량 0.8에서 스피커로 나가는 가장 큰 값(dBFS), rest는 되풀이할 때 비우는 시간(초)이에요. */
interface Recipe { readonly mix: readonly Layer[]; readonly peak: number; readonly rest?: number; readonly isOutside?: boolean }
export const CUES = {
  move: { mix: [['dial']], peak: -26, rest: 0.05 },
  slide: { mix: [['rub']], peak: -30, rest: 0.08 },
  press: { mix: [['tip'], ['push', 1, 1], ['spring', 1, 39]], peak: -20, rest: 0.08 },
  tab: { mix: [['dial'], ['push', 0.45, 1]], peak: -23, rest: 0.08 },
  on: { mix: [['tip'], ['A4', 0.8, 24]], peak: -22 },
  off: { mix: [['tip', 0.8], ['D4', 0.8, 24]], peak: -23 },
  road: { mix: [['dial'], ['push', 0.5, 1], ['D4', 0.6, 20]], peak: -22, rest: 0.12 },
  back: { mix: [['push'], ['dial', 0.6]], peak: -22 },
  start: { mix: [['tip'], ['push', 1, 1], ['body', 1, 3], ['D4', 0.5, 30], ['A4', 0.6, 110]], peak: -18 },
  pause: { mix: [['push'], ['D4', 0.7, 12]], peak: -21 },
  resume: { mix: [['tip'], ['A4', 0.7, 12]], peak: -21 },
  doorOpen: { mix: [['latch'], ['spring', 1, 30]], peak: -19 },
  doorShut: { mix: [['latch', 0.55], ['slab', 1, 5], ['boom', 1, 8]], peak: -13 },
  count: { mix: [['clock'], ['clockRing'], ['tip', 0.12]], peak: -21, isOutside: true },
  go: { mix: [['go'], ['goBody'], ['tip', 0.12]], peak: -18, isOutside: true },
  // 달리는 동안 나는 넷은 메뉴보다 한 옥타브 높고 커요. 눈길과 엔진이 가득한 800 Hz 아래에서는 묻혀서 안 들려요.
  caught: { mix: [['D6']], peak: -18, rest: 2.5 },
  beaten: { mix: [['D6'], ['F6', 1, 90]], peak: -16, rest: 2.5 },
  ahead: { mix: [['A5'], ['D6', 1.1, 90]], peak: -15, rest: 1.5 },
  behind: { mix: [['D6'], ['A5', 1.1, 90]], peak: -15, rest: 1.5 },
  finish: { mix: [['tip'], ['A4'], ['D5', 1.1, 70], ['A5', 0.8, 140]], peak: -18 },
  podium: { mix: [['push'], ['D4'], ['A4', 1, 110]], peak: -20 },
  best: { mix: [['D5'], ['F4', 1, 100], ['A5', 1, 100], ['D6', 1.1, 210]], peak: -15 },
  photo: { mix: [['shutter'], ['push', 0.55], ['latch', 0.45, 58]], peak: -19 },
  save: { mix: [['dial'], ['A4', 0.8, 35]], peak: -23 },
  join: { mix: [['F4'], ['A4', 1, 90]], peak: -23, rest: 0.6 },
  leave: { mix: [['push', 0.25], ['D4']], peak: -25, rest: 0.6 },
} satisfies Record<string, Recipe>;
export type Cue = keyof typeof CUES;

/** 음량 0.8로 틀 때 좌우로 나누고 한계 장치를 지나 나가는 몫(잰 값). 미리 되돌려 둬야 peak가 나가는 값이 돼요. */
const THROUGH = 0.635;
/** 차 밖의 시계가 길가 눈둑에 부딪혀 돌아오는 소리: 늦는 시간(ms)과 크기 */
const SLAP = [[27, 0.13], [61, 0.06]] as const;
/** 똑같은 잡음을 거듭 들으면 녹음을 튼 것 같아요. 자주 나는 것은 몇 벌을 만들어 돌려 써요. */
export const takesOf = (cue: Cue): number => ({ move: 4, slide: 4, press: 3, tab: 3 } as Partial<Record<Cue, number>>)[cue] ?? 1;

/** 이어 붙인 소리 사이의 빈칸(초) */
export const GAP = 0.01;

const mixOf = (cue: Cue): readonly Layer[] => CUES[cue].mix;
/** 한 번 나는 길이(초) */
export function lengthOf(cue: Cue): number {
  const end = Math.max(...mixOf(cue).map(([part, , at = 0]) => { const { rise, hold = 0, fall }: Part = PARTS[part]; return at + rise + hold + fall; }));
  return (end + ('isOutside' in CUES[cue] ? SLAP[1][0] : 0) + 2) / 1000;
}

/** 소리 하나를 계산해요. 0에서 시작해 0으로 끝나서, 틀 때 튀지 않아요. */
export function renderCue(cue: Cue, rate: number, take = 0): Float32Array {
  const out = new Float32Array(Math.ceil(lengthOf(cue) * rate)), rng = createRng(101 + take * 13);
  for (const [part, size = 1, at = 0] of mixOf(cue)) {
    const one = renderPart(PARTS[part], rate, rng), from = Math.round((at / 1000) * rate), loud = PARTS[part].size * size;
    for (let i = 0; i < one.length && from + i < out.length; i++) out[from + i] += one[i] * loud;
  }
  if ('isOutside' in CUES[cue]) {
    const dry = out.slice();
    for (const [late, size] of SLAP) for (let i = Math.round((late / 1000) * rate), from = i, low = 0; i < out.length; i++) { low += (dry[i - from] - low) * 0.2; out[i] += low * size; }
  }
  const peak = out.reduce((most, x) => Math.max(most, Math.abs(x)), 0), gain = 10 ** (CUES[cue].peak / 20) / THROUGH / peak, close = 0.003 * rate;
  return out.map((x, i) => x * gain * Math.min(1, (out.length - 1 - i) / close));
}

/** 소리마다 이어 붙인 자리(초) */
export const SPOTS = (() => {
  const spots = {} as Record<Cue, { from: number; length: number }>;
  let at = 0;
  for (const cue of Object.keys(CUES) as Cue[]) { const length = lengthOf(cue); spots[cue] = { from: at, length }; at += (length + GAP) * takesOf(cue); }
  return { ...spots, end: at };
})();

/** 모든 소리를 한 줄로 이어 붙여요. */
export function renderCues(rate: number): Float32Array {
  const all = new Float32Array(Math.ceil(SPOTS.end * rate));
  for (const cue of Object.keys(CUES) as Cue[]) for (let take = 0; take < takesOf(cue); take++) all.set(renderCue(cue, rate, take), Math.round((SPOTS[cue].from + take * (SPOTS[cue].length + GAP)) * rate));
  return all;
}

function renderPart({ hz: [from, to], Q, rise, hold = 0, fall, low = 20000 }: Part, rate: number, rng: () => number): Float32Array {
  const ms = rate / 1000, out = new Float32Array(Math.ceil((rise + hold + fall) * ms));
  const soft = 1 - Math.exp((-2 * Math.PI * low) / rate);
  let phase = 0, x1 = 0, x2 = 0, y1 = 0, y2 = 0, dull = 0, peak = 0;
  for (let i = 0; i < out.length; i++) {
    const w = (2 * Math.PI * from * (to / from) ** (i / out.length)) / rate;
    let x = Math.sin(phase);
    phase += w;
    if (Q) {
      const white = rng() * 2 - 1, a = Math.sin(w) / (2 * Q);
      x = (a * (white - x2) + 2 * Math.cos(w) * y1 - (1 - a) * y2) / (1 + a);
      x2 = x1; x1 = white; y2 = y1; y1 = x;
      x = dull += (x - dull) * soft;
    }
    const t = i / ms, envelope = t < rise ? 0.5 - 0.5 * Math.cos((Math.PI * t) / rise) : 10 ** ((-3 * Math.max(0, t - rise - hold)) / fall);
    out[i] = x * envelope;
    peak = Math.max(peak, Math.abs(out[i]));
  }
  // 잡음은 벌마다 크기가 들쭉날쭉해서 맞춰 둬요.
  return Q ? out.map((x) => x / peak) : out;
}

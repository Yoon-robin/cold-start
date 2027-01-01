import { createRng, lerp } from '../sim/random.ts';
import { renderCues } from './cues.ts';

const buildBuffer = (seconds: number, rate: number, numberOfChannels = 1) => new AudioBuffer({ length: rate * seconds, numberOfChannels, sampleRate: rate });

/** 두 귀가 같이 듣는 몫 0..1. 저마다 다른 잡음이라야 바람이 머리 한가운데가 아니라 차 둘레에서 불어요. 아주 다르면 스피커가 하나인 기기에서 합칠 때 작아져요. */
const SHARED = 0.4;

function buildNoise(rate: number): AudioBuffer {
  const buffer = buildBuffer(3, rate, 2), ears = [0, 1].map((ch) => buffer.getChannelData(ch)), low = [0, 0], rng = createRng(3);
  for (let i = 0; i < buffer.length; i++) {
    const both = (rng() * 2 - 1) * Math.sqrt(SHARED);
    for (const ch of [0, 1]) { const w = both + (rng() * 2 - 1) * Math.sqrt(1 - SHARED); low[ch] += (w - low[ch]) * 0.12; ears[ch][i] = w * 0.45 + low[ch] * 1.4; }
  }
  return buffer;
}

/** 바퀴 밑에서 눈 알갱이가 부서지는 소리. 작은 것은 촘촘하고 큰 것은 드물어서, 고른 잡음과 달리 자글자글해요. 왼쪽 바퀴와 오른쪽 바퀴 밑에서 번갈아 나요. */
function buildGrit(rate: number): AudioBuffer {
  const buffer = buildBuffer(2, rate, 2), ears = [0, 1].map((ch) => buffer.getChannelData(ch)), rng = createRng(61);
  for (let n = 0; n < 2600; n++) {
    const start = Math.floor(rng() * buffer.length), size = 0.12 + 1.5 * rng() ** 7, fade = (0.0006 + 0.0035 * rng() ** 2) * rate, keep = Math.exp(-1 / fade);
    // 끝을 넘는 알갱이는 앞으로 이어서, 되풀이하는 이음매가 튀지 않아요.
    const near = ears[n % 2], far = ears[1 - (n % 2)];
    for (let i = 0, low = 0, loud = size; i < fade * 4; i++, loud *= keep) {
      low += (rng() * 2 - 1 - low) * 0.6;
      const at = (start + i) % buffer.length, value = low * loud * (i < 8 ? i / 8 : 1);
      near[at] += value * 1.32;
      far[at] += value * 0.5;
    }
  }
  return buffer;
}

/** 눈덩이 한 개가 울리는 시간(초)과 가짓수. 앞쪽은 잔 부스러기, 뒤로 갈수록 크고 묵직해요. */
export const CLOD = { length: 0.3, count: 12 };

/** 바퀴가 던진 눈덩이가 차 바닥과 흙받이를 때리는 소리. 철판이 짧게 울리고, 덩이가 부서지며 부스러기가 흩어져요. */
function buildClods(rate: number): AudioBuffer {
  const buffer = buildBuffer(CLOD.length * CLOD.count, rate), data = buffer.getChannelData(0), rng = createRng(29), size = Math.floor(CLOD.length * rate);
  for (let k = 0; k < CLOD.count; k++) {
    const one = data.subarray(k * size, (k + 1) * size), heavy = k / (CLOD.count - 1);
    // 철판의 울림: 큰 덩이는 넓은 바닥을, 잔 것은 흙받이의 좁은 곳을 울려요. 300 Hz 아래는 엔진에 묻혀서 비워 둬요.
    for (const n of [1, 1.57, 2.31]) {
      const pitch = (lerp(620, 290, heavy) * n * (0.92 + 0.16 * rng()) * 6.283) / rate, fade = (lerp(0.01, 0.026, heavy) / n) * rate;
      for (let i = 0; i < fade * 7; i++) one[i] += ((Math.sin(i * pitch) * 0.8) / n) * Math.exp(-i / fade);
    }
    const slap = lerp(0.003, 0.009, heavy) * rate, dull = lerp(0.5, 0.22, heavy);
    for (let i = 0, low = 0; i < slap * 7; i++) {
      low += (rng() * 2 - 1 - low) * dull;
      one[i] += low * 2.6 * Math.exp(-i / slap);
    }
    for (let i = 0; i < 24; i++) one[i] *= i / 24;
    for (let n = 0; n < 8 + heavy * 26; n++) {
      const start = Math.floor((0.008 + 0.17 * rng() ** 2) * rate), fade = (0.0008 + 0.002 * rng()) * rate, loud = 0.5 * rng() ** 2 * Math.exp(-start / (0.07 * rate));
      for (let i = 0, low = 0; i < fade * 5; i++) { low += (rng() * 2 - 1 - low) * 0.35; one[start + i] += low * loud * Math.exp(-i / fade) * Math.min(1, i / 8); }
    }
    const peak = one.reduce((most, x) => Math.max(most, Math.abs(x)), 0);
    for (let i = 0; i < size; i++) one[i] *= Math.min(1, (size - i) / 480) / peak;
  }
  return buffer;
}

function buildEcho(rate: number): AudioBuffer {
  const buffer = buildBuffer(2.4, rate, 2), keep = Math.exp(-2.6 / rate);
  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch), rng = createRng(20 + ch);
    for (let i = 0, low = 0, loud = 1; i < data.length; i++, loud *= keep) {
      const t = i / rate;
      low += (rng() * 2 - 1 - low) * lerp(0.6, 0.09, Math.min(1, t));
      data[i] = low * loud * (t < 0.012 ? t / 0.012 : 1);
    }
  }
  return buffer;
}

/** 앞 유리에 금이 가는 소리와 떨어지는 부스러기. 앞 유리는 필름이 잡아 줘서 쏟아지지 않고 빠직거려요. */
function buildGlass(rate: number): AudioBuffer {
  const buffer = buildBuffer(1.4, rate), data = buffer.getChannelData(0), rng = createRng(47);
  for (let n = 0; n < 150; n++) {
    // 금은 처음 0.1초에 몰리고, 부스러기는 뜸해지며 이어져요.
    const isCrack = n < 90, at = isCrack ? 0.1 * rng() ** 2 : 0.06 + 1.1 * rng() ** 1.7, start = Math.floor(at * rate);
    const pitch = (isCrack ? 1300 + 3600 * rng() : 2600 + 4200 * rng()) / rate, fade = (isCrack ? 0.003 + 0.008 * rng() : 0.002 + 0.005 * rng()) * rate;
    const size = (isCrack ? 0.5 : 0.28 * Math.exp(-at * 2.6)) * (0.3 + 0.7 * rng()), rough = isCrack ? 0.75 : 0.65, turn = rng() * 6.3;
    for (let i = 0; i < fade * 6 && start + i < data.length; i++) {
      data[start + i] += size * Math.exp(-i / fade) * Math.min(1, i / 12) * (Math.sin(turn + i * pitch * 6.283) * (1 - rough) + (rng() * 2 - 1) * rough);
    }
  }
  return buffer;
}

/** 시동 모터. 톱니가 우는 소리가 실린더를 하나씩 눌러 넘길 때마다(1초에 여덟 번) 힘겨워져요. 시동을 거는 시간(drive.ts의 CRANK)보다 길어야 도중에 끊기지 않아요. */
function buildStarter(rate: number): AudioBuffer {
  const buffer = buildBuffer(1.2, rate), data = buffer.getChannelData(0), rng = createRng(83);
  for (let i = 0, turn = 0, low = 0, soft = 0; i < data.length; i++) {
    const t = i / rate, beat = t * 8, press = (0.5 + 0.5 * Math.cos(beat * Math.PI * 2)) ** 2 * [1, 0.8, 1.1, 0.9][Math.floor(beat + 0.5) % 4];
    // 처음에는 멈춘 모터가 돌기 시작하며 음이 올라가요.
    turn += ((1 - 0.75 * Math.exp(-t / 0.05)) * 470 * (1 - 0.13 * press)) / rate;
    const w = rng() * 2 - 1;
    low += (w - low) * 0.035;
    soft += (w - soft) * 0.3;
    const whine = Math.sin(turn * 6.283) + 0.5 * Math.sin(turn * 12.566 + 1) + 0.3 * Math.sin(turn * 18.85 + 2);
    data[i] = Math.tanh(whine * (0.07 + 0.08 * press) * (0.65 + 1.6 * Math.abs(soft)) + soft * (0.1 + 0.22 * press) + low * 2.6 * press + 0.3 * press * Math.sin(t * 6.283 * 74));
  }
  return buffer;
}

function buildCues(rate: number): AudioBuffer {
  const all = renderCues(rate), buffer = new AudioBuffer({ length: all.length, sampleRate: rate });
  buffer.getChannelData(0).set(all);
  return buffer;
}

// 메뉴에서 바로 쓰는 단추 소리부터 만들어요.
const BUILD = { cues: buildCues, noise: buildNoise, grit: buildGrit, clods: buildClods, echo: buildEcho, glass: buildGlass, starter: buildStarter };
type Name = keyof typeof BUILD;
/** 대부분의 기기가 쓰는 표본 빠르기. 다르면 그때 다시 만들어요. */
const USUAL_RATE = 48000;

/** 계산해서 만드는 소리 조각. 휴대폰에서는 다 만드는 데 0.3초쯤 걸려서, 출발할 때 멈칫하지 않게 메뉴에서 하나씩 미리 만들어요. */
export class Samples {
  private readonly made: Partial<Record<Name, AudioBuffer>> = {};

  get(name: Name, rate: number): AudioBuffer {
    const old = this.made[name];
    return old?.sampleRate === rate ? old : (this.made[name] = BUILD[name](rate));
  }

  /** 아직 없는 조각을 하나 만들어요. 다 있으면 false */
  prepareNext(): boolean {
    const name = (Object.keys(BUILD) as Name[]).find((n) => !this.made[n]);
    if (name) this.get(name, USUAL_RATE);
    return Boolean(name);
  }
}

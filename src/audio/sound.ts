import { clamp, lerp, noise1, smoothstep } from '../sim/random.ts';
import { CAR, type Car } from '../sim/car.ts';
import type { Drive, Impact } from '../sim/drive.ts';
import engineSource from './engine-worklet.js?raw';
import { CLOD, type Samples } from './samples.ts';

/** 알갱이 소리를 다른 층과 같은 크기로 맞추는 배수 */
const GRIT = 1.6;
/** 아무것도 거르지 않을 때의 높이(Hz) */
const OPEN = 20000;

/** 걸러 낸 잡음 한 번: 높이(Hz), 뾰족한 정도, 크기, 길이(초) */
type Pop = readonly [frequency: number, Q: number, size: number, length: number];
/** 기어봉이 빠지는 "철"과 물리는 "컥". 기어가 바뀐 뒤의 초(at)는 손이 기어봉을 미는 때(cabin.ts의 SHIFT)에 맞춰요. */
const GATE: readonly { at: number; pops: readonly Pop[] }[] = [
  { at: 0.14, pops: [[1900, 2.2, 0.28, 0.04], [430, 2, 0.55, 0.07]] },
  { at: 0.21, pops: [[1350, 1.8, 0.45, 0.07], [330, 2, 1.15, 0.12], [105, 1.5, 0.8, 0.14]] },
];

/** 운전석에서 듣는 자리 -1(왼쪽)..1(오른쪽). 기어봉은 오른손 옆에 있어요. */
const STICK = 0.35, DOOR = 0.75;

interface Layer { source: AudioBufferSourceNode; gain: GainNode; filter: BiquadFilterNode }

export class Sound {
  volume = 0.8;
  /** 소리마다 따로 맞춘 크기 0..1 */
  readonly levels = { engine: 1, road: 1, music: 0.7 };
  private readonly ctx: BaseAudioContext;
  private readonly master: GainNode;
  private readonly mix: GainNode;
  private readonly road: GainNode;
  private readonly music: GainNode;
  private readonly limiter: DynamicsCompressorNode;
  private readonly echo: GainNode;
  private readonly noise: AudioBuffer;
  private readonly engineTone: BiquadFilterNode;
  private readonly engineGain: GainNode;
  private engine: AudioWorkletNode | null = null;
  private readonly tyre: Layer;
  /** 바퀴가 눈을 긁는 소리. 미끄러질 때와 브레이크를 밟을 때 커져요. */
  private readonly grit: Layer;
  private readonly wind: Layer;
  /** 틈새에서 우는 바람과 차체를 때리는 눈. 눈보라가 바로 뒤에 왔을 때만 나요. */
  private readonly howl: Layer;
  private readonly sleet: Layer;
  /** 눈에 덮이면 바깥 소리가 먹먹해져요. */
  private readonly cover: BiquadFilterNode;
  private readonly clods: AudioBuffer;
  private readonly glass: AudioBuffer;
  private readonly starterTone: AudioBuffer;
  /** 돌고 있는 시동 모터 */
  private starter: { source: AudioBufferSourceNode; gain: GainNode } | null = null;
  private quiet = 1;
  /** 마지막으로 소리를 맞춘 때(초) */
  private heard = 0;
  /** 마지막으로 본 주행과 그 기어. 새 주행의 1단은 바꾼 것이 아니에요. */
  private last: { drive: Drive | null; gear: number } = { drive: null, gear: 0 };

  constructor(ctx: BaseAudioContext, samples: Samples) {
    this.ctx = ctx;
    this.limiter = new DynamicsCompressorNode(ctx, { threshold: -5, ratio: 12, attack: 0.002, release: 0.12, knee: 4 });
    this.master = new GainNode(ctx, { gain: 0 });
    this.mix = new GainNode(ctx);
    this.echo = new GainNode(ctx, { gain: 0 });
    this.cover = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: OPEN, Q: 0.3 });
    this.mix.connect(this.cover).connect(this.master);
    this.cover.connect(this.echo).connect(new ConvolverNode(ctx, { buffer: samples.get('echo', ctx.sampleRate) })).connect(this.master);
    this.road = new GainNode(ctx);
    // 낮은 울림은 엔진 몫으로 비워 둬요.
    this.road.connect(new BiquadFilterNode(ctx, { type: 'highpass', frequency: 120, Q: 0.5 })).connect(this.mix);
    this.music = new GainNode(ctx, { gain: 0 });
    this.music.connect(this.limiter);
    this.master.connect(this.limiter).connect(ctx.destination);
    this.noise = samples.get('noise', ctx.sampleRate);
    // 차 안에서 듣는 소리: 철판과 흡음재가 높은 음을 걸러요.
    this.engineTone = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 500, Q: 0.5 });
    this.engineGain = new GainNode(ctx, { gain: 0.5 });
    this.engineTone.connect(new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 900, Q: 0.4 })).connect(this.engineGain).connect(this.mix);
    this.tyre = this.layer(this.noise, 'lowpass', 200, 0.2);
    this.grit = this.layer(samples.get('grit', ctx.sampleRate), 'bandpass', 900, 0.5);
    this.wind = this.layer(this.noise, 'lowpass', 300, 0.2);
    this.howl = this.layer(this.noise, 'bandpass', 520, 5, 1);
    this.sleet = this.layer(this.noise, 'bandpass', 3800, 0.7, 2);
    this.clods = samples.get('clods', ctx.sampleRate);
    this.glass = samples.get('glass', ctx.sampleRate);
    this.starterTone = samples.get('starter', ctx.sampleRate);
  }

  async load(): Promise<void> {
    // blob: 주소는 파일을 두 번 눌러 연 경우(file://)에 막혀서 data: 주소로 넘겨요.
    await this.ctx.audioWorklet.addModule(`data:text/javascript;charset=utf-8,${encodeURIComponent(engineSource)}`);
    this.engine = new AudioWorkletNode(this.ctx, 'engine', { outputChannelCount: [1] });
    this.engine.connect(this.engineTone);
  }

  /** 음악을 차 문짝 스피커를 거친 소리로 들려줘요. 멈춤 화면과 메뉴에서도 이어져요. */
  addMusic(player: HTMLMediaElement): void {
    new MediaElementAudioSourceNode(this.ctx as AudioContext, { mediaElement: player })
      .connect(new BiquadFilterNode(this.ctx, { type: 'highpass', frequency: 65 }))
      .connect(new BiquadFilterNode(this.ctx, { type: 'lowpass', frequency: 9000, Q: 0.5 }))
      .connect(this.music);
  }

  /** 지금 들리는 소리를 녹화에 넘겨요. */
  tap(): MediaStream {
    const out = new MediaStreamAudioDestinationNode(this.ctx as AudioContext);
    this.limiter.connect(out);
    return out.stream;
  }

  /** 말소리가 나오는 동안 다른 소리를 살짝 낮춰요. */
  duck(isSpeaking: boolean): void { this.quiet = isSpeaking ? 0.62 : 1; }

  update(drive: Drive, isRunning: boolean): void {
    const { car, spot, road } = drive;
    const p = road.at(spot.s);
    const now = this.ctx.currentTime;
    const v = drive.speed;
    const set = (param: AudioParam, value: number, time = 0.05) => param.setTargetAtTime(value, now, time);
    if (isRunning && this.last.drive === drive && this.last.gear !== car.gear) this.shift(now);
    this.last = { drive, gear: car.gear };
    if ((isRunning && drive.isCranking) !== Boolean(this.starter)) this.crank(now);
    const { load, rpm } = drive;
    if (this.engine) {
      set(this.engine.parameters.get('rpm')!, rpm, 0.01);
      set(this.engine.parameters.get('load')!, load, 0.02);
    }
    set(this.master.gain, isRunning ? this.volume : 0, 0.12);
    set(this.mix.gain, this.quiet, 0.08);
    set(this.music.gain, this.volume * this.levels.music * this.quiet, 0.08);
    // 부딪히는 소리와 코드라이버의 말이 묻히지 않게, 이어지는 소리는 한계보다 낮춰 둬요.
    set(this.engineGain.gain, 0.5 * this.levels.engine);
    set(this.road.gain, 0.56 * this.levels.road);
    set(this.engineTone.frequency, 260 + load * 90 + rpm * 0.02 + p.tunnel * 260, 0.1);
    set(this.echo.gain, p.tunnel * 0.5, 0.15);
    const deep = Math.max(smoothstep(3.7, 5, Math.abs(spot.lat)), Math.abs(drive.lean));
    const snow = 1 - p.tunnel;
    set(this.tyre.gain.gain, clamp(v / 28, 0, 1) * (1.35 + deep * 0.7) * lerp(0.6, 1, snow) * (1 - p.ice * 0.75));
    set(this.tyre.filter.frequency, 130 + v * 5 + deep * 160 + p.tunnel * 120);
    const slip = clamp((Math.max(car.slipRear, car.slipFront * 0.9) - 0.09) * 1.4, 0, 1) * clamp(v / 9, 0.25 * car.wheelspin, 1);
    // 브레이크는 앞바퀴로 눈을 밀며 낮게 긁고, 옆으로 미끄러지면 날카롭게 긁어요.
    const dig = car.brake * clamp(v / 9, 0, 1) * 0.26, roll = clamp(v / 28, 0, 1) * 0.045 * snow;
    set(this.grit.gain.gain, (slip * (0.55 + deep * 0.25) + dig + roll) * GRIT * (1 - p.ice * 0.6));
    set(this.grit.filter.frequency, lerp(650, 1400, clamp(v / 30, 0, 1)) * lerp(1, 0.55, dig / (dig + slip + 0.001)) + p.ice * 900, 0.08);
    set(this.grit.source.playbackRate, 0.75 + clamp(v / 30, 0, 1) * 0.5, 0.1);
    // 단단한 길에서는 가끔, 미끄러지거나 눈둑을 헤치면 우수수 때려요. 얼음과 터널 바닥에는 던질 눈이 없어요.
    const often = (clamp(v / 28, 0, 1) * 2 + slip * 9 + deep * clamp(v / 9, 0, 1) * 7) * snow * (1 - p.ice * 0.9);
    if (isRunning && Math.random() < often * Math.min(0.05, now - this.heard)) this.pelt(now, clamp(v / 28, 0.3, 1));
    this.heard = now;
    // 서 있어도 히터 바람이 낮게 깔려요. 눈에 덮이면 바람이 닿지 않아요.
    set(this.wind.gain.gain, 0.12 + clamp(v / 42, 0, 1) ** 2 * 1.2 + (drive.isBuried ? 0 : drive.storm * 0.1 + drive.chase * 0.7), drive.isBuried ? 0.5 : 0.05);
    set(this.wind.filter.frequency, 180 + v * 9 + drive.chase * 160);
    // 바람은 고르게 불지 않아요. 몰아칠 때 소리가 커지며 높아져요.
    const gust = drive.isBuried ? 0 : drive.gust * (0.55 + 0.45 * noise1(now * 0.9, 5)) * (0.35 + 0.65 * snow), sway = noise1(now * 0.7, 9);
    set(this.howl.gain.gain, gust * 2, 0.15);
    set(this.howl.filter.frequency, 470 + gust * 260 + sway * 110, 0.2);
    set(this.sleet.gain.gain, gust * 0.5 * (0.8 + 0.2 * noise1(now * 7, 13)));
    set(this.cover.frequency, drive.isBuried ? 210 : OPEN, drive.isBuried ? 0.16 : 0.02);
  }

  /** 눈덩이 하나가 발밑을 때려요. 큰 것은 드물어요. */
  private pelt(now: number, power: number): void {
    const { ctx } = this, heavy = Math.random() ** 2, which = Math.floor(heavy * CLOD.count);
    const clod = new AudioBufferSourceNode(ctx, { buffer: this.clods, playbackRate: 0.88 + Math.random() * 0.24 });
    const side = new StereoPannerNode(ctx, { pan: (Math.random() < 0.5 ? -1 : 1) * lerp(0.25, DOOR, Math.random()) });
    clod.connect(new GainNode(ctx, { gain: power * lerp(0.6, 2, heavy) })).connect(side).connect(this.road);
    clod.start(now, which * CLOD.length, CLOD.length);
  }

  /** 부딪힌 자리가 차의 어느 쪽인지에 맞춰 그쪽 귀에 크게 들려요. */
  hit({ what, speed, x, z, isFatal }: Impact, car: Car): void {
    const { ctx } = this;
    const right = (x - car.x) * Math.cos(car.psi) + (z - car.z) * Math.sin(car.psi);
    const pan = clamp(right / CAR.halfWidth, -1, 1) * DOOR;
    if (what === 'post') return this.knock(speed, pan);
    const out = this.aside(pan);
    const now = ctx.currentTime, power = clamp(speed / 12, 0.08, 1);
    const burst = new AudioBufferSourceNode(ctx, { buffer: this.noise, playbackRate: what === 'rail' ? 1.5 : 0.7 });
    const envelope = new GainNode(ctx);
    envelope.gain.setValueAtTime(power * 1.5, now);
    envelope.gain.exponentialRampToValueAtTime(0.001, now + 0.16 + power * 0.3);
    burst.connect(new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 700 + power * 2600 })).connect(envelope).connect(out);
    burst.start(now, Math.random() * 2, 0.6);
    const thud = new OscillatorNode(ctx, { frequency: 88 });
    thud.frequency.exponentialRampToValueAtTime(34, now + 0.18);
    const body = new GainNode(ctx);
    body.gain.setValueAtTime(power, now);
    body.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
    thud.connect(body).connect(this.mix);
    thud.start(now); thud.stop(now + 0.32);
    if (isFatal) this.crumple(now);
    if (what !== 'rail') return;
    // 철판이 우는 소리: 배음이 어긋난 울림 몇 개
    for (const f of [417, 683, 1132, 1770]) {
      const ring = new OscillatorNode(ctx, { frequency: f * (0.97 + Math.random() * 0.06), type: 'triangle' });
      const g = new GainNode(ctx);
      g.gain.setValueAtTime(power * 0.1, now);
      g.gain.exponentialRampToValueAtTime(0.0005, now + 0.5);
      ring.connect(g).connect(out);
      ring.start(now); ring.stop(now + 0.55);
    }
  }

  /** 판을 끝낸 충돌: 차체가 찌그러지며 한 번 더 내려앉고, 앞 유리에 금이 가요. */
  private crumple(now: number): void {
    const { ctx } = this;
    const fold = new AudioBufferSourceNode(ctx, { buffer: this.noise, playbackRate: 0.5 });
    const g = new GainNode(ctx, { gain: 0 });
    for (const [at, size] of [[0.03, 1.1], [0.11, 0.35], [0.16, 0.7], [0.3, 0.16], [0.7, 0.001]]) g.gain.exponentialRampToValueAtTime(size, now + at);
    fold.connect(new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 520, Q: 0.6 })).connect(g).connect(this.mix);
    fold.start(now, 0.4, 0.8);
    const glass = new AudioBufferSourceNode(ctx, { buffer: this.glass });
    glass.connect(new GainNode(ctx, { gain: 0.5 })).connect(this.mix);
    glass.start(now + 0.015);
  }

  /** 이쪽저쪽에서 들릴 소리를 넣는 곳 */
  private aside(pan: number): StereoPannerNode {
    const side = new StereoPannerNode(this.ctx, { pan });
    side.connect(this.mix);
    return side;
  }

  /** 와이퍼가 stroke초 동안 쓸고 갔다가 되돌아와요. 고무가 젖은 유리를 스치고, 끝에서 날이 뒤집히며 "톡" 해요. */
  wipe(stroke: number): void {
    const { ctx } = this, now = ctx.currentTime;
    const rub = new AudioBufferSourceNode(ctx, { buffer: this.noise }), tone = new BiquadFilterNode(ctx, { type: 'bandpass', frequency: 620, Q: 0.9 }), gain = new GainNode(ctx, { gain: 0 }), side = new StereoPannerNode(ctx, { pan: -DOOR });
    side.pan.setValueAtTime(-DOOR, now);
    side.pan.linearRampToValueAtTime(DOOR, now + stroke);
    side.pan.linearRampToValueAtTime(-DOOR, now + stroke * 2);
    // 돌아올 때는 물기가 닦여 조금 더 높고 커요.
    for (const [from, size, pitch] of [[now, 0.17, 620], [now + stroke, 0.21, 780]]) {
      tone.frequency.setValueAtTime(pitch, from);
      gain.gain.setValueAtTime(0, from);
      gain.gain.linearRampToValueAtTime(size, from + stroke * 0.35);
      gain.gain.linearRampToValueAtTime(size * 0.8, from + stroke * 0.8);
      gain.gain.linearRampToValueAtTime(0, from + stroke);
    }
    rub.connect(tone).connect(new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 1500 })).connect(gain).connect(side).connect(this.road);
    rub.start(now, Math.random(), stroke * 2);
    this.pop(now + stroke, this.levels.road, [[340, 2, 0.42, 0.05], [1200, 2, 0.12, 0.02]], DOOR);
    this.pop(now + stroke * 2, this.levels.road, [[230, 2, 0.5, 0.07]], -DOOR);
  }

  /** 플라스틱 봉이 범퍼에 눌리는 짧은 "툭" */
  private knock(speed: number, pan: number): void {
    this.pop(this.ctx.currentTime, clamp(speed / 20, 0.3, 1), [[190, 2.5, 2.2, 0.11], [760, 3, 1.6, 0.05]], pan);
  }

  /** 시동 모터를 켜거나, 돌고 있으면 꺼요. */
  private crank(now: number): void {
    if (this.starter) {
      const { source, gain } = this.starter;
      gain.gain.setTargetAtTime(0, now, 0.025);
      source.stop(now + 0.2);
      this.starter = null;
      return;
    }
    const source = new AudioBufferSourceNode(this.ctx, { buffer: this.starterTone }), gain = new GainNode(this.ctx, { gain: 0.62 * this.levels.engine });
    source.connect(new BiquadFilterNode(this.ctx, { type: 'lowpass', frequency: 1500, Q: 0.4 })).connect(gain).connect(this.mix);
    source.start(now);
    this.starter = { source, gain };
    // 모터의 톱니가 엔진에 물리는 "딱"
    this.pop(now, this.levels.engine, [[1100, 1.6, 0.5, 0.03], [260, 2, 0.8, 0.06]]);
  }

  private shift(now: number): void {
    for (const { at, pops } of GATE) this.pop(now + at, this.levels.engine * (0.85 + Math.random() * 0.3), pops, STICK);
  }

  private pop(at: number, power: number, pops: readonly Pop[], pan = 0): void {
    const { ctx } = this, out = this.aside(pan);
    for (const [frequency, Q, size, length] of pops) {
      const burst = new AudioBufferSourceNode(ctx, { buffer: this.noise });
      const envelope = new GainNode(ctx, { gain: 0.001 });
      envelope.gain.setValueAtTime(Math.max(0.001, power * size), at);
      envelope.gain.exponentialRampToValueAtTime(0.001, at + length);
      burst.connect(new BiquadFilterNode(ctx, { type: 'bandpass', frequency: frequency * (0.92 + Math.random() * 0.16), Q })).connect(envelope).connect(out);
      burst.start(at, Math.random() * 2, length);
    }
  }

  /** 같은 잡음을 같은 때부터 틀면 겹치는 음이 서로 지워져요. 다른 층 위에 얹을 층은 from(초)을 달리해요. */
  private layer(buffer: AudioBuffer, type: BiquadFilterType, frequency: number, Q: number, from = 0): Layer {
    const source = new AudioBufferSourceNode(this.ctx, { buffer, loop: true });
    const filter = new BiquadFilterNode(this.ctx, { type, frequency, Q });
    const gain = new GainNode(this.ctx, { gain: 0 });
    source.connect(filter).connect(gain).connect(this.road);
    source.start(0, from);
    return { source, gain, filter };
  }
}

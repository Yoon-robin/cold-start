import { clamp, hash, lerp, noise1, smoothstep } from '../sim/random.ts';
import { CAR, type Car } from '../sim/car.ts';
import { lookBeside } from '../sim/beside.ts';
import type { Drive, Impact } from '../sim/drive.ts';
import type { Fans } from '../sim/stage.ts';
import { CUES, GAP, SPOTS, takesOf, type Cue } from './cues.ts';
import engineSource from './engine-worklet.js?raw';
import { findPlough, guessGear, hearNeighbour, type Neighbour } from './other.ts';
import { CLOD, type Samples } from './samples.ts';
import { readTakes, type Takes } from './takes.ts';
import { hearTyres } from './tyres.ts';

/** 알갱이 소리를 다른 층과 같은 크기로 맞추는 배수 */
const GRIT = 2;
/** 아무것도 거르지 않을 때의 높이(Hz) */
const OPEN = 20000;
/** 차 안에서 바깥 소리가 먹먹해지기 시작하는 높이(Hz). 이게 없으면 창을 다 내린 것처럼 쉬익 소리만 커요. 높이면 1~4 kHz가 귀를 찔러요. */
const SHELL = 1000;

/** 달리는 차의 바로 뒤에서 듣는 높이(Hz). 철판이 없어 배기음의 높은 결까지 들려요. */
const BEHIND = 5000;

/** 터널에서 벽에 부딪혀 돌아온 소리가 차 안까지 차오르는 몫. pitch·shell·engine은 더 열리는 높이(Hz), tyre는 바퀴 소리의 배수예요. */
const TUNNEL = { tyre: 1.2, pitch: 250, shell: 500, engine: 700, power: 0.1, echo: 1 };

/** 차체가 바로 우는 소리가 안감을 거치며 남는 높이(Hz) */
const PANEL = 2200;
/** 길가에 섰을 때의 바람. 차가 지나가는 소리보다 한참 작아야 다가오고 멀어지는 것이 들려요. */
const ROADSIDE_WIND = 0.3;

/** 걸러 낸 잡음 한 번: 높이(Hz), 뾰족한 정도, 크기, 길이(초) */
type Pop = readonly [frequency: number, Q: number, size: number, length: number];
/** 순차 변속기의 봉을 당기는 "틱", 톱니가 한 번에 맞물리는 "컥", 봉이 제자리로 튕기는 "톡". at은 기어가 바뀐 뒤의 초예요. 힘이 끊겨 회전수가 떨어지는 때이고, 손(cabin.ts의 moveHand)은 그보다 먼저 봉에 가 있어요. */
const GATE: readonly { at: number; pops: readonly Pop[] }[] = [
  { at: 0, pops: [[3100, 3, 0.26, 0.02], [1500, 2.5, 0.3, 0.03]] },
  { at: 0.035, pops: [[2500, 2, 0.6, 0.03], [760, 2, 1.15, 0.05], [160, 1.5, 1.1, 0.1]] },
  { at: 0.14, pops: [[1800, 3, 0.15, 0.025]] },
];

/** 운전석에서 듣는 자리 -1(왼쪽)..1(오른쪽). 기어봉은 오른손 옆에 있어요. */
const STICK = 0.35, DOOR = 0.75;

/** 바로 옆에 붙은 친구 차의 엔진과 바퀴 크기, 창 너머로 들리는 엔진의 높이(Hz). 내 엔진(500 Hz 안팎)보다 밝아야 다른 차인 줄 알아요. */
const OTHER = { engine: 0.85, plough: 6, tyre: 2.6, tone: 1500 };

/** 녹음한 엔진 소리를 듣는 크기와, 차 안에서 걸러 듣는 높이(Hz). 흡음재를 떼어 낸 경기차라 바람과 바퀴(road)보다 엔진이 앞서요. */
const REAL = { size: 0.6, road: 0.4, body: 9000, tone: 2600 };

/** 난간 기둥 사이(m). rail.ts가 세우는 간격이에요. */
const RAIL_POST = 4;

/** 듣는 자리. 운전석, 달리는 차의 바로 뒤, 세워 둔 차 옆, 길가. 길가에서는 차까지의 거리(m)와 다가오는 빠르기(m/s)에 따라 달라져요. */
export type Ear = 'seat' | 'chase' | 'parked' | { far: number; closing: number };

/** 출발선의 시계는 길 오른쪽에 서 있어요. */
const CLOCK = 0.18;
/** 멈춘 동안 바깥 소리가 먹먹해지는 높이(Hz)와, 음악이 남는 몫 */
const PAUSED = { cover: 600, music: 0.45 };
/** 소리가 막 열리는 동안 누른 단추는 이 안(ms)에 열리면 그때 들려줘요. 더 늦으면 누른 것과 어긋나요. */
const OWED = 300;
/** 걸러 낸 잡음이 커지는 데 걸리는 시간(초). 바로 끝까지 커지면 그 모서리가 "틱" 하고 들려요. */
const RISE = 0.0015;

/** 깊은 눈에 바퀴가 푹 빠지는 소리 */
const PLUNGE: readonly Pop[] = [[95, 1, 2.2, 0.3], [260, 0.8, 2.2, 0.26], [700, 0.7, 0.8, 0.18]];
/** 바퀴가 턱을 넘으며 차 바닥이 울리는 소리. 턱은 bump(m)마다 있을 수도 없을 수도 있고, 터널 바닥의 이음매는 joint(m)마다 꼭 있어요. */
const THUMP: readonly Pop[] = [[125, 1.2, 7, 0.16], [340, 1.6, 6, 0.08]];
const ROUGH = { bump: 3.1, joint: 12.4, calm: 0.82 };

/** 친구 차의 소리. 엔진은 내 엔진과 함께 차체를 거치고, 바퀴는 길 소리와 함께 들려요. */
interface OtherVoice { engine: AudioWorkletNode; gain: GainNode; side: StereoPannerNode; tyre: Layer; tyreSide: StereoPannerNode; gear: number }

interface Voice { filter: BiquadFilterNode; gain: GainNode; side: StereoPannerNode }
/** 관중 소리의 크기와, 차 안에서 들리는 높이(Hz) */
const FANS = { crowd: 0.5, cheer: 0.9, tone: 1700 };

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
  /** 한계를 스치는 순간에도 넘치지 않게 1 dB 비워 두고 내보내요. */
  private readonly out: GainNode;
  private tape: MediaStreamAudioDestinationNode | null = null;
  /** 부딪히거나 닦는 소리처럼 울리다 마는 것들의 끝 */
  private fading: GainNode[] = [];
  private readonly echo: GainNode;
  private readonly noise: AudioBuffer;
  private readonly engineTone: BiquadFilterNode;
  /** 차체. 밖에서 들으면 열려서 배기음의 높은 결까지 들려요. */
  private readonly body: BiquadFilterNode;
  /** 길과 바람 소리가 차 안으로 들어오며 거치는 철판과 유리. 밖에서 들으면 열려요. */
  private readonly shell: BiquadFilterNode;
  /** 문짝이 긁히거나 바닥이 맞아 차체가 바로 우는 소리. 바깥 소리와 달리 철판을 거치지 않아요. */
  private readonly panel: GainNode;
  private readonly engineGain: GainNode;
  /** 단추 소리는 멈춘 동안에도 나야 해서 따로 나가요. */
  private readonly buttons: GainNode;
  private engine: AudioWorkletNode | null = null;
  /** 진짜 차에서 녹음한 소리. 다 받기 전이거나 못 받으면 계산해 낸 소리를 써요. */
  private takes: Takes | null = null;
  /** 친구가 처음 가까이 왔을 때 만들어요. 혼자 달리는 판에는 없어요. */
  private other: OtherVoice | null = null;
  private fans: { crowd: Voice; cheer: Voice } | null = null;
  private readonly tyre: Layer;
  /** 앞바퀴와 뒷바퀴가 눈을 긁는 소리 */
  private readonly grit: Layer;
  private readonly sweep: Layer;
  /** 눈밭을 헤치며 바닥과 문짝 아래로 눈이 쓸리는 소리 */
  private readonly wade: Layer;
  private readonly wind: Layer;
  /** 내 차 소리가 길가의 것에 부딪혀 돌아오는 소리. 옆을 지날 때마다 그쪽 창에서 휙 하고 들려요. */
  private readonly beside: { left: Layer; right: Layer };
  /** 난간에 닿은 쪽 문짝이 긁히는 소리 */
  private readonly scrape: { left: Layer; right: Layer };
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
  private readonly cues: AudioBuffer;
  /** 소리마다 마지막으로 난 때(초)와 몇 번째 벌인지 */
  private readonly rung = new Map<Cue, { at: number; take: number }>();
  /** 나중에 나게 맡겨 둔 소리들 */
  private readonly booked = new Set<AudioBufferSourceNode>();
  /** 소리가 아직 안 열려서 못 낸 것 */
  private owed: { cue: Cue; at: number } | null = null;
  /** 바퀴가 깊은 눈에 빠져 있는지와, 마지막으로 지난 길의 칸 */
  private isSunk = false;
  private cell = 0;
  /** 마지막으로 소리를 맞춘 때(초) */
  private heard = 0;
  /** 마지막으로 본 주행과 그 기어. 새 주행의 1단은 바꾼 것이 아니에요. */
  private last: { drive: Drive | null; gear: number } = { drive: null, gear: 0 };

  constructor(ctx: BaseAudioContext, samples: Samples) {
    this.ctx = ctx;
    this.limiter = new DynamicsCompressorNode(ctx, { threshold: -5, ratio: 12, attack: 0.002, release: 0.12, knee: 4 });
    this.out = new GainNode(ctx, { gain: 0.89 });
    this.master = new GainNode(ctx, { gain: 0 });
    this.mix = new GainNode(ctx);
    this.echo = new GainNode(ctx, { gain: 0 });
    this.cover = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: OPEN, Q: 0.3 });
    this.mix.connect(this.cover).connect(this.master);
    this.cover.connect(this.echo).connect(new ConvolverNode(ctx, { buffer: samples.get('echo', ctx.sampleRate) })).connect(this.master);
    this.road = new GainNode(ctx);
    // 낮은 울림은 엔진 몫으로 비워 둬요.
    this.shell = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: SHELL, Q: 0.5 });
    this.road.connect(new BiquadFilterNode(ctx, { type: 'highpass', frequency: 120, Q: 0.5 })).connect(this.shell).connect(this.mix);
    this.panel = new GainNode(ctx);
    this.panel.connect(new BiquadFilterNode(ctx, { type: 'lowpass', frequency: PANEL, Q: 0.4 })).connect(this.mix);
    this.music = new GainNode(ctx, { gain: 0 });
    this.music.connect(this.limiter);
    this.master.connect(this.limiter).connect(this.out).connect(ctx.destination);
    this.noise = samples.get('noise', ctx.sampleRate);
    // 차 안에서 듣는 소리: 철판과 흡음재가 높은 음을 걸러요.
    this.engineTone = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 500, Q: 0.5 });
    this.engineGain = new GainNode(ctx, { gain: 0.5 });
    this.body = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 900, Q: 0.4 });
    this.buttons = new GainNode(ctx, { gain: 0 });
    this.buttons.connect(this.limiter);
    this.engineTone.connect(this.body).connect(this.engineGain).connect(this.mix);
    this.tyre = this.layer(this.noise, 'lowpass', 200, 0.2);
    const grit = samples.get('grit', ctx.sampleRate);
    this.grit = this.layer(grit, 'bandpass', 900, 0.5);
    // 뒷바퀴가 쓸어 던진 눈은 흙받이를 바로 때려서 철판을 거치지 않고 들려요.
    this.sweep = this.layer(grit, 'bandpass', 1300, 0.6, 1.3, 0, this.panel);
    this.wade = this.layer(grit, 'bandpass', 400, 0.8, 0.8, 0, this.panel);
    this.wind = this.layer(this.noise, 'lowpass', 300, 0.2);
    this.beside = { left: this.layer(this.noise, 'bandpass', 1500, 0.6, 0.6, -DOOR), right: this.layer(this.noise, 'bandpass', 1500, 0.6, 1.4, DOOR) };
    this.scrape = { left: this.layer(grit, 'bandpass', 1500, 0.8, 0.5, -DOOR, this.panel), right: this.layer(grit, 'bandpass', 1500, 0.8, 1.1, DOOR, this.panel) };
    this.howl = this.layer(this.noise, 'bandpass', 520, 5, 1);
    this.sleet = this.layer(this.noise, 'bandpass', 2600, 0.7, 2);
    this.cues = samples.get('cues', ctx.sampleRate);
    ctx.addEventListener('statechange', () => {
      const { owed } = this;
      if (ctx.state !== 'running' || !owed) return;
      this.owed = null;
      if (performance.now() - owed.at < OWED) this.cue(owed.cue);
    });
    this.clods = samples.get('clods', ctx.sampleRate);
    this.glass = samples.get('glass', ctx.sampleRate);
    this.starterTone = samples.get('starter', ctx.sampleRate);
  }

  async load(): Promise<void> {
    // blob: 주소는 파일을 두 번 눌러 연 경우(file://)에 막혀서 data: 주소로 넘겨요.
    await this.ctx.audioWorklet.addModule(`data:text/javascript;charset=utf-8,${encodeURIComponent(engineSource)}`);
    this.engine = this.createEngine();
    this.engine.connect(this.engineTone);
  }

  /** 받아 온 녹음(sounds.mp3)으로 바꿔 껴요. */
  async useTakes(sound: ArrayBuffer): Promise<void> {
    this.takes = await readTakes(this.ctx, sound);
    for (const engine of [this.engine, this.other?.engine]) engine?.port.postMessage(this.takes.engine);
  }

  private createEngine(): AudioWorkletNode {
    const engine = new AudioWorkletNode(this.ctx, 'engine', { outputChannelCount: [1] });
    if (this.takes) engine.port.postMessage(this.takes.engine);
    return engine;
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
    if (!this.tape) this.out.connect(this.tape = new MediaStreamAudioDestinationNode(this.ctx as AudioContext));
    return this.tape.stream;
  }

  private leave(to: AudioNode, gain = 1): GainNode {
    const node = new GainNode(this.ctx, { gain });
    node.connect(to);
    this.fading = [...this.fading.slice(-7), node];
    return node;
  }

  /** 새로 출발할 때 지난 장면에서 울리던 소리와 맡겨 둔 소리를 끊어요. */
  cut(): void {
    for (const { gain } of this.fading.splice(0)) gain.setTargetAtTime(0, this.ctx.currentTime, 0.02);
    for (const source of this.booked) source.stop();
    this.booked.clear();
  }

  /** 말소리가 나오는 동안 다른 소리를 살짝 낮춰요. */
  duck(isSpeaking: boolean): void { this.quiet = isSpeaking ? 0.62 : 1; }

  /** ear가 null이면 멈춘 화면이라 조용해요. neighbour는 가장 가까운 친구의 차, fans는 길가의 관중이에요. */
  update(drive: Drive, ear: Ear | null, neighbour: Neighbour | null = null, fans: Fans | null = null): void {
    const isRunning = ear === 'seat' || ear === 'chase', isInside = ear === 'seat';
    const { car, spot, road } = drive;
    const p = road.at(spot.s);
    const now = this.ctx.currentTime;
    const v = drive.speed;
    const set = (param: AudioParam, value: number, time = 0.05) => param.setTargetAtTime(value, now, time);
    // 길가에서는 다가올 때 높고 크게, 멀어지면 낮고 작게 들려요.
    const roadside = typeof ear === 'object' ? ear : null, near = ear === 'parked' ? 0 : roadside ? 2.2 / (1 + (roadside.far / 9) ** 1.4) : 1, bend = roadside ? 340 / (340 - clamp(roadside.closing, -60, 60)) : 1;
    if (isRunning && this.last.drive === drive && this.last.gear !== car.gear) this.shift(now);
    this.last = { drive, gear: car.gear };
    if ((isRunning && drive.isCranking) !== Boolean(this.starter)) this.crank(now);
    const { load, rpm } = drive, isReal = Boolean(this.takes);
    if (this.engine) {
      set(this.engine.parameters.get('rpm')!, rpm * bend, 0.01);
      set(this.engine.parameters.get('load')!, load, 0.02);
      this.engine.parameters.get('real')!.value = Number(isReal);
      this.engine.parameters.get('outside')!.value = Number(!isRunning);
    }
    set(this.master.gain, ear ? this.volume * (isRunning ? 1 : ear === 'parked' ? 0.55 : 0.8) : 0, 0.12);
    set(this.buttons.gain, this.volume, 0.02);
    // 차 안에서 녹음한 소리는 이미 철판을 거쳤어요.
    set(this.body.frequency, isReal ? REAL.body : isInside ? 900 + p.tunnel * TUNNEL.engine : 3600, 0.03);
    set(this.shell.frequency, isInside ? SHELL + p.tunnel * TUNNEL.shell : isRunning ? BEHIND : OPEN, 0.03);
    set(this.mix.gain, this.quiet, 0.08);
    set(this.music.gain, this.volume * this.levels.music * this.quiet * (ear ? 1 : PAUSED.music), 0.1);
    // 부딪히는 소리와 코드라이버의 말이 묻히지 않게, 이어지는 소리는 한계보다 낮춰 둬요.
    set(this.engineGain.gain, (isReal ? REAL.size : 0.5) * this.levels.engine * near * (1 + p.tunnel * TUNNEL.power));
    set(this.road.gain, (isReal ? REAL.road : 0.56) * this.levels.road);
    set(this.panel.gain, 0.56 * this.levels.road);
    set(this.engineTone.frequency, isReal ? roadside ? 900 + 7000 * Math.min(1, near) : isInside ? REAL.tone + load * 1500 + p.tunnel * 1500 : BEHIND + load * 3000 : roadside ? 700 + load * 900 : 260 + load * 90 + rpm * 0.02 + p.tunnel * TUNNEL.engine, 0.1);
    set(this.echo.gain, p.tunnel * TUNNEL.echo * Math.min(1, near), 0.15);
    const deep = Math.max(smoothstep(3.7, 5, Math.abs(spot.lat)), Math.abs(drive.lean));
    const snow = 1 - p.tunnel;
    const { hum, front, rear } = hearTyres(car), skid = Math.max(front.size, rear.size);
    set(this.tyre.gain.gain, clamp(hum / 28, 0, 1) * (1.35 + deep * 0.7) * lerp(TUNNEL.tyre, 1, snow) * (1 - p.ice * 0.75) * near);
    set(this.tyre.filter.frequency, 130 + hum * 5 + deep * 160 + p.tunnel * TUNNEL.pitch);
    for (const [layer, { size, pitch }, loud] of [[this.grit, front, 1], [this.sweep, rear, 0.7]] as const) {
      set(layer.gain.gain, size * loud * (0.9 + deep * 0.3) * GRIT * (1 - p.ice * 0.6) * near);
      set(layer.filter.frequency, pitch + p.ice * 900, 0.08);
      set(layer.source.playbackRate, 0.75 + clamp(Math.max(v, hum) / 30, 0, 1) * 0.5, 0.1);
    }
    // 단단한 길에서는 가끔, 미끄러지거나 눈둑을 헤치면 우수수 때려요. 얼음과 터널 바닥에는 던질 눈이 없어요.
    const often = (clamp(v / 28, 0, 1) * 2 + skid * 7 + deep * clamp(v / 9, 0, 1) * 7) * snow * (1 - p.ice * 0.9);
    if (isRunning && Math.random() < often * Math.min(0.05, now - this.heard)) this.pelt(now, clamp(v / 28, 0.3, 1));
    this.heard = now;
    // 눈은 고르게 쌓이지 않아서, 헤치는 소리도 밀려왔다 잦아들어요.
    const push = clamp(v / 20, 0, 1.2) * snow;
    set(this.wade.gain.gain, deep * push * (2.7 + noise1(now * 7, 17)) * near, 0.04);
    set(this.wade.filter.frequency, 250 + v * 8, 0.08);
    set(this.wade.source.playbackRate, 0.5 + clamp(v / 30, 0, 1) * 0.3, 0.1);
    if (isRunning) this.jolt(now, drive, deep * push);
    this.hearFans(ear ? fans : null, isRunning, now);
    this.hearOther(isRunning && !drive.isBuried ? neighbour ?? findPlough(drive) : null, p.tunnel);
    // 서 있어도 히터 바람이 낮게 깔려요. 눈에 덮이면 바람이 닿지 않아요.
    if (!isRunning) {
      this.blow(now, roadside ? ROADSIDE_WIND : 1);
      set(this.cover.frequency, ear ? OPEN : PAUSED.cover, 0.06);
      return;
    }
    set(this.wind.gain.gain, 0.12 + clamp(v / 42, 0, 1) ** 2 * 1.2 + (drive.isBuried ? 0 : drive.storm * 0.1 + drive.chase * 0.7), drive.isBuried ? 0.5 : 0.05);
    set(this.wind.filter.frequency, 180 + v * 9 + drive.chase * 160);
    const passing = lookBeside(drive), rush = clamp(v / 28, 0, 1.2) ** 3 * (drive.isBuried ? 0 : 1);
    for (const side of ['left', 'right'] as const) {
      const { near: close, ahead } = passing[side], { gain, filter } = this.beside[side];
      // 먼 숲이 고르게 깔리면 바람과 같아져요. 가까운 것만 솟게 해요. 다가올 때는 높고 지나가면 낮아져요.
      set(gain.gain, rush * Math.min(0.45, 2.3 * close ** 1.6), 0.015);
      set(filter.frequency, 900 + v * 9 + ahead * v * 12, 0.02);
    }
    // 기둥을 지날 때마다 철판이 단단해져서 "드르륵" 하고 끊겨 들려요.
    const { force, fy } = drive.scrape, rib = 0.72 + 0.28 * Math.cos((spot.s / RAIL_POST) * Math.PI * 2);
    for (const [side, { gain, filter, source }] of [[-1, this.scrape.left], [1, this.scrape.right]] as const) {
      set(gain.gain, side * fy > 0 ? force * rib * clamp(v / 16, 0, 1) * 3.2 : 0, 0.02);
      set(filter.frequency, 760 + v * 26, 0.05);
      set(source.playbackRate, 1.1 + clamp(v / 30, 0, 1) * 0.6, 0.05);
    }
    // 바람은 고르게 불지 않아요. 몰아칠 때 소리가 커지며 높아져요.
    const gust = drive.isBuried ? 0 : drive.gust * (0.55 + 0.45 * noise1(now * 0.9, 5)) * (0.35 + 0.65 * snow), sway = noise1(now * 0.7, 9);
    set(this.howl.gain.gain, gust * 2, 0.15);
    set(this.howl.filter.frequency, 470 + gust * 260 + sway * 110, 0.2);
    set(this.sleet.gain.gain, gust * 2.8 * (0.8 + 0.2 * noise1(now * 7, 13)));
    set(this.cover.frequency, drive.isBuried ? 210 : OPEN, drive.isBuried ? 0.16 : 0.07);
  }

  /** 길의 턱과 눈밭이 차체를 때려요. 턱은 앞바퀴가 먼저, 뒷바퀴가 조금 뒤에 넘어서 "두둑" 하고 두 번 울려요. */
  private jolt(now: number, { spot: { s, lat }, road, speed: v }: Drive, sink: number): void {
    if (this.isSunk ? sink < 0.12 : sink > 0.3) {
      this.isSunk = !this.isSunk;
      if (this.isSunk) this.pop(now, clamp(v / 20, 0.3, 1), PLUNGE, Math.sign(lat) * 0.4, this.panel);
    }
    const cell = Math.floor(s / ROUGH.bump), { tunnel, ice } = road.at(s);
    if (cell === this.cell) return;
    this.cell = cell;
    const h = hash(cell, 0, 22), isJoint = tunnel > 0.5 && cell % Math.round(ROUGH.joint / ROUGH.bump) === 0;
    const size = tunnel > 0.5 ? Number(isJoint) * 0.75 : h < ROUGH.calm - sink * 0.2 ? 0 : (0.3 + 3.5 * Math.max(0, h - ROUGH.calm)) * (1 - ice);
    const power = size * clamp(v / 24, 0, 1.2);
    if (power < 0.05) return;
    const pan = isJoint ? 0 : (hash(cell, 1, 22) - 0.5) * 0.9;
    this.pop(now, power, THUMP, pan, this.panel);
    this.pop(now + (CAR.front + CAR.rear) / Math.max(v, 4), power * 0.75, THUMP, pan, this.panel);
  }

  /** 관중의 웅성거림과 경적, 차가 다가올 때의 환호. 차 안에서는 철판 너머로 먹먹하게 들려요. */
  private hearFans(fans: Fans | null, isRunning: boolean, now: number): void {
    if (!this.takes || (!this.fans && !fans?.size)) return;
    const { crowd, cheer } = this.fans ??= { crowd: this.loop(this.takes, 'crowd'), cheer: this.loop(this.takes, 'cheer') };
    for (const [voice, size] of [[crowd, FANS.crowd * (fans?.size ?? 0)], [cheer, FANS.cheer * (fans?.thrill ?? 0)]] as const) {
      voice.gain.gain.setTargetAtTime(size * this.levels.road, now, 0.12);
      voice.filter.frequency.setTargetAtTime(isRunning ? FANS.tone : OPEN, now, 0.05);
      voice.side.pan.setTargetAtTime((fans?.pan ?? 0) * DOOR, now, 0.05);
    }
  }

  private loop({ buffer, clip }: Takes, name: 'crowd' | 'cheer'): Voice {
    const { from, length } = clip(name), source = new AudioBufferSourceNode(this.ctx, { buffer, loop: true, loopStart: from, loopEnd: from + length });
    const filter = new BiquadFilterNode(this.ctx, { type: 'lowpass', frequency: OPEN, Q: 0.4 }), gain = new GainNode(this.ctx, { gain: 0 }), side = this.aside(0);
    source.connect(filter).connect(gain).connect(side);
    source.start(0, from + Math.random() * length);
    return { filter, gain, side };
  }

  /** 옆 차의 배기음과 눈길 긁는 소리. 스쳐 갈 때 높았다가 낮아져요. */
  private hearOther(neighbour: Neighbour | null, tunnel: number): void {
    // 엔진 소리를 못 만드는 브라우저에서는 옆 차의 것도 못 만들어요.
    if (!this.engine || (!neighbour && !this.other)) return;
    const now = this.ctx.currentTime, set = (param: AudioParam, value: number, time = 0.05) => param.setTargetAtTime(value, now, time);
    const other = this.other ??= this.createOther();
    if (!neighbour) { set(other.gain.gain, 0, 0.1); set(other.tyre.gain.gain, 0, 0.1); return; }
    other.gear = guessGear(neighbour.speed, other.gear);
    const { size, pan, bend, rpm, load } = hearNeighbour(neighbour, other.gear), v = neighbour.speed;
    set(other.engine.parameters.get('rpm')!, rpm * bend, 0.03);
    set(other.engine.parameters.get('load')!, load);
    // 제설차는 랠리차가 아니라 계산해 낸 낮은 소리를 그대로 써요.
    other.engine.parameters.get('real')!.value = Number(Boolean(this.takes) && !neighbour.idle);
    other.engine.parameters.get('outside')!.value = 1;
    set(other.gain.gain, OTHER.engine * this.levels.engine * size * (neighbour.idle ? OTHER.plough : 1) * (1 + tunnel * TUNNEL.power));
    set(other.tyre.gain.gain, OTHER.tyre * size * clamp(v / 28, 0, 1.2) ** 2);
    set(other.tyre.filter.frequency, (700 + v * 16) * bend);
    for (const { pan: at } of [other.side, other.tyreSide]) set(at, pan * DOOR);
  }

  private createOther(): OtherVoice {
    const { ctx } = this, engine = this.createEngine(), gain = new GainNode(ctx, { gain: 0 }), side = this.aside(0), tyreSide = this.aside(0, this.road);
    // 낮은 울림까지 겹치면 소리가 한계를 넘어요. 그 자리는 내 엔진 몫이에요.
    engine.connect(new BiquadFilterNode(ctx, { type: 'highpass', frequency: 130, Q: 0.5 })).connect(new BiquadFilterNode(ctx, { type: 'lowpass', frequency: OTHER.tone, Q: 0.5 })).connect(gain).connect(side);
    return { engine, gain, side, tyre: this.layer(this.noise, 'bandpass', 900, 0.6, 0.9, 0, tyreSide), tyreSide, gear: 0 };
  }

  /** 차 밖의 밤바람. 숨 쉬듯 불었다 잦아들고, 이따금 전깃줄이 낮게 울어요. */
  private blow(now: number, size: number): void {
    const breath = 0.5 + 0.5 * noise1(now * 0.23, 3), set = (param: AudioParam, value: number, time: number) => param.setTargetAtTime(value, now, time);
    set(this.wind.gain.gain, (0.3 + breath * 0.55) * size, 0.3);
    set(this.wind.filter.frequency, 330 + breath * 420, 0.3);
    set(this.howl.gain.gain, Math.max(0, breath - 0.55) * 0.35 * size, 0.4);
    set(this.howl.filter.frequency, 430 + breath * 190, 0.4);
    for (const quiet of [this.beside.left, this.beside.right, this.scrape.left, this.scrape.right, this.sleet]) set(quiet.gain.gain, 0, 0.05);
  }

  /** wait초 뒤에 문을 열고 타서 닫아요. shut은 여는 때부터 닫힐 때까지의 시간(초)이에요. */
  board(shut: number, wait = 0): void {
    // 타다가 멈추면 문소리도 같이 조용해져요.
    this.cue('doorOpen', { after: wait + 0.02, pan: -0.4, into: this.master });
    this.cue('doorShut', { after: wait + shut, pan: -0.3, into: this.master });
  }

  /** 조작과 기록을 알리는 짧은 소리. after초 뒤에 나고, 맡겨 둔 것은 cut이 끊어요. */
  cue(name: Cue, { after = 0, power = 1, pan = 'isOutside' in CUES[name] ? CLOCK : 0, into = this.buttons }: { after?: number; power?: number; pan?: number; into?: AudioNode } = {}): void {
    const { ctx } = this, { from, length } = SPOTS[name], last = this.rung.get(name), at = ctx.currentTime + after;
    // 게임패드만으로는 소리가 안 열려요. 멈춘 시계에 맡기면 열리는 순간 한꺼번에 나요.
    if (ctx.state !== 'running') { this.owed = after ? null : { cue: name, at: performance.now() }; return; }
    const { rest = 0 } = CUES[name] as { rest?: number };
    if (last && Math.abs(at - last.at) < rest) return;
    const take = ((last?.take ?? -1) + 1) % takesOf(name);
    this.rung.set(name, { at, take });
    const source = new AudioBufferSourceNode(ctx, { buffer: this.cues });
    source.connect(new GainNode(ctx, { gain: power })).connect(this.aside(pan, into));
    source.start(at, from + take * (length + GAP), length);
    if (!after) return;
    this.booked.add(source);
    source.onended = () => this.booked.delete(source);
  }

  /** 눈덩이 하나가 발밑을 때려요. 큰 것은 드물어요. */
  private pelt(now: number, power: number): void {
    const { ctx } = this, heavy = Math.random() ** 2, which = Math.floor(heavy * CLOD.count);
    const clod = new AudioBufferSourceNode(ctx, { buffer: this.clods, playbackRate: 0.88 + Math.random() * 0.24 });
    const side = new StereoPannerNode(ctx, { pan: (Math.random() < 0.5 ? -1 : 1) * lerp(0.25, DOOR, Math.random()) });
    clod.connect(new GainNode(ctx, { gain: power * lerp(0.42, 1.4, heavy) })).connect(side).connect(this.panel);
    clod.start(now, which * CLOD.length, CLOD.length);
  }

  /** 부딪힌 자리가 차의 어느 쪽인지에 맞춰 그쪽 귀에 크게 들려요. 길가에서 보고 있으면 far(m)만큼 떨어져서 작게 들려요. */
  hit({ what, speed, x, z, crush, isFatal }: Impact, car: Car, far = 0): void {
    const { ctx } = this, into = this.leave(this.mix, far ? 0.9 / (1 + (far / 9) ** 1.4) : 1);
    const right = (x - car.x) * Math.cos(car.psi) + (z - car.z) * Math.sin(car.psi);
    const pan = far ? 0 : clamp(right / CAR.halfWidth, -1, 1) * DOOR;
    if (what === 'post') return this.knock(speed, pan, into);
    const out = this.aside(pan, into);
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
    thud.connect(body).connect(into);
    thud.start(now); thud.stop(now + 0.32);
    if (crush > 0.1) this.crumple(now, into, isFatal ? 1 : 0.7 * crush);
    if (crush && isFatal) this.shatter(now, into, far ? 0.5 : 1);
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

  /** 차체가 찌그러지며 한 번 더 내려앉아요. */
  private crumple(now: number, into: AudioNode, power: number): void {
    const { ctx } = this;
    const fold = new AudioBufferSourceNode(ctx, { buffer: this.noise, playbackRate: 0.5 });
    // 0에서는 지수로 커지지 못해서, 첫 값까지 기다렸다가 한 번에 뛰어요.
    const g = new GainNode(ctx, { gain: 0.001 });
    g.gain.setValueAtTime(0.001, now);
    for (const [at, size] of [[0.03, 1.1], [0.11, 0.35], [0.16, 0.7], [0.3, 0.16], [0.7, 0.001]]) g.gain.exponentialRampToValueAtTime(size * power, now + at);
    fold.connect(new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 520, Q: 0.6 })).connect(g).connect(into);
    fold.start(now, 0.4, 0.8);
  }

  /** 앞유리에 금이 가요. */
  private shatter(now: number, into: AudioNode, power: number): void {
    const { ctx } = this;
    // 거듭 들어도 귀가 따갑지 않게 차체 소리보다 낮추고, 깨질 때마다 조금씩 다르게 울려요.
    const glass = new AudioBufferSourceNode(ctx, { buffer: this.glass, playbackRate: 0.94 + Math.random() * 0.12 });
    glass.connect(new GainNode(ctx, { gain: 0.35 * power })).connect(into);
    glass.start(now + 0.015);
  }

  /** 이쪽저쪽에서 들릴 소리를 넣는 곳 */
  private aside(pan: number, into: AudioNode = this.mix): StereoPannerNode {
    const side = new StereoPannerNode(this.ctx, { pan });
    side.connect(into);
    return side;
  }

  /** 와이퍼가 stroke초 동안 쓸고 갔다가 되돌아와요. 고무가 젖은 유리를 스치고, 끝에서 날이 뒤집히며 "톡" 해요. */
  wipe(stroke: number): void {
    const { ctx } = this, now = ctx.currentTime, tap = this.leave(this.mix);
    const rub = new AudioBufferSourceNode(ctx, { buffer: this.noise }), tone = new BiquadFilterNode(ctx, { type: 'bandpass', frequency: 620, Q: 0.9 }), gain = new GainNode(ctx, { gain: 0 }), side = new StereoPannerNode(ctx, { pan: -DOOR });
    side.pan.setValueAtTime(-DOOR, now);
    side.pan.linearRampToValueAtTime(DOOR, now + stroke);
    side.pan.linearRampToValueAtTime(-DOOR, now + stroke * 2);
    // 돌아올 때는 물기가 닦여 조금 더 높고 커요.
    for (const [from, size, pitch] of [[now, 0.09, 520], [now + stroke, 0.11, 640]]) {
      tone.frequency.setValueAtTime(pitch, from);
      gain.gain.setValueAtTime(0, from);
      gain.gain.linearRampToValueAtTime(size, from + stroke * 0.35);
      gain.gain.linearRampToValueAtTime(size * 0.8, from + stroke * 0.8);
      gain.gain.linearRampToValueAtTime(0, from + stroke);
    }
    rub.connect(tone).connect(new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 1500 })).connect(gain).connect(side).connect(this.leave(this.road));
    rub.start(now, Math.random(), stroke * 2);
    this.pop(now + stroke, this.levels.road, [[340, 2, 0.42, 0.05], [1200, 2, 0.12, 0.02]], DOOR, tap);
    this.pop(now + stroke * 2, this.levels.road, [[230, 2, 0.5, 0.07]], -DOOR, tap);
  }

  /** 플라스틱 봉이 범퍼에 눌리는 짧은 "툭" */
  private knock(speed: number, pan: number, into: AudioNode): void {
    this.pop(this.ctx.currentTime, clamp(speed / 20, 0.3, 1), [[190, 2.5, 2.2, 0.11], [760, 3, 1.6, 0.05]], pan, into);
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

  private pop(at: number, power: number, pops: readonly Pop[], pan = 0, into?: AudioNode): void {
    const { ctx } = this, out = this.aside(pan, into);
    for (const [frequency, Q, size, length] of pops) {
      const burst = new AudioBufferSourceNode(ctx, { buffer: this.noise });
      const envelope = new GainNode(ctx, { gain: 0 });
      envelope.gain.setValueAtTime(0, at);
      envelope.gain.linearRampToValueAtTime(Math.max(0.001, power * size), at + RISE);
      envelope.gain.exponentialRampToValueAtTime(0.001, at + length);
      burst.connect(new BiquadFilterNode(ctx, { type: 'bandpass', frequency: frequency * (0.92 + Math.random() * 0.16), Q })).connect(envelope).connect(out);
      burst.start(at, Math.random() * 2, length);
    }
  }

  /** 같은 잡음을 같은 때부터 틀면 겹치는 음이 서로 지워져요. 다른 층 위에 얹을 층은 from(초)을 달리해요. pan을 주면 그쪽 창에서 들려요. */
  private layer(buffer: AudioBuffer, type: BiquadFilterType, frequency: number, Q: number, from = 0, pan = 0, into: AudioNode = this.road): Layer {
    const source = new AudioBufferSourceNode(this.ctx, { buffer, loop: true });
    const filter = new BiquadFilterNode(this.ctx, { type, frequency, Q });
    const gain = new GainNode(this.ctx, { gain: 0 });
    source.connect(filter).connect(gain);
    (pan ? gain.connect(new StereoPannerNode(this.ctx, { pan })) : gain).connect(into);
    source.start(0, from);
    return { source, gain, filter };
  }
}

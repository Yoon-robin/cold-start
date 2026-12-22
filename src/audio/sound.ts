import { clamp, createRng, lerp, smoothstep } from '../sim/random.ts';
import type { Drive, Impact } from '../sim/drive.ts';
import engineSource from './engine-worklet.js?raw';

function noiseBuffer(ctx: BaseAudioContext, seconds: number): AudioBuffer {
  const buffer = ctx.createBuffer(1, ctx.sampleRate * seconds, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  const rng = createRng(3);
  let low = 0;
  for (let i = 0; i < data.length; i++) { const w = rng() * 2 - 1; low += (w - low) * 0.12; data[i] = w * 0.45 + low * 1.4; }
  return buffer;
}

function tunnelEcho(ctx: BaseAudioContext): AudioBuffer {
  const buffer = ctx.createBuffer(2, ctx.sampleRate * 2.4, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch);
    const rng = createRng(20 + ch);
    let low = 0;
    for (let i = 0; i < data.length; i++) {
      const t = i / ctx.sampleRate;
      low += (rng() * 2 - 1 - low) * lerp(0.6, 0.09, Math.min(1, t));
      data[i] = low * Math.exp(-t * 2.6) * (t < 0.012 ? t / 0.012 : 1);
    }
  }
  return buffer;
}

interface Layer { gain: GainNode; filter: BiquadFilterNode }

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
  private readonly slide: Layer;
  private readonly wind: Layer;
  private quiet = 1;

  constructor(ctx: BaseAudioContext) {
    this.ctx = ctx;
    this.limiter = new DynamicsCompressorNode(ctx, { threshold: -5, ratio: 12, attack: 0.002, release: 0.12, knee: 4 });
    this.master = new GainNode(ctx, { gain: 0 });
    this.mix = new GainNode(ctx);
    this.echo = new GainNode(ctx, { gain: 0 });
    this.mix.connect(this.master);
    this.mix.connect(this.echo).connect(new ConvolverNode(ctx, { buffer: tunnelEcho(ctx) })).connect(this.master);
    this.road = new GainNode(ctx);
    // 낮은 울림은 엔진 몫으로 비워 둬요.
    this.road.connect(new BiquadFilterNode(ctx, { type: 'highpass', frequency: 120, Q: 0.5 })).connect(this.mix);
    this.music = new GainNode(ctx, { gain: 0 });
    this.music.connect(this.limiter);
    this.master.connect(this.limiter).connect(ctx.destination);
    this.noise = noiseBuffer(ctx, 3);
    // 차 안에서 듣는 소리: 철판과 흡음재가 높은 음을 걸러요.
    this.engineTone = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 500, Q: 0.5 });
    this.engineGain = new GainNode(ctx, { gain: 0.5 });
    this.engineTone.connect(new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 900, Q: 0.4 })).connect(this.engineGain).connect(this.mix);
    this.tyre = this.layer('lowpass', 200, 0.2);
    this.slide = this.layer('bandpass', 900, 0.6);
    this.wind = this.layer('lowpass', 300, 0.2);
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
    const load = car.throttle * (car.shift > 0 ? 0.15 : 1);
    if (this.engine) {
      set(this.engine.parameters.get('rpm')!, car.rpm, 0.01);
      set(this.engine.parameters.get('load')!, load, 0.02);
    }
    set(this.master.gain, isRunning ? this.volume : 0, 0.12);
    set(this.mix.gain, this.quiet, 0.08);
    set(this.music.gain, this.volume * this.levels.music * this.quiet, 0.08);
    // 부딪히는 소리와 코드라이버의 말이 묻히지 않게, 이어지는 소리는 한계보다 낮춰 둬요.
    set(this.engineGain.gain, 0.5 * this.levels.engine);
    set(this.road.gain, 0.56 * this.levels.road);
    set(this.engineTone.frequency, 260 + load * 90 + car.rpm * 0.02 + p.tunnel * 260, 0.1);
    set(this.echo.gain, p.tunnel * 0.5, 0.15);
    const deep = smoothstep(3.7, 5, Math.abs(spot.lat));
    const snow = 1 - p.tunnel;
    set(this.tyre.gain.gain, clamp(v / 28, 0, 1) * (1.35 + deep * 0.7) * lerp(0.6, 1, snow) * (1 - p.ice * 0.75));
    set(this.tyre.filter.frequency, 130 + v * 5 + deep * 160 + p.tunnel * 120);
    const slip = clamp((Math.max(car.slipRear, car.slipFront * 0.9) - 0.09) * 1.4, 0, 1) * clamp(v / 9, 0.25 * car.wheelspin, 1);
    set(this.slide.gain.gain, slip * (0.55 + deep * 0.25) * (1 - p.ice * 0.6));
    set(this.slide.filter.frequency, lerp(650, 1400, clamp(v / 30, 0, 1)) + p.ice * 900);
    // 서 있어도 히터 바람이 낮게 깔려요.
    set(this.wind.gain.gain, 0.12 + clamp(v / 42, 0, 1) ** 2 * 1.2 + drive.storm * 0.1 + drive.chase * 0.7);
    set(this.wind.filter.frequency, 180 + v * 9 + drive.chase * 160);
  }

  hit({ what, speed }: Impact): void {
    if (what === 'post') return this.knock(speed);
    const { ctx } = this;
    const now = ctx.currentTime, power = clamp(speed / 12, 0.08, 1);
    const burst = new AudioBufferSourceNode(ctx, { buffer: this.noise, playbackRate: what === 'rail' ? 1.5 : 0.7 });
    const envelope = new GainNode(ctx);
    envelope.gain.setValueAtTime(power * 1.5, now);
    envelope.gain.exponentialRampToValueAtTime(0.001, now + 0.16 + power * 0.3);
    burst.connect(new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 700 + power * 2600 })).connect(envelope).connect(this.mix);
    burst.start(now, Math.random() * 2, 0.6);
    const thud = new OscillatorNode(ctx, { frequency: 88 });
    thud.frequency.exponentialRampToValueAtTime(34, now + 0.18);
    const body = new GainNode(ctx);
    body.gain.setValueAtTime(power, now);
    body.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
    thud.connect(body).connect(this.mix);
    thud.start(now); thud.stop(now + 0.32);
    if (what !== 'rail') return;
    // 철판이 우는 소리: 배음이 어긋난 울림 몇 개
    for (const f of [417, 683, 1132, 1770]) {
      const ring = new OscillatorNode(ctx, { frequency: f * (0.97 + Math.random() * 0.06), type: 'triangle' });
      const g = new GainNode(ctx);
      g.gain.setValueAtTime(power * 0.1, now);
      g.gain.exponentialRampToValueAtTime(0.0005, now + 0.5);
      ring.connect(g).connect(this.mix);
      ring.start(now); ring.stop(now + 0.55);
    }
  }

  /** 플라스틱 봉이 범퍼에 눌리는 짧은 "툭" */
  private knock(speed: number): void {
    const { ctx } = this;
    const now = ctx.currentTime, power = clamp(speed / 20, 0.3, 1);
    for (const [frequency, Q, size, length] of [[190, 2.5, 2.2, 0.11], [760, 3, 1.6, 0.05]] as const) {
      const burst = new AudioBufferSourceNode(ctx, { buffer: this.noise });
      const envelope = new GainNode(ctx);
      envelope.gain.setValueAtTime(power * size, now);
      envelope.gain.exponentialRampToValueAtTime(0.001, now + length);
      burst.connect(new BiquadFilterNode(ctx, { type: 'bandpass', frequency: frequency * (0.92 + Math.random() * 0.16), Q })).connect(envelope).connect(this.mix);
      burst.start(now, Math.random() * 2, length);
    }
  }

  private layer(type: BiquadFilterType, frequency: number, Q: number): Layer {
    const source = new AudioBufferSourceNode(this.ctx, { buffer: this.noise, loop: true });
    const filter = new BiquadFilterNode(this.ctx, { type, frequency, Q });
    const gain = new GainNode(this.ctx, { gain: 0 });
    source.connect(filter).connect(gain).connect(this.road);
    source.start();
    return { gain, filter };
  }
}

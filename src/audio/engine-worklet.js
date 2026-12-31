// 4기통 엔진: 폭발마다 짧은 충격을 하나 만들고, 배기 울림과 거친 소리 두 갈래로 걸러요.
const SKEW = [0, 0.012, -0.008, 0.006]; // 실린더마다 조금씩 어긋난 폭발 시점(1/4바퀴 기준)
const BOOM = 0.5; // 두 번에 한 번씩 세게 받는 몫. 0이면 낮은 울림이 회전수와 함께 사라져요
const POWER = [1, 0.78, 1.1, 0.87]; // 고르지 않은 힘이 낮게 웅얼거리는 소리를 만들어요

/** 낮은 소리(low)와 가운데 소리(band)를 함께 내는 2차 필터 */
class Filter {
  constructor() { this.a = 0; this.b = 0; this.low = 0; this.band = 0; }
  tune(frequency, q) { this.g = Math.tan((Math.PI * frequency) / sampleRate); this.k = 1 / q; this.h = 1 / (1 + this.g * (this.g + this.k)); }
  run(x) {
    this.band = this.h * (this.a + this.g * (x - this.b));
    this.low = this.b + this.g * this.band;
    this.a = 2 * this.band - this.a;
    this.b = 2 * this.low - this.b;
  }
}

/** 녹음 조각 위를 달리는 바늘. 엔진 위상(두 바퀴에 1)이 가리키는 자리만 짚어서, 회전수가 맞는 다른 자리로 건너뛰어도 점화가 이어져요. */
class Needle {
  /** loose는 자리를 안 바꾸고 버티는 폭. 조각이 하나뿐이면 넓어야 같은 데를 덜 되풀이해요. */
  constructor(data, takes, loose) { this.data = data; this.takes = takes; this.loose = loose; this.now = this.old = null; this.shift = this.oldShift = 0; this.fade = 1; this.rest = 0; }
  read({ marks }, at) {
    const i = at | 0, p = marks[i] + (marks[i + 1] - marks[i]) * (at - i), k = p | 0;
    return this.data[k] + (this.data[k + 1] - this.data[k]) * (p - k);
  }
  /** 지금 자리의 높이가 바라는 높이(hz)에서 멀어졌거나 조각이 끝나 가면 새 자리를 골라요. */
  seek(phase, hz) {
    const { now } = this, at = phase + this.shift, isEnding = !now || at > now.hz.length - 3 || at < 0;
    // 옮겨 타는 동안에는 기다려요. 다만 그 사이 시점이 바뀌어 쉬고 있었다면 조각은 벌써 지나갔어요.
    if (this.fade < 1 && !isEnding) return;
    const off = isEnding ? 9 : Math.abs(Math.log(hz / now.hz[at | 0]));
    if (off < this.loose || (!isEnding && --this.rest > 0)) return;
    this.rest = 8;
    let least = 1e9, take = null, spot = 0, gain = 0;
    for (const each of this.takes) for (let i = 0; i < each.hz.length - 8; i++) {
      const miss = Math.abs(Math.log(hz / each.hz[i])), later = Math.abs(Math.log(hz / each.hz[Math.min(i + 12, each.hz.length - 1)]));
      // 같은 자리를 되풀이하면 짧은 소리를 돌려 트는 티가 나요.
      const cost = miss + later * 0.7 + Math.random() * 0.06 + (each === now && Math.abs(i - at) < 14 ? 0.12 : 0);
      if (cost < least) { least = cost; take = each; spot = i; gain = off - miss; }
    }
    if (!isEnding && gain < 0.04) return;
    this.old = now; this.oldShift = this.shift; this.now = take; this.shift = spot - Math.floor(phase); this.fade = now ? 0 : 1;
  }
  run(phase, step) {
    const x = this.read(this.now, phase + this.shift);
    if (this.fade >= 1) return x;
    this.fade += step;
    const at = phase + this.oldShift;
    return at < this.old.hz.length - 1 ? x * this.fade + this.read(this.old, at) * (1 - this.fade) : x;
  }
}

class Engine extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [{ name: 'rpm', defaultValue: 850 }, { name: 'load', defaultValue: 0 }, { name: 'real', defaultValue: 0 }, { name: 'outside', defaultValue: 0 }].map((each) => ({ ...each, automationRate: 'k-rate' }));
  }
  constructor() {
    super();
    this.rpm = 850; this.load = 0; this.wander = 0;
    this.quarter = 0; this.next = 0; this.carry = 0; this.shift = 0;
    this.tilt = 0; this.low = 0; this.dc = 0; this.puff = 0; this.air = 0;
    this.exhaust = new Filter(); this.rasp = new Filter(); this.boom = new Filter();
    this.needles = null; this.phase = 0; this.real = 0; this.pedal = 0;
    this.heat = 0; this.bangs = 0; this.gap = 0; this.blast = 0; this.crack = 0;
    this.port.onmessage = ({ data: { data, takes } }) => {
      const needle = (kind, loose) => new Needle(data, takes.filter((each) => each.kind === kind), loose);
      this.needles = { idle: needle('idle', 0.07), pull: needle('pull', 0.07), lift: needle('lift', 0.1), road: needle('road', 0.16) };
    };
  }
  /** 진짜 녹음으로 내는 소리. 공회전은 녹음한 차(2000 rpm)가 높아서 그만큼 올려 맞춰요. */
  play(out, params) {
    const { idle, pull, lift, road } = this.needles, isOutside = params.outside[0] > 0.5, want = (this.rpm + 1150) / 30;
    for (const each of isOutside ? [idle, road] : [idle, pull, lift]) each.seek(this.phase, want);
    for (let n = 0; n < out.length; n++) {
      this.real += (params.real[0] - this.real) * 0.0002;
      this.rpm += (params.rpm[0] - this.rpm) * 0.0007;
      this.pedal += (params.load[0] - this.pedal) * 0.0006;
      const { rpm, pedal } = this, hz = (rpm + 1150) / 30, step = hz / 4 / sampleRate;
      this.phase += step;
      const alive = Math.min(1, Math.max(0, (rpm - 520) / 220)), low = Math.min(1, Math.max(0, (112 - hz) / 27)), size = 0.5 + hz / 500;
      const driven = isOutside ? road.run(this.phase, step) * (0.55 + pedal * 0.45) : pull.run(this.phase, step) * pedal + lift.run(this.phase, step) * (1 - pedal) * 0.75;
      const x = idle.run(this.phase, step) * low * 1.1 + driven * (1 - low) * size;
      // 세게 밟다 발을 떼거나 기어를 바꾸면 뜨거운 배기관에 남은 연료가 몇 번 터져요.
      this.heat += (pedal - this.heat) * 0.00009;
      if (this.heat > 0.6 && pedal < 0.35 && hz > 165) { this.bangs = 1 + Math.floor(Math.random() * 3.5); this.heat = this.gap = 0; }
      if (this.bangs && --this.gap <= 0) { this.bangs--; this.gap = sampleRate * (0.03 + Math.random() * 0.09); this.blast = 0.5 + Math.random() * 0.5; }
      this.blast *= 0.9965;
      this.crack += ((Math.random() * 2 - 1) * this.blast - this.crack) * (isOutside ? 0.45 : 0.14);
      const bang = this.blast * 0.12 + this.crack * (isOutside ? 0.7 : 0.5);
      out[n] = Math.tanh((x * alive + bang) * 1.6) * this.real + (out[n] || 0) * (1 - this.real);
    }
  }
  process(_inputs, [output], params) {
    const out = output[0], isPlaying = this.needles && (params.real[0] > 0 || this.real > 0.001);
    if (isPlaying && this.real > 0.999) { this.play(out, params); return true; }
    const { exhaust, rasp, boom } = this, revs = this.rpm;
    boom.tune(62 + this.rpm * 0.005, 0.9);
    exhaust.tune(120 + this.rpm * 0.03 + this.load * 70, 0.8);
    rasp.tune(520 + this.rpm * 0.05 + this.load * 160, 0.7);
    for (let n = 0; n < out.length; n++) {
      this.rpm += (params.rpm[0] - this.rpm) * 0.0007;
      // 키보드 페달은 0 아니면 1이라, 엔진이 숨을 고를 시간을 줘요.
      this.load += (params.load[0] - this.load) * 0.00022;
      const { rpm, load } = this;
      const noise = Math.random() * 2 - 1;
      // 시동이 꺼지는 엔진은 느리게 터지지 않고, 어느 아래로 처지면 그냥 멎어요.
      const alive = Math.min(1, Math.max(0, (rpm - 520) / 220));
      this.wander += (noise - this.wander) * 0.0002;
      const step = (rpm * (1 + this.wander * 0.5)) / 30 / sampleRate;
      this.quarter += step;
      let kick = this.carry, thump = 0;
      this.carry = 0;
      const late = this.quarter - this.next - SKEW[this.next % 4] - this.shift;
      if (late >= 0) {
        // 연소는 세기도 때도 매번 조금씩 달라요. 공회전일수록 들쭉날쭉해요. 너무 고르면 기계가 낸 음처럼 들려요.
        const uneven = 0.5 + 0.5 * Math.exp(-(rpm - 850) / 900);
        this.shift = (Math.random() - 0.5) * 0.16 * uneven;
        const power = POWER[this.next % 4] * (1 + (Math.random() - 0.5) * 0.7 * uneven) * (0.6 + load * 0.4) * 60 / Math.pow(rpm, 0.2) * alive;
        const part = Math.min(1, late / step);
        kick += power * part;
        // 두 번에 한 번씩 세게 받는 차체의 울림. 회전이 높아져도 배에 울리는 낮은 음이 남아요.
        thump = this.next % 2 ? -power : power;
        this.carry = power * (1 - part);
        this.puff = alive;
        this.next++;
        if (this.next === 4) { this.next = 0; this.quarter -= 4; }
      }
      this.tilt += (kick - this.tilt) * 0.03;
      exhaust.run(this.tilt);
      // 뿜어 나오는 배기가스는 음보다 바람에 가까워요. 폭발마다 거친 숨을 섞어요.
      this.puff *= 0.9965;
      rasp.run(kick * 0.15 + noise * (0.12 + this.puff) * (0.35 + load * 0.4) * 1.3);
      this.low += (thump - this.low) * 0.03;
      boom.run(this.tilt + this.low * BOOM);
      // 흡기: 폭발에 맞춰 숨 쉬는 바람 소리
      this.air += (noise - this.air) * 0.12;
      const breath = this.air * (0.3 + this.puff) * (0.03 + load * 0.09) * (rpm / 6500);
      const body = exhaust.low * 3.6 + boom.low * (8 + 14 * Math.min(1, rpm / 2200)) + rasp.band * (0.2 + load * 0.25);
      this.dc += (body - this.dc) * 0.003;
      out[n] = Math.tanh((body - this.dc) + breath) * 0.8;
    }
    if (isPlaying) { this.rpm = revs; this.play(out, params); }
    return true;
  }
}
registerProcessor('engine', Engine);

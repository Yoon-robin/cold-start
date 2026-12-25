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

class Engine extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [{ name: 'rpm', defaultValue: 850, automationRate: 'k-rate' }, { name: 'load', defaultValue: 0, automationRate: 'k-rate' }];
  }
  constructor() {
    super();
    this.rpm = 850; this.load = 0; this.wander = 0;
    this.quarter = 0; this.next = 0; this.carry = 0; this.shift = 0;
    this.tilt = 0; this.low = 0; this.dc = 0; this.puff = 0; this.air = 0;
    this.exhaust = new Filter(); this.rasp = new Filter(); this.boom = new Filter();
  }
  process(_inputs, [output], params) {
    const out = output[0];
    const { exhaust, rasp, boom } = this;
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
    return true;
  }
}
registerProcessor('engine', Engine);

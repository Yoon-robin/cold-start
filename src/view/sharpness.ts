/** 한 장이 slow(초)보다 오래 걸리면 해상도를 step씩, least까지 낮춰요. span(초) 동안의 평균으로 보고, 낮춘 뒤가 앞의 gain배보다 안 빨라졌으면 그림 크기 탓이 아니에요. */
const PACE = { span: 2.5, slow: 1 / 48, gain: 0.93, step: 0.15, least: 0.55 } as const;
/** 처음 이만큼(초)은 준비하느라 느린 것이라 보지 않아요. */
const WARMUP = 3;
/** 헛수고였으면 이만큼(초) 쉬었다가 다시 해 봐요. 헛수고가 되풀이되면 두 배씩 길게 쉬어요. */
const REST = 60;

/** 그림의 선명도(해상도 배율). 느리면 낮추고, 괜찮아졌으면 새 판을 시작할 때 다시 올려요. */
export class Sharpness {
  private steps = 0;
  private now = 0;
  private time = 0;
  private frames = 0;
  /** 막 낮췄으면 낮추기 전에 한 장에 걸리던 시간(초). 아니면 0 */
  private before = 0;
  private isRaised = false;
  private readonly lower = { at: 0, rest: REST };
  private readonly higher = { at: 0, rest: REST };

  get scale(): number { return 1 - this.steps * PACE.step; }

  /** 한 장을 그리는 데 걸린 시간을 알려 줘요. 해상도가 바뀌었으면 true */
  watch(dt: number): boolean {
    this.now += dt;
    if (this.now < WARMUP) return false;
    this.time += dt;
    this.frames++;
    if (this.time < PACE.span) return false;
    const { before, isRaised } = this, mean = this.time / this.frames;
    this.time = this.frames = this.before = 0;
    this.isRaised = false;
    // 화면 갱신이 묶였거나 다른 일로 바쁜 거라, 흐리게만 하고 얻은 게 없어요.
    if (before && mean > before * PACE.gain) return this.giveUp(this.lower, -1);
    if (mean <= PACE.slow || this.scale < PACE.least + 0.01) return false;
    if (isRaised) return this.giveUp(this.higher, 1);
    if (this.now < this.lower.at) return false;
    this.before = mean;
    this.steps++;
    return true;
  }

  /** 낮춰 둔 해상도를 한 단계 올려 봐요. 달리는 중에 바뀌면 눈에 띄니, 화면이 바뀔 때 불러요. 해상도가 바뀌었으면 true */
  raise(): boolean {
    if (!this.steps || this.before || this.now < this.higher.at) return false;
    this.steps--;
    this.isRaised = true;
    this.time = this.frames = 0;
    return true;
  }

  private giveUp(trial: { at: number; rest: number }, steps: 1 | -1): true {
    trial.at = this.now + trial.rest;
    trial.rest *= 2;
    this.steps += steps;
    return true;
  }
}

import type { Controls } from '../sim/car.ts';
import type { Reel } from '../sim/tape.ts';
import { clamp } from '../sim/random.ts';
import type { Orbit } from '../view/orbit.ts';

/** 손잡이마다 고를 수 있는 값과 적는 법. 렌즈와 셔터는 사진기에 새겨진 눈금이에요. */
const DIALS = {
  far: { steps: [3.5, 4, 5, 6, 7.5, 9, 12, 16, 20, 25], name: (m: number) => `${m < 10 ? Math.round(m * 2) / 2 : Math.round(m)} m` },
  lens: { steps: [18, 24, 28, 35, 50, 70, 85, 105, 135], name: (mm: number) => `${mm} mm` },
  open: { steps: [500, 250, 125, 60, 30, 15, 8].map((s) => 1 / s), name: (s: number) => `1/${Math.round(1 / s)}초` },
} as const;
type Dial = keyof typeof DIALS;

/** 끈 거리(px)를 도는 각(rad)으로, 키와 스틱을 민 시간을 도는 각(rad/s)과 거리로 옮기는 값 */
const DRAG = 0.005, KEY = { turn: 1.1, rise: 0.6 }, STICK = { turn: 1.3, rise: 1.5 }, ZOOM = { wheel: 0.0012, trigger: 1.2 } as const;

/** 가장 가까운 눈금 */
const nearest = (steps: readonly number[], value: number) => steps.reduce((best, step, i) => Math.abs(Math.log(step / value)) < Math.abs(Math.log(steps[best] / value)) ? i : best, 0);

/** 손잡이가 채운 만큼(0..1)과 지금 값을 보여 줘요. */
function show(input: HTMLInputElement, share: number, value: string): void {
  input.style.setProperty('--at', String(clamp(share, 0, 1)));
  input.ariaValueText = input.parentElement!.querySelector('output')!.value = value;
}

/** 사진 찍는 화면. 끌거나 키로 카메라를 돌리고, 손잡이로 거리와 렌즈와 셔터를 골라요. */
export class Finder {
  private orbit: Orbit | null = null;
  private reel: Reel | null = null;
  private readonly time: HTMLInputElement;
  private readonly dials: readonly { dial: Dial; input: HTMLInputElement }[];

  constructor(box: HTMLElement) {
    const inputs = [...box.querySelectorAll<HTMLInputElement>('input[type=range]')], time = this.time = inputs.find(({ name }) => name === 'at')!;
    time.oninput = () => { if (this.reel) { this.reel.at = time.valueAsNumber; this.paint(); } };
    this.dials = inputs.filter((input) => input !== time).map((input) => ({ dial: input.name as Dial, input }));
    for (const { dial, input } of this.dials) {
      input.max = String(DIALS[dial].steps.length - 1);
      input.oninput = () => { if (this.orbit) { this.orbit[dial] = DIALS[dial].steps[input.valueAsNumber]; this.paint(); } };
    }
    this.follow(box.querySelector('.aim')!);
  }

  /** 이 카메라를 잡아요. null이면 놓아요. film이 있으면 그 가운데 한순간을 고를 수 있어요. */
  hold(orbit: Orbit | null, reel: Reel | null = null): void {
    this.orbit = orbit;
    this.reel = reel;
    this.time.parentElement!.hidden = !reel;
    if (reel) this.time.max = reel.tape.length.toFixed(1);
    this.paint();
  }

  /** 누르고 있는 키와 스틱만큼 카메라를 옮겨요. 패드는 오른쪽 스틱(glance)으로 돌리고 방아쇠로 다가가요. */
  update(dt: number, controls: Controls, glance: { readonly x: number; readonly y: number }, isPad: boolean): void {
    const { orbit } = this, push = controls.throttle - controls.brake;
    if (!orbit) return;
    if (!isPad) return orbit.swing(-controls.steer * KEY.turn * dt, push * KEY.rise * dt);
    orbit.swing(glance.x * STICK.turn * dt, glance.y * STICK.rise * dt);
    if (push) { orbit.move(Math.exp(-push * ZOOM.trigger * dt)); this.paint(); }
  }

  /** 한 손가락이나 마우스로 끌면 돌고, 두 손가락을 벌리거나 바퀴를 굴리면 다가가요. */
  private follow(aim: HTMLElement): void {
    const fingers = new Map<number, { x: number; y: number }>();
    const spread = () => { const [a, b] = [...fingers.values()]; return Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)); };
    aim.addEventListener('pointerdown', (e) => { aim.setPointerCapture(e.pointerId); fingers.set(e.pointerId, { x: e.clientX, y: e.clientY }); });
    aim.addEventListener('pointermove', (e) => {
      const last = fingers.get(e.pointerId), { orbit } = this;
      if (!last || !orbit) return;
      const before = fingers.size === 2 ? spread() : 0;
      if (fingers.size === 1) orbit.swing((e.clientX - last.x) * DRAG, (e.clientY - last.y) * DRAG);
      fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (before) { orbit.move(before / spread()); this.paint(); }
    });
    aim.addEventListener('lostpointercapture', (e) => fingers.delete(e.pointerId));
    aim.addEventListener('wheel', (e) => { e.preventDefault(); this.orbit?.move(Math.exp(e.deltaY * ZOOM.wheel)); this.paint(); }, { passive: false });
  }

  private paint(): void {
    if (!this.orbit) return;
    if (this.reel) {
      const { time, reel: { at, tape } } = this, left = Math.max(0, tape.length - at);
      time.valueAsNumber = at;
      show(time, at / tape.length, left < 0.05 ? '끝' : `${left.toFixed(1)}초 전`);
    }
    for (const { dial, input } of this.dials) {
      const { steps, name } = DIALS[dial], value = this.orbit[dial];
      input.valueAsNumber = nearest(steps, value);
      show(input, input.valueAsNumber / (steps.length - 1), name(value));
    }
  }
}

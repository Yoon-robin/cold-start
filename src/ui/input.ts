import type { Controls } from '../sim/car.ts';
import { clamp } from '../sim/random.ts';

export type Action = 'pause' | 'restart' | 'view' | 'mute' | 'confirm' | 'back' | 'previous' | 'next' | 'less' | 'more' | 'hud' | 'full' | 'record' | 'wiper' | 'lens' | 'play' | 'nextSong' | 'previousSong';
type Pedal = 'left' | 'right' | 'gas' | 'brake' | 'handbrake';

const KEYS: Record<string, Pedal> = {
  KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right',
  KeyW: 'gas', ArrowUp: 'gas', KeyS: 'brake', ArrowDown: 'brake', Space: 'handbrake',
};
const ACTIONS: Record<string, Action> = { Escape: 'pause', KeyP: 'pause', KeyR: 'restart', KeyC: 'view', KeyM: 'mute', Enter: 'confirm', ArrowUp: 'previous', ArrowDown: 'next',
  KeyH: 'hud', KeyF: 'full', KeyV: 'record', KeyE: 'wiper', KeyB: 'lens', KeyK: 'play', BracketRight: 'nextSong', BracketLeft: 'previousSong',
};
const PAD_ACTIONS: [number, Action][] = [[9, 'pause'], [3, 'view'], [2, 'restart'], [0, 'confirm'], [1, 'back'], [12, 'previous'], [13, 'next'], [14, 'less'], [15, 'more']];

/** 이보다 돌리면 빈 뒷자리가 보여요. */
const GLANCE = 1.25;

const findPad = () => navigator.getGamepads?.().find((g) => g?.connected && g.mapping === 'standard');

/** 화면의 조작 안내를 마지막으로 쓴 것에 맞춰요. */
const guideFor = (device: 'keyboard' | 'pad') => document.documentElement.classList.toggle('pad', device === 'pad');

/** 키보드, 게임패드, 터치를 하나의 조작으로 모아요. */
export class Input {
  /** 동작을 처리했으면 true */
  onAction: (action: Action) => boolean = () => false;
  /** 화면을 끌어 둘러보는 각(rad). 놓으면 앞을 봐요. */
  readonly glance = { x: 0, y: 0 };
  private readonly held = new Set<string>();
  private readonly padHeld = new Set<number>();
  private isStickLook = false;

  constructor(touch: HTMLElement, stage: HTMLElement) {
    stage.addEventListener('pointerdown', (e) => stage.setPointerCapture(e.pointerId));
    stage.addEventListener('pointermove', (e) => {
      if (!stage.hasPointerCapture(e.pointerId)) return;
      this.glance.x = clamp(this.glance.x - e.movementX * 0.004, -GLANCE, GLANCE);
      this.glance.y = clamp(this.glance.y - e.movementY * 0.004, -0.6, 0.5);
    });
    stage.addEventListener('lostpointercapture', () => { this.glance.x = this.glance.y = 0; });
    addEventListener('keydown', (e) => {
      guideFor('keyboard');
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const isControl = e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement;
      // 설정 칸에서도 ↑↓는 칸을 옮겨요. 브라우저에 맡기면 화질 같은 값이 말없이 바뀌어요. 값은 ←→로 바꿔요.
      const isMove = e.code === 'ArrowUp' || e.code === 'ArrowDown';
      if (KEYS[e.code]) {
        if ((isControl && !isMove) || (e.code === 'Space' && e.target instanceof HTMLButtonElement)) return;
        this.held.add(e.code);
        e.preventDefault();
      }
      const action = ACTIONS[e.code];
      if (!action || (isControl && !isMove && action !== 'pause' && action !== 'mute') || e.repeat || (action === 'confirm' && e.target instanceof HTMLButtonElement)) return;
      // Esc로 창을 열자마자 브라우저가 같은 Esc로 닫지 않게 해요.
      if (this.onAction(action)) e.preventDefault();
    });
    addEventListener('keyup', (e) => this.held.delete(e.code));
    addEventListener('blur', () => this.held.clear());
    for (const group of touch.querySelectorAll<HTMLElement>(':scope > div')) this.follow(group);
  }

  /** 손가락을 떼지 않고 옆 단추로 밀어도, 단추 사이를 눌러도 가장 가까운 단추가 눌려요. */
  private follow(group: HTMLElement): void {
    const buttons = [...group.querySelectorAll<HTMLElement>('[data-pedal]')], fingers = new Map<number, HTMLElement>();
    const refresh = () => {
      const pressed = new Set(fingers.values());
      for (const button of buttons) {
        const id = `touch-${button.dataset.pedal}`, isHeld = pressed.has(button);
        button.classList.toggle('held', isHeld);
        if (isHeld) this.held.add(id); else this.held.delete(id);
      }
    };
    const track = (e: PointerEvent) => {
      const distance = (button: HTMLElement) => { const { left, width } = button.getBoundingClientRect(); return Math.abs(left + width / 2 - e.clientX); };
      fingers.set(e.pointerId, buttons.reduce((a, b) => (distance(b) < distance(a) ? b : a)));
      refresh();
    };
    group.addEventListener('pointerdown', (e) => { e.preventDefault(); group.setPointerCapture(e.pointerId); track(e); });
    group.addEventListener('pointermove', (e) => { if (fingers.has(e.pointerId)) track(e); });
    group.addEventListener('lostpointercapture', (e) => { fingers.delete(e.pointerId); refresh(); });
    group.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  read(): Controls {
    const is = (pedal: Pedal) => this.held.has(`touch-${pedal}`) || [...this.held].some((code) => KEYS[code] === pedal);
    const controls: Controls = {
      steer: Number(is('right')) - Number(is('left')), throttle: Number(is('gas')), brake: Number(is('brake')), handbrake: is('handbrake'),
    };
    const pad = findPad();
    if (!pad) return controls;
    const x = pad.axes[0];
    if (Math.abs(x) > 0.08) controls.steer = clamp(Math.sign(x) * ((Math.abs(x) - 0.08) / 0.92) ** 1.4, -1, 1);
    controls.throttle = Math.max(controls.throttle, pad.buttons[7].value);
    controls.brake = Math.max(controls.brake, pad.buttons[6].value);
    controls.handbrake ||= pad.buttons[1].pressed || pad.buttons[5].pressed;
    return controls;
  }

  /** 게임패드 단추는 사건으로 오지 않아서 화면을 그릴 때마다 물어봐요. 멈춘 동안에도 불러야 해요. */
  pollPad(): void {
    const pad = findPad();
    if (!pad) return;
    if (pad.buttons.some((b) => b.pressed)) guideFor('pad');
    const [x, y] = [pad.axes[2], pad.axes[3]];
    if (Math.hypot(x, y) > 0.2) { this.isStickLook = true; this.glance.x = -x * GLANCE; this.glance.y = -y * 0.5; }
    else if (this.isStickLook) { this.isStickLook = false; this.glance.x = this.glance.y = 0; }
    for (const [i, action] of PAD_ACTIONS) {
      if (!pad.buttons[i].pressed) this.padHeld.delete(i);
      else if (!this.padHeld.has(i)) { this.padHeld.add(i); this.onAction(action); }
    }
  }
}

import type { Controls } from '../sim/car.ts';
import { clamp } from '../sim/random.ts';

export type Action = 'pause' | 'restart' | 'view' | 'mute' | 'confirm' | 'back' | 'previous' | 'next' | 'less' | 'more' | 'hud' | 'full' | 'record' | 'wiper' | 'lens' | 'play' | 'nextSong' | 'previousSong';
type Pedal = 'left' | 'right' | 'gas' | 'brake';

const KEYS: Record<string, Pedal> = {
  KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right',
  KeyW: 'gas', ArrowUp: 'gas', KeyS: 'brake', ArrowDown: 'brake',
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
  /** 눌린 키와 단추를 모두 놓아요. */
  private release = () => {};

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
        if (isControl && !isMove) return;
        this.held.add(e.code);
        e.preventDefault();
      }
      const action = ACTIONS[e.code];
      if (!action || (isControl && !isMove && action !== 'pause' && action !== 'mute') || e.repeat || (action === 'confirm' && e.target instanceof HTMLButtonElement)) return;
      // Esc로 창을 열자마자 브라우저가 같은 Esc로 닫지 않게 해요.
      if (this.onAction(action)) e.preventDefault();
    });
    addEventListener('keyup', (e) => this.held.delete(e.code));
    this.follow(touch);
    addEventListener('blur', () => this.release());
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.release(); });
  }

  /**
   * 손가락을 떼지 않고 옆 단추로 밀어도, 단추 사이를 눌러도 가장 가까운 단추가 눌려요.
   * 아이폰은 통화나 알림이 끼어들면 손가락을 뗐다는 신호를 빠뜨릴 때가 있어요. 누른 손가락을 기억해 두면 단추가 눌린 채 남으니,
   * 사건이 올 때마다 지금 화면에 닿아 있는 손가락만 보고 새로 정해요.
   */
  private follow(touch: HTMLElement): void {
    const groups = [...touch.querySelectorAll<HTMLElement>(':scope > div')].map((area) => ({ area, buttons: [...area.querySelectorAll<HTMLElement>('[data-pedal]')] }));
    const press = (fingers: readonly Touch[]) => {
      for (const { area, buttons } of groups) {
        const pressed = new Set(fingers.filter((f) => area.contains(f.target as Node)).map((f) => {
          const distance = (button: HTMLElement) => { const { left, width } = button.getBoundingClientRect(); return Math.abs(left + width / 2 - f.clientX); };
          return buttons.reduce((a, b) => (distance(b) < distance(a) ? b : a));
        }));
        for (const button of buttons) {
          const id = `touch-${button.dataset.pedal}`, isHeld = pressed.has(button);
          button.classList.toggle('held', isHeld);
          if (isHeld) this.held.add(id); else this.held.delete(id);
        }
      }
    };
    for (const type of ['touchstart', 'touchmove', 'touchend', 'touchcancel'] as const) addEventListener(type, (e) => press([...e.touches]), { capture: true, passive: true });
    // 빠르게 두 번 눌러도 화면이 커지거나 글자가 골라지지 않게 해요.
    touch.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false });
    touch.addEventListener('contextmenu', (e) => e.preventDefault());
    this.release = () => { this.held.clear(); press([]); };
  }

  read(): Controls {
    const is = (pedal: Pedal) => this.held.has(`touch-${pedal}`) || [...this.held].some((code) => KEYS[code] === pedal);
    const controls: Controls = {
      steer: Number(is('right')) - Number(is('left')), throttle: Number(is('gas')), brake: Number(is('brake')),
    };
    const pad = findPad();
    if (!pad) return controls;
    const x = pad.axes[0];
    if (Math.abs(x) > 0.08) controls.steer = clamp(Math.sign(x) * ((Math.abs(x) - 0.08) / 0.92) ** 1.4, -1, 1);
    controls.throttle = Math.max(controls.throttle, pad.buttons[7].value);
    controls.brake = Math.max(controls.brake, pad.buttons[6].value);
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

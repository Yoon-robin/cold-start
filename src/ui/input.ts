import type { Controls } from '../sim/car.ts';
import { clamp } from '../sim/random.ts';
import { ACTIONS, ARROWS, KEYS, type Keys, type Pedal } from './keys.ts';
import type { Shake } from './rumble.ts';

export type Action = 'pause' | 'restart' | 'view' | 'mute' | 'confirm' | 'back' | 'previous' | 'next' | 'less' | 'more' | 'hud' | 'full' | 'record' | 'wiper' | 'lens' | 'play' | 'nextSong' | 'previousSong';

const PAD_ACTIONS: [number, Action][] = [[9, 'pause'], [3, 'view'], [2, 'restart'], [0, 'confirm'], [1, 'back'], [12, 'previous'], [13, 'next'], [14, 'less'], [15, 'more']];
/** 왼쪽 스틱도 메뉴에서는 십자 단추처럼 써요: 단추 번호와 겹치지 않는 번호, 축, 미는 쪽, 동작 */
const STICK_ACTIONS: [number, 0 | 1, 1 | -1, Action][] = [[100, 1, -1, 'previous'], [101, 1, 1, 'next'], [102, 0, -1, 'less'], [103, 0, 1, 'more']];
/** 떨림을 새로 부탁하는 간격과 한 번의 길이(ms). 길이가 간격보다 길어야 끊기지 않고, 화면이 멈추면 저절로 그쳐요. */
const RUMBLE = { every: 50, last: 120 } as const;

/** 앉은 채로 고개를 돌릴 수 있는 각(rad) */
const GLANCE = 1.25;

/**
 * 핸들 단추를 누른 엄지가 미는 거리(px)와 꺾는 세기. 누르면 끝까지 꺾고, 반대쪽으로 밀면 그만큼 풀리다가 옆 단추까지 가면 반대로 끝까지 꺾여요.
 * slack까지는 누르다 흔들린 것으로 봐요. 바깥으로 더 민 거리는 세지 않아서, 어디서든 되밀면 바로 풀려요.
 */
const THUMB = { slack: 8, still: 0.08 } as const;

const findPad = () => navigator.getGamepads?.().find((g) => g?.connected && g.mapping === 'standard');

/** 화면의 조작 안내와 페달을 마지막으로 쓴 것 하나에 맞춰요. 휴대폰에 패드를 붙이면 페달이 비켜나고, 화면을 건드리면 돌아와요. */
function guideFor(device: 'keyboard' | 'pad' | 'touch'): void {
  for (const name of ['pad', 'touch']) document.documentElement.classList.toggle(name, name === device);
}

/** 가속을 누르고 있지 않아도 달리게 해요. 처음 한 번 핸들이나 브레이크를 써야 출발하고, 브레이크를 밟는 동안에는 가속을 놓아요. */
export function holdGas(controls: Controls, isRolling: boolean): Controls {
  const isBraking = controls.brake > 0.05;
  return isBraking || !(isRolling || controls.steer) ? controls : { ...controls, throttle: 1 };
}

/**
 * 달리며 두드리던 손가락(ms). 판이 뜨고 least 안에 댔거나, 그 뒤로 rest만큼 쉬지 않고 이어서 두드린 것이에요.
 * 급한 사람이 단추를 연달아 누를 수도 있어서 most가 지나면 다 받아요.
 */
const STRAY = { least: 600, rest: 450, most: 1500 } as const;

/** 달리다 뜨는 판의 단추를 손가락으로 누르게 해요. 세로 화면에서는 핸들을 두드리던 바로 그 자리에 단추가 떠요. */
export function bindTaps(panel: HTMLElement, shownAt: () => number): void {
  let isStray = false, last = -Infinity;
  panel.addEventListener('pointerdown', (e) => {
    const now = performance.now(), age = now - shownAt();
    isStray = e.pointerType === 'touch' && (age < STRAY.least || (age < STRAY.most && now - last < STRAY.rest));
    if (isStray) last = now;
  }, true);
  // 키보드와 패드가 부른 click()은 detail이 0이에요.
  panel.addEventListener('click', (e) => { if (isStray && e.detail) e.stopPropagation(); }, true);
  // 페달에 다른 손가락이 닿아 있으면 브라우저가 클릭을 안 보내요.
  panel.addEventListener('pointerup', (e) => { if (!e.isPrimary && !isStray) (e.target as Element).closest('button')?.click(); });
}

/** 키보드, 게임패드, 터치를 하나의 조작으로 모아요. */
export class Input {
  /** 동작을 처리했으면 true */
  onAction: (action: Action) => boolean = () => false;
  /** 화면을 끌어 둘러보는 각(rad). 놓으면 앞을 봐요. */
  readonly glance = { x: 0, y: 0 };
  private pedals: Readonly<Record<string, Pedal>> = {};
  private actions: Readonly<Record<string, Action>> = {};
  /** 다음에 누르는 키를 기다리는 쪽 */
  private catcher: ((code: string | null) => void) | null = null;
  /** 방금 받아 간 키. 뗄 때 초점이 있는 단추가 눌리지 않게 해요. */
  private caught = '';
  private readonly held = new Set<string>();
  /** 메뉴를 옮기는 데 쓴 ↑↓. 누른 채 출발해도 페달이 되지 않게, 뗄 때까지 기억해요. */
  private readonly spent = new Set<string>();
  private readonly padHeld = new Set<number>();
  /** 화면의 핸들 단추로 꺾는 세기(-1..1) */
  private thumb = 0;
  private isStickLook = false;
  private rumbledAt = -Infinity;
  private isRumbling = false;
  private canRumble = true;
  /** 눌린 키와 단추를 모두 놓아요. */
  private release = () => {};

  constructor(touch: HTMLElement, stage: HTMLElement) {
    this.keys = KEYS;
    if (matchMedia('(pointer: coarse)').matches) guideFor('touch');
    addEventListener('pointerdown', (e) => { if (e.pointerType === 'touch') guideFor('touch'); });
    stage.addEventListener('pointerdown', (e) => stage.setPointerCapture(e.pointerId));
    stage.addEventListener('pointermove', (e) => {
      if (!stage.hasPointerCapture(e.pointerId)) return;
      this.glance.x = clamp(this.glance.x - e.movementX * 0.004, -GLANCE, GLANCE);
      this.glance.y = clamp(this.glance.y - e.movementY * 0.004, -0.6, 0.5);
    });
    stage.addEventListener('lostpointercapture', () => { this.glance.x = this.glance.y = 0; });
    addEventListener('keydown', (e) => {
      guideFor('keyboard');
      if (this.catcher) {
        e.preventDefault();
        if (e.repeat) return;
        this.caught = e.code;
        return this.catchKey(null, e.code === 'Escape' ? null : e.code);
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const isControl = e.target instanceof HTMLInputElement;
      // 설정 칸에서도 ↑↓는 칸을 옮겨요. 브라우저에 맡기면 화질 같은 값이 말없이 바뀌어요. 값은 ←→로 바꿔요.
      const isMove = e.code === 'ArrowUp' || e.code === 'ArrowDown';
      // 이름을 적는 동안에는 글자가 게임의 키로 먹히지 않게 해요.
      if (isControl && !isMove && (e.target as HTMLInputElement).type === 'text') return;
      if (this.pedals[e.code]) {
        if (isControl && !isMove) return;
        // 메뉴에서는 Space가 고른 단추를 눌러요. 숨은 단추에 남은 초점은 달리는 동안 눌리지 않아야 해요.
        if (e.code === 'Space' && e.target instanceof HTMLElement && e.target.matches('button, a, summary') && e.target.getClientRects().length) return;
        if (!e.repeat) this.spent.delete(e.code);
        if (!this.spent.has(e.code)) this.held.add(e.code);
        e.preventDefault();
      }
      const action = this.actions[e.code];
      if (!action || (isControl && !isMove && action !== 'pause' && action !== 'mute') || e.repeat || (action === 'confirm' && e.target instanceof HTMLButtonElement)) return;
      // Esc로 창을 열자마자 브라우저가 같은 Esc로 닫지 않게 해요.
      if (!this.onAction(action)) return;
      e.preventDefault();
      if (isMove) { this.held.delete(e.code); this.spent.add(e.code); }
    });
    addEventListener('keyup', (e) => {
      this.held.delete(e.code);
      if (e.code !== this.caught) return;
      this.caught = '';
      e.preventDefault();
    });
    this.follow(touch);
    addEventListener('blur', () => this.release());
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.release(); });
  }

  /**
   * 페달은 손가락을 떼지 않고 옆 단추로 밀어도, 단추 사이를 눌러도 가장 가까운 단추가 눌려요. 핸들은 민 만큼 꺾여요(THUMB).
   * 아이폰은 통화나 알림이 끼어들면 손가락을 뗐다는 신호를 빠뜨릴 때가 있어요. 누른 손가락을 기억해 두면 단추가 눌린 채 남으니,
   * 사건이 올 때마다 지금 화면에 닿아 있는 손가락만 보고 새로 정해요.
   */
  private follow(touch: HTMLElement): void {
    const groups = [...touch.querySelectorAll<HTMLElement>(':scope > div')].map((area) => ({ area, buttons: [...area.querySelectorAll<HTMLElement>('[data-pedal]')] }));
    // 결과나 멈춤 화면에서는 페달이 숨어서 자리를 잴 수 없어요. 그동안은 손가락마다 마지막에 누르던 단추를 그대로 둬요.
    const chosen = new Map<number, HTMLElement>(), thumbs = new Map<number, { x: number; at: number; full: number }>();
    const press = (fingers: readonly Touch[]) => {
      for (const past of [chosen, thumbs]) for (const id of past.keys()) if (!fingers.some((f) => f.identifier === id)) past.delete(id);
      for (const { area, buttons } of groups) {
        const own = fingers.filter((f) => area.contains(f.target as Node)), isShown = area.getClientRects().length > 0;
        const middle = (button: HTMLElement) => { const { left, width } = button.getBoundingClientRect(); return left + width / 2; };
        if (buttons[0].dataset.pedal === 'left') {
          for (const { identifier: id, clientX: x } of own) {
            const thumb = thumbs.get(id);
            if (thumb) {
              const most = thumb.full + THUMB.slack;
              thumb.at = clamp(thumb.at + x - thumb.x, -most, most);
              thumb.x = x;
            } else if (isShown) {
              const [left, right] = buttons.map(middle), full = (right - left - THUMB.slack) / 2;
              thumbs.set(id, { x, full, at: (full + THUMB.slack) * (x < (left + right) / 2 ? -1 : 1) });
            }
          }
          const sum = clamp([...thumbs.values()].reduce((all, { at, full }) => all + clamp(at / full, -1, 1), 0), -1, 1);
          this.thumb = Math.abs(sum) < THUMB.still ? 0 : sum;
          area.style.setProperty('--steer', this.thumb.toFixed(2));
          if (this.thumb && Math.abs(this.thumb) < 0.8) area.classList.add('known');
          for (const button of buttons) button.classList.toggle('held', this.thumb * (button.dataset.pedal === 'left' ? -1 : 1) > 0);
          continue;
        }
        if (isShown) for (const f of own) {
          const distance = (button: HTMLElement) => Math.abs(middle(button) - f.clientX);
          chosen.set(f.identifier, buttons.reduce((a, b) => (distance(b) < distance(a) ? b : a)));
        }
        const pressed = new Set(own.map((f) => chosen.get(f.identifier)));
        for (const button of buttons) {
          const id = `touch-${button.dataset.pedal}`, isHeld = pressed.has(button);
          button.classList.toggle('held', isHeld);
          if (isHeld) this.held.add(id); else this.held.delete(id);
        }
      }
    };
    // 뗀 신호가 빠진 채 같은 번호로 새로 댄 손가락이 옛 자리에서 이어지지 않게 해요. 크롬은 번호를 다시 써요.
    addEventListener('touchstart', (e) => { for (const f of e.changedTouches) thumbs.delete(f.identifier); }, { capture: true, passive: true });
    for (const type of ['touchstart', 'touchmove', 'touchend', 'touchcancel'] as const) addEventListener(type, (e) => press([...e.touches]), { capture: true, passive: true });
    // 빠르게 두 번 눌러도 화면이 커지거나 글자가 골라지지 않게 해요.
    touch.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false });
    touch.addEventListener('contextmenu', (e) => e.preventDefault());
    this.release = () => { this.held.clear(); press([]); };
  }

  set keys(keys: Keys) {
    this.pedals = { ...ARROWS, [keys.left]: 'left', [keys.right]: 'right', [keys.gas]: 'gas', [keys.brake]: 'brake', [keys.hand]: 'hand' };
    this.actions = { ...ACTIONS, [keys.view]: 'view', [keys.restart]: 'restart' };
  }

  /** 다음에 누르는 키를 게임에 쓰지 않고 catcher에게 줘요. 기다리던 쪽이 있으면 code를 주고 끝내요. Esc로 그만두거나 딴 데로 가면 null이에요. */
  catchKey(catcher: ((code: string | null) => void) | null, code: string | null = null): void {
    const last = this.catcher;
    this.catcher = catcher;
    last?.(code);
  }

  read(): Controls {
    const is = (pedal: Pedal) => this.held.has(`touch-${pedal}`) || [...this.held].some((code) => this.pedals[code] === pedal);
    const steer = clamp(Number(is('right')) - Number(is('left')) + this.thumb, -1, 1);
    const controls: Required<Controls> = {
      steer, isKey: steer !== 0, throttle: Number(is('gas')), brake: Number(is('brake')), handbrake: Number(is('hand')),
    };
    const pad = findPad();
    if (!pad) return controls;
    const x = pad.axes[0];
    // 오래된 패드는 놓아도 스틱이 한쪽으로 쏠려 있어서, 키나 화면으로 꺾는 동안에는 보지 않아요.
    if (!controls.steer && Math.abs(x) > 0.08) controls.steer = clamp(Math.sign(x) * ((Math.abs(x) - 0.08) / 0.92) ** 1.4, -1, 1);
    controls.throttle = Math.max(controls.throttle, pad.buttons[7].value);
    controls.brake = Math.max(controls.brake, pad.buttons[6].value);
    controls.handbrake = Math.max(controls.handbrake, pad.buttons[5].value);
    return controls;
  }

  /** 게임패드 단추는 사건으로 오지 않아서 화면을 그릴 때마다 물어봐요. 멈춘 동안에도 불러야 해요. */
  pollPad(): void {
    const pad = findPad();
    if (!pad) {
      // 스틱을 민 채 연결이 끊기면 고개가 옆을 본 채로 남아요.
      if (this.isStickLook) { this.isStickLook = false; this.glance.x = this.glance.y = 0; }
      return this.padHeld.clear();
    }
    if (pad.buttons.some((b) => b.pressed)) guideFor('pad');
    const [x, y] = [pad.axes[2], pad.axes[3]];
    if (Math.hypot(x, y) > 0.2) { this.isStickLook = true; this.glance.x = -x * GLANCE; this.glance.y = -y * 0.5; }
    else if (this.isStickLook) { this.isStickLook = false; this.glance.x = this.glance.y = 0; }
    for (const [i, action] of PAD_ACTIONS) this.pressPad(i, action, pad.buttons[i].pressed);
    for (const [id, axis, side, action] of STICK_ACTIONS) {
      // 놓는 문턱을 낮게 둬서, 스틱이 살짝 떨려도 두 칸을 가지 않아요.
      const push = pad.axes[axis] * side;
      this.pressPad(id, action, push > (this.padHeld.has(id) ? 0.35 : 0.65) && push > Math.abs(pad.axes[1 - axis]));
    }
  }

  private pressPad(id: number, action: Action, isPressed: boolean): void {
    if (!isPressed) return void this.padHeld.delete(id);
    if (this.padHeld.has(id)) return;
    this.padHeld.add(id);
    guideFor('pad');
    // 멈출 것이 없는 메뉴와 결과 화면에서는 Start가 A와 같아요.
    if (!this.onAction(action) && action === 'pause') this.onAction('confirm');
  }

  /** 마지막으로 쓴 것이 패드일 때만 떨어요. 떨지 못하는 패드나 브라우저에서는 아무 일도 없어요. */
  rumble({ heavy, light }: Shake, now: number): void {
    const motor = this.canRumble && document.documentElement.classList.contains('pad') ? findPad()?.vibrationActuator : null;
    if (!motor?.playEffect) return;
    const isOn = heavy > 0.02 || light > 0.02;
    if (!isOn) {
      if (this.isRumbling) void motor.reset();
      this.isRumbling = false;
      return;
    }
    if (now - this.rumbledAt < RUMBLE.every) return;
    this.rumbledAt = now;
    this.isRumbling = true;
    motor.playEffect('dual-rumble', { duration: RUMBLE.last, strongMagnitude: heavy, weakMagnitude: light }).catch((error: unknown) => {
      this.canRumble = false;
      console.warn('이 게임패드는 진동을 쓸 수 없어요', error);
    });
  }
}

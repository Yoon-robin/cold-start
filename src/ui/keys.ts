import type { Action } from './input.ts';

export type Pedal = 'left' | 'right' | 'gas' | 'brake' | 'hand';
/** 바꿀 수 있는 키 */
export type Bind = Pedal | 'view' | 'restart';
/** 조작마다 자판의 자리(KeyboardEvent.code). 한글로 두어도, 자판 배열이 달라도 같은 자리예요. */
export type Keys = Readonly<Record<Bind, string>>;

export const KEYS: Keys = { gas: 'KeyW', brake: 'KeyS', left: 'KeyA', right: 'KeyD', hand: 'Space', view: 'KeyC', restart: 'KeyR' };
/** 방향키는 키를 어떻게 바꿔도 핸들과 페달이에요. 잘못 바꿔도 달릴 수 있어요. */
export const ARROWS: Readonly<Record<string, Pedal>> = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'gas', ArrowDown: 'brake' };
/** 바꿀 수 없는 키 */
export const ACTIONS: Readonly<Record<string, Action>> = { Escape: 'pause', KeyP: 'pause', KeyM: 'mute', Enter: 'confirm', ArrowUp: 'previous', ArrowDown: 'next',
  KeyH: 'hud', KeyF: 'full', KeyV: 'record', KeyE: 'wiper', KeyB: 'lens', KeyK: 'play', BracketRight: 'nextSong', BracketLeft: 'previousSong',
};
/** Ctrl, Alt, Tab은 브라우저가 먼저 써서 뺐어요. */
const NAMES: Readonly<Record<string, string>> = { Space: 'Space', ShiftLeft: 'Shift', ShiftRight: '오른쪽 Shift', Comma: ',', Period: '.', Slash: '/', Semicolon: ';', Quote: "'", Minus: '-', Equal: '=' };
const LETTER = /^(?:Key([A-Z])|Digit(\d)|Numpad(\d))$/;

/** 키에 적힌 글자 */
export function nameKey(code: string): string {
  const [, letter, digit, pad] = LETTER.exec(code) ?? [];
  return letter ?? digit ?? (pad ? `숫자판 ${pad}` : NAMES[code] ?? code);
}

const isFree = (code: string) => (LETTER.test(code) || code in NAMES) && !(code in ACTIONS);

/** bind를 code로 바꿔요. 다른 조작이 쓰던 키면 둘을 맞바꿔요. 쓸 수 없는 키면 null */
export function rebind(keys: Keys, bind: Bind, code: string): Keys | null {
  if (!isFree(code)) return null;
  const other = (Object.keys(keys) as Bind[]).find((name) => keys[name] === code);
  return { ...keys, ...(other && { [other]: keys[bind] }), [bind]: code };
}

/** 저장된 키. 하나라도 못 쓰거나 겹치면 처음 키로 읽어요. */
export function parseKeys(value: unknown): Keys {
  if (typeof value !== 'object' || value === null) return KEYS;
  const codes = Object.keys(KEYS).map((bind) => (value as Record<string, unknown>)[bind]);
  const isValid = codes.every((code) => typeof code === 'string' && isFree(code)) && new Set(codes).size === codes.length;
  return isValid ? Object.fromEntries(Object.keys(KEYS).map((bind, i) => [bind, codes[i]])) as Keys : KEYS;
}

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

type Key = { code: string; repeat: boolean; target: object | null; preventDefault(): void };
const on: Record<string, (e: Key) => void> = {};
/** 초점이 가 있는 메뉴 단추 */
class Target {
  isShown: boolean;
  constructor(isShown: boolean) { this.isShown = isShown; }
  matches(names: string) { return names.includes('button'); }
  getClientRects() { return this.isShown ? [{}] : []; }
}
const area = { addEventListener() {}, querySelectorAll: () => [] } as unknown as HTMLElement;
Object.assign(globalThis, {
  matchMedia: () => ({ matches: false }), addEventListener: (type: string, listener: (e: Key) => void) => { on[type] = listener; },
  HTMLInputElement: class {}, HTMLButtonElement: class {}, HTMLElement: Target,
  document: { addEventListener() {}, documentElement: { classList: { toggle() {}, contains: () => false } } },
});
Object.defineProperty(globalThis, 'navigator', { value: {}, configurable: true });
const { Input } = await import('../src/ui/input.ts');
const { ACTIONS, ARROWS, KEYS, nameKey, parseKeys, rebind } = await import('../src/ui/keys.ts');
const press = (code: string, repeat = false, target: object | null = null) => on.keydown({ code, repeat, target, preventDefault() {} });
const lift = (code: string) => on.keyup({ code, repeat: false, target: null, preventDefault() {} });

test('메뉴를 옮긴 화살표는 떼기 전까지 페달이 되지 않는다', () => {
  const input = new Input(area, area);
  let isMenu = true;
  input.onAction = (action) => isMenu && (action === 'next' || action === 'previous');
  press('ArrowDown');
  isMenu = false;
  press('ArrowDown', true);
  assert.equal(input.read().brake, 0);
  lift('ArrowDown');
  press('ArrowDown');
  assert.equal(input.read().brake, 1);
  lift('ArrowDown');
  assert.equal(input.read().brake, 0);
});

test('Space는 달릴 때 손 브레이크이고, 보이는 단추에 초점이 있으면 그 단추를 누르게 둔다', () => {
  const input = new Input(area, area);
  press('Space');
  press('KeyW');
  assert.deepEqual(input.read(), { steer: 0, throttle: 1, brake: 0, handbrake: 1, isKey: false });
  lift('Space');
  assert.equal(input.read().handbrake, 0);
  press('Space', false, new Target(true));
  assert.equal(input.read().handbrake, 0, '메뉴의 단추');
  // 출발하면 단추는 숨지만 초점은 남아 있을 수 있어요.
  press('Space', false, new Target(false));
  assert.equal(input.read().handbrake, 1, '숨은 단추');
});

test('키를 바꾸면 새 키로 달리고 옛 키는 듣지 않는다. 방향키는 늘 듣는다', () => {
  const input = new Input(area, area), seen: string[] = [];
  input.onAction = (action) => { if (action !== 'view') return false; seen.push(action); return true; };
  input.keys = rebind(rebind(KEYS, 'hand', 'ShiftLeft')!, 'view', 'KeyX')!;
  for (const code of ['ShiftLeft', 'KeyW', 'KeyX', 'KeyC', 'Space']) press(code);
  assert.deepEqual([input.read().handbrake, input.read().throttle, seen], [1, 1, ['view']]);
  lift('ShiftLeft');
  assert.equal(input.read().handbrake, 0, '옛 키인 Space는 눌려 있어도 듣지 않아요');
  for (const [code, pedal] of Object.entries(ARROWS)) { press(code); assert.ok(input.read()[({ left: 'steer', right: 'steer', gas: 'throttle', brake: 'brake', hand: 'handbrake' } as const)[pedal]], code); lift(code); }
});

test('새 키를 기다리는 동안 누른 키는 게임에 가지 않고, Esc와 딴 데를 누른 것은 그만두기다', () => {
  const input = new Input(area, area), got: (string | null)[] = [];
  let acted = 0;
  input.onAction = () => { acted++; return true; };
  // 단추를 누르던 Enter가 떼어지지 않은 채 되풀이돼도 그것을 새 키로 받지 않아요.
  input.catchKey((code) => got.push(code));
  press('Enter', true);
  press('KeyR');
  input.catchKey((code) => got.push(code));
  press('Escape');
  input.catchKey((code) => got.push(code));
  input.catchKey(null);
  assert.deepEqual([got, acted, input.read().throttle], [['KeyR', null, null], 0, 0]);
  press('KeyR');
  assert.equal(acted, 1, '받은 뒤에는 다시 게임의 키예요');
});

test('쓰던 키로 바꾸면 둘이 맞바뀌고, 정해진 일이 있는 키와 방향키로는 못 바꾼다', () => {
  const swapped = rebind(KEYS, 'gas', 'KeyS')!;
  assert.deepEqual([swapped.gas, swapped.brake], ['KeyS', 'KeyW']);
  assert.deepEqual(rebind(KEYS, 'gas', KEYS.gas), KEYS);
  for (const code of [...Object.keys(ACTIONS), ...Object.keys(ARROWS), 'Tab', 'ControlLeft', 'F5', 'Backquote']) assert.equal(rebind(KEYS, 'hand', code), null, code);
  assert.deepEqual(parseKeys(swapped), swapped);
  for (const broken of [null, 3, {}, { ...KEYS, gas: 'KeyS' }, { ...KEYS, gas: 'Escape' }, { ...KEYS, gas: 7 }]) assert.deepEqual(parseKeys(broken), KEYS);
});

test('화면에 적힌 처음 키는 진짜 처음 키와 같고, 바꿀 수 있는 키마다 단추가 있다', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  for (const [, bind, text] of html.matchAll(/data-key="(\w+)">([^<]+)</g)) assert.equal(text, nameKey(KEYS[bind as keyof typeof KEYS]), bind);
  assert.deepEqual([...html.matchAll(/data-bind="(\w+)"/g)].map(([, bind]) => bind).sort(), Object.keys(KEYS).sort());
});

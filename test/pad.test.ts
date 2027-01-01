import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import type { Action, Input as InputType } from '../src/ui/input.ts';

const names = new Set<string>();
const effects: object[] = [];
const listeners = new Map<string, (e: object) => void>();
let resets = 0;
const buildPad = () => ({
  connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })),
  vibrationActuator: { playEffect: async (_: string, effect: object) => { effects.push(effect); }, reset: async () => { resets++; } } as object | undefined,
});
let pad = buildPad();
const area = { addEventListener() {}, querySelectorAll: () => [] } as unknown as HTMLElement;
Object.assign(globalThis, {
  matchMedia: () => ({ matches: false }), HTMLInputElement: class {},
  addEventListener: (type: string, listener: (e: object) => void) => { listeners.set(type, listener); },
  document: { addEventListener() {}, documentElement: { classList: { toggle: (name: string, isOn: boolean) => { if (isOn) names.add(name); else names.delete(name); }, contains: (name: string) => names.has(name) } } },
});
Object.defineProperty(globalThis, 'navigator', { value: { getGamepads: () => [pad] }, configurable: true });
const { Input } = await import('../src/ui/input.ts');

let input: InputType, seen: Action[], isMenu: boolean;
beforeEach(() => {
  pad = buildPad(); names.clear(); effects.length = resets = 0; seen = []; isMenu = false;
  input = new Input(area, area);
  input.onAction = (action) => { seen.push(action); return !(isMenu && action === 'pause'); };
});
const push = (x: number, y: number) => { pad.axes[0] = x; pad.axes[1] = y; input.pollPad(); };

test('스틱을 한 번 밀면 한 칸만 가고, 살짝 떨려도 두 칸을 가지 않는다', () => {
  for (const y of [0.3, 0.6, 0.9, 1, 0.6, 0.7, 0.5, 0.8, 0]) push(0, y);
  assert.deepEqual(seen, ['next']);
  push(0, -1); push(0, 0); push(-1, 0.2); push(0, 0); push(1, 0);
  assert.deepEqual(seen, ['next', 'previous', 'less', 'more']);
  assert.ok(names.has('pad'));
  // 비스듬히 밀면 더 많이 민 쪽만 따라요.
  push(0, 0); push(0.8, 0.9);
  assert.deepEqual(seen.slice(4), ['next']);
});

test('Start는 달릴 때는 멈춤이고, 멈출 것이 없는 화면에서는 A와 같다', () => {
  const tap = () => { pad.buttons[9].pressed = true; input.pollPad(); input.pollPad(); pad.buttons[9].pressed = false; input.pollPad(); };
  tap();
  assert.deepEqual(seen, ['pause']);
  isMenu = true;
  tap();
  assert.deepEqual(seen, ['pause', 'pause', 'confirm']);
});

test('떨림은 마지막으로 쓴 것이 패드일 때만, 띄엄띄엄 부탁하고, 그치면 한 번만 끈다', () => {
  input.rumble({ heavy: 1, light: 1 }, 0);
  assert.equal(effects.length, 0);
  push(0, 1);
  for (let now = 0; now < 1000; now += 5) input.rumble({ heavy: 0.5, light: 0.2 }, now);
  assert.equal(effects.length, 20);
  assert.deepEqual(effects[0], { duration: 120, strongMagnitude: 0.5, weakMagnitude: 0.2 });
  for (let now = 1000; now < 1100; now += 5) input.rumble({ heavy: 0, light: 0 }, now);
  assert.deepEqual([effects.length, resets], [20, 1]);
  pad.vibrationActuator = undefined;
  input.rumble({ heavy: 1, light: 1 }, 2000);
});

test('둘러보던 패드의 연결이 끊기면 다시 앞을 본다', () => {
  pad.axes[2] = 1;
  input.pollPad();
  assert.ok(input.glance.x < -1);
  pad.connected = false;
  input.pollPad();
  assert.deepEqual({ ...input.glance }, { x: 0, y: 0 });
});

test('놓아도 쏠려 있는 스틱이 키로 꺾는 것을 덮지 않는다', () => {
  push(0.15, 0);
  assert.ok(input.read().steer > 0);
  listeners.get('keydown')!({ code: 'ArrowLeft', preventDefault() {} });
  assert.equal(input.read().steer, -1);
  listeners.get('keyup')!({ code: 'ArrowLeft' });
  assert.ok(input.read().steer > 0);
});

test('RB는 손 브레이크이고, 다른 페달과 함께 눌린다', () => {
  Object.assign(pad.buttons[7], { pressed: true, value: 0.6 });
  Object.assign(pad.buttons[5], { pressed: true, value: 1 });
  assert.deepEqual(input.read(), { steer: 0, throttle: 0.6, brake: 0, handbrake: 1, isKey: false });
});

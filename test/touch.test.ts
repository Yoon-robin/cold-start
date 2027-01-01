import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import type { Input as InputType } from '../src/ui/input.ts';

/** 페달이 숨으면 브라우저가 자리를 모두 0으로 알려 줘요. */
let isShown = true;
const heard = new Map<string, (e: object) => void>();
const buildButton = (pedal: string, left: number) => ({
  dataset: { pedal }, classList: { toggle() {} }, getBoundingClientRect: () => (isShown ? { left, width: 80 } : { left: 0, width: 0 }),
});
const buildSide = (...buttons: object[]) => {
  const side = { buttons, classList: { add() {} }, style: { setProperty() {} }, querySelectorAll: () => buttons, contains: (e: object) => buttons.includes(e), getClientRects: () => (isShown ? [{}] : []) };
  return side;
};
const [left, right, brake, gas] = [buildButton('left', 10), buildButton('right', 100), buildButton('brake', 210), buildButton('gas', 300)];
const sides = [buildSide(left, right), buildSide(brake, gas)];
const area = { addEventListener() {}, querySelectorAll: () => sides } as unknown as HTMLElement;
Object.assign(globalThis, {
  matchMedia: () => ({ matches: false }), addEventListener: (type: string, listener: (e: object) => void) => { const before = heard.get(type); heard.set(type, before ? (e) => { before(e); listener(e); } : listener); },
  document: { addEventListener() {}, documentElement: { classList: { toggle() {}, contains: () => false } } },
});
Object.defineProperty(globalThis, 'navigator', { value: { getGamepads: () => [] }, configurable: true });
const { bindTaps, Input } = await import('../src/ui/input.ts');

let input: InputType;
beforeEach(() => { isShown = true; heard.clear(); input = new Input(area, { addEventListener() {} } as unknown as HTMLElement); });
const finger = (identifier: number, target: object, clientX: number) => ({ identifier, target, clientX });
const touch = (...touches: object[]) => heard.get('touchmove')!({ touches });

test('누르던 손가락은 결과 화면을 건너 다시 출발해도 같은 페달을 누른다', () => {
  const [onGas, onRight] = [finger(1, gas, 340), finger(2, right, 140)];
  touch(onGas, onRight);
  assert.deepEqual(input.read(), { steer: 1, throttle: 1, brake: 0, handbrake: 0, isKey: true });
  isShown = false;
  touch(onRight, onGas);
  assert.deepEqual(input.read(), { steer: 1, throttle: 1, brake: 0, handbrake: 0, isKey: true });
  touch(onGas);
  isShown = true;
  assert.deepEqual(input.read(), { steer: 0, throttle: 1, brake: 0, handbrake: 0, isKey: false });
  touch();
  assert.deepEqual(input.read(), { steer: 0, throttle: 0, brake: 0, handbrake: 0, isKey: false });
});

test('핸들 단추는 누르면 끝까지 꺾이고, 민 만큼 풀리다가 옆 단추에 닿으면 반대로 끝까지 꺾인다', () => {
  const at = (x: number, pressed = 50) => { touch(); touch(finger(3, left, pressed)); touch(finger(3, left, x)); return Number(input.read().steer.toFixed(2)); };
  assert.equal(at(50), -1);
  assert.deepEqual([at(56), at(20)], [-1, -1], '누르다 흔들리거나 바깥으로 밀어도 그대로');
  assert.ok(at(78) > -0.6 && at(78) < -0.4, String(at(78)));
  assert.equal(at(99), 0, '가운데');
  assert.deepEqual([at(140), at(300)], [1, 1], '옆 단추 자리부터 끝까지');
  // 바깥으로 많이 나갔어도 되밀면 바로 풀려요.
  touch(); touch(finger(3, left, 50)); touch(finger(3, left, 0)); touch(finger(3, left, 30));
  assert.ok(input.read().steer > -0.8);
  touch();
  assert.equal(input.read().steer, 0);
});

test('뗀 신호가 빠진 뒤 같은 번호로 새로 대도 누른 쪽으로 끝까지 꺾인다', () => {
  touch(finger(0, left, 50)); touch(finger(0, left, 95));
  const again = finger(0, right, 140);
  heard.get('touchstart')!({ touches: [again], changedTouches: [again] });
  assert.equal(input.read().steer, 1);
  const back = finger(0, left, 50);
  heard.get('touchstart')!({ touches: [back], changedTouches: [back] });
  assert.equal(input.read().steer, -1);
});

test('핸들 단추를 어디를 눌러도 가까운 쪽으로 끝까지 꺾이고, 두 엄지로 둘 다 누르면 곧게 간다', () => {
  const press = (x: number) => { touch(); touch(finger(4, left, x)); return input.read().steer; };
  assert.deepEqual([press(5), press(94), press(96), press(200)], [-1, -1, 1, 1]);
  touch(); touch(finger(4, left, 50), finger(5, right, 140));
  assert.equal(input.read().steer, 0);
});

test('판이 뜨자마자 닿은 손가락은 단추를 누르지 않고, 조금 뒤나 키보드는 누른다', () => {
  const on = new Map<string, (e: object) => void>();
  let now = 0, shownAt = 0, clicks = 0;
  performance.now = () => now;
  bindTaps({ addEventListener: (type: string, listener: (e: object) => void) => on.set(type, listener) } as unknown as HTMLElement, () => shownAt);
  /** 브라우저가 보내는 차례대로: 손가락이 하나면 클릭이 오고, 둘째 손가락이면 안 와요. */
  const tap = (at: number, isPrimary: boolean, pointerType = 'touch') => {
    let isStopped = false; clicks = 0; now = at;
    on.get('pointerdown')!({ pointerType }); now += 90;
    on.get('pointerup')!({ isPrimary, target: { closest: () => ({ click: () => { clicks++; } }) } });
    if (isPrimary) { on.get('click')!({ detail: 1, stopPropagation: () => { isStopped = true; } }); if (!isStopped) clicks++; }
    return clicks;
  };
  shownAt = 1000;
  assert.deepEqual([tap(1100, true), tap(1550, true), tap(1100, false)], [0, 0, 0]);
  assert.deepEqual([tap(1550, true), tap(1850, true), tap(1950, false), tap(1100, true, 'mouse')], [0, 0, 0, 1], '쉬지 않고 이어서 두드린 것');
  assert.deepEqual([tap(2450, true), tap(2460, false)], [1, 1], '손을 뗐다가 보고 누른 것');
  shownAt = 5000;
  assert.deepEqual([5200, 5500, 5800, 6100, 6400, 6700].map((at) => tap(at, true)), [0, 0, 0, 0, 0, 1], '끝없이 막지는 않아요');
  shownAt = 9000;
  assert.deepEqual([tap(9650, true), tap(9700, false)], [1, 1], '박을 때 두드리지 않던 사람은 기다리지 않아요');
  shownAt = 1000;
  tap(1100, true);
  let isStopped = false;
  on.get('click')!({ detail: 0, stopPropagation: () => { isStopped = true; } });
  assert.ok(!isStopped);
});

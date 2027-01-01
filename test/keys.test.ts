import assert from 'node:assert/strict';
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

import assert from 'node:assert/strict';
import { test } from 'node:test';

type Key = { code: string; repeat: boolean; target: null; preventDefault(): void };
const on: Record<string, (e: Key) => void> = {};
const area = { addEventListener() {}, querySelectorAll: () => [] } as unknown as HTMLElement;
Object.assign(globalThis, {
  matchMedia: () => ({ matches: false }), addEventListener: (type: string, listener: (e: Key) => void) => { on[type] = listener; },
  HTMLInputElement: class {}, HTMLButtonElement: class {},
  document: { addEventListener() {}, documentElement: { classList: { toggle() {}, contains: () => false } } },
});
Object.defineProperty(globalThis, 'navigator', { value: {}, configurable: true });
const { Input } = await import('../src/ui/input.ts');
const press = (code: string, repeat = false) => on.keydown({ code, repeat, target: null, preventDefault() {} });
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

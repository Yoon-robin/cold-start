import assert from 'node:assert/strict';
import { test } from 'node:test';
import { gripAt } from '../src/view/hands.ts';

test('핸들이 어디에 있든 한 손은 테를 쥐고 똑같이 돌아요', () => {
  const step = 0.01;
  for (let spin = -2.6; spin < 2.6; spin += step) {
    const isHeld = [true, false].some((isRight) => {
      const a = gripAt(spin, isRight), b = gripAt(spin + step, isRight);
      return a.loose === 0 && b.loose === 0 && Math.abs(b.turn - a.turn - step) < 1e-9;
    });
    assert.ok(isHeld, `핸들 ${spin.toFixed(2)} rad에서 두 손이 다 미끄러져요`);
  }
});

test('두 손은 자리를 건너뛰지 않고, 좌우가 거울처럼 같아요', () => {
  for (let spin = -2.6; spin < 2.6; spin += 0.01) {
    const a = gripAt(spin, true), b = gripAt(spin + 0.01, true), mirrored = gripAt(-spin, false);
    assert.ok(Math.abs(b.turn - a.turn) < 0.0101);
    assert.ok(Math.abs(a.turn + mirrored.turn) < 1e-9 && a.loose === mirrored.loose);
  }
});

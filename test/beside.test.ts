import assert from 'node:assert/strict';
import { test } from 'node:test';
import { lookBeside } from '../src/sim/beside.ts';
import { Course } from '../src/sim/drive.ts';
import { placeAt } from './place.ts';

test('가까운 터널 벽은 차가 어느 쪽을 보든 그 벽이 있는 쪽 창에서 들린다', () => {
  // 오른쪽 벽에 붙어 서요.
  const ahead = lookBeside(placeAt(new Course(42), 1004, 3, 20, 'free')), back = lookBeside(placeAt(new Course(42), 1004, 3, 20, 'free', Math.PI));
  assert.ok(ahead.right.near > ahead.left.near * 5);
  assert.ok(back.left.near > back.right.near * 5);
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Road } from '../src/sim/road.ts';
import { project, tint, windowOf } from '../src/ui/minimap.ts';

test('차가 돌아도 화살표는 높이 68%에 있고 오른쪽 굽이는 오른쪽에 있어요', () => {
  const car = { x: 30, z: -10, psi: Math.PI / 2 };
  const point = project(car);
  assert.deepEqual(point(car), [100, 136]);
  const [x, y] = point({ x: 90, z: 10 })!;
  assert.ok(x > 100 && y < 136);
  assert.deepEqual(point({ x: 90, z: -10 }), [100, y]);
});

test('거리에 비례해 줄고 원 밖은 버려요', () => {
  const point = project({ x: 0, z: 0, psi: 0 });
  assert.deepEqual(point({ x: 0, z: -130 }), [100, 68]);
  assert.deepEqual(point({ x: 0, z: -260 }), [100, 0]);
  assert.equal(point({ x: 0, z: -261 }), null);
  assert.equal(point({ x: 185, z: 0 }), null);
  assert.ok(point({ x: 0, z: 60 })![1] > 136);
});

test('급한 굽이일수록 주황빛이 짙어요', () => {
  assert.deepEqual([0, 2, 3, 4, 5, 6].map(tint), ['lamp', 'lamp', 'amber', 'amber', 'snow', 'snow']);
});

test('뒤 60 m부터 앞 260 m까지만 쓰고 정상이나 만든 길 끝을 넘지 않아요', () => {
  const road = new Road(1234);
  road.extend(500);
  const { end, samples } = road;
  const [first, last] = windowOf(road, 100, Infinity);
  assert.equal(samples[first].s, 40);
  assert.equal(samples[last].s, 360);
  assert.equal(samples[windowOf(road, 100, 300)[1]].s, 300);
  assert.equal(windowOf(road, end, Infinity)[1], samples.length - 1);
  assert.equal(windowOf(road, -50, Infinity)[0], 0);
  assert.equal(road.end, end);
});

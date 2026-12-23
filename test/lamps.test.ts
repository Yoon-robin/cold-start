import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Road } from '../src/sim/road.ts';
import { findLamps } from '../src/view/roadside.ts';

test('가로등의 갓은 언제나 길 쪽을 비추고, 가까운 등부터 고른다', () => {
  let seen = 0;
  for (const seed of [7, 1234, 5521, 261223]) {
    const road = new Road(seed);
    road.extend(3200);
    for (let s = 0; s < 3000; s += 40) {
      const lamps = findLamps(road, s, 4, []);
      assert.ok(lamps.every((lamp, i) => !i || lamps[i - 1].d <= lamp.d));
      for (const { at, yaw } of lamps) {
        if (yaw === undefined) continue;
        const near = road.samples.filter((p) => Math.abs(p.s - s) < 90).map((p) => ({ x: p.x, z: p.z, far: Math.hypot(p.x - at.x, p.z - at.z) }));
        const middle = near.reduce((a, b) => (b.far < a.far ? b : a));
        assert.ok(Math.cos(yaw) * (middle.x - at.x) + Math.sin(yaw) * (middle.z - at.z) > 0.9 * middle.far && middle.far > 3, `${seed}: ${s} m`);
        seen++;
      }
    }
  }
  assert.ok(seen > 100);
});

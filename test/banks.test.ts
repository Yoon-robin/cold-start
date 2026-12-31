import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Road } from '../src/sim/road.ts';
import { banks } from '../src/view/banks.ts';
import { Batch } from '../src/view/fixtures.ts';
import { LENGTH } from '../src/view/roadbed.ts';

test('길가의 바위와 풀은 차가 다니는 폭 밖에 있고, 그 안의 눈덩이는 바퀴 높이보다 낮다', () => {
  let rocks = 0, clods = 0;
  for (const seed of [1234, 90210, 77]) {
    const road = new Road(seed), batch = new Batch();
    road.extend(2400);
    for (let from = 0; from < 1920; from += LENGTH) {
      const job = banks(batch, road, from);
      let step = job.next();
      while (!step.done) step = job.next();
      const at = step.value?.getAttribute('position'), uv = step.value?.getAttribute('uv');
      const start = road.at(from);
      let index = road.locate(start.x, start.z, road.samples.findIndex((p) => p.s >= from)).index;
      for (let i = 0; at && uv && i < at.count; i++) {
        const x = at.getX(i), z = at.getZ(i), spot = road.locate(x, z, index);
        index = spot.index;
        const lat = Math.abs(spot.lat), up = at.getY(i) - road.height(x, z, spot);
        // 고드름은 uv의 y가 -2예요.
        if (uv.getX(i) === 1 || uv.getY(i) === -2) { rocks++; assert.ok(lat > 7.3, `길 ${seed} ${spot.s.toFixed(0)} m: 바위가 ${lat.toFixed(2)} m에`); }
        else if (lat < 7.3) { clods++; assert.ok(up < 0.25, `길 ${seed} ${spot.s.toFixed(0)} m, 옆으로 ${lat.toFixed(2)} m: 높이 ${up.toFixed(2)} m`); }
      }
    }
  }
  assert.ok(rocks > 1000 && clods > 10_000, `바위 ${rocks}, 눈덩이 ${clods}`);
});

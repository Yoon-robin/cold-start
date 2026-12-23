import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CAR } from '../src/sim/car.ts';
import { findRest, POST_LAT, Road } from '../src/sim/road.ts';

test('지난번에 멈춘 내 차는 터널과 달리는 자리를 피해, 멈춘 곳 가까이에 선다', () => {
  let moved = 0;
  for (let seed = 1; seed <= 12; seed++) {
    const road = new Road(seed * 7919);
    for (let distance = 12; distance < 7000; distance += 97) {
      const { s, lat } = findRest(road, distance);
      for (const end of [-CAR.halfLength, CAR.halfLength]) assert.equal(road.at(s + end).tunnel, 0, `${seed}: ${distance} m`);
      assert.ok(Math.abs(lat) - CAR.halfWidth > POST_LAT, '반사 봉 바깥');
      assert.notEqual(Math.sign(lat), road.at(s).rail, '난간 반대쪽');
      assert.ok(s <= distance);
      if (s === distance) continue;
      moved++;
      // 옮겼다면 바로 앞이 터널이에요.
      assert.ok(road.at(s + 8).tunnel > 0, `${seed}: ${distance} → ${s} m`);
    }
  }
  assert.ok(moved > 20);
});

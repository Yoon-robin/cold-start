import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Vector3 } from 'three';
import { Road } from '../src/sim/road.ts';
import { batches } from '../src/view/fixtures.ts';
import { verge } from '../src/view/verge.ts';

const POLE = 0.193, WIRE = 0x25252a;

/** 길가를 세우면서 전봇대와 전선만 적어 둬요. */
function walk(seed: number, to: number) {
  const road = new Road(seed), parts = batches(), { metal } = parts, { rod, quad } = metal, poles: [Vector3, Vector3][] = [], wires: Vector3[] = [];
  road.extend(to + 200);
  metal.rod = (...args) => { if (args[2] === POLE) poles.push([args[0].clone(), args[1].clone()]); return rod.apply(metal, args); };
  metal.quad = (...args) => { if (args[4] === WIRE) wires.push(args[0].clone(), args[1].clone()); return quad.apply(metal, args); };
  verge(parts, road, 0, to);
  return { road, poles, wires };
}

test('전봇대는 저마다 1~2도씩 다르게 기울고, 넘어질 만큼은 기울지 않는다', () => {
  const leans = [1234, 90210, 77].flatMap((seed) => walk(seed, 2400).poles.map(([foot, top]) => Math.atan2(Math.hypot(top.x - foot.x, top.z - foot.z), top.y - foot.y) * 180 / Math.PI));
  const mean = leans.reduce((sum, a) => sum + a, 0) / leans.length;
  assert.ok(leans.length > 100 && mean > 0.8 && mean < 2.5, `${leans.length}개, 평균 ${mean.toFixed(2)}도`);
  assert.ok(Math.max(...leans) < 9, `${Math.max(...leans).toFixed(1)}도`);
  assert.ok(new Set(leans.map((a) => a.toFixed(1))).size > 15);
});

test('전선은 칸마다 다르게 처져도 길 위에서는 차보다 훨씬 높다', () => {
  let over = 0;
  for (const seed of [1234, 90210, 77]) {
    const { road, wires } = walk(seed, 2400);
    let index = 0;
    for (const at of wires) {
      const spot = road.locate(at.x, at.z, index);
      index = spot.index;
      if (Math.abs(spot.lat) > 7.3) continue;
      over++;
      const up = at.y - road.height(at.x, at.z, spot);
      assert.ok(up > 4.5, `길 ${seed} ${spot.s.toFixed(0)} m: ${up.toFixed(2)} m`);
    }
  }
  assert.ok(over > 20, `${over}`);
});

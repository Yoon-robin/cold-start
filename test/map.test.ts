import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Road } from '../src/sim/road.ts';
import type { Bend } from '../src/sim/trace.ts';
import { drawMap } from '../src/ui/map.ts';

test('어느 길이든 지도에서 출발은 왼쪽, 정상은 같은 높이의 오른쪽에 온다', () => {
  for (const seed of [1, 7, 42, 261222, 999983, 31337]) {
    const svg = drawMap(new Road(seed));
    const [, x, y] = /class="from" cx="([\d.]+)" cy="([\d.]+)"/.exec(svg)!.map(Number), [, left, foot] = /class="top" d="M([\d.]+) ([\d.]+)L/.exec(svg)!.map(Number);
    assert.ok(left - x > 200 && Math.abs(foot - 5 - y) < 0.2, `${seed}: 출발 ${x} ${y}, 정상 ${left} ${foot}`);
  }
});

test('벌고 잃은 굽이만 저마다의 색으로 칠하고, 거의 같은 굽이는 칠하지 않는다', () => {
  const bend = (from: number, gap: number): Bend => ({ note: { kind: 'corner', s: from, end: from + 60, side: 1, grade: 3, isLong: false }, from, to: from + 100, gap });
  const svg = drawMap(new Road(42), { distance: 900, bends: [bend(100, 0.8), bend(300, -0.8), bend(500, 0.05)] });
  assert.deepEqual([...svg.matchAll(/class="(ran|lost|won)"/g)].map((m) => m[1]), ['ran', 'lost', 'won']);
});

test('멈춤 창의 길 그림에는 지금 자리만 점으로 찍는다', () => {
  const road = new Road(42), spot = (distance: number) => Number(/class="here" transform="translate\(([\d.]+)/.exec(drawMap(road, { distance, isHere: true }))?.[1]);
  assert.ok(spot(0) < spot(900) && spot(900) < spot(2900));
  assert.ok(!/class="(here|ran)"/.test(drawMap(road)));
});

test('정상에 못 닿은 판만 멈춘 자리를 그린다', () => {
  const road = new Road(42), stop = (distance: number, isStopped: boolean) => /class="stop" transform="translate\(([\d.]+)/.exec(drawMap(road, { distance, bends: [], isStopped }))?.[1];
  assert.equal(stop(900, false), undefined);
  assert.ok(Number(stop(300, true)) < Number(stop(2600, true)));
});

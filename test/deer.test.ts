import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CAR } from '../src/sim/car.ts';
import { DEER, deerAt, deerInSight, isFleeing, SCARE } from '../src/sim/deer.ts';
import { Course, SPRINT } from '../src/sim/drive.ts';
import { CELL } from '../src/sim/forest.ts';
import { YARD } from '../src/sim/road.ts';
import { stopInSight } from '../src/sim/stops.ts';

const courses = Array.from({ length: 40 }, (_, i) => new Course(i * 41 + 3));
const all = courses.flatMap((course) => [0, 1, 2, 3].map((n) => ({ course, deer: deerAt(course.road, course.forest, n) })));
const found = all.flatMap(({ course, deer }) => (deer ? [{ course, deer }] : []));

test('정상까지 가는 동안 거의 언제나 고라니를 만나요', () => {
  const met = courses.filter(({ road, forest }) => [0, 1].some((n) => (deerAt(road, forest, n)?.s ?? Infinity) < SPRINT - 100));
  assert.ok(met.length > courses.length * 0.9, `${met.length}개 길에서만 만나요`);
});

test('고라니는 터널, 불 켜진 자리, 정상 휴게소를 비켜 서고, 달아나는 길에 난간과 나무가 없어요', () => {
  for (const { course: { road, forest }, deer } of found) {
    const at = `길 ${road.seed}의 ${deer.s} m`, dx = Math.sin(deer.psi), dz = -Math.cos(deer.psi);
    assert.ok(deer.s < YARD.from - 60 || deer.s > YARD.to + 60, at);
    const stop = stopInSight(road, forest, deer.s);
    assert.ok(!stop || Math.abs(stop.s - deer.s) > 60, at);
    for (let d = 0; d < 14; d += 2) { const p = road.at(deer.s + d); assert.ok(!p.tunnel && p.rail !== -deer.side, at); }
    // 길을 건너서 반대쪽 숲에 닿아요.
    const end = road.locate(deer.x + dx * DEER.run, deer.z + dz * DEER.run, Math.round((deer.s + 80) / 2));
    assert.ok(end.lat * -deer.side > 10, `${at}: ${end.lat}`);
    for (let d = 0; d < DEER.run; d++) {
      const x = deer.x + dx * d, z = deer.z + dz * d;
      for (const tree of forest.cell(Math.floor(x / CELL), Math.floor(z / CELL))) assert.ok(Math.hypot(tree.x - x, tree.z - z) > 0.5 + tree.radius, at);
    }
  }
});

/** 고라니가 뛰기 시작한 뒤 v(m/s)로 달려온 차의 앞머리가 닿을 때, 길을 건너는 고라니가 길 가운데에서 떨어진 거리(m) */
function clearance(gap: number, v: number, turn: number): number {
  const time = (gap - CAR.front) / v, ran = Math.max(0, time - SCARE.crouch) * SCARE.speed;
  return ran * Math.cos(turn) - DEER.lat;
}

test('차가 닿기 전에 길을 다 건너요', () => {
  let count = 0;
  for (let v = 2; v <= 45; v += 0.5) for (let gap = 1; gap < 100; gap += 0.5) {
    if (!isFleeing(gap, v, [])) continue;
    count++;
    assert.ok(clearance(gap, v, 0.6) > 3.4, `${v} m/s, ${gap} m`);
  }
  assert.ok(count > 100);
});

test('빠르든 느리든 차가 다가오면 한 번은 뛰고, 멀리서는 가만히 있어요', () => {
  for (const v of [1, 5, 12, 20, 30, 42]) {
    let gap = 150, when = null;
    while (gap > 0 && when === null) { if (isFleeing(gap, v, [])) when = gap; gap -= v / 60; }
    assert.ok(when !== null && when < Math.max(SCARE.near, v * SCARE.time) && when > 8, `${v} m/s: ${when}`);
  }
});

test('앞차가 지나는 중이거나 이미 늦었으면 건너지 않고, 차가 지나간 뒤에 달아나요', () => {
  assert.equal(isFleeing(32, 20, []), true);
  assert.equal(isFleeing(32, 20, [-10]), false);
  assert.equal(isFleeing(32, 20, [2]), false);
  assert.equal(isFleeing(32, 20, [8, 60]), true);
  assert.equal(isFleeing(15, 20, []), false);
  assert.equal(isFleeing(-2, 20, []), false);
  assert.equal(isFleeing(-5, 20, []), true);
});

test('다가가는 동안에도 막 지나친 뒤에도 고라니가 사라지지 않고, 길이 같으면 자리도 같아요', () => {
  for (const { course: { road, forest }, deer } of found) for (let d = -190; d < 50; d += 10) assert.equal(deerInSight(road, forest, deer.s + d), deer, `길 ${road.seed}의 ${deer.s} m, ${d} m`);
  const again = new Course(courses[0].code);
  assert.deepEqual([2, 0, 1].map((n) => deerAt(again.road, again.forest, n)), [2, 0, 1].map((n) => deerAt(courses[0].road, courses[0].forest, n)));
});

test('고라니를 찾아도 숲이 달라지지 않아요', () => {
  for (let code = 1; code < 60; code += 4) {
    const early = new Course(code), whole = new Course(code);
    whole.road.extend(6000);
    const near = [0, 1].flatMap((n) => deerAt(early.road, early.forest, n) ?? []);
    early.road.extend(6000);
    for (const { s } of near) for (let at = s - 60; at < s + 60; at += 16) {
      const p = whole.road.at(at), ix = Math.floor(p.x / CELL), iz = Math.floor(p.z / CELL);
      for (let i = ix - 1; i <= ix + 1; i++) for (let j = iz - 1; j <= iz + 1; j++) assert.deepEqual(early.forest.cell(i, j), whole.forest.cell(i, j), `길 ${code}의 ${at} m`);
    }
  }
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Course, SPRINT } from '../src/sim/drive.ts';
import { CELL } from '../src/sim/forest.ts';
import { RAIL_LAT } from '../src/sim/road.ts';
import { STOP, STOP_POSTS, stopAt, stopInSight } from '../src/sim/stops.ts';
import { placeAt } from './place.ts';

const courses = Array.from({ length: 40 }, (_, i) => new Course(i * 41 + 3));
const all = courses.flatMap((course) => [0, 1, 2, 3, 4].map((n) => ({ course, stop: stopAt(course.road, course.forest, n) })));
const found = all.flatMap(({ course, stop }) => (stop ? [{ course, stop }] : []));

test('불 켜진 자리는 1 km마다 거의 있고, 정상까지 가는 동안 하나는 만나요', () => {
  assert.ok(found.length > all.length * 0.7, `${all.length}곳 가운데 ${found.length}곳뿐이에요`);
  const met = courses.filter(({ road, forest }) => [0, 1, 2].some((n) => stopAt(road, forest, n)));
  assert.ok(met.length > courses.length * 0.95, `${met.length}개 길에서만 만나요`);
  assert.deepEqual(new Set(found.map(({ stop }) => stop.kind)), new Set(['bus', 'plough']));
});

test('불 켜진 자리는 터널, 난간, 나무와 겹치지 않고 정상 휴게소와 떨어져 있어요', () => {
  for (const { course: { road, forest }, stop } of found) {
    assert.ok(Math.abs(stop.s - SPRINT) > 40);
    const p = road.at(stop.s), lat = stop.side * STOP_POSTS.lat, x = p.x + Math.cos(p.psi) * lat, z = p.z + Math.sin(p.psi) * lat;
    assert.equal(p.tunnel, 0);
    assert.notEqual(p.rail, stop.side);
    const ix = Math.floor(x / CELL), iz = Math.floor(z / CELL);
    for (let i = ix - 1; i <= ix + 1; i++) for (let j = iz - 1; j <= iz + 1; j++) for (const tree of forest.cell(i, j)) assert.ok(Math.hypot(tree.x - x, tree.z - z) > 1.3);
  }
});

test('길 위의 차는 스치지 않고, 길 밖으로 들이받으면 무엇에 부딪혔는지 남아요', () => {
  for (const { course, stop } of found.slice(0, 12)) {
    const beside = placeAt(course, stop.s, stop.side * RAIL_LAT, 10, 'free');
    beside.step({ steer: 0, throttle: 0, brake: 0 }, 1 / 60);
    assert.ok(!beside.impacts.some(({ what }) => what === stop.kind));
    const into = placeAt(course, stop.s - 1, stop.side * (STOP_POSTS.lat - 2.5), 14, 'free', stop.side * Math.PI / 2);
    for (let i = 0; i < 40 && !into.outcome; i++) into.step({ steer: 0, throttle: 0, brake: 0 }, 1 / 60);
    assert.deepEqual(into.outcome, { kind: 'crash', cause: stop.kind }, `길 ${course.code}의 ${stop.s} m`);
  }
});

test('다가가는 동안에도 막 지나친 뒤에도 자리가 사라지지 않아요', () => {
  for (const { course: { road, forest }, stop } of found) for (let d = -200; d < 50; d += 10) assert.equal(stopInSight(road, forest, stop.s + d), stop, `길 ${road.seed}의 ${stop.s} m, ${d} m`);
});

test('같은 길이면 늘 같은 자리예요', () => {
  const again = new Course(courses[0].code);
  assert.deepEqual([3, 1, 0].map((n) => stopAt(again.road, again.forest, n)), [3, 1, 0].map((n) => stopAt(courses[0].road, courses[0].forest, n)));
  assert.equal(stopAt(again.road, again.forest, -1), null);
  assert.equal(STOP.every, 1000);
});

test('자리를 찾아도 숲이 달라지지 않아요', () => {
  for (let code = 1; code < 60; code += 2) {
    const early = new Course(code), whole = new Course(code);
    whole.road.extend(6000);
    const near = [0, 1, 2].map((n) => stopAt(early.road, early.forest, n));
    early.road.extend(6000);
    for (const [n, stop] of near.entries()) for (let s = stop ? stop.s - 60 : n * STOP.every + 700; s < (stop ? stop.s + 60 : (n + 1) * STOP.every); s += 16) {
      const p = whole.road.at(s), ix = Math.floor(p.x / CELL), iz = Math.floor(p.z / CELL);
      for (let i = ix - 1; i <= ix + 1; i++) for (let j = iz - 1; j <= iz + 1; j++) assert.deepEqual(early.forest.cell(i, j), whole.forest.cell(i, j), `길 ${code}의 ${s} m`);
    }
  }
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Course, Drive, SPRINT } from '../src/sim/drive.ts';
import { CELL } from '../src/sim/forest.ts';
import { POST_GAP, POST_LAT, START, STEP, YARD } from '../src/sim/road.ts';

const courses = Array.from({ length: 60 }, (_, i) => new Course(i * 37 + 1));

test('정상 휴게소의 빈터는 결승선 뒤에서만 땅을 깎아요', () => {
  assert.ok(YARD.from - YARD.blend > SPRINT);
  for (const { road } of courses) for (let s = 2700; s <= SPRINT; s += 20) for (let lat = -30; lat <= 30; lat += 5) assert.equal(road.inYard(s, lat), 0);
});

test('빈터는 길 높이로 고르고, 다른 길이나 터널과 겹치지 않아요', () => {
  const found = courses.filter(({ road }) => road.yard);
  assert.ok(found.length > courses.length * 0.75, `${found.length}곳뿐이에요`);
  for (const { road } of found) {
    const { from, to, side } = road.yard!;
    for (let s = from; s <= to; s += 4) {
      const p = road.at(s);
      assert.equal(p.tunnel, 0);
      assert.notEqual(p.rail, side, '난간이 빈터를 막아요');
      for (let lat = 8; lat <= YARD.deep - 2; lat += 3) {
        const x = p.x + Math.cos(p.psi) * lat * side, z = p.z + Math.sin(p.psi) * lat * side, ground = road.survey(x, z);
        assert.ok(ground.gap > lat - 1.5, `길 ${road.seed}: ${s} m의 빈터 ${lat} m 안에 길이 지나가요`);
        assert.ok(Math.abs(ground.y - p.y) < 0.8, `길 ${road.seed}: ${s} m의 빈터 ${lat} m가 ${(ground.y - p.y).toFixed(2)} m 어긋나요`);
      }
    }
  }
});

test('빈터에는 나무가 없어요', () => {
  for (const { road, forest } of courses) {
    if (!road.yard) continue;
    const { from, to, side } = road.yard, p = road.at((from + to) / 2);
    const x = p.x + Math.cos(p.psi) * 14 * side, z = p.z + Math.sin(p.psi) * 14 * side, ix = Math.floor(x / CELL), iz = Math.floor(z / CELL);
    for (let i = ix - 1; i <= ix + 1; i++) for (let j = iz - 1; j <= iz + 1; j++) for (const tree of forest.cell(i, j)) assert.ok(Math.hypot(tree.x - x, tree.z - z) > 6);
  }
});

test('빈터로 들어간 차는 휴게소 건물을 뚫고 지나가지 않아요', () => {
  const course = courses.find(({ road }) => road.yard)!, { from, to, side } = course.road.yard!, s = from + Math.round((to - from) / 4) * 2, p = course.road.at(s);
  const drive = new Drive('free', course, s);
  drive.started = true;
  const put = (lat: number) => {
    drive.car.x = p.x + Math.cos(p.psi) * lat * side; drive.car.z = p.z + Math.sin(p.psi) * lat * side;
    drive.spot = course.road.locate(drive.car.x, drive.car.z, Math.round((s - START) / STEP));
    drive.step({ steer: 0, throttle: 0, brake: 0 }, 1 / 60);
    return drive.outcome;
  };
  assert.equal(put(9), null);
  assert.deepEqual(put(YARD.wall + 0.5), { kind: 'crash', cause: 'lost' });
});

test('빈터로 드나드는 자리에는 길가의 봉이 없어서 밟히지 않아요', () => {
  const course = courses.find(({ road }) => road.yard && Math.ceil(road.yard.from / POST_GAP) * POST_GAP <= road.yard.to)!, { road } = course, { from, to, side } = road.yard!;
  const treads = (s: number, side: number) => {
    const drive = new Drive('free', course), p = road.at(s);
    Object.assign(drive.car, { x: p.x + Math.cos(p.psi) * side * POST_LAT, z: p.z + Math.sin(p.psi) * side * POST_LAT, psi: p.psi, vx: 6 });
    drive.spot = road.locate(drive.car.x, drive.car.z, Math.round((s - START) / STEP));
    drive.step({ throttle: 0, brake: 0, steer: 0, handbrake: 0 } as never, 1 / 60);
    return drive.impacts.some((impact) => impact.what === 'post');
  };
  const inside = Math.ceil(from / POST_GAP) * POST_GAP;
  assert.ok(road.isMouth(inside, side) && !road.isMouth(inside, -side));
  assert.ok(!road.isMouth(from - 2, side) && !road.isMouth(to + 2, side));
  assert.equal(treads(inside, side), false);
  // 같은 길이라도 빈터가 아닌 곳의 봉은 그대로 밟혀요.
  const outside = Array.from({ length: 60 }, (_, i) => 1600 + i * POST_GAP).find((s) => { const p = road.at(s); return !p.tunnel && p.rail !== side && Math.abs(p.k) < 0.004; })!;
  assert.equal(treads(outside, side), true);
});

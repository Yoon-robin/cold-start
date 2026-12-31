import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Course, Drive, SPRINT } from '../src/sim/drive.ts';
import { CELL } from '../src/sim/forest.ts';
import { housesOf } from '../src/sim/land.ts';
import { GATE, LAMP_GAP, lampSide, POLE_LAT, START, STEP } from '../src/sim/road.ts';
import { buildStage, hearFans } from '../src/sim/stage.ts';
import { stopAt } from '../src/sim/stops.ts';
import { Crowd } from '../src/view/crowd.ts';
import { spectator } from '../src/view/spectator.ts';
import { placeAt } from './place.ts';

test('길을 미리 이은 정도에 관계없이 같은 관중이 서고 길 모양은 그대로다', () => {
  for (let i = 0; i < 40; i++) {
    const { road, forest } = new Course(i * 41 + 3);
    const before = JSON.stringify([road.samples, road.notes]);
    const early = buildStage(road, forest);
    assert.equal(JSON.stringify([road.samples, road.notes]), before);
    road.extend(4800);
    const shape = JSON.stringify([road.samples, road.notes]);
    assert.deepEqual(buildStage(road, forest), early);
    assert.equal(JSON.stringify([road.samples, road.notes]), shape);
  }
});

test('마흔 길에서 관중이 테이프 뒤에 서고 나무·집·정류장·가로등을 피한다', () => {
  for (let i = 0; i < 40; i++) {
    const course = new Course(i * 41 + 3), { road, forest } = course;
    road.extend(4800);
    const { crowds, marshals, tapes, boards, start, finish } = buildStage(road, forest);
    const people = [...marshals, ...crowds.flatMap(c => c.people)];
    assert.equal(start, GATE);
    assert.equal(finish, SPRINT);
    assert.ok(crowds.length >= 10 && crowds.length <= 14);
    assert.equal(crowds.length, tapes.length);
    assert.ok(crowds.every(c => c.people.length >= 6 && c.people.length <= 40));
    assert.ok(crowds.every(c => crowds.every(d => c.s === d.s || Math.abs(c.s - d.s) >= 130)));
    assert.ok(people.length <= 480);
    assert.ok(people.filter(p => p.role === 'photographer').length >= 1);
    assert.ok(crowds.some(c => c.s === GATE + 11) && crowds.some(c => c.s > SPRINT - 260), '출발선이나 결승선 앞에 관중이 없어요');
    for (const [i, { side, lat }] of tapes.entries()) assert.ok(crowds[i].people.every(p => Math.sign(p.lat) === side && Math.abs(p.lat) > Math.abs(lat) + 1), '테이프를 넘어 선 사람이 있어요');
    assert.equal(marshals.filter(p => p.s < 20).length, 2);
    assert.equal(boards.filter(b => b.kind === 'bales').length, 2);
    assert.ok(crowds.filter(c => c.fire).length <= 2);
    const homes = [...new Set(road.samples.map(p => p.land))].flatMap(l => housesOf(road, l));
    const stops = [0, 1, 2].map(n => stopAt(road, forest, n));
    for (const q of people) {
      const { x, y, z, lat, s, height } = q, side = Math.sign(lat), p = road.at(s);
      const spot = { s, lat, index: Math.round((s - START) / STEP) };
      assert.ok(s >= 0 && s <= SPRINT && height >= 1.2 && height <= 1.9);
      assert.equal(y, road.height(x, z, spot));
      assert.equal(p.tunnel, 0);
      assert.equal(road.survey(x, z).tunnel, 0);
      const gap = Math.sqrt(road.samples.reduce((d, a) => Math.min(d, (a.x - x) ** 2 + (a.z - z) ** 2), Infinity));
      assert.ok(gap > 5.6 && y >= p.y - .9 && y <= p.y + 4.2);
      assert.ok(homes.every(h => Math.hypot(x - h.x, z - h.z) >= 8));
      assert.ok(stops.every(stop => !stop || stop.side !== side || Math.abs(s - stop.s) >= 8));
      const l = road.at(Math.round(s / LAMP_GAP) * LAMP_GAP), r = lampSide(l) * POLE_LAT;
      assert.ok(Math.hypot(x - l.x - Math.cos(l.psi) * r, z - l.z - Math.sin(l.psi) * r) > .65);
      const ix = Math.floor(x / CELL), iz = Math.floor(z / CELL);
      for (let j = ix - 1; j <= ix + 1; j++) for (let k = iz - 1; k <= iz + 1; k++)
        for (const tree of forest.cell(j, k)) assert.ok(Math.hypot(tree.x - x, tree.z - z) > tree.radius + .45);
    }
    const close = people.find(p => road.at(p.s).rail === Math.sign(p.lat) && p.s > 40 && p.s < SPRINT - 40);
    if (close) {
      const d = placeAt(course, close.s, 0, 110 / 3.6, 'sprint', Math.sign(close.lat) * Math.PI / 2);
      for (let j = 0; j < 60 && !d.outcome; j++) d.step({ throttle: 1, steer: 0, brake: 0 }, 1 / 60);
      assert.deepEqual(d.outcome, { kind: 'crash', cause: 'rail' });
    }
  }
});

test('관중은 정상까지에서만 보이고 여섯 묶음 안에 들어간다', () => {
  const crowd = new Crowd(), course = new Course(3);
  const stage = buildStage(course.road, course.forest);
  crowd.reset(course.road, stage);
  for (let i = 0; i < 5; i++) {
    const count = spectator(i).index!.count / 3;
    assert.ok(count >= 500 && count <= 900);
  }
  assert.ok(crowd.group.children.length <= 6);
  for (const mode of ['sprint', 'free', 'endless', 'sprint'] as const) {
    crowd.update(.016, 0, new Drive(mode, course));
    assert.equal(crowd.group.visible, mode === 'sprint');
  }
});

test('다가갈수록 환호가 커지고, 지나가면 사그라들고, 결승선을 넘으면 모두 소리친다', () => {
  const course = new Course(1234), stage = buildStage(course.road, course.forest), one = { ...stage, crowds: [stage.crowds.find((c) => c.s > 200 && c.s < SPRINT - 200)!] }, { s } = one.crowds[0];
  const hear = (at: number, v = 25) => hearFans(one, placeAt(course, at, 0, v, 'sprint'));
  assert.deepEqual(hear(s - 140), { size: 0, thrill: 0, pan: 0 });
  assert.ok(hear(s - 60).thrill < hear(s - 25).thrill && hear(s - 25).thrill < hear(s - 5).thrill);
  assert.ok(hear(s + 60).thrill === 0 && hear(s + 20).thrill < hear(s).thrill);
  assert.equal(hear(s, 0).thrill, 0);
  assert.equal(Math.sign(hear(s).pan), Math.sign(one.crowds[0].people[0].lat));
  const home = placeAt(course, SPRINT + 5, 0, 20, 'sprint');
  home.outcome = { kind: 'finish' };
  assert.equal(hearFans(one, home).thrill, 1);
});

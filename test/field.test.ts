import assert from 'node:assert/strict';
import test from 'node:test';
import { Course, Drive } from '../src/sim/drive.ts';
import { buildField, rankIn, trimRows } from '../src/sim/field.ts';
import { buildGoals } from '../src/sim/goal.ts';
import { Road } from '../src/sim/road.ts';

const COAST = { steer: 0, throttle: 0, brake: 0 }, GAS = { steer: 0, throttle: 1, brake: 0 };

test('선수 아홉의 기록은 같은 길이면 늘 같고, 이름이 겹치지 않으며 빠른 차례로 선다', () => {
  for (const code of [1234, 261231, 270101]) {
    const goals = buildGoals(new Road(code)), field = buildField(goals, code);
    assert.deepEqual(field, buildField(goals, code));
    assert.equal(new Set(field.map((row) => row.name)).size, 9);
    assert.ok(field.every((row, i) => i === 0 || row.time > field[i - 1].time), String(code));
  }
});

test('목표를 딱 맞춰 넘으면 그 선수보다 앞서고, 모두 넘으면 1위다', () => {
  const goals = buildGoals(new Road(1234)), field = buildField(goals, 1234);
  const places = goals.map((goal) => rankIn(field, goal.time).find((row) => row.isMe)!.place);
  assert.ok(places.every((place, i) => i === 0 || place < places[i - 1]), places.join(' '));
  assert.equal(places.at(-1), 1);
  assert.equal(rankIn(field, 9999).at(-1)!.isMe, true);
});

test('줄인 순위표에도 선두와 내가 있고 차례가 이어진다', () => {
  const field = buildField(buildGoals(new Road(1234)), 1234);
  for (const time of [1, field[4].time - 0.01, 9999]) {
    const rows = trimRows(rankIn(field, time), 5);
    assert.equal(rows.length, 5);
    assert.equal(rows[0].place, 1);
    assert.equal(rows.filter((row) => row.isMe).length, 1);
    assert.ok(rows.slice(2).every((row, i) => row.place === rows[i + 1].place + 1), rows.map((row) => row.place).join(' '));
  }
});

test('신호를 기다리는 동안 밟으면 엔진만 돌고, 신호가 떨어지면 밟지 않아도 시계가 간다', () => {
  const drive = new Drive('sprint', new Course(1234)), { x, z } = drive.car;
  drive.hold(2);
  for (let t = 0; t < 1.9; t += 1 / 60) drive.step(GAS, 1 / 60);
  assert.ok(Math.hypot(drive.car.x - x, drive.car.z - z) < 0.05);
  assert.ok(drive.rpm > drive.car.rpm + 2500, `${drive.rpm}`);
  assert.deepEqual([drive.started, drive.time], [false, 0]);
  for (let t = 0; t < 0.6; t += 1 / 60) drive.step(COAST, 1 / 60);
  assert.ok(drive.started && drive.time > 0.3 && drive.time < 0.6, `${drive.time}`);
});

test('밟고 신호를 맞으면 신호 없이 밟아 출발한 것과 똑같이 달린다', () => {
  const run = (wait: number) => { const drive = new Drive('sprint', new Course(1234)); if (wait) drive.hold(wait); while (drive.wait) drive.step(GAS, 1 / 60); while (drive.time < 4) drive.step(GAS, 1 / 60); return drive.distance; };
  assert.ok(Math.abs(run(1) - run(0)) < 0.6, `${run(1)} ${run(0)}`);
});

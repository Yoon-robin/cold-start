import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Follower, toMark } from '../src/net/follow.ts';
import { fromRow, toRow, type Mark } from '../src/net/protocol.ts';
import { Course, Drive, gridSpot, PENALTY } from '../src/sim/drive.ts';
import { buildRoomLink, parseLink, parseRoomLink } from '../src/ui/link.ts';
import { botInput } from './bot.ts';

test('늦고 고르지 않게 온 자리로도 친구 차가 길을 따라 부드럽게 간다', () => {
  const drive = Drive.lineUp(new Course(1226), 0), follower = new Follower(), late: { at: number; mark: Mark }[] = [];
  const DT = 1 / 60, truth: number[] = [];
  let worst = 0, jump = 0, last = NaN, seed = 7;
  drive.started = true;
  for (let i = 0, sent = 0; i < 60 * 40; i++) {
    const clock = i * DT;
    drive.step(botInput(drive), DT);
    truth.push(drive.spot.s);
    // 15분의 1초마다 보내고 60~160 ms 늦게 닿아요. 순서가 바뀌기도 해요.
    if (clock - sent >= 1 / 15) { sent = clock; seed = (seed * 16807) % 2147483647; late.push({ at: clock + 0.06 + 0.1 * (seed / 2147483647), mark: fromRow(toRow(toMark(drive, clock))) }); }
    for (const item of late.filter((each) => each.at <= clock)) { follower.hear(item.mark, clock); late.splice(late.indexOf(item), 1); }
    const at = follower.at(clock, DT);
    if (!at || clock < 3) continue;
    worst = Math.max(worst, Math.hypot(at.s - drive.spot.s, at.lat - drive.spot.lat));
    if (!Number.isNaN(last)) jump = Math.max(jump, Math.abs(at.s - last - at.along * DT));
    last = at.s;
  }
  assert.ok(drive.spot.s > 300, `봇이 ${drive.spot.s.toFixed(0)} m밖에 못 갔어요`);
  assert.ok(worst < 1.6, `실제 자리에서 ${worst.toFixed(2)} m 벗어났어요`);
  assert.ok(jump < 0.25, `한 장에 ${jump.toFixed(2)} m 튀었어요`);
});

test('소식이 끊긴 차는 1초 뒤에 서고, 나간 사람의 차는 사라진다', () => {
  const follower = new Follower(), mark: Mark = { t: 5, s: 100, lat: 1, turn: 0, along: 20, side: 0, brake: 0 };
  assert.equal(follower.at(5, 0.016), null);
  follower.hear(mark, 5);
  assert.equal(follower.at(5.5, 0.016)!.s, 110);
  assert.deepEqual([follower.at(9, 0.016)!.s, follower.at(9, 0.016)!.along], [120, 0]);
  // 늦게 닿은 옛 소식으로 되돌아가지 않아요.
  follower.hear({ ...mark, t: 4, s: 80 }, 9);
  assert.equal(follower.at(9, 0.016)!.s, 120);
  follower.lose();
  assert.equal(follower.at(9, 0.016), null);
});

test('여덟 대가 겹치지 않게 출발선 뒤 두 줄로 선다', () => {
  const course = new Course(42), cars = Array.from({ length: 8 }, (_, slot) => Drive.lineUp(course, slot).car);
  for (const [i, a] of cars.entries()) for (const b of cars.slice(i + 1)) assert.ok(Math.hypot(a.x - b.x, a.z - b.z) > 3, `${i}번째 차가 겹쳐요`);
  const drive = Drive.lineUp(course, 7);
  for (let i = 0; i < 120; i++) drive.step({ steer: 0, throttle: 0, brake: 0 }, 1 / 60);
  assert.equal(drive.outcome, null);
  assert.equal(drive.time, 0);
});

test('같이 달리다 부딪히면 더하는 시간 없이 이어 가고, 멈춰 있던 동안도 시계에 들어간다', () => {
  const drive = Drive.lineUp(new Course(42), 0);
  drive.started = true;
  drive.step({ steer: 0, throttle: 1, brake: 0 }, 0.5);
  drive.recover(0);
  assert.ok(Math.abs(drive.time - 0.5) < 1e-6);
  drive.pass(5.1);
  assert.ok(Math.abs(drive.time - 5.6) < 1e-6);
  assert.equal(drive.trace.length / 3, 23);
});

test('방 링크는 방 번호만 읽고, 길 링크와 섞이지 않는다', () => {
  assert.equal(parseRoomLink(buildRoomLink('ABCDE')), 'ABCDE');
  assert.equal(parseRoomLink('#room-abcde'), 'ABCDE');
  assert.equal(parseLink('#room-23456'), null);
  for (const hash of ['#23456', '#room-ABC', '#room-ABCD0', '#room-<b>ab', '']) assert.equal(parseRoomLink(hash), null, hash);
});

test('벌점 없이 이어 간 판은 혼자 달린 기록과 견주지 않는다', () => {
  const alone = new Drive('sprint', new Course(42)), together = Drive.lineUp(new Course(42), 0);
  alone.recover();
  assert.deepEqual([alone.isRanked, alone.fined], [true, PENALTY]);
  assert.equal(together.isRanked, true);
  together.recover(0);
  assert.equal(together.isRanked, false);
});

test('출발 전에 세워 둔 친구 차는 그 사람이 서 있는 자리와 같다', () => {
  const course = new Course(42);
  for (let slot = 0; slot < 8; slot++) {
    const { spot } = Drive.lineUp(course, slot), { s, lat } = gridSpot(slot);
    assert.ok(Math.hypot(spot.s - s, spot.lat - lat) < 0.05, `${slot}번째 자리가 ${Math.hypot(spot.s - s, spot.lat - lat).toFixed(2)} m 어긋나요`);
  }
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Course, type Drive } from '../src/sim/drive.ts';
import { Tape } from '../src/sim/tape.ts';
import { canSee, planShots } from '../src/view/shots.ts';
import { botInput } from './bot.ts';
import { placeAt } from './place.ts';

const DT = 1 / 60;

/** s(m)에서 달리기 시작해 seconds초 동안 테이프에 담아요. swerve면 2초 뒤에 핸들을 꺾어 길을 벗어나요. */
function film(code: number, s: number, seconds: number, swerve = false): { drive: Drive; tape: Tape } {
  const drive = placeAt(new Course(code), s, 0, 22, 'sprint'), tape = new Tape();
  for (let t = 0; t < seconds; t += DT) {
    const input = botInput(drive, 0.7);
    drive.step(swerve && t > 2 ? { steer: 0.7, throttle: 1, brake: 0 } : input, DT);
    tape.record(drive, DT);
  }
  return { drive, tape };
}

test('테이프에는 마지막 7초만 남고, 차가 더 움직여도 바뀌지 않아요', () => {
  const { drive, tape } = film(1234, 400, 10);
  assert.ok(Math.abs(tape.length - 7) < 0.05, `${tape.length}`);
  const before = tape.at(tape.length).car.x;
  assert.ok(Math.abs(before - drive.car.x) < 0.01);
  for (let i = 0; i < 60; i++) drive.step({ steer: 0, throttle: 1, brake: 0 }, DT);
  assert.equal(tape.at(tape.length).car.x, before);
});

test('끝을 넘긴 시간에는 마지막 모습에 머물러요', () => {
  const { tape } = film(1234, 400, 2);
  const last = tape.at(tape.length).car, later = tape.at(tape.length + 3).car;
  assert.deepEqual([later.x, later.z, later.psi], [last.x, last.z, last.psi]);
});

test('적은 간격과 다르게 읽어도 고르게 나아가요', () => {
  const { tape } = film(1234, 400, 6);
  const steps = Array.from({ length: 200 }, (_, i) => { const a = tape.at(2 + i / 240).car, b = tape.at(2 + (i + 1) / 240).car; return Math.hypot(b.x - a.x, b.z - a.z); });
  assert.ok(Math.max(...steps) < Math.min(...steps) * 1.3, `${Math.min(...steps)}..${Math.max(...steps)}`);
});

test('부딪힌 것은 한 번씩만 나와요', () => {
  const { tape } = film(1234, 520, 9, true);
  const all = tape.impactsIn(-1, tape.length);
  let seen = 0;
  for (let t = 0; t < tape.length + 0.1; t += 1 / 50) seen += tape.impactsIn(t - 1 / 50, t).length;
  assert.ok(all.length > 0);
  assert.equal(seen, all.length);
});

test('서 있다가 눈보라에 덮이는 모습은 끝까지 담아요', () => {
  const drive = placeAt(new Course(1234), 400, 0, 0), tape = new Tape();
  for (let i = 0; i < 60 * 60 && !drive.outcome; i++) { drive.step({ steer: 0, throttle: 0, brake: 0 }, DT); tape.record(drive, DT); }
  assert.ok(drive.isBuried);
  assert.equal(tape.at(tape.length).lead, drive.lead);
});

test('서 있던 시간은 1초까지만 담아요', () => {
  const { drive, tape } = film(1234, 400, 3);
  const long = tape.length;
  Object.assign(drive.car, { vx: 0, vy: 0, r: 0 });
  for (let i = 0; i < 300; i++) { drive.step({ steer: 0, throttle: 0, brake: 0 }, DT); tape.record(drive, DT); }
  assert.ok(tape.length - long < 1.1, `${tape.length - long}`);
});

test('길가 카메라는 달리는 동안에도 길을 벗어나도 차를 거의 놓치지 않아요', () => {
  const misses: string[] = [];
  let seen = 0, all = 0, nearest = Infinity;
  for (const code of [1, 77, 1234, 5150]) for (const s of [300, 900, 1500, 2100, 2850]) for (const swerve of [false, true]) {
    const { tape } = film(code, s, 8, swerve), shots = planShots(tape);
    let mine = 0;
    for (let i = 0; i < 280; i++) {
      const t = (i / 280) * tape.length, still = tape.at(t), shot = shots.find(({ until }) => t <= until)!;
      const far = Math.hypot(shot.x - still.car.x, shot.z - still.car.z);
      nearest = Math.min(nearest, far);
      if (canSee(still, shot) && far < 75) mine++;
    }
    seen += mine; all += 280;
    if (mine < 196) misses.push(`${code} ${s} ${swerve ? '벗어남' : ''} ${mine}/280`);
  }
  assert.ok(seen / all > 0.9, `${((seen / all) * 100).toFixed(1)}% ${misses.join(', ')}`);
  assert.ok(nearest > 2.6, `가장 가까울 때 ${nearest.toFixed(2)} m`);
  assert.deepEqual(misses, []);
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EARSHOT, findPlough, guessGear, hearNeighbour, placeNeighbour } from '../src/audio/other.ts';
import { CAR } from '../src/sim/car.ts';
import { Course } from '../src/sim/drive.ts';
import { stopAt } from '../src/sim/stops.ts';
import { placeAt } from './place.ts';

const mine = { s: 100, lat: 0, speed: 20 };
const hear = (s: number, lat: number, along: number) => hearNeighbour(placeNeighbour(mine, { s, lat, along, pull: 0 }), 2);

test('친구 차는 있는 쪽 창에서 들리고, 가까울수록 크다', () => {
  assert.ok(hear(102, 2.5, 20).pan > 0.5 && hear(102, -2.5, 20).pan < -0.5);
  assert.ok(Math.abs(hear(130, 2.5, 20).pan) < 0.15);
  const sizes = [3, 8, 16, 30, EARSHOT].map((far) => hear(100 + far, 0, 20).size);
  assert.deepEqual(sizes, [...sizes].sort((a, b) => b - a));
  assert.ok(sizes[0] > 0.7 && sizes.at(-1) === 0);
});

test('친구 차는 다가올 때 높고 멀어질 때 낮게 들린다', () => {
  // 앞에서 느리게 가는 차와 뒤에서 빠르게 오는 차는 둘 다 다가오는 중이에요.
  for (const [s, along] of [[120, 10], [80, 30]]) assert.ok(hear(s, 0, along).bend > 1.02);
  for (const [s, along] of [[120, 30], [80, 10]]) assert.ok(hear(s, 0, along).bend < 0.98);
  assert.equal(hear(110, 0, 20).bend, 1);
});

test('짐작한 기어는 회전수를 넘기지 않고, 같은 빠르기에서 오락가락하지 않는다', () => {
  let gear = 0;
  const seen: number[] = [];
  for (let v = 0; v <= 40; v += 0.1) {
    gear = guessGear(v, gear);
    const { rpm } = hearNeighbour({ ahead: 5, side: 0, speed: v, closing: 0, pull: 0 }, gear);
    assert.ok(rpm >= CAR.idle && rpm < CAR.redline, `${v} m/s ${gear}단 ${rpm}`);
    if (seen.at(-1) !== gear) seen.push(gear);
  }
  assert.deepEqual(seen, [0, 1, 2, 3, 4]);
  // 바꾸는 빠르기 언저리에서 흔들려도 한 번만 바꿔요.
  for (let from = 0; from < 4; from++) for (let v = 1; v < 45; v += 0.5) {
    let now = from;
    for (let i = 0; i < 6; i++) now = guessGear(v, now);
    let changes = 0;
    for (let i = 0; i < 20; i++) { const next = guessGear(v + (i % 2 ? 0.3 : -0.3), now); changes += Number(next !== now); now = next; }
    assert.ok(changes <= 1, `${v} m/s에서 ${changes}번`);
  }
});

test('길가의 제설차는 가까이 지날 때만, 서 있는 쪽 창에서 들린다', () => {
  const course = new Course(1234);
  const stop = Array.from({ length: 9 }, (_, n) => stopAt(course.road, course.forest, n)).find((each) => each?.kind === 'plough')!;
  const hearAt = (s: number) => findPlough(placeAt(course, s, 0, 20, 'endless'));
  assert.equal(hearAt(stop.s - EARSHOT - 5), null);
  const near = hearAt(stop.s - 10)!, heard = hearNeighbour(near, 0);
  assert.equal(Math.sign(heard.pan), stop.side);
  assert.equal(heard.rpm, CAR.idle);
  assert.ok(heard.size > 0.2 && heard.load > 0.5 && heard.bend > 1);
  assert.ok(hearNeighbour(hearAt(stop.s + 10)!, 0).bend < 1);
});

test('버스 정류장에서는 엔진 소리가 나지 않는다', () => {
  const course = new Course(1234);
  const stop = Array.from({ length: 9 }, (_, n) => stopAt(course.road, course.forest, n)).find((each) => each?.kind === 'bus')!;
  assert.equal(findPlough(placeAt(course, stop.s, 0, 20, 'endless')), null);
});

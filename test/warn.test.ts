import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Controls } from '../src/sim/car.ts';
import { Course, Drive } from '../src/sim/drive.ts';
import { findNext, isTooFast } from '../src/sim/notes.ts';

/** 늘 끝까지 밟다가 표지판이 빨개질 때만 브레이크를 밟는 초보. 키보드로, 0.25초 늦게 반응해요. */
function driveByWarning(seed: number): Drive {
  const drive = new Drive('sprint', new Course(seed));
  const late: Controls[] = [];
  while (!drive.outcome && drive.time < 300) {
    const { car, spot, speed, road } = drive;
    const ahead = road.at(spot.s + 6 + speed * 0.7);
    const want = Math.atan2(ahead.x - car.x, car.z - ahead.z) - car.psi;
    const aim = Math.atan2(Math.sin(want), Math.cos(want)) - car.r * 0.25;
    const [note] = findNext(road, spot.s, 1);
    const brake = Number(isTooFast(note, note.s - spot.s, speed));
    late.push({ steer: Math.abs(aim) < 0.05 ? 0 : Math.sign(aim), throttle: 1 - brake, brake, handbrake: false });
    drive.step(late.length > 15 ? late.shift()! : { steer: 0, throttle: 1, brake: 0, handbrake: false }, 1 / 60);
  }
  return drive;
}

test('빨간 표지판만 믿고 달리는 초보도 대부분 완주한다', () => {
  const ends = Array.from({ length: 12 }, (_, i) => driveByWarning((i + 1) * 137));
  const finished = ends.filter((d) => d.outcome?.kind === 'finish').length;
  assert.ok(finished >= 10, `12번 중 ${finished}번 완주: ${ends.map((d) => Math.round(d.distance)).join(' ')}`);
});

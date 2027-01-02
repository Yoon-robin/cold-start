import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Controls } from '../src/sim/car.ts';
import { Course, Drive } from '../src/sim/drive.ts';
import { findFast, findNext } from '../src/sim/notes.ts';

/** 늘 끝까지 밟다가 표지판이 빨개질 때만 브레이크를 밟는 초보. 키보드로, 0.25초 늦게 반응해요. usesBrake가 false면 가속만 떼요. */
function driveByWarning(seed: number, usesBrake = true): Drive {
  const drive = new Drive('sprint', new Course(seed));
  // 표지가 맞는지만 재려고, 차가 굽이 앞에서 대신 줄이는 것은 꺼요.
  Object.assign(drive, { calm: (input: Controls) => input });
  const late: Controls[] = [];
  while (!drive.outcome && drive.time < 300) {
    const { car, spot, speed, road } = drive;
    const ahead = road.at(spot.s + 6 + speed * 0.7);
    const want = Math.atan2(ahead.x - car.x, car.z - ahead.z) - car.psi;
    const aim = Math.atan2(Math.sin(want), Math.cos(want)) - car.r * 0.25;
    const brake = Number(findFast(findNext(road, spot.s, 2, drive.end), spot.s, speed) !== undefined);
    late.push({ steer: Math.abs(aim) < 0.05 ? 0 : Math.sign(aim), throttle: 1 - brake, brake: usesBrake ? brake : 0 });
    drive.step(late.length > 15 ? late.shift()! : { steer: 0, throttle: 1, brake: 0 }, 1 / 60);
  }
  return drive;
}

test('빨간 표지판만 믿고 달리는 초보도 대부분 완주한다', () => {
  const ends = Array.from({ length: 12 }, (_, i) => driveByWarning((i + 1) * 137));
  const finished = ends.filter((d) => d.outcome?.kind === 'finish').length;
  assert.ok(finished >= 10, `12번 중 ${finished}번 완주: ${ends.map((d) => Math.round(d.distance)).join(' ')}`);
});

// 길 12개로는 우연에 흔들려요. 80개에서 지금은 65판쯤, 괜히 일찍 켜지던 옛 표지로는 74판을 완주해요.
test('빨간 표지판은 괜히 켜지지 않는다: 가속만 떼고 지나가려는 초보는 다섯 가운데 하나쯤 사고가 난다', () => {
  const finished = Array.from({ length: 80 }, (_, i) => driveByWarning((i + 1) * 137, false)).filter((d) => d.outcome?.kind === 'finish').length;
  assert.ok(finished <= 69, `80번 중 ${finished}번 완주`);
});

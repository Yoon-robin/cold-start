import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Course, Drive } from '../src/sim/drive.ts';
import { botInput } from './bot.ts';

/** 키를 누르거나 떼기만 하고, 0.15초 늦게 반응하는 운전자 */
function driveByKeys(seed: number): Drive {
  const drive = new Drive('sprint', new Course(seed));
  const late: ReturnType<typeof botInput>[] = [];
  while (!drive.outcome && drive.time < 300) {
    const want = botInput(drive, 0.3);
    // 사람은 차가 도는 기세를 보고 미리 손을 떼요.
    const aim = want.steer / 3.2 - drive.car.r * 0.3;
    late.push({ steer: Math.abs(aim) < 0.05 ? 0 : Math.sign(aim), throttle: Number(want.throttle > 0.3), brake: Number(want.brake > 0.35), handbrake: false });
    drive.step(late.length > 9 ? late.shift()! : { steer: 0, throttle: 1, brake: 0, handbrake: false }, 1 / 60);
  }
  return drive;
}

test('키보드와 사람 같은 반응 속도로도 완주할 수 있다', () => {
  const report = [1, 7, 42, 261222, 999983, 31337, 1234, 5678].map((seed) => {
    const d = driveByKeys(seed);
    return { seed, kind: d.outcome?.kind, at: Math.round(d.distance), time: Math.round(d.time) };
  });
  assert.ok(report.every((r) => r.kind === 'finish'), JSON.stringify(report));
});

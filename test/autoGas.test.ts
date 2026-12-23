import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Course, Drive } from '../src/sim/drive.ts';
import { holdGas } from '../src/ui/input.ts';
import { botInput } from './bot.ts';

const idle = { steer: 0, throttle: 0, brake: 0 };

test('알아서 가속은 핸들이나 브레이크를 한 번 써야 출발하고, 브레이크를 밟는 동안에는 가속을 놓는다', () => {
  assert.equal(holdGas(idle, false).throttle, 0);
  assert.equal(holdGas({ ...idle, steer: -1 }, false).throttle, 1);
  assert.equal(holdGas(idle, true).throttle, 1);
  assert.equal(holdGas({ ...idle, brake: 1 }, true).throttle, 0);
});

test('가속을 한 번도 안 눌러도 정상까지 간다', () => {
  const drive = new Drive('sprint', new Course(21));
  drive.step(holdGas({ ...idle, steer: 1 }, drive.started), 1 / 60);
  assert.ok(drive.started);
  while (!drive.outcome && drive.time < 600) {
    const { steer, brake } = botInput(drive);
    drive.step(holdGas({ steer, throttle: 0, brake: brake > 0.1 ? 1 : 0 }, drive.started), 1 / 60);
  }
  assert.equal(drive.outcome?.kind, 'finish');
});

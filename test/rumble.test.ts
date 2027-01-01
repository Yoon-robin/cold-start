import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Course, Drive, type Impact } from '../src/sim/drive.ts';
import { Rumble } from '../src/ui/rumble.ts';

const DT = 1 / 60;
const cruise = () => {
  const drive = new Drive('sprint', new Course(42));
  Object.assign(drive.car, { vx: 18, rollFront: 18, rollRear: 18 });
  return drive;
};
const hit = (what: Impact['what'], speed: number): Impact => ({ what, speed, x: 0, z: 0, nx: 1, nz: 0, crush: 0, isFatal: false });

test('곧게 달릴 때는 떨지 않고, 많이 미끄러질수록 잔떨림이 커진다', () => {
  const drive = cruise();
  const felt = [0, 0.05, 0.2, 0.35, 0.5].map((angle) => {
    Object.assign(drive.car, { vy: -Math.tan(angle) * drive.car.vx, slipRear: angle });
    return new Rumble().update(drive, DT);
  });
  assert.deepEqual(felt[0], { heavy: 0, light: 0 });
  assert.equal(felt[1].light, 0);
  assert.ok(felt[1].light < felt[2].light && felt[2].light < felt[3].light && felt[3].light < felt[4].light);
  assert.ok(felt.every(({ heavy }) => heavy === 0));
});

test('앞이 밀리면 묵직하게, 뒷바퀴만 잠기면 잘게 떨린다', () => {
  const push = cruise(), hand = cruise();
  push.car.slipFront = 0.4;
  hand.car.rollRear = 0;
  assert.ok(new Rumble().update(push, DT).heavy > 0.1);
  const { heavy, light } = new Rumble().update(hand, DT);
  assert.ok(heavy === 0 && light > 0.4);
});

test('시동을 거는 동안 떨리고, 걸리면 그친다', () => {
  const drive = new Drive('sprint', new Course(42)), rumble = new Rumble();
  drive.ignite();
  assert.ok(rumble.update(drive, DT).light > 0.1);
  for (let t = 0; t < 1.5; t += DT) drive.step({ steer: 0, throttle: 0, brake: 0 }, DT);
  assert.deepEqual(rumble.update(drive, DT), { heavy: 0, light: 0 });
});

test('세게 부딪힐수록 묵직하게 떨리고, 1초 안에 그친다', () => {
  const drive = cruise();
  const knock = (impact: Impact) => {
    const rumble = new Rumble();
    drive.impacts.splice(0, Infinity, impact);
    const first = rumble.update(drive, DT);
    drive.impacts.length = 0;
    for (let t = 0; t < 1; t += DT) rumble.update(drive, DT);
    assert.deepEqual(rumble.update(drive, DT), { heavy: 0, light: 0 });
    return first.heavy;
  };
  const soft = knock(hit('rail', 2)), hard = knock(hit('tree', 8)), post = knock(hit('post', 25));
  assert.ok(soft < hard && post < hard && hard > 0.8 && hard <= 1);
  assert.ok(knock(hit('tree', 40)) <= 1);
});

test('눈둑을 밟으면 떨리고, 터널 벽 옆에서는 눈둑이 없어 조용하다', () => {
  const drive = cruise();
  drive.spot.lat = 5;
  assert.ok(new Rumble().update(drive, DT).heavy > 0.2);
  const tunnel = new Drive('endless', new Course(42));
  tunnel.road.extend(20_000);
  const note = tunnel.road.notes.find((n) => n.kind === 'tunnel')!;
  Object.assign(tunnel.car, { vx: 18, rollFront: 18, rollRear: 18 });
  Object.assign(tunnel.spot, { s: (note.s + note.end) / 2, lat: 4.6 });
  assert.ok(new Rumble().update(tunnel, DT).heavy < 0.05);
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Course, Drive } from '../src/sim/drive.ts';
import { Chase } from '../src/view/chase.ts';
import { botInput } from './bot.ts';
import { placeAt } from './place.ts';

/** 차에서 본 카메라의 자리. back은 뒤로, side는 오른쪽으로 떨어진 거리(m) */
function seen(drive: Drive, chase: Chase, dt = 1 / 60) {
  const { car } = drive, y = drive.height(car.x, car.z), { at, to } = chase.follow(drive, y, 0, dt);
  const dx = at.x - car.x, dz = at.z - car.z, s = Math.sin(car.psi), c = Math.cos(car.psi);
  return { at, to, back: -(dx * s - dz * c), side: dx * c + dz * s, up: at.y - y, over: at.y - drive.height(at.x, at.z) };
}

test('차 뒤의 카메라는 달리는 내내 차 뒤에 있고 땅과 터널 벽에 묻히지 않는다', () => {
  for (const seed of [261231, 1234, 261230]) {
    const drive = new Drive('sprint', new Course(seed)), chase = new Chase();
    drive.hold(0);
    let last: { x: number; y: number; z: number } | null = null;
    for (let i = 0; i < 60 * 150 && !drive.outcome; i++) {
      drive.step(botInput(drive), 1 / 60);
      const { at, back, side, up, over } = seen(drive, chase), here = drive.road.locate(at.x, at.z, drive.spot.index), where = `${seed} ${drive.spot.s.toFixed(0)} m`;
      assert.ok(back > 2 && Math.hypot(back, side) < 8, `${where}: 뒤로 ${back.toFixed(1)}, 옆으로 ${side.toFixed(1)} m`);
      assert.ok(over > 0.5 && up < 3.6, `${where}: 땅에서 ${over.toFixed(2)}, 차에서 ${up.toFixed(2)} m`);
      if (drive.road.at(here.s).tunnel) assert.ok(Math.abs(here.lat) < 3.8, `${where}: 터널 벽까지 ${here.lat.toFixed(2)} m`);
      if (last) assert.ok(Math.hypot(at.x - last.x, at.z - last.z) < 1.2 && Math.abs(at.y - last.y) < 0.25, `${where}: 카메라가 튀어요`);
      last = at;
    }
    assert.ok(drive.spot.s > 1500, `${seed}: ${drive.spot.s.toFixed(0)} m밖에 못 갔어요`);
  }
});

test('미끄러지면 차의 옆이 보이고, 나아가는 쪽을 본다', () => {
  for (const vy of [-7, 7]) {
    const drive = placeAt(new Course(261231), 600, 0, 14, 'sprint'), chase = new Chase();
    drive.car.vy = vy;
    const { at, to } = seen(drive, chase), { car } = drive;
    const look = Math.atan2(to.x - at.x, -(to.z - at.z)), turned = Math.atan2(Math.sin(look - car.psi), Math.cos(look - car.psi));
    const going = Math.atan2(vy, 14);
    assert.ok(turned * Math.sign(going) > 0.15 && Math.abs(turned) < Math.abs(going), `${vy}: ${turned.toFixed(2)} / ${going.toFixed(2)} rad`);
  }
});

test('다른 자리로 옮기면 늦게 따라가지 않고 바로 뒤에 선다', () => {
  const course = new Course(261231), chase = new Chase();
  seen(placeAt(course, 300, 0, 15), chase);
  chase.settle();
  const { back, side } = seen(placeAt(course, 1600, 0, 15), chase);
  assert.ok(back > 5 && back < 7 && Math.abs(side) < 0.5, `뒤로 ${back.toFixed(1)}, 옆으로 ${side.toFixed(1)} m`);
});

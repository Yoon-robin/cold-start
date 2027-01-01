import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Controls } from '../src/sim/car.ts';
import { addDent, addRub, bendOf, crackOf, crushOf, fitnessOf, INTACT, isLampBroken, isLost, wearOf, type Damage, type DamageMode } from '../src/sim/damage.ts';
import { Course, Drive, SPRINT } from '../src/sim/drive.ts';
import { Tape } from '../src/sim/tape.ts';
import { describeDamage } from '../src/ui/hud.ts';
import { crush } from '../src/view/crush.ts';
import { buildOwnShell } from '../src/view/rally.ts';
import { botInput } from './bot.ts';
import { placeAt } from './place.ts';

const DT = 1 / 60;
const ram = (x: number, speed: number, damage: Damage = INTACT) => addDent(damage, x, -2, 0, 1, speed);
/** 네 모서리와 양옆을 끝까지 박은 차 */
const RUIN: Damage = [[-0.8, -2, 0, 1], [0.8, -2, 0, 1], [-0.8, 2, 0, -1], [0.8, 2, 0, -1], [-0.94, 0, 1, 0], [0.94, 0, -1, 0]]
  .reduce((damage, [x, z, nx, nz]) => addDent(damage, x, z, nx, nz, 60), INTACT);

test('살살 닿으면 자국이 없고, 세게 박을수록 깊어지되 끝이 있다', () => {
  assert.equal(ram(0, 1.4), INTACT);
  const deep = [3, 6, 10, 20, 60].map((speed) => ram(0, speed).dents[0].deep);
  assert.ok(deep.every((d, i) => i === 0 || d >= deep[i - 1]) && deep[0] < 0.1 && deep[2] > 0.25, `${deep}`);
  assert.equal(deep[3], deep[4]);
  assert.deepEqual([crushOf(1), crushOf(60)], [0, 1]);
});

test('같은 자리를 또 박으면 한 자국으로 깊어지고, 아무리 박아도 자국이 끝없이 늘지 않는다', () => {
  const twice = ram(0.1, 6, ram(0, 6));
  assert.equal(twice.dents.length, 1);
  const once = ram(0, 6).dents[0].deep;
  assert.ok(twice.dents[0].deep > once * 1.2 && twice.dents[0].deep < once * 2, `${once} → ${twice.dents[0].deep}`);
  let damage = INTACT;
  for (let i = 0; i < 200; i++) damage = addDent(damage, Math.sin(i * 7) * 0.9, Math.cos(i * 3) * 2, i % 2 ? 1 : 0, i % 2 ? 0 : 1, 4 + (i % 9));
  assert.ok(damage.dents.length <= 8 && damage.dents.every((d) => d.deep <= 0.42));
  // 다 눌린 자리를 또 박으면 받은 것을 그대로 돌려줘서, 모양을 다시 만들지 않아요.
  const flat = ram(0, 60);
  assert.equal(ram(0, 60, flat), flat);
});

test('난간에 쓸린 쪽만 긁히고, 다 긁히면 더 늘지 않는다', () => {
  const rubbed = addRub(INTACT, -1, 30);
  assert.deepEqual(rubbed.rubs, [0.5, 0]);
  assert.deepEqual(addRub(rubbed, 1, 900).rubs, [0.5, 1]);
  assert.ok(wearOf(rubbed, 'left') > 0 && wearOf(rubbed, 'right') === 0);
});

test('박은 쪽의 등과 바퀴, 거울만 망가지고, 앞유리는 앞을 깊이 박아야 금이 간다', () => {
  const left = ram(-0.7, 9);
  assert.deepEqual([isLampBroken(left, -0.63, -1), isLampBroken(left, 0.63, -1), isLampBroken(left, -0.63, 1)], [true, false, false]);
  assert.ok(bendOf(left, 0) > 0.3 && [1, 2, 3].every((i) => bendOf(left, i) === 0));
  assert.equal(crackOf(ram(0.4, 5)), null);
  const crack = crackOf(ram(0.4, 14));
  assert.ok(crack && crack.x > 0.1 && crack.size > 0.5);
  const door = addDent(INTACT, 0.94, -0.3, -1, 0, 6);
  assert.deepEqual((['mirrorLeft', 'mirrorRight', 'lip', 'wing'] as const).map((part) => isLost(door, part)), [false, true, false, false]);
  assert.deepEqual((['mirrorLeft', 'mirrorRight', 'lip', 'wing'] as const).map((part) => isLost(RUIN, part)), [true, true, true, true]);
});

test('망가진 쪽을 심한 곳부터 알린다', () => {
  assert.equal(describeDamage(INTACT), '');
  assert.equal(describeDamage(addDent(ram(0, 14), -0.94, 0, 1, 0, 5)), '앞쪽 심함, 왼쪽 가벼움');
  // 상한 데가 많아도 "외 3곳"으로 뭉뚱그리지 않고 어디가 얼마나 상했는지 다 적어요.
  assert.equal(describeDamage(RUIN), '전체 심함');
  const hit = (...zones: [name: 'front' | 'rear' | 'left' | 'right', speed: number][]) => zones.reduce((damage, [name, speed]) => name === 'front' ? addDent(damage, 0, -2, 0, 1, speed)
    : name === 'rear' ? addDent(damage, 0, 2, 0, -1, speed) : addDent(damage, name === 'left' ? -0.94 : 0.94, 0, name === 'left' ? 1 : -1, 0, speed), INTACT);
  assert.equal(describeDamage(hit(['front', 5], ['left', 5])), '앞·왼쪽 가벼움');
  assert.equal(describeDamage(hit(['front', 60], ['left', 5], ['right', 5])), '앞쪽 심함, 왼·오른쪽 가벼움');
  assert.equal(describeDamage(hit(['front', 60], ['left', 5], ['right', 5], ['rear', 5])), '앞쪽 심함, 나머지 가벼움');
});

/** 머리를 길에서 turn(rad)만큼 돌린 채 오른쪽 난간에 speed(m/s)로 부딪혀요. */
function hitRail(damageMode: DamageMode, turn: number, speed: number): Drive {
  const course = new Course(42);
  course.road.extend(3000);
  const p = course.road.samples.find((q) => q.rail === 1 && q.s > 100 && Math.abs(q.k) < 0.004)!;
  const drive = placeAt(course, p.s, 0, speed, 'free', turn);
  drive.damageMode = damageMode;
  for (let i = 0; i < 120 && !drive.impacts.length; i++) drive.step({ steer: 0, throttle: 0, brake: 0 }, DT);
  return drive;
}

test('오른쪽 난간에 비스듬히 부딪히면 앞 오른쪽이 안쪽 뒤로 눌리고, 오른쪽이 긁힌다', () => {
  const { damage, impacts } = hitRail('looks', 0.5, 16);
  assert.ok(impacts[0].crush > 0);
  const [dent] = damage.dents;
  assert.ok(dent.x > 0.5 && dent.z < -1.5 && dent.nx < -0.5 && dent.nz > 0, JSON.stringify(dent));
  const drive = hitRail('looks', 0.25, 20);
  for (let i = 0; i < 30; i++) drive.step({ steer: 0, throttle: 0, brake: 0 }, DT);
  assert.ok(drive.damage.rubs[1] > 0 && drive.damage.rubs[0] === 0, `${drive.damage.rubs}`);
});

test('"끔"이면 자국이 없고, "겉모습"까지는 달리는 것이 똑같다', () => {
  const runs = (['off', 'looks', 'full'] as const).map((mode) => {
    const drive = hitRail(mode, 1.2, 14);
    drive.outcome = null;
    drive.recover();
    for (let i = 0; i < 12 * 60; i++) drive.step(botInput(drive), DT);
    return drive;
  });
  assert.equal(runs[0].damage, INTACT);
  assert.ok(runs[1].damage.dents.length > 0, '다시 세워도 자국은 남아요');
  assert.deepEqual(runs[0].car, runs[1].car);
  assert.deepEqual([runs[0].fitness, runs[1].fitness], [undefined, undefined]);
  assert.ok(runs[2].fitness!.power < 0.95);
  assert.ok(runs[2].distance < runs[1].distance - 2, `${runs[2].distance.toFixed(1)}, ${runs[1].distance.toFixed(1)}`);
});

test('아무리 망가져도 정상까지 가고, 오르막 빙판에서도 다시 떠난다', () => {
  const fit = fitnessOf(RUIN);
  assert.ok(fit.power >= 0.6 && fit.gripFront >= 0.82 && fit.gripRear >= 0.9);
  const ruined = (drive: Drive) => Object.assign(drive, { damageMode: 'full', damage: RUIN });
  const run = (code: number, prepare: (drive: Drive) => Drive) => {
    const drive = prepare(new Drive('sprint', new Course(code)));
    for (let i = 0; i < 400 * 60 && !drive.outcome; i++) drive.step(botInput(drive), DT);
    return drive;
  };
  let late = 0;
  const codes = [42, 77, 1234, 261230, 261231, 270101];
  for (const code of codes) {
    const hurt = run(code, ruined), sound = run(code, (drive) => drive);
    assert.deepEqual([hurt.outcome, sound.outcome], [{ kind: 'finish' }, { kind: 'finish' }], `${code}번 길 ${hurt.distance.toFixed(0)}/${SPRINT} m`);
    late += (hurt.time / sound.time - 1) / codes.length;
  }
  assert.ok(late > 0.02 && late < 0.4, `늦어진 만큼 ${(late * 100).toFixed(1)}%`);
  for (const [code, s] of [[45, 1126], [5, 730], [66, 1463], [30, 752], [34, 569], [1234, 7840], [7, 5254], [43, 5604]]) {
    const drive = ruined(placeAt(new Course(code), s, 0, 10, 'free'));
    drive.recover();
    for (let i = 0; i < 360; i++) drive.step(botInput(drive), DT);
    assert.ok(drive.spot.s - s > 15, `${code}번 길 ${s} m에서 ${(drive.spot.s - s).toFixed(1)} m`);
  }
});

test('다시 보기는 그때까지 망가진 모습을 보여 준다', () => {
  const tape = new Tape(), course = new Course(42);
  course.road.extend(3000);
  const p = course.road.samples.find((q) => q.rail === 1 && q.s > 100 && Math.abs(q.k) < 0.004)!;
  const drive = placeAt(course, p.s, 0, 12, 'free', 0.6), idle: Controls = { steer: 0, throttle: 0, brake: 0 };
  let hitAt = 0;
  for (let t = 0; t < 2; t += DT) {
    drive.step(idle, DT);
    tape.record(drive, DT);
    if (!hitAt && drive.damage.dents.length) hitAt = tape.length;
  }
  assert.ok(hitAt > 0.2 && hitAt < 1.5, `${hitAt}`);
  assert.equal(tape.at(hitAt - 0.1).damage, INTACT);
  assert.ok(tape.at(hitAt + 0.1).damage.dents.length > 0);
});

test('문을 박으면 그 문만 들어가고, 롤케이지가 뚫고 나올 만큼은 아니다', () => {
  const { body } = buildOwnShell(), hurt = crush(body, addDent(INTACT, 0.94, 0, -1, 0, 60));
  const from = body.getAttribute('position'), to = hurt.getAttribute('position');
  let most = 0;
  for (let i = 0; i < from.count; i++) {
    const by = from.getX(i) - to.getX(i);
    if (from.getX(i) < 0.2) assert.equal(by, 0);
    most = Math.max(most, by);
    assert.ok(Number.isFinite(to.getX(i) + to.getY(i) + to.getZ(i)));
  }
  assert.ok(most > 0.05 && most <= 0.12, `${most}`);
});

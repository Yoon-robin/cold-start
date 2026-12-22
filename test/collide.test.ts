import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Course, Drive } from '../src/sim/drive.ts';
import { LAMP_GAP, lampSide, POLE_LAT, POST_GAP, POST_LAT, START, STEP } from '../src/sim/road.ts';

const COAST = { steer: 0, throttle: 0, brake: 0, handbrake: false };
const TICK = 1 / 240;

function placeAt(course: Course, s: number, lat: number, speed: number): Drive {
  const drive = new Drive('endless', course);
  drive.road.extend(s + 300);
  const p = drive.road.at(s);
  Object.assign(drive.car, { x: p.x + Math.cos(p.psi) * lat, z: p.z + Math.sin(p.psi) * lat, psi: p.psi, vx: speed, gear: 2 });
  drive.spot = drive.road.locate(drive.car.x, drive.car.z, Math.round((s - START) / STEP));
  drive.started = true;
  return drive;
}

test('난간이 시작되는 곳에서 차가 옆으로 순간 이동하지 않는다', () => {
  const course = new Course(42);
  course.road.extend(2500);
  const starts = course.road.samples.filter((p, i, all) => i > 0 && p.s > 60 && p.rail && !all[i - 1].rail && !p.tunnel);
  assert.ok(starts.length >= 3);
  let most = 0;
  for (const p of starts) for (const lat of [4.6, 5.3, 6]) {
    const drive = placeAt(course, p.s - 6, lat * p.rail, 18);
    for (let i = 0; i < 180 && !drive.outcome; i++) {
      const { x, z, vx, vy } = drive.car;
      drive.step(COAST, TICK);
      most = Math.max(most, Math.hypot(drive.car.x - x, drive.car.z - z) - Math.hypot(vx, vy) * TICK);
    }
  }
  assert.ok(most < 0.1, `한 걸음에 ${most.toFixed(2)} m`);
});

test('터널 입구 옆의 벽은 뚫고 지나갈 수 없다', () => {
  for (const seed of [42, 1234]) {
    const course = new Course(seed);
    course.road.extend(2500);
    const tunnel = course.road.notes.find((n) => n.kind === 'tunnel')!;
    for (const lat of [-12, -8, 8, 12]) {
      const fast = placeAt(course, tunnel.s - 5, lat, 20);
      for (let i = 0; i < 240 && !fast.outcome; i++) fast.step(COAST, TICK);
      assert.equal(fast.outcome?.kind, 'crash', `길 ${seed}, 옆으로 ${lat} m`);
      const slow = placeAt(course, tunnel.s - 5, lat, 7);
      for (let i = 0; i < 480 && !slow.outcome; i++) slow.step({ ...COAST, throttle: 1 }, TICK);
      assert.ok(slow.outcome || slow.spot.s < tunnel.s + 1, `길 ${seed}, 옆으로 ${lat} m, 느리게 들어감 ${slow.spot.s - tunnel.s}`);
    }
  }
});

test('가로등은 뚫고 지나갈 수 없다', () => {
  const course = new Course(42);
  course.road.extend(2500);
  const lit = course.road.samples.filter((p) => p.s > 60 && p.s % LAMP_GAP === 0 && p.isLit && !p.tunnel);
  assert.ok(lit.length >= 5);
  for (const p of lit.slice(0, 5)) {
    const lat = lampSide(p) * POLE_LAT;
    const fast = placeAt(course, p.s - 5, lat, 16);
    for (let i = 0; i < 240 && !fast.outcome; i++) fast.step(COAST, TICK);
    assert.deepEqual(fast.outcome, { kind: 'crash', cause: 'lamp' }, `${p.s} m의 가로등`);
    const slow = placeAt(course, p.s - 5, lat, 4);
    for (let i = 0; i < 240 && !slow.outcome; i++) slow.step(COAST, TICK);
    assert.ok(!slow.outcome && slow.spot.s < p.s, `${p.s} m의 가로등, 느리게 ${slow.spot.s.toFixed(1)}`);
  }
});

test('뒤로 미끄러질 때 브레이크를 밟으면 선다', () => {
  const drive = placeAt(new Course(42), 30, 0, -10);
  for (let i = 0; i < 60 * 4 && drive.car.vx < -0.7; i++) drive.step({ ...COAST, brake: 1 }, 1 / 60);
  assert.ok(drive.car.vx > -0.7, `아직 ${drive.car.vx.toFixed(1)} m/s`);
});

test('후진으로 움직여도 시계가 간다', () => {
  const drive = new Drive('sprint', new Course(42));
  for (let i = 0; i < 60; i++) drive.step({ ...COAST, brake: 1 }, 1 / 60);
  assert.ok(drive.started && drive.time > 0.9);
});

test('눈 쌓인 비탈에 멈춰도 길로 기어 올라온다', () => {
  for (const seed of [99, 261222]) for (const lat of [8, 11]) {
    const drive = placeAt(new Course(seed), 252, lat, 0);
    drive.car.psi -= 1.2;
    let time = 0;
    for (; time < 12 && !drive.outcome && drive.spot.lat > 3; time += 1 / 60) drive.step({ ...COAST, throttle: 1 }, 1 / 60);
    assert.ok(drive.spot.lat <= 3, `길 ${seed}, 옆으로 ${lat} m에서 출발해 ${drive.spot.lat.toFixed(1)} m에 멈춤`);
  }
});

test('길가의 봉은 밟을 때마다 한 번만 울리고 차를 막지 않는다', () => {
  const course = new Course(42);
  course.road.extend(900);
  const post = course.road.samples.find((p) => p.s > 100 && p.s % POST_GAP === 0 && !p.rail && !p.tunnel && Math.abs(p.k) < 0.001);
  assert.ok(post);
  const drive = placeAt(course, post.s - 6, POST_LAT, 14);
  let knocks = 0;
  while (drive.spot.s < post.s + 6 && !drive.outcome) {
    const before = drive.speed;
    drive.step(COAST, TICK);
    if (!drive.impacts.some((h) => h.what === 'post')) continue;
    knocks++;
    assert.ok(before - drive.speed < 0.3, `눈밭에서 줄어드는 만큼만 느려져야 해요: ${before} → ${drive.speed}`);
  }
  assert.equal(knocks, 1);
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Course, Drive } from '../src/sim/drive.ts';
import { LAMP_GAP, lampSide, POLE_LAT, POST_GAP, POST_LAT, START, STEP } from '../src/sim/road.ts';

const COAST = { steer: 0, throttle: 0, brake: 0 };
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
      const fast = placeAt(course, tunnel.s - 5, lat, 30);
      for (let i = 0; i < 240 && !fast.outcome; i++) fast.step(COAST, TICK);
      assert.deepEqual(fast.outcome, { kind: 'crash', cause: 'wall' }, `길 ${seed}, 옆으로 ${lat} m`);
      const medium = placeAt(course, tunnel.s - 5, lat, 9.5);
      for (let i = 0; i < 240; i++) medium.step(COAST, TICK);
      assert.ok(!medium.outcome && medium.spot.s < tunnel.s && medium.speed < 7);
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
    const fast = placeAt(course, p.s - 5, lat, 28);
    for (let i = 0; i < 240 && !fast.outcome; i++) fast.step(COAST, TICK);
    assert.deepEqual(fast.outcome, { kind: 'crash', cause: 'lamp' }, `${p.s} m의 가로등`);
    const medium = placeAt(course, p.s - 5, lat, 9.5);
    for (let i = 0; i < 240 && !medium.impacts.some((h) => h.what === 'lamp'); i++) medium.step(COAST, TICK);
    assert.ok(!medium.outcome && medium.impacts.some((h) => h.what === 'lamp') && medium.speed < 7);
    const slow = placeAt(course, p.s - 5, lat, 4);
    for (let i = 0; i < 240 && !slow.outcome; i++) slow.step(COAST, TICK);
    assert.ok(!slow.outcome && slow.spot.s < p.s, `${p.s} m의 가로등, 느리게 ${slow.spot.s.toFixed(1)}`);
  }
});

test('나무에 시속 32 km를 넘게 들이받으면 끝나고, 그보다 느리면 감속하고 돈다', () => {
  const course = new Course(1);
  const tree = course.forest.cell(0, -1).find((t) => t.radius && t.x < 10 && t.z < -5)!;
  for (const speed of [8.5, 9.5]) {
    const d = placeAt(course, -tree.z - 2.21 - tree.radius, tree.x, speed);
    d.step(COAST, TICK);
    assert.ok(d.impacts.some((h) => h.what === 'tree'));
    if (speed === 9.5) assert.deepEqual(d.outcome, { kind: 'crash', cause: 'tree' });
    else assert.ok(!d.outcome && d.speed < speed * 0.8 && Math.abs(d.car.r) > 0.1);
  }
});

test('저속으로 범퍼 한가운데에 기둥이 걸려도 밟으면 빠져나온다', () => {
  for (const speed of [1, 4, 8]) {
    const d = placeAt(new Course(1), LAMP_GAP - 2.3, POLE_LAT, speed);
    let hits = 0;
    for (let i = 0; i < 180; i++) {
      d.step({ ...COAST, throttle: 1 }, 1 / 60);
      hits += d.impacts.filter((h) => h.what === 'lamp').length;
    }
    assert.ok(!d.outcome && hits > 0 && hits <= 3 && d.spot.s > LAMP_GAP && d.speed > 1);
  }
});

test('터널 벽에 비스듬히 스치면 속도를 잃고 계속 달리고, 깊이 꺾여 박으면 끝난다', () => {
  const course = new Course(42);
  course.road.extend(2500);
  const s = course.road.notes.find((n) => n.kind === 'tunnel')!.s + 10;
  const deep = placeAt(course, s, 2, 25);
  deep.car.psi += 0.6;
  for (let i = 0; i < 60 && !deep.outcome; i++) deep.step(COAST, TICK);
  assert.deepEqual(deep.outcome, { kind: 'crash', cause: 'wall' });
  const d = placeAt(course, s, 2, 25);
  d.car.psi += 0.3;
  let most = 0;
  for (let i = 0; i < 120; i++) {
    d.step(COAST, TICK);
    for (const h of d.impacts) if (h.what === 'wall') most = Math.max(most, h.speed);
    assert.ok(Math.abs(d.spot.lat) < 4.9);
  }
  assert.ok(!d.outcome && most > 4 && d.spot.s > s + 5 && d.speed > 5 && d.speed < 24);
});

test('굽이 바깥으로 흐르면 눈둑이 받아 주고 길 위보다 뒤처진다', () => {
  for (const seed of [42, 34]) {
    const course = new Course(seed);
    const side = -Math.sign(course.road.at(92).k);
    const road = placeAt(course, 92, 0, 14), wide = placeAt(course, 92, side * 3.65, 14);
    let far = 0;
    for (const d of [road, wide]) {
      d.car.psi -= side * 0.28;
      d.car.vy = side * 7.7;
      for (let i = 0; i < 90; i++) {
        d.step({ ...COAST, steer: -side }, 1 / 60);
        if (d === wide) far = Math.max(far, side * d.spot.lat);
        assert.ok(!d.outcome && d.impacts.every((h) => h.what === 'post'));
      }
    }
    assert.ok(far > 4 && far < 5 && Math.abs(wide.spot.lat) < 2);
    assert.ok(wide.speed > 5 && wide.speed < road.speed - 2 && wide.distance < road.distance - 3);
  }
});

test('눈둑 너머 깊은 눈에서도 길을 너무 멀리 벗어나면 끝난다', () => {
  const d = placeAt(new Course(1), 0, 3.5, 8);
  d.car.psi = Math.PI / 2;
  for (let i = 0; i < 60; i++) d.step({ ...COAST, throttle: 1 }, 1 / 60);
  assert.ok(!d.outcome && d.spot.lat > 5 && d.speed < 9, `${d.outcome?.kind} ${d.spot.lat.toFixed(1)} m, ${d.speed.toFixed(1)} m/s`);
  const lost = placeAt(new Course(1), 0, 26.1, 0);
  lost.step(COAST, TICK);
  assert.deepEqual(lost.outcome, { kind: 'crash', cause: 'lost' });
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

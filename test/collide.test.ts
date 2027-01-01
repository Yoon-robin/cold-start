import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Course, Drive } from '../src/sim/drive.ts';
import { LAMP_GAP, lampSide, POLE_LAT, POST_GAP, POST_LAT, RAIL_LAT, railAt } from '../src/sim/road.ts';
import { botInput } from './bot.ts';
import { placeAt } from './place.ts';

const COAST = { steer: 0, throttle: 0, brake: 0 };
const TICK = 1 / 240;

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

test('난간은 어느 쪽에서도 뚫거나 걸치고 지나갈 수 없다', () => {
  for (const seed of [42, 1234]) {
    const course = new Course(seed);
    course.road.extend(2500);
    const starts = course.road.samples.filter((p, i, all) => i > 0 && p.s > 60 && p.rail && !all[i - 1].rail && !all[i - 1].tunnel);
    assert.ok(starts.length >= 3);
    for (const p of starts) for (const lat of [4.8, 5.6, 6.3, 7.5]) for (const turn of [-0.3, 0, 0.3]) for (const speed of [6, 18]) {
      const drive = placeAt(course, p.s - 7, lat * p.rail, speed, 'endless', turn * p.rail);
      for (let i = 0; i < 1200 && !drive.outcome; i++) {
        drive.step({ ...COAST, throttle: drive.speed < 8 ? 1 : 0 }, TICK);
        const { car, road } = drive, sin = Math.sin(car.psi), cos = Math.cos(car.psi);
        const over = [[2.1, 0.85], [2.1, -0.85], [-2.1, 0.85], [-2.1, -0.85]].flatMap(([fx, fy]) => {
          const spot = road.locate(car.x + sin * fx + cos * fy, car.z - cos * fx + sin * fy, drive.spot.index);
          const q = road.samples[spot.index];
          return q.rail ? [spot.lat * q.rail - railAt(spot.s, q.railFrom).lat] : [];
        });
        assert.ok(Math.min(...over) > -0.4 || Math.max(...over) < 0.4, `길 ${seed}, ${p.s} m, 옆으로 ${lat} m, ${turn} rad: ${Math.min(...over).toFixed(2)}~${Math.max(...over).toFixed(2)} m, 난간 ${drive.spot.s - p.railFrom} m`);
      }
    }
  }
});

test('난간은 닿은 자리의 난간이 뻗은 쪽에 똑바로 밀어낸다', () => {
  const course = new Course(42);
  course.road.extend(2500);
  const starts = course.road.samples.filter((p, i, all) => i > 0 && p.s > 60 && p.rail && !all[i - 1].rail && !all[i - 1].tunnel);
  let count = 0;
  for (const { s, rail, railFrom } of starts) {
    const drive = placeAt(course, s + 1, rail * 4.4, 15, 'endless', rail * 0.12);
    for (let i = 0; i < 240 && !drive.impacts.some((m) => m.what === 'rail'); i++) drive.step(COAST, TICK);
    const hit = drive.impacts.find((m) => m.what === 'rail');
    if (!hit) continue;
    count++;
    const { road } = drive, spot = road.locate(hit.x, hit.z, drive.spot.index);
    const [a, b] = [-1, 1].map((d) => { const p = road.at(spot.s + d), lat = rail * railAt(p.s, railFrom).lat; return { x: p.x + Math.cos(p.psi) * lat, z: p.z + Math.sin(p.psi) * lat }; });
    const along = ((b.x - a.x) * hit.nx + (b.z - a.z) * hit.nz) / Math.hypot(b.x - a.x, b.z - a.z);
    assert.ok(Math.abs(along) < 0.06, `${s} m: ${along.toFixed(3)}`);
  }
  assert.ok(count >= 3);
});

test('터널 벽에 이어진 난간은 벌어지지 않고, 가로등은 난간 쪽에 서지 않는다', () => {
  let joined = 0;
  for (const seed of [7, 42, 1234, 31337]) {
    const { road } = new Course(seed);
    road.extend(6000);
    road.samples.forEach((p, i, all) => {
      if (!p.rail) return;
      assert.notEqual(lampSide(p), p.rail);
      if (!all[i - 1]?.tunnel) return;
      joined++;
      assert.equal(railAt(p.s, p.railFrom).lat, RAIL_LAT);
    });
  }
  assert.ok(joined > 0);
});

test('난간 바깥에 있는 차는 난간을 뚫고 길로 들어오지 못한다', () => {
  const course = new Course(42);
  course.road.extend(2500);
  const { samples } = course.road;
  const middles = samples.filter((p, i) => p.s > 60 && p.rail && p.s - p.railFrom === 21 && samples[i + 10]?.rail === p.rail);
  assert.ok(middles.length >= 3);
  for (const p of middles) for (const speed of [3, 9]) {
    const drive = placeAt(course, p.s, 6.6 * p.rail, speed, 'endless', -0.5 * p.rail);
    for (let i = 0; i < 480 && !drive.outcome; i++) {
      drive.step({ ...COAST, throttle: 1 }, TICK);
      if (samples[drive.spot.index].rail !== p.rail) break;
      assert.ok(drive.spot.lat * p.rail > RAIL_LAT, `${p.s} m, ${speed} m/s: 옆으로 ${(drive.spot.lat * p.rail).toFixed(2)} m`);
    }
  }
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
      // 박은 뒤에는 비탈을 도로 미끄러져 내려오며 빨라져서, 박은 바로 그때의 빠르기를 봐요.
      let after = Infinity;
      for (let i = 0; i < 240; i++) { medium.step(COAST, TICK); if (medium.impacts.some((h) => h.what === 'wall')) after = Math.min(after, medium.speed); }
      assert.ok(!medium.outcome && medium.spot.s < tunnel.s && after < 5, `길 ${seed}, 옆으로 ${lat} m, 박은 뒤 ${after}`);
      const slow = placeAt(course, tunnel.s - 5, lat, 7);
      for (let i = 0; i < 480 && !slow.outcome; i++) slow.step({ ...COAST, throttle: 1 }, TICK);
      assert.ok(slow.outcome || slow.spot.s < tunnel.s + 1, `길 ${seed}, 옆으로 ${lat} m, 느리게 들어감 ${slow.spot.s - tunnel.s}`);
    }
  }
});

test('가로등은 뚫고 지나갈 수 없다', () => {
  const course = new Course(42);
  course.road.extend(2500);
  // 급한 굽이에서는 곧장 굴러간 차가 기둥에 닿기 전에 비탈로 미끄러져요.
  const lit = course.road.samples.filter((p) => p.s > 60 && p.s % LAMP_GAP === 0 && p.isLit && !p.tunnel && Math.abs(p.k) < 0.02);
  assert.ok(lit.length >= 10);
  for (const p of lit.slice(0, 10)) {
    const lat = lampSide(p) * POLE_LAT;
    const fast = placeAt(course, p.s - 5, lat, 28);
    for (let i = 0; i < 240 && !fast.outcome; i++) fast.step(COAST, TICK);
    assert.deepEqual(fast.outcome, { kind: 'crash', cause: 'lamp' }, `${p.s} m의 가로등`);
    const medium = placeAt(course, p.s - 3.5, lat, 9.5);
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
    // 밖으로 더 나가지 않고 안으로 돌아오는 중이어야 해요.
    assert.ok(far > 4 && far < 5 && side * wide.spot.lat < far - 1, `길 ${seed}: 가장 멀리 ${far}, 지금 ${side * wide.spot.lat}`);
    assert.ok(wide.speed > 5 && wide.speed < road.speed && wide.distance < road.distance - 1, `길 ${seed}: ${wide.speed} ${road.speed} ${wide.distance} ${road.distance}`);
  }
});

test('핸들을 놓고 바깥으로 흐를 때 눈둑에 기댄 쪽이 길 위보다 훨씬 느리다', () => {
  for (const seed of [42, 34]) {
    const course = new Course(seed), side = -Math.sign(course.road.at(92).k);
    const [road, bank] = [0, side * 3.65].map((lat) => {
      const d = placeAt(course, 92, lat, 14);
      d.car.psi -= side * 0.28;
      d.car.vy = side * 7.7;
      for (let i = 0; i < 90; i++) d.step(COAST, 1 / 60);
      return d;
    });
    assert.ok(bank.speed < road.speed - 2 && bank.distance < road.distance - 2, `길 ${seed}: ${bank.speed} ${road.speed} ${bank.distance} ${road.distance}`);
  }
});

test('드리프트하는 뒤를 눈둑에 살짝 기대면 길에 남고, 세게 박거나 흘리지 않으면 받아 주지 않는다', () => {
  const course = new Course(42), inside = Math.sign(course.road.at(92).k);
  const lean = (out: number, slip: number) => {
    const d = placeAt(course, 92, -inside * 2.7, 0), { car } = d, speed = 14;
    car.psi += inside * (slip - Math.asin(out / speed));
    car.vx = speed * Math.cos(slip);
    car.vy = -inside * speed * Math.sin(slip);
    d.step({ ...COAST, steer: inside, throttle: 1 }, TICK);
    return d.lean * -inside;
  };
  const gentle = lean(1.5, 0.7);
  assert.ok(gentle > 0.1, `살짝: ${gentle.toFixed(2)}`);
  assert.ok(lean(6, 0.7) === 0 && lean(1.5, 0.1) === 0 && lean(-1.5, 0.7) === 0);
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

test('난간에 기대어 달리면 느려지고, 떨어지면 곧 놓아준다', () => {
  const course = new Course(1234);
  course.road.extend(3400);
  const all = course.road.samples;
  const p = all.find((q, i) => q.s > 300 && q.rail && all.slice(i, i + 60).every((o) => o.rail === q.rail && Math.abs(o.k) < 0.008 && !o.tunnel));
  assert.ok(p);
  const run = (from: number, steer?: number) => {
    const drive = placeAt(course, p.s, from * p.rail, 21, 'sprint', p.rail * 0.04);
    let most = 0;
    for (let i = 0; i < 180; i++) { drive.step(steer ? { steer: steer * p.rail, throttle: 1, brake: 0 } : botInput(drive), 1 / 60); most = Math.max(most, drive.scrape.force); }
    assert.equal(drive.outcome, null);
    return { drive, most };
  };
  const rider = run(3.3, 0.5), free = run(0);
  assert.ok(rider.most > 0.8 && free.most === 0, `${rider.most} ${free.most}`);
  assert.equal(Math.sign(rider.drive.scrape.fy), p.rail);
  // 난간에 기대어 비스듬히 끌려가는 것은 드리프트로 세지 않아요.
  const lean = placeAt(course, p.s, 3.3 * p.rail, 21, 'free', p.rail * 0.04);
  for (let i = 0; i < 180; i++) {
    lean.step({ steer: 0.5 * p.rail, throttle: 1, brake: 0 }, 1 / 60);
    if (lean.scrape.force > 0.5) assert.equal(lean.slide, 0);
  }
  // 갇힌 것처럼 멈추지는 않아야 해요.
  assert.ok(rider.drive.speed < free.drive.speed * 0.85 && rider.drive.speed > 8, `${rider.drive.speed} ${free.drive.speed}`);
  for (let i = 0; i < 90; i++) rider.drive.step({ steer: -0.5 * p.rail, throttle: 1, brake: 0 }, 1 / 60);
  assert.equal(rider.drive.scrape.force, 0);
  // 결승을 지나 스스로 서는 동안에도 풀려야 소리와 불티가 남지 않아요.
  const done = run(3.3, 0.5).drive;
  done.outcome = { kind: 'finish' };
  for (let i = 0; i < 480; i++) done.step({ steer: 0, throttle: 0, brake: 0 }, 1 / 60);
  assert.equal(done.scrape.force, 0);
});

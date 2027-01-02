import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Course, Drive, gazeAlong, steerAlong, turnHead } from '../src/sim/drive.ts';
import { Caller, findFast, findNext, isCornerOf, paceOf, wasTooFast, type Corner } from '../src/sim/notes.ts';
import { CELL } from '../src/sim/forest.ts';
import { coverHeight, type Note, type Road } from '../src/sim/road.ts';
import { botInput } from './bot.ts';
import { placeAt } from './place.ts';

const COAST = { steer: 0, throttle: 0, brake: 0 };
const TICK = 1 / 60;

test('시계는 페달을 처음 밟은 때부터 간다', () => {
  const drive = new Drive('sprint', new Course(42));
  for (let i = 0; i < 120; i++) drive.step({ ...COAST, steer: 1 }, TICK);
  assert.equal(drive.time, 0);
  for (let i = 0; i < 60; i++) drive.step({ ...COAST, throttle: 1 }, TICK);
  assert.ok(Math.abs(drive.time - 1) < 0.01);
});

test('결과에 나오는 최고 속도는 달리는 동안 가장 빨랐던 속도다', () => {
  const drive = new Drive('sprint', new Course(42));
  let most = 0;
  for (let i = 0; i < 1800; i++) { drive.step(botInput(drive), TICK); most = Math.max(most, drive.speed); }
  assert.ok(most > 12 && drive.speed < most);
  assert.equal(drive.topSpeed, most);
});

test('사고가 나면 밟고 있던 페달이 풀려 브레이크등이 꺼진다', () => {
  const drive = placeAt(new Course(42), 100, 0, 20);
  drive.step({ ...COAST, brake: 1 }, TICK);
  assert.ok(drive.car.brake > 0);
  drive.outcome = { kind: 'crash', cause: 'tree' };
  drive.step({ ...COAST, brake: 1 }, TICK);
  assert.equal(drive.car.brake, 0);
});

test('출발선 뒤로 계속 후진하면 길을 벗어난 것으로 끝난다', () => {
  const drive = placeAt(new Course(42), -55, 0, 0, 'sprint');
  for (let i = 0; i < 1200 && !drive.outcome; i++) drive.step({ ...COAST, brake: 1 }, TICK);
  assert.deepEqual(drive.outcome, { kind: 'crash', cause: 'lost' });
  assert.ok(Math.abs(drive.spot.lat) < 4, '길 위에서 끝나야 해요');
});

test('같은 자리에서도 "무한 주행"은 새로 쌓인 눈 때문에 "정상까지"보다 차가 덜 선다', () => {
  for (const [code, s] of [[42, 2580], [7, 2302]]) {
    const [endless, sprint] = (['endless', 'sprint'] as const).map((mode) => {
      const drive = placeAt(new Course(code), s, 0, 24, mode);
      for (let i = 0; i < 90; i++) drive.step({ ...COAST, brake: 1 }, TICK);
      assert.equal(drive.outcome, null);
      return drive.speed;
    });
    assert.ok(endless - sprint > 0.1, `${code}: ${endless.toFixed(2)} / ${sprint.toFixed(2)}`);
  }
});

test('같은 브레이크에도 빙판에서는 덜 서고, 눈이 안 쌓인 터널에서는 더 선다', () => {
  for (const code of [42, 1234]) {
    const course = new Course(code);
    course.road.extend(9000);
    const { notes } = course.road, ice = notes.find((n) => n.kind === 'ice' && n.end - n.s > 25)!, tunnel = notes.find((n) => n.kind === 'tunnel')!;
    const lost = (s: number) => {
      const drive = placeAt(course, s, 0, 14, 'sprint');
      for (let i = 0; i < 60; i++) drive.step({ ...COAST, brake: 1 }, TICK);
      return 14 - drive.speed;
    };
    const [icy, snowy, dry] = [ice.s + 6, 10, tunnel.s + 12].map(lost);
    assert.ok(icy < snowy * 0.7 && dry > snowy * 1.1, `${code}: 빙판 ${icy.toFixed(1)}, 눈길 ${snowy.toFixed(1)}, 터널 ${dry.toFixed(1)}`);
  }
});

test('운전 보조를 끄면 같은 조작에 뒤가 더 크게 흐른다', () => {
  const [on, off] = (['normal', 'off'] as const).map((assist) => {
    const drive = placeAt(new Course(42), 100, 0, 17);
    drive.assist = assist;
    let most = 0;
    for (let i = 0; i < 150; i++) { drive.step({ steer: 1, throttle: 1, brake: 0 }, TICK); most = Math.max(most, drive.slideAngle); }
    return most;
  });
  assert.ok(off > on * 1.15, `켬 ${on.toFixed(2)}, 끔 ${off.toFixed(2)}`);
});

test('운전 보조가 켜져 있으면 가속을 늘 밟고 있어도 굽이 앞에서 차가 줄여 정상까지 간다', () => {
  const run = (code: number, assist: 'off' | 'normal' | 'high') => {
    const drive = new Drive('sprint', new Course(code));
    drive.assist = assist;
    for (let i = 0; i < 60 * 260 && !drive.outcome; i++) drive.step({ steer: steerAlong(drive.road, drive.car, drive.spot.s), throttle: 1, brake: 0 }, TICK);
    return drive.outcome?.kind;
  };
  const codes = [1234, 77, 4242, 5150, 8080, 42];
  assert.deepEqual(codes.map((code) => run(code, 'high')), codes.map(() => 'finish'));
  assert.ok(codes.filter((code) => run(code, 'normal') === 'finish').length >= 5, '보통도 못 돌 빠르기에서는 거들어요');
  assert.ok(codes.filter((code) => run(code, 'off') === 'finish').length <= 2, '끄면 직접 줄여야 해요');
});

test('대신 줄일 때도 직접 더 세게 밟은 브레이크가 이기고, 굽이가 멀면 가속을 그대로 둔다', () => {
  const course = new Course(42);
  course.road.extend(2500);
  const bend = course.road.notes.find((note) => note.kind === 'corner' && note.grade < 4 && note.s > 300)!;
  const press = (s: number, kmh: number, brake: number) => {
    const drive = placeAt(course, s, 0, kmh / 3.6);
    drive.assist = 'high';
    drive.step({ steer: 0, throttle: Number(!brake), brake }, TICK);
    return drive.car;
  };
  assert.ok(press(bend.s - 10, 110, 0).brake >= 0.59);
  assert.equal(press(bend.s - 10, 110, 0).throttle, 0);
  assert.equal(press(bend.s - 10, 110, 1).brake, 1);
  assert.equal(press(bend.s - 10, 20, 0).brake, 0);
  assert.ok(press(bend.s - 10, 20, 0).throttle > 0);
});

test('늦게 보고 키를 켜고 끄기만 하며 가속을 늘 밟는 사람도 "보통"으로 정상까지 간다', () => {
  let arrived = 0;
  for (let code = 1; code <= 8; code++) {
    const drive = new Drive('sprint', new Course(code * 911)), late: number[] = [];
    let steer = 0, held = 1;
    while (!drive.outcome && drive.time < 240) {
      const { car, spot, speed, road } = drive, look = road.at(spot.s + 7 + speed * 0.8), aim = Math.atan2(look.x - car.x, car.z - look.z) - car.psi, off = Math.atan2(Math.sin(aim), Math.cos(aim));
      const want = Math.abs(off) < 0.07 ? 0 : Math.sign(off);
      held += TICK;
      if (want !== steer && held > 0.2) { steer = want; held = 0; }
      late.push(steer);
      // 0.3초 전에 정한 대로 꺾어요.
      drive.step({ steer: late.length > 18 ? late.shift()! : 0, throttle: 1, brake: 0, isKey: true }, TICK);
    }
    arrived += Number(drive.outcome?.kind === 'finish');
  }
  assert.ok(arrived >= 7, `길 8개 가운데 ${arrived}개`);
});

test('헤어핀의 한가운데를 지나도 다 돌 때까지는 못 버틸 만큼 빨라지게 두지 않는다', () => {
  const course = new Course(42);
  course.road.extend(9000);
  const bend = course.road.notes.find((note) => note.kind === 'corner' && note.grade === 0 && note.s > 300) as Corner;
  for (const assist of ['normal', 'high'] as const) {
    const drive = placeAt(course, (bend.s + bend.end) / 2 + 4, 0, 11);
    drive.assist = assist;
    for (let i = 0; i < 12; i++) drive.step({ steer: bend.side, throttle: 1, brake: 0 }, TICK);
    assert.ok(drive.car.throttle === 0 && drive.car.brake > 0.1, `${assist}: 가속 ${drive.car.throttle}, 브레이크 ${drive.car.brake}`);
  }
});

test('"보통"은 표지보다 조금 빠른 만큼은 그냥 두고, 못 돌 만큼 빠를 때만 살짝 줄인다', () => {
  const course = new Course(42);
  course.road.extend(9000);
  const bend = course.road.notes.find((note) => note.kind === 'corner' && note.grade === 5 && note.s > 300) as Corner;
  const press = (assist: 'normal' | 'high', over: number) => {
    const drive = placeAt(course, bend.s - 1, 0, (paceOf(bend) * over) / 3.6);
    drive.assist = assist;
    for (let i = 0; i < 5; i++) drive.step({ steer: 0, throttle: 1, brake: 0 }, TICK);
    return { throttle: drive.car.throttle, brake: drive.car.brake, pressed: drive.pressed };
  };
  const calm = press('normal', 1.12), fast = press('normal', 1.5), high = press('high', 1.12);
  assert.ok(calm.throttle > 0.3 && calm.brake === 0, `조금 빠름 ${JSON.stringify(calm)}`);
  assert.ok(high.throttle < calm.throttle && high.brake > 0, `높음 ${JSON.stringify(high)}`);
  assert.ok(fast.brake > 0.2 && fast.brake < 0.35, `많이 빠름 ${JSON.stringify(fast)}`);
  assert.equal(fast.pressed, 0, '차가 밟은 것은 발로 밟은 것이 아니에요');
});

test('터널을 나온 쪽에서 돌아와도 입구 옆의 벽은 뚫고 지나갈 수 없다', () => {
  const course = new Course(42);
  course.road.extend(2500);
  const tunnel = course.road.notes.find((n) => n.kind === 'tunnel')!;
  for (const lat of [-8, 8]) {
    const drive = placeAt(course, tunnel.end + 5, lat, 30, 'endless', Math.PI);
    for (let i = 0; i < 60 && !drive.outcome; i++) drive.step(COAST, TICK);
    assert.deepEqual(drive.outcome, { kind: 'crash', cause: 'wall' }, `옆으로 ${lat} m`);
  }
});

const corner = (s: number, side: -1 | 1): Note => ({ kind: 'corner', s, end: s + 30, side, grade: 2, isLong: false });
const roadWith = (...notes: Note[]) => ({ notes }) as unknown as Road;

test('바로 이어지는 굽이는 한 번에 부르고, 떨어진 굽이는 따로 부른다', () => {
  const near = new Caller(), far = new Caller();
  assert.equal(near.next(roadWith(corner(50, 1), corner(90, -1)), 40, 20), '우 이, 이어서 좌 이');
  assert.equal(far.next(roadWith(corner(50, 1), corner(120, -1)), 40, 20), '우 이');
});

test('이미 지나온 굽이는 뒤늦게 부르지 않는다', () => {
  const caller = new Caller(), road = roadWith(corner(50, 1), corner(120, -1), corner(400, 1));
  assert.equal(caller.next(road, 200, 20), null);
  assert.equal(caller.next(road, 200, 20), null);
  assert.equal(caller.next(road, 340, 20), '육십, 우 이');
});

test('굽이 표지는 굽이 한가운데까지, 터널 표지는 들어설 때까지 남는다', () => {
  const road = roadWith(corner(100, 1), { kind: 'tunnel', s: 200, end: 300 }, corner(400, -1));
  const kinds = (s: number) => findNext(road, s, 2).map((n) => n.s);
  assert.deepEqual([kinds(110), kinds(120), kinds(199), kinds(201)], [[100, 200], [200, 400], [200, 400], [400]]);
});

test('브레이크 없이 달리다 난 사고는 굽이 탓으로 알리고, 알려 준 속도로 들어가면 그 굽이를 지나가요', () => {
  /** limit(m/s)이 있으면 그 굽이 앞에서 그만큼 줄여요. */
  const run = (code: number, slow?: { from: number; to: number; limit: number }): Drive => {
    const drive = new Drive('sprint', new Course(code));
    drive.assist = 'off';
    for (let t = 0; t < 240 && !drive.outcome && !(slow && drive.spot.s > slow.to); t += 1 / 60) {
      const isHeld = slow !== undefined && drive.spot.s > slow.from - 90 && drive.speed ** 2 > slow.limit ** 2 + 6 * Math.max(0, slow.from - drive.spot.s);
      drive.step({ steer: steerAlong(drive.road, drive.car, drive.spot.s), throttle: isHeld ? 0 : 1, brake: isHeld ? 1 : 0 }, 1 / 60);
    }
    return drive;
  };
  let count = 0;
  for (let code = 4100; code < 4110; code++) {
    const { outcome, entry, spot } = run(code);
    if (outcome?.kind !== 'crash') continue;
    count++;
    assert.ok(entry && wasTooFast(entry, spot.s), `${code}번 길 ${Math.round(spot.s)} m`);
    const { corner } = entry;
    assert.equal(run(code, { from: corner.s, to: corner.end + 60, limit: paceOf(corner) / 3.6 }).outcome, null, `${code}번 길을 권장 속도로`);
    assert.equal(wasTooFast({ corner, speed: paceOf(corner) / 3.6 }, spot.s), false);
    assert.equal(wasTooFast(entry, corner.end + 200), false);
  }
  assert.ok(count >= 5, `사고 ${count}번`);
});

test('사고 난 굽이를 연습하면 그때만큼 빠르게 들어갈 수 있고, 권장 속도로 돌면 끝난다', () => {
  let count = 0;
  for (let code = 4100; code < 4106; code++) {
    const course = new Course(code), run = new Drive('sprint', course);
    run.assist = 'off';
    while (!run.outcome && run.time < 240) run.step({ steer: steerAlong(run.road, run.car, run.spot.s), throttle: 1, brake: 0 }, TICK);
    if (run.outcome?.kind !== 'crash' || !run.entry) continue;
    const { corner, speed } = run.entry;
    count++;
    const practise = (limit: number) => {
      const drive = Drive.practise(course, corner);
      drive.assist = 'off';
      while (!drive.outcome && drive.time < 60) {
        const isHeld = drive.speed ** 2 > limit ** 2 + 6 * Math.max(0, corner.s - drive.spot.s);
        drive.step({ steer: steerAlong(drive.road, drive.car, drive.spot.s), throttle: isHeld ? 0 : 1, brake: isHeld ? 1 : 0 }, TICK);
      }
      return drive;
    };
    const fast = practise(Infinity), calm = practise(paceOf(corner) / 3.6);
    assert.ok(fast.entry?.corner === corner && fast.entry.speed > speed * 0.8, `${code}번 길 ${fast.entry?.speed} < ${speed}`);
    // 바로 이어지는 굽이에 들어섰어도 연습한 굽이의 빠르기를 말해야 해요.
    assert.ok(calm.outcome?.kind === 'finish' && calm.entry?.corner === corner, `${code}번 길 ${calm.outcome?.kind}`);
    assert.ok(calm.spot.s > corner.end && calm.splits.length === 0 && calm.trace.length === 0);
  }
  assert.ok(count >= 3, `사고 ${count}번`);
});

test('시동을 거는 중에 밟아도 바로 걸리고, 시동은 달리는 힘과 시간을 바꾸지 않는다', () => {
  const course = new Course(42), cold = new Drive('sprint', course), warm = new Drive('sprint', course), dt = 1 / 60;
  cold.ignite();
  assert.ok(cold.isCranking && cold.rpm < 400 && !warm.isCranking);
  for (let i = 0; i < 18; i++) for (const d of [cold, warm]) d.step({ steer: 0, throttle: 0, brake: 0 }, dt);
  assert.ok(cold.isCranking);
  for (let i = 0; i < 300; i++) {
    for (const d of [cold, warm]) d.step({ steer: 0, throttle: 1, brake: 0 }, dt);
    assert.equal(cold.isCranking, false);
    // 밟자마자 걸린 엔진은 "부릉" 하고 힘을 내요.
    if (!i) assert.ok(cold.load > 0.9);
  }
  assert.deepEqual([cold.time, cold.car], [warm.time, warm.car]);
  assert.ok(Math.abs(cold.rpm - warm.rpm) < 1);
});

test('출발할 때 엔진 소리가 한 음에 멈춰 있지 않고 차가 가는 만큼 올라간다', () => {
  const drive = new Drive('sprint', new Course(42)), heard: number[] = [];
  while (drive.car.gear === 0 && drive.time < 5) { drive.step({ ...COAST, throttle: 1 }, TICK); heard.push(drive.rpm); }
  assert.ok(heard.length > 70 && Math.min(...heard) > 650, `${heard.length} ${Math.min(...heard)}`);
  // 0.3초 뒤부터 바퀴와 맞물려 기어를 바꿀 때까지
  for (let i = 18; i + 12 < heard.length; i += 6) assert.ok(heard[i + 12] > heard[i] + 60, `${(i / 60).toFixed(1)}초: ${heard[i].toFixed(0)} → ${heard[i + 12].toFixed(0)}`);
  assert.equal(drive.rpm, drive.car.rpm);
});

test('기어를 바꾸는 동안에는 엔진에 힘이 덜 실린다', () => {
  const drive = new Drive('sprint', new Course(42)), between: number[] = [];
  drive.assist = 'off';
  for (let i = 0; i < 60 * 6; i++) { drive.step({ ...COAST, throttle: 1 }, TICK); if (drive.car.shift > 0) between.push(drive.load); }
  assert.ok(between.length > 5 && Math.max(...between) < 0.2 && drive.load > 0.95);
});

test('가만히 두어도 시동은 1초쯤에 걸려, 한 번 치솟았다가 공회전으로 내려앉는다', () => {
  const drive = new Drive('sprint', new Course(42)), heard: number[] = [];
  drive.ignite();
  for (let i = 0; i < 60 * 5; i++) { drive.step({ steer: 0, throttle: 0, brake: 0 }, 1 / 60); heard.push(drive.isCranking ? 0 : drive.rpm); }
  const at = heard.findIndex((rpm) => rpm > 0) / 60;
  assert.ok(at > 0.8 && at < 1.2, `${at}초`);
  assert.ok(Math.max(...heard) > drive.car.rpm + 1000 && drive.load < 0.01 && drive.rpm - drive.car.rpm < 5);
  assert.equal(drive.time, 0);
});

for (const [name, half] of [['세로로 든 휴대폰', 0.45], ['세로로 든 태블릿', 0.56], ['네모난', 0.67], ['넓은', 0.78]] as const) test(`급한 굽이에서 갈 길이 ${name} 화면 안에 있다`, () => {
  // half는 가운데에서 옆으로 보이는 각(rad)이에요.
  let total = 0, lost = 0;
  for (const code of [21, 340, 777, 4242]) {
    const drive = new Drive('sprint', new Course(code)), { car, road } = drive;
    for (let i = 0, look = 0; i < 60 * 200 && !drive.outcome; i++) {
      // 빠르게 들어가 미끄러지며 도는 운전자. 얌전히 돌면 어디를 봐도 길이 보여요.
      drive.step(botInput(drive, 0.6), TICK);
      look += (gazeAlong(road, car, drive.spot.s, half) - look) * 5 * TICK;
      if (drive.speed < 6 || Math.abs(road.at(drive.spot.s + drive.speed * 0.8).k) < 1 / 45) continue;
      const p = road.at(drive.spot.s + drive.speed * 1.8), off = Math.atan2(p.x - car.x, car.z - p.z) - car.psi - look;
      total++;
      if (Math.abs(Math.atan2(Math.sin(off), Math.cos(off))) > half) lost++;
    }
  }
  assert.ok(total > 1000 && lost === 0, `${lost}/${total}`);
});

test('서 있을 때는 길이 옆에 있어도 고개를 돌리지 않는다', () => {
  const { car, road, spot } = new Drive('sprint', new Course(42));
  car.psi += 1.5;
  assert.equal(gazeAlong(road, car, spot.s, 0.56) + 0, 0);
});

test('눈보라에 덮인 뒤에 굴러간 거리는 기록에도 결과에도 들어가지 않는다', () => {
  const drive = placeAt(new Course(1234), 900, 0, 15);
  drive.step(COAST, TICK);
  const { distance } = drive, { s } = drive.spot;
  drive.outcome = { kind: 'crash', cause: 'storm' };
  for (let i = 0; i < 60; i++) drive.step(COAST, TICK);
  assert.ok(drive.spot.s > s + 0.5, '차는 더 움직여요');
  assert.equal(drive.distance, distance);
});

test('뒤로 물러나도 가장 멀리 간 거리가 남는다', () => {
  const drive = new Drive('endless', new Course(42));
  for (let i = 0; i < 300; i++) drive.step({ steer: 0, throttle: 1, brake: 0 }, 1 / 60);
  const far = drive.distance;
  assert.ok(far > 40);
  for (let i = 0; i < 3000 && !drive.outcome; i++) drive.step({ steer: 0, throttle: 0, brake: 1 }, 1 / 60);
  assert.ok(drive.outcome && drive.spot.s < far - 20, `${drive.spot.s}`);
  assert.ok(drive.distance >= far);
});

test('뒤로 물러나 이미 되돌아온 굽이에는 사고의 탓을 돌리지 않는다', () => {
  const corner = new Course(42).road.notes.filter((note) => note.kind === 'corner')[1];
  const entry = { corner, speed: 40 };
  assert.deepEqual([corner.s - 5, corner.s + 5, corner.end + 30, corner.end + 90].map((s) => isCornerOf(entry, s)), [false, true, true, false]);
});

test('터널은 숲이 덮인 산을 뚫고 지나가고, 위의 나무는 안의 차를 막지 않는다', () => {
  for (const code of [42, 1234, 7777]) {
    const { road, forest } = new Course(code);
    road.extend(3400, -3400);
    const tunnel = road.notes.find((note) => note.kind === 'tunnel')!;
    for (const [gate, way] of [[tunnel.s, 1], [tunnel.end, -1]]) {
      for (const lat of [-6, 0, 6]) {
        const rise = [1, 30].map((inside) => coverHeight(road, gate + inside * way, lat) - road.at(gate + inside * way).y);
        assert.ok(rise[0] > 9 && rise[0] < 9.83, `${code}: 문 바로 위 ${rise[0]}`);
        assert.ok(rise[1] > 16, `${code}: 산마루 ${rise[1]}`);
      }
      assert.equal(coverHeight(road, gate - way, 0), -Infinity);
    }
    const inside = road.samples.filter((p) => p.s > tunnel.s + 8 && p.s < tunnel.end - 8);
    const cells = new Set(inside.flatMap((p) => [-1, 0, 1].flatMap((i) => [-1, 0, 1].map((j) => `${Math.floor(p.x / CELL) + i},${Math.floor(p.z / CELL) + j}`))));
    const above = [...cells].flatMap((key) => forest.cell(...(key.split(',').map(Number) as [number, number]))).filter((tree) => inside.some((p) => Math.hypot(p.x - tree.x, p.z - tree.z) < 7));
    assert.ok(above.length > 10, `${code}: 위의 나무 ${above.length}그루`);
    for (const tree of above) {
      const p = inside.reduce((a, b) => (Math.hypot(a.x - tree.x, a.z - tree.z) < Math.hypot(b.x - tree.x, b.z - tree.z) ? a : b));
      assert.ok(tree.radius === 0 && tree.y > p.y + 9.83, `${code}: 반지름 ${tree.radius}, 높이 ${tree.y - p.y}`);
    }
  }
});

test('미끄러지는 동안 옆을 둘러봐도 고개가 앉은 채로 돌 수 있는 만큼을 넘지 않는다', () => {
  const most = 1.25;
  let last = -Infinity;
  for (let glance = -most; glance <= most; glance += 0.05) for (const gaze of [-0.6, 0, 0.6]) assert.ok(Math.abs(turnHead(glance, gaze)) <= most + 1e-9, `${glance}, ${gaze}`);
  // 화면을 끄는 쪽으로 늘 고개가 따라와야 해요.
  for (let glance = -most; glance <= most; glance += 0.05) { const now = turnHead(glance, 0.6); assert.ok(now > last); last = now; }
  assert.equal(turnHead(0, 0.6), -0.6);
});

test('"정상까지"에서는 결승선 너머의 굽이를 표지로도 말로도 알리지 않는다', () => {
  const road = roadWith(corner(2900, 1), corner(2990, -1), corner(3010, 1));
  assert.deepEqual(findNext(road, 2850, 3, 3000).map((n) => n.s), [2900, 2990]);
  assert.deepEqual(findNext(road, 2850, 3).map((n) => n.s), [2900, 2990, 3010]);
  const caller = new Caller();
  assert.equal(caller.next(road, 2850, 20, 3000), '오십, 우 이');
  assert.equal(caller.next(road, 2950, 20, 3000), '사십, 좌 이');
  assert.equal(caller.next(road, 2992, 20, 3000), null);
});

test('사고 뒤 길 한가운데에서 다시 서도 바로 앞 굽이부터 부른다', () => {
  // 지난 굽이가 여럿이어도 한 번에 하나씩 건너뛰느라 앞 굽이를 늦게 부르지 않아요.
  const road = roadWith(corner(50, 1), corner(120, -1), corner(200, 1), corner(400, -1));
  assert.equal(new Caller().next(road, 340, 20), '육십, 좌 이');
});

test('빙판 앞에서는 그 너머의 급한 굽이를 보고 브레이크를 알린다', () => {
  const ice: Note = { kind: 'ice', s: 100, end: 130 }, hairpin = { ...corner(140, 1), grade: 0 } as Note;
  assert.equal(findFast([ice, hairpin], 90, 25), hairpin);
  assert.equal(findFast([ice, hairpin], 90, 10), undefined);
  assert.equal(findFast([ice, undefined], 90, 25), undefined);
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadBest, saveResult } from '../src/ui/store.ts';
import { createCar, stepCar, type Assist, type Car, type Controls, type Surface } from '../src/sim/car.ts';
import { placeAt } from './place.ts';
import { Course, Drive, PENALTY, SPLIT, SPRINT, steerAlong } from '../src/sim/drive.ts';
import { Caller, isTooFast, paceOf, speakNote, speakNumber } from '../src/sim/notes.ts';
import { CELL } from '../src/sim/forest.ts';
import { Road, RAIL_LAT, START, STEP } from '../src/sim/road.ts';
import { compareBends, findMark, TRACE_STEP } from '../src/sim/trace.ts';
import { botInput } from './bot.ts';

const flat: Surface = { mu: 0.64, drag: 0, riseAhead: 0, riseRight: 0, load: 1 };
const idle = { steer: 0, throttle: 0, brake: 0 };
const seeds = [1, 7, 42, 261222, 999983, 31337];

test('같은 코드는 같은 길, 다른 코드는 다른 길', () => {
  const [a, b, c] = [5, 5, 6].map((seed) => { const r = new Road(seed); r.extend(3000); return r; });
  assert.deepEqual(a.samples, b.samples);
  assert.notDeepEqual(a.samples, c.samples);
});

test('길은 이어지고, 스스로를 가로지르지 않고, 기울기가 지나치지 않다', () => {
  for (const seed of seeds) {
    const road = new Road(seed);
    road.extend(20000);
    for (let i = 1; i < road.samples.length; i++) {
      const a = road.samples[i - 1], b = road.samples[i];
      assert.ok(Math.abs(Math.hypot(b.x - a.x, b.z - a.z) - 2) < 1e-6);
      assert.ok(b.z < a.z, `seed ${seed} s ${b.s}`);
      assert.ok(Math.abs(b.y - a.y) / 2 < 0.11);
    }
  }
});

test('길 위의 자리를 되찾는다', () => {
  const road = new Road(42);
  road.extend(3000);
  for (let s = 10; s < 2900; s += 7.3) for (const lat of [-4, 0, 3.5]) {
    const p = road.at(s);
    const spot = road.locate(p.x + Math.cos(p.psi) * lat, p.z + Math.sin(p.psi) * lat, Math.round((s + 80) / 2) + 5);
    assert.ok(Math.abs(spot.s - s) < 0.35 && Math.abs(spot.lat - lat) < 0.12, `${s} ${lat} → ${spot.s} ${spot.lat}`);
  }
});

test('헤어핀, 터널, 빙판이 모두 나온다', () => {
  const road = new Road(261222);
  road.extend(12000);
  const kinds = new Set(road.notes.map((n) => (n.kind === 'corner' ? `corner${n.grade}` : n.kind)));
  for (const kind of ['corner0', 'corner1', 'corner3', 'corner6', 'ice', 'tunnel']) assert.ok(kinds.has(kind), kind);
});

test('직선 가속과 제동이 눈길답다', () => {
  const car = createCar(0, 0, 0);
  let t = 0;
  while (car.vx < 100 / 3.6 && t < 30) { stepCar(car, { ...idle, throttle: 1 }, flat, 'normal', 1 / 240); t += 1 / 240; }
  assert.ok(t > 7 && t < 14, `0-100 ${t.toFixed(1)}s`);
  const from = car.z;
  while (car.vx > 0.5) stepCar(car, { ...idle, brake: 1 }, flat, 'normal', 1 / 240);
  const stopping = from - car.z;
  assert.ok(stopping > 50 && stopping < 95, `제동 ${stopping.toFixed(0)}m`);
});

test('오른쪽으로 꺾으면 오른쪽으로 돌고, 어떤 조작에도 값이 터지지 않는다', () => {
  for (const assist of ['normal', 'off'] as const) {
    const car = createCar(0, 0, 0);
    car.vx = 15;
    for (let i = 0; i < 240; i++) stepCar(car, { ...idle, steer: 1, throttle: 0.3 }, flat, assist, 1 / 240);
    assert.ok(car.psi > 0.3 && car.x > 1);
    let r = 1;
    for (let i = 0; i < 20000; i++) {
      r = (r * 16807) % 2147483647;
      stepCar(car, { steer: (r % 3) - 1, throttle: r % 2, brake: Number(r % 5 === 0) }, flat, assist, 1 / 240);
    }
    for (const v of Object.values(car)) assert.ok(Number.isFinite(v));
    assert.ok(Math.hypot(car.vx, car.vy) < 70);
  }
});

type Keys = [from: number, steer: number, throttle: number][];
const tick = (seconds: number) => seconds * 240 - 1;

function measureSlide(kmh: number, assist: Assist, seconds: number, keys: Keys, ground = flat) {
  const car = { ...createCar(0, 0, 0), vx: kmh / 3.6, gear: 1 };
  const angles: number[] = [], yaw: number[] = [];
  for (let i = 0; i < seconds * 240; i++) {
    const [, steer, throttle] = keys.findLast(([from]) => i / 240 >= from)!;
    stepCar(car, { ...idle, steer, throttle }, ground, assist, 1 / 240);
    angles.push(-Math.atan2(car.vy, car.vx) * (180 / Math.PI));
    yaw.push(car.r * (180 / Math.PI));
  }
  return { angles, yaw };
}

function slideBy(kmh: number, assist: Assist, seconds: number, keys: Keys): number[] {
  return measureSlide(kmh, assist, seconds, keys).angles;
}

test('밟고 꺾으면 처음에는 천천히 돌고 뒤늦게 각이 커진다', () => {
  const { angles, yaw } = measureSlide(60, 'normal', 2, [[0, 1, 1]]);
  assert.ok(yaw[tick(0.25)] > 12 && yaw[tick(0.25)] <= 20, `0.25초 회전 속도 ${yaw[tick(0.25)]}`);
  for (const [seconds, min, max] of [[0.5, 2, 6], [1, 14, 22], [1.5, 30, 42], [2, 42, 60]]) {
    const angle = angles[tick(seconds)];
    assert.ok(angle >= min && angle <= max, `${seconds}초에 ${angle}°`);
  }
  for (let i = tick(0.5); i <= tick(1.5); i += 60) assert.ok(yaw[i] > yaw[i - 60], `${(i + 1) / 240}초에 ${yaw[i]}°/s`);
  assert.ok(yaw[tick(1.5)] > 50 && yaw[tick(1.5)] < 70);
});

test('보조를 켜면 오래 꺾어도 돌아 버리지 않고 끄면 직접 잡아야 한다', () => {
  for (const kmh of [40, 60, 80]) {
    const held = slideBy(kmh, 'normal', 10, [[0, 1, 1]]), most = Math.max(...held.map(Math.abs));
    assert.ok(held[tick(1.5)] > 28, `${kmh} km/h 1.5초 뒤 ${held[tick(1.5)]}`);
    assert.ok(most > 50 && most < 65, `${kmh} km/h 가장 클 때 ${most}`);
  }
  assert.ok(Math.max(...slideBy(60, 'off', 6, [[0, 1, 1]])) > 60);
});

test('보조를 높이면 누르는 동안에는 흐르고, 놓으면 곧 펴지고, 가속만 떼도 더 느려진다', () => {
  for (const kmh of [50, 70, 90]) {
    const held = slideBy(kmh, 'high', 10, [[0, 1, 1]]), most = Math.max(...held.map(Math.abs));
    assert.ok(held[tick(2)] > 15 && most < 65, `${kmh} km/h 2초 뒤 ${held[tick(2)]}°, 가장 클 때 ${most}°`);
    const [normal, high] = (['normal', 'high'] as const).map((assist) => Math.max(...slideBy(kmh, assist, 4, [[0, 1, 1], [1, 0, 1]]).slice(tick(2)).map(Math.abs)));
    assert.ok(high < 8 && high < normal * 0.5, `${kmh} km/h 놓고 1초 뒤 보통 ${normal}°, 높음 ${high}°`);
  }
  const [normal, high] = (['normal', 'high'] as const).map((assist) => {
    const car = { ...createCar(0, 0, 0), vx: 80 / 3.6, gear: 2 };
    for (let i = 0; i < 480; i++) stepCar(car, idle, flat, assist, 1 / 240);
    return 80 - car.vx * 3.6;
  });
  assert.ok(high > normal * 1.6 && high < 25, `가속을 떼고 2초에 줄어든 빠르기: 보통 ${normal}, 높음 ${high} km/h`);
});

test('빙판과 고갯마루에서도 출발하거나 반대로 넘길 때 돌아 버리지 않는다', () => {
  for (const ground of [{ ...flat, mu: 0.3 }, { ...flat, load: 0.55 }, { ...flat, riseAhead: 0.07, riseRight: 0.06 }]) {
    for (const kmh of [0, 20, 60, 100]) {
      const { angles, yaw } = measureSlide(kmh, 'normal', 12, [[0, 1, 1], [2, -1, 1]], ground);
      assert.ok(angles.every(Number.isFinite) && yaw.every(Number.isFinite));
      // 오르막에서 출발 직후 바퀴에 힘이 실리기 전에는 잠시 뒤로 밀려요.
      const peak = Math.max(...angles.slice(kmh ? 0 : 60).map(Math.abs));
      assert.ok(peak < 90, `${kmh} km/h ${JSON.stringify(ground)} ${peak}°`);
    }
  }
});

test('하중이 가벼운 빙판에서 저속으로 오래 꺾어도 옆으로 돌아 버리지 않는다', () => {
  const ice = { ...flat, mu: 0.3, load: 0.55 };
  for (const steer of [0.75, 1]) {
    const { angles } = measureSlide(5, 'normal', 15, [[0, steer, 1]], ice);
    assert.ok(Math.max(...angles.map(Math.abs)) < 80);
  }
});

test('톡 누르거나 가속을 떼고 꺾으면 뒤가 크게 흐르지 않는다', () => {
  for (const kmh of [40, 60, 80]) {
    const tap = Math.max(...slideBy(kmh, 'normal', 3, [[0, 1, 1], [0.2, 0, 1]]).map(Math.abs));
    const coast = Math.max(...slideBy(kmh, 'normal', 3, [[0, 1, 0]]).map(Math.abs));
    assert.ok(tap < 7 && coast < 14, `${kmh} km/h 톡 ${tap}, 떼고 ${coast}`);
  }
});

test('브레이크를 밟으며 꺾으면 차가 안쪽으로 던져지고, 계속 밟아도 돌아 버리거나 거꾸로 돌지 않는다', () => {
  const packed = { ...flat, mu: 0.69 };
  /** 0.6초 동안 브레이크를 brake만큼 밟으며 꺾고, 그 뒤에는 가속하며 꺾어요. 1초 때의 미끄럼 각(rad) */
  const angleAfter = (brake: number) => {
    const car = createCar(0, 0, 0);
    car.vx = 80 / 3.6;
    for (let t = 0; t < 1; t += 1 / 240) stepCar(car, t < 0.6 ? { steer: 1, throttle: 0, brake } : { steer: 1, throttle: 1, brake: 0 }, packed, 'normal', 1 / 240);
    return -Math.atan2(car.vy, car.vx);
  };
  assert.ok(angleAfter(1) > angleAfter(0) + 0.04, `${angleAfter(1)} ${angleAfter(0)}`);
  for (const [kmh, mu] of [[60, 0.69], [80, 0.69], [110, 0.69], [60, 0.3]]) {
    const car = createCar(0, 0, 0);
    car.vx = kmh / 3.6;
    while (car.vx > 15 / 3.6) {
      stepCar(car, { steer: 1, throttle: 0, brake: 1 }, { ...flat, mu }, 'normal', 1 / 240);
      assert.ok(Math.atan2(-car.vy, car.vx) < 0.62, `${kmh} km/h mu ${mu}: 각 ${Math.atan2(-car.vy, car.vx)}`);
      // 빙판에서는 서기 직전에 조금 되돌아요.
      if (mu === packed.mu) assert.ok(car.r > -0.03, `${kmh} km/h: ${car.vx * 3.6} km/h에서 r ${car.r}`);
    }
    assert.ok(car.psi > 0.35, `${kmh} km/h mu ${mu}: 돈 각 ${car.psi}`);
  }
});

test('브레이크를 꽉 밟아도 핸들이 먹고, 꺾었다고 더 멀리 가서 서지 않는다', () => {
  for (const kmh of [45, 60, 80]) {
    const [bent, straight] = [1, 0].map((steer) => {
      const car = createCar(0, 0, 0);
      car.vx = kmh / 3.6;
      let turned = 0, far = 0;
      for (let t = 0; car.vx > 0.6; t += 1 / 240) {
        stepCar(car, { steer, throttle: 0, brake: 1 }, { ...flat, mu: 0.7 }, 'normal', 1 / 240);
        far += Math.hypot(car.vx, car.vy) / 240;
        if (t < 1) turned = car.psi + Math.atan2(car.vy, car.vx);
      }
      return { turned, far };
    });
    // 전에는 1초 동안 어느 속도에서나 9°를 넘지 못했어요.
    assert.ok(bent.turned > (kmh > 70 ? 0.13 : 0.17), `${kmh} km/h: 1초 동안 ${bent.turned * 57.3}°`);
    assert.ok(bent.far < straight.far * 1.05, `${kmh} km/h: ${bent.far} ${straight.far}`);
  }
});

test('가속하며 1초 꺾고 손을 놓으면 1.5초 이상 깊게 흐른다', () => {
  const { angles, yaw } = measureSlide(60, 'normal', 3, [[0, 1, 1], [1, 0, 1]]);
  assert.ok(yaw[tick(1.25)] > 28 && yaw[tick(1.5)] > 18);
  assert.ok(angles.slice(tick(1.25), tick(2.75) + 1).every((a) => a >= 24 && a <= 40));
  assert.ok(Math.max(...angles) < 40 && angles[tick(1.75)] > angles[tick(1.25)] + 4);
  const slow = slideBy(40, 'normal', 3, [[0, 1, 1], [1, 0, 1]]);
  assert.ok(slow[tick(2.5)] > 12 && Math.max(...slow) < 40);
});

test('반 초만 꺾고 가속하면 조금 더 흐르다가 서서히 펴진다', () => {
  const { angles, yaw } = measureSlide(60, 'normal', 3, [[0, 1, 1], [0.5, 0, 1]]);
  assert.ok(angles[tick(1)] > angles[tick(0.5)] + 3 && Math.max(...angles) < 14);
  assert.ok(angles[tick(1.5)] > 5 && angles[tick(1.5)] < angles[tick(1)] && Math.abs(angles[tick(3)]) < 2);
  assert.ok(Math.min(...yaw.slice(120)) > -3);
});

test('가속과 조향을 함께 놓으면 회전이 반전되지 않고 두세 초에 걸쳐 펴진다', () => {
  const { angles, yaw } = measureSlide(60, 'normal', 4, [[0, 1, 1], [1, 0, 0]]);
  assert.ok(yaw[tick(1.25)] > 18 && yaw[tick(1.5)] > 7 && Math.min(...yaw.slice(240)) >= -3);
  for (let i = tick(1.25); i <= tick(2.25); i += 60) assert.ok(yaw[i] < yaw[i - 60]);
  assert.ok(angles[tick(1.25)] > angles[tick(1)] + 4 && angles[tick(2)] > 10 && angles[tick(2.5)] > 6);
  assert.ok(angles.slice(tick(3.5)).every((a) => Math.abs(a) < 6));
  const slow = slideBy(40, 'normal', 3, [[0, 1, 1], [1, 0, 0]]);
  assert.ok(slow[tick(2)] > 5 && Math.abs(slow[tick(2.5)]) < 4);
});

test('1초 뒤 맞대면 관성으로 더 흐르다가 0.8~1.1초 만에 반대쪽으로 넘어간다', () => {
  const { angles, yaw } = measureSlide(60, 'normal', 2.5, [[0, 1, 1], [1, -1, 1]]);
  const crossing = angles.findIndex((a, i) => i >= 240 && a <= 0);
  assert.ok(angles[tick(1.25)] > 22 && yaw[tick(1.25)] > 10 && yaw[tick(1.5)] < -10);
  assert.ok(crossing >= tick(1.8) && crossing <= tick(2.1), `${(crossing + 1) / 240 - 1}초`);
  assert.ok(yaw[crossing] < -40 && angles[tick(2.5)] < -16);
});

test('드리프트는 핸들을 반대로 꺾으면 보조가 꺼져 있어도 1초 안에 잡힌다', () => {
  for (const assist of ['normal', 'off'] as const) for (const kmh of [40, 60, 80]) {
    const angles = slideBy(kmh, assist, 2, [[0, 1, 1], [1, -1, 1]]);
    assert.ok(angles[240] > 11 && angles[2 * 240 - 1] < 3, `${assist} ${kmh} km/h ${angles[240]} -> ${angles[2 * 240 - 1]}`);
  }
});

test('옆으로 밀리며 저속 경계를 지나도 앞바퀴가 갑자기 꺾이지 않는다', () => {
  const steerAt = (vx: number) => {
    const car = { ...createCar(0, 0, 0), vx, vy: 1, throttle: 0.6, steer: 0.15 };
    stepCar(car, { ...idle, throttle: 1 }, flat, 'normal', 1 / 240);
    return car.steer;
  };
  assert.ok(Math.abs(steerAt(2.0001) - steerAt(1.9999)) < 0.001);
});

test('톡 맞대면 드리프트가 이어지고, 0.3초 맞대면 잡히고, 계속 맞대면 반대로 흐른다', () => {
  for (const kmh of [40, 60, 80]) {
    const kept = slideBy(kmh, 'normal', 8, [[0, 1, 1], [1, -1, 1], [1.15, 0, 1]]);
    const caught = slideBy(kmh, 'normal', 3, [[0, 1, 1], [1, -1, 1], [1.3, 0, 1]]);
    const held = slideBy(kmh, 'normal', 2.5, [[0, 1, 1], [1, -1, 1]]);
    // 밟고 있으면 이어지지만 끝없이 깊어지면 안 돼요. 네바퀴굴림(190차례)은 놓는 대로 앞바퀴가 끌어서 뒷바퀴굴림(14도)보다 조금 일찍 펴져요.
    assert.ok(kept[tick(2.5)] > 12 && Math.max(...kept) < 42, `${kmh} km/h 톡 ${kept[tick(2.5)]} ${Math.max(...kept)}`);
    // 처음 온 사람은 이만큼만 맞대요. 밟고 있어도 반대로 넘어가지 않고 천천히 펴져야 해요.
    assert.ok(caught[tick(2.5)] < 12 && caught.at(-1)! < 6 && Math.min(...caught) > -2, `${kmh} km/h 0.3초 ${caught.at(-1)}`);
    assert.ok(held.at(-1)! < -8, String(kmh));
  }
});

test('S자에서 반대로 넘긴 드리프트도 더디지 않게 깊어지고, 맞대다 놓으면 가라앉는다', () => {
  for (const kmh of [60, 80]) {
    const swung = slideBy(kmh, 'normal', 2.6, [[0, 1, 1], [1.2, -1, 1]]);
    const caught = slideBy(kmh, 'normal', 5, [[0, 1, 1], [1, -1, 1], [1.9, 0, 1]]);
    assert.ok(swung.at(-1)! < -11.5, `${kmh} km/h ${swung.at(-1)}`);
    assert.ok(Math.min(...caught) > -18 && Math.abs(caught.at(-1)!) < 4, `${kmh} km/h ${caught.at(-1)}`);
    // 앞바퀴가 끌어서 다 펴진 뒤에는 0에 머물러요.
    for (let i = tick(3); i < tick(5); i += 60) assert.ok(Math.abs(caught[i + 60]) < Math.max(Math.abs(caught[i]), 0.3), '반대로 흐른 것은 계속 가라앉아요');
  }
});

test('가속을 떼며 넘기면 반대쪽으로 더 일찍 넘어가고 스핀은 나지 않는다', () => {
  for (const kmh of [50, 60, 80]) {
    const lifted = slideBy(kmh, 'normal', 6, [[0, -1, 1], [0.5, 1, 0], [0.8, 1, 1]]);
    const held = slideBy(kmh, 'normal', 1.5, [[0, -1, 1], [0.5, 1, 1]]);
    assert.ok(lifted[tick(1)] > held[tick(1)] + 1 && lifted[tick(1.5)] > 12);
    assert.ok(lifted.slice(0, tick(2) + 1).every((a) => Math.abs(a) < 45));
    assert.ok(Math.max(...lifted.map(Math.abs)) < 65, `${kmh} km/h 던지기`);
    const tap = slideBy(kmh, 'normal', 1.25, [[0, -1, 1], [0.25, 1, 0], [0.55, 1, 1]]);
    assert.ok(tap[tick(1.25)] < slideBy(kmh, 'normal', 1, [[0, 1, 1]])[tick(1)]);
  }
});

test('양쪽 페달을 밟아도 조향이 먹고 스틱이 가운데를 스쳐도 튕기지 않는다', () => {
  function run(input: (t: number) => Partial<Controls>): Car {
    const car = { ...createCar(0, 0, 0), vx: 60 / 3.6, gear: 2 };
    for (let i = 0; i < 240 * 1.5; i++) stepCar(car, { ...idle, ...input(i / 240) }, flat, 'normal', 1 / 240);
    return car;
  }
  const slide = ({ vx, vy }: Car) => Math.abs(Math.atan2(vy, vx)) * 57.3;
  const swing = (brake: number) => slide(run((t) => ({ steer: t < 0.5 ? -1 : 1, throttle: 1, brake: t >= 0.5 && t < 0.8 ? brake : 0 })));
  assert.ok(swing(1) > 12 && Math.abs(swing(1) - swing(0)) < 3, `브레이크 ${swing(1)}, 없이 ${swing(0)}`);
  // 스틱은 놓을 때 가운데를 조금 지나쳤다 돌아와요.
  const brush = (over: number) => slide(run((t) => ({ steer: t < 0.5 ? -1 : t < 0.63 ? 0 : t < 0.65 ? over : -1, throttle: t < 0.5 || t >= 0.65 ? 1 : 0 })));
  assert.ok(Math.abs(brush(0.02) - brush(0)) < 1, `스친 것 ${brush(0.02)}, 가운데 ${brush(0)}`);
});

test('출발선 뒤에서 흐른 것은 드리프트 기록이 되지 않는다', () => {
  const drive = new Drive('sprint', new Course(42));
  const hold = (frames: number, input: Partial<Controls>) => { for (let i = 0; i < frames; i++) drive.step({ ...idle, ...input }, 1 / 60); };
  hold(540, { brake: 1 });
  assert.ok(drive.spot.s < -30, `뒤로 ${drive.spot.s}`);
  hold(330, { throttle: 1 }); hold(30, { throttle: 1, steer: -1 }); hold(18, { steer: 1 }); hold(30, { throttle: 1, steer: 1 }); hold(72, {});
  assert.ok(drive.longestSlide <= drive.distance, `드리프트 ${drive.longestSlide}, 온 거리 ${drive.distance}`);
});

test('크게 던진 뒤 핸들을 놓고 밟으면 누운 채로 이어지다가 앞바퀴가 차를 펴며 끌고 나오고, 계속 꺾고 있으면 빨라지지 않는다', () => {
  for (const speed of [60, 85]) {
    const throwFor = (seconds: number, until: number) => {
      const car = createCar(0, 0, 0); car.vx = speed / 3.6; car.gear = speed > 70 ? 2 : 1;
      for (let i = 0; i < until * 240; i++) stepCar(car, { steer: i < seconds * 240 ? 1 : 0, throttle: 1, brake: 0 }, flat, 'normal', 1 / 240);
      return { angle: -Math.atan2(car.vy, car.vx) * 57.3, speed: Math.hypot(car.vx, car.vy) * 3.6 };
    };
    const held = throwFor(1, 2), out = throwFor(1, 6);
    assert.ok(held.angle > 24 && held.angle < 40, `${speed} km/h에서 던지고 2초 뒤 ${held.angle.toFixed(0)}도`);
    assert.ok(Math.abs(out.angle) < 3 && out.speed > speed + 20, `${speed} km/h에서 던지고 6초 뒤 ${out.angle.toFixed(0)}도, ${out.speed.toFixed(0)} km/h`);
    // 네 바퀴가 다 밀어도 옆으로 누워 있는 동안에는 벌어들이는 속도가 거의 없어야 해요.
    const spun = throwFor(3, 3);
    assert.ok(spun.speed < speed + 8, `${speed} km/h에서 3초 꺾은 뒤 ${spun.speed.toFixed(0)} km/h`);
  }
});

test('네바퀴굴림: 곧게 밟으면 앞뒤가 같이 밀어 빨리 나가고, 꺾는 동안에는 뒤가 돌고, 맞댄 채 밟으면 앞바퀴가 차를 편다', () => {
  const car = createCar(0, 0, 0);
  let t = 0;
  while (car.vx < 60 / 3.6) { stepCar(car, { ...idle, throttle: 1 }, flat, 'normal', 1 / 240); t += 1 / 240; }
  assert.ok(t < 3.7, `0-60 ${t.toFixed(1)}초`);
  // 오르막 빙판에서 다시 출발해도 헛돌지 않아요.
  const ice = { ...createCar(0, 0, 0) };
  for (let i = 0; i < 4 * 240; i++) stepCar(ice, { ...idle, throttle: 1 }, { ...flat, mu: 0.3, riseAhead: 0.07 }, 'normal', 1 / 240);
  assert.ok(ice.vx > 6, `오르막 빙판에서 4초 뒤 ${(ice.vx * 3.6).toFixed(0)} km/h`);
  // 보조를 끄면 크게 누웠다 펴지기를 되풀이해요. 앞바퀴가 끌어서 거꾸로 돌아 버리지는 않아요.
  for (const kmh of [40, 60, 80]) {
    const raw = slideBy(kmh, 'off', 10, [[0, 1, 1]]), most = Math.max(...raw.map(Math.abs));
    assert.ok(most > 60 && most < 90 && Math.min(...raw.slice(tick(2)).map(Math.abs)) < 10, `${kmh} km/h 보조 없이 가장 클 때 ${most.toFixed(0)}도`);
  }
});

test('가속하며 짧게 여러 번 꺾어도 각이 쌓이지 않는다', () => {
  const taps = Array.from({ length: 16 }, (_, i): Keys[number] => [i * 0.2, i % 2 ? 0 : 1, 1]);
  const tapped = slideBy(50, 'normal', 3.2, taps);
  assert.ok(Math.max(...tapped.map(Math.abs)) < 7 && tapped.at(-1)! > 1);
});

test('직선에서 작은 옆 밀림이 좌우 흔들림으로 커지지 않는다', () => {
  for (const assist of ['normal', 'off'] as const) {
    const { angles, yaw } = measureSlide(60, assist, 10, [[0, 0, 1]]);
    assert.ok(angles.every((a) => a === 0) && yaw.every((r) => r === 0));
    for (const mu of [0.3, 0.64]) {
      const car = { ...createCar(0, 0, 0), vx: 16, vy: 0.02 };
      for (let i = 0; i < 10 * 240; i++) {
        stepCar(car, { ...idle, throttle: 1 }, { ...flat, mu }, assist, 1 / 240);
        assert.ok(Math.abs(car.vy) <= 0.02 && Math.abs(car.r) < 0.005);
      }
    }
  }
});

test('가속을 잠깐 뗐다 다시 밟으면 각이 조금 줄어도 드리프트가 이어진다', () => {
  const held = slideBy(60, 'normal', 2.5, [[0, 1, 1], [1.3, 0, 1]]);
  const lifted = slideBy(60, 'normal', 2.5, [[0, 1, 1], [1.3, 0, 0], [1.5, 0, 1]]);
  assert.ok(lifted[tick(2)] < held[tick(2)] - 3 && lifted[tick(2.5)] > 25);
});

test('깊은 눈에서 가속만 남겨도 옆으로 돌아 버리지 않는다', () => {
  const car = { ...createCar(0, 0, 0), vx: 80 / 3.6, gear: 2 };
  const snow = { ...flat, mu: 0.5, drag: 0.62 };
  for (let i = 0; i < 720; i++) {
    stepCar(car, { ...idle, steer: Number(i < 240), throttle: 1 }, snow, 'normal', 1 / 240);
    assert.ok(Math.abs(Math.atan2(car.vy, car.vx)) < 1);
  }
});

test('밟고 있으면 5단까지 올라가고, 천천히 세우면 1단까지 내려오고, 후진은 느리다', () => {
  const car = createCar(0, 0, 0), seen = new Set<number>();
  const drive = (seconds: number, input: Partial<typeof idle>) => { for (let i = 0; i < seconds * 240; i++) { stepCar(car, { ...idle, ...input }, flat, 'normal', 1 / 240); seen.add(car.gear); } };
  drive(40, { throttle: 1 });
  assert.deepEqual([...seen], [0, 1, 2, 3, 4]);
  while (car.vx > 1) drive(1 / 240, { brake: 0.3 });
  assert.equal(car.gear, 0);
  drive(20, { brake: 1 });
  assert.equal(car.gear, -1);
  assert.ok(car.vx < -4 && car.vx > -8, `후진 ${car.vx.toFixed(1)} m/s`);
});

test('보조를 끄고 빙판에서 바퀴가 헛돌아도 엔진 회전수는 한계에서 더 오르지 않는다', () => {
  const car = createCar(0, 0, 0);
  let most = 0;
  for (let i = 0; i < 40 * 240; i++) { stepCar(car, { ...idle, throttle: 1 }, { ...flat, mu: 0.3 }, 'off', 1 / 240); most = Math.max(most, car.rpm); }
  assert.ok(most > 6600 && most < 6760, `${Math.round(most)} rpm`);
});

test('손을 놓으면 서 있고, 브레이크를 계속 밟으면 후진한다', () => {
  const car = createCar(0, 0, 0);
  for (let i = 0; i < 240; i++) stepCar(car, idle, { ...flat, riseAhead: 0.08 }, 'normal', 1 / 240);
  assert.equal(car.vx, 0);
  for (let i = 0; i < 480; i++) stepCar(car, { ...idle, brake: 1 }, flat, 'normal', 1 / 240);
  assert.ok(car.vx < -1);
});

test('시험 운전자가 스프린트를 완주하고 구간 기록이 맞다', () => {
  for (const seed of seeds) {
    const drive = new Drive('sprint', new Course(seed));
    while (!drive.outcome && drive.time < 400) drive.step(botInput(drive), 1 / 60);
    assert.deepEqual(drive.outcome, { kind: 'finish' }, `seed ${seed}: ${JSON.stringify(drive.outcome)} at ${drive.distance.toFixed(0)}m lat ${drive.spot.lat.toFixed(1)}`);
    assert.equal(drive.splits.length, SPRINT / SPLIT);
    assert.ok(drive.splits.every((t, i) => t - (drive.splits[i - 1] ?? 0) > SPLIT / 50), `${drive.splits}`);
    assert.equal(drive.splits.at(-1), drive.time);
    assert.ok(drive.time > 110 && drive.time < 260, `${seed}: ${drive.time.toFixed(1)}s`);
  }
});

test('핸들을 놓고 밟기만 하면 사고가 나거나 눈둑에 박힌다', () => {
  for (const seed of seeds) {
    const drive = new Drive('endless', new Course(seed));
    for (let i = 0; i < 60 * 90 && !drive.outcome; i++) drive.step({ ...idle, throttle: 1 }, 1 / 60);
    assert.ok(drive.outcome?.kind === 'crash' || drive.speed < 0.5, `seed ${seed} lat ${drive.spot.lat} s ${drive.spot.s} v ${drive.speed}`);
    assert.ok(drive.distance < 1500);
  }
});

test('난간에 살짝 닿으면 튕기고, 난간을 넘지 않는다', () => {
  const drive = new Drive('endless', new Course(42));
  drive.road.extend(3000);
  const p = drive.road.samples.find((q) => q.rail === 1 && q.s > 100 && Math.abs(q.k) < 0.004);
  assert.ok(p);
  Object.assign(drive.car, { x: p.x, z: p.z, psi: p.psi + 0.25, vx: 16 });
  drive.spot = { s: p.s, lat: 0, index: drive.road.samples.indexOf(p) };
  let touched = false;
  for (let i = 0; i < 90; i++) { drive.step(idle, 1 / 60); touched ||= drive.impacts.some((h) => h.what === 'rail'); }
  assert.ok(touched);
  assert.equal(drive.outcome, null);
  assert.ok(drive.spot.lat < RAIL_LAT);
});

test('판을 끝낸 충돌은 한 번뿐이고, 눈보라에 덮인 뒤에 닿은 것은 치지 않는다', () => {
  const course = new Course(42);
  course.road.extend(3000);
  const p = course.road.samples.find((q) => q.rail === 1 && q.s > 100 && Math.abs(q.k) < 0.004);
  assert.ok(p);
  const ram = (turn: number, vx: number) => {
    const drive = new Drive('endless', course, p.s);
    Object.assign(drive.car, { x: p.x, z: p.z, psi: p.psi + turn, vx });
    drive.spot = { s: p.s, lat: 0, index: course.road.samples.indexOf(p) };
    return drive;
  };
  const watch = (drive: Drive) => {
    const hits = [];
    for (let i = 0; i < 120; i++) { drive.step(idle, 1 / 60); hits.push(...drive.impacts.filter((h) => h.what === 'rail')); }
    return hits;
  };
  const crashed = ram(1.2, 20);
  assert.deepEqual(watch(crashed).filter((h) => h.isFatal).length, 1);
  assert.deepEqual(crashed.outcome, { kind: 'crash', cause: 'rail' });
  assert.equal(crashed.isBuried, false);
  const buried = ram(0.5, 16);
  buried.outcome = { kind: 'crash', cause: 'storm' };
  const hits = watch(buried);
  assert.ok(buried.isBuried && hits.length > 0 && hits.every((h) => !h.isFatal));
});

test('코드라이버는 모든 노트를 제때 부른다', () => {
  assert.deepEqual([40, 100, 120, 250].map(speakNumber), ['사십', '백', '백이십', '이백오십']);
  const road = new Road(42);
  road.extend(4000);
  const caller = new Caller();
  let called = 0;
  for (let s = 0; s < 3000; s += 0.5) {
    const line = caller.next(road, s, 20);
    if (!line) continue;
    const gap = road.notes[called].s - s;
    assert.ok(gap > 60, `${s} m에서 부른 "${line}"은 겨우 ${gap.toFixed(0)} m 앞`);
    called += line.match(/좌|우|빙판|터널/g)!.length;
  }
  const due = road.notes.filter((n) => n.s < 3000).length;
  assert.ok(called >= due && called <= due + 4, `${called} / ${due}`);
});

test('좌우와 급한 정도를 바르게 읽는다', () => {
  const corner = { kind: 'corner', s: 0, end: 30, isLong: false } as const;
  assert.equal(speakNote({ ...corner, side: -1, grade: 0 }), '좌 헤어핀');
  assert.equal(speakNote({ ...corner, side: 1, grade: 4, isLong: true }), '우 사 길게');
  assert.deepEqual([60, 100, 150, 200].map(speakNumber), ['육십', '백', '백오십', '이백']);
});

test('먼저 달린 사람이 길을 늘려 놔도, 다시 달릴 때 눈에 보이는 나무에 부딪힌다', () => {
  const course = new Course(77);
  course.road.extend(4000);
  const drive = new Drive('endless', course);
  const p = course.road.samples.find((q) => q.s > 200 && !q.tunnel)!;
  const tree = [-2, -1, 0, 1, 2].flatMap((i) => course.forest.cell(Math.floor(p.x / CELL) + i, Math.floor(p.z / CELL))).find((t) => t.radius > 0)!;
  Object.assign(drive.car, { x: tree.x, z: tree.z + 6, psi: 0, vx: 15 });
  drive.spot = { s: p.s, lat: 10, index: course.road.samples.indexOf(p) };
  let hasHit = false;
  for (let i = 0; i < 60 && !hasHit; i++) { drive.step(idle, 1 / 60); hasHit = drive.impacts.some((h) => h.what === 'tree'); }
  assert.ok(hasHit);
});

test('출발선 뒤의 땅은 길을 얼마나 늘려도 절벽이 되지 않는다', () => {
  const road = new Road(42);
  for (const far of [700, 9000]) {
    road.extend(far);
    assert.ok(Math.abs(road.hill(0, 125) - road.hill(0, 110)) < 6, `${far} m: ${road.hill(0, 110)} → ${road.hill(0, 125)}`);
  }
});

test('자취를 되짚으면 그때 차가 있던 자리가 나온다', () => {
  const drive = new Drive('sprint', new Course(42));
  const seen: { time: number; s: number; lat: number; psi: number }[] = [];
  while (!drive.outcome && drive.time < 40) {
    drive.step(botInput(drive), 1 / 60);
    seen.push({ time: drive.time, s: drive.spot.s, lat: drive.spot.lat, psi: drive.car.psi });
  }
  assert.ok(seen.length > 2000);
  for (const { time, s, lat, psi } of seen.slice(10, -40)) {
    const mark = findMark(drive.trace, time)!;
    assert.ok(Math.abs(mark.s - s) < 0.4 && Math.abs(mark.lat - lat) < 0.15 && Math.abs(drive.road.at(s).psi + mark.turn - psi) < 0.06, `${time}초: ${mark.s} ${mark.lat} ↔ ${s} ${lat}`);
  }
  assert.equal(findMark(drive.trace, drive.time + 1), null);
  assert.equal(findMark([], 0), null);
  const far = new Drive('endless', new Course(42));
  for (let i = 0; i < 300; i++) far.step(botInput(far), 1 / 60);
  assert.ok(far.distance > 10 && far.trace.length === 0);
});

test('최고 기록과 함께 그 자취를 남기고, 시간이 안 맞는 자취는 버린다', () => {
  const splits = [30, 60, 90, 120, 150, 180], trace = Array.from({ length: 180 * 4 * 3 }, (_, i) => i);
  assert.equal(saveResult(6, 'sprint', splits, 3000, trace), true);
  assert.deepEqual(loadBest(6).trace, trace);
  assert.equal(saveResult(6, 'sprint', splits.map((t) => t + 5), 3000, [1, 2, 3]), false);
  assert.equal(saveResult(6, 'endless', [], 4000), true);
  assert.deepEqual(loadBest(6).trace, trace);
  assert.equal(saveResult(6, 'sprint', splits.map((t) => t - 5), 3000, trace), true);
  assert.deepEqual(loadBest(6), { sprint: splits.map((t) => t - 5), endless: 4000, reach: 0, slide: 0, trace: [] });
});

test('저장소가 막혀도 이 창에서는 기록을 기억한다', () => {
  // node에는 쓸 수 있는 localStorage가 없어서 막힌 브라우저와 같아요.
  assert.equal(saveResult(5, 'endless', [], 100), true);
  assert.equal(saveResult(5, 'endless', [], 50), false);
  assert.equal(loadBest(5).endless, 100);
});

test('사고가 나면 시동이 꺼지고 그 자리에 선다', () => {
  const drive = new Drive('sprint', new Course(42));
  drive.road.extend(2500);
  const tunnel = drive.road.notes.find((n) => n.kind === 'tunnel')!;
  const p = drive.road.at(tunnel.s + 10);
  Object.assign(drive.car, { x: p.x, z: p.z, psi: p.psi + Math.PI / 2, vx: 24 });
  drive.spot = drive.road.locate(p.x, p.z, drive.road.samples.findIndex((q) => q.s === p.s));
  drive.started = true;
  for (let i = 0; i < 30 && !drive.outcome; i++) drive.step(idle, 1 / 60);
  assert.deepEqual(drive.outcome, { kind: 'crash', cause: 'wall' });
  const { x, z } = drive.car, { time, topSpeed } = drive;
  for (let i = 0; i < 300; i++) drive.step({ steer: 1, throttle: 1, brake: 0 }, 1 / 60);
  assert.ok(drive.speed < 0.01 && drive.car.rpm < 10);
  assert.deepEqual([drive.car.x, drive.car.z, drive.time, drive.topSpeed], [x, z, time, topSpeed]);
});

test('"무한 주행"의 길은 갈수록 급한 굽이와 빙판이 늘어난다', () => {
  const count = (from: number, to: number) => {
    let hard = 0;
    for (let seed = 1; seed <= 24; seed++) {
      const { road } = new Course(seed);
      road.extend(to);
      hard += road.notes.filter((n) => n.s >= from && n.s < to && (n.kind === 'ice' || (n.kind === 'corner' && n.grade <= 2))).length;
    }
    return hard;
  };
  assert.ok(count(9000, 11000) > count(2000, 4000) * 1.25);
});

/** 10초마다 어느 자리에 있었는지로 만든 자취. 사이는 고르게 달려요. */
const trail = (...at: number[]) => at.slice(1).flatMap((to, i) => Array.from({ length: 40 }, (_, k) => [Math.round((at[i] + ((to - at[i]) * k) / 40) * 100), 0, 0])).flat().concat(at.at(-1)! * 100, 0, 0);

test('굽이 비교는 늦은 곳에만 늦은 시간을 매기고, 다 더하면 전체 차이가 된다', () => {
  const { road } = new Course(1234);
  road.extend(SPRINT);
  // 견줄 차는 언제나 15 m/s. 나는 600~750 m만 10초 대신 20초에 지나요.
  const other = trail(...Array.from({ length: 11 }, (_, i) => i * 150)), mine = trail(0, 150, 300, 450, 600, 675, 750, 900, 1050, 1200, 1350, 1500);
  const bends = compareBends(road, mine, other);
  assert.ok(bends.length > 5);
  assert.ok(Math.abs(bends.reduce((sum, b) => sum + b.gap, 0) - 10) < 0.3);
  for (const { from, to, gap } of bends) if (to < 600 || from > 750) assert.ok(Math.abs(gap) < 0.05, `${from}~${to} m ${gap}`);
  bends.slice(1).forEach((b, i) => assert.equal(b.from, bends[i].to));
});

test('굽이 비교는 사고로 끝난 판에서는 지나온 굽이만, 되돌아갔으면 처음 닿은 때로 견준다', () => {
  const { road } = new Course(1234);
  road.extend(SPRINT);
  const other = trail(0, 150, 300, 450, 600, 750, 900);
  assert.ok(compareBends(road, trail(0, 150, 300, 450), other).every((b) => b.note.end < 450 && b.to <= 450 && Math.abs(b.gap) < 0.05));
  assert.ok(compareBends(road, trail(0, 150, 300, 450, 400), other).every((b) => Math.abs(b.gap) < 0.05));
  assert.deepEqual(compareBends(road, [], other), []);
  assert.deepEqual(compareBends(road, other, []), []);
});

test('굽이 앞에서 늦은 시간은 그 굽이의 몫이다', () => {
  const { road } = new Course(1234);
  road.extend(SPRINT);
  const bend = road.notes.find((note, i) => note.kind === 'corner' && i > 2 && note.s - road.notes[i - 1].end > 60)!;
  // 둘 다 15 m/s인데, 나만 굽이 바로 앞 20 m에서 3초 서 있어요.
  const trace = (stop: number) => { const marks: number[] = []; for (let t = 0, s = 0; s < 1500; t += 0.25) { marks.push(Math.round(s * 100), 0, 0); if (s < bend.s - 20 || (stop -= 0.25) < 0) s += 3.75; } return marks; };
  const late = compareBends(road, trace(3), trace(0)).filter((b) => Math.abs(b.gap) > 0.1);
  assert.deepEqual(late.map((b) => b.note.s), [bend.s]);
  assert.ok(Math.abs(late[0].gap - 3) < 0.3);
});

test('권장 속도로 굽이에 닿으면 표지판이 빨개지지 않고, 10 km/h 넘기면 빨개진다', () => {
  for (const grade of [0, 1, 2, 3, 4, 5, 6] as const) {
    const note = { kind: 'corner', s: 0, end: 40, side: 1, grade, isLong: false } as const;
    const pace = paceOf(note);
    assert.equal(isTooFast(note, 0, pace / 3.6), false, `${grade}: ${pace} km/h`);
    assert.equal(isTooFast(note, 0, (pace + 10) / 3.6), true, `${grade}: ${pace + 10} km/h`);
  }
});

test('"무한 주행"에서는 눈보라가 뒤따라와서, 서 있으면 곧 잡히고 조심조심 달려도 언젠가 끝난다', () => {
  const nudge = { ...idle, throttle: 1 };
  const parked = new Drive('endless', new Course(42));
  for (let i = 0; i < 600; i++) parked.step(idle, 1 / 60);
  assert.ok(parked.lead > 249, '출발하기 전에는 다가오지 않아요');
  parked.step(nudge, 1 / 60);
  while (!parked.outcome && parked.time < 60) parked.step(idle, 1 / 60);
  assert.deepEqual(parked.outcome, { kind: 'crash', cause: 'storm' });
  assert.ok(parked.time > 15, `${parked.time}초`);

  const careful = new Drive('endless', new Course(42));
  while (!careful.outcome && careful.time < 900) { careful.step(botInput(careful, 0.3), 1 / 60); assert.ok(careful.lead < 251); }
  assert.deepEqual(careful.outcome, { kind: 'crash', cause: 'storm' });
  assert.ok(careful.distance > 3000 && careful.distance < 9000, `${careful.distance} m`);

  const sprint = new Drive('sprint', new Course(42));
  sprint.step(nudge, 1 / 60);
  for (let i = 0; i < 60 * 60; i++) sprint.step(idle, 1 / 60);
  assert.deepEqual([sprint.outcome, sprint.chase], [null, 0]);
});

test('"무한 주행"의 눈보라는 1분 남짓이면 보이고, 잘 달려도 다가왔다 물러나기를 되풀이한다', () => {
  for (const code of [42, 1234, 5150]) {
    const drive = new Drive('endless', new Course(code));
    let seen = 0, surges = 0, isFar = true;
    while (!drive.outcome && drive.distance < 4500) {
      drive.step(botInput(drive, 0.5), 1 / 60);
      if (!seen && drive.lead < 160) seen = drive.time;
      if (drive.lead > 170) isFar = true;
      else if (isFar && drive.lead < 110) { isFar = false; surges++; }
    }
    assert.equal(drive.outcome, null, `${code}: 잘 달리면 4.5 km까지는 잡히지 않아요`);
    assert.ok(seen > 25 && seen < 90, `${code}: 처음 보인 때 ${seen.toFixed(0)}초`);
    assert.ok(surges >= 3, `${code}: 다가온 횟수 ${surges}`);
  }
});

test('코드라이버는 눈보라가 바짝 붙을 때마다 한 번만 알린다', () => {
  const caller = new Caller();
  const said = [250, 120, 85, 60, 110, 80, 200, 88].map((lead) => Boolean(caller.warn(lead)));
  assert.deepEqual(said, [false, false, true, false, false, false, false, true]);
});

test('드리프트한 거리는 이어서 세고, 똑바로 가면 다시 0부터 센다', () => {
  const drive = new Drive('sprint', new Course(1234));
  let hits = 0;
  const run = (seconds: number, steer?: number) => {
    for (let i = 0; i < seconds * 60; i++) { drive.step({ steer: steer ?? steerAlong(drive.road, drive.car, drive.spot.s), throttle: 1, brake: 0 }, 1 / 60); hits += drive.impacts.length; }
  };
  drive.car.vx = 16;
  run(0.2, 0);
  assert.equal(drive.slide, 0);
  const s0 = drive.spot.s;
  run(0.7, -1); run(0.4, 1);
  assert.ok(drive.slide > 3 && drive.slide < drive.spot.s - s0 + 3, `${drive.slide}`);
  const most = drive.slide;
  assert.ok(drive.isSliding);
  while (drive.isSliding) run(1 / 60);
  assert.ok(drive.slide > 0, '펴진 뒤에도 잠깐은 이어서 세요');
  while (drive.slide) run(1 / 60);
  assert.equal(hits, 0);
  assert.equal(drive.slide, 0);
  assert.ok(drive.longestSlide >= most);
  assert.equal(drive.caught?.length, drive.longestSlide);
  assert.equal(drive.lost, null);
});

test('같은 때에 같은 키를 누르면 화면이 느리든 빠르든 드리프트 기록이 같다', () => {
  const slides = [30, 60, 120].map((fps) => {
    const drive = new Drive('sprint', new Course(1234));
    // 왼쪽으로 흘렸다가 오른쪽으로 넘기며 길을 벗어나요. 잡은 때와 벗어난 때가 아주 가까워요.
    // 키는 1/30초의 칸으로 세요. 소수로 세면 끝자리 때문에 누르는 때가 화면마다 한 칸씩 어긋나요.
    for (let i = 0; i < 8 * fps; i++) { const t = Math.floor((i * 30) / fps); drive.step({ steer: t < 135 ? 0 : t < 160 ? -1 : t < 191 ? 1 : 0, throttle: 1, brake: 0 }, 1 / fps); }
    return drive.longestSlide.toFixed(3);
  });
  assert.equal(new Set(slides).size, 1, slides.join(' '));
  assert.ok(Number(slides[0]) > 5);
});

test('길가 눈에 걸쳐도, 나무 앞까지 깊이 빠져도 벽에 부딪힌 것처럼 멈추지 않는다', () => {
  const slow = (lat: number) => {
    const drive = placeAt(new Course(42), 400, lat, 22);
    for (let i = 0; i < 6; i++) drive.step({ steer: 0, throttle: 0, brake: 0 }, 1 / 60);
    return (22 - drive.speed) * 10;
  };
  const road = slow(1), edge = slow(4.4), deep = slow(5.6), wood = slow(7.2);
  // 브레이크를 꽉 밟은 것(약 6 m/s²)보다 약해야 해요.
  assert.ok(edge > road + 1 && edge < 7, `길 ${road}, 가장자리 ${edge}`);
  // 깊은 눈은 브레이크보다 세게 붙잡지만, 중력(9.8)을 한참 넘으면 눈이 아니라 벽이에요.
  assert.ok(deep > 8 && deep < 15, `깊은 눈 ${deep}`);
  assert.ok(wood > 8 && wood < 15, `나무 앞 ${wood}`);
});

test('빠르게 비스듬히 눈에 빠져도 달리던 속도의 절반은 남고, 나무까지 밀려나지 않는다', () => {
  const course = new Course(1234), slowest: number[] = [];
  let farthest = 0;
  course.road.extend(3000);
  for (let s = 200; s < 2700; s += 50) for (const side of [1, -1]) {
    const run = [0, 20, 40, 60, 80].map((d) => course.road.at(s + d));
    if (run.some((p) => Math.abs(p.k) > 0.004 || p.rail === side || p.tunnel > 0.05 || p.ice)) continue;
    const drive = placeAt(course, s, 3.3 * side, 80 / 3.6, 'free', side * 18 * Math.PI / 180);
    let low = 80;
    for (let i = 0; i < 180 && !drive.outcome; i++) {
      const ahead = drive.road.at(drive.spot.s + 14), aim = Math.atan2(ahead.x - drive.car.x, drive.car.z - ahead.z) - drive.car.psi;
      drive.step({ steer: Math.max(-1, Math.min(1, Math.atan2(Math.sin(aim), Math.cos(aim)) * 3)), throttle: 1, brake: 0 }, 1 / 60);
      low = Math.min(low, drive.speed * 3.6);
      farthest = Math.max(farthest, Math.abs(drive.spot.lat));
    }
    assert.equal(drive.outcome, null, `${s} m에서 사고`);
    slowest.push(low);
  }
  slowest.sort((a, b) => a - b);
  assert.ok(slowest.length > 4 && slowest[slowest.length >> 1] > 36, `${slowest.map(Math.round)}`);
  assert.ok(farthest < 6.6, `가장 멀리 ${farthest}`);
});

test('드리프트는 부딪히면 사라지고, 나아간 길보다 길게 쳐주지 않는다', () => {
  let lost = 0, caught = 0;
  for (const code of [1234, 77, 4242, 5150, 8080]) for (const assist of ['normal', 'off'] as const) {
    const drive = new Drive('sprint', new Course(code));
    drive.assist = assist;
    // 셈의 한 걸음씩 봐요. 화면 한 장으로 보면 잡자마자 부딪힌 것이 한꺼번에 보여요.
    for (let i = 0; i < 240 * 90 && !drive.outcome; i++) {
      const { slide, caught: last } = drive, weave = Math.sign(Math.sin(i / 92));
      drive.step({ steer: Math.max(-1, Math.min(1, steerAlong(drive.road, drive.car, drive.spot.s) + weave)), throttle: drive.speed < 15 ? 1 : 0, brake: 0 }, 1 / 240);
      if (drive.impacts.some((impact) => impact.what !== 'post')) {
        assert.equal(drive.slide, 0);
        assert.equal(drive.caught, last);
        if (slide > 4) { lost++; assert.ok(drive.lost && drive.time - drive.lost.time < 1 / 60 && drive.lost.length >= slide, '놓친 때와 길이를 알려요'); }
      }
      if (drive.caught !== last) caught++;
      assert.ok(drive.longestSlide <= Math.max(0, drive.distance));
    }
  }
  assert.ok(lost > 3 && caught > 3, `놓침 ${lost}, 잡음 ${caught}`);
});

test('돌아 버린 것은 잡은 드리프트가 아니다', () => {
  const drive = new Drive('sprint', new Course(1234));
  drive.assist = 'off';
  drive.car.vx = 15;
  let most = 0;
  for (let i = 0; i < 60 * 4 && drive.car.vx > 0; i++) { drive.step({ steer: -1, throttle: 1, brake: 0 }, 1 / 60); most = Math.max(most, drive.slide); assert.equal(drive.impacts.length, 0); }
  assert.ok(most > 4 && drive.car.vx <= 4, `${most} m, ${drive.car.vx}`);
  assert.deepEqual([drive.slide, drive.caught], [0, null]);
  assert.ok(drive.lost && drive.lost.length >= most && drive.lost.length < most + 1, `${drive.lost?.length}`);
});

test('충돌은 부딪힌 자리와 차가 밀려나는 쪽을 알려요', () => {
  let count = 0;
  for (let seed = 1; seed <= 24; seed++) {
    const drive = new Drive('sprint', new Course(seed));
    // 제대로 달리다가 갑자기 빨라져 길 밖으로 나가요.
    const steady = Math.round((5 + seed / 2) * 60);
    for (let i = 0; i < 25 * 60 && !drive.outcome; i++) {
      if (i === steady) drive.car.vx = 24;
      drive.step(i < steady ? botInput(drive) : { throttle: 1, brake: 0, steer: seed % 2 ? 0.08 : -0.08 }, 1 / 60);
      const { car } = drive;
      for (const { x, z, nx, nz } of drive.impacts) {
        assert.ok(Math.hypot(x - car.x, z - car.z) < 3.2, `길 ${seed}: 부딪힌 자리가 차에서 멀어요`);
        assert.ok(Math.abs(Math.hypot(nx, nz) - 1) < 1e-6);
      }
    }
    const last = drive.impacts.at(-1);
    if (!last || drive.outcome?.kind !== 'crash') continue;
    assert.ok((drive.car.x - last.x) * last.nx + (drive.car.z - last.z) * last.nz > 0, `길 ${seed}: 부딪힌 쪽으로 밀려나요`);
    count++;
  }
  assert.ok(count >= 5, `사고 ${count}번`);
});

test('완주한 차는 길 안에서 아무것도 들이받지 않고 스스로 서요', () => {
  const report = [];
  for (let seed = 1; seed <= 40; seed++) {
    const drive = new Drive('sprint', new Course(seed));
    while (!drive.outcome && drive.time < 400) drive.step(botInput(drive), 1 / 60);
    if (drive.outcome?.kind !== 'finish') continue;
    const { time } = drive, marks = drive.trace.length;
    let hits = 0, far = 0, seconds = 0;
    for (; seconds < 15 && drive.speed > 0; seconds += 1 / 60) {
      drive.step(idle, 1 / 60);
      hits += drive.impacts.length;
      far = Math.max(far, Math.abs(drive.spot.lat));
      assert.ok(drive.car.gear >= 0);
    }
    assert.deepEqual([drive.outcome, drive.time, drive.trace.length], [{ kind: 'finish' }, time, marks]);
    report.push({ seed, hits, far: +far.toFixed(1), seconds: +seconds.toFixed(1) });
  }
  assert.ok(report.length > 30);
  assert.deepEqual(report.filter((r) => r.hits || r.far > 4 || r.seconds > 12), []);
});

test('그냥 달리기는 눈보라도 끝도 없고, 사고가 나면 온 거리를 지킨 채 길 위에 다시 선다', () => {
  for (const code of [1234, 77, 4242]) {
    const drive = new Drive('free', new Course(code));
    const run = (seconds: number, input: (drive: Drive) => Controls) => { for (let i = 0; i < seconds * 60 && !drive.outcome; i++) drive.step(input(drive), 1 / 60); };
    run(400, (d) => botInput(d));
    assert.equal(drive.outcome, null);
    assert.ok(drive.distance > SPRINT, `${drive.distance}`);
    assert.deepEqual([drive.chase, drive.gust, drive.splits.length, drive.trace.length], [0, 0, 0, 0]);
    let crashes = 0;
    for (let i = 0; i < 6; i++) {
      run(60, () => ({ steer: 0, throttle: 1, brake: 0 }));
      if (drive.outcome) crashes++;
      const { distance, time } = drive;
      drive.recover();
      assert.ok(Math.abs(drive.distance - distance) < 1, `${distance} → ${drive.distance}`);
      assert.ok(Math.abs(drive.spot.lat - 1.1) < 0.1 && drive.speed === 0 && !drive.outcome && drive.time === time);
      // 되돌아온 자리에서 바로 달릴 수 있어요.
      run(6, (d) => botInput(d));
      assert.ok(!drive.outcome && drive.distance > distance + 20, `${code} ${drive.distance - distance}`);
    }
    assert.ok(crashes >= 3, `사고 ${crashes}`);
  }
});

test('사고 뒤에 오르막 빙판에서 다시 서도 헛돌지 않고 6초에 20 m는 간다', () => {
  const far: number[] = [];
  for (const [code, s] of [[45, 1126], [5, 730], [66, 1463], [30, 752], [34, 569], [1234, 7840], [7, 5254], [43, 5604]]) {
    const drive = placeAt(new Course(code), s, 0, 10, 'free');
    assert.ok(drive.road.at(s).ice > 0.7 && drive.road.at(s + 5).y > drive.road.at(s).y);
    drive.recover();
    for (let i = 0; i < 360; i++) drive.step(botInput(drive), 1 / 60);
    far.push(drive.spot.s - s);
  }
  assert.ok(far.every((d) => d > 20), `${far.map(Math.round)}`);
});

test('"정상까지"에서 사고 뒤에 이어 달리면 시간을 더하고, 브레이크를 안 밟고 박으며 가는 쪽이 빠르지 않다', () => {
  const run = (code: number, input: (drive: Drive) => Controls) => {
    const drive = new Drive('sprint', new Course(code));
    for (let i = 0; i < 400 * 60 && drive.outcome?.kind !== 'finish'; i++) {
      drive.step(input(drive), 1 / 60);
      if (drive.outcome?.kind !== 'crash') continue;
      const { distance, time, rescues } = drive;
      drive.recover();
      assert.ok(Math.abs(drive.distance - distance) < 1 && drive.speed === 0 && !drive.outcome);
      assert.deepEqual([drive.time, drive.rescues], [time + PENALTY, rescues + 1]);
    }
    return drive;
  };
  // 길마다 운이 갈려서 몇 길만 보면 못 믿어요. 열여섯 길의 가운데 값으로 봐요.
  let crashes = 0;
  const behind: number[] = [];
  for (let code = 900; code < 916; code++) {
    const rough = run(code, (d) => ({ ...botInput(d, 9), brake: 0, throttle: 1 })), calm = run(code, (d) => botInput(d));
    crashes += rough.rescues;
    if (rough.rescues) behind.push(rough.time - calm.time);
    if (rough.outcome?.kind !== 'finish') continue;
    // 자취가 시간과 맞아야 최고 기록의 차로 다시 달려요.
    assert.ok(Math.abs((rough.trace.length / 3) * TRACE_STEP - rough.time) < 0.5);
    assert.ok(rough.splits.length === SPRINT / SPLIT && rough.splits.every((t, i) => !i || t > rough.splits[i - 1]));
  }
  behind.sort((a, b) => a - b);
  assert.ok(crashes >= 16 && behind[behind.length >> 1] > PENALTY, `사고 ${crashes}, 느린 만큼 ${behind.map((t) => t.toFixed(0)).join(' ')}`);
  assert.ok(behind.filter((t) => t < 0).length <= behind.length / 8, `박는 쪽이 빠른 길 ${behind.map((t) => t.toFixed(0)).join(' ')}`);
});

test('느릴 때 맞댄 키를 조금 늦게 놓아도 반대쪽으로 넘어간 차가 1초 안에 펴진다', () => {
  // 펴지지 않으면 곧은 길에서도 좌우로 휘청이기를 되풀이해요.
  for (const kmh of [35, 45, 55]) {
    const car = createCar(0, 0, 0);
    car.vx = kmh / 3.6;
    car.gear = 1;
    const run = (seconds: number, steer: number) => { for (let i = 0; i < seconds * 240; i++) stepCar(car, { steer, throttle: 1, brake: 0 }, { ...flat, mu: 0.7 }, 'normal', 1 / 240); };
    const drift = () => Math.atan2(car.vy, car.vx) * 180 / Math.PI;
    run(0.8, -1);
    assert.ok(drift() > 5, `${kmh} km/h 첫 각 ${drift()}`);
    run(0.7, 1);
    assert.ok(drift() < 0, `${kmh} km/h 넘어간 각 ${drift()}`);
    run(1, 0);
    assert.ok(Math.abs(drift()) < 5, `${kmh} km/h 1초 뒤 ${drift()}`);
  }
});

test('길 밖 눈에 파묻혀 서 있으면 벗어난 것으로 치고, 길 위나 눈보라 앞에서 서 있는 것은 그대로 둔다', () => {
  const wait = (mode: 'sprint' | 'free' | 'endless', lat: number, seconds: number, isStarted = true) => {
    const drive = new Drive(mode, new Course(1234));
    drive.road.extend(400);
    const p = drive.road.at(300);
    Object.assign(drive.car, { x: p.x + Math.cos(p.psi) * lat, z: p.z + Math.sin(p.psi) * lat, psi: p.psi });
    drive.spot = drive.road.locate(drive.car.x, drive.car.z, (300 - START) / STEP);
    drive.started = isStarted;
    for (let i = 0; i < seconds * 60; i++) drive.step({ steer: 0, throttle: 0, brake: 0 }, 1 / 60);
    return drive.outcome;
  };
  const { road } = new Course(1234);
  road.extend(400);
  const side = road.at(300).rail || 1, lost = { kind: 'crash', cause: 'lost' };
  assert.equal(wait('sprint', -side * 7, 3), null);
  assert.deepEqual([wait('sprint', -side * 7, 8), wait('free', -side * 7, 8)], [lost, lost]);
  assert.deepEqual([wait('sprint', 1, 8), wait('sprint', -side * 7, 8, false), wait('endless', -side * 7, 8)], [null, null, null]);
});

test('길 밖에서 기어 다니기만 하고 못 돌아오는 차도 놓아주지 않고, 휴게소 마당은 길로 친다', () => {
  // 바위에 걸려 시속 7 km로 헛도는 차는 서 있지 않아서 몇 분이 지나도 끝나지 않았어요.
  const crawl = (mode: 'sprint' | 'free' | 'endless', seconds: number) => {
    const course = new Course(1234);
    course.road.extend(400);
    const side = -(course.road.at(300).rail || 1), drive = new Drive(mode, course);
    drive.started = true;
    for (let i = 0; i < seconds * 60 && !drive.outcome; i++) {
      const s = 300 + (i % 120) / 60, p = course.road.at(s);
      Object.assign(drive.car, { x: p.x + Math.cos(p.psi) * side * 7, z: p.z + Math.sin(p.psi) * side * 7, psi: p.psi, vx: 2, vy: 0, r: 0 });
      drive.spot = course.road.locate(drive.car.x, drive.car.z, Math.round((s - START) / STEP));
      drive.step({ steer: 0, throttle: 0.3, brake: 0 }, 1 / 60);
    }
    return drive.outcome;
  };
  const lost = { kind: 'crash', cause: 'lost' };
  assert.deepEqual([crawl('sprint', 10), crawl('sprint', 14), crawl('free', 14), crawl('endless', 14)], [null, lost, lost, null]);
  const course = new Course(1234), drive = new Drive('free', course), { yard } = course.road;
  course.road.extend(3200);
  if (yard) {
    drive.spot = { ...drive.spot, s: (yard.from + yard.to) / 2, lat: yard.side * 10 };
    assert.equal(drive.isOff, false);
    drive.spot = { ...drive.spot, lat: -yard.side * 10 };
    assert.equal(drive.isOff, true);
  }
});

test('길이 아무리 길어져도 z로 찾은 자리는 처음부터 훑어 찾은 자리와 같다', () => {
  for (const seed of [1234, 77]) {
    const road = new Road(seed);
    road.extend(20000);
    const last = road.samples.length - 1;
    for (let i = 0; i <= last; i++) if (i) assert.ok(road.samples[i].z < road.samples[i - 1].z, `길이 되돌아가요: ${i}`);
    for (const z of [1000, 0.5, -333.3, road.samples[4000].z, road.samples[last].z, road.samples[last].z - 50]) {
      const first = road.samples.findIndex((p) => p.z <= z);
      assert.equal(road.firstBelow(z), first < 0 ? last + 1 : first);
    }
  }
});

test('화면이 느리든 빠르든 같은 곳을 같은 시간에 지난 기록이 된다', () => {
  const times = [20, 30, 60, 120].map((fps) => {
    const drive = placeAt(new Course(1234), SPLIT - 6, 0, 22, 'sprint');
    for (let i = 0; i < fps && !drive.splits.length; i++) drive.step({ steer: 0, throttle: 1, brake: 0 }, 1 / fps);
    return drive.splits[0]?.toFixed(4);
  });
  assert.ok(Number(times[0]) > 0.2, String(times));
  assert.equal(new Set(times).size, 1, times.join(' '));
});

test('결승선은 넘은 순간으로 재서, 걸음의 길이가 다른 90 Hz 화면에서도 기록이 같다', () => {
  // 1/240초의 걸음이 끝난 때로 재면 30 Hz와 90 Hz가 0.0005초까지 벌어져서, 그 사이에 걸린 기록이 0.01초 갈려요.
  const times = [30, 60, 90, 144].map((fps) => {
    const drive = placeAt(new Course(1234), SPRINT - 6, 0, 22, 'sprint');
    for (let i = 0; i < fps && !drive.outcome; i++) drive.step({ steer: 0, throttle: 1, brake: 0 }, 1 / fps);
    assert.equal(drive.outcome?.kind, 'finish');
    return drive.time;
  });
  assert.ok(Math.max(...times) - Math.min(...times) < 0.0001, times.join(' '));
  // 선 바로 앞까지 갔다가 물러난 뒤에 넘어도, 멀리 갔던 자리가 아니라 방금 있던 자리에서부터 재요.
  const dt = 1 / 240, drive = placeAt(new Course(1234), SPRINT - 0.04, 0, 20, 'sprint'), from = drive.spot.s;
  drive.distance = SPRINT - 0.001;
  drive.step({ steer: 0, throttle: 1, brake: 0 }, dt);
  assert.ok(Math.abs(drive.time - (dt * (SPRINT - from)) / (drive.spot.s - from)) < 1e-9, `${drive.time}`);
});

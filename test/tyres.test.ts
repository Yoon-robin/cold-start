import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hearTyres } from '../src/audio/tyres.ts';
import { createCar, type Car } from '../src/sim/car.ts';

const at = (kmh: number, now: Partial<Car> = {}): ReturnType<typeof hearTyres> => {
  const v = kmh / 3.6;
  return hearTyres({ ...createCar(0, 0, 0), vx: v, rollFront: v, rollRear: v, ...now });
};

test('바퀴 소리는 차가 아니라 바퀴가 구르고 미끄러지는 대로 난다', () => {
  const rolling = at(60), hand = at(60, { rollRear: 0 }), locked = at(60, { rollFront: 0, rollRear: 0, brake: 1 }), braking = at(60, { rollFront: 15, rollRear: 15.5, brake: 0.6 });
  assert.ok(rolling.front.size < 0.05 && rolling.rear.size === 0, '그냥 구르면 거의 안 긁어요');
  // 손 브레이크: 뒤만 긁고 구르는 울림이 반으로 줄어요.
  assert.ok(hand.rear.size > 0.9 && hand.front.size === rolling.front.size);
  assert.ok(Math.abs(hand.hum / rolling.hum - 0.5) < 0.01);
  // 잠기면 울림이 그치고, 안 잠기게 밟을 때보다 훨씬 크게 긁어요.
  assert.equal(locked.hum, 0);
  assert.ok(locked.front.size > 3 * braking.front.size && braking.front.size > 2 * rolling.front.size, `${locked.front.size} ${braking.front.size}`);
});

test('서서 헛돌아도 바퀴가 도는 소리가 난다', () => {
  const still = at(0), spinning = at(3, { rollFront: 11, rollRear: 11 });
  assert.equal(still.hum + still.front.size + still.rear.size, 0);
  assert.ok(spinning.hum > 10 && spinning.rear.size > 0.9);
});

test('앞이 밀리는 소리는 낮고 뒤가 도는 소리는 높으며, 많이 미끄러질수록 커진다', () => {
  const push = at(60, { slipFront: 0.4 }), slide = at(60, { slipRear: 0.4 }), more = at(60, { slipRear: 0.6 });
  assert.ok(push.front.size > 0.5 && push.rear.size === 0 && slide.rear.size > 0.5 && slide.front.size < 0.05);
  assert.ok(slide.rear.pitch > 2 * push.front.pitch, `${slide.rear.pitch} ${push.front.pitch}`);
  assert.ok(more.rear.size > slide.rear.size);
  // 평소에 도는 만큼의 미끄러짐까지 들리면 늘 긁는 차가 돼요.
  assert.ok(at(60, { slipRear: 0.06, slipFront: 0.08 }).rear.size < 0.01);
});

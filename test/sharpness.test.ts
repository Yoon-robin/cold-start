import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Sharpness } from '../src/view/sharpness.ts';

/** cost(배율)만큼 걸리는 화면을 그 시간(초) 동안 그려요. 화면은 1/60초보다 빨리 못 그려요. 그동안의 배율을 차례로 돌려줘요. */
function draw(sharpness: Sharpness, seconds: number, cost: (scale: number) => number): number[] {
  const scales = [sharpness.scale];
  for (let time = 0; time < seconds;) {
    const dt = Math.max(1 / 60, cost(sharpness.scale));
    time += dt;
    if (sharpness.watch(dt)) scales.push(sharpness.scale);
  }
  return scales.map((scale) => +scale.toFixed(2));
}
const calm = () => 1 / 60, busy = () => 1 / 35, hot = (scale: number) => 0.03 * scale * scale;

test('빠르면 해상도를 건드리지 않고, 그림이 무거우면 넉넉해질 때까지 낮춘다', () => {
  assert.deepEqual(draw(new Sharpness(), 60, calm), [1]);
  assert.deepEqual(draw(new Sharpness(), 60, hot), [1, 0.85, 0.7]);
  assert.deepEqual(draw(new Sharpness(), 60, (scale) => 0.2 * scale * scale), [1, 0.85, 0.7, 0.55]);
});

test('잠깐 느려서 낮췄으면, 달리는 중에는 그대로 두고 새 판에서 다시 또렷해진다', () => {
  const sharpness = new Sharpness();
  assert.deepEqual(draw(sharpness, 6, busy), [1, 0.85]);
  assert.deepEqual(draw(sharpness, 60, calm), [0.85]);
  assert.ok(sharpness.raise());
  assert.deepEqual(draw(sharpness, 60, calm), [1]);
  assert.ok(!sharpness.raise());
});

test('낮춰도 안 빨라지면 되돌리고, 나중에 그림이 무거워지면 그때는 낮춘다', () => {
  const sharpness = new Sharpness();
  assert.deepEqual(draw(sharpness, 60, busy), [1, 0.85, 1]);
  // 헛수고는 갈수록 드물어져요.
  const wasted = draw(sharpness, 600, busy).filter((scale) => scale < 1).length;
  assert.ok(wasted > 0 && wasted <= 4, `${wasted}`);
  draw(sharpness, 600, calm);
  assert.deepEqual(draw(sharpness, 60, hot), [1, 0.85, 0.7]);
});

test('올려 봤다가 다시 느려지면 되돌리고, 한동안은 새 판마다 올려 보지 않는다', () => {
  const sharpness = new Sharpness();
  draw(sharpness, 30, hot);
  assert.ok(sharpness.raise());
  assert.deepEqual(draw(sharpness, 30, hot), [0.85, 0.7]);
  assert.ok(!sharpness.raise());
  draw(sharpness, 60, hot);
  assert.ok(sharpness.raise());
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { settle } from '../src/view/ride.ts';

const still = () => ({ y: 0, vy: 0, pitch: 0, vp: 0, roll: 0, vr: 0 });

test('오르막과 내리막을 아무리 빨리 달려도 차가 길에 파묻히거나 뜨지 않는다', () => {
  for (const fps of [30, 60, 144]) for (const slope of [-0.08, 0.05, 0.08]) for (const speed of [10, 25, 32]) {
    const body = still(), dt = 1 / fps;
    let ground = 0;
    for (let t = 0; t < 2; t += dt) {
      ground += slope * speed * dt;
      settle(body, { y: ground, pitch: Math.atan(slope), roll: 0 }, slope, speed, dt);
    }
    assert.ok(Math.abs(body.y - ground) < 0.002, `${fps} fps, 기울기 ${slope}, ${speed} m/s: ${((body.y - ground) * 1000).toFixed(0)} mm`);
  }
});

test('길보다 가파른 눈둑에 올라타도 차가 5 cm 넘게 튀어 오르지 않는다', () => {
  const body = still(), dt = 1 / 60;
  let ground = 0, most = 0;
  for (let t = 0; t < 2; t += dt) {
    const slope = t < 0.25 ? 0.55 : 0;
    ground += slope * 10 * dt;
    settle(body, { y: ground, pitch: 0, roll: 0 }, slope, 10, dt);
    most = Math.max(most, body.y - ground);
  }
  assert.ok(most < 0.05, `${(most * 1000).toFixed(0)} mm`);
});

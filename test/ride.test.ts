import assert from 'node:assert/strict';
import { test } from 'node:test';
import { knock, settle, sway } from '../src/view/ride.ts';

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

test('머리는 밟으면 뒤로, 브레이크엔 앞으로, 오른쪽 굽이에선 왼쪽으로 쏠렸다가 돌아온다', () => {
  const after = (ax: number, ay: number) => {
    const lean = { right: 0, ahead: 0, vr: 0, va: 0 };
    for (let i = 0; i < 60; i++) sway(lean, ax, ay, 1 / 60);
    return lean;
  };
  assert.ok(after(3.5, 0).ahead < -0.008);
  const braked = after(-6.5, 0);
  assert.ok(braked.ahead > 0.015 && braked.ahead < 0.04);
  assert.ok(after(0, 6).right < -0.02);
  for (let i = 0; i < 90; i++) sway(braked, 0, 0, 1 / 60);
  assert.ok(Math.abs(braked.ahead) < 0.001);
});

test('정면으로 박으면 머리가 크게 숙여졌다 돌아오고, 핸들을 뚫지 않으며, 스칠 때는 움찔하기만 한다', () => {
  const thrown = (speed: number, fps: number) => {
    const lean = { right: 0, ahead: 0, vr: 0, va: 0 };
    let most = 0;
    knock(lean, 0, -1, speed);
    for (let i = 0; i < fps * 1.5; i++) { sway(lean, 0, 0, 1 / fps); most = Math.max(most, lean.ahead); }
    assert.ok(Math.abs(lean.ahead) < 0.005, `${speed} m/s: 돌아오지 않음`);
    return most;
  };
  for (const fps of [30, 60, 144]) {
    assert.ok(thrown(17, fps) > 0.3 && thrown(40, fps) <= 0.4, `${fps} fps: ${thrown(17, fps).toFixed(2)} m, ${thrown(40, fps).toFixed(2)} m`);
    assert.ok(thrown(2, fps) < 0.03 && thrown(8, fps) < 0.18, `${fps} fps: ${thrown(2, fps).toFixed(2)} m, ${thrown(8, fps).toFixed(2)} m`);
  }
});

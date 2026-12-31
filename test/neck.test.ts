import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Neck, type Ride } from '../src/view/neck.ts';

const STILL: Ride = { ax: 0, ay: 0, y: 0, yaw: 0, pitch: 0, roll: 0 };
/** seconds초 동안 달려요. ride는 그때 몸이 받는 것, watch는 한 장마다 불러요. */
function live(neck: Neck, seconds: number, ride: (t: number) => Partial<Ride>, fps = 60, watch: (t: number) => void = () => {}): Neck {
  for (let i = 1; i <= Math.round(seconds * fps); i++) { neck.update({ ...STILL, ...ride(i / fps) }, 1 / fps); watch(i / fps); }
  return neck;
}

test('머리는 밟으면 뒤로, 브레이크엔 앞으로, 오른쪽 굽이에선 왼쪽으로 쏠렸다가 돌아온다', () => {
  const after = (ax: number, ay: number) => live(new Neck(), 1, () => ({ ax, ay }));
  assert.ok(after(3.5, 0).ahead.at < -0.008);
  const braked = after(-6.5, 0);
  assert.ok(braked.ahead.at > 0.015 && braked.ahead.at < 0.04);
  assert.ok(after(0, 6).right.at < -0.02);
  live(braked, 1.5, () => STILL);
  assert.ok(Math.abs(braked.ahead.at) < 0.001);
});

test('처음에는 확 쏠리고, 목에 힘을 준 뒤에는 덜 쏠린다', () => {
  for (const fps of [30, 60, 144]) {
    let most = 0;
    const neck = new Neck();
    live(neck, 2, () => ({ ay: 4 }), fps, () => { most = Math.max(most, -neck.right.at); });
    assert.ok(most > -neck.right.at * 1.3 && most < 0.05, `${fps} fps: ${(most * 1000).toFixed(0)} → ${(-neck.right.at * 1000).toFixed(0)} mm`);
  }
});

test('정면으로 박으면 머리가 크게 숙여졌다 돌아오고, 핸들을 뚫지 않으며, 스칠 때는 움찔하기만 한다', () => {
  const thrown = (speed: number, fps: number) => {
    const neck = new Neck();
    let most = 0;
    neck.knock(0, -1, speed);
    live(neck, 1.5, () => STILL, fps, () => { most = Math.max(most, neck.ahead.at); });
    assert.ok(Math.abs(neck.ahead.at) < 0.005, `${speed} m/s: 돌아오지 않음`);
    return most;
  };
  for (const fps of [30, 60, 144]) {
    assert.ok(thrown(17, fps) > 0.3 && thrown(40, fps) <= 0.4, `${fps} fps: ${thrown(17, fps).toFixed(2)} m, ${thrown(40, fps).toFixed(2)} m`);
    assert.ok(thrown(2, fps) < 0.03 && thrown(8, fps) < 0.18, `${fps} fps: ${thrown(2, fps).toFixed(2)} m, ${thrown(8, fps).toFixed(2)} m`);
  }
});

test('띠에 걸려 되돌아오는 모습은 화면이 느려도 같다', () => {
  const back = [30, 60, 144].map((fps) => { const neck = new Neck(); neck.knock(0, -1, 17); return live(neck, 1 / 6, () => STILL, fps).ahead.at; });
  assert.ok(Math.max(...back) - Math.min(...back) < 0.03, back.map((at) => at.toFixed(3)).join(', '));
});

test('자리가 한 번에 솟아도 머리가 튀어 오르지 않는다', () => {
  const neck = new Neck();
  for (const [y, dt] of [[0, 1 / 60], [0.01, 0.0005], [0.01, 1 / 60]] as const) neck.update({ ...STILL, y }, dt);
  assert.ok(Math.abs(neck.up.v) < 5, neck.up.v.toFixed(2));
});

test('차가 떨어도 눈은 길에 머물고, 고르게 도는 굽이에서는 앞을 본다', () => {
  for (const fps of [30, 60, 144]) {
    const shaken = new Neck();
    let car = 0, seen = 0;
    live(shaken, 3, (t) => ({ pitch: 0.01 * Math.sin(t * 25) }), fps, (t) => { const pitch = 0.01 * Math.sin(t * 25); car = Math.max(car, Math.abs(pitch)); if (t > 1) seen = Math.max(seen, Math.abs(pitch + shaken.steady.pitch)); });
    assert.ok(seen < car * 0.4, `${fps} fps: 차 ${car.toFixed(4)}, 눈 ${seen.toFixed(4)}`);
    // 오른쪽 굽이 다음에 온 왼쪽 굽이에서도
    const turning = new Neck();
    for (const side of [-1, 1]) {
      live(turning, 3, (t) => ({ yaw: side * 0.4 * t }), fps);
      assert.ok(Math.abs(turning.steady.yaw) < 0.01, `${fps} fps: ${turning.steady.yaw.toFixed(3)}`);
    }
  }
});

test('뒤가 확 돌면 눈이 조금 늦게 따라오되, 반대쪽으로 넘어가지 않는다', () => {
  for (const fps of [30, 60, 144]) for (const side of [-1, 1]) {
    const neck = new Neck();
    let late = 0, over = 0;
    live(neck, 2, (t) => ({ yaw: side * 0.5 * Math.min(1, t / 0.3) }), fps, () => { late = Math.max(late, -side * neck.steady.yaw); over = Math.max(over, side * neck.steady.yaw); });
    assert.ok(late > 0.08 && late < 0.21, `${fps} fps: ${late.toFixed(3)}`);
    assert.ok(over < 0.01, `${fps} fps: ${over.toFixed(3)}`);
    assert.ok(Math.abs(neck.steady.yaw) < 0.005);
  }
});

test('오래 돌던 차가 뚝 멈춰도 시선이 더 돌아가지 않는다', () => {
  for (const fps of [30, 60, 144]) for (const side of [-1, 1]) {
    let over = 0;
    const neck = new Neck();
    live(neck, 5, (t) => ({ yaw: side * Math.min(3, t) }), fps, () => { over = Math.max(over, side * neck.steady.yaw); });
    assert.ok(over < 0.005, `${fps} fps: ${over.toFixed(3)}`);
  }
});

test('한 바퀴를 넘겨 도는 순간에도 시선이 튀지 않는다', () => {
  const neck = new Neck();
  let last = 0, jump = 0;
  live(neck, 2, (t) => { const yaw = 2.6 + 0.5 * t; return { yaw: Math.atan2(Math.sin(yaw), Math.cos(yaw)) }; }, 60, () => { jump = Math.max(jump, Math.abs(neck.steady.yaw - last)); last = neck.steady.yaw; });
  assert.ok(jump < 0.02, jump.toFixed(3));
});

test('턱을 넘으면 머리가 눌렸다 떠오르고, 긴 오르막에서는 제자리에 있다', () => {
  for (const fps of [30, 60, 144]) {
    const neck = new Neck();
    let low = 0, high = 0;
    live(neck, 1.7, (t) => ({ y: 0.03 * Math.min(1, Math.max(0, t - 0.2) / 0.08) }), fps, () => { low = Math.min(low, neck.up.at); high = Math.max(high, neck.up.at); });
    assert.ok(low < -0.008 && high > 0.002 && Math.abs(neck.up.at) < 0.002, `${fps} fps: ${low.toFixed(3)}, ${high.toFixed(3)}`);
    assert.ok(Math.abs(live(new Neck(), 2, (t) => ({ y: 2 * t }), fps).up.at) < 0.001);
  }
});

test('고개는 부드럽게 떼고 멈추며, 보려던 쪽을 넘어가지 않는다', () => {
  for (const fps of [30, 60, 144]) {
    const neck = new Neck();
    const parts = [[neck.gaze, 0.5, 0.6], [neck.glance.x, 1, 0.3], [neck.glance.y, -0.3, 0.3]] as const, most = [0, 0, 0], late = [0, 0, 0];
    for (let i = 1; i <= fps; i++) {
      neck.face(0.5, { x: 1, y: -0.3 }, false, 1 / fps);
      parts.forEach(([s, to], k) => { const near = s.at / to; if (i === 1) assert.ok(near < 0.35, `${fps} fps: 첫 장에 ${near.toFixed(2)}`); most[k] = Math.max(most[k]!, near); if (near < 0.9) late[k] = i / fps; });
    }
    parts.forEach(([s, to, time], k) => assert.ok(most[k]! <= 1.002 && Math.abs(s.at / to - 1) < 0.01 && late[k]! < time, `${fps} fps, ${k}: ${most[k]!.toFixed(3)}, ${late[k]!.toFixed(2)}초`));
    neck.reset();
    neck.face(0, { x: 0, y: 0 }, false, 1 / fps);
    assert.ok(parts.every(([s]) => s.at === 0));
  }
});

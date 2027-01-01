import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createMountains } from '../src/view/mountains.ts';

test('먼 산은 어느 쪽을 봐도 지평선 위로 솟고, 한 바퀴의 이음매가 없고, 발밑까지 이어진다', () => {
  for (const around of [512, 1024]) {
    const { position, face } = createMountains({}, around).geometry.attributes, row = around + 1, rings = position.count / row;
    const rise = (i: number) => Math.max(...Array.from({ length: rings - 1 }, (_, j) => position.getY((j + 1) * row + i) / 590));
    const tops = Array.from({ length: around }, (_, i) => rise(i)).sort((a, b) => a - b);
    // 1도 밑이면 산이 사라지고, 14도를 넘으면 하늘과 달을 가려요.
    assert.ok(tops[0] > 0.017 && tops[around - 1] < 0.245, `${tops[0]}~${tops[around - 1]}`);
    assert.ok(tops[Math.floor(around * 0.9)] - tops[Math.floor(around * 0.1)] > 0.04, '산마루가 너무 평평해요');
    for (let j = 0; j < rings; j++) for (const it of [position, face]) for (const k of [0, 1, 2]) assert.ok(Math.abs(it.getComponent(j * row, k) - it.getComponent(j * row + around, k)) < 0.01);
    assert.ok(position.getY(0) / 590 < -0.5);
  }
});

test('먼 산은 먼 고리부터 그려서 가까운 산이 앞을 가린다', () => {
  const around = 512, { index, attributes: { position } } = createMountains({}, around).geometry, ring = (n: number) => Math.floor(index!.getX(n) / (around + 1));
  let last = Infinity;
  for (let n = 0; n < index!.count; n += around * 6) { assert.ok(ring(n) < last); last = ring(n); }
  assert.equal(last, 0);
  assert.ok(position.count > 0);
});

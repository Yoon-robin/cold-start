import assert from 'node:assert/strict';
import { beforeEach, mock, test } from 'node:test';
import * as THREE from 'three';
import { Burst } from '../src/view/burst.ts';
import { Snowfall } from '../src/view/snowfall.ts';
import { createRng } from '../src/sim/random.ts';

// 가루는 우연으로 날려서, 돌릴 때마다 같은 우연을 써야 경계에서 흔들리지 않아요.
beforeEach(() => { mock.method(Math, 'random', createRng(7)); });

/** 바퀴가 지나가며 날린 가루들이 솟는 높이(m). 공기에 붙들려서 처음 빠르기를 2.6으로 나눈 만큼만 올라가요. */
function rise(kick: number, suck: number): { dense: number[]; thin: number[] } {
  const burst = new Burst(4000, new Snowfall(1).light);
  for (let i = 0; i < 300; i++) burst.wake(i * 0.4, 0, 0, 20, 0, 4, kick, suck);
  const { motion, look } = burst.mesh.geometry.attributes, heights = { dense: [] as number[], thin: [] as number[] };
  for (let i = 0; i < look.count; i++) {
    const kind = look.getY(i);
    if (look.getX(i) > 0.05 && kind < 0.1) heights[kind < 0.02 ? 'dense' : 'thin'].push(motion.getY(i) / 2.6);
  }
  return heights;
}
const at = (heights: number[], part: number) => heights.toSorted((a, b) => a - b)[Math.floor(heights.length * part)];

test('곧게 달릴 때 짙은 눈가루는 뒷유리 아래에 깔리고 옅은 김만 위로 피어오른다. 미끄러지면 짙은 눈째로 솟는다', () => {
  const straight = rise(0, 1), slide = rise(1, 1);
  assert.ok(straight.dense.length > straight.thin.length && straight.thin.length > 100);
  assert.ok(at(straight.dense, 0.9) < 0.9, String(at(straight.dense, 0.9)));
  assert.ok(at(straight.thin, 0.9) > 1.5 * at(straight.dense, 0.9));
  assert.ok(at(slide.dense, 0.9) > 1.3, String(at(slide.dense, 0.9)));
});

test('길섶의 눈을 헤쳐 날린 가루는 차를 앞질러 앞범퍼 앞에 뭉쳐 뜨지 않는다', () => {
  const burst = new Burst(4000, new Snowfall(1).light), speed = 20;
  burst.plow(0, 0, 0, speed, 0, 2000);
  const { motion, look } = burst.mesh.geometry.attributes, along: number[] = [];
  for (let i = 0; i < look.count; i++) if (look.getX(i) > 0.05 && look.getY(i) < 0.5) along.push(motion.getX(i));
  assert.ok(along.length > 300 && at(along, 0.95) < speed, String(at(along, 0.95)));
});

test('밖에서 보면 차가 끌고 가는 눈가루가 배경보다 덜 번지고, 차 안에서는 창밖의 번짐을 그대로 둔다', () => {
  const burst = new Burst(10, new Snowfall(1).light), { material } = burst.mesh;
  for (const from of ['chase', 'roadside'] as const) {
    burst.update(0.01, null, from);
    assert.equal(material.blendSrcAlpha, THREE.ConstantAlphaFactor);
    assert.ok(material.blendAlpha > 0 && material.blendAlpha < 1);
  }
  burst.update(0.01, null, 'seat');
  assert.deepEqual([material.blendSrcAlpha, material.blendDstAlpha], [THREE.ZeroFactor, THREE.OneFactor]);
});

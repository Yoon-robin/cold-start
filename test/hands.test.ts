import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { gloveSkin, WRIST } from '../src/view/glove.ts';
import { gripAt } from '../src/view/hands.ts';

test('핸들이 어디에 있든 한 손은 테를 쥐고 똑같이 돌아요', () => {
  const step = 0.01;
  for (let spin = -2.6; spin < 2.6; spin += step) {
    const isHeld = [true, false].some((isRight) => {
      const a = gripAt(spin, isRight), b = gripAt(spin + step, isRight);
      return a.loose === 0 && b.loose === 0 && Math.abs(b.turn - a.turn - step) < 1e-9;
    });
    assert.ok(isHeld, `핸들 ${spin.toFixed(2)} rad에서 두 손이 다 미끄러져요`);
  }
});

test('두 손은 자리를 건너뛰지 않고, 좌우가 거울처럼 같아요', () => {
  for (let spin = -2.6; spin < 2.6; spin += 0.01) {
    const a = gripAt(spin, true), b = gripAt(spin + 0.01, true), mirrored = gripAt(-spin, false);
    assert.ok(Math.abs(b.turn - a.turn) < 0.0101);
    assert.ok(Math.abs(a.turn + mirrored.turn) < 1e-9 && a.loose === mirrored.loose);
  }
});

test('장갑은 사람 손 크기고, 테를 파고들지 않고 뚫린 데가 없어요', () => {
  const radius = 159, glove = gloveSkin(radius, new THREE.Color(1, 1, 1)), at = glove.attributes.position, edges = new Map<string, number>();
  glove.computeBoundingBox();
  const size = glove.boundingBox!.getSize(new THREE.Vector3());
  // 테를 감아쥐어서 편 손(19 cm)보다 짧아요.
  assert.ok(Math.max(size.x, size.y, size.z) > 110 && Math.max(size.x, size.y, size.z) < 190, `크기 ${size.toArray().map(Math.round)}`);
  for (let i = 0; i < at.count; i++) {
    const [x, y, z] = [at.getX(i), at.getY(i), at.getZ(i)];
    assert.ok(Math.hypot(Math.hypot(x + radius, y) - radius, z) > 14, `테 속에 든 자리 ${[x, y, z].map(Math.round)}`);
  }
  const index = glove.index!.array;
  for (let i = 0; i < index.length; i += 3) for (let j = 0; j < 3; j++) {
    const a = index[i + j], b = index[i + (j + 1) % 3], key = `${Math.min(a, b)} ${Math.max(a, b)}`;
    edges.set(key, (edges.get(key) ?? 0) + (a < b ? 1 : -1));
  }
  // 닫힌 겉면에서는 이웃한 두 삼각형이 모서리를 서로 거꾸로 지나요.
  assert.equal([...edges.values()].filter((n) => n !== 0).length, 0);
});

test('손목은 마디보다 운전자 쪽 뒤에 있고, 장갑이 거기까지 와요', () => {
  assert.ok(WRIST.z > 60 && WRIST.z < 110);
  const at = gloveSkin(159, new THREE.Color(1, 1, 1)).attributes.position, p = new THREE.Vector3();
  let near = Infinity;
  for (let i = 0; i < at.count; i++) near = Math.min(near, p.fromBufferAttribute(at, i).distanceTo(WRIST));
  assert.ok(near < 32, `소매와 ${near.toFixed(0)} mm 떨어졌어요`);
});

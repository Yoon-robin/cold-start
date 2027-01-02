import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { BEAM_REACH, LED, beamAt } from '../src/view/beam.ts';
import { Glare } from '../src/view/glare.ts';

const at = (side: number, up: number) => beamAt(Math.tan((side * Math.PI) / 180), Math.tan((up * Math.PI) / 180));

test('랠리차의 등은 곧은 길 끝을 가장 밝게, 굽이 안쪽의 눈벽까지 넓게 비춘다', () => {
  const far = at(0, 0.5);
  assert.ok(far > 0.8, `가운데 ${far}`);
  for (const side of [-1, 1]) for (const [angle, least, most] of [[20, 0.4, 0.95], [40, 0.3, 0.6], [50, 0.08, 0.35]]) {
    const share = at(side * angle, 0) / far;
    assert.ok(share > least && share < most, `옆 ${side * angle}도: ${share.toFixed(3)}`);
  }
  // 경기 영상에서 가까운 길은 눈벽의 반보다 어두워요. 발밑이 하얗게 타면 먼 길이 안 보여요.
  assert.ok(at(0, -7) < far * 0.25, `발밑 ${at(0, -7)}`);
});

test('위를 자르지 않아 나무와 비탈까지 밝고, 무늬 끝에서는 꺼져 있다', () => {
  assert.ok(at(35, 6) > 0.1 && at(-35, 6) > 0.1, `위 6도 ${at(35, 6)} ${at(-35, 6)}`);
  for (let across = -BEAM_REACH.x; across <= BEAM_REACH.x; across += 0.1) assert.ok(beamAt(across, BEAM_REACH.y) < 0.004 && beamAt(across, -BEAM_REACH.y) < 0.02, `${across}`);
  for (let up = -BEAM_REACH.y; up <= BEAM_REACH.y; up += 0.1) assert.ok(Math.max(beamAt(-BEAM_REACH.x, up), beamAt(BEAM_REACH.x, up)) < 0.004, `${up}`);
});

test('등의 빛깔은 눈을 누렇게 물들이지 않는 흰색이다', () => {
  assert.ok(LED.r / LED.b > 0.9 && LED.r / LED.b <= 1.02, `${LED.r / LED.b}`);
});

test('빛의 가장자리는 선이 아니라 몇 도에 걸쳐 스러진다', () => {
  // 1도 움직일 때마다 줄어드는 몫. 한 도 사이에 확 꺼지면 길과 눈벽에 빛의 경계가 줄로 보여요.
  for (const side of [-1, 1]) for (let angle = 30; angle < 60; angle++) {
    const from = at(side * angle, 0), to = at(side * (angle + 1), 0);
    assert.ok(from < 0.02 || (from - to) / at(0, 0.5) < 0.04, `옆 ${side * angle}도에서 ${(from - to).toFixed(3)}`);
  }
});

const AHEAD = new THREE.Vector3(0, 0, -1);

test('길가의 카메라를 마주 본 등만 번지고, 멀어질수록 렌즈 속에서 커진다', () => {
  const glare = new Glare(new THREE.Texture()), [white, ...rest] = glare.group.children.slice(2) as THREE.Sprite[], veil = rest.at(-1)!;
  const look = (x: number, z: number, beam = 1) => { glare.update(new THREE.Vector3(x, 1, z), AHEAD, beam, 0); return white.visible; };
  assert.ok(look(1, -20) && veil.visible);
  const near = white.scale.y;
  assert.ok(look(1, -60) && white.scale.y > near);
  assert.equal(look(20, 0), false, '옆');
  assert.equal(look(0, 15), false, '뒤');
  assert.equal(look(1, -20, 0), false, '등이 꺼졌을 때');
});

test('앞등 여섯은 저마다 다르게 타고, 차가 비껴 서면 좁은 등부터 사그라든다', () => {
  const glare = new Glare(new THREE.Texture()), lamps = (glare.group.children as THREE.Sprite[]).slice(2, 8);
  const lit = (x: number, z: number) => { glare.update(new THREE.Vector3(x, 1, z), AHEAD, 1, 0); return lamps.map((lamp) => lamp.material.color.g); };
  const front = lit(0, -30), slant = lit(9, -30);
  assert.ok(Math.max(...front) > 1.4 * Math.min(...front), `${front}`);
  const kept = slant.map((light, i) => light / front[i]);
  assert.ok(Math.max(...kept) > 1.4 * Math.min(...kept), `${kept}`);
});

import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { cast, MoonShade, takeCasters } from '../src/view/shadows.ts';
import { MOON } from '../src/view/sky.ts';
import { weatherOf } from '../src/view/weather.ts';

const SIZE = 2048;
/** 차가 at에서 ahead 쪽을 볼 때 그림자를 찍는 카메라에서 본 p의 자리(-1..1)예요. */
function look(shade: MoonShade, light: THREE.DirectionalLight, at: THREE.Vector3, ahead: THREE.Vector3, power = 1) {
  shade.aim(at, ahead, power);
  light.updateMatrixWorld(); light.target.updateMatrixWorld();
  light.shadow.updateMatrices(light);
  const { camera } = light.shadow;
  return (p: THREE.Vector3) => p.clone().applyMatrix4(camera.matrixWorldInverse).applyMatrix4(camera.projectionMatrix);
}
const isInside = ({ x, y, z }: THREE.Vector3) => Math.max(Math.abs(x), Math.abs(y), Math.abs(z)) < 1;

test('어느 쪽으로 달려도 차 밑부터 90 m 앞까지의 길에 달 그림자가 진다', () => {
  const light = new THREE.DirectionalLight(), shade = new MoonShade(light, SIZE), at = new THREE.Vector3(812.3, 47.1, -2210.8);
  for (let turn = 0; turn < 6.28; turn += 0.35) {
    const ahead = new THREE.Vector3(Math.sin(turn), 0, -Math.cos(turn)), seen = look(shade, light, at, ahead);
    for (const far of [0, 20, 45, 70, 90]) for (const lift of [0, 12]) assert.ok(isInside(seen(at.clone().addScaledVector(ahead, far).setY(at.y + lift))), `${turn.toFixed(2)} 쪽 ${far} m 앞, 높이 ${lift} m`);
    // 길가의 나무는 달 쪽으로 50 m 밖에 있어도 길에 그림자를 던져요.
    assert.ok(isInside(seen(at.clone().addScaledVector(ahead, 40).addScaledVector(MOON, 50))));
  }
});

test('차가 조금씩 움직여도 그림자 그림은 칸에 딱 맞춰 옮겨서 가장자리가 기어 다니지 않는다', () => {
  const light = new THREE.DirectionalLight(), shade = new MoonShade(light, SIZE), ahead = new THREE.Vector3(0, 0, -1), stone = new THREE.Vector3(4, 1, -30);
  const places = Array.from({ length: 40 }, (_, i) => look(shade, light, new THREE.Vector3(i * 0.013, 0, i * -0.117), ahead)(stone));
  for (const axis of ['x', 'y'] as const) for (const place of places) {
    const moved = (place[axis] - places[0][axis]) * SIZE / 2;
    assert.ok(Math.abs(moved - Math.round(moved)) < 0.02, `${axis} ${moved}칸`);
  }
});

test('달이 가려지면 그림자를 다시 그리지 않고, 화질이 낮으면 아예 만들지 않는다', () => {
  const light = new THREE.DirectionalLight(), shade = new MoonShade(light, SIZE), here = new THREE.Vector3();
  shade.aim(here, here, 1);
  assert.equal(light.shadow.needsUpdate, true);
  shade.aim(here, here, 0);
  assert.equal(light.shadow.needsUpdate, false);
  const plain = new THREE.DirectionalLight();
  new MoonShade(plain, 0).aim(here, here, 1);
  assert.equal(plain.castShadow, false);
  assert.deepEqual([0, 1, 2].map((code) => weatherOf(code).shade), [1, 0, 0], '달밤에만 또렷한 그림자가 져요');
});

test('전조등과 달은 저마다 맡은 물건만 그린다', () => {
  const beam = new THREE.SpotLight(), moon = new THREE.DirectionalLight(), far = new THREE.Object3D(), near = new THREE.Object3D();
  takeCasters(beam, 'beam'); takeCasters(moon, 'moon');
  cast(far, 'moon'); cast(near, 'beam', 'moon');
  assert.deepEqual([far, near].map((each) => [beam, moon].map((light) => each.layers.test(light.shadow.camera.layers))), [[false, true], [true, true]]);
  assert.ok(far.layers.test(new THREE.PerspectiveCamera().layers), '눈에도 보여야 해요');
});

test('묶은 파일에도 달과 전조등의 그림자가 남는다', () => {
  // 빌드는 안 쓰는 그림자의 셰이더를 걷어요. 개발 화면에는 나오던 달 그림자가 묶은 파일에서만 빠진 적이 있어요(198차례).
  const dropped = /const NONE = \/(.*)\/;/.exec(readFileSync('vite.config.ts', 'utf8'));
  assert.ok(dropped);
  for (const light of ['DIR', 'SPOT']) assert.doesNotMatch(`#if NUM_${light}_LIGHT_SHADOWS > 0`, new RegExp(dropped[1]), light);
});

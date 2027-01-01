import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { INTACT } from '../src/sim/damage.ts';
import { buildTop } from '../src/view/cabin-console.ts';
import { PANE } from '../src/view/cabin-light.ts';
import { Cabin, EYE, eyeAt } from '../src/view/cabin.ts';

test('실내 두 화면은 한 번에 갱신하고, 출발 신호가 지난 뒤에만 GO가 떠요', () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'document');
  const text: string[] = [];
  const ctx = new Proxy({
    fillText(value: string) { text.push(value); },
    getImageData() { return { data: [] }; },
    createLinearGradient() { return { addColorStop() {} }; },
    createRadialGradient() { return { addColorStop() {} }; },
  }, { get: (object, name) => Reflect.get(object, name) ?? (() => {}) });
  Object.defineProperty(globalThis, 'document', { configurable: true, value: { createElement: () => ({ getContext: () => ctx }) } });
  try {
    const cabin = new Cabin(new THREE.Texture(), {
      uCar: { value: new THREE.Matrix4() }, uLamps: { value: [] }, uTints: { value: [] },
      uHaze: { value: [] }, uShade: { value: [] }, uBeam: { value: 1 },
    });
    let triangles = 0, calls = 0;
    cabin.group.traverse(mesh => {
      if (!(mesh instanceof THREE.Mesh)) return;
      const g = mesh.geometry;
      triangles += (g.index?.count ?? g.attributes.position.count) / 3 * (mesh instanceof THREE.InstancedMesh ? mesh.count : 1);
      calls += Array.isArray(mesh.material) ? g.groups.length : 1;
    });
    // 따로 움직이는 조각마다 한 번씩 그려요. 열일곱째는 당기면 움직이는 손 브레이크 손잡이예요.
    assert.ok(triangles <= 60000 && calls <= 17, `${triangles}개, ${calls}번`);
    // three.js는 셰이더를 만드는 함수의 글이 같으면 같은 셰이더로 봐요. 차 안의 재질은 모두 같은 함수로 감싸여서, 표식이 없으면 화면에 거울의 셰이더가 붙어요.
    const kinds = new Map<string, THREE.Material>();
    cabin.group.traverse((mesh) => {
      if (!(mesh instanceof THREE.Mesh) || mesh.material instanceof THREE.ShaderMaterial) return;
      const { type, defines, map, vertexColors } = mesh.material as THREE.MeshBasicMaterial, kind = JSON.stringify([type, defines, !!map, vertexColors]);
      // 거울 둘은 그림만 다르고 하는 일이 같아요.
      assert.ok(!kinds.has(kind) || kinds.get(kind) === mesh.material, `셰이더를 나눠 쓰는 재질: ${kind}`);
      kinds.set(kind, mesh.material as THREE.Material);
    });
    const draw = (now: number, wait: number, gear = 0) => {
      text.length = 0;
      cabin.update({ now, wait, gear, next: gear, time: 59.99, distance: 1750, kmh: 113, rpm: 5000, light: new THREE.Color(), sky: new THREE.Color(), pull: 0, steer: 0, wetness: .5, gust: { x: 0, z: 0 } }, 1/60);
      return [...text];
    };
    cabin.settle(0);
    cabin.paintRadio('눈길');
    const initial = draw(0, 0);
    for (const word of ['1', '113', '6328', '1.75 km', '0:59.9', '눈길']) assert.ok(initial.includes(word), word);
    assert.ok(!initial.includes('GO'));
    assert.deepEqual(draw(.03, 0), []);
    for (let i = 5; i>0; i--) assert.equal(draw(6-i, i)[0], String(i));
    assert.equal(draw(6, 0)[0], 'GO');
    assert.equal(draw(6.8, 0)[0], 'GO');
    assert.equal(draw(6.91, 0, 2)[0], '3');
    cabin.paintRadio(null);
    assert.ok(!draw(7.1, 0).includes('눈길'));
    cabin.settle(-1);
    assert.equal(draw(0, 0, -1)[0], 'R');
    cabin.wear({ dents: [{ x: .4, z: -2, nx: 0, nz: 1, deep: .4 }], rubs: [0, 0] }, false);
    cabin.wear(INTACT, false);
  } finally {
    if (original) Object.defineProperty(globalThis, 'document', original);
    else Reflect.deleteProperty(globalThis, 'document');
  }
});

test('계기판 덮개는 화면 위로 솟되, 앉은 눈에서 앞유리를 가리지 않아요', () => {
  const at = buildTop().attributes.position, eyes = [eyeAt(16 / 9), eyeAt(393 / 740)];
  const slope = (eye: THREE.Vector3, y: number, z: number) => (eye.y - y) / (eye.z - z);
  let cowl = 0;
  for (let i = 0; i < at.count; i++) {
    const [x, y, z] = [at.getX(i), at.getY(i), at.getZ(i)].map((n) => n / 1000);
    if (z > -0.99) for (const eye of eyes) assert.ok(slope(eye, y, z) > slope(eye, PANE.low, -1), `${[x, y, z].map((n) => n.toFixed(2))}이 앞유리를 가려요`);
    if (Math.abs(x - EYE.x) < 0.05) cowl = Math.max(cowl, y);
  }
  // 화면의 위 끝은 높이 0.89 m예요.
  assert.ok(cowl > 0.9, `덮개의 높이 ${cowl.toFixed(2)} m`);
});

test('세로 화면에서는 앞유리에 다가앉아서, 앞유리가 위아래로 더 넓게 보여요', () => {
  const view = (aspect: number) => { const eye = eyeAt(aspect); return Math.atan2(PANE.low + PANE.rise - eye.y, eye.z + 1 - PANE.run) + Math.atan2(eye.y - PANE.low, eye.z + 1); };
  assert.deepEqual(eyeAt(1440 / 810), EYE);
  for (const aspect of [393 / 740, 320 / 568]) assert.ok(view(aspect) > view(1440 / 810) * 1.3, `${(view(aspect) / view(1440 / 810)).toFixed(2)}배`);
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { Cabin } from '../src/view/cabin.ts';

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
    assert.ok(triangles <= 60000 && calls <= 16, `${triangles}개, ${calls}번`);
    const draw = (now: number, wait: number, gear = 0) => {
      text.length = 0;
      cabin.update({ now, wait, gear, time: 59.99, distance: 1750, kmh: 113, rpm: 5000, light: new THREE.Color(), steer: 0, wetness: .5, gust: { x: 0, z: 0 } }, 1/60);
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
    cabin.crumple(.9);
    cabin.crumple(0);
  } finally {
    if (original) Object.defineProperty(globalThis, 'document', original);
    else Reflect.deleteProperty(globalThis, 'document');
  }
});

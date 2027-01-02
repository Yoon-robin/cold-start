import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { DataTexture, Matrix4, Texture, Vector3, type InstancedMesh } from 'three';
import { Road } from '../src/sim/road.ts';
import { banks } from '../src/view/banks.ts';
import { Batch } from '../src/view/fixtures.ts';
import { brokenSnow, LENGTH, ploughed } from '../src/view/roadbed.ts';
import { Boulders, readShapes, shapeOf, stand, type Rock } from '../src/view/rocks.ts';

test('길가의 바위와 풀은 차가 다니는 폭 밖에 있고, 그 안의 눈덩이는 바퀴 높이보다 낮다', () => {
  let rocks = 0, clods = 0;
  for (const seed of [1234, 90210, 77]) {
    const road = new Road(seed), batch = new Batch();
    road.extend(2400);
    for (let from = 0; from < 1920; from += LENGTH) {
      const job = banks(batch, road, from);
      let step = job.next();
      while (!step.done) step = job.next();
      const at = step.value?.getAttribute('position'), uv = step.value?.getAttribute('uv');
      const start = road.at(from);
      let index = road.locate(start.x, start.z, road.samples.findIndex((p) => p.s >= from)).index;
      for (let i = 0; at && uv && i < at.count; i++) {
        const x = at.getX(i), z = at.getZ(i);
        // 터널을 지난 첫 덩어리는 조각의 처음에서 멀어요. 찾는 범위의 끝에 걸리면 거기서 다시 찾아요.
        let spot = road.locate(x, z, index);
        while (spot.index !== index) spot = road.locate(x, z, index = spot.index);
        const lat = Math.abs(spot.lat), up = at.getY(i) - road.height(x, z, spot);
        // 고드름은 uv의 y가 -2예요.
        if (uv.getX(i) === 1 || uv.getY(i) === -2) { rocks++; assert.ok(lat > 7.3, `길 ${seed} ${spot.s.toFixed(0)} m: 바위가 ${lat.toFixed(2)} m에`); }
        else if (lat < 7.3) { clods++; assert.ok(up < 0.25, `길 ${seed} ${spot.s.toFixed(0)} m, 옆으로 ${lat.toFixed(2)} m: 높이 ${up.toFixed(2)} m`); }
      }
    }
  }
  assert.ok(rocks > 1000 && clods > 10_000, `바위 ${rocks}, 눈덩이 ${clods}`);
});

test('밀어 쌓은 눈은 차도에 올라오지 않고, 마루가 한 걸음마다 울퉁불퉁하며 바퀴 높이보다 낮다', () => {
  let most = 0, rough = 0, count = 0;
  for (const side of [-1, 1]) for (let s = 0; s < 1500; s += 0.25) {
    for (let a = 0; a <= 3.9; a += 0.3) assert.equal(Math.abs(ploughed(s, side * a, 1)), 0, `${s} m, 옆으로 ${a} m`);
    for (let a = 4; a < 6.4; a += 0.2) most = Math.max(most, ploughed(s, side * a, 1));
    const top = (at: number) => ploughed(at, side * 5.3, brokenSnow(at, side));
    rough += Math.abs(top(s) - (top(s - 0.5) + top(s + 0.5)) / 2); count++;
  }
  assert.ok(most < 0.2, `가장 높은 데 ${most.toFixed(3)} m`);
  assert.ok(rough / count > 0.02, `반 걸음 사이의 굴곡 ${(rough / count * 100).toFixed(1)} cm`);
});

test('받은 바위 모델은 차가 다니는 폭 밖에 서고, 밑동이 땅에 묻히고, 보이는 것을 빠뜨리지 않는다', () => {
  const file = readFileSync('public/rocks.bin'), shapes = readShapes(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength)), { data, width, height } = shapes.image, row = Math.sqrt(width);
  // 모양마다 바둑판 가장자리의 정점. 땅에 묻히는 밑동이에요.
  const feet = Array.from({ length: height / 2 }, (_, n) => {
    const points = Array.from({ length: width }, (_, i) => new Vector3().fromArray(data as Float32Array, (n * 2 * width + i) * 4));
    for (const p of points) assert.ok(Math.hypot(p.x, p.z) < 1.01 && p.y < 1.01, `모양 ${n}이 반지름 1을 넘어요`);
    return points.filter((_, i) => i % row === 0 || i % row === row - 1 || i < row || i >= width - row).filter((_, i) => i % 5 === 0);
  });
  const boulders = new Boulders({ map: new Texture(), shapes, stone: new DataTexture() }), meshes = boulders.group.children as InstancedMesh[], to = new Matrix4(), at = new Vector3();
  let count = 0;
  for (const seed of [1234, 90210, 77]) {
    const road = new Road(seed), batch = new Batch(), pieces: Rock[][] = [];
    road.extend(2400);
    for (let from = 0; from < 1920; from += LENGTH) {
      const rocks: Rock[] = [];
      for (const _ of banks(batch, road, from, [], rocks));
      pieces.push(rocks);
      for (const rock of rocks) {
        stand(rock, to);
        let { index } = road.locate(rock.x, rock.z, road.samples.findIndex((p) => p.s >= rock.s));
        for (let k = 0; k < 12; k++) {
          const { lat, index: next } = road.locate(at.set(Math.cos(k * 0.524), 0, Math.sin(k * 0.524)).applyMatrix4(to).x, at.z, index);
          index = next;
          assert.ok(Math.abs(lat) > 7.3, `길 ${seed} ${rock.s.toFixed(0)} m: 바위가 ${Math.abs(lat).toFixed(2)} m에`);
        }
        for (const foot of feet[shapeOf(rock)]) {
          at.copy(foot).applyMatrix4(to);
          const up = at.y - road.hill(at.x, at.z);
          assert.ok(up < 0.1, `길 ${seed} ${rock.s.toFixed(0)} m: 바위 밑동이 ${up.toFixed(2)} m 떠 있어요`);
        }
        count++;
      }
    }
    // 앞뒤로 보이는 다섯 조각의 바위가 모두 서요.
    for (let i = 0; i + 5 <= pieces.length; i++) {
      const seen = pieces.slice(i, i + 5).flat();
      boulders.place(seen, (i + 2.5) * LENGTH);
      assert.equal(meshes.reduce((sum, mesh) => sum + mesh.count, 0), seen.length, `길 ${seed} ${i * LENGTH} m`);
    }
  }
  assert.ok(count > 2000, `바위 ${count}`);
});

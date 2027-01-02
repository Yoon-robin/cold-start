import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { InstancedMesh, Matrix4, Texture, Vector3 } from 'three';
import { Forest } from '../src/sim/forest.ts';
import { Road } from '../src/sim/road.ts';
import { Trees, readShapes } from '../src/view/trees.ts';
import { rails } from '../src/view/rail.ts';
import { batches } from '../src/view/fixtures.ts';

const evergreens = () => { const { buffer, byteOffset, byteLength } = readFileSync(new URL('../public/trees.bin', import.meta.url)); return readShapes(buffer.slice(byteOffset, byteOffset + byteLength) as ArrayBuffer); };

test('숲의 거리 단계가 바뀌어도 밑동과 기울기가 같고 기울기는 6도 이내다', () => {
  const road = new Road(1234), trees = new Trees(165);
  road.extend(1800);
  trees.reset(new Forest(road));
  // 받은 상록수까지 심은 숲이에요.
  trees.grow({ map: new Texture(), shapes: evergreens() });
  const key = (x: number, z: number) => [Math.fround(x), Math.fround(z)].join(',');
  const seen = new Map<string, number[]>();
  let leaning = 0;
  for (const s of [660, 700, 740]) {
    const { x, z } = road.at(s);
    trees.update(x, z);
    const roots = new Map([...trees.cellsNear(x, z)].flat().filter(t => Math.hypot(t.x - x, t.z - z) <= 165).map(t => [key(t.x, t.z), t]));
    for (const mesh of trees.group.children) {
      assert.ok(mesh instanceof InstancedMesh);
      // 한 그루도 없는 묶음은 그리러 가지 않아요.
      assert.equal(mesh.visible, mesh.count > 0);
      for (let i = 0; i < mesh.count; i++) {
        const m = new Matrix4();
        mesh.getMatrixAt(i, m);
        const p = new Vector3().setFromMatrixPosition(m), id = key(p.x, p.z);
        const tree = roots.get(id);
        assert.ok(tree);
        assert.equal(p.y, Math.fround(tree.y));
        roots.delete(id);
        if (seen.has(id)) assert.deepEqual(m.elements, seen.get(id));
        seen.set(id, m.elements);
        const angle = new Vector3().setFromMatrixColumn(m, 1).angleTo(new Vector3(0, 1, 0)) * 180 / Math.PI;
        assert.ok(angle <= 6);
        if (angle > 5.3) leaning++;
      }
    }
    assert.equal(roots.size, 0);
  }
  assert.ok(leaning > 0);
});

test('받은 나무는 모양마다 키가 12 m쯤이고 밑동이 땅속까지 이어지고, 받기 전에는 잎 진 나무가 대신 선다', () => {
  for (const [name, g] of evergreens()) {
    g.computeBoundingBox();
    const { min, max } = g.boundingBox!, { count } = g.attributes.position;
    assert.ok(max.y > 11.5 && max.y < 12.6 && min.y < -0.4, `${name} ${min.y}~${max.y}`);
    assert.ok(Math.max(max.x, max.z, -min.x, -min.z) < 4.5 && g.index!.array.every((i) => i < count), name);
    // 먼 나무의 판은 줄마다 너비가 다르게 늘어요. 가운데에도 점이 있어야 줄기가 지그재그로 꺾이지 않아요.
    const at = g.attributes.position, heights = new Set<number>(), middles = new Set<number>();
    for (let i = 0; i < count; i++) { heights.add(at.getY(i)); if (Math.hypot(at.getX(i), at.getZ(i)) < 0.01) middles.add(at.getY(i)); }
    if (name.startsWith('far')) assert.deepEqual(middles, heights, name);
  }
  assert.throws(() => readShapes(new ArrayBuffer(8)));
  const road = new Road(1234), trees = new Trees(165);
  road.extend(1800);
  trees.reset(new Forest(road));
  const { x, z } = road.at(700), planted = () => trees.group.children.reduce((sum, mesh) => sum + (mesh as InstancedMesh).count, 0);
  trees.update(x, z);
  const before = planted();
  trees.grow({ map: new Texture(), shapes: evergreens() });
  trees.update(x, z);
  assert.ok(before > 500 && planted() === before, `${before} → ${planted()}`);
});

test('먼 언덕에도 땅끝까지 숲이 서고, 그 나무는 가까이 왔을 때와 같은 자리에 있고 그림자를 던지지 않는다', () => {
  const road = new Road(261230), trees = new Trees(165, 228), forest = new Forest(road);
  road.extend(1800);
  trees.reset(forest);
  trees.grow({ map: new Texture(), shapes: evergreens() });
  const { x, z } = road.at(640), key = (at: { x: number; z: number }) => `${Math.fround(at.x)},${Math.fround(at.z)}`, seen = new Set<string>();
  trees.update(x, z);
  for (const mesh of trees.group.children as InstancedMesh[]) for (let i = 0; i < mesh.count; i++) {
    const m = new Matrix4(), p = new Vector3();
    mesh.getMatrixAt(i, m);
    p.setFromMatrixPosition(m);
    seen.add(key(p));
    if (Math.hypot(p.x - x, p.z - z) > 166) assert.ok(!mesh.castShadow);
  }
  const far = [...trees.cellsNear(x, z, 228)].flat().filter((t) => t.species !== 'shrub' && Math.hypot(t.x - x, t.z - z) <= 228);
  assert.ok(far.length > 2000 && far.every((t) => seen.has(key(t))), `${far.filter((t) => !seen.has(key(t))).length}그루가 빠졌어요`);
});

test('이웃한 나무는 키가 비슷하고, 숲마다 키가 다르고, 어린나무는 차도 밖에 무리 지어 선다', () => {
  const gaps: number[] = [], tops: number[] = [];
  let sprouts = 0, lonely = 0;
  for (const seed of [261230, 3377, 1234]) {
    const road = new Road(seed), trees = new Trees(165);
    road.extend(2800);
    trees.reset(new Forest(road));
    trees.grow({ map: new Texture(), shapes: evergreens() });
    for (let s = 100; s < 2600; s += 120) {
      const p = road.at(s), stand: { x: number; z: number; tall: number }[] = [];
      trees.update(p.x, p.z);
      const young = [...trees.cellsNear(p.x, p.z, 60)].flat().filter((t) => t.species === 'sapling');
      for (const t of young) {
        const away = Math.min(...road.samples.map((q) => Math.hypot(q.x - t.x, q.z - t.z)));
        assert.ok(t.radius === 0 && away > 7.5, `길 ${seed} ${s} m 둘레: 어린나무가 길에서 ${away.toFixed(1)} m에`);
        sprouts++;
        if (!young.some((o) => o !== t && Math.hypot(o.x - t.x, o.z - t.z) < 5)) lonely++;
      }
      // 처음 다섯은 잎 진 나무, 여섯째는 덤불이에요. 키가 6 m를 넘는 것만 봐요.
      for (const mesh of trees.group.children.slice(6) as InstancedMesh[]) for (let i = 0; i < mesh.count; i++) {
        const m = new Matrix4(), at = new Vector3();
        mesh.getMatrixAt(i, m); at.setFromMatrixPosition(m);
        const tall = 12 * new Vector3().setFromMatrixColumn(m, 1).length();
        if (Math.hypot(at.x - p.x, at.z - p.z) < 60 && tall > 6.6) stand.push({ x: at.x, z: at.z, tall });
      }
      for (const a of stand) for (const b of stand) if (a !== b && Math.hypot(a.x - b.x, a.z - b.z) < 9) gaps.push(Math.abs(a.tall - b.tall) / Math.max(a.tall, b.tall));
      tops.push(...stand.map(({ tall }) => tall));
    }
  }
  gaps.sort((a, b) => a - b); tops.sort((a, b) => a - b);
  const part = (list: number[], t: number) => list[Math.floor(list.length * t)];
  assert.ok(part(gaps, 0.5) < 0.12, `이웃의 키 차이 가운데 값 ${(part(gaps, 0.5) * 100).toFixed(0)}%`);
  assert.ok(part(tops, 0.95) / part(tops, 0.05) > 1.7, `숲마다의 키 ${part(tops, 0.05).toFixed(1)}~${part(tops, 0.95).toFixed(1)}`);
  assert.ok(sprouts > 300 && lonely / sprouts < 0.1, `어린나무 ${sprouts}그루 가운데 외톨이 ${lonely}`);
});

/** 곧은 난간 64 m에 얹힌 눈을, 붙어 있는 삼각형끼리 모은 덩이 */
function snowOnRail() {
  const road = new Road(1234), parts = batches();
  road.extend(200);
  const p = road.at(80);
  road.at = s => ({ ...p, s, x: 0, y: 0, z: -s, psi: 0, bank: 0, k: 0, tunnel: 0, ease: 0, rail: 1, railFrom: -100 });
  rails(parts, road, 0, 64);
  const g = parts.snow.geometry(), pos = g.attributes.position, index = g.index!;
  const links = Array.from({ length: pos.count }, () => new Set<number>());
  for (let i = 0; i < index.count; i += 3) {
    const ids = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
    for (const a of ids) for (const b of ids) links[a].add(b);
  }
  const lumps: number[][] = [], seen = new Set<number>();
  for (let i = 0; i < pos.count; i++) {
    if (seen.has(i) || !links[i].size) continue;
    const group = new Set([i]);
    for (const j of group) {
      seen.add(j);
      for (const k of links[j]) group.add(k);
    }
    lumps.push([...group]);
  }
  return { pos, lumps };
}

test('직선 난간의 눈은 30 cm에서 3 m 사이로 끊기고 철판이 드러난다', () => {
  const { pos, lumps } = snowOnRail(), runs: [number, number][] = [];
  for (const ids of lumps) {
    const x = ids.reduce((sum, j) => sum + pos.getX(j), 0) / ids.length;
    if (x > 4.92 || pos.getY(ids[0]) < .67 || pos.getY(ids[0]) > 1.04) continue;
    const along = ids.map(j => -pos.getZ(j));
    runs.push([Math.min(...along), Math.max(...along)]);
  }
  assert.ok(runs.length >= 16);
  let end = -Infinity;
  for (const [a, b] of runs.sort(([a], [b]) => a - b)) {
    assert.ok(a > end && b - a >= .299 && b - a <= 3.001, String(b - a));
    end = b;
  }
});

test('난간 기둥의 눈은 도장처럼 되풀이되지 않고, 밑동에 둔덕이 줄지어 서지 않는다', () => {
  const { pos, lumps } = snowOnRail();
  const posts = lumps.map((ids) => {
    const x = ids.map((j) => pos.getX(j)), y = ids.map((j) => pos.getY(j)), z = ids.map((j) => pos.getZ(j));
    return { x: x.reduce((a, b) => a + b) / x.length, top: Math.max(...y), high: Math.max(...y) - Math.min(...y), long: Math.max(...z) - Math.min(...z) };
  }).filter(({ x }) => x > 4.92);
  const heads = posts.filter(({ top, x }) => top > .7 && x > 4.95), feet = posts.filter(({ top }) => top <= .7);
  assert.ok(heads.length >= 6 && heads.length <= 15, `열여섯 기둥 가운데 ${heads.length}개에 눈`);
  const highs = heads.map(({ high }) => high);
  assert.ok(Math.max(...highs) > Math.min(...highs) * 2.5, highs.map((h) => h.toFixed(3)).join(' '));
  assert.ok(feet.length >= 12 && feet.every(({ long }) => long < .8), feet.map(({ long }) => long.toFixed(2)).join(' '));
});

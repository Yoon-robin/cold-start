import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SPRINT } from '../src/sim/drive.ts';
import { CELL, Forest } from '../src/sim/forest.ts';
import { HOUSE_CLEAR, housesOf, type Land } from '../src/sim/land.ts';
import { Road } from '../src/sim/road.ts';

const CODES = [1, 77, 1234, 9001, 261228, 261229, 261230, 261231, 270101, 270102];

const build = (code: number) => { const road = new Road(code); road.extend(3600); return road; };

/** 출발부터 정상까지 차례로 나오는 땅 */
function landsOf(road: Road): Land[] {
  const lands: Land[] = [];
  for (let s = 0; s < 3400; s += 10) { const { land } = road.at(s); if (land !== lands.at(-1)) lands.push(land); }
  return lands;
}

test('둘레의 땅이 바뀌어도 길의 굽이와 높이, 난간, 가로등, 빙판은 그대로라 남은 기록이 맞아요', () => {
  // 땅을 나누기 전(178차례)의 길에서 잰 값: 3 km 자리의 x, y, z와 모든 표본의 합
  for (const [code, x, y, z, sum] of [
    [1, -527.998, 77.037, -2401.991, -3199499.2],
    [1234, 1206.591, 66.553, -2231.814, 2389687.4],
    [9001, -809.803, 42.580, -2377.291, -3052803.6],
    [261231, -1171.697, 74.438, -2110.363, -4423712.9],
    [270101, 649.731, 77.827, -2150.929, -629536.0],
  ]) {
    const road = new Road(code); road.extend(3100);
    const p = road.at(3000);
    let all = 0;
    for (const p of road.samples) if (p.s <= 3000) all += p.x * 3 + p.y * 7 + p.z + p.psi * 100 + p.bank * 50 + p.ice + p.tunnel * 5 + p.rail * 11 + (p.isLit ? 2 : 0);
    assert.deepEqual([p.x, p.y, p.z].map((v) => +v.toFixed(3)), [x, y, z], `${code}`);
    assert.ok(Math.abs(all - sum) < 0.1, `${code} ${all}`);
  }
});

test('정상까지 숲, 마을, 고원이 다 나오고 같은 땅이 이어지지 않아요. 정상은 늘 숲이에요', () => {
  let lakes = 0;
  for (const code of CODES) {
    const road = build(code), kinds = landsOf(road).map(({ kind }) => kind);
    for (const kind of ['forest', 'village', 'field'] as const) assert.ok(kinds.includes(kind), `${code}에 ${kind}가 없어요: ${kinds}`);
    for (const [i, kind] of kinds.entries()) assert.notEqual(kind, kinds[i + 1], `${code} ${kinds}`);
    assert.equal(road.at(SPRINT).land.kind, 'forest');
    if (kinds.includes('lake')) lakes++;
  }
  assert.ok(lakes >= CODES.length / 2, `호수가 있는 길 ${lakes}`);
});

test('마을의 집은 길과 나무와 겹치지 않아요', () => {
  let count = 0;
  for (const code of CODES) {
    const road = build(code), forest = new Forest(road);
    for (const land of landsOf(road)) for (const { x, z, s } of housesOf(road, land)) {
      count++;
      assert.ok(road.survey(x, z).gap > 10, `${code} ${s}`);
      const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const tree of forest.cell(cx + i, cz + j)) {
        assert.ok(Math.hypot(tree.x - x, tree.z - z) >= HOUSE_CLEAR, `${code} ${s}`);
      }
    }
  }
  assert.ok(count > CODES.length * 8, `집 ${count}채`);
});

test('호수의 얼음은 길보다 낮고, 물가가 닫혀 있어서 칼로 자른 듯한 끝이 없어요', () => {
  let water = 0, cut = 0;
  for (const code of CODES) {
    const road = build(code);
    for (const { kind, from, to, side, level } of landsOf(road)) {
      if (kind !== 'lake') continue;
      for (let s = from - 40; s < to + 40; s += 4) {
        const p = road.at(s);
        if (s >= from && s <= to) assert.ok(p.y - level > 1.9 && !p.tunnel, `${code} ${s}`);
        for (let lat = 8; lat < 150; lat += 4) {
          const x = p.x + Math.cos(p.psi) * lat * side, z = p.z + Math.sin(p.psi) * lat * side, here = road.survey(x, z);
          if (here.y > here.ice) continue;
          water++;
          // 얼음이 끝나는 자리는 땅이 얼음보다 높아야 해요.
          for (const [dx, dz] of [[2, 0], [-2, 0], [0, 2], [0, -2]]) { const next = road.survey(x + dx, z + dz); if (next.ice === -Infinity && next.y < here.ice - 0.3) cut++; }
          assert.equal(road.hill(x, z), here.ice);
        }
      }
    }
  }
  assert.ok(water > 1500, `얼음 ${water}`);
  assert.ok(cut < water * 0.01, `끊긴 자리 ${cut} / ${water}`);
});

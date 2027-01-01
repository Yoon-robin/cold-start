import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Road } from '../src/sim/road.ts';
import { batches } from '../src/view/fixtures.ts';
import { house } from '../src/view/village.ts';
import { SPAN } from '../src/view/walls.ts';

/** 평지에 집 한 채를 지어 봐요. */
function build(kind: 'house' | 'block', variant: number) {
  const road = new Road(1234), parts = batches();
  road.hill = () => 0;
  house(parts, road, { kind, s: 0, side: 1, x: 0, y: 0, z: 0, psi: 0, variant });
  return parts;
}
const VARIANTS = Array.from({ length: 21 }, (_, i) => (i + 0.5) / 21);

test('불 켠 창은 제 둘레의 벽을 비추지 않아요. 벽에 번지는 빛은 집마다 문 위 전구 하나뿐이에요', () => {
  for (const variant of VARIANTS) for (const [kind, lamps] of [['house', 1], ['block', 0]] as const) {
    const at = build(kind, variant).shine.geometry().attributes.position;
    let high = 0;
    for (let i = 0; i < at.count; i++) if (at.getY(i) > 0.5) high++;
    assert.ok(high <= lamps * 4, `${kind} ${variant.toFixed(2)}: 벽에 뜬 빛 ${high / 4}곳`);
  }
});

test('집의 벽은 한 가지 겉만 입고, 벽을 도는 동안 다른 겉의 칸으로 넘어가지 않아요', () => {
  const skins = new Set<number>();
  let walls = 0;
  for (const variant of VARIANTS) for (const kind of ['house', 'block'] as const) {
    const { wall } = build(kind, variant), { uv } = wall.geometry().attributes, used = new Set<number>();
    // 집 네 채에 하나는 벽이 없는 비닐하우스예요.
    if (!wall.size) { assert.equal(kind, 'house'); continue; }
    walls++;
    for (let i = 0; i < uv.count; i++) used.add(Math.floor(uv.getX(i) / SPAN));
    assert.equal(used.size, 1, `${kind} ${variant.toFixed(2)}: ${[...used]}`);
    skins.add([...used][0]);
  }
  assert.ok(walls > VARIANTS.length * 1.5, `벽이 있는 집 ${walls}채`);
  assert.deepEqual([...skins].sort(), [0, 1, 2, 3]);
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BEAM_REACH, beamAt } from '../src/view/textures.ts';

const at = (side: number, up: number) => beamAt(Math.tan((side * Math.PI) / 180), Math.tan((up * Math.PI) / 180));

test('전조등은 굽이 안쪽 길까지 옆으로 퍼지고, 가운데를 가장 밝게 비춘다', () => {
  const middle = at(0, -1.5);
  for (const side of [-1, 1]) {
    for (const [angle, least, most] of [[30, 0.06, 0.14], [40, 0.03, 0.07], [50, 0.012, 0.04]]) {
      const share = at(side * angle, -3) / middle;
      assert.ok(share > least && share < most, `옆 ${side * angle}도: ${share.toFixed(3)}`);
    }
  }
  assert.ok(middle > 0.8);
});

test('전조등은 마주 오는 눈높이 위로 거의 새지 않고, 무늬 끝에서 꺼져 있다', () => {
  for (const [side, most] of [[-45, 0.01], [-20, 0.05], [20, 0.05], [45, 0.01]]) assert.ok(at(side, 20) < most, `옆 ${side}도 위 20도: ${at(side, 20)}`);
  for (let across = -BEAM_REACH.x; across <= BEAM_REACH.x; across += 0.1) assert.ok(beamAt(across, BEAM_REACH.y) < 0.004 && beamAt(across, -BEAM_REACH.y) < 0.02, `${across}`);
  for (let up = -BEAM_REACH.y; up <= BEAM_REACH.y; up += 0.1) assert.ok(Math.max(beamAt(-BEAM_REACH.x, up), beamAt(BEAM_REACH.x, up)) < 0.004, `${up}`);
});

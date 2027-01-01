import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { NIGHT, Stand, fitPicture } from '../src/view/stand.ts';

/** 차에서 본 점이 화면의 어디(px)에 오는지. 게임의 카메라(setViewOffset)와 같은 셈이에요. */
function spot(room: { x: number; y: number; w: number; h: number }, width: number, height: number, point: THREE.Vector3): { x: number; y: number } {
  const { at, turn, tan, shift } = new Stand(-1, true).watch(room, width / height);
  const p = point.clone().sub(at).applyQuaternion(turn.clone().invert()), unit = height / 2 / tan / -p.z;
  return { x: width * (0.5 - shift.x) + p.x * unit, y: height * (0.5 - shift.y) - p.y * unit };
}

const NOSE = new THREE.Vector3(0, 0.6, -2), TAIL = new THREE.Vector3(0, 0.6, 2.3);
const SCREENS = [
  { name: 'PC', width: 1440, height: 810, room: { x: 0, y: 0.12, w: 1, h: 0.49 }, picture: NIGHT.wide },
  { name: '큰 화면', width: 1920, height: 1080, room: { x: 0, y: 0.11, w: 1, h: 0.51 }, picture: NIGHT.wide },
  { name: '휴대폰', width: 393, height: 740, room: { x: 0, y: 0.08, w: 1, h: 0.55 }, picture: NIGHT.tall },
  { name: '긴 휴대폰', width: 390, height: 844, room: { x: 0, y: 0.07, w: 1, h: 0.58 }, picture: NIGHT.tall },
];

for (const { name, width, height, room, picture } of SCREENS) test(`${name}: 불 꺼진 차의 사진이 진짜 차가 나타날 자리에 겹쳐요`, () => {
  const { scale, x, y } = fitPicture(picture, room, width, height), cover = Math.max(width / picture.width, height / picture.height);
  for (const point of [NOSE, TAIL]) {
    const live = spot(room, width, height, point), shot = spot(picture.room, picture.width, picture.height, point);
    const seen = { x: width / 2 + x + (shot.x - picture.width / 2) * cover * scale, y: height / 2 + y + (shot.y - picture.height / 2) * cover * scale };
    const off = Math.hypot(seen.x - live.x, seen.y - live.y);
    assert.ok(off < width * 0.02, `${off.toFixed(1)}px 어긋나요`);
  }
});

test('어떤 크기의 화면에서도 사진 밖이 보이지 않아요', () => {
  for (const picture of [NIGHT.wide, NIGHT.tall]) for (const width of [320, 393, 844, 1024, 1440, 2560, 3440]) for (const height of [320, 390, 740, 900, 1440]) {
    for (const room of [{ x: 0.7, y: 0, w: 0.3, h: 1 }, { x: 0, y: 0.05, w: 1, h: 0.2 }, { x: 0, y: 0, w: 1, h: 1 }]) {
      const { scale, x, y } = fitPicture(picture, room, width, height), cover = Math.max(width / picture.width, height / picture.height) * scale;
      assert.ok(picture.width * cover / 2 - Math.abs(x) >= width / 2 - 1e-6, `${width}×${height} 양옆`);
      assert.ok(picture.height * cover / 2 - Math.abs(y) >= height / 2 - 1e-6, `${width}×${height} 위아래`);
    }
  }
});

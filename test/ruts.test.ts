import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { CAR, createCar } from '../src/sim/car.ts';
import { Road } from '../src/sim/road.ts';
import { RUT_REACH, Ruts } from '../src/view/ruts.ts';

/** 한 줄에서 길을 따라 s(m)에 적힌 자국. 셰이더가 읽는 칸과 같아요. */
function read({ texture }: Ruts, row: number, s: number) {
  const { data, width } = texture.image as { data: Uint16Array; width: number }, fine = width / RUT_REACH;
  const at = (row * width + (((Math.floor(s * fine) % width) + width) % width)) * 4;
  const [lat, half, depth, toss] = [0, 1, 2, 3].map((i) => THREE.DataUtils.fromHalfFloat(data[at + i]));
  return { lat, half, depth, toss };
}

function start(s: number) {
  const road = new Road(1234), ruts = new Ruts();
  road.extend(s + 400);
  const from = road.at(s), car = createCar(from.x, from.z, from.psi);
  const near = () => road.locate(car.x, car.z, road.samples.findIndex((p) => p.s >= s)).index;
  /** 길을 따라 to(m)까지 옆으로 lat만큼 떨어져 가요. */
  const go = (to: number, change: Partial<typeof car> = {}) => {
    for (; s < to; s += 0.3) {
      const p = road.at(s);
      Object.assign(car, { x: p.x, z: p.z, psi: p.psi, vx: 18 }, change);
      ruts.roll(car, road, near());
    }
  };
  ruts.lay(car, road, near());
  return { road, car, ruts, go };
}

test('바퀴 자국은 지나온 길에만 있고 바퀴 앞은 비어 있다', () => {
  const { ruts, go } = start(400);
  assert.equal(read(ruts, 0, 300).depth, 1, '서 있는 차도 거기까지 몰고 왔어요');
  go(400 + RUT_REACH * 1.5);
  const head = ruts.ends.value.x;
  for (const [row, side] of [[0, -1], [1, 1], [2, -1], [3, 1]]) for (let back = 4; back < RUT_REACH - 6; back += 7) {
    const { lat, depth } = read(ruts, row, head - back);
    assert.equal(depth, 1, `${back} m 뒤가 끊겼어요`);
    assert.ok(Math.abs(lat - side * 0.78) < 0.12, `${back} m 뒤의 ${row}번 바퀴가 ${lat.toFixed(2)} m에`);
  }
  assert.equal(read(ruts, 0, head + 0.5).depth, 0);
});

test('옆으로 미끄러지면 더 넓게 쓸고 밀려나는 쪽에 눈을 쌓는다', () => {
  const { ruts, go } = start(400);
  go(430);
  const calm = read(ruts, 2, 425);
  go(460, { vy: 5 });
  const right = read(ruts, 2, 455);
  go(490, { vy: -5 });
  const left = read(ruts, 2, 485);
  assert.ok(Math.abs(calm.toss) < 0.05 && right.toss > 0.5 && left.toss < -0.5, `${calm.toss} ${right.toss} ${left.toss}`);
  assert.ok(right.half > calm.half);
});

test('앞차의 자국은 내 자국과 따로 남고, 새 길에 서면 지워진다', () => {
  const { ruts, car, road } = start(400);
  for (let s = 500; s < 560; s += 0.4) ruts.follow({ s, lat: 1.5, turn: 0 });
  assert.ok(Math.abs(read(ruts, 5, 550 - CAR.rear).lat - 2.28) < 0.01);
  assert.ok(ruts.ends.value.y > 555 && ruts.ends.value.x < 410);
  ruts.lay(car, road, road.locate(car.x, car.z, 0).index);
  assert.equal(read(ruts, 5, 550).depth, 0);
});

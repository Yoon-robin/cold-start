import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LAMP_GAP, Road } from '../src/sim/road.ts';
import { air, airGlow } from '../src/view/haze.ts';
import { findLamps } from '../src/view/roadside.ts';

test('가로등의 갓은 언제나 길 쪽을 비추고, 가까운 등부터 고른다', () => {
  let seen = 0;
  for (const seed of [7, 1234, 5521, 261223]) {
    const road = new Road(seed);
    road.extend(3200);
    for (let s = 0; s < 3000; s += 40) {
      const lamps = findLamps(road, s, 4, []);
      assert.ok(lamps.every((lamp, i) => !i || lamps[i - 1].d <= lamp.d));
      for (const { at, yaw } of lamps) {
        if (yaw === undefined) continue;
        const near = road.samples.filter((p) => Math.abs(p.s - s) < 90).map((p) => ({ x: p.x, z: p.z, far: Math.hypot(p.x - at.x, p.z - at.z) }));
        const middle = near.reduce((a, b) => (b.far < a.far ? b : a));
        assert.ok(Math.cos(yaw) * (middle.x - at.x) + Math.sin(yaw) * (middle.z - at.z) > 0.9 * middle.far && middle.far > 3, `${seed}: ${s} m`);
        seen++;
      }
    }
  }
  assert.ok(seen > 100);
});

test('가로등은 주황이 더 많고 푸른 등이 섞이며, 같은 등은 다가가도 색이 바뀌지 않는다', () => {
  const road = new Road(1234);
  road.extend(3200);
  const seen = new Map<string, number>();
  let warm = 0;
  for (let s = 0; s < 3000; s += 7) {
    for (const { at, yaw, color } of findLamps(road, s, 4, [])) {
      if (yaw === undefined) continue;
      const key = `${at.x.toFixed(2)},${at.z.toFixed(2)}`, before = seen.get(key);
      assert.ok(before === undefined || before === color.getHex(), `${s} m`);
      if (before === undefined && color.r > color.b) warm++;
      seen.set(key, color.getHex());
    }
  }
  const cool = seen.size - warm;
  assert.ok(cool >= 3 && warm > cool, `주황 ${warm}, 푸른 ${cool}`);
});

test('등이 바닥에 떨구는 빛은 색이 보일 만큼 짙지만, 흰 눈을 모래색으로 바꿀 만큼은 아니다', () => {
  const road = new Road(1234);
  road.extend(3200);
  const seen = new Set<string>();
  for (let s = 0; s < 3000; s += 7) {
    for (const { yaw, color } of findLamps(road, s, 4, [])) {
      if (yaw === undefined) continue;
      const strong = Math.max(color.r, color.g, color.b), depth = 1 - Math.min(color.r, color.g, color.b) / strong;
      const isWarm = color.r > color.b;
      seen.add(isWarm ? 'warm' : 'cool');
      assert.ok(isWarm ? depth > 0.5 && depth < 0.75 : depth > 0.15 && depth < 0.4, `${isWarm ? '주황' : '푸른'} 등 ${depth.toFixed(2)}`);
    }
  }
  assert.equal(seen.size, 2);
});

test('가로등은 새것과 오래 켠 것이 섞여 밝기가 저마다 다르다', () => {
  const road = new Road(1234);
  road.extend(3200);
  const bright = new Set<string>();
  for (let s = 0; s < 3000; s += 7) for (const { yaw, color } of findLamps(road, s, 4, [])) if (yaw !== undefined) bright.add(Math.max(color.r, color.g, color.b).toFixed(2));
  assert.ok(bright.size >= 4 && Math.max(...[...bright].map(Number)) > Math.min(...[...bright].map(Number)) * 1.4, [...bright].join(' '));
});

test('가로등은 길을 따라 거의 이어지고, 끊겨서 전조등만 남는 곳도 조금 있다', () => {
  let dark = 0, count = 0;
  const longest: number[] = [];
  for (let seed = 1; seed <= 16; seed++) {
    const road = new Road(seed * 397);
    road.extend(3200);
    let run = 0, most = 0;
    for (let s = 0; s < 3000; s += 4) {
      const next = Math.ceil(s / LAMP_GAP) * LAMP_GAP;
      const isDark = [next, next + LAMP_GAP].every((at) => !road.at(at).isLit && !road.at(at).tunnel);
      run = isDark ? run + 4 : 0;
      most = Math.max(most, run);
      dark += Number(isDark);
      count++;
    }
    longest.push(most);
  }
  longest.sort((a, b) => a - b);
  assert.ok(dark / count > 0.08 && dark / count < 0.28, `앞에 등이 없는 길 ${((dark / count) * 100).toFixed(0)}%`);
  assert.ok(longest[8] < 300, `가장 긴 어둠의 가운데 값 ${longest[8]} m`);
});

test('등은 눈이 오는 만큼 공기에 번지고, 그친 밤에는 절반도 안 번진다', () => {
  const at = (flakes: number) => { air[3] = flakes; return airGlow(); };
  assert.ok(at(0) > 0.1 && at(0) < 0.5, `맑은 밤 ${at(0)}`);
  assert.equal(at(1), 1);
  assert.ok(at(0.5) > at(0) && at(0.5) < 1);
  air[3] = 0;
});

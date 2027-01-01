import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { CUES, GAP, lengthOf, renderCue, renderCues, SPOTS, takesOf, type Cue } from '../src/audio/cues.ts';

const RATE = 48000;
const names = Object.keys(CUES) as Cue[];
const peakOf = (wave: Float32Array) => wave.reduce((most, x) => Math.max(most, Math.abs(x)), 0);

test('짧은 소리는 모두 0에서 시작해 0으로 끝나고, 사이에서 튀지 않는다', () => {
  for (const cue of names) for (let take = 0; take < takesOf(cue); take++) {
    const wave = renderCue(cue, RATE, take), peak = peakOf(wave);
    assert.ok(wave.every(Number.isFinite), cue);
    assert.ok(Math.abs(wave[0]) < peak * 0.01 && Math.abs(wave.at(-1)!) < peak * 0.01, `${cue} ${wave[0]} ${wave.at(-1)}`);
  }
});

test('조작 소리는 기록 소리보다 크지 않고, 자주 나는 것일수록 작다', () => {
  const loud = (cue: Cue) => peakOf(renderCue(cue, RATE));
  assert.ok(loud('slide') < loud('move') && loud('move') < loud('press') && loud('press') < loud('start'));
  for (const cue of names) assert.ok(loud(cue) <= loud('doorShut') * 1.001, cue);
  for (const cue of ['move', 'slide', 'tab', 'press'] as const) assert.ok(lengthOf(cue) < 0.1, cue);
});

test('같은 소리를 거듭 내도 똑같은 파형이 되풀이되지 않는다', () => {
  for (const cue of names) if (takesOf(cue) > 1) assert.notDeepEqual(renderCue(cue, RATE, 0), renderCue(cue, RATE, 1), cue);
});

test('이어 붙인 소리끼리 겹치지 않는다', () => {
  const all = renderCues(RATE);
  for (const cue of names) {
    const { from, length } = SPOTS[cue];
    const quiet = all.subarray(Math.round((from - GAP) * RATE) + 2, Math.round(from * RATE));
    if (from > 0) assert.ok(quiet.every((x) => x === 0), cue);
    assert.deepEqual(all.slice(Math.round(from * RATE), Math.round(from * RATE) + Math.ceil(length * RATE)), renderCue(cue, RATE), cue);
  }
});

test('화면에 적은 소리 이름이 모두 있는 소리다', () => {
  const page = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const named = [...page.matchAll(/data-cue="([^"]*)"/g)].map(([, name]) => name);
  assert.ok(named.length > 15);
  for (const name of named) assert.ok(name === '' || name in CUES, name);
});

test('키보드로 밟는 것은 휴대폰에도 단추가 있다', () => {
  const input = readFileSync(new URL('../src/ui/input.ts', import.meta.url), 'utf8'), page = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const pedals = /type Pedal = ([^;]+);/.exec(input)![1].split('|').map((name) => name.trim().slice(1, -1));
  assert.ok(pedals.length >= 5);
  for (const pedal of pedals) assert.ok(page.includes(`data-pedal="${pedal}"`), pedal);
});

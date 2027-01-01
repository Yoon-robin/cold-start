import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { parseMarks, readTakes } from '../src/audio/takes.ts';
import { createRng } from '../src/sim/random.ts';

const RATE = 48000, BLOCK = 128;
const { takes: list } = JSON.parse(readFileSync('src/audio/takes.json', 'utf8')) as { takes: { kind: string; marks: string }[] };
const takes = list.map(({ kind, marks: text }) => {
  const marks = Float64Array.from(parseMarks(text));
  return { kind, marks, hz: Float64Array.from({ length: marks.length - 1 }, (_, i) => (4 * RATE) / (marks[i + 1] - marks[i])) };
});
/** 진짜 녹음 대신 끝까지 1인 소리. 조각 밖을 읽으면 바로 수가 아니게 돼요. */
const data = new Float32Array(Math.ceil(Math.max(...takes.map(({ marks }) => marks.at(-1)!))) + 1).fill(1);

interface Worklet { port: { onmessage(event: { data: unknown }): void }; process(inputs: [], outputs: Float32Array[][], params: Record<string, number[]>): boolean }
function buildEngine(seed: number): Worklet {
  let Engine!: new () => Worklet;
  const maths = Object.create(Math, { random: { value: createRng(seed) } }) as Math;
  const register = (_: string, each: new () => Worklet) => { Engine = each; };
  // vm으로 돌리면 Math를 부를 때마다 바깥에 다녀와서 두 배 넘게 느려요.
  new Function('sampleRate', 'Math', 'AudioWorkletProcessor', 'registerProcessor', readFileSync('src/audio/engine-worklet.js', 'utf8'))(RATE, maths, class { port = {}; }, register);
  const engine = new Engine();
  engine.port.onmessage({ data: { data, takes } });
  return engine;
}

// 조각을 옮겨 타던 바늘이 쉬었다가 돌아오면 조각 밖을 읽을 수 있어요. 그 값이 필터에 남으면 새로 고칠 때까지 모든 소리가 죽어요.
test('차 안팎을 아무 때나 오가도 엔진 소리가 끊기지 않는다', () => {
  for (let seed = 1; seed <= 12; seed++) {
    const engine = buildEngine(seed), rng = createRng(seed + 100), out = new Float32Array(BLOCK);
    let outside = 0, left = 0, rpm = 850;
    for (let block = 0; block < (40 * RATE) / BLOCK; block++) {
      if (--left < 0) { outside = 1 - outside; left = 20 + rng() * 900; }
      rpm += ((block % 900) < 600 ? 6 : -11); rpm = Math.min(7000, Math.max(850, rpm));
      engine.process([], [[out]], { rpm: [rpm], load: [Number(block % 900 < 600)], real: [1], outside: [outside] });
      if (!out.every(Number.isFinite)) assert.fail(`씨앗 ${seed}, ${((block * BLOCK) / RATE).toFixed(2)}초에 소리가 수가 아니에요`);
    }
  }
});

test('받다가 끊겨 짧게 풀린 녹음은 쓰지 않는다', async () => {
  const decode = (seconds: number) => ({ decodeAudioData: async () => ({ sampleRate: 48000, getChannelData: () => new Float32Array(48000 * seconds) }) }) as unknown as BaseAudioContext;
  await assert.rejects(readTakes(decode(1), new ArrayBuffer(8)), /녹음이 1\.0초뿐이에요/);
  const { engine } = await readTakes(decode(46), new ArrayBuffer(8));
  assert.ok(engine.data.length > Math.max(...engine.takes.map(({ marks }) => marks.at(-1)!)));
});

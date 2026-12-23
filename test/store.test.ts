import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { hasUnsavedRecords, loadBest, loadSettings, saveReach, saveResult, saveSettings, saveSlide, type Settings } from '../src/ui/store.ts';

const kept = new Map<string, string>();
let isFull = false;
Object.assign(globalThis, {
  matchMedia: () => ({ matches: false }),
  localStorage: {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => { if (isFull) throw new Error('꽉 찼어요'); kept.set(key, value); },
  },
});
beforeEach(() => { kept.clear(); isFull = false; });

const splits = [30, 60, 90, 120, 150, 180];

test('한 길의 기록을 남겨도 다른 길의 기록은 그대로다', () => {
  saveResult(1, 'sprint', splits, 3000);
  saveResult(1, 'endless', [], 5000);
  saveResult(2, 'endless', [], 700);
  saveResult(3, 'sprint', splits, 3000);
  assert.deepEqual([loadBest(1).sprint, loadBest(1).endless, loadBest(2).endless], [splits, 5000, 700]);
});

test('저장소에 다시 자리가 나면 못 남긴 기록까지 저장하고, 그 뒤로는 저장소의 것을 읽는다', () => {
  saveResult(1, 'endless', [], 500);
  isFull = true;
  saveResult(2, 'endless', [], 600);
  assert.equal(hasUnsavedRecords(), true);
  isFull = false;
  saveResult(3, 'endless', [], 700);
  assert.equal(hasUnsavedRecords(), false);
  assert.deepEqual(Object.keys(JSON.parse(kept.get('cold-start.records')!)), ['1', '2', '3']);
  // 다른 탭에서 남긴 기록
  kept.set('cold-start.records', JSON.stringify({ 1: { sprint: null, endless: 9000, reach: 0 } }));
  assert.equal(loadBest(1).endless, 9000);
});

test('바꾼 설정은 하나도 빠짐없이 다시 읽힌다', () => {
  const changed: Settings = { quality: 'low', view: 'hood', light: 1.4, sight: 70, volume: 0.2, engine: 0.3, road: 0.4, music: 0.5, hasCalls: true, hasAutoGas: true, hasAssist: false, hasShake: false, hasLens: false };
  assert.deepEqual(Object.keys(changed).sort(), Object.keys(loadSettings()).sort());
  saveSettings(changed);
  assert.deepEqual(loadSettings(), changed);
});

test('기계 목소리는 스스로 켠 사람에게만 들린다. 예전에 저절로 켜진 채 저장된 것은 잇지 않는다', () => {
  kept.delete('cold-start.settings');
  assert.equal(loadSettings().hasCalls, false);
  kept.set('cold-start.settings', JSON.stringify({ volume: 0.4, hasVoice: true }));
  assert.deepEqual([loadSettings().hasCalls, loadSettings().volume], [false, 0.4]);
});

test('설정에 이상한 값이 있으면 그것만 기본값으로 읽는다', () => {
  kept.set('cold-start.settings', JSON.stringify({ volume: 9, engine: 0.3, road: -1, sight: '넓게', light: 0, view: 'roof', hasAssist: 'no', hasCalls: true }));
  const { volume, engine, road, sight, light, view, hasAssist, hasCalls } = loadSettings();
  assert.deepEqual({ volume, engine, road, sight, light, view, hasAssist, hasCalls }, { volume: 0.8, engine: 0.3, road: 1, sight: 58, light: 1, view: 'cabin', hasAssist: true, hasCalls: true });
  kept.set('cold-start.settings', '{깨진 글');
  assert.equal(loadSettings().volume, 0.8);
});

test('가장 긴 드리프트는 길마다 따로 남고, 다른 기록을 새로 세워도 지워지지 않는다', () => {
  kept.set('cold-start.records', JSON.stringify({ 1: { sprint: splits, endless: 900, reach: 0 } }));
  assert.equal(loadBest(1).slide, 0, '이 규칙이 생기기 전의 기록');
  saveSlide(1, 40); saveSlide(1, 25); saveSlide(2, 60);
  saveReach(2, 1200);
  saveResult(1, 'endless', [], 5000);
  saveResult(1, 'sprint', splits.map((t) => t - 1), 3000);
  assert.deepEqual([loadBest(1).slide, loadBest(1).endless, loadBest(1).sprint!.at(-1)], [40, 5000, 179]);
  assert.deepEqual([loadBest(2).slide, loadBest(2).reach], [60, 1200]);
});

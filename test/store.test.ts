import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { MODEL } from '../src/sim/car.ts';
import { KEYS } from '../src/ui/keys.ts';
import { hasUnsavedRecords, isNewcomer, loadBest, loadSettings, loadPast, saveReach, saveResult, saveSettings, saveSlide, type Settings } from '../src/ui/store.ts';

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
const RECORDS = `cold-start.records.${MODEL}`;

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
  assert.deepEqual(Object.keys(JSON.parse(kept.get(RECORDS)!)), ['1', '2', '3']);
  // 다른 탭에서 남긴 기록
  kept.set(RECORDS, JSON.stringify({ 1: { sprint: null, endless: 9000, reach: 0 } }));
  assert.equal(loadBest(1).endless, 9000);
});

test('바꾼 설정은 하나도 빠짐없이 다시 읽힌다', () => {
  const changed: Settings = { quality: 'low', view: 'hood', light: 1.4, sight: 70, touch: 1.2, volume: 0.2, engine: 0.3, road: 0.4, music: 0.5, hasCalls: true, hasAutoGas: true, assist: 'high', damage: 'full', hasShake: false, hasLens: false, keys: { ...KEYS, gas: 'KeyI', hand: 'ShiftLeft' } };
  assert.deepEqual(Object.keys(changed).sort(), Object.keys(loadSettings()).sort());
  saveSettings(changed);
  assert.deepEqual(loadSettings(), changed);
});

test('창을 열고 처음 바꾼 설정도 저장된다', () => {
  // 화면은 읽은 것을 그 자리에서 고쳐 써요(main.ts의 settings).
  const settings = loadSettings();
  settings.view = 'hood';
  saveSettings(settings);
  assert.equal(loadSettings().view, 'hood');
});

test('기계 목소리는 스스로 켠 사람에게만 들린다. 예전에 저절로 켜진 채 저장된 것은 잇지 않는다', () => {
  kept.delete('cold-start.settings');
  assert.equal(loadSettings().hasCalls, false);
  kept.set('cold-start.settings', JSON.stringify({ volume: 0.4, hasVoice: true }));
  assert.deepEqual([loadSettings().hasCalls, loadSettings().volume], [false, 0.4]);
});

test('켜고 끄기뿐이던 때 저장한 운전 보조를 그대로 잇는다', () => {
  for (const [hasAssist, assist] of [[false, 'off'], [true, 'normal']] as const) {
    kept.set('cold-start.settings', JSON.stringify({ hasAssist }));
    assert.equal(loadSettings().assist, assist);
  }
});

test('두 탭에서 서로 다른 설정을 바꿔도 둘 다 남는다', async () => {
  const other = await import(`../src/ui/store.ts?${'tab'}`) as typeof import('../src/ui/store.ts');
  const mine = loadSettings(), theirs = other.loadSettings();
  saveSettings({ ...mine, volume: 0.3 });
  other.saveSettings({ ...theirs, view: 'hood' });
  assert.deepEqual([loadSettings().volume, loadSettings().view], [0.3, 'hood']);
});

test('설정에 이상한 값이 있으면 그것만 기본값으로 읽는다', () => {
  kept.set('cold-start.settings', JSON.stringify({ volume: 9, engine: 0.3, road: -1, sight: '넓게', touch: 3, light: 0, view: 'roof', assist: 'most', damage: 'total', hasCalls: true }));
  const { volume, engine, road, sight, touch, light, view, assist, damage, hasCalls } = loadSettings();
  assert.deepEqual({ volume, engine, road, sight, touch, light, view, assist, damage, hasCalls }, { volume: 0.8, engine: 0.3, road: 1, sight: 58, touch: 1, light: 1, view: 'cabin', assist: 'normal', damage: 'looks', hasCalls: true });
  kept.set('cold-start.settings', '{깨진 글');
  assert.equal(loadSettings().volume, 0.8);
});

test('가장 긴 드리프트는 길마다 따로 남고, 다른 기록을 새로 세워도 지워지지 않는다', () => {
  kept.set(RECORDS, JSON.stringify({ 1: { sprint: splits, endless: 900, reach: 0 } }));
  assert.equal(loadBest(1).slide, 0, '이 규칙이 생기기 전의 기록');
  saveSlide(1, 40); saveSlide(1, 25); saveSlide(2, 60);
  saveReach(2, 1200);
  saveResult(1, 'endless', [], 5000);
  saveResult(1, 'sprint', splits.map((t) => t - 1), 3000);
  assert.deepEqual([loadBest(1).slide, loadBest(1).endless, loadBest(1).sprint!.at(-1)], [40, 5000, 179]);
  assert.deepEqual([loadBest(2).slide, loadBest(2).reach], [60, 1200]);
});

test('꽉 차서 못 남긴 기록을 다시 저장할 때, 그사이 다른 탭에서 세운 더 나은 기록을 덮지 않는다', () => {
  saveResult(1, 'endless', [], 500);
  isFull = true;
  saveResult(2, 'endless', [], 600);
  isFull = false;
  kept.set(RECORDS, JSON.stringify({ 1: { sprint: null, endless: 9000 }, 2: { sprint: splits, endless: 400, slide: 30 } }));
  assert.deepEqual([loadBest(1).endless, loadBest(2).endless, loadBest(2).sprint, loadBest(2).slide], [9000, 600, splits, 30]);
  saveResult(3, 'endless', [], 700);
  const stored = JSON.parse(kept.get(RECORDS)!);
  assert.deepEqual([stored[1].endless, stored[2].endless, stored[2].sprint, stored[3].endless], [9000, 600, splits, 700]);
});

test('자취만 저장하지 못하면, 시간이 비슷해도 지난 기록의 자취를 붙이지 않는다', async () => {
  const ride = (time: number) => Array.from({ length: Math.ceil(time / 0.25) * 3 }, (_, i) => i);
  saveResult(1, 'sprint', splits, 3000, ride(180));
  assert.equal(loadBest(1).trace.length, 2160);
  const { setItem } = localStorage;
  localStorage.setItem = (key, value) => { if (key.includes('trace')) throw new Error('꽉 찼어요'); setItem(key, value); };
  saveResult(1, 'sprint', [30, 60, 90, 120, 150, 179.6], 3000, ride(179.6));
  localStorage.setItem = setItem;
  // 새로 연 창
  const again = await import(`../src/ui/store.ts?${'again'}`) as typeof import('../src/ui/store.ts');
  assert.deepEqual([again.loadBest(1).sprint!.at(-1), again.loadBest(1).trace.length], [179.6, 0]);
});

test('망가진 기록은 버리고, 나머지 기록은 그대로 읽는다', () => {
  // JSON의 1e999는 Infinity로 읽혀요.
  kept.set(RECORDS, '{"1":{"sprint":[30,60,90,120,150,1e999],"endless":1e999,"reach":1e300,"slide":-3},"2":{"sprint":null,"endless":4200,"reach":900,"slide":51}}');
  const { sprint, endless, reach, slide } = loadBest(1);
  assert.deepEqual([sprint, endless, reach, slide], [null, 0, 0, 0]);
  assert.deepEqual([loadBest(2).endless, loadBest(2).reach, loadBest(2).slide], [4200, 900, 51]);
  assert.equal(isNewcomer(), false);
  // 구간을 거꾸로 지난 기록은 있을 수 없어요.
  kept.set(RECORDS, '{"1":{"sprint":[30,60,90,80,150,180]}}');
  assert.equal(loadBest(1).sprint, null);
  // 버린 기록 때문에 처음 온 사람의 안내까지 사라지지 않아요.
  kept.set(RECORDS, '{"1":{"endless":1e12}}');
  assert.equal(isNewcomer(), true);
});

test('차의 물리가 바뀌기 전 기록과 자취는 새 기록과 섞이지도, 지워지지도 않는다', () => {
  const old = JSON.stringify({ 1: { sprint: splits, endless: 9000, reach: 0, slide: 80 }, 2: { sprint: null, endless: 0, reach: 1200 } });
  const trace = JSON.stringify({ marks: Array.from({ length: 2160 }, (_, i) => i), time: 180 });
  kept.set('cold-start.records', old); kept.set('cold-start.trace.1', trace);
  assert.deepEqual(loadBest(1), { sprint: null, endless: 0, reach: 0, slide: 0, trace: [] });
  assert.deepEqual([loadPast(1).sprint!.at(-1), loadPast(1).endless, loadPast(2).sprint, loadPast(3).endless], [180, 9000, null, 0]);
  // 예전 차보다 느려도 새 차로는 첫 기록이에요.
  assert.equal(saveResult(1, 'sprint', splits.map((t) => t + 5), 3000, [1, 2, 3]), true);
  saveSlide(1, 20); saveResult(1, 'endless', [], 400);
  assert.deepEqual([loadBest(1).sprint!.at(-1), loadBest(1).endless, loadBest(1).slide], [185, 400, 20]);
  assert.deepEqual([kept.get('cold-start.records'), kept.get('cold-start.trace.1')], [old, trace]);
});

test('예전 차로 정상에 가 본 사람은 처음 온 사람이 아니다', () => {
  assert.equal(isNewcomer(), true);
  kept.set('cold-start.records', JSON.stringify({ 7: { sprint: splits, endless: 0 } }));
  assert.equal(isNewcomer(), false);
});

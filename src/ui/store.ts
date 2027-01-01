import { MODEL, type Assist } from '../sim/car.ts';
import type { DamageMode } from '../sim/damage.ts';
import { SPLIT, SPRINT, type Mode } from '../sim/drive.ts';
import { TRACE_STEP } from '../sim/trace.ts';
import { parseKeys, type Keys } from './keys.ts';

export interface Settings {
  quality: 'low' | 'high'; view: 'cabin' | 'hood' | 'chase';
  /** 화면 밝기. 1이 본래 밝기 */
  light: number;
  /** 세로 시야(도) */
  sight: number;
  /** 터치 단추의 크기. 1이 본래 크기 */
  touch: number;
  /** 소리 크기 0..1. volume은 전체, 나머지는 소리마다 */
  volume: number; engine: number; road: number; music: number;
  /** 코드라이버가 굽이를 말로 불러 주는지 */
  hasCalls: boolean;
  /** 누르지 않아도 가속하는지 */
  hasAutoGas: boolean;
  assist: Assist;
  /** 부딪히면 망가지는 정도 */
  damage: DamageMode;
  hasShake: boolean; hasLens: boolean;
  keys: Keys;
}
/** trace는 sprint 기록을 세울 때 달린 자취. 없으면 비어 있어요. reach는 "정상까지"를 아직 완주하지 못한 길에서 가장 멀리 간 거리(m), slide는 이 길에서 잡은 가장 긴 드리프트(m) */
export interface Best { sprint: number[] | null; endless: number; reach: number; slide: number; trace: number[] }
/** 자취만 뺀, 한자리에 모아 두는 기록 */
type Score = Omit<Best, 'trace'>;

/** 차의 물리가 다르면 기록을 견줄 수 없어서 버전마다 따로 둬요. 예전 것은 읽기만 해요. MODEL을 올리면 PAST에 지난 열쇠를 보태요. */
const SETTINGS = 'cold-start.settings', RECORDS = `cold-start.records.${MODEL}`, PAST = 'cold-start.records';
/** 자취는 길마다 10 KB쯤이라 따로 둬요. 기록을 읽을 때마다 모든 길의 자취를 풀지 않게요. */
const traceKey = (code: number) => `cold-start.trace.${MODEL}.${code}`;
const isTouch = () => matchMedia('(pointer: coarse)').matches;
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** 저장소가 막혔거나 꽉 찼을 때, 적어도 이 창을 닫을 때까지는 기억해요. */
const unsaved = new Map<string, Record<string, unknown>>();
/** 기록은 다른 탭도 고쳐서, 못 남긴 길만 따로 기억했다가 저장소의 것과 길마다 합쳐요. */
const unsavedScores = new Map<number, Score>();

/** 이 창을 닫으면 사라질 기록이 있으면 true */
export const hasUnsavedRecords = () => unsavedScores.size > 0;

function read(key: string): Record<string, unknown> {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key) ?? '{}');
    return isObject(value) ? value : {};
  } catch (error) {
    console.warn(`${key}을(를) 읽지 못해 기본값을 써요`, error);
    return {};
  }
}

/** 저장했으면 true */
function write(key: string, value: Record<string, unknown>): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch (error) {
    console.warn(`${key}을(를) 저장하지 못했어요`, error);
    return false;
  }
}

const load = (key: string) => unsaved.get(key) ?? read(key);
function save(key: string, value: Record<string, unknown>): void {
  if (write(key, value)) unsaved.delete(key); else unsaved.set(key, value);
}

/** 이 창이 마지막으로 읽거나 저장한 설정 */
let seen = {} as Settings;

export function loadSettings(): Settings {
  const s = load(SETTINGS);
  const number = (key: string, from: number, to: number, other: number) => { const v = s[key]; return typeof v === 'number' && v >= from && v <= to ? v : other; };
  const bool = (key: string, other: boolean) => (typeof s[key] === 'boolean' ? (s[key] as boolean) : other);
  seen = {
    quality: s.quality === 'low' || s.quality === 'high' ? s.quality : isTouch() ? 'low' : 'high',
    volume: number('volume', 0, 1, 0.8), engine: number('engine', 0, 1, 1), road: number('road', 0, 1, 1), music: number('music', 0, 1, 0.7),
    light: number('light', 0.8, 1.8, 1), sight: number('sight', 46, 76, 58), touch: number('touch', 0.9, 1.3, 1),
    hasLens: bool('hasLens', !matchMedia('(prefers-reduced-motion: reduce)').matches),
    // 기기에 든 기계 목소리라 어색해서, 켠 사람에게만 들려줘요. 예전 이름(hasVoice)은 모두 켜진 채 저장돼 있어서 읽지 않아요.
    hasCalls: bool('hasCalls', false),
    hasAutoGas: bool('hasAutoGas', false),
    // 예전에는 켜고 끄기(hasAssist)뿐이었어요.
    assist: s.assist === 'off' || s.assist === 'normal' || s.assist === 'high' ? s.assist : s.hasAssist === false ? 'off' : 'normal',
    damage: s.damage === 'off' || s.damage === 'full' ? s.damage : 'looks',
    hasShake: bool('hasShake', !matchMedia('(prefers-reduced-motion: reduce)').matches),
    view: s.view === 'hood' || s.view === 'chase' ? s.view : 'cabin',
    keys: parseKeys(s.keys),
  };
  // 받은 쪽이 그 자리에서 고쳐 써도 무엇이 바뀌었는지 알게, 베낀 것을 줘요.
  return { ...seen };
}

/** 이 창에서 바꾼 것만 저장소의 것에 얹어요. 다른 탭에서 바꾼 설정을 덮지 않아요. */
export function saveSettings(settings: Settings): void {
  const changed = Object.entries(settings).filter(([name, value]) => seen[name as keyof Settings] !== value);
  seen = { ...settings };
  save(SETTINGS, { ...load(SETTINGS), ...Object.fromEntries(changed) });
}

/** 저장된 글이 망가졌어도 화면과 셈이 견딜 수 있는 가장 큰 값(m, 초) */
const MOST = 1e6;
function parseScore(value: unknown): Score {
  if (!isObject(value)) return { sprint: null, endless: 0, reach: 0, slide: 0 };
  const { sprint, endless, reach, slide } = value;
  const distance = (v: unknown) => (typeof v === 'number' && v > 0 && v < MOST ? v : 0);
  const isValid = Array.isArray(sprint) && sprint.length === SPRINT / SPLIT && sprint.every((t, i) => distance(t) > (i ? sprint[i - 1] : 0));
  return { sprint: isValid ? (sprint as number[]) : null, endless: distance(endless), reach: distance(reach), slide: distance(slide) };
}

const timeOf = (sprint: readonly number[]) => sprint[sprint.length - 1];

/** 같은 길의 두 기록에서 나은 것만 골라요. */
function combine(a: Score, b: Score): Score {
  const sprint = !a.sprint || (b.sprint && timeOf(b.sprint) < timeOf(a.sprint)) ? b.sprint : a.sprint;
  return { sprint, endless: Math.max(a.endless, b.endless), reach: sprint ? 0 : Math.max(a.reach, b.reach), slide: Math.max(a.slide, b.slide) };
}

export function loadBest(code: number): Best {
  const stored = parseScore(read(RECORDS)[code]), lost = unsavedScores.get(code), score = lost ? combine(stored, lost) : stored;
  return { ...score, trace: score.sprint ? loadTrace(code, timeOf(score.sprint)) : [] };
}

/** 물리가 바뀌기 전의 차로 세운 기록. 보여 주기만 하고 새 기록과 견주지 않아요. */
export const loadPast = (code: number): Score => parseScore(read(PAST)[code]);

/** 기록과 시간이 맞지 않는 자취(하나만 저장된 경우)는 쓰지 않아요. */
function loadTrace(code: number, sprint: number): number[] {
  const { marks, time } = load(traceKey(code));
  if (!Array.isArray(marks) || !marks.every(Number.isFinite)) return [];
  return Math.abs((marks.length / 3) * TRACE_STEP - sprint) < 1 && time === sprint ? marks : [];
}

/** 어느 버전의 차로든 정상에 가 본 적도, 무한 주행을 이만큼(m) 달려 본 적도 없으면 처음 온 사람이에요. 100 m에서 박은 기록 하나로 앞차와 안내가 사라지면 안 돼요. */
const LEARNED = 1000;
export const isNewcomer = () => ![...[RECORDS, PAST].flatMap((key) => Object.values(read(key))).map(parseScore), ...unsavedScores.values()].some((best) => best.sprint || best.endless >= LEARNED);

/** 자취만 빼고 기록을 고쳐 저장해요. */
function saveBest(code: number, { trace: _, ...best }: Best): void {
  const records = read(RECORDS);
  unsavedScores.set(code, best);
  for (const [road, score] of unsavedScores) records[road] = combine(parseScore(records[road]), score);
  if (write(RECORDS, records)) unsavedScores.clear();
}

/** 이 길에서 잡은 가장 긴 드리프트면 남겨요. */
export function saveSlide(code: number, slide: number): void {
  const best = loadBest(code);
  if (slide > best.slide) saveBest(code, { ...best, slide });
}

/** "정상까지"를 완주하지 못했을 때, 어디까지 갔는지 남겨요. */
export function saveReach(code: number, distance: number): void {
  const best = loadBest(code);
  if (!best.sprint && distance > best.reach) saveBest(code, { ...best, reach: distance });
}

/** 더 나은 기록이면 저장하고 true */
export function saveResult(code: number, mode: Exclude<Mode, 'free'>, splits: readonly number[], distance: number, trace: readonly number[] = []): boolean {
  const best = loadBest(code);
  const isBetter = mode === 'sprint' ? !best.sprint || timeOf(splits) < timeOf(best.sprint) : distance > best.endless;
  if (!isBetter) return false;
  if (mode === 'sprint') save(traceKey(code), { marks: trace, time: timeOf(splits) });
  saveBest(code, mode === 'sprint' ? { ...best, sprint: [...splits], reach: 0 } : { ...best, endless: distance });
  return true;
}

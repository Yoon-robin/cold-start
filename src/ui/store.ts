import { SPLIT, SPRINT, type Mode } from '../sim/drive.ts';
import { TRACE_STEP } from '../sim/trace.ts';

export interface Settings {
  quality: 'low' | 'high'; view: 'cabin' | 'hood';
  /** 세로 시야(도) */
  sight: number;
  /** 소리 크기 0..1. volume은 전체, 나머지는 소리마다 */
  volume: number; engine: number; road: number; music: number;
  hasVoice: boolean; hasAssist: boolean; hasShake: boolean; hasLens: boolean;
}
/** trace는 sprint 기록을 세울 때 달린 자취. 없으면 비어 있어요. */
export interface Best { sprint: number[] | null; endless: number; trace: number[] }

const SETTINGS = 'cold-start.settings', RECORDS = 'cold-start.records';
/** 자취는 길마다 10 KB쯤이라 따로 둬요. 기록을 읽을 때마다 모든 길의 자취를 풀지 않게요. */
const traceKey = (code: number) => `cold-start.trace.${code}`;
const isTouch = () => matchMedia('(pointer: coarse)').matches;
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** 저장소가 막혔거나 꽉 찼을 때, 적어도 이 창을 닫을 때까지는 기억해요. */
const unsaved = new Map<string, Record<string, unknown>>();

function load(key: string): Record<string, unknown> {
  const kept = unsaved.get(key);
  if (kept) return kept;
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key) ?? '{}');
    return isObject(value) ? value : {};
  } catch (error) {
    console.warn(`${key}을(를) 읽지 못해 기본값을 써요`, error);
    return {};
  }
}

function save(key: string, value: Record<string, unknown>): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    unsaved.delete(key);
  } catch (error) {
    console.warn(`${key}을(를) 저장하지 못했어요`, error);
    unsaved.set(key, value);
  }
}

export function loadSettings(): Settings {
  const s = load(SETTINGS);
  const number = (key: string, from: number, to: number, other: number) => { const v = s[key]; return typeof v === 'number' && v >= from && v <= to ? v : other; };
  const bool = (key: string, other: boolean) => (typeof s[key] === 'boolean' ? (s[key] as boolean) : other);
  return {
    quality: s.quality === 'low' || s.quality === 'high' ? s.quality : isTouch() ? 'low' : 'high',
    volume: number('volume', 0, 1, 0.8), engine: number('engine', 0, 1, 1), road: number('road', 0, 1, 1), music: number('music', 0, 1, 0.7),
    sight: number('sight', 46, 76, 58),
    hasLens: bool('hasLens', !matchMedia('(prefers-reduced-motion: reduce)').matches),
    hasVoice: bool('hasVoice', true),
    hasAssist: bool('hasAssist', true),
    hasShake: bool('hasShake', !matchMedia('(prefers-reduced-motion: reduce)').matches),
    view: s.view === 'hood' ? 'hood' : 'cabin',
  };
}

export const saveSettings = (settings: Settings) => save(SETTINGS, { ...settings });

export function loadBest(code: number): Best {
  const best = load(RECORDS)[code];
  if (!isObject(best)) return { sprint: null, endless: 0, trace: [] };
  const { sprint, endless } = best;
  const isValid = Array.isArray(sprint) && sprint.length === SPRINT / SPLIT && sprint.every((t) => typeof t === 'number' && t > 0);
  return { sprint: isValid ? (sprint as number[]) : null, endless: typeof endless === 'number' && endless > 0 ? endless : 0, trace: isValid ? loadTrace(code, sprint as number[]) : [] };
}

/** 기록과 시간이 맞지 않는 자취(하나만 저장된 경우)는 쓰지 않아요. */
function loadTrace(code: number, sprint: number[]): number[] {
  const { marks } = load(traceKey(code));
  if (!Array.isArray(marks) || !marks.every(Number.isFinite)) return [];
  return Math.abs((marks.length / 3) * TRACE_STEP - sprint[sprint.length - 1]) < 1 ? marks : [];
}

/** 구간마다 이전 기록보다 몇 초 빠르고(−) 늦었는지(+). 지나온 구간만 나와요. */
export function compareSections(splits: readonly number[], before: readonly number[]): number[] {
  return splits.map((t, i) => t - (splits[i - 1] ?? 0) - (before[i] - (before[i - 1] ?? 0)));
}

/** 아직 어느 길에서도 기록을 남기지 않았으면 true */
export const isNewcomer = () => Object.keys(load(RECORDS)).length === 0;

/** 더 나은 기록이면 저장하고 true */
export function saveResult(code: number, mode: Mode, splits: readonly number[], distance: number, trace: readonly number[] = []): boolean {
  const best = loadBest(code);
  const isBetter = mode === 'sprint' ? !best.sprint || splits[splits.length - 1] < best.sprint[best.sprint.length - 1] : distance > best.endless;
  if (!isBetter) return false;
  const { sprint, endless } = best;
  const next = mode === 'sprint' ? { sprint: [...splits], endless } : { sprint, endless: distance };
  if (mode === 'sprint') save(traceKey(code), { marks: trace });
  save(RECORDS, { ...load(RECORDS), [code]: next });
  return true;
}

import { GRADE_RADIUS, type Note, type Road } from './road.ts';

const GRADE_WORD = ['헤어핀', '일', '이', '삼', '사', '오', '육'] as const;
const TENS = ['', '십', '이십', '삼십', '사십', '오십', '육십', '칠십', '팔십', '구십'] as const;

export function speakNumber(meters: number): string {
  const n = Math.round(meters / 10) * 10;
  const hundreds = Math.floor(n / 100);
  return (hundreds ? (hundreds > 1 ? ['', '', '이', '삼', '사', '오'][hundreds] ?? '' : '') + '백' : '') + TENS[(n % 100) / 10];
}

export function speakNote(note: Note): string {
  if (note.kind !== 'corner') return note.kind === 'ice' ? '빙판 조심' : '터널';
  const side = note.side < 0 ? '좌' : '우';
  return `${side} ${GRADE_WORD[note.grade]}${note.isLong ? ' 길게' : ''}`;
}

type Corner = Extract<Note, { kind: 'corner' }>;
/** 굽이마다 옆으로 버틸 힘(g). 완만한 굽이일수록 빨라서 핸들이 조금만 늦어도 멀리 밀리니 여유를 더 둬요. */
const GRIP: Record<Corner['grade'], number> = { 0: 0.5, 1: 0.5, 2: 0.5, 3: 0.5, 4: 0.47, 5: 0.43, 6: 0.36 };
const limitOf = (note: Corner) => GRIP[note.grade] * 9.81 * GRADE_RADIUS[note.grade];

/** 그 굽이를 도는 권장 속도(km/h). 이 속도면 표지판이 빨개지지 않게 내려서 맞춰요. */
export const paceOf = (note: Corner) => Math.floor((Math.sqrt(limitOf(note)) * 3.6) / 5) * 5;

/** 지금 브레이크를 밟아야 굽이에 맞는 속도로 들어갈 수 있으면 true. 반응하는 0.5초도 셈에 넣어요. */
export function isTooFast(note: Note, gap: number, speed: number): boolean {
  if (note.kind !== 'corner') return false;
  return speed ** 2 > limitOf(note) + 2 * 3.2 * Math.max(0, gap - speed * 0.5);
}

/** 다음에 올 노트들. 이미 지난 것은 빼요. */
export function findNext(road: Road, s: number, count: number): Note[] {
  const next: Note[] = [];
  for (const note of road.notes) {
    if ((note.kind === 'corner' ? (note.s + note.end) / 2 : note.s) < s) continue;
    next.push(note);
    if (next.length === count) break;
  }
  return next;
}

/** 코드라이버: 속도에 맞춰 미리, 이어지는 굽이는 한 번에 불러요. */
export class Caller {
  private index = 0;
  private hasWarned = false;

  /** 뒤따라오는 눈보라가 바짝 붙으면 한 번 알려요. 멀리 떨어졌다 다시 붙으면 또 알려요. */
  warn(lead: number): string | null {
    if (lead > 180) this.hasWarned = false;
    if (lead > 90 || this.hasWarned) return null;
    this.hasWarned = true;
    return '눈보라 바로 뒤';
  }

  next(road: Road, s: number, speed: number): string | null {
    const first = road.notes[this.index];
    const lead = Math.max(55, speed * 4.2);
    if (!first || first.s - s > lead) return null;
    this.index++;
    if (first.end < s) return null;
    const gap = first.s - s;
    const words = [gap > 35 ? `${speakNumber(gap)}, ${speakNote(first)}` : speakNote(first)];
    const second = road.notes[this.index];
    if (second && second.s - first.end < 24) {
      words.push(`이어서 ${speakNote(second)}`);
      this.index++;
    }
    return words.join(', ');
  }
}

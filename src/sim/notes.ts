import { GRADE_RADIUS, type Note, type Road } from './road.ts';

const GRADE_WORD = ['헤어핀', '일', '이', '삼', '사', '오', '육'] as const;
const TENS = ['', '십', '이십', '삼십', '사십', '오십', '육십', '칠십', '팔십', '구십'] as const;

export function speakNumber(meters: number): string {
  const n = Math.round(meters / 10) * 10;
  const hundreds = Math.floor(n / 100);
  return ['', '백', '이백', '삼백', '사백', '오백'][hundreds] + TENS[(n % 100) / 10];
}

export function speakNote(note: Note): string {
  if (note.kind !== 'corner') return note.kind === 'ice' ? '빙판 조심' : '터널';
  const side = note.side < 0 ? '좌' : '우';
  return `${side} ${GRADE_WORD[note.grade]}${note.isLong ? ' 길게' : ''}`;
}

export type Corner = Extract<Note, { kind: 'corner' }>;
const GRADE = ['헤어핀', '1', '2', '3', '4', '5', '6'];
/** 화면에 적는 굽이 이름 */
export const nameCorner = (note: Corner) => `${note.side < 0 ? '좌' : '우'} ${GRADE[note.grade]}${note.isLong ? ' 길게' : ''}`;
/** 글 속에서 부르는 이름. 헤어핀은 이미 코너라는 말이에요. */
export const callCorner = (note: Corner) => `${note.isLong ? '긴 ' : ''}${nameCorner({ ...note, isLong: false })}${note.grade ? ' 코너' : ''}`;

/**
 * 굽이마다 옆으로 버틸 힘(g). 다져진 눈의 마찰(0.6)에서 여유를 두고, 완만한 굽이일수록 빨라서 핸들이 조금만 늦어도 멀리 밀리니 더 둬요.
 * 표지판만 믿고 0.25초 늦게 반응하는 초보가 길 24개 가운데 23개를 완주하는 값이에요. 조작감(car.ts)을 바꾸면 다시 재야 해요.
 */
const GRIP: Record<Corner['grade'], number> = { 0: 0.45, 1: 0.45, 2: 0.45, 3: 0.4, 4: 0.36, 5: 0.3, 6: 0.25 };
/** 브레이크로 줄일 수 있는 빠르기(m/s²). 다져진 눈에서는 5.5쯤이고, 빙판과 늦은 발을 생각해 낮춰 잡아요. */
const BRAKING = 4;
const limitOf = (note: Corner, least = 0) => Math.max(least, GRIP[note.grade]) * 9.81 * GRADE_RADIUS[note.grade];

/** 그 굽이를 도는 권장 속도(km/h). 이 속도면 표지판이 빨개지지 않게 내려서 맞춰요. */
export const paceOf = (note: Corner) => Math.floor((Math.sqrt(limitOf(note)) * 3.6) / 5) * 5;

/** 굽이에 맞는 속도로 들어가려면 지금 넘지 말아야 할 빠르기(m/s). 반응하는 0.5초도 셈에 넣어요. */
const capOf = (note: Corner, gap: number, speed: number, least = 0) => Math.sqrt(limitOf(note, least) + 2 * BRAKING * Math.max(0, gap - speed * 0.5));

/** 지금 브레이크를 밟아야 굽이에 맞는 속도로 들어갈 수 있으면 true */
export const isTooFast = (note: Note, gap: number, speed: number): boolean => note.kind === 'corner' && speed > capOf(note, gap, speed);

/** 앞의 노트들 가운데 지금 브레이크를 밟아야 할 첫 굽이. 빙판에서는 못 줄이니 그 너머의 굽이까지 봐요. */
export const findFast = (notes: readonly (Note | undefined)[], s: number, speed: number): Corner | undefined => notes.find((note): note is Corner => note !== undefined && isTooFast(note, note.s - s, speed));

/**
 * 도는 굽이와 그다음 굽이에 맞춰 지금 줄여야 할 빠르기(m/s). 아직 여유가 있으면 0보다 작아요. 굽이는 펴지기 시작할 때까지 봐요. 한가운데서 놓아주면 계속 밟는 사람이 나가면서 바깥으로 밀려요.
 * least를 주면 완만한 굽이에서도 적어도 그만큼(g)은 버틴다고 보고 늦게 줄여요.
 */
export function findExcess(road: Road, s: number, speed: number, end = Infinity, least = 0): number {
  const bends = road.notes.filter((note): note is Corner => note.kind === 'corner' && note.end - Math.min(8, GRADE_RADIUS[note.grade] * 0.2) > s && note.s < end).slice(0, 2);
  return Math.max(-Infinity, ...bends.map((note) => speed - capOf(note, note.s - s, speed, least)));
}

/** 굽이에 들어선 순간의 빠르기(m/s) */
export interface Entry { corner: Corner; speed: number }

/** s(m)에서 난 사고가 그 굽이에서 난 것인지. 굽이를 나오고 얼마 안 가서 밀려난 것도 그 굽이 탓이에요. 뒤로 물러나 되돌아온 굽이는 아니에요. */
export const isCornerOf = ({ corner }: Entry, s: number): boolean => s >= corner.s && s < corner.end + 60;

/** 그 굽이에 너무 빨리 들어간 탓인지 */
export const wasTooFast = (entry: Entry, s: number): boolean => entry.speed * 3.6 > paceOf(entry.corner) * 1.1 && isCornerOf(entry, s);

const isPast = (note: Note, s: number) => (note.kind === 'corner' ? (note.s + note.end) / 2 : note.s) < s;

/** 다음에 올 노트들. 이미 지난 것과, 달릴 길의 끝(end, m)을 넘어선 것은 빼요. */
export function findNext(road: Road, s: number, count: number, end = Infinity): Note[] {
  const next: Note[] = [];
  for (const note of road.notes) {
    if (note.s >= end) break;
    if (isPast(note, s)) continue;
    next.push(note);
    if (next.length === count) break;
  }
  return next;
}

/** 눈보라가 이보다 가까우면(m) 바로 뒤로 보고 말과 빨간 표시로 알려요. */
export const STORM_NEAR = 90;

/** 코드라이버: 속도에 맞춰 미리, 이어지는 굽이는 한 번에 불러요. */
export class Caller {
  private index = 0;
  private hasWarned = false;

  /** 뒤따라오는 눈보라가 바짝 붙으면 한 번 알려요. 멀리 떨어졌다 다시 붙으면 또 알려요. */
  warn(lead: number): string | null {
    if (lead > 180) this.hasWarned = false;
    if (lead > STORM_NEAR || this.hasWarned) return null;
    this.hasWarned = true;
    return '눈보라 바로 뒤';
  }

  next(road: Road, s: number, speed: number, end = Infinity): string | null {
    while (road.notes[this.index] && isPast(road.notes[this.index], s)) this.index++;
    const first = road.notes[this.index];
    const lead = Math.max(55, speed * 4.2);
    if (!first || first.s >= end || first.s - s > lead) return null;
    this.index++;
    const gap = first.s - s;
    const words = [gap > 35 ? `${speakNumber(gap)}, ${speakNote(first)}` : speakNote(first)];
    const second = road.notes[this.index];
    if (second && second.s < end && second.s - first.end < 24) {
      words.push(`이어서 ${speakNote(second)}`);
      this.index++;
    }
    return words.join(', ');
  }
}

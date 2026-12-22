import { SPLIT, SPRINT, type Drive } from '../sim/drive.ts';
import { findNext, isTooFast, paceOf } from '../sim/notes.ts';
import type { Note } from '../sim/road.ts';
import { isNewcomer, type Best } from './store.ts';

const get = <T extends Element = HTMLElement>(id: string): T => {
  const element = document.getElementById(id);
  if (!element) throw new Error(`#${id}가 없어요`);
  return element as unknown as T;
};
const GRADE = ['헤어핀', '1', '2', '3', '4', '5', '6'];

export function formatTime(seconds: number): string {
  const c = Math.floor(seconds * 100);
  return `${Math.floor(c / 6000)}:${String(Math.floor(c / 100) % 60).padStart(2, '0')}.${String(c % 100).padStart(2, '0')}`;
}
export const formatDistance = (m: number) => (m < 1000 ? `${Math.floor(m)} m` : `${(Math.floor(m / 10) / 100).toFixed(2)} km`);

/** 굽이의 급한 정도를 그대로 닮은 화살표 */
function arrow(note: Note): string {
  if (note.kind === 'tunnel') return '<path d="M12 50V34a20 20 0 0 1 40 0v16M24 50V35a8 8 0 0 1 16 0v15"/>';
  if (note.kind === 'ice') return '<path d="M32 10v44M13 21l38 22M51 21 13 43M25 14l7 6 7-6M25 50l7-6 7 6"/>';
  const angle = [172, 118, 95, 72, 50, 32, 18][note.grade] * (Math.PI / 180);
  const r = [9, 11, 15, 20, 28, 40, 70][note.grade];
  const points: string[] = [];
  let x = 0, y = 0;
  const push = () => points.push(`${x.toFixed(1)} ${y.toFixed(1)}`);
  push(); y -= 12; push();
  for (let i = 1; i <= 14; i++) { const a = (angle * i) / 14; x = r - r * Math.cos(a); y = -12 - r * Math.sin(a); push(); }
  const dx = Math.sin(angle), dy = -Math.cos(angle);
  x += dx * 10; y += dy * 10; push();
  const tip = [-1, 1].map((s) => { const a = 2.45 * s; return `${(x + 11 * (dx * Math.cos(a) - dy * Math.sin(a))).toFixed(1)} ${(y + 11 * (dx * Math.sin(a) + dy * Math.cos(a))).toFixed(1)}`; });
  const all = [...points, ...tip].map((p) => p.split(' ').map(Number));
  const xs = all.map((p) => p[0]), ys = all.map((p) => p[1]);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2;
  return `<g transform="translate(32 32) scale(${note.side} 1) translate(${-cx} ${-cy})"><path d="M${points.join('L')}"/><path d="M${tip[0]}L${x.toFixed(1)} ${y.toFixed(1)}L${tip[1]}"/></g>`;
}

/** 길 가운데에서 이보다 멀면(m) 눈에 파묻혀 빠져나오는 데 10초 넘게 걸리거나 못 나와요. */
const TOO_DEEP = 9;

export class Hud {
  private readonly root = get('hud');
  private readonly time = get('time');
  private readonly far = get('far');
  private readonly lead = get('lead');
  private readonly delta = get('delta');
  private readonly bar = get('bar');
  private readonly kmh = get('kmh');
  private readonly gear = get('gear');
  private readonly slide = get('slide');
  private readonly rev = get('rev');
  private readonly note = get('note');
  private readonly after = get('after');
  private readonly hint = get('hint');
  private shown: Note | undefined;
  private shownAfter: Note | undefined;
  private splits = 0;
  private deltaUntil = 0;
  private hasPassedBest = false;
  private stuck = 0;
  private isNew = false;

  set isVisible(value: boolean) { this.root.hidden = !value; }

  reset(): void {
    this.shown = this.shownAfter = undefined;
    this.splits = this.stuck = this.deltaUntil = 0;
    this.hasPassedBest = false;
    this.delta.hidden = true;
    this.hint.hidden = true;
    this.isNew = isNewcomer();
  }

  update(drive: Drive, best: Best, dt: number): void {
    const { car, mode } = drive;
    const v = drive.speed;
    this.time.textContent = formatTime(drive.time);
    this.far.textContent = mode === 'sprint' ? `정상까지 ${formatDistance(Math.max(0, SPRINT - drive.distance))}` : formatDistance(drive.distance);
    const goal = mode === 'sprint' ? SPRINT : best.endless || 5000;
    this.bar.style.transform = `scaleX(${Math.min(1, drive.distance / goal)})`;
    this.lead.hidden = mode !== 'endless';
    this.lead.textContent = `눈보라 ${Math.max(0, Math.round(drive.lead / 10) * 10)} m 뒤`;
    this.lead.classList.toggle('near', drive.lead < 100);
    this.kmh.textContent = String(Math.round(v * 3.6));
    this.slide.hidden = drive.slide < 4;
    if (!this.slide.hidden) this.slide.textContent = `드리프트 ${Math.round(drive.slideAngle * 57.3)}°  ${Math.round(drive.slide)} m`;
    this.gear.textContent = car.gear < 0 ? 'R' : String(car.gear + 1);
    this.rev.style.setProperty('--rev', Math.min(1, car.rpm / 7000).toFixed(3));

    const [next, after] = findNext(drive.road, drive.spot.s, 2);
    if (next !== this.shown) { this.shown = next; this.paint(this.note, next); }
    if (after !== this.shownAfter) { this.shownAfter = after; this.paint(this.after, after); }
    const gap = next.s - drive.spot.s;
    this.note.querySelector('.gap')!.textContent = gap > 5 ? `${Math.round(gap / 5) * 5} m` : '지금';
    this.note.querySelector('.pace')!.textContent = next.kind === 'corner' ? `${paceOf(next)} km/h` : '';
    this.note.classList.toggle('fast', isTooFast(next, gap, v));

    if (mode === 'sprint' && drive.splits.length > this.splits) {
      this.splits = drive.splits.length;
      const before = best.sprint?.[this.splits - 1];
      if (before !== undefined) {
        const d = drive.splits[this.splits - 1] - before;
        this.pop(`${(this.splits * SPLIT).toLocaleString()} m  ${d < 0 ? '−' : '+'}${Math.abs(d).toFixed(2)}`, d < 0, drive.time);
      }
    }
    if (mode === 'endless') {
      const km = Math.floor(drive.distance / 1000);
      if (km > this.splits) { this.splits = km; this.pop(`${km} km 지났어요`, true, drive.time); }
      if (!this.hasPassedBest && best.endless && drive.distance > best.endless) { this.hasPassedBest = true; this.pop('최고 기록을 넘었어요', true, drive.time); }
    }
    if (drive.time > this.deltaUntil) this.delta.hidden = true;

    this.stuck = drive.started && v < 0.8 ? this.stuck + dt : 0;
    const { classList } = document.documentElement;
    const [go, back, again] = classList.contains('pad') ? ['RT를 당기면', 'LT를 당기고 있으면 후진 · X는 처음부터', 'X를 누르면']
      : classList.contains('touch') ? ['가속을 밟으면', '브레이크를 길게 밟으면 후진해요', '오른쪽 위 멈춤 단추에서'] : ['W 또는 ↑ 를 누르면', 'S를 누르고 있으면 후진 · R은 처음부터', 'R을 누르면'];
    const text = !drive.started ? `${go} 출발해요${mode === 'endless' ? '\n뒤따라오는 눈보라에 잡히면 끝나요' : ''}${this.isNew ? '\n밟은 채 꺾으면 미끄러지고, 반대로 꺾으면 잡혀요\n표지판이 빨개지면 브레이크를 밟아요' : mode === 'sprint' && best.trace.length ? '\n내 최고 기록의 차가 함께 달려요' : ''}`
      : this.stuck <= 1.6 ? '' : Math.abs(drive.spot.lat) > TOO_DEEP ? `숲에 깊이 빠졌어요\n${again} 처음부터 달려요` : back;
    if (this.hint.textContent !== text) this.hint.textContent = text;
    this.hint.hidden = !text;
  }

  private pop(text: string, isAhead: boolean, now: number): void {
    this.delta.textContent = text;
    this.delta.classList.toggle('ahead', isAhead);
    this.delta.hidden = false;
    this.deltaUntil = now + 4;
  }

  private paint(element: HTMLElement, note: Note | undefined): void {
    element.hidden = !note;
    if (!note) return;
    element.querySelector('svg')!.innerHTML = arrow(note);
    const word = element.querySelector('.word')!;
    word.textContent = note.kind === 'corner' ? `${note.side < 0 ? '좌' : '우'} ${GRADE[note.grade]}${note.isLong ? ' 길게' : ''}` : note.kind === 'ice' ? '빙판' : '터널';
    element.dataset.kind = note.kind;
  }
}

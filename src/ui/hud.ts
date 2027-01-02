import { INTACT, wearOf, type Damage, type Zone } from '../sim/damage.ts';
import { SPLIT, SPRINT, type Drive, type Catch } from '../sim/drive.ts';
import { gapOver, toHundredths, type Goal, type Target } from '../sim/goal.ts';
import { callCorner, findFast, findNext, nameCorner, paceOf, STORM_NEAR } from '../sim/notes.ts';
import { clamp } from '../sim/random.ts';
import { GATE, type Note } from '../sim/road.ts';
import { createMap, tint, type Field } from './minimap.ts';
import { Coach } from './coach.ts';
import { isNewcomer, type Best } from './store.ts';

const get = <T extends Element = HTMLElement>(id: string): T => {
  const element = document.getElementById(id);
  if (!element) throw new Error(`#${id}가 없어요`);
  return element as unknown as T;
};

/** 같은 글을 다시 넣어도 브라우저는 글자 자리를 새로 셈해요. 매 장 부르니 바뀐 때만 써요. */
export function write(element: Pick<Element, 'textContent'>, text: string): void {
  if (element.textContent !== text) element.textContent = text;
}

export function formatTime(seconds: number): string {
  const c = toHundredths(seconds);
  return `${Math.floor(c / 6000)}:${String(Math.floor(c / 100) % 60).padStart(2, '0')}.${String(c % 100).padStart(2, '0')}`;
}
/** 목표는 딱 떨어지는 초라서 소수점 아래를 빼요. */
export const formatGoal = ({ time }: Goal) => formatTime(time).slice(0, -3);
/** 견주는 상대의 이름. 목표는 다섯이라 어느 것인지까지 말해요. 한 판에 여럿을 넘으면 결과 제목이 말하는 목표와 달라져요. */
export const nameTarget = (target: Target) => (target.name === '목표' ? `목표 ${formatGoal(target)}` : target.name);
/** 좁은 화면에서 숫자와 단위가 두 줄로 갈라지지 않게 붙은 빈칸을 써요. */
export const formatDistance = (m: number) => (m < 1000 ? `${Math.floor(m)}\u00a0m` : `${(Math.floor(m / 10) / 100).toFixed(2)}\u00a0km`);

/** 구간마다 견준 차이(초). 숫자는 흘끗 보고, 말은 처음 온 사람이 읽어요. */
export function describeGap(seconds: number, rival: string) {
  const side = Math.sign(Math.round(seconds * 100)) + 0, size = Math.abs(seconds).toFixed(2);
  if (!side) return { side, number: size, words: `${rival}, 차이 없음` };
  return { side, number: `${side < 0 ? '−' : '+'}${size}`, words: `${rival}보다 ${side < 0 ? '빠름' : '느림'}` };
}

/** 아직 완주하지 못한 "정상까지"에서 이 길의 가장 멀리 간 거리와 견준 결과 한 줄. 지난번과 같은 곳이면 없어요. */
export function describeFarthest(distance: number, before: number): [string, string] | null {
  const gain = distance - before;
  if (!before || Math.abs(gain) <= 1) return null;
  return gain < 0 ? ['최장 거리', formatDistance(before)] : [`이전 기록 ${formatDistance(before)}`, `${formatDistance(gain)} 더 멀리`];
}

const ZONES: readonly [Zone, string][] = [['front', '앞쪽'], ['rear', '뒤쪽'], ['left', '왼쪽'], ['right', '오른쪽']];
/** 그보다 덜 망가졌으면 알리지 않는 정도와, 심하다고 하는 정도 */
const HURT = { from: 0.08, badly: 0.55 } as const;
/** ABS나 TC가 페달을 이만큼 덜면 그 등을 켜요. */
const HELPED = 0.15;
/** 심한 쪽을 앞에 놓고 정도가 같은 쪽끼리 묶어요. 네 쪽이 다 상했으면 뒤의 묶음은 "나머지"예요. 멀쩡하면 빈 글이에요. */
export function describeDamage(damage: Damage): string {
  const hurt = ZONES.map(([zone, name]) => ({ name, wear: wearOf(damage, zone) })).filter(({ wear }) => wear > HURT.from).sort((a, b) => b.wear - a.wear);
  const name = (rows: typeof hurt) => rows.length === ZONES.length ? '전체' : rows.map((row) => row.name).join('·').replaceAll('쪽·', '·');
  const badly = hurt.filter(({ wear }) => wear > HURT.badly), rest = hurt.slice(badly.length);
  const isAll = hurt.length === ZONES.length && badly.length > 0;
  return [badly.length && `${name(badly)} 심함`, rest.length && `${isAll ? '나머지' : name(rest)} 가벼움`].filter(Boolean).join(', ');
}

/** "무한 주행"의 결과 한 줄: 최고 기록과 얼마나 차이 나는지 [이름, 값] */
export function describeReach(distance: number, before: number): [string, string] {
  if (!before) return ['최고 기록', distance ? '첫 기록' : '아직 없음'];
  const isBest = distance > before;
  return [`${isBest ? '이전' : '최고'} 기록 ${formatDistance(before)}`, `${formatDistance(Math.ceil(Math.abs(distance - before)))} ${isBest ? '더 멀리' : '부족'}`];
}

type Box = Pick<DOMRect, 'x' | 'y' | 'width' | 'height'>;
/** to 자리에 있는 것을 from 자리와 크기로 보이게 하는 변환. 가운데를 기준으로 키우고 줄여요. */
export function toPlace(from: Box, to: Box): string {
  const x = from.x + from.width / 2 - to.x - to.width / 2, y = from.y + from.height / 2 - to.y - to.height / 2;
  return `translate(${x}px, ${y}px) scale(${from.height / to.height})`;
}

/** 화면의 모든 움직임이 같이 쓰는 곡선. style.css의 --ease와 같아요. */
export const EASE = 'cubic-bezier(.2, .8, .3, 1)';
/** 길을 보는 눈의 가장자리에서도 표지가 바뀐 것을 알아채게 해요. 움직임을 줄인 사람에게는 바로 바꿔요. */
export function move(element: HTMLElement, from: Keyframe, duration: number, delay = 0): void {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  element.animate([from, {}], { duration, delay, easing: EASE, fill: 'backwards' });
}

const boxOf = (element: Element): DOMRect => {
  const range = document.createRange();
  range.selectNodeContents(element);
  return range.getBoundingClientRect();
};
const FLIGHT = 560;

/** 달리는 동안 보던 숫자가 결과 종이의 제자리(to)로 날아가 내려앉아요. 종이가 떠오르며 흐릴 때도 또렷하게 보이도록 따로 띄운 글자가 날아가요. */
export function land(from: Box, to: HTMLElement): void {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const panel = to.closest('.panel')!, title = panel.querySelector('h2')!;
  // 떠오르던 것을 멈춰야 내려앉을 자리를 잴 수 있어요.
  for (const rise of [to, title].flatMap((each) => each.getAnimations())) rise.cancel();
  const text = boxOf(to), box = to.getBoundingClientRect(), { fontSize } = getComputedStyle(to);
  // 어두운 밤 위에서는 밝다가, 종이의 윗변을 넘을 때 종이 위의 글자색으로 바뀌어요.
  const middle = (box: Box) => box.y + box.height / 2;
  const edge = clamp((panel.getBoundingClientRect().top - middle(from)) / (middle(text) - middle(from)), 0.1, 0.9);
  const flying = to.cloneNode(true) as HTMLElement;
  flying.removeAttribute('id');
  flying.className = 'flying';
  flying.ariaHidden = 'true';
  Object.assign(flying.style, { left: `${box.x}px`, top: `${box.y}px`, width: `${box.width}px`, margin: '0', fontSize, transformOrigin: `${text.x + text.width / 2 - box.x}px ${text.y + text.height / 2 - box.y}px` });
  document.body.append(flying);
  const { color } = getComputedStyle(to), light = getComputedStyle(document.body).color;
  to.animate({ opacity: [0, 0] }, FLIGHT);
  // 숫자가 지나가는 길에 있는 제목은 숫자가 내려앉을 때 나타나요.
  title.animate([{ opacity: 0 }, { opacity: 0, offset: 0.65 }, { opacity: 1 }], FLIGHT);
  flying.animate([{ transform: toPlace(from, text), color: light }, { color: light, offset: edge - 0.05 }, { color, offset: edge + 0.05 }, { transform: 'none', color }], { duration: FLIGHT, easing: 'cubic-bezier(.45, 0, .15, 1)' }).onfinish = () => flying.remove();
}

/** 결과로 옮겨 갈 숫자가 지금 화면 어디에 있는지. "정상까지"는 시간, "무한 주행"은 달린 거리예요. 그 숫자를 보여 주고 있지 않으면 없어요. */
export function findScore(text: string): DOMRect | undefined {
  const shown = [get('time'), get('far')].find((element) => element.textContent === text && element.checkVisibility({ opacityProperty: true }));
  return shown && boxOf(shown);
}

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

/** 출발 전에, 무엇을 목표로 누구와 달리는지 */
function describeRival(target: Target | undefined, goal: Goal | undefined, isNew: boolean): string {
  if (isNew) return '\n앞차가 브레이크를 밟으면 같이 밟아요';
  if (!target?.trace.length) return '';
  if (target.name === '친구') return `\n같이 달리는 차: 친구 기록 ${formatTime(target.time)}`;
  if (target.name === '목표') return `\n같이 달리는 차: 목표 ${formatGoal(target)}`;
  return `${goal ? `\n다음 목표 ${formatGoal(goal)}` : ''}\n같이 달리는 차: 내 최고 기록`;
}

/** "무한 주행"에서 최고 기록이 이만큼(m) 남으면 간 거리 대신 남은 거리를 보여 줘요. */
const CLOSING = 500;

/** 소리로도 알릴 일: 드리프트를 잡음, 가장 길게 잡음, 견주는 기록보다 빠르거나 느림, 최고 기록을 넘음 */
type News = 'caught' | 'beaten' | 'ahead' | 'behind' | 'best';
/** 이보다 짧게 잡은 드리프트(m)는 소리로 알리지 않아요. 눈길에서는 굽이마다 나서 시끄러워요. */
const PROUD = 30;

/** 잡은 드리프트를 이만큼(초) 보여 주고, 이보다 짧은 것(m)은 말하지 않아요. 눈길에서는 굽이마다 조금씩 흘러서, 다 말하면 번쩍이기만 해요. */
const CATCH_TIME = 1.8, SHORT = 10;

/** 여럿이 달릴 때: 출발까지 남은 시간(초), 지금 등수와 달리는 사람 수, 바로 앞의 친구와 그까지의 거리(m) */
export interface Race { wait: number; place: number; count: number; next?: { name: string; ahead: number } }

/** 출발 신호는 다섯부터 세고, 떨어지면 이만큼(초) "출발"을 보여 줘요. */
const COUNT = 5, GO = 0.9;
/** 글은 1초에 서른 번쯤만 고쳐요(초). 글이 바뀌는 장마다 브라우저가 화면의 자리를 다시 셈해요. */
const REST = 1 / 30;

/** 회전계에서 빨간 데가 시작되는 곳. 변속은 저절로 돼요. */
const RED = .8125;

export class Hud {
  onNews: (news: News) => void = () => {};
  private readonly root = get('hud');
  private readonly draw = createMap(get<HTMLCanvasElement>('radar'));
  private readonly time = get('time');
  private readonly far = get('far');
  private readonly lead = get('lead');
  private readonly rank = get('rank');
  private readonly count = get('count');
  private readonly delta = get('delta');
  private readonly bar = get('bar');
  private readonly kmh = get('kmh');
  private readonly gear = get('gear');
  private readonly helps = get('helps');
  private readonly slide = get('slide');
  private readonly slideText = this.slide.querySelector('b')!;
  private readonly slideAngle = this.slide.querySelector('span')!;
  private readonly slideLine = this.slide.querySelector('i')!;
  private readonly slideNote = this.slide.querySelector('small')!;
  private readonly rev = get('rev');
  private readonly needle = get('needle');
  /** 성능까지 망가지는 설정에서, 망가진 쪽만 색이 드는 작은 차 그림 */
  private readonly state = document.getElementById('state') as unknown as SVGElement;
  private damage = INTACT;
  private readonly note = get('note');
  private readonly after = get('after');
  private readonly hint = get('hint');
  private shown: Note | undefined;
  private shownAfter: Note | undefined;
  /** 이미 빨개진 적이 있는 굽이. 빠르기가 경계에서 오르내려도 표지가 거듭 튀지 않게 해요. */
  private warned: Note | undefined;
  private splits = 0;
  private deltaUntil = 0;
  private hasPassedBest = false;
  private stuck = 0;
  /** 글을 마지막으로 고친 뒤 지난 시간. 새 판에서는 바로 고쳐요. */
  private waited = REST;
  private isNew = false;
  private isDone = false;
  /** 마지막으로 본 잡은 드리프트와, 이번 드리프트가 넘어야 할 길이(m) */
  private caught: Catch | null = null;
  private toBeat = 0;
  private wasLong = false;
  private readonly coach = new Coach();

  constructor() {
    this.rev.style.setProperty('--red', RED * 250 + 'deg');
    const scale = this.rev.firstElementChild!;
    for (let i = 0; i <= 35; i++) {
      const tick = document.createElement('span');
      tick.style.setProperty('--angle', (i * 250 / 35 - 135) + 'deg');
      if (i % 5 === 0) tick.append(Object.assign(document.createElement('b'), { textContent: String(i / 5) }));
      scale.append(tick);
    }
    this.bar.parentElement!.style.setProperty('--step', SPLIT / SPRINT * 100 + '%');
  }

  set isVisible(value: boolean) { this.root.hidden = !value; }

  /**
   * 달리던 판으로 돌아올 때는 이미 지난 구간의 수(splits)를 알려 줘요. 안 그러면 그 구간의 차이를 다시 띄워요.
   * 굽이 표지(shown)는 그대로 둬요. 여기서 잊으면 다음 update가 바뀐 줄 몰라 지난 판의 표지가 남아요.
   */
  reset(splits = 0): void {
    this.splits = splits;
    this.stuck = this.deltaUntil = this.toBeat = 0;
    this.caught = null;
    this.warned = undefined;
    this.waited = REST;
    this.coach.restart();
    this.hasPassedBest = this.isDone = false;
    this.root.classList.remove('arrived');
    this.delta.hidden = true;
    this.hint.hidden = true;
    this.isNew = isNewcomer();
  }

  /** 미끄러지는 동안 이 길에서 가장 길었던 드리프트까지 선이 차올라요. 더 끌면 넘고, 부딪히면 잃는다는 것이 달리는 중에 보이게요. */
  private showSlide(drive: Drive, best: Best): void {
    const { caught, lost } = drive;
    // 잡거나 놓친 드리프트는 잠깐 남아서 얼마였는지 보여 줘요.
    const last = lost && lost.time > (caught?.time ?? -1) ? lost : caught;
    const isLong = drive.slide >= SHORT, isRecent = !isLong && last !== null && last.length >= SHORT && drive.time < last.time + CATCH_TIME;
    const isLost = isRecent && last === lost, length = isRecent ? last.length : drive.slide, isNew = isRecent && !isLost && caught !== this.caught;
    this.caught = caught;
    this.slide.hidden = (!isLong && !isRecent) || Boolean(drive.outcome);
    // 넘을 길이는 드리프트가 끝나 사라질 때까지 그대로 둬요.
    if (this.slide.hidden || (isLong && !this.wasLong)) this.toBeat = Math.max(best.slide, drive.longestSlide);
    this.wasLong = isLong;
    if (this.slide.hidden) return;
    const hasTarget = this.toBeat >= SHORT, isBeaten = hasTarget && length > this.toBeat && !isLost;
    this.slide.classList.toggle('caught', isRecent && !isLost);
    this.slide.classList.toggle('lost', isLost);
    this.slide.classList.toggle('beaten', isBeaten);
    write(this.slideText, String(Math.round(length)));
    write(this.slideAngle, !isRecent && drive.isSliding ? `${Math.round(drive.slideAngle * 57.3)}°` : '');
    this.slideLine.hidden = !hasTarget;
    this.slideLine.style.setProperty('--full', Math.min(1, length / this.toBeat).toFixed(3));
    if (isNew && length >= PROUD) {
      this.onNews(isBeaten ? 'beaten' : 'caught');
      move(this.slideText, { scale: '1.12' }, 450);
    }
    write(this.slideNote, isLost ? '실패' : isBeaten && isRecent ? (best.slide ? '새 기록' : '이번 주행 최고') : hasTarget ? `최고 ${Math.round(this.toBeat)} m` : '');
  }

  private showState({ damage, fitness }: Drive): void {
    this.state.toggleAttribute('hidden', !fitness);
    if (!fitness || damage.dents === this.damage.dents) return;
    this.damage = damage;
    for (const path of this.state.querySelectorAll<SVGPathElement>('path[data-zone]')) {
      const wear = wearOf(damage, path.dataset.zone as Zone);
      path.classList.toggle('hurt', wear > HURT.from);
      path.classList.toggle('badly', wear > HURT.badly);
    }
    this.state.setAttribute('aria-label', `차 파손: ${describeDamage(damage)}`);
  }

  /** target은 "정상까지"에서 함께 달리며 견주는 상대, goal은 다음에 넘을 목표예요. */
  update(drive: Drive, best: Best, target: Target | undefined, goal: Goal | undefined, dt: number, race: (Race & Field) | null, guide?: readonly number[]): void {
    this.waited += dt;
    if (this.waited < REST) return;
    const passed = this.waited;
    this.waited = 0;
    const { car, mode } = drive;
    if (!this.root.hidden && !document.documentElement.classList.contains('bare')) {
      this.draw(drive, passed, race, target?.trace, mode === 'sprint' && this.isNew && target?.name !== '친구' ? guide : undefined);
    }
    const v = drive.speed;
    // "자유 주행"에서는 재촉하는 것 없이 온 거리만 보여요.
    const isFree = mode === 'free';
    write(this.time, drive.practice ? '' : isFree ? formatDistance(drive.distance) : formatTime(drive.time));
    const whole = mode === 'sprint' ? SPRINT : best.endless || 5000, left = Math.max(0, whole - drive.distance);
    const isClosing = best.endless > 0 && left > 0 && left < CLOSING;
    write(this.far, drive.practice ? `${callCorner(drive.practice)} 연습` : isFree ? '' : drive.outcome?.kind === 'finish' ? '정상 도착' : mode === 'sprint' ? `정상까지 ${formatDistance(left)}` : isClosing ? `최고 기록까지 ${formatDistance(left)}` : formatDistance(drive.distance));
    this.bar.parentElement!.hidden = isFree;
    this.bar.parentElement!.classList.toggle('stage', mode === 'sprint');
    this.bar.style.transform = `scaleX(${Math.min(1, drive.distance / whole)})`;
    this.lead.hidden = mode !== 'endless';
    // 바로 뒤에서는 1 m씩 줄어야 조여 오는 것이 보여요.
    const step = drive.lead < 50 ? 1 : 10;
    write(this.lead, `눈보라 ${Math.max(1, Math.round(drive.lead / step) * step)} m 뒤`);
    this.lead.classList.toggle('near', drive.lead < STORM_NEAR);
    this.showRace(race, drive);
    write(this.kmh, String(Math.round(v * 3.6)));
    const isNewCatch = drive.caught !== null && drive.caught !== this.caught;
    this.showSlide(drive, best);
    write(this.gear, car.gear < 0 ? 'R' : String(car.gear + 1));
    this.showState(drive);
    this.helps.hidden = drive.assist === 'off';
    this.helps.children[0].classList.toggle('on', car.abs > HELPED);
    this.helps.children[1].classList.toggle('on', car.tc > HELPED);
    // 값을 이름(--rev)으로 넘기면 바늘이 움직일 때마다 눈금 서른여섯의 모양까지 다시 셈해서, 느린 휴대폰이 눈에 띄게 느려져요.
    this.needle.style.transform = `rotate(${(Math.min(1, drive.rpm / 7000) * 250 - 135).toFixed(1)}deg)`;

    // 끝난 뒤의 굽이는 달릴 일이 없으니 알리지 않아요. 출발 간판을 지나기 전에는 간판을 가려요.
    const [next, after] = drive.outcome || drive.spot.s < GATE ? [] : findNext(drive.road, drive.spot.s, 2, drive.end);
    if (next !== this.shown) {
      const from = next && next === this.shownAfter ? this.after.getBoundingClientRect() : undefined;
      if (this.shown) this.pass();
      this.shown = next;
      this.paint(this.note, next);
      if (next) move(this.note, from ? { transform: toPlace(from, this.note.getBoundingClientRect()) } : { opacity: 0 }, 400);
    }
    if (after !== this.shownAfter) {
      this.shownAfter = after;
      this.paint(this.after, after);
      if (after) move(this.after, { opacity: 0, transform: 'translateX(.75rem)' }, 400, 120);
    }
    // 앞에 알릴 것이 없을 때 지난 굽이의 빨간 불이 남지 않게 해요. 빙판 바로 뒤의 굽이는 작은 표지가 빨개져요.
    const fast = findFast([next, after], drive.spot.s, v), isFast = fast !== undefined;
    for (const [sign, note] of [[this.note, next], [this.after, after]] as const) {
      sign.classList.toggle('fast', isFast && fast === note);
      if (isFast && fast === note && fast !== this.warned) { this.warned = fast; move(sign, { scale: '1.07' }, 400); }
    }
    write(this.after.querySelector('.pace')!, isFast && fast === after ? `${paceOf(fast)} km/h` : '');
    if (next) {
      const gap = next.s - drive.spot.s;
      write(this.note.querySelector('.gap')!, gap > 5 ? `${Math.round(gap / 5) * 5} m` : '');
      write(this.note.querySelector('.pace')!, next.kind === 'corner' ? `${paceOf(next)} km/h` : '');
    }

    if (mode === 'sprint' && drive.splits.length > this.splits) {
      this.splits = drive.splits.length;
      // 마지막 구간은 정상이라 완주하는 소리가 나요.
      if (target) {
        const { side, number, words } = describeGap(gapOver(target, drive.splits), nameTarget(target));
        this.pop(words, side <= 0, drive.time, number);
        if (!drive.outcome) this.onNews(side <= 0 ? 'ahead' : 'behind');
      }
    }
    if (mode !== 'sprint' && !drive.practice) {
      const km = Math.floor(drive.distance / 1000);
      if (km > this.splits) { this.splits = km; this.pop(`${km} km 통과`, true, drive.time); }
      if (mode === 'endless' && !this.hasPassedBest && best.endless && drive.distance > best.endless) { this.hasPassedBest = true; this.pop('최고 기록 갱신', true, drive.time); this.onNews('best'); }
    }
    if (drive.time > this.deltaUntil) this.delta.hidden = true;
    // 문을 지나는 순간 멈춘 시계가 앞유리 한가운데로 커지며 나와요. 결과 창은 여기서 숫자를 받아 가요.
    if (drive.outcome?.kind === 'finish' && !drive.practice && !this.isDone) {
      this.isDone = true;
      const from = boxOf(this.time);
      this.root.classList.add('arrived');
      move(this.time, { transform: toPlace(from, boxOf(this.time)) }, 450);
    }

    // 길 밖에서는 바위에 걸려 조금씩 기는 동안에도 빼는 법을 알려요.
    this.stuck = drive.started && v < (drive.isOff ? 3 : 0.8) ? this.stuck + passed : 0;
    const isResting = !drive.isOff && car.throttle < 0.1;
    const { classList } = document.documentElement;
    const afresh = isFree ? '길로 돌아가기' : '다시 시작';
    const hasAutoGas = classList.contains('autoGas');
    const [press, back, slow] = classList.contains('pad') ? ['RT를 당기면', `LT를 길게 당기면 후진 · X는 ${afresh}`, 'LT를 당겨']
      : classList.contains('touch') ? ['가속을 누르면', '브레이크를 길게 누르면 후진', '브레이크를 눌러'] : ['W나 ↑를 누르면', `S를 길게 누르면 후진 · R은 ${afresh}`, 'S를 눌러'];
    const go = hasAutoGas ? '핸들을 꺾으면' : press;
    const tip = this.isNew && drive.started ? this.coach.update({ time: drive.time, isTooFast: isFast, isBraking: drive.pressed > 0.1, slide: drive.slide, side: car.vy, isCaught: isNewCatch, speed: drive.speed, isOff: drive.isOff, isOver: Boolean(drive.outcome), hasCorner: next?.kind === 'corner' && next.grade > 0 }, slow) : '';
    const text = drive.wait ? (this.isNew ? `카운트다운이 끝나면 출발해요\n${hasAutoGas ? '가속은 저절로 돼요' : `${press} 달려요`}` : '') : race?.wait ? '' : race && drive.outcome?.kind === 'crash' ? '곧 길 위로 돌아가요' : !drive.started && drive.time ? `${go} 이어서 달려요` : !drive.started ? `${go} 출발해요${drive.practice ? `\n연습할 코너: ${callCorner(drive.practice).replace(' 코너', '')}, 권장 속도 ${paceOf(drive.practice)} km/h` : isFree ? `\n부딪혀도 끝나지 않아요${this.isNew || drive.assist !== 'normal' ? '' : `\n코너 앞에서 반대로 꺾었다가\n${hasAutoGas ? '브레이크를 밟으며' : '가속을 떼며'} 되꺾으면 크게 미끄러져요`}` : ''}${mode === 'endless' ? '\n눈보라에 따라잡히면 끝나요' : ''}${mode === 'endless' && best.endless ? `\n최고 기록 ${formatDistance(best.endless)}` : ''}${mode === 'sprint' ? describeRival(target, goal, this.isNew) : ''}`
      : this.stuck <= 1.6 ? (drive.outcome ? '' : tip) : drive.spot.s < 5 && drive.distance < 5 ? `${go} 출발해요` : isResting ? `${go} 이어서 달려요` : race ? back.split(' · ')[0] : back;
    // 걷히는 동안에는 하던 말이 그대로 옅어져요.
    if (text && text !== this.hint.textContent) {
      if (!this.hint.hidden) move(this.hint, { opacity: 0 }, 350);
      write(this.hint, text);
    }
    this.hint.hidden = !text;
    if (!text) return;
    this.hint.classList.toggle('long', text.includes('\n'));
  }

  private showRace(race: Race | null, { outcome, started, time, wait, rescues, distance, mode }: Drive): void {
    const wasVisible = !this.rank.hidden;
    this.rank.hidden = !race || race.wait > 0 || outcome?.kind === 'finish';
    const isGo = started && time > 0 && time < GO && rescues === 0 && distance < 60 && (race !== null || mode === 'sprint'), left = race?.wait || (wait <= COUNT ? wait : 0);
    this.count.hidden = !left && !isGo;
    const text = isGo ? '출발' : String(Math.ceil(left));
    this.count.classList.toggle('green', isGo);
    if (!this.count.hidden && this.count.textContent !== text) { this.count.textContent = text; move(this.count, { transform: `scale(${isGo ? 1.14 : 1.06})`, opacity: 0 }, isGo ? 420 : 340); }
    if (!race) return;
    const { place, count, next } = race;
    const number = this.rank.querySelector('b')!, before = Number(number.textContent);
    if (wasVisible && !this.rank.hidden && place !== before) {
      const up = place < before, arrow = this.rank.querySelector('i')!;
      write(arrow, up ? '▲' : '▼');
      move(arrow, { opacity: 1 }, 450);
      move(number, { transform: `translateY(${up ? .25 : -.25}rem)` }, 350);
    }
    write(number, String(place));
    write(this.rank.querySelector('small')!, `/${count}위`);
    write(this.rank.querySelector('bdi')!, next?.name ?? '');
    write(this.rank.querySelector('strong')!, next ? `${Math.max(5, Math.round(next.ahead / 5) * 5)} m 앞` : '');
  }

  private pop(words: string, isAhead: boolean, now: number, number = ''): void {
    const gap = this.delta.querySelector('b')!;
    gap.textContent = number;
    if (number) gap.append(Object.assign(document.createElement('small'), { textContent: '초' }));
    this.delta.querySelector('span')!.textContent = words;
    this.delta.classList.toggle('ahead', isAhead);
    this.delta.hidden = false;
    move(this.delta, { opacity: 0, translate: '0 -.5rem' }, 400);
    this.deltaUntil = now + 3.4;
  }

  /** 지나간 굽이의 표지를 한 장 떠서 옆으로 비켜 보내요. */
  private pass(): void {
    if (this.root.hidden || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const gone = this.note.cloneNode(true) as HTMLElement;
    gone.removeAttribute('id');
    gone.ariaHidden = 'true';
    gone.classList.add('gone');
    this.note.parentElement!.append(gone);
    gone.animate([{ opacity: 1 }, { opacity: 0, transform: 'translateX(-1rem)' }], { duration: 300, easing: EASE }).onfinish = () => gone.remove();
  }

  private paint(element: HTMLElement, note: Note | undefined): void {
    element.hidden = !note;
    if (!note) return;
    element.querySelector('svg')!.innerHTML = arrow(note);
    const word = element.querySelector('.word')!;
    word.textContent = note.kind === 'corner' ? nameCorner(note) : note.kind === 'ice' ? '빙판' : '터널';
    element.dataset.kind = note.kind;
    element.style.setProperty('--tint', `var(--${note.kind === 'corner' ? tint(note.grade) : note.kind === 'ice' ? 'ice' : 'snow'})`);
  }
}

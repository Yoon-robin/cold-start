import { SPRINT, type Drive } from './drive.ts';
import { CELL, Forest } from './forest.ts';
import { housesOf } from './land.ts';
import { clamp, createRng, smoothstep } from './random.ts';
import { GATE, LAMP_GAP, lampSide, POLE_LAT, Road, START, STEP, type Side } from './road.ts';
import { stopAt } from './stops.ts';

/** 관중이 서는 첫 줄까지의 거리(m). 난간 뒤, 산비탈 발치, 평평한 눈밭의 테이프 뒤예요. 난간이 없으면 차가 밀려올 수 있어서 crowd.ts가 비켜서게 해요. */
const BEHIND = { rail: 6.52, bank: 6.6, tape: 8.4 };
/** 이만큼 가파르면 산비탈이라, 관람석처럼 층층이 서요. */
const STEEP = 0.3;
/** 이보다 멀면 난간 없는 눈밭이에요. */
const OPEN = 8;
/** 출발 시각을 확인하는 표지의 자리(m) */
const CLOCK = 6;
/** 테이프를 치는 거리(m). 가장 앞에 선 사람의 바로 앞이에요. */
const tapeOf = (people: readonly Site[]) => Math.min(...people.map(({ lat }) => Math.abs(lat))) < BEHIND.tape ? 5.45 : 7.05;

type Mood = 'still' | 'cheer' | 'film' | 'flag' | 'flare' | 'horn';
export interface Site { x: number; y: number; z: number; s: number; lat: number }
export interface Person extends Site {
  facing: number; variant: number; height: number; mood: Mood;
  role: 'fan' | 'marshal' | 'photographer';
}
/** 관중 한 무리 앞에 친 테이프 */
export interface Tape { from: number; to: number; side: Side; lat: number; people: readonly Person[] }
export interface Board { s: number; side: Side; kind: 'arrow' | 'bales' | 'warning' | 'finish' | 'stop' | 'clock' }
interface Knot { s: number; people: Person[]; fire?: Site }
export interface Stage {
  crowds: Knot[]; marshals: Person[]; tapes: Tape[]; boards: Board[];
  start: number; finish: number;
}

/** 길가의 관중이 얼마나 가까이서(size), 얼마나 신나서(thrill), 어느 쪽에서(pan, -1 왼쪽..1) 들리는지 */
export interface Fans { size: number; thrill: number; pan: number }
/** 차가 다가올수록 환호가 커지고, 지나가면 뒤로 사그라들어요. 결승선을 넘으면 모두 소리쳐요. */
export function hearFans({ crowds }: Stage, { spot: { s }, speed, outcome }: Drive): Fans {
  let size = 0, thrill = 0, pan = 0;
  for (const { s: at, people } of crowds) {
    const ahead = at - s;
    if (Math.abs(ahead) > 130) continue;
    const many = Math.min(1, people.length / 16), near = many / (1 + (ahead / 16) ** 2);
    size += near;
    pan += near * Math.sign(people[0].lat);
    thrill += many * (ahead > 0 ? 1 - smoothstep(12, 75, ahead) : 1 - smoothstep(6, 45, -ahead)) * clamp(speed / 14, 0, 1);
  }
  if (outcome?.kind === 'finish') thrill = 1;
  return { size: Math.min(1, size), thrill: Math.min(1, thrill), pan: size ? pan / size : 0 };
}

export function buildStage(road: Road, forest: Forest): Stage {
  // 아직 안 만든 구간의 숲을 먼저 심으면 나중에 충돌할 나무까지 달라져요.
  if (road.end < SPRINT + 500 || road.at(SPRINT).z - road.at(road.end).z < 220) {
    road = new Road(road.seed);
    road.extend(SPRINT + 500);
    road.extend(0, road.at(SPRINT).z - 240);
    forest = new Forest(road);
  }
  const rng = createRng(road.seed ^ 0x642b);
  const stage: Stage = { crowds: [], marshals: [], tapes: [], boards: [], start: GATE, finish: SPRINT };
  const { crowds, tapes, boards, marshals } = stage;
  const stops = [0, 1, 2].map(n => stopAt(road, forest, n));
  const houses = [...new Set(road.samples.filter(p => p.s <= SPRINT + 60).map(p => p.land))].flatMap(l => housesOf(road, l));
  /** 어깨가 닿게 붙어 서지만 몸은 겹치지 않아요. 산비탈에서는 한 칸(0.82 m) 안이면 같은 줄에 서요. */
  function isTight(a: Site, b: Site): boolean {
    const { psi } = road.at(a.s), x = b.x - a.x, z = b.z - a.z;
    return Math.abs(x * Math.cos(psi) + z * Math.sin(psi)) < .82 && Math.abs(x * Math.sin(psi) - z * Math.cos(psi)) < .46;
  }

  const signs: { s: number; side: number }[] = [];
  for (const n of road.notes) if (n.kind === 'corner' && n.s < SPRINT + 50) {
    if (n.grade <= 2) signs.push({ s: n.s - 45, side: 1 });
    if (n.grade <= 3) for (let s = n.s + 4; s < n.end; s += n.grade ? 10 : 7) signs.push({ s, side: -n.side });
    if (!n.grade) signs.push({ s: (n.s + n.end) / 2, side: -n.side });
  }
  function site(s: number, lat: number): Site | undefined {
    const p = road.at(s), side = Math.sign(lat), out = Math.abs(lat);
    if (p.tunnel || road.at(s - 3).tunnel || road.at(s + 3).tunnel || p.k * lat > .85 || p.land.kind === 'lake' && p.land.side === side) return;
    const isGuarded = p.rail === side;
    if (isGuarded) {
      // 난간이 이어지고 발 디딜 눈턱이 남은 곳만 가까이 서요.
      if (out > OPEN) return;
      const index = Math.floor((s - START) / STEP);
      for (let j = index - 4; j <= index + 4; j++) if (road.samples[j].rail !== side) return;
      if (Math.abs(p.land.from + 26 - s) < 2 || signs.some(a => a.side === side && Math.abs(a.s - s) < 2.4)) return;
      if (side > 0 && Math.abs(s - CLOCK) < 1.4) return;
      if (Math.abs(s - SPRINT) < 6 || Math.abs(s - SPRINT + 100) < 2) return;
    } else if (p.slope * side < (out < OPEN ? STEEP : -.1)) return;
    if (stops.some(stop => stop && stop.side === side && Math.abs(s - stop.s) < 8)) return;
    const x = p.x + Math.cos(p.psi) * lat, z = p.z + Math.sin(p.psi) * lat;
    const ground = road.survey(x, z), lamp = road.at(Math.round(s / LAMP_GAP) * LAMP_GAP), pole = lampSide(lamp) * POLE_LAT;
    if ((x - lamp.x - Math.cos(lamp.psi) * pole) ** 2 + (z - lamp.z - Math.sin(lamp.psi) * pole) ** 2 < .8 ** 2) return;
    if (ground.tunnel || ground.gap < out - .12) return;
    if (houses.some(h => (x - h.x) ** 2 + (z - h.z) ** 2 < 8 ** 2)) return;
    for (let i = Math.floor((x - 2) / CELL); i <= Math.floor((x + 2) / CELL); i++)
      for (let j = Math.floor((z - 2) / CELL); j <= Math.floor((z + 2) / CELL); j++)
        for (const t of forest.cell(i, j)) {
          const r = t.species === 'fir' ? 1.55 * t.scale : .8;
          if ((x - t.x) ** 2 + (z - t.z) ** 2 < r * r) return;
        }
    const y = road.height(x, z, { s, lat, index: Math.round((s - START) / STEP) });
    if (y < p.y - .9 || y > p.y + 4.2) return;
    return { x, y, z, s, lat };
  }

  function person(q: Site, mood: Mood, role: Person['role'] = 'fan'): Person {
    // 넷에 하나는 옆 사람을 보고 있어요. 차가 오면 crowd.ts가 차 쪽으로 돌려요.
    const facing = -road.at(q.s).psi - Math.sign(q.lat) * 1.15 + (rng() - .5) * (rng() < .25 ? 2.4 : .7);
    return { ...q, facing, mood, role, variant: Math.floor(rng() * 65536), height: rng() < .08 ? 1.24 + .16 * rng() : 1.54 + .36 * rng() };
  }

  const choices = [];
  for (const n of road.notes) {
    if (n.kind !== 'corner') continue;
    const s = (n.s + n.end) / 2, p = road.at(s);
    if (s > SPRINT - 26 || p.tunnel) continue;
    const slow = n.grade <= 3 ? 10 - n.grade : 6 - n.grade;
    const score = (n.s === 70 ? 40 : 0) + (p.land.kind === 'village' ? 4 : 0) +
      (n.grade === 0 ? 19 : slow) + (p.land.kind === 'field' || p.rail === -n.side ? 2 : 0);
    const high = Math.abs(p.slope) > .41 && p.land.kind === 'forest' && p.rail !== -n.side;
    choices.push({ s, score: high ? score - 3 : score, turn: n.side });
  }
  for (let s = 82; s < SPRINT - 20; s += 32) {
    const score = s < 160 ? 30 : s > 2650 ? 23 + (s - 2650) / 70 : -1;
    choices.push({ s, score: score - Math.abs(road.at(s).slope), turn: 0 });
  }
  choices.sort((a, b) => b.score - a.score);
  for (const { s, turn } of choices) {
    if (boards.length === 2) break;
    if (turn && road.at(s).rail !== turn && s < SPRINT - 40) boards.push({ s, side: turn as Side, kind: 'bales' });
  }
  /** 길가 한쪽에 모여 선 사람들. 자리가 모자라면 null */
  function gather(s: number, side: Side, target: number): Person[] | null {
    // 난간 뒤는 발 디딜 데가 한 줄뿐이에요. 산비탈에서는 층층이 서고, 비탈이 아니면 눈밭으로 물러나요.
    for (const base of road.at(s).rail === side ? [BEHIND.rail] : [BEHIND.bank, BEHIND.tape]) {
      const people: Person[] = [], isOpen = base !== BEHIND.rail;
      // 고르게 늘어서면 세워 둔 인형 같아요. 사진의 관중은 0.57 m씩 떨어져 넷에서 열둘씩 어깨를 맞대고, 혼자 선 사람은 드물어요. 먼저 온 사람의 옆이나 뒤에 다음 사람이 붙어 서요.
      const knots = [-6.6 + rng() * 2.4, -.8 + rng() * 2.2, 5 + rng() * 2.4].map((from) => ({ from, people: [] as Person[] }));
      for (let i = 0; i < 500 && people.length < target; i++) {
        const knot = knots[Math.floor(rng() ** 1.3 * 3)], beside = rng() < .93 ? knot.people[Math.floor(rng() * knot.people.length)] : undefined;
        const isBehind = isOpen && rng() < .4, way = rng() < .5 ? -1 : 1;
        // 굽이 안쪽에서는 길을 따라 잰 거리보다 실제로 더 가까워요.
        const at = beside ? beside.s + way * (isBehind ? rng() * .4 : .47 + rng() * .2) / (1 - road.at(beside.s).k * beside.lat) : s + knot.from + (rng() - .5) * 2;
        const back = beside ? Math.abs(beside.lat) - base + (isBehind ? (rng() < .22 ? -1 : 1) * (.82 + rng() * .1) : (rng() - .5) * .3) : rng() * 1.6;
        const q = Math.abs(at - s) < 10.4 && site(at, side * (base + clamp(back, 0, isOpen ? 2.7 : .16)));
        if (!q || people.some(a => isTight(a, q))) continue;
        const r = rng();
        const one = person(q, r < .48 ? 'still' : r < .76 ? 'cheer' : r < .93 ? 'film' : 'horn');
        knot.people.push(one);
        people.push(one);
      }
      if (people.length >= 6) return people;
    }
    return null;
  }
  // 출발선과 결승선에는 양쪽에 모여요. 결승선이 터널 안이면 터널 앞에서 기다려요.
  let home = SPRINT - 13;
  while (road.at(home + 10).tunnel) home -= 4;
  for (const s of [GATE + 11, home]) for (const side of [-1, 1] as const) {
    const people = gather(s, side, 24);
    if (!people) continue;
    people[1].mood = 'flag';
    if (s === home && side > 0) people[2].mood = 'flare';
    crowds.push({ s, people });
    tapes.push({ from: s - 11, to: s + 11, side, lat: side * tapeOf(people), people });
  }
  for (const { s, turn } of choices) {
    if (crowds.length === 14) break;
    if (!turn && s > 2650 && crowds.some(c => c.s > 2650)) continue;
    if (crowds.some(c => Math.abs(c.s - s) < 138) || road.at(s).tunnel) continue;
    const p = road.at(s);
    const uphill: Side = p.slope < 0 ? -1 : 1, target = 16 + Math.floor(rng() * 21);
    const people = gather(s, uphill, target) ?? gather(s, -uphill as Side, target);
    if (!people) continue;
    const side = Math.sign(people[0].lat) as Side;
    const i = crowds.length;
    if (i % 2 === 0) people[1].mood = 'flag';
    if (i % 2) people[2].mood = people[people.length - 1].mood = 'flare';
    if (i % 4 === 0) { people[3].role = 'photographer'; people[3].mood = 'film'; }
    if (i % 3 === 0 && people.length > 6) {
      const m = people.pop()!;
      m.role = 'marshal'; m.mood = 'flag'; marshals.push(m);
    }
    crowds.push({ s, people });
    tapes.push({ from: s - 12, to: s + 12, side, lat: side * tapeOf(people), people });
    if (turn) boards.push({ s: s - 13, side: -turn as Side, kind: 'arrow' });
  }
  let fires = 0;
  for (const c of [...crowds].sort((a, b) => b.people.length - a.people.length)) {
    if (fires === 2) break;
    const a = c.people[0];
    if (Math.abs(a.lat) < OPEN) continue;
    for (const d of [-12, 12, -14, 14, -16, 16]) {
      const q = site(c.s + d, a.lat + Math.sign(a.lat) * 2);
      if (q && [...c.people, ...marshals].every(p => Math.hypot(q.x - p.x, q.z - p.z) > 1.6)) { c.fire = q; fires++; break; }
    }
  }
  for (const s of [CLOCK - 2, GATE - 1]) {
    const side = road.at(s).slope < 0 ? -1 : 1;
    const close = site(s, -side * 6.55);
    if (close) { marshals.push(person(close, 'flag', 'marshal')); continue; }
    for (let i = 0; i < 70; i++) {
      const q = site(s + i % 7 - 3, (BEHIND.tape + Math.floor(i / 7)) * side);
      if (q) { marshals.push(person(q, 'flag', 'marshal')); break; }
    }
  }
  boards.push({ s: CLOCK, side: 1, kind: 'clock' }, { s: SPRINT - 100, side: 1, kind: 'warning' },
    { s: SPRINT - 2, side: 1, kind: 'finish' }, { s: SPRINT + 26, side: -1, kind: 'stop' });
  return stage;
}
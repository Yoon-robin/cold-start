import { Follower, toMark } from '../net/follow.ts';
import { PAINTS } from '../net/paints.ts';
import { findServer, Party, type Lost } from '../net/party.ts';
import { BEAT, fromRow, toRow, type Member } from '../net/protocol.ts';
import type { Drive } from '../sim/drive.ts';
import type { Crew, Friend } from '../view/friends.ts';
import { formatTime, type Race as Standing } from './hud.ts';
import { buildRoomLink } from './link.ts';

const get = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const NAME = 'cold-start.name';
const WHY: Record<Lost, string> = {
  gone: '그 방은 없어졌어요. 새로 만들어 친구를 불러 보세요.',
  full: '방이 꽉 찼어요.',
  old: '게임이 새로 바뀌었어요. 새로고침하고 다시 들어와 주세요.',
  busy: '지금은 방이 너무 많아요. 잠시 뒤에 다시 만들어 주세요.',
  offline: '방에 이어지지 않아요. 인터넷을 확인하고 다시 해 보세요.',
};

/** 방에서 친구들의 차가 내 차 앞으로 서는 첫 자리와 간격(m) */
const LINE = { first: 7, gap: 6.5 } as const;

/** 지금 달리는 판. goAt은 출발하는 때(ms) */
interface Race { readonly goAt: number; readonly friends: readonly Friend[] }

interface Hooks {
  /** 방에 들어왔거나 방이 달릴 길이 바뀌었어요. */
  onRoad(code: number): void;
  /** 방에 모인 사람이 바뀌었어요. crew는 내 차 앞에 줄지어 선 친구들, you는 내 자리예요. */
  onGather(crew: Crew, you: number): void;
  /** 출발해요. slot은 앞에서부터 몇 번째로 서는지예요. */
  onGo(slot: number, crew: Crew): void;
  /** 내가 닿기 전에 판이 끝났어요. */
  onOver(): void;
  /** 방에서 나왔어요. */
  onLeave(): void;
  /** 방과 끊겨서 다시 이을 수 없어요. */
  onCut(): void;
  toast(text: string): void;
}

/** 친구와 달리는 방의 화면. 방에 이어진 연결과 지금 달리는 판을 맡아요. */
export class Lobby {
  readonly canPlay: boolean;
  private readonly server: string | null;
  private readonly hooks: Hooks;
  private party: Party | null = null;
  private race: Race | null = null;
  /** 링크로 받은, 들어갈 방 */
  private invited: string | null = null;
  /** 메뉴에서 고른 길. 새로 만드는 방은 이 길에서 시작해요. */
  private code = 0;
  private isDone = false;
  /** 지금 화면에 세워 둔 사람들 */
  private gathered = '';
  private sentAt = 0;

  constructor(hooks: Hooks) {
    this.hooks = hooks;
    this.server = location.protocol === 'file:' ? null : findServer();
    this.canPlay = this.server !== null;
    get<HTMLInputElement>('name').value = loadName();
    get<HTMLFormElement>('enter').onsubmit = (e) => { e.preventDefault(); this.enter(); };
    get('go').onclick = () => this.party?.say({ kind: 'go' });
    get('otherRoad').onclick = () => this.party?.say({ kind: 'road', code: 1000 + Math.floor(Math.random() * 8999) });
    get('invite').onclick = () => void this.invite();
    get('leaveRoom').onclick = () => this.leave();
    addEventListener('pagehide', () => this.party?.say({ kind: 'leave' }));
  }

  get isIn(): boolean { return this.party?.view != null; }
  get isRacing(): boolean { return this.race !== null; }
  /** 출발한 지 몇 초. 출발 전에는 0보다 작아요. */
  get clock(): number { return this.race ? (performance.now() - this.race.goAt) / 1000 : 0; }

  /** 방을 만들거나, room이 있으면 그 방에 들어갈 준비를 해요. */
  open(room: string | null, code: number): void {
    this.invited = room;
    this.code = code;
    get('partyWhy').textContent = '';
    this.paint();
    // 휴대폰에서는 자판이 올라와 화면을 가리니, 누를 때까지 기다려요.
    if (!matchMedia('(pointer: coarse)').matches) get<HTMLInputElement>('name').focus();
  }

  leave(): void {
    this.quit();
    this.hooks.onLeave();
  }

  /** 화면은 그대로 두고 방에서만 나와요. */
  quit(): void {
    this.party?.leave();
    this.party = this.race = null;
    this.gathered = '';
  }

  /** 달리는 동안 그릴 때마다 불러요. 내 자리를 때맞춰 알려요. */
  report(drive: Drive): void {
    if (!this.race || this.clock < 0) return;
    const now = performance.now();
    if (now - this.sentAt < BEAT * 1000 - 4) return;
    this.sentAt = now;
    this.party!.say({ kind: 'at', row: toRow(toMark(drive, this.clock)) });
  }

  arrive(time: number): void {
    this.isDone = true;
    this.party?.say({ kind: 'end', time });
  }

  /** 지금 몇 등인지와 바로 앞의 친구 */
  stand(drive: Drive): Standing {
    const { clock } = this, times = new Map(this.party?.view?.members.map((m) => [m.id, m.time]));
    const spots = (this.race?.friends ?? []).flatMap((friend) => {
      const at = friend.follower.guess(clock);
      return at ? [{ name: friend.name, ahead: times.get(friend.id) != null ? Infinity : at.s - drive.spot.s }] : [];
    });
    const before = spots.filter((spot) => spot.ahead > 0).sort((a, b) => a.ahead - b.ahead), next = before.find((spot) => spot.ahead < Infinity);
    return { wait: Math.max(0, -clock), place: before.length + 1, count: (this.race?.friends.length ?? 0) + 1, next };
  }

  private enter(): void {
    const name = get<HTMLInputElement>('name').value;
    saveName(name);
    const party = this.party = new Party(this.server!);
    party.onChange = () => this.follow(party);
    party.onGo = (wait, grid) => this.go(party, wait, grid);
    party.onAt = (rows) => { for (const [id, ...row] of rows) this.race?.friends.find((friend) => friend.id === id)?.follower.hear(fromRow(row), this.clock); };
    party.onLost = (why) => this.lose(why);
    if (this.invited) party.join(name, this.invited); else party.open(name, this.code);
    get('partyWhy').textContent = '';
    this.paint();
  }

  private follow(party: Party): void {
    const { view } = party;
    if (!view) return;
    if (location.hash !== buildRoomLink(view.room)) history.replaceState(null, '', buildRoomLink(view.room));
    for (const { id, follower } of this.race?.friends ?? []) if (!view.members.some((member) => member.id === id)) follower.lose();
    if (this.race && !view.isRacing) {
      this.race = null;
      if (!this.isDone) this.hooks.onOver();
    }
    if (!this.race) {
      this.hooks.onRoad(view.code);
      this.gather(view.members, party.you);
    }
    this.paint();
  }

  private gather(members: readonly Member[], you: number): void {
    const others = members.filter((member) => member.id !== you), gathered = JSON.stringify([you, others.map(({ id, name }) => [id, name])]);
    if (gathered === this.gathered) return;
    this.gathered = gathered;
    const friends = others.map(({ id, name }, i) => {
      const follower = new Follower();
      follower.hear({ t: 0, s: LINE.first + LINE.gap * i, lat: i % 2 ? 1.3 : -1.9, turn: 0, along: 0, side: 0, brake: 0 }, 0);
      return { id, name, follower };
    });
    this.hooks.onGather({ friends, clock: () => 0 }, you);
  }

  private go(party: Party, wait: number, grid: readonly number[]): void {
    const names = new Map(party.view!.members.map((member) => [member.id, member.name]));
    const friends = grid.filter((id) => id !== party.you).map((id) => ({ id, name: names.get(id) ?? '손님', follower: new Follower() }));
    this.race = { goAt: performance.now() + wait * 1000, friends };
    this.isDone = false;
    this.hooks.onGo(grid.indexOf(party.you), { friends, clock: () => this.clock });
  }

  private lose(why: Lost): void {
    const wasIn = this.isIn;
    for (const { follower } of this.race?.friends ?? []) follower.lose();
    this.party = this.race = null;
    this.gathered = '';
    // 주소에 없어진 방이 남아 있으면 새로고침할 때마다 다시 들어가려고 해요.
    this.invited = why === 'offline' ? this.invited : null;
    if (wasIn) return this.hooks.onCut();
    get('partyWhy').textContent = WHY[why];
    this.paint();
  }

  private paint(): void {
    const { party } = this, view = party?.view ?? null, isWaiting = party !== null && !view, isHost = party?.isHost ?? false;
    get('enter').hidden = view !== null;
    get('room').hidden = get('partyRoad').parentElement!.hidden = view === null;
    get('leaveRoom').textContent = view ? '방 나가기' : '메뉴로';
    const enter = get('enter').querySelector('button')!;
    enter.textContent = isWaiting ? '들어가는 중' : this.invited ? '들어가기' : '방 만들기';
    enter.disabled = isWaiting;
    if (!view) { get('partyTitle').textContent = this.invited ? '친구가 불렀어요' : '친구와 달리기'; return; }
    const hasRun = view.members.some((member) => member.time !== null), mine = view.members.find((member) => member.id === party!.you);
    const order = [...view.members].sort((a, b) => (a.time ?? Infinity) - (b.time ?? Infinity) || Number(b.isIn) - Number(a.isIn) || a.id - b.id);
    get('partyTitle').textContent = !hasRun ? '친구와 달리기' : mine?.time != null && !view.isRacing ? `${order.indexOf(mine) + 1}등 했어요` : view.isRacing ? '달리는 중이에요' : '모두 끝났어요';
    get('partyRoad').textContent = String(view.code);
    const isAlone = view.members.length === 1;
    const go = get('go'), invite = get('invite');
    go.classList.toggle('go', !isAlone);
    invite.classList.toggle('go', isAlone);
    const primary = isAlone ? invite : go;
    if (primary.previousElementSibling) primary.parentElement!.prepend(primary);
    const list = get('members'), before = new Map<string, number>();
    if (hasRun && !get('party').hidden && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      for (const row of list.querySelectorAll('li')) before.set(row.id, row.offsetTop);
    }
    const rows = order.map((member, i) => buildRow(member, i + 1, order[0].time, member.id === party!.you, member.id === view.host, view.isRacing));
    list.replaceChildren(...rows);
    for (const row of rows) {
      const top = before.get(row.id);
      if (top !== undefined && top !== row.offsetTop) row.animate([{ translate: `0 ${top - row.offsetTop}px` }, {}], { duration: 240, easing: 'ease-out' });
    }
    const host = view.members.find((member) => member.id === view.host)!;
    get('partyWhy').textContent = party!.isAway ? '연결이 끊겨서 다시 잇고 있어요' : view.isRacing ? '모두 도착하면 다시 달려요' : !isHost ? `${host.name} 님이 출발시키면 같이 달려요` : isAlone ? '링크를 보내 친구를 불러요' : hasRun ? '같은 길에서 다시 달려요' : '다 모였으면 출발해요';
    go.textContent = hasRun ? '한 판 더' : '출발';
    go.hidden = get('otherRoad').hidden = !isHost;
    for (const id of ['go', 'otherRoad']) get<HTMLButtonElement>(id).disabled = view.isRacing || party!.isAway;
  }

  private async invite(): Promise<void> {
    const url = location.href.split('#')[0] + buildRoomLink(this.party!.view!.room);
    try {
      if (typeof navigator.share === 'function' && matchMedia('(pointer: coarse)').matches) return await navigator.share({ text: 'Cold Start 같이 달려요.', url });
    } catch (error) { if ((error as Error).name === 'AbortError') return; }
    try {
      await navigator.clipboard.writeText(url);
      this.hooks.toast('방 링크를 복사했어요');
    } catch { this.hooks.toast('복사하지 못했어요. 주소창의 주소를 보내 주세요'); }
  }
}

function buildRow({ id, name, time, isIn, isAway }: Member, place: number, first: number | null, isMe: boolean, isHost: boolean, isRacing: boolean): HTMLLIElement {
  const row = document.createElement('li'), part = (tag: string, className: string, text = '') => Object.assign(document.createElement(tag), { className, textContent: text });
  row.id = `driver-${id}`;
  row.classList.toggle('me', isMe);
  row.classList.toggle('winner', place === 1 && time !== null);
  row.classList.toggle('away', isAway);
  const car = get<HTMLTemplateElement>('sedan').content.cloneNode(true);
  row.style.setProperty('--paint', `#${PAINTS[id].toString(16).padStart(6, '0')}`);
  const about = [isMe ? '나' : '', isHost ? '방장' : ''].filter(Boolean).join(', ');
  const who = part('span', 'who');
  who.append(part('bdi', '', name), part('small', '', about));
  const state = part('span', 'state', time !== null ? formatTime(time) : isAway ? '' : isRacing ? (isIn ? '달리는 중' : '구경 중') : isIn ? '못 닿음' : '');
  if (isAway) state.append(part('small', '', '연결 끊김'));
  else if (time !== null && first !== null) {
    // 화면에 나온 두 기록을 빼도 같은 차이가 나야 해요.
    const gap = (Math.floor(time * 100) - Math.floor(first * 100)) / 100;
    state.append(part('small', '', place === 1 ? '우승' : `+${gap.toFixed(2)}`));
  }
  if (first !== null) row.append(part('b', 'place', time === null ? '' : String(place)));
  row.append(car, who, state);
  return row;
}

/** 이름은 다음에 또 쓰게 이 기기에만 적어 둬요. */
function loadName(): string { try { return localStorage.getItem(NAME) ?? ''; } catch { return ''; } }
function saveName(name: string): void {
  try { localStorage.setItem(NAME, name); } catch (error) { console.warn('이름을 저장하지 못했어요', error); }
}

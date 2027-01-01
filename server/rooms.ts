import { randomBytes, randomInt } from 'node:crypto';
import { COUNTDOWN, HOLD, MOST, ROOM_LENGTH, ROOM_LETTERS, VERSION, type FromGame, type FromServer } from '../src/net/protocol.ts';

/** 방장이 이만큼(ms) 안 돌아오면 남은 사람이 출발시킬 수 있게 넘겨요. */
const HOST_AWAY = 60_000;
/** 첫 사람이 정상에 닿은 뒤 나머지를 기다리는 시간과, 아무도 못 닿아도 판을 끝내는 시간 */
const LAST_CALL = 90_000, LONGEST = 15 * 60_000;
const MOST_ROOMS = 1000;
/** 시계가 맞는지 볼 때 봐주는 늦음(초) */
const LAG = 2;

type Row = Extract<FromGame, { kind: 'at' }>['row'];
type Say = (message: FromServer) => void;
/** hasLeft면 스스로 나간 사람이에요. 그 판을 완주했으면 기록을 견주게 다음 판까지만 남겨 둬요. */
interface Seat { readonly id: number; readonly key: string; readonly name: string; say: Say | null; awayAt: number; hasLeft: boolean; isIn: boolean; time: number | null; row: Row | null }
interface Room { readonly id: string; code: number; host: number; seats: Seat[]; startAt: number | null; firstAt: number; races: number }

/** 연결 하나가 앉은 자리. 아직 안 앉았으면 비어 있어요. */
export interface Guest { say: Say; place: { room: Room; seat: Seat } | null }

/** 방들. 메모리에만 있고 아무것도 저장하지 않아요. now는 ms예요. */
export class Rooms {
  private readonly rooms = new Map<string, Room>();
  get size(): number { return this.rooms.size; }

  hear(guest: Guest, message: FromGame, now: number): void {
    if (message.kind === 'open' || message.kind === 'join' || message.kind === 'back') return this.enter(guest, message, now);
    if (!guest.place) return;
    const { room, seat } = guest.place, isHost = room.host === seat.id;
    if (message.kind === 'leave') this.leave(guest, now);
    else if (message.kind === 'road' && isHost && room.startAt === null) {
      room.code = message.code;
      // 지난 판의 시간은 다른 길의 것이라 지워요.
      for (const each of room.seats) { each.isIn = false; each.time = null; }
      this.remove(room, room.seats.filter((each) => each.hasLeft));
    } else if (message.kind === 'go' && isHost && room.startAt === null) this.go(room, now);
    else if (message.kind === 'at' && seat.isIn && room.startAt !== null) seat.row = message.row;
    else if (message.kind === 'end' && seat.isIn && seat.time === null && room.startAt !== null) {
      // 서버가 잰 시간보다 빠르다고 하는 말은 믿지 않아요.
      const ran = (now - room.startAt) / 1000;
      if (ran < 0) return;
      seat.time = Math.max(message.time, ran - LAG);
      room.firstAt = Math.min(room.firstAt, now);
      this.settle(room);
      this.tell(room);
    }
  }

  /** 연결이 끊겼어요. 자리는 조금 맡아 둬요. */
  drop(guest: Guest, now: number): void {
    if (!guest.place) return;
    const { room, seat } = guest.place;
    guest.place = null;
    // 이미 새 연결로 돌아왔으면 그 자리를 건드리지 않아요.
    if (seat.say !== guest.say) return;
    seat.say = null;
    seat.awayAt = now;
    this.tell(room);
  }

  /** BEAT마다 불러요. 그새 움직인 차의 자리를 나누고, 안 돌아온 사람과 오래된 판을 정리해요. */
  tick(now: number): void {
    for (const room of this.rooms.values()) {
      const rows = room.seats.flatMap((seat) => (seat.row ? [[seat.id, ...seat.row] as [number, ...Row]] : []));
      for (const seat of room.seats) seat.row = null;
      if (rows.length) this.shout(room, { kind: 'at', rows });
      const isRunning = (seat: Seat) => room.startAt !== null && seat.isIn && seat.time === null;
      const lost = room.seats.filter((seat) => !seat.say && now - seat.awayAt > (isRunning(seat) ? HOLD.race : HOLD.room) * 1000);
      const isLate = room.startAt !== null && now > Math.min(room.firstAt + LAST_CALL, room.startAt + LONGEST);
      const host = room.seats.find((seat) => seat.id === room.host)!, next = room.seats.find((seat) => seat.say);
      const isHostGone = !host.say && now - host.awayAt > HOST_AWAY && next !== undefined;
      if (!lost.length && !isLate && !isHostGone) continue;
      if (isLate) room.startAt = null;
      if (isHostGone) room.host = next.id;
      this.remove(room, lost);
    }
  }

  private enter(guest: Guest, message: Extract<FromGame, { kind: 'open' | 'join' | 'back' }>, now: number): void {
    if (message.version !== VERSION) return guest.say({ kind: 'no', why: 'old' });
    this.leave(guest, now);
    if (message.kind === 'open') {
      if (this.rooms.size >= MOST_ROOMS) {
        // 아무도 이어져 있지 않은 방부터 비켜요. 방만 만들고 나가기를 되풀이해도 서버가 막히지 않아요.
        const empty = [...this.rooms.values()].find((each) => each.seats.every((seat) => !seat.say));
        if (!empty) return guest.say({ kind: 'no', why: 'busy' });
        this.rooms.delete(empty.id);
      }
      const room: Room = { id: this.pickId(), code: message.code, host: 0, seats: [], startAt: null, firstAt: Infinity, races: 0 };
      this.rooms.set(room.id, room);
      return this.sit(guest, room, message.name);
    }
    const room = this.rooms.get(message.room);
    if (!room) return guest.say({ kind: 'no', why: 'gone' });
    if (message.kind === 'join') {
      if (room.seats.length >= MOST) {
        // 자리가 없으면 끊긴 채 가장 오래된 사람의 자리를 내줘요. 달리던 사람의 자리는 두고요.
        const [gone] = room.seats.filter((seat) => !seat.say && !(room.startAt !== null && seat.isIn)).sort((a, b) => a.awayAt - b.awayAt);
        if (!gone) return guest.say({ kind: 'no', why: 'full' });
        this.remove(room, [gone]);
      }
      return this.sit(guest, room, message.name);
    }
    const seat = room.seats.find((each) => each.key === message.key && !each.hasLeft);
    if (!seat) return guest.say({ kind: 'no', why: 'gone' });
    seat.say = guest.say;
    guest.place = { room, seat };
    guest.say({ kind: 'seat', you: seat.id, key: seat.key });
    this.tell(room);
  }

  private sit(guest: Guest, room: Room, name: string): void {
    const taken = new Set(room.seats.map((each) => each.id));
    let id = 0;
    while (taken.has(id)) id++;
    const seat: Seat = { id, key: randomBytes(16).toString('base64url'), name, say: guest.say, awayAt: 0, hasLeft: false, isIn: false, time: null, row: null };
    room.seats.push(seat);
    guest.place = { room, seat };
    guest.say({ kind: 'seat', you: id, key: seat.key });
    this.tell(room);
  }

  private leave(guest: Guest, now: number): void {
    if (!guest.place) return;
    const { room, seat } = guest.place;
    guest.place = null;
    if (seat.time === null) return this.remove(room, [seat]);
    Object.assign(seat, { say: null, awayAt: now, hasLeft: true });
    this.remove(room, []);
  }

  private remove(room: Room, gone: readonly Seat[]): void {
    room.seats = room.seats.filter((seat) => !gone.includes(seat));
    if (room.seats.every((seat) => seat.hasLeft)) { this.rooms.delete(room.id); return; }
    if (!room.seats.some((seat) => seat.id === room.host && !seat.hasLeft)) room.host = (room.seats.find((seat) => seat.say) ?? room.seats.find((seat) => !seat.hasLeft)!).id;
    this.settle(room);
    this.tell(room);
  }

  /** 달리던 사람이 모두 끝났으면 판을 끝내요. */
  private settle(room: Room): void {
    if (room.startAt !== null && room.seats.every((seat) => !seat.isIn || seat.time !== null)) room.startAt = null;
  }

  private go(room: Room, now: number): void {
    room.seats = room.seats.filter((seat) => !seat.hasLeft);
    // 연결이 끊긴 사람을 넣으면 아무도 없는 차를 끝까지 기다려요.
    const here = room.seats.filter((seat) => seat.say);
    for (const seat of room.seats) { seat.isIn = here.includes(seat); seat.time = null; seat.row = null; }
    room.startAt = now + COUNTDOWN * 1000;
    room.firstAt = Infinity;
    // 앞줄은 판마다 돌아가며 서요.
    const first = room.races++ % here.length;
    this.shout(room, { kind: 'go', wait: COUNTDOWN, grid: [...here.slice(first), ...here.slice(0, first)].map((seat) => seat.id) });
    this.tell(room);
  }

  private tell(room: Room): void {
    this.shout(room, {
      kind: 'room', room: room.id, code: room.code, host: room.host, isRacing: room.startAt !== null,
      members: room.seats.map(({ id, name, isIn, time, say }) => ({ id, name, isIn, isAway: !say, time })),
    });
  }

  private shout(room: Room, message: FromServer): void { for (const seat of room.seats) seat.say?.(message); }

  private pickId(): string {
    for (;;) {
      const id = Array.from({ length: ROOM_LENGTH }, () => ROOM_LETTERS[randomInt(ROOM_LETTERS.length)]).join('');
      if (!this.rooms.has(id)) return id;
    }
  }
}

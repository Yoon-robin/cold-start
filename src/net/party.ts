import { HOLD, VERSION, type FromGame, type FromServer, type Refusal, type RoomView } from './protocol.ts';

export type Lost = Refusal | 'offline';

/** 방을 쓰는 게임이 만들어질 때 정한 서버 주소. 없으면 같이 달리기를 보여 주지 않아요. */
export function findServer(): string | null {
  const address = (import.meta.env.VITE_PARTY as string | undefined) ?? (import.meta.env.DEV ? 'ws://localhost:5186/party' : '');
  if (!address) return null;
  const url = new URL(address, location.href);
  url.protocol = url.protocol.replace(/^http/, 'ws');
  return url.href;
}

/** 방 하나와 이어진 연결. 잠깐 끊기면 스스로 제자리로 돌아가요. */
export class Party {
  view: RoomView | null = null;
  you = -1;
  /** 끊겨서 다시 잇는 중인지 */
  isAway = false;
  onChange: () => void = () => {};
  onGo: (wait: number, grid: number[]) => void = () => {};
  onAt: (rows: Extract<FromServer, { kind: 'at' }>['rows']) => void = () => {};
  /** 방에 못 들어갔거나 방을 잃었어요. 이 뒤로는 쓸 수 없어요. */
  onLost: (why: Lost) => void = () => {};
  private readonly address: string;
  private socket: WebSocket | null = null;
  private key = '';
  private awayAt = 0;
  private isOver = false;

  constructor(address: string) { this.address = address; }

  open(name: string, code: number): void { this.connect({ kind: 'open', version: VERSION, name, code }); }
  join(name: string, room: string): void { this.connect({ kind: 'join', version: VERSION, name, room }); }
  get isHost(): boolean { return this.view?.host === this.you; }

  say(message: FromGame): void {
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify(message));
  }

  leave(): void {
    this.say({ kind: 'leave' });
    this.isOver = true;
    this.socket?.close();
  }

  private connect(first: FromGame): void {
    const socket = this.socket = new WebSocket(this.address);
    socket.onopen = () => this.say(first);
    socket.onmessage = ({ data }) => { if (!this.isOver) this.hear(JSON.parse(data as string) as FromServer); };
    // 이어지지 않으면 error 다음에 close가 와서, 할 일은 close 한곳에 둬요.
    socket.onclose = () => { if (!this.isOver) this.retry(); };
  }

  private retry(): void {
    const now = performance.now();
    if (!this.key) return this.lose('offline');
    if (!this.isAway) { this.isAway = true; this.awayAt = now; this.onChange(); }
    // 서버가 자리를 맡아 두는 동안만 이어 봐요. 달리는 중이면 그 뒤로는 혼자 달려요.
    const { view, you } = this, isRunning = view?.isRacing && view.members.some((each) => each.id === you && each.isIn && each.time === null);
    if (now - this.awayAt > (isRunning ? HOLD.race : HOLD.room) * 1000) return this.lose('offline');
    setTimeout(() => { if (!this.isOver) this.connect({ kind: 'back', version: VERSION, room: this.view!.room, key: this.key }); }, 700);
  }

  private lose(why: Lost): void {
    this.isOver = true;
    this.socket?.close();
    this.onLost(why);
  }

  private hear(message: FromServer): void {
    if (message.kind === 'seat') { this.you = message.you; this.key = message.key; this.isAway = false; }
    else if (message.kind === 'room') { this.view = message; this.onChange(); }
    else if (message.kind === 'go') this.onGo(message.wait, message.grid);
    else if (message.kind === 'at') this.onAt(message.rows);
    else if (message.kind === 'no') this.lose(message.why);
  }
}

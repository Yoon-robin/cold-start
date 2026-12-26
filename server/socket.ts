import { createHash } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';

// 브라우저의 WebSocket과 이야기하는 데 필요한 만큼만 있어요(RFC 6455): 나뉘지 않은 짧은 글, 닫기, 핑.
const MAGIC = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const TEXT = 1, CLOSE = 8, PING = 9, PONG = 10;
/** 게임이 보내는 말은 다 이보다 짧아요(바이트). */
const LONGEST = 1024;
/** 받는 쪽이 느려 이만큼(바이트) 밀리면 끊어요. 다시 붙으면 지금 모습부터 받아요. */
const MOST_WAITING = 256 * 1024;

function frame(code: number, body: Buffer): Buffer {
  if (body.length > 0xffff) throw new Error(`한 번에 보내기에 너무 길어요: ${body.length}바이트`);
  const head = body.length < 126 ? Buffer.from([0x80 | code, body.length]) : Buffer.from([0x80 | code, 126, body.length >> 8, body.length & 0xff]);
  return Buffer.concat([head, body]);
}

/** 브라우저와 이어진 연결 하나 */
export class Link {
  onText: (text: string) => void = () => {};
  onClose: () => void = () => {};
  private readonly socket: Duplex;
  private waiting: Buffer = Buffer.alloc(0);
  private isOpen = true;
  /** 마지막 핑 뒤로 무엇이든 받았는지 */
  private isAlive = true;

  constructor(socket: Duplex, early: Buffer) {
    this.socket = socket;
    socket.on('data', (data: Buffer) => this.read(data));
    socket.on('close', () => { this.isOpen = false; this.onClose(); });
    // 끊긴 연결에 쓰면 나는 오류예요. 바로 뒤에 close가 와서 거기서 정리해요.
    socket.on('error', () => socket.destroy());
    if (early.length) queueMicrotask(() => this.read(early));
  }

  send(text: string): void {
    if (this.isOpen) this.write(TEXT, Buffer.from(text));
  }

  /** 때마다 불러서, 지난번 뒤로 아무 답이 없으면 끊어요. */
  probe(): void {
    if (!this.isOpen) return;
    if (!this.isAlive) { this.socket.destroy(); return; }
    this.isAlive = false;
    this.write(PING, Buffer.alloc(0));
  }

  close(code: number): void {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.socket.end(frame(CLOSE, Buffer.from([code >> 8, code & 0xff])));
    // 상대가 닫기에 답하지 않아도 연결을 붙들고 있지 않아요.
    setTimeout(() => this.socket.destroy(), 2000).unref();
  }

  private write(code: number, body: Buffer): void {
    if (this.socket.writableLength > MOST_WAITING) { this.socket.destroy(); return; }
    this.socket.write(frame(code, body));
  }

  private read(data: Buffer): void {
    this.isAlive = true;
    this.waiting = this.waiting.length ? Buffer.concat([this.waiting, data]) : data;
    while (this.isOpen && this.waiting.length >= 2) {
      const [first, second] = this.waiting, isLong = (second & 0x7f) === 126;
      // 나뉜 글, 가리지 않은 글, 64 KB가 넘는 글은 우리 게임이 보내지 않아요.
      if (!(first & 0x80) || first & 0x70 || !(second & 0x80)) return this.close(1002);
      if ((second & 0x7f) === 127) return this.close(1009);
      const at = isLong ? 4 : 2;
      if (this.waiting.length < at) return;
      const length = isLong ? this.waiting.readUInt16BE(2) : second & 0x7f, end = at + 4 + length;
      if (length > LONGEST) return this.close(1009);
      if (this.waiting.length < end) return;
      const mask = this.waiting.subarray(at, at + 4), body = Buffer.from(this.waiting.subarray(at + 4, end)).map((byte, i) => byte ^ mask[i & 3]) as Buffer;
      this.waiting = this.waiting.subarray(end);
      const code = first & 0x0f;
      if (code === TEXT) this.onText(body.toString());
      else if (code === PING) this.write(PONG, body);
      else if (code === CLOSE) return this.close(1000);
      else if (code !== PONG) return this.close(1003);
    }
  }
}

/** HTTP 연결을 WebSocket으로 바꿔요. 맞지 않는 청이면 거절하고 null이에요. */
export function accept(request: IncomingMessage, socket: Duplex, early: Buffer): Link | null {
  const key = request.headers['sec-websocket-key'];
  if (request.headers.upgrade?.toLowerCase() !== 'websocket' || request.headers['sec-websocket-version'] !== '13' || !key) { refuse(socket, '400 Bad Request'); return null; }
  socket.write(['HTTP/1.1 101 Switching Protocols', 'Upgrade: websocket', 'Connection: Upgrade', `Sec-WebSocket-Accept: ${createHash('sha1').update(key + MAGIC).digest('base64')}`, '', ''].join('\r\n'));
  return new Link(socket, early);
}

export function refuse(socket: Duplex, status: string): void {
  socket.on('error', () => socket.destroy());
  socket.end(`HTTP/1.1 ${status}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
}

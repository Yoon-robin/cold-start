import { createHash } from 'node:crypto';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { Socket } from 'node:net';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { BEAT, parseFromGame, type FromServer } from '../src/net/protocol.ts';
import { Rooms, type Guest } from './rooms.ts';
import { accept, refuse, type Link } from './socket.ts';

/** page는 게임 파일(dist/index.html), files는 그 옆에 놓인 그림, 소리, 나무 모양, 앱 정보(경로와 내용), origins는 이 서버의 방을 써도 되는 게임 주소, isProxied는 Cloudflare 터널 뒤에 있는지예요. */
export interface Options { page: Buffer | null; files?: ReadonlyMap<string, Buffer>; origins: ReadonlySet<string>; isProxied: boolean }

const MOST_LINKS = 400;
/** 한 집이나 PC방에서 여럿이 들어와도 되는 만큼 */
const MOST_FROM_ONE = 20;
/** 1초에 받는 말. 자리는 15번, 나머지는 가끔이에요. */
const MOST_WORDS = 40;
const PROBE = 25_000;
/** 게임은 파일 하나예요. 옆에 놓인 사진, 아이콘, 녹음한 소리, 나무 말고는 가져오는 것이 없고 방에만 이어져요. */
const POLICY = "default-src 'none'; script-src 'unsafe-inline' blob: data:; style-src 'unsafe-inline'; img-src 'self' data: blob:; font-src data:; media-src blob:; connect-src 'self' data: blob:; worker-src blob: data:; manifest-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

const TYPES: Record<string, string> = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp', mp3: 'audio/mpeg', bin: 'application/octet-stream', txt: 'text/plain; charset=utf-8', webmanifest: 'application/manifest+json' };
const typeOf = (name: string): string | undefined => TYPES[name.split('.').at(-1)!];

/** 게임 파일(page) 옆에 놓인 그림, 소리, 나무 모양, 앱 정보를 읽어요. */
export function loadBeside(page: string): Map<string, Buffer> {
  const folder = dirname(page);
  return new Map(readdirSync(folder).filter(typeOf).map((name) => [`/${name}`, readFileSync(join(folder, name))]));
}

/** URL로 풀면 `//` 같은 엉뚱한 주소에서 오류가 나요. */
const pathOf = (request: IncomingMessage) => (request.url ?? '/').split('?')[0];

/** 게임을 보여 주고, /party에서 방을 여는 서버 */
export function createGameServer({ page, files, origins, isProxied }: Options): Server {
  const rooms = new Rooms(), links = new Map<Link, string>();
  const tag = page && `"${createHash('sha256').update(page).digest('base64url').slice(0, 22)}"`;

  const server = createServer((request, response) => {
    const path = pathOf(request);
    if (request.method !== 'GET' && request.method !== 'HEAD') { response.writeHead(405, { Allow: 'GET, HEAD' }).end(); return; }
    if (path === '/healthz') { response.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(JSON.stringify({ rooms: rooms.size, links: links.size })); return; }
    const file = files?.get(path);
    if (file) {
      response.writeHead(200, { 'Content-Type': typeOf(path)!, 'Content-Length': file.length, 'Cache-Control': 'public, max-age=86400', 'X-Content-Type-Options': 'nosniff' });
      response.end(request.method === 'HEAD' ? undefined : file);
      return;
    }
    if (path !== '/' || !page) { response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('페이지를 찾을 수 없어요'); return; }
    const headers = { 'Cache-Control': 'no-cache', ETag: tag!, 'Content-Security-Policy': POLICY, 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'strict-origin-when-cross-origin' };
    if (request.headers['if-none-match']?.replace(/^W\//, '') === tag) { response.writeHead(304, headers).end(); return; }
    response.writeHead(200, { ...headers, 'Content-Type': 'text/html; charset=utf-8', 'Content-Length': page.length });
    response.end(request.method === 'HEAD' ? undefined : page);
  });

  const addressOf = (request: IncomingMessage) => (isProxied && String(request.headers['cf-connecting-ip'] ?? '')) || request.socket.remoteAddress || '-';

  server.on('upgrade', (request, socket, early) => {
    if (pathOf(request) !== '/party') return refuse(socket, '404 Not Found');
    if (!origins.has(request.headers.origin ?? '')) return refuse(socket, '403 Forbidden');
    const from = addressOf(request);
    if (links.size >= MOST_LINKS || [...links.values()].filter((each) => each === from).length >= MOST_FROM_ONE) return refuse(socket, '503 Service Unavailable');
    // 자리는 짧은 말을 자주 보내서, 모았다 보내면 늦어져요.
    (socket as Socket).setNoDelay(true);
    const link = accept(request, socket, early);
    if (!link) return;
    links.set(link, from);
    const guest: Guest = { say: (message) => link.send(serialize(message)), place: null };
    let second = 0, words = 0;
    link.onText = (text) => {
      const now = Math.floor(Date.now() / 1000);
      if (now !== second) { second = now; words = 0; }
      if (++words > MOST_WORDS) return link.close(1008);
      const message = parseFromGame(text);
      if (!message) return link.close(1007);
      rooms.hear(guest, message, Date.now());
    };
    link.onClose = () => { links.delete(link); rooms.drop(guest, Date.now()); };
  });

  // 한 방의 모두에게 같은 말을 보내니, 글로는 한 번만 바꿔요.
  let last: FromServer | null = null, lastText = '';
  const serialize = (message: FromServer) => { if (message !== last) { last = message; lastText = JSON.stringify(message); } return lastText; };

  const beat = setInterval(() => rooms.tick(Date.now()), BEAT * 1000);
  const probe = setInterval(() => { for (const link of links.keys()) link.probe(); }, PROBE);
  server.on('close', () => { clearInterval(beat); clearInterval(probe); });
  // 켜고 끌 때 열려 있는 방이 서버를 붙들지 않게 해요.
  const close = server.close.bind(server);
  server.close = (done) => { for (const link of links.keys()) link.close(1001); return close(done); };
  return server;
}

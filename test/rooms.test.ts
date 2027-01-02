import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { connect } from 'node:net';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { test, type TestContext } from 'node:test';
import { cleanName, COUNTDOWN, MOST, parseFromGame, VERSION, type FromGame, type FromServer } from '../src/net/protocol.ts';
import { Rooms, type Guest } from '../server/rooms.ts';
import { createGameServer, loadBeside } from '../server/serve.ts';

/** 서버 없이 방에 앉는 사람. 들은 말이 heard에 쌓여요. */
function createGuest(rooms: Rooms) {
  const heard: FromServer[] = [], guest: Guest = { say: (message) => heard.push(message), place: null };
  const last = <K extends FromServer['kind']>(kind: K) => heard.findLast((m) => m.kind === kind) as Extract<FromServer, { kind: K }> | undefined;
  return { guest, heard, last, say: (message: FromGame, now = 0) => rooms.hear(guest, message, now) };
}
const open = (rooms: Rooms) => { const host = createGuest(rooms); host.say({ kind: 'open', version: VERSION, name: '하나', code: 42 }); return { host, room: host.last('room')!.room }; };
const join = (rooms: Rooms, room: string, name = '둘') => { const guest = createGuest(rooms); guest.say({ kind: 'join', version: VERSION, name, room }); return guest; };
const START_AT = COUNTDOWN * 1000;
const at = (s: number): FromGame => ({ kind: 'at', row: [1, s, 0, 0, 10, 0, 0] });

test('링크로 온 사람이 같은 방에 앉고, 방장만 길을 고르고 출발시킨다', () => {
  const rooms = new Rooms(), { host, room } = open(rooms), friend = join(rooms, room);
  assert.deepEqual(friend.last('room')!.members.map((m) => m.name), ['하나', '둘']);
  assert.equal(friend.last('room')!.code, 42);
  friend.say({ kind: 'road', code: 7 });
  friend.say({ kind: 'go' });
  assert.equal(host.last('room')!.code, 42);
  assert.equal(host.last('go'), undefined);
  host.say({ kind: 'road', code: 7 });
  host.say({ kind: 'go' });
  assert.equal(friend.last('room')!.code, 7);
  assert.deepEqual(friend.last('go'), { kind: 'go', wait: COUNTDOWN, grid: [0, 1] });
  assert.equal(friend.last('room')!.isRacing, true);
});

test('자리는 다음 박자에 한 번만 나눠 주고, 달리지 않는 사람의 자리는 안 받는다', () => {
  const rooms = new Rooms(), { host, room } = open(rooms), friend = join(rooms, room);
  host.say({ kind: 'go' });
  const late = join(rooms, room, '늦은이');
  host.say(at(10), 5000); host.say(at(12), 5000); late.say(at(99), 5000);
  rooms.tick(5000); rooms.tick(5060);
  assert.deepEqual(friend.heard.filter((m) => m.kind === 'at'), [{ kind: 'at', rows: [[0, 1, 12, 0, 0, 10, 0, 0]] }]);
});

test('모두 닿으면 판이 끝나고, 서버가 잰 것보다 빠른 시간은 믿지 않는다', () => {
  const rooms = new Rooms(), { host, room } = open(rooms), friend = join(rooms, room);
  host.say({ kind: 'go' });
  host.say({ kind: 'end', time: 5 }, START_AT + 160_000);
  assert.equal(host.last('room')!.isRacing, true);
  assert.equal(host.last('room')!.members[0].time, 158);
  friend.say({ kind: 'end', time: 170.5 }, START_AT + 170_600);
  assert.equal(host.last('room')!.isRacing, false);
  assert.equal(host.last('room')!.members[1].time, 170.5);
  // 두 번째로 말해도 바뀌지 않아요.
  friend.say({ kind: 'end', time: 1000 }, START_AT + 171_000);
  assert.equal(host.last('room')!.members[1].time, 170.5);
});

test('첫 사람이 닿고 한참 지나면 안 온 사람을 기다리지 않는다', () => {
  const rooms = new Rooms(), { host, room } = open(rooms);
  join(rooms, room);
  host.say({ kind: 'go' });
  host.say({ kind: 'end', time: 160 }, START_AT + 160_000);
  rooms.tick(START_AT + 240_000);
  assert.equal(host.last('room')!.isRacing, true);
  rooms.tick(START_AT + 251_000);
  assert.equal(host.last('room')!.isRacing, false);
});

test('끊긴 사람은 열쇠로 제자리에 돌아오고, 오래 안 오면 자리가 비고 방장이 넘어간다', () => {
  const rooms = new Rooms(), { host, room } = open(rooms), friend = join(rooms, room), key = host.last('seat')!.key;
  rooms.drop(host.guest, 1000);
  assert.equal(friend.last('room')!.members[0].isAway, true);
  const again = createGuest(rooms);
  again.say({ kind: 'back', version: VERSION, room, key }, 5000);
  assert.equal(again.last('seat')!.you, 0);
  // 늦게 닫힌 옛 연결이 새 연결을 밀어내지 않아요.
  rooms.drop(host.guest, 6000);
  assert.equal(friend.last('room')!.members[0].isAway, false);
  rooms.drop(again.guest, 10_000);
  // 메신저로 링크를 보내고 오는 동안에는 자리도 방장도 그대로예요.
  rooms.tick(65_000);
  assert.equal(friend.last('room')!.host, 0);
  rooms.tick(71_000);
  assert.deepEqual([friend.last('room')!.host, friend.last('room')!.members.length], [1, 2]);
  rooms.tick(311_000);
  assert.deepEqual(friend.last('room')!.members.map((m) => m.id), [1]);
  assert.equal(friend.last('room')!.host, 1);
  friend.say({ kind: 'leave' });
  assert.equal(rooms.size, 0);
});

test('달리다 끊긴 사람은 20초만 기다리고, 꽉 찬 방에서는 끊긴 사람의 자리를 내준다', () => {
  const rooms = new Rooms(), { host, room } = open(rooms), friend = join(rooms, room);
  host.say({ kind: 'go' });
  rooms.drop(friend.guest, START_AT);
  rooms.tick(START_AT + 19_000);
  assert.equal(host.last('room')!.members.length, 2);
  rooms.tick(START_AT + 21_000);
  assert.deepEqual([host.last('room')!.members.length, host.last('room')!.isRacing], [1, true]);
  host.say({ kind: 'end', time: 160 }, START_AT + 160_000);
  const others = Array.from({ length: MOST - 1 }, () => join(rooms, room));
  rooms.drop(others[3].guest, START_AT + 170_000);
  const late = join(rooms, room, '늦은이');
  assert.equal(late.last('room')!.members.length, MOST);
  assert.equal(late.last('no'), undefined);
});

test('먼저 완주한 사람이 나가도 그 판의 기록은 남고, 다음 판부터 빠진다', () => {
  const rooms = new Rooms(), { host, room } = open(rooms), friend = join(rooms, room), third = join(rooms, room, '셋');
  host.say({ kind: 'go' });
  host.say({ kind: 'end', time: 150 }, START_AT + 150_000);
  host.say({ kind: 'leave' }, START_AT + 152_000);
  const seen = () => friend.last('room')!;
  // 방장은 바로 넘어가고, 1등의 시간은 그대로예요.
  assert.deepEqual([seen().host, seen().isRacing, seen().members.map((m) => [m.id, m.time, m.isAway])], [1, true, [[0, 150, true], [1, null, false], [2, null, false]]]);
  friend.say({ kind: 'end', time: 160 }, START_AT + 160_000);
  third.say({ kind: 'end', time: 170 }, START_AT + 170_000);
  assert.deepEqual([seen().isRacing, seen().members[0].time], [false, 150]);
  friend.say({ kind: 'go' }, START_AT + 180_000);
  assert.deepEqual(seen().members.map((m) => m.id), [1, 2]);
  // 완주하지 않고 나간 사람은 바로 빠지고, 마지막 사람까지 나가면 방도 사라져요.
  third.say({ kind: 'leave' }, START_AT + 190_000);
  assert.deepEqual(seen().members.map((m) => m.id), [1]);
  friend.say({ kind: 'end', time: 200 }, START_AT + 400_000);
  friend.say({ kind: 'leave' }, START_AT + 401_000);
  assert.equal(rooms.size, 0);
});

test('방이 다 차면 아무도 없는 방부터 비켜서 새 방을 만든다', () => {
  const rooms = new Rooms(), first = open(rooms);
  for (let i = 1; i < 1000; i++) open(rooms);
  const late = createGuest(rooms);
  late.say({ kind: 'open', version: VERSION, name: 'x', code: 1 });
  assert.deepEqual(late.last('no'), { kind: 'no', why: 'busy' });
  rooms.drop(first.host.guest, 0);
  late.say({ kind: 'open', version: VERSION, name: 'x', code: 1 });
  assert.equal(late.last('room')!.code, 1);
  assert.equal(rooms.size, 1000);
});

test('옛 게임, 없는 방, 꽉 찬 방은 까닭을 말하고 돌려보낸다', () => {
  const rooms = new Rooms(), { room } = open(rooms), guest = createGuest(rooms);
  guest.say({ kind: 'join', version: VERSION - 1, name: 'x', room });
  assert.deepEqual(guest.last('no'), { kind: 'no', why: 'old' });
  guest.say({ kind: 'join', version: VERSION, name: 'x', room: 'ZZZZZ' });
  assert.deepEqual(guest.last('no'), { kind: 'no', why: 'gone' });
  for (let i = 1; i < MOST; i++) join(rooms, room);
  guest.say({ kind: 'join', version: VERSION, name: 'x', room });
  assert.deepEqual(guest.last('no'), { kind: 'no', why: 'full' });
});

test('모르는 모양의 말은 읽지 않고, 이름은 안전하게 다듬는다', () => {
  for (const text of ['', '{', 'null', '[]', '{"kind":"at","row":[1,2,3]}', '{"kind":"at","row":[1,1e9,0,0,0,0,0]}', '{"kind":"at","row":[1,null,0,0,0,0,0]}', '{"kind":"road","code":1.5}', '{"kind":"road","code":"7"}', '{"kind":"end","time":-1}', `{"kind":"join","version":${VERSION},"name":"x","room":"<b>"}`, '{"kind":"toString"}']) assert.equal(parseFromGame(text), null, text);
  assert.equal(cleanName('  로\n빈 \u202E ‮ '), '로 빈');
  assert.equal(cleanName('\u200b\u0000'), '손님');
  assert.equal([...cleanName('🚗'.repeat(30))].length, 10);
});

const GAME = 'http://game.test';
async function listen(t: TestContext, files: ReadonlyMap<string, Buffer> = new Map([['/cover.jpg', Buffer.from('그림')]])) {
  const server = createGameServer({ page: Buffer.from('<!doctype html>눈길'), files, origins: new Set([GAME]), isProxied: false });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise<void>((done) => { server.close(() => done()); server.closeAllConnections(); }));
  return (server.address() as AddressInfo).port;
}
/** 진짜 WebSocket 연결로 듣고 말해요. */
async function dial(port: number) {
  const socket = new WebSocket(`ws://127.0.0.1:${port}/party`, { headers: { Origin: GAME } } as unknown as string[]);
  const heard: FromServer[] = [], ears = new Set<() => void>();
  socket.onmessage = ({ data }) => { heard.push(JSON.parse(data as string) as FromServer); for (const ear of ears) ear(); };
  await once(socket, 'open');
  const hear = async <K extends FromServer['kind']>(kind: K) => {
    for (;;) {
      const i = heard.findIndex((m) => m.kind === kind);
      if (i >= 0) return heard.splice(0, i + 1).at(-1) as Extract<FromServer, { kind: K }>;
      await new Promise<void>((done) => { const ear = () => { ears.delete(ear); done(); }; ears.add(ear); });
    }
  };
  return { socket, hear, say: (message: FromGame) => socket.send(JSON.stringify(message)) };
}

test('게임 옆의 그림은 종류를 알려 주며 보내고, 적어 두지 않은 파일은 안 보낸다', async (t) => {
  const at = `http://127.0.0.1:${await listen(t)}`, cover = await fetch(`${at}/cover.jpg?v=1`);
  assert.deepEqual([cover.status, cover.headers.get('content-type'), await cover.text()], [200, 'image/jpeg', '그림']);
  assert.equal(await (await fetch(`${at}/cover.jpg`, { method: 'HEAD' })).text(), '');
  for (const path of ['/package.json', '/../package.json', '/cover.jpg/', '/constructor']) assert.equal((await fetch(at + path)).status, 404, path);
});

test('게임 화면이 부르는 그림을 서버가 모두 내준다', () => {
  const page = 'index.html', called = [...readFileSync(page, 'utf8').matchAll(/(?:src|srcset|href)="(\/[\w-]+\.(?!ts")\w+)"/g)].map(([, path]) => path), files = loadBeside('public/index.html');
  assert.ok(called.includes('/night.webp'), '여는 화면의 사진이 없어요');
  assert.ok(files.has('/three-LICENSE.txt'), 'three.js의 라이선스를 못 봐요');
  assert.deepEqual(called.filter((path) => !files.has(path)), []);
});

test('메뉴 타일마다 사진이 있고, 서버가 내주며, 넷을 합쳐 100KB를 넘지 않는다', () => {
  const tiles = [...readFileSync('index.html', 'utf8').matchAll(/<button class="way[^>]*>\s*(?:<img [^>]*data-src="\.\/([\w-]+\.webp)">)?/g)].map(([, name]) => name), files = loadBeside('public/index.html');
  assert.equal(new Set(tiles).size, 4, tiles.join());
  for (const name of tiles) assert.ok(files.has(`/${name}`), `${name} 사진이 없어요`);
  assert.ok(tiles.reduce((sum, name) => sum + readFileSync(`public/${name}`).length, 0) < 100_000);
});

test('게임이 따로 받는 소리와 나무, 관중, 바위를 서버가 내주고, 적어 둔 표가 그 파일의 것이다', async (t) => {
  const files = loadBeside('public/index.html'), at = `http://127.0.0.1:${await listen(t, files)}`;
  for (const [table, kinds] of [['src/audio/takes.json', { 'sounds.mp3': 'audio/mpeg' }], ['src/view/trees.json', { 'trees.webp': 'image/webp', 'trees.bin': 'application/octet-stream' }], ['src/view/people.json', { 'people.webp': 'image/webp', 'people.bin': 'application/octet-stream' }], ['src/view/rocks.json', { 'rocks.webp': 'image/webp', 'rocks.bin': 'application/octet-stream' }]] as const) {
    const { tag } = JSON.parse(readFileSync(table, 'utf8')) as { tag: string }, hash = createHash('sha256');
    for (const [name, kind] of Object.entries(kinds)) {
      const data = readFileSync(`public/${name}`), reply = await fetch(`${at}/${name}?v=${tag}`);
      hash.update(data);
      assert.deepEqual([reply.status, reply.headers.get('content-type'), (await reply.arrayBuffer()).byteLength], [200, kind, data.length], name);
    }
    assert.equal(hash.digest('hex').slice(0, 8), tag, table);
  }
});

test('진짜 연결 둘이 방에서 만나 자리를 주고받는다', async (t) => {
  const port = await listen(t), a = await dial(port), b = await dial(port);
  a.say({ kind: 'open', version: VERSION, name: '하나', code: 42 });
  const { room } = await a.hear('room');
  // 126바이트가 넘는 글도 길이를 달리 적어 보내고 받아요.
  b.say({ kind: 'join', version: VERSION, name: '🚗'.repeat(60), room });
  assert.equal((await b.hear('room')).members.length, 2);
  a.say({ kind: 'go' });
  await b.hear('go');
  a.say(at(12.5));
  assert.deepEqual((await b.hear('at')).rows, [[0, 1, 12.5, 0, 0, 10, 0, 0]]);
  b.socket.close();
  await once(b.socket, 'close');
  await a.hear('room');
  a.socket.send('엉뚱한 말');
  assert.equal(((await once(a.socket, 'close')) as [CloseEvent])[0].code, 1007);
});

test('다른 사이트에서 온 연결은 거절하고, 게임 파일은 바깥 것을 못 부르게 내보낸다', async (t) => {
  const port = await listen(t);
  const raw = async (lines: string[]) => { const socket = connect(port, '127.0.0.1'); socket.write([...lines, '', ''].join('\r\n')); const [data] = (await once(socket, 'data')) as [Buffer]; socket.destroy(); return data.toString(); };
  const shake = (origin: string, path = '/party') => raw([`GET ${path} HTTP/1.1`, 'Host: x', 'Upgrade: websocket', 'Connection: Upgrade', 'Sec-WebSocket-Version: 13', 'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==', `Origin: ${origin}`]);
  assert.match(await shake('https://evil.test'), /^HTTP\/1\.1 403/);
  assert.match(await shake(GAME, '/else'), /^HTTP\/1\.1 404/);
  // 엉뚱한 주소 하나에 서버가 꺼지면 달리던 방이 다 사라져요.
  assert.match(await shake(GAME, '//'), /^HTTP\/1\.1 404/);
  assert.match(await raw(['GET // HTTP/1.1', 'Host: x']), /^HTTP\/1\.1 404/);
  // RFC 6455의 보기와 같은 답이에요.
  assert.match(await shake(GAME), /Sec-WebSocket-Accept: s3pPLMBiTxaQ9kYGzzhZRbK\+xOo=/);
  const page = await fetch(`http://127.0.0.1:${port}/`);
  assert.equal(await page.text(), '<!doctype html>눈길');
  assert.match(page.headers.get('content-security-policy')!, /default-src 'none'.*frame-ancestors 'none'/);
  assert.equal((await fetch(`http://127.0.0.1:${port}/`, { headers: { 'If-None-Match': page.headers.get('etag')! } })).status, 304);
  assert.equal((await fetch(`http://127.0.0.1:${port}/server/main.ts`)).status, 404);
});

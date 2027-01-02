// 올라간 사이트를 봐요: 파일이 방금 묶은 것과 같은지, 방 서버가 도는지, 브라우저 둘이 한 방에서 달리는지. 음소거, 1분 반쯤
//   URL=https://주소 node tools/live.mjs [이름]      PC가 바쁘면 QUALITY=low
// 올린 게임에는 rally 도구가 없어서, 화면의 글과 방 서버와 주고받은 말을 봐요.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { sleep, visit } from './browser.mjs';
const name = process.argv[2] ?? 'live', wrong = [];
const check = (what, isRight, seen = '') => { console.log(isRight ? 'O' : 'X', what, seen); if (!isRight) wrong.push(what); };
mkdirSync('shots', { recursive: true });
const site = process.env.URL, built = 'dist-site/dist/index.html';
if (!site) throw new Error('URL=https://주소를 주세요');
if (!existsSync(built)) console.log('- 묶은 파일(dist-site)이 없어 사이트와 견주지 못했어요. tools/ship.sh가 만들어요');
else check('사이트의 파일이 방금 묶은 것과 같다', Buffer.from(await (await fetch(site, { cache: 'no-store' })).arrayBuffer()).equals(readFileSync(built)));
if (existsSync(built)) for (const [, path] of readFileSync(built, 'utf8').matchAll(/(?:src|srcset|href)="(?:\.?\/)?([\w-]+\.(?:webp|png|jpg|webmanifest)(?:\?v=\w+)?)"/g)) {
  // 내용을 안 읽으면 연결이 열린 채로 남아서, 다 보고도 도구가 안 꺼져요. 캐시가 옛 사진을 내주기도 해서 내용까지 견줘요.
  const reply = await fetch(new URL(path, site), { cache: 'no-store' });
  check(`${path}가 내 것과 같다`, Buffer.from(await reply.arrayBuffer()).equals(readFileSync(`public/${path.split('?')[0]}`)), `${reply.status} ${reply.headers.get('content-type')}`);
}
// 게임이 따로 받는 파일. 못 받으면 계산한 엔진 소리와 잎 진 나무, 코드로 그린 관중과 바위로 조용히 넘어가서 화면만 봐서는 몰라요.
for (const [what, file, list] of [['녹음한 소리가', 'sounds.mp3', 'src/audio/takes.json'], ['나무 그림이', 'trees.webp', 'src/view/trees.json'], ['나무 모양이', 'trees.bin', 'src/view/trees.json'], ['관중 그림이', 'people.webp', 'src/view/people.json'], ['관중 모양이', 'people.bin', 'src/view/people.json'], ['바위 그림이', 'rocks.webp', 'src/view/rocks.json'], ['바위 모양이', 'rocks.bin', 'src/view/rocks.json']]) {
  const { tag } = JSON.parse(readFileSync(list, 'utf8')), reply = await fetch(new URL(`${file}?v=${tag}`, site), { cache: 'no-store' });
  check(`${what} 내 것과 같다`, Buffer.from(await reply.arrayBuffer()).equals(readFileSync(`public/${file}`)), `${reply.status} ${reply.headers.get('content-type')}`);
}
check('방 서버가 돈다', !spawnSync(process.execPath, [fileURLToPath(new URL('rooms.mjs', import.meta.url)), site], { stdio: 'inherit' }).status);
const gates = new Map();
const gate = (key) => { if (!gates.has(key)) { let open; const wait = new Promise((d) => { open = d; }); gates.set(key, { open, wait }); } return gates.get(key); };
const until = async (run, e, what, limit = 20_000) => { for (const end = Date.now() + limit; Date.now() < end; await sleep(60)) { const v = await run(e).catch(() => false); if (v) return v; } throw new Error(`${what}을(를) 못 봤어요`); };
const enter = (who) => `(() => { document.getElementById('name').value = ${JSON.stringify(who)}; document.querySelector('#enter button').click(); })()`;
const isShown = (id) => `!document.getElementById('${id}').hidden`, two = `document.querySelectorAll('#members li').length === 2`;
async function play({ call, run, capture, errors, on }, me, size) {
  const shoot = async (tag) => writeFileSync(`shots/${name}-${size}-${tag}.jpg`, Buffer.from(await capture(), 'base64'));
  const isHost = me === '로빈', got = [], sent = [];
  let address = '';
  on('Network.webSocketCreated', (p) => { address = p.url; });
  on('Network.webSocketFrameReceived', (p) => { try { got.push({ at: Date.now(), ...JSON.parse(p.response.payloadData) }); } catch {} });
  on('Network.webSocketFrameSent', (p) => { try { sent.push(JSON.parse(p.response.payloadData)); } catch {} });
  await call('Network.enable');
  if (isHost) { await shoot('menu'); await run(`document.getElementById('openParty').click()`); await sleep(500); await run(enter(me)); gate('room').open(await until(run, `/^#room-/.test(location.hash) && location.hash`, '방 링크')); }
  else { await run(`location.hash = '${await gate('room').wait}'`); await until(run, isShown('party'), '초대 화면'); await sleep(500); await run(enter(me)); }
  await until(run, two, '두 사람'); await sleep(400); await shoot('lobby');
  check(`${me}: 방 서버에 이어졌다`, address.startsWith('wss://'), address);
  gate(`in-${me}`).open(); await Promise.all([gate('in-로빈').wait, gate('in-민지').wait]);
  if (isHost) await run(`document.getElementById('go').click()`);
  await until(run, isShown('hud'), '주행 화면');
  await sleep(isHost ? 4300 : 5000);
  await call('Input.dispatchKeyEvent', { type: 'keyDown', code: 'KeyW', key: 'w', windowsVirtualKeyCode: 87 });
  await sleep(6000); await shoot('run');
  const mine = sent.filter((m) => m.kind === 'at').at(-1)?.row, rows = got.filter((m) => m.kind === 'at'), friend = rows.at(-1)?.rows;
  check(`${me}: 내 차가 나아가고 자리를 알린다`, mine?.[1] > 5, `${mine?.[1]}m`);
  check(`${me}: 친구의 자리가 온다`, friend?.some((r) => r[2] > 5), JSON.stringify(friend));
  const gaps = rows.slice(1).map((r, i) => r.at - rows[i].at).sort((a, b) => a - b);
  console.log(me, '자리 소식', rows.length, '번, 간격 가운데', gaps[gaps.length >> 1], 'ms, 95%', gaps[Math.floor(gaps.length * .95)], 'ms, 순위 글:', await run(`document.getElementById('rank').innerText`));
  await call('Input.dispatchKeyEvent', { type: 'keyUp', code: 'KeyW', key: 'w', windowsVirtualKeyCode: 87 });
  gate(`ran-${me}`).open(); await Promise.all([gate('ran-로빈').wait, gate('ran-민지').wait]);
  if (isHost) { const from = Date.now(), isAlone = () => got.filter((m) => m.kind === 'room').at(-1)?.members.filter((m) => !m.isAway).length === 1; while (!isAlone() && Date.now() - from < 15000) await sleep(100); check('친구가 나가면 방에 혼자 남는다', isAlone(), `${Date.now() - from} ms`); }
  check(`${me}: 페이지 오류가 없다`, !errors.length, errors.join('\n'));
  // 친구는 탭을 닫고 나가요.
  if (!isHost) await call('Page.navigate', { url: 'about:blank' });
}
const { QUALITY: quality } = process.env; // PC가 바쁘면 QUALITY=low로 가볍게 그려요. 보는 항목은 같아요.
await Promise.all([visit({ size: 'pc', quality }, (p) => play(p, '로빈', 'pc')), visit({ size: 'tall', quality }, (p) => play(p, '민지', 'tall'))]);
if (wrong.length) { console.log('틀린 것:', wrong); process.exitCode = 1; }

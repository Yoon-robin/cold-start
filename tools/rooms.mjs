// 올라간 방 서버만 봐요(화면 없이 10초): node tools/rooms.mjs https://주소. live.mjs가 먼저 불러요.
import { fork } from 'node:child_process';
import { VERSION } from '../src/net/protocol.ts';
const [, , site, asGuest] = process.argv, url = `${site.replace(/^http/, 'ws')}/party`, sleep = (ms) => new Promise((d) => setTimeout(d, ms));
const said = [], mine = new WebSocket(url, { headers: { Origin: site } });
const say = (m) => mine.send(JSON.stringify(m)), last = () => said.filter((m) => m.kind === 'room').at(-1);
mine.onmessage = ({ data }) => said.push({ at: Date.now(), ...JSON.parse(data) });
mine.onerror = (e) => { console.log('X 연결', e.message); process.exit(1); };
await new Promise((d) => { mine.onopen = d; });
const until = async (what, ok, limit = 10_000) => { const from = Date.now(); while (!ok() && Date.now() - from < limit) await sleep(10); console.log(ok() ? 'O' : 'X', what, Date.now() - from, 'ms'); if (!ok()) process.exitCode = 1; };
const drive = (speed) => { let t = 0; return setInterval(() => { t += 1 / 15; say({ kind: 'at', row: [t, t * speed, 0, 0, speed, 0, 0] }); }, 1000 / 15); };
if (asGuest) {
  say({ kind: 'join', version: VERSION, name: '민지', room: asGuest });
  while (!said.some((m) => m.kind === 'go')) await sleep(10);
  drive(20);
} else {
  say({ kind: 'open', version: VERSION, name: '로빈', code: 1234 });
  await until('방이 열린다', () => last()?.members.length === 1);
  const guest = fork(process.argv[1], [site, last().room]);
  await until('친구가 들어온다', () => last().members.length === 2);
  say({ kind: 'go' });
  await until('출발한다', () => said.some((m) => m.kind === 'go'));
  const timer = drive(15);
  await sleep(4000);
  const rows = said.filter((m) => m.kind === 'at'), gaps = rows.slice(1).map((r, i) => r.at - rows[i].at).sort((a, b) => a - b);
  await until('친구의 자리가 온다', () => said.filter((m) => m.kind === 'at').at(-1)?.rows.some((r) => r[0] === 1 && r[2] > 5));
  console.log('자리 소식', rows.length, '번, 간격 가운데', gaps[gaps.length >> 1], 'ms, 95%', gaps[Math.floor(gaps.length * .95)], 'ms');
  guest.kill('SIGKILL');
  await until('친구가 끊기면 바로 안다', () => last().members.filter((m) => !m.isAway).length === 1);
  clearInterval(timer); say({ kind: 'leave' }); await sleep(200); mine.close();
}

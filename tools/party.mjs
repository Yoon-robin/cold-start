// 브라우저 둘을 같은 방에 넣어 함께 달려 봐요. 방 서버까지 스스로 켜고 꺼요. 개발 서버는 켜져 있어야 해요.
// node tools/party.mjs [이름] → shots/이름-*.jpg   PC가 바쁘면 QUALITY=low로 그릴 일을 줄여요. 보는 것은 같아요
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { sleep, visit } from './browser.mjs';

const name = process.argv[2] ?? 'party', quality = process.env.QUALITY, wrong = [];
const check = (what, isRight, seen = '') => { console.log(isRight ? 'O' : 'X', what, seen); if (!isRight) wrong.push(what); };
mkdirSync('shots', { recursive: true });
const server = spawn(process.execPath, ['server/main.ts'], { stdio: 'inherit' });
/** 여러 브라우저가 서로를 기다리는 곳 */
const gates = new Map();
const gate = (key) => { if (!gates.has(key)) { let open; const wait = new Promise((done) => { open = done; }); gates.set(key, { open, wait }); } return gates.get(key); };
const until = async (run, expression, what, limit = 20_000) => { for (const end = Date.now() + limit; Date.now() < end; await sleep(60)) { const v = await run(expression).catch(() => false); if (v) return v; } throw new Error(`${what}을(를) ${limit / 1000}초 동안 못 봤어요`); };
/** 페이지 안에서 매 장 지켜보다가 when이 되는 그 순간의 what을 받아요. 밖에서 물으면 바쁜 PC에서 몇 초씩 밀려서 이미 지나간 뒤를 보게 돼요. */
const moment = (run, when, what, { first = '', limit = 40_000 } = {}) => run(`(() => { ${first}; const end = performance.now() + ${limit}; return new Promise((done, fail) => { const look = () => { try { if (${when}) done(${what}); else if (performance.now() > end) fail(new Error('기다려도 안 돼요')); else requestAnimationFrame(look); } catch (error) { fail(error); } }; look(); }); })()`);
const click = (id) => `document.getElementById('${id}').click()`;
const text = (id) => `document.getElementById('${id}').innerText`;
const enter = (who) => `(() => { const n = document.getElementById('name'); n.value = ${JSON.stringify(who)}; document.querySelector('#enter button').click(); })()`;
const isShown = (id) => `!document.getElementById('${id}').hidden`;

async function play({ run, capture, errors }, me, size) {
  const shoot = async (tag) => writeFileSync(`shots/${name}-${size}-${tag}.jpg`, Buffer.from(await capture(), 'base64'));
  const isHost = me === '로빈';
  if (isHost) {
    await shoot('menu');
    await run(click('openParty')); await sleep(700); await shoot('enter');
    await run(enter(me));
    gate('room').open(await until(run, `/^#room-/.test(location.hash) && location.hash`, '방 링크'));
  } else {
    const hash = await gate('room').wait;
    await run(`location.hash = '${hash}'`);
    await until(run, isShown('party'), '초대 화면'); await sleep(600); await shoot('invited');
    await run(enter(me));
  }
  await until(run, `document.querySelectorAll('#members li').length === 2`, '두 사람'); await sleep(500); await shoot('lobby');
  gate(`in-${me}`).open(); await Promise.all([gate('in-로빈').wait, gate('in-민지').wait]);
  // 둘이 똑같이 몰면 겹쳐 달려서 서로 옅어져요. 한 사람은 늦게 출발해요.
  const ride = () => run('rally.ride()');
  if (isHost) await ride();
  if (isHost) await run(click('go'));
  await until(run, isShown('hud'), '주행 화면');
  // 세는 동안 매 장 빠르기를 봐요. 시계가 가기 시작하면 끝나요.
  const fastest = moment(run, '(top = rally.drive.time ? top : Math.max(top, rally.drive.speed), rally.drive.time > 0)', 'top', { first: 'let top = 0' });
  await shoot('count'); const top = await fastest;
  check(`${me}: 출발 전에는 움직이지 않는다`, top < 0.3, top.toFixed(2));
  if (!isHost) { await until(run, 'rally.drive.time > 2', '2초'); await ride(); }
  await until(run, 'rally.drive.time > 9', '9초'); await shoot('run');
  const pose = await run(`(() => { const { drive, world } = rally, [car] = world.friends.cars; const at = car.friend.follower.guess(car.friend.follower.last.t); return { s: drive.spot.s, t: drive.time, other: at.s, seen: car.car.group.visible, rank: document.getElementById('rank').innerText }; })()`);
  gate(`pose-${me}`).open(pose); check(`${me}: 친구 차가 보인다`, pose.seen, JSON.stringify(pose));
  if (!isHost) {
    // 세게 부딪힌 것처럼 끝낸 뒤 저절로 이어 가는지 봐요.
    const carried = moment(run, 'rally.drive.outcome === null', 'new Promise((r) => setTimeout(() => r({ took: rally.drive.time - from, rescues: rally.drive.rescues }), 300))', { first: `rally.drive.outcome = { kind: 'crash', cause: 'tree' }; const from = rally.drive.time` });
    await sleep(1200); await shoot('crash'); const { took, rescues } = await carried;
    check('부딪힌 뒤 저절로 이어 가고 시계는 계속 간다', took > 4 && took < 8 && rescues === 1, took.toFixed(2));
  }
  // PC가 바쁘면 한쪽이 늦어요. 서로를 본 다음에 정상 앞으로 옮겨요.
  await Promise.all([gate('pose-로빈').wait, gate('pose-민지').wait]);
  await run(`rally.place(${isHost ? 2955 : 2890}, 14)`);
  await until(run, isShown('party'), '순위 화면', 40_000); await sleep(isHost ? 300 : 900); await shoot('arrive');
  if (isHost) check('먼저 닿으면 남은 사람을 기다린다', await run(`document.getElementById('go').disabled || document.querySelectorAll('#members .place:not(:empty)').length === 2`), await run(text('partyTitle')));
  await until(run, `document.querySelectorAll('#members .place:not(:empty)').length === 2`, '두 사람의 순위', 40_000); await sleep(500); await shoot('end');
  console.log(me, JSON.stringify(await run(text('party'))));
  // 같이 달린 차들이 정상석 앞에 함께 선 사진을 찍어요. 단추는 새 판을 시작할 수 없는 손님에게도 보여요.
  await until(run, isShown('partyPhoto'), '기념사진 단추');
  // 차가 아직 굴러가 멈추는 중일 수 있어서, 누르기 바로 앞과 뒤를 한순간에 견줘요.
  const [was, now] = JSON.parse(await run(`(() => { const { world } = rally, look = () => [rally.drive.spot.s, rally.drive.car.vx, world.seen.spot.s, world.speed, world.friends.group.children.length, world.scene.children.length, world.camera.aspect].join(); const was = look(); ${click('partyPhoto')}; return JSON.stringify([was, look()]); })()`));
  check(`${me}: 사진을 찍고 나면 보던 화면이 그대로다`, was === now, was === now ? '' : `${was} → ${now}`);
  await until(run, `document.getElementById('album').open && document.querySelector('#album img').naturalWidth`, '기념사진'); await sleep(700); await shoot('album');
  writeFileSync(`shots/${name}-${size}-photo.jpg`, Buffer.from((await run(`fetch(document.querySelector('#album img').src).then((r) => r.blob()).then((b) => new Promise((done) => { const f = new FileReader(); f.onload = () => done(f.result); f.readAsDataURL(b); }))`)).split(',')[1], 'base64'));
  await run(click('closePhoto'));
  gate(`end-${me}`).open(); await Promise.all([gate('end-로빈').wait, gate('end-민지').wait]);
  if (isHost) { await until(run, `!document.getElementById('go').disabled`, '한 판 더'); await run(click('otherRoad')); await sleep(800); await run(click('go')); }
  await until(run, isShown('hud'), '둘째 판'); 
  const second = await moment(run, 'rally.drive.time > 3', '({ s: rally.drive.spot.s, code: rally.drive.course.code })');
  check(`${me}: 둘째 판은 새 길에서 처음부터`, second.s < 200 && second.code !== 1234, JSON.stringify(second));
  if (isHost) { await run(`document.getElementById('pauseButton').click()`); await sleep(400); await shoot('pause'); await run(click('quit')); await until(run, isShown('menu'), '메뉴'); gate('left').open(); check('방을 나가면 주소에서 방이 사라진다', !(await run('location.hash')).includes('room')); }
  else { await gate('left').wait; await sleep(800); check('방장이 나가면 방장이 넘어오고 그 차가 사라진다', await run(`!rally.world.friends.cars[0].car.group.visible && [...document.querySelectorAll('#members li')].length === 1`)); }
  check(`${me}: 페이지 오류가 없다`, !errors.length, errors.join('\n'));
}
try {
  await Promise.all([visit({ size: 'pc', quality }, (page) => play(page, '로빈', 'pc')), visit({ size: 'tall', quality }, (page) => play(page, '민지', 'tall'))]);
} finally { server.kill(); }
if (wrong.length) { console.log('틀린 것:', wrong); process.exitCode = 1; }

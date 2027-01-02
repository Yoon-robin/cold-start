// 게임을 직접 보고 재는 도구. 개발 서버(5183)를 켜 두고 써요. 사진은 shots/에 남아요.
//   node tools/look.mjs film 이름 '준비 코드' '(t, drive) => ({ steer, throttle, brake })' [간격 0.1] [장수 8] [크기 pc]   이어지는 장면. 한 장이면 줄이지 않고 그대로
//   node tools/look.mjs screens 이름        메뉴·주행·멈춤·결과를 PC·세로·가로로
//   node tools/look.mjs places 이름 '[{"s":470}, {"s":2300,"view":"hood"}]' [크기 pc] [길 번호]
//   node tools/look.mjs pace [phone|calm|pc] [cabin|hood] [출발 자리 m, ''이면 출발선] [길 번호]     15초 동안 실시간으로 달리며 프레임 간격. 멈춘 장마다 게임·그래픽·밖(다른 프로그램) 가운데 누구 탓인지
//                                           calm은 휴대폰 크기 그대로 CPU만 안 늦춰요. 늦추는 흉내는 한 장의 셈을 두 배쯤 부풀리니, 지난 버전과 견줄 때 써요
//   node tools/look.mjs walk 이름 [글씨 배율] [크기,…]  사람처럼 눌러 메뉴부터 완주, 무한 주행, 멈춤까지 PC·세로·가로·좁은 세로로. 잘리거나 겹친 글과 단추를 적어요. 개발 서버에서만
//   node tools/look.mjs site 이름           올라간 사이트가 dist와 같은지 보고, 열어서 PC와 세로로 달려요
//   node tools/look.mjs press               단추를 누른 뒤 가장 오래 걸린 한 장(느린 휴대폰 흉내). 화면이 그만큼 멈춰요
//   node tools/look.mjs late [길 번호] [출발 자리] [끝 자리]   달리는 동안 뒤늦게 만들어지는 셰이더와 그때 걸린 시간. 0개여야 처음 보는 순간에 안 멈칫해요
//   node tools/look.mjs count              출발을 세는 동안 다시 시작하거나, 창을 떠나거나, 메뉴로 나가도 꼬이지 않는지. 사진을 찍다가 그래픽 장치가 끊겨도 돌아오는지
//   node tools/look.mjs leak                네 바퀴 달리며 GPU 버퍼와 질감 수
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { INSETS, SIZE, sleep, visit } from './browser.mjs';

const OUT = new URL('../shots/', import.meta.url);
const save = (name, data) => { mkdirSync(OUT, { recursive: true }); writeFileSync(new URL(`${name}.jpg`, OUT), Buffer.from(data, 'base64')); console.log(`shots/${name}.jpg`); };
const STILL = `window.requestAnimationFrame = () => 0; new Promise((r) => setTimeout(r, 150))`;
/** 출발할 때 겹쳐 두는 이전 장면이 걷힐 때까지(ms). 그 전에 찍으면 앞 사진의 자리가 보여요. */
const DISSOLVE = 500;
/** 기다리다 멈췄을 때 게임이 무엇을 하고 있었는지 */
const STATE = `(() => { const { drive } = rally, { spot, speed, time, started, rescues, outcome, mode } = drive, from = [time, performance.now()]; let frames = 0; const count = () => { frames++; requestAnimationFrame(count); }; count();
  return new Promise((ready) => setTimeout(() => ready(JSON.stringify({ mode, s: Math.round(spot.s), speed, time, started, rescues, outcome, frames, went: rally.drive.time - from[0], same: rally.drive === drive, focus: document.hasFocus(), open: document.querySelector('dialog[open]')?.id, seen: document.visibilityState })), 1000)); })()`;
/** 가짜 게임패드로 조작을 넣어요. 진짜 입력이 지나가는 길을 그대로 지나요. */
const PAD = `(() => { const b = Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })), axes = [0, 0, 0, 0];
  window.hold = ({ steer = 0, throttle = 0, brake = 0 }) => { axes[0] = steer && Math.sign(steer) * (Math.abs(steer) ** (1 / 1.4) * .92 + .08); b[7].value = throttle; b[6].value = brake; };
  navigator.getGamepads = () => [{ connected: true, mapping: 'standard', axes, buttons: b }]; })()`;

/** 시험 운전자를 bot(drive, 세기)으로 부를 수 있게 해요. */
const BOT = `import('/test/bot.ts').then((m) => { window.bot = m.botInput; })`;

/** 같은 일이 'RunTask'로도 한 번 더 적혀서 이것만 세요. */
const TASK = 'ThreadControllerImpl::RunTask';
/** 스레드마다 실제로 CPU를 쓴 시간을 기록해요. stop()은 화면 시계로 두 때 사이에 쓴 시간(ms)을 재는 함수를 줘요. */
async function startTrace({ call, run, on }) {
  const events = [];
  on('Tracing.dataCollected', ({ value }) => { for (const e of value) if (e.name === 'thread_name' || e.name === 'pace' || e.tdur > 0 && e.name === TASK) events.push(e); });
  await call('Tracing.start', { transferMode: 'ReportEvents', traceConfig: { includedCategories: ['toplevel', 'blink.user_timing', '__metadata'] } });
  const mark = await run(`performance.mark('pace').startTime`);
  return async () => {
    const done = new Promise((ready) => on('Tracing.tracingComplete', ready));
    await call('Tracing.end'); await done;
    const own = events.find((e) => e.name === 'pace'), zero = own.ts / 1000 - mark;
    const gpu = events.find((e) => e.name === 'thread_name' && e.args.name === 'CrGpuMain');
    const spent = (thread) => {
      const tasks = events.filter((e) => e.name === TASK && e.pid === thread?.pid && e.tid === thread.tid);
      return (from, to) => tasks.reduce((sum, e) => { const at = e.ts / 1000 - zero, end = at + e.dur / 1000; return sum + Math.max(0, Math.min(end, to) - Math.max(at, from)) * (e.tdur / Math.max(e.dur, 1)); }, 0);
    };
    return { game: spent(own), gpu: spent(gpu) };
  };
}

const SITE = 'https://yoon-robin.github.io/cold-start/';
const keyOn = (call) => (type, code, key) => call('Input.dispatchKeyEvent', { type, code, key, windowsVirtualKeyCode: key.toUpperCase().charCodeAt(0) });
const OUTSIDE = `[...document.querySelectorAll('body *')].filter((e) => { const r = e.getBoundingClientRect(); return r.width && r.height && e.checkVisibility({ visibilityProperty: true }) && (r.right > innerWidth + 1 || r.left < -1); }).map((e) => e.id || e.className || e.tagName).join()`;
/** 서로 겹친 글과 단추. 기운 판의 모서리와 글줄의 여백 몇 점은 봐줘요. */
// 결과 창의 단추 줄은 넘겨 보는 동안 아래에 붙어서 글을 완전히 가려요. 가려져 안 보이는 데까지는 겹친 것으로 치지 않아요.
const OVERLAP = `(() => { const bar = document.querySelector('#result .row'), isStuck = getComputedStyle(bar).position === 'sticky', lid = bar.getBoundingClientRect().top + parseFloat(getComputedStyle(bar).paddingTop);
  const boxOf = (e) => { const { left, right, top, bottom } = e.getBoundingClientRect(); return { left, right, top, bottom: isStuck && e.closest('#result') && !bar.contains(e) ? Math.min(bottom, lid) : bottom }; };
  const seen = [...(document.querySelector('dialog[open]') ?? document).querySelectorAll('button, .note, #slide, .radar, #toast, #delta, #rank, #lead, #hint, #kmh, #gear, #rev, #resultMore :is(dt, dd), #result :is(h2, p, svg), #menu h1')].filter((e) => { const r = e.getBoundingClientRect(); return r.width && r.height && e.checkVisibility({ opacityProperty: true }) && !(e.matches('svg') && e.closest('button, .note')); });
  return seen.flatMap((a, i) => seen.slice(i + 1).filter((b) => { const p = boxOf(a), q = boxOf(b); return !a.contains(b) && !b.contains(a) && Math.min(p.right, q.right) - Math.max(p.left, q.left) > 8 && Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top) > 8; }).map((b) => [a, b].map((e) => e.id || e.className || e.textContent.trim().slice(0, 8)).join('+'))).join(', '); })()`;
/** 결과 창을 넘겨야 보이는 으뜸 단추와, 줄 밖으로 넘친 글 */
const CUT = `[...document.querySelectorAll('#result:not([hidden]) #resultMore div')].filter((e) => e.checkVisibility() && e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent + ' 줄이 넘침').concat([...document.querySelectorAll('#result:not([hidden]) .go')].filter((e) => e.checkVisibility() && !document.querySelector('dialog[open]') && e.getBoundingClientRect().bottom > innerHeight - 4).map((e) => e.id + ' 단추가 아래로 잘림')).join()`;
/** 카메라 섬 자리에 들어간 글과 단추. 기운 글자와 판의 모서리 몇 점은 봐줘요. */
const BLOCKED = ({ left, right }) => `[...(document.querySelector('dialog[open]') ?? document).querySelectorAll('button, #hud *, #menu *, #result *')].filter((e) => { const r = e.getBoundingClientRect(); return r.width && r.height && e.checkVisibility({ opacityProperty: true }) && (e.matches('button, #rev') || (!e.childElementCount && e.textContent.trim())) && (r.left < ${left - 10} || r.right > innerWidth - ${right - 10}); }).map((e) => e.id || e.className || e.textContent.trim().slice(0, 12)).join()`;

const jobs = {
  async film(name, setup, controls, every = 0.1, count = 8, size = 'pc') {
    save(name, await visit({ size }, async ({ run, capture, stitch }) => {
      await run(STILL); await run(PAD); await run(BOT);
      await run(`window.film = { t: 0, controls: ${controls}, step() { hold(this.controls(this.t, rally.drive)); rally.frame(1 / 60); this.t += 1 / 60; } }; ${setup}; 1`);
      await sleep(DISSOLVE);
      const pictures = [];
      for (let i = 0; i < +count; i++) {
        await run(`(() => { for (const until = film.t + ${+every} - 1e-6; film.t < until;) film.step(); })()`);
        pictures.push({ data: await capture(), name: await run(`film.t.toFixed(2) + '초 ' + Math.round(rally.drive.speed * 3.6) + ' km/h'`) });
      }
      return pictures.length > 1 ? stitch(pictures, size === 'tall' ? 8 : 4) : pictures[0].data;
    }));
  },
  async screens(name) {
    await Promise.all(['pc', 'tall', 'wide'].map(async (size) => save(`${name}-${size}`, await visit({ size }, async ({ run, capture, stitch }) => {
      const pictures = [], take = async (label, wait) => { await sleep(wait); pictures.push({ data: await capture(), name: label }); };
      await take('메뉴', 1500);
      await run(`rally.start('sprint'); rally.place(60, 15)`); await take('주행', 1300);
      await run(`document.getElementById('pauseButton').click()`); await take('멈춤', 500);
      await run(`document.getElementById('resume').click(); rally.drive.outcome = { kind: 'crash', cause: 'tree' }; 1`); await take('결과', 2500);
      const out = await run(`[...document.querySelectorAll('body *')].filter((e) => { const r = e.getBoundingClientRect(); return r.width && r.height && e.checkVisibility({ visibilityProperty: true }) && e.id !== 'stage' && (r.right > innerWidth + 1 || r.left < -1); }).map((e) => e.id || e.className || e.tagName)`);
      if (out.length) console.log(size, '화면 밖:', out.join(', '));
      // 이어 붙일 때 문서를 바꾸니, 돌고 있는 게임을 먼저 세워요.
      await run(STILL);
      return stitch(pictures, size === 'tall' ? 4 : 2);
    }))));
  },
  async places(name, list, size = 'pc', code = 1234) {
    save(name, await visit({ size, code: +code }, async ({ run, capture, stitch }) => {
      await run(STILL); await run(PAD);
      const pictures = [];
      for (const { s, v = 14, view = 'cabin', lat = 0, mode = 'sprint' } of JSON.parse(list)) {
        await run(`rally.start('${mode}'); rally.world.view = '${view}'; rally.place(${+s}, ${+v}, ${+lat}); for (let i = 0; i < 40; i++) rally.frame(1 / 60); 1`);
        await sleep(DISSOLVE);
        pictures.push({ data: await capture(), name: `${s} m` });
      }
      return stitch(pictures, size === 'tall' ? 4 : 2);
    }));
  },
  async pace(kind = 'phone', view = 'cabin', start = '', code = 1234) {
    const isPhone = kind !== 'pc';
    const slow = kind === 'phone' ? 4 : 1;
    console.log(kind, await visit({ size: isPhone ? 'tall' : 'pc', quality: isPhone ? 'low' : 'high', code: +code }, async ({ call, run, on }) => {
      await call('Emulation.setDeviceMetricsOverride', isPhone ? { width: 393, height: 740, deviceScaleFactor: 3, mobile: true } : { width: 1904, height: 1022, deviceScaleFactor: 1, mobile: false });
      await run(PAD); await run(BOT);
      await call('Emulation.setCPUThrottlingRate', { rate: slow });
      const stop = await startTrace({ call, run, on });
      const { text, late, from, to, count } = await run(`(async () => { rally.start('sprint'); ${start && `rally.place(${+start}, 20);`} rally.world.view = '${view}';
        const gaps = [], late = []; let last = performance.now(); const from = last;
        await new Promise((done) => { const tick = (t) => { hold(bot(rally.drive, .45)); const g = t - last; last = t; gaps.push(g); if (g > 50 && t - from > 1000) late.push([Math.round(rally.drive.distance), t - g, t]);
          t - from < 15000 && !rally.drive.outcome ? requestAnimationFrame(tick) : done(); }; requestAnimationFrame(tick); });
        const list = gaps.slice(5).sort((a, b) => a - b), q = (p) => list[Math.floor((list.length - 1) * p)].toFixed(1);
        const text = [Math.round(list.length / list.reduce((a, b) => a + b) * 1000) + ' fps', 'p50 ' + q(.5), 'p95 ' + q(.95), 'p99 ' + q(.99), '해상도 배율 ' + rally.world.sharpness.scale].join(', '); return { text, late, from, to: last, count: gaps.length }; })()`);
      const { game, gpu } = await stop();
      // 느린 CPU 흉내는 이 창만 쉬게 하는 것이라 쓴 시간에는 안 잡혀요. 그래서 배수를 곱해 견줘요.
      // 멈춘 시간의 4분의 3을 쓰지 않았으면 다른 프로그램이 막은 거예요. 일부러 멈춘 장은 95%를 썼고 밖을 기다린 장은 16%였어요.
      const blame = ([place, a, b]) => { const own = game(a, b) * slow, draw = gpu(a, b), most = (b - a) * 0.75; return `${place} m ${Math.round(b - a)} ms ${own > most ? '게임' : draw > most ? '그래픽' : '밖'}(${Math.round(own)}+${Math.round(draw)})`; };
      return `${text}\n  한 장에 쓴 시간: 게임 ${(game(from, to) * slow / count).toFixed(1)} ms, 그래픽 ${(gpu(from, to) / count).toFixed(1)} ms\n  1초 뒤부터 50 ms 넘음: ${late.map(blame).join(', ') || '없음'}`;
    }));
  },
  async walk(name, scale = 1, sizes = 'pc,tall,wide,thin') {
    await Promise.all(sizes.split(',').map(async (size) => save(`${name}-${size}`, await visit({ size }, async ({ call, run, capture, stitch, errors }) => {
      await call('Page.setFontSizes', { fontSizes: { standard: Math.round(16 * scale), fixed: Math.round(13 * scale) } });
      const pictures = [], blocked = [], crowded = [], key = keyOn(call), take = async (label, wait = 0) => {
        await sleep(wait);
        const check = async (label) => {
          const hidden = INSETS[size] && await run(BLOCKED(INSETS[size]));
          if (hidden) blocked.push(`${label}: ${hidden}`);
          // 표지가 바뀌는 0.3초 동안에는 나가는 것과 들어오는 것이 일부러 겹쳐요. 다 걷힌 뒤에 재요.
          for (let i = 0; i < 20 && await run(`Boolean(document.querySelector('.note.gone'))`); i++) await sleep(50);
          const overlap = [await run(OVERLAP), await run(CUT)].filter(Boolean).join(', ');
          if (overlap) crowded.push(`${label}: ${overlap}`);
        };
        await check(label);
        pictures.push({ data: await capture(), name: label });
        // 여기서는 키보드로 눌러 걸어요. 손가락으로 달릴 때는 단추가 떠서 계기판과 지도, 안내의 자리가 달라요.
        if (size !== 'pc' && await run(`document.documentElement.classList.contains('driving')`)) {
          const touch = (on) => run(`document.documentElement.classList.toggle('touch', ${on})`);
          await touch(true); await check(`${label}, 손가락`); await touch(false);
        }
      };
      const press = (selector) => run(`document.querySelector('${selector}').click()`);
      // 밖에서 물으면 바쁠 때 1초씩 밀려서 잠깐 떴다 사라지는 것을 놓쳐요. first를 하고 그 자리에서 매 장 지켜봐요.
      const until = async (what, { first = '', limit = 9000 } = {}) => {
        const seen = await run(`(() => { ${first}; const end = performance.now() + ${limit}; return new Promise((ready, fail) => { const look = () => { try { if (${what}) ready(true); else if (performance.now() > end) ready(false); else requestAnimationFrame(look); } catch (error) { fail(error); } }; look(); }); })()`);
        if (!seen) throw new Error(`${size}: 기다려도 안 돼요: ${what} ${await run(STATE)}`);
      };
      const tap = async (hold) => { await key('keyDown', 'KeyW', 'w'); await sleep(hold); await key('keyUp', 'KeyW', 'w'); };
      const shown = `!document.getElementById('result').hidden`;
      // 네 쪽이 다 망가진 글이 가장 길어요.
      const crash = `rally.drive.damage = { dents: [[0, -2, 0, 1, .42], [0, 2, 0, -1, .1], [-.9, 0, 1, 0, .1], [.9, 0, -1, 0, .1]].map(([x, z, nx, nz, deep]) => ({ x, z, nx, nz, deep })), rubs: [0, 0] }; rally.drive.outcome = { kind: 'crash', cause: 'rail' }; 1`;
      await take('메뉴', 900);
      if (size === 'pc') {
        for (let i = 0; i < 2; i++) { await key('keyDown', 'ArrowRight', 'ArrowRight'); await key('keyUp', 'ArrowRight', 'ArrowRight'); }
        const chosen = await run(`document.activeElement.dataset.mode`);
        if (chosen !== 'free') crowded.push(`메뉴: 오른쪽 방향키 두 번에 ${chosen}`);
        await run(`document.activeElement.blur()`);
      }
      await press('#openSettings');
      // 창이 미끄러져 들어오는 도중에 재면 섬에 걸친 것으로 나와요.
      const settled = (box) => until(`!document.querySelector('${box}').getAnimations({ subtree: true }).some((a) => a.playState === 'running')`);
      await settled('dialog[open]'); await take('설정', 400); await press('#tabDrive'); await press('[name=damage][value=full]'); await take('설정: 운전', 200); await press('#closeSettings');
      await press('.way'); await key('keyDown', 'KeyW', 'w'); await until('rally.drive.started'); await sleep(1500); await key('keyUp', 'KeyW', 'w'); await take('출발 직후');
      // 구간 차이 판이 떠 있는 동안, 그리고 굽이 기록이 없는 이른 사고. 바쁘면 손 떼는 신호가 늦어 그새 가로등에 박아 결과 창이 뜨니(가속만 9초), 새 판에서 봐요.
      await until(`!document.getElementById('delta').hidden`, { first: `rally.start('sprint'); rally.place(640, 20); Object.assign(rally.drive, { started: true, time: 44 })` }); await take('구간 차이', 300);
      await run(crash); await until(shown); await take('이른 사고 결과', 600); await press('#carryOn'); await until('rally.drive.rescues === 1'); await tap(300);
      // 사고 → 그 굽이 연습 → 돌고 나서 → 이어 달리기
      // 사진이 늦으면 차가 앞 굽이를 이미 지났어요. 지난 굽이는 다시 안 세니 아직 안 지난 것을 골라요.
      const bend = await run(`rally.drive.road.notes.find((n, i) => i >= rally.drive.ahead && n.kind === 'corner' && n.s > 700).s`);
      await until(`rally.drive.entry?.corner.s === ${bend}`, { first: `rally.place(${bend} - 12, 14)` }); await run(crash); await until(shown); await take('사고 결과', 600);
      // 줄 수가 달린 모양에 따라 달라서, 가장 긴 글로 채워 놓고 재요. 눕힌 휴대폰에서 "이어서 달리기"가 반쯤 잘린 채로 있던 것을 우연히 봤어요.
      if (size === 'wide') {
        const over = await run(`(() => { const box = document.getElementById('result'), row = [...box.querySelectorAll('#resultMore div')].find((e) => e.textContent.startsWith('이전 기록'));
          if (row) { row.querySelector('dt').textContent = '이전 기록 1.26\u00a0km'; row.querySelector('dd').textContent = '1.01\u00a0km 더 멀리'; }
          box.querySelector('figcaption').innerHTML = '<p class="lost"><small><span>시간을 </span>가장 잃은 곳</small>긴 좌 5 코너 +12.92초</p><p class="won"><small><span>시간을 </span>가장 번 곳</small>긴 우 5 코너 −16.67초</p>';
          return box.scrollHeight - box.clientHeight; })()`);
        if (over > 0) crowded.push(`사고 결과: 가장 길 때 ${over}px 넘쳐요`);
      }
      await press('#practise'); await until('rally.drive.practice'); await run(`rally.place(rally.drive.practice.end + 12, 14); 1`); await until(`rally.drive.outcome?.kind === 'finish'`); await until(shown); await take('연습을 마치면', 600);
      await press('#carryOn'); await until(`rally.drive.rescues === 2 && !rally.drive.practice`); await take('이어 달리기', 700); await tap(300);
      // 완주와 눈보라는 바로 앞까지 옮겨 놓고 봐요.
      await run(`rally.drive.time = 196; rally.place(2985, 20); 1`); await until(`rally.drive.outcome?.kind === 'finish'`); await until(shown); await settled('#board'); await take('완주 결과', 600);
      // 낮은 노트북 창에서 결과가 넘치면 화면 한가운데에 막대가 서요.
      if (size === 'pc' && Number(scale) === 1) for (const [width, height] of [[1280, 720], [1366, 650]]) {
        await call('Emulation.setDeviceMetricsOverride', { ...SIZE.pc, width, height }); await sleep(300);
        const over = await run(`(({ scrollHeight, clientHeight }) => scrollHeight - clientHeight)(document.getElementById('result'))`);
        if (over > 0) crowded.push(`완주 결과: ${width}×${height}에서 ${over}px 넘쳐요`);
      }
      if (size === 'pc') { await call('Emulation.setDeviceMetricsOverride', SIZE.pc); await sleep(300); }
      await press('#photo'); await until(`document.getElementById('album').open`); await take('기념사진', 700); await press('#closePhoto');
      await press('#leave'); await take('메뉴(기록 있음)', 700);
      await press('.way[data-mode=endless]'); await sleep(700); await tap(500);
      await run(`rally.place(1200, 6); rally.drive.front = rally.drive.spot.s - 28; 1`); await take('눈보라가 바로 뒤', 700);
      await until('rally.drive.outcome', { limit: 12000 }); await until(shown); await take('무한 주행 결과', 600);
      await press('#again'); await sleep(600); await tap(400); await press('#pauseButton'); await take('멈춤', 400);
      await press('#quit'); await take('다시 메뉴', 700);
      await press('.way[data-mode=free]'); await sleep(700); await tap(500);
      await run(`rally.place(1200, 6); rally.drive.outcome = { kind: 'crash', cause: 'tree' }; 1`); await until(`!rally.drive.outcome && !rally.drive.started`); await take('자유 주행, 사고 뒤', 700);
      const outside = await run(OUTSIDE);
      if (errors.length || outside || blocked.length || crowded.length) process.exitCode = 1;
      console.log(size, '페이지 오류', errors.length, '화면 밖', outside || '없음', '섬에 가림', blocked.join(' / ') || '없음', '겹침', crowded.join(' / ') || '없음', '기록', await run('localStorage.length'));
      return stitch(pictures, size === 'tall' || size === 'thin' ? 5 : 3);
    }))));
  },
  async site(name) {
    const served = Buffer.from(await (await fetch(SITE, { cache: 'no-store' })).arrayBuffer());
    console.log('dist와 같은 파일', served.equals(readFileSync(new URL('../dist/index.html', import.meta.url))));
    await Promise.all(['pc', 'tall'].map(async (size) => save(`${name}-${size}`, await visit({ size, url: SITE }, async ({ call, run, capture, stitch, errors }) => {
      const pictures = [{ data: await capture(), name: '메뉴' }], key = keyOn(call);
      await run(`document.querySelector('.way').click()`); await sleep(1500);
      await key('keyDown', 'KeyW', 'w'); await sleep(4000); pictures.push({ data: await capture(), name: '주행' }); await key('keyUp', 'KeyW', 'w');
      console.log(size, await run(`location.host + ' 속도 ' + document.getElementById('kmh').textContent + ' 시간 ' + document.getElementById('time').textContent`), '페이지 오류', errors.length);
      return stitch(pictures, 2);
    }))));
  },
  async late(code = 1234, from = 0, to = 700) {
    const late = await visit({ size: 'pc', quality: 'high', code: +code }, async ({ run }) => {
      await run(STILL);
      return run(`(() => { rally.start('sprint'); const { renderer } = rally.world, gl = renderer.getContext(), px = new Uint8Array(4), out = []; rally.place(${+from}, 18); rally.ride(); let was = renderer.info.programs.slice();
        for (let i = 0; i < 1500 && rally.drive.spot.s < ${+to}; i++) { const t = performance.now(); rally.frame(1 / 60); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); const ms = Math.round(performance.now() - t);
          for (const p of renderer.info.programs) if (!was.includes(p)) out.push(Math.round(rally.drive.spot.s) + ' m ' + ms + ' ms ' + p.cacheKey.split(',')[0] + ' ' + p.cacheKey.slice(-80).replace(/\\s+/g, ' ')); was = renderer.info.programs.slice(); } return out; })()`);
    });
    if (late.length) process.exitCode = 1;
    console.log(late.length ? late.join('\n') : '뒤늦은 셰이더 없음');
  },
  async press() {
    await visit({ size: 'tall', quality: 'low' }, async ({ call, run }) => {
      await sleep(2500);
      await run(`window.requestAnimationFrame = () => 0; window.click = (id) => document.getElementById(id).click(); 1`);
      const lists = {}, spread = {};
      for (let lap = 0; lap < 3; lap++) for (const [name, press] of [['출발', `rally.start('sprint')`], ['다시 달리기', `rally.start('sprint')`], ['다른 방식', `rally.start('endless')`], ['메뉴로', `click('leave')`], ['다른 길', `click('another')`]]) {
        await call('Emulation.setCPUThrottlingRate', { rate: 4 });
        const { longest, frames } = await run(`(() => { let at = performance.now(), longest = 0, frames = 0; const draw = () => { rally.frame(1 / 60); const now = performance.now(); longest = Math.max(longest, now - at); at = now; frames++; };
          ${press}; do draw(); while (rally.world.isFilling); draw(); return { longest: Math.round(longest), frames }; })()`);
        (lists[name] ??= []).push(longest);
        spread[name] = Math.max(spread[name] ?? 0, frames);
        // 멀리 다녀와야 출발선 둘레를 다시 쓰는지 알 수 있어요.
        await call('Emulation.setCPUThrottlingRate', { rate: 1 });
        if (name !== '메뉴로' && name !== '다른 길') await run(`for (let s = 0; s < 1200; s += 60) { rally.place(s, 14); rally.frame(1 / 60); } new Promise((r) => setTimeout(r, 200))`);
      }
      for (const [name, list] of Object.entries(lists)) console.log(`${name} 가장 긴 한 장 ${list.toSorted((a, b) => a - b)[1]} ms (${list.join(' ')}), ${spread[name]}장에 나눔`);
    });
  },
  async count() {
    const wrong = [], check = (what, isRight, seen) => { console.log(isRight ? 'O' : 'X', what, seen); if (!isRight) wrong.push(what); };
    await visit({ size: 'pc', quality: 'low' }, async ({ run }) => {
      await run(STILL);
      // 한국어 목소리가 없는 PC에서도 부른 말을 잡아요.
      await run(`(() => { const P = Object.getPrototypeOf(speechSynthesis); window.said = []; P.speak = ({ text }) => { said.push(text); }; P.getVoices = () => [{ lang: 'ko-KR', name: '한국어', localService: true }];
        window.SpeechSynthesisUtterance = function (text) { this.text = text; }; speechSynthesis.dispatchEvent(new Event('voiceschanged'));
        const calls = document.querySelector('[name=hasCalls]'); calls.checked = true; for (const type of ['input', 'change']) calls.dispatchEvent(new Event(type, { bubbles: true }));
        rally.input.read = () => ({ steer: 0, throttle: 0, brake: 0 }); window.go = (seconds) => { for (let i = 0; i < seconds * 60; i++) rally.frame(1 / 60); };
        window.heard = (mode, seconds) => { said.length = 0; rally.start(mode); go(seconds); return said.join(' '); }; })()`);
      const hear = (mode, seconds) => run(`heard('${mode}', ${seconds})`), IS_OPEN = `!document.getElementById('slate').hidden || document.documentElement.classList.contains('opening')`;
      const isSame = async (what, mode, seconds, calls) => { const heard = await hear(mode, seconds); check(what, heard === calls, `"${heard}"`); };
      await isSame('다섯부터 세요', 'sprint', 11, '다섯 넷 셋 둘 하나 출발');
      await hear('sprint', 1.5); await isSame('세다가 다시 시작해도 셋부터 세요', 'sprint', 4, '셋 둘 하나 출발');
      await hear('sprint', 1.2); await isSame('이어서 자유 주행을 하면 세지 않아요', 'free', 2, '');
      await hear('sprint', 1);
      const [was, now, isPaused] = JSON.parse(await run(`(() => { const was = rally.drive.wait; dispatchEvent(new Event('blur')); go(1); return JSON.stringify([was, rally.drive.wait, document.getElementById('pause').open]); })()`));
      check('세는 동안 창을 떠나면 멈춰요', isPaused && now === was, `${was.toFixed(1)} → ${now.toFixed(1)}초`);
      await run(`document.getElementById('quit').click(); go(.5)`);
      const isShown = await run(`document.querySelector('.way[data-mode=sprint]').click(); go(1); ${IS_OPEN}`);
      await run(`dispatchEvent(new Event('blur')); document.getElementById('quit').click(); go(.5)`);
      check('중계 화면에서 메뉴로 나가면 자막이 걷혀요', isShown && !await run(IS_OPEN), isShown ? '' : '중계 화면이 안 떴어요');
      // 다 겹친 사진은 다시 안 그려서, 그래픽 장치가 끊겼다 돌아오면 까맣게 남을 수 있어요.
      const [lit, back] = JSON.parse(await run(`(async () => { const stage = document.getElementById('stage'), { gl } = rally.world, plug = gl.getExtension('WEBGL_lose_context'), heard = (name) => new Promise((done) => stage.addEventListener(name, () => setTimeout(done), { once: true }));
        const light = () => { go(1); const g = new OffscreenCanvas(32, 18).getContext('2d'); g.drawImage(stage, 0, 0, 32, 18); return g.getImageData(0, 0, 32, 18).data.reduce((sum, v, i) => i % 4 < 3 ? sum + v : sum, 0) / (32 * 18 * 3); };
        rally.start('free'); go(2); dispatchEvent(new Event('blur')); document.getElementById('openFinder').click(); const lit = light();
        const lost = heard('webglcontextlost'); plug.loseContext(); await lost; const restored = heard('webglcontextrestored'); plug.restoreContext(); await restored; return JSON.stringify([lit, light()]); })()`));
      check('사진을 찍다가 그래픽 장치가 끊겨도 돌아와요', lit > 5 && Math.abs(back - lit) < lit * .1, `밝기 ${lit.toFixed(1)} → ${back.toFixed(1)}`);
    });
    if (wrong.length) process.exitCode = 1;
  },
  async leak() {
    const laps = await visit({ size: 'tall', quality: 'low' }, async ({ run }) => {
      await run(STILL);
      return run(`(() => { const w = rally.world, gl = w.gl, live = { 버퍼: 0, 질감: 0 }, out = []; w.sharpness.watch = () => false;
        for (const [make, free, k] of [['createBuffer', 'deleteBuffer', '버퍼'], ['createTexture', 'deleteTexture', '질감']]) { const m = gl[make].bind(gl), d = gl[free].bind(gl); gl[make] = () => { live[k]++; return m(); }; gl[free] = (o) => { if (o) live[k]--; d(o); }; }
        for (let lap = 0; lap < 4; lap++) { rally.start('endless'); for (let s = 50; s < 3000; s += 6) { rally.place(s, 20); w.render(1 / 60); } out.push('버퍼 ' + live.버퍼 + ' 질감 ' + live.질감); }
        return out; })()`);
    });
    // 첫 바퀴는 처음 만드는 것이 있어서 늘어요. 그 뒤로는 그대로여야 해요.
    if (new Set(laps.slice(1)).size > 1) process.exitCode = 1;
    console.log(laps.join(' | '));
  },
};

const [job, ...args] = process.argv.slice(2);
if (!Object.hasOwn(jobs, job)) { console.log(`할 일: ${Object.keys(jobs).join(', ')}`); process.exit(1); }
await jobs[job](...args);

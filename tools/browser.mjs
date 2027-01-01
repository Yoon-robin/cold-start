// 화면에 안 띄운 진짜 브라우저를 임시 프로필로 열어, 개발 서버의 게임을 다뤄요.
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const BRAVE = process.env.BROWSER ?? 'C:/Program Files/BraveSoftware/Brave-Browser/Application/brave.exe';
const LIMIT = 45_000;
export const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

export const SIZE = {
  pc: { width: 1440, height: 810, deviceScaleFactor: 1, mobile: false },
  tall: { width: 393, height: 740, deviceScaleFactor: 2, mobile: true },
  wide: { width: 844, height: 390, deviceScaleFactor: 2, mobile: true },
  /** 가장 좁은 휴대폰. 글씨를 키운 보통 휴대폰도 같은 배치가 돼요. */
  thin: { width: 320, height: 568, deviceScaleFactor: 2, mobile: true },
};
/** 아이폰을 눕히면 어느 쪽으로 눕혀도 양옆이 카메라 섬만큼 비워야 할 자리예요. */
export const INSETS = { wide: { top: 0, left: 59, right: 59, bottom: 21 } };

/** 브라우저가 늦게 놓아서 못 지운 프로필이 하나에 50 MB씩 쌓여요. 한 시간이 지나 아무도 안 쓰는 것을 다음 번에 치워요. */
function clearLeftovers() {
  for (const name of readdirSync(tmpdir())) if (/^cold-start-\w{6}$/.test(name)) {
    const path = join(tmpdir(), name);
    try { if (Date.now() - statSync(path).mtimeMs > 3_600_000) rmSync(path, { recursive: true, force: true }); } catch { /* 아직 쓰는 중이면 그다음에 치워요 */ }
  }
}

/** 게임을 열고 할 일을 한 뒤 브라우저를 닫아요. 페이지 오류는 errors에 모여요. */
export async function visit({ size = 'pc', code = 1234, quality, url = process.env.URL ?? 'http://localhost:5183' }, work) {
  clearLeftovers();
  const profile = mkdtempSync(join(tmpdir(), 'cold-start-'));
  const child = spawn(BRAVE, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--mute-audio', '--use-angle=d3d11', '--window-size=1920,1167', '--autoplay-policy=no-user-gesture-required', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  // 함께 연 다른 화면이 틀려서 도구가 먼저 끝나도 브라우저가 남지 않게 해요.
  // 윈도우에서는 창만 끄면 네트워크 프로세스가 남아, 바쁠 때는 방 연결과 프로필을 한참 더 쥐고 있어요. 딸린 것까지 같이 꺼요.
  const close = () => { if (child.exitCode !== null) return; if (process.platform !== 'win32' || spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' }).status) child.kill(); };
  process.once('exit', close);
  try {
    const port = await new Promise((done, fail) => {
      let text = '';
      child.stderr.on('data', (d) => { text += d; const m = /DevTools listening on ws:\/\/[^:]+:(\d+)/.exec(text); if (m) done(m[1]); });
      child.on('exit', () => fail(new Error('브라우저가 바로 꺼졌어요')));
      setTimeout(() => fail(new Error('브라우저가 열리지 않아요')), 20_000).unref();
    });
    // 바쁠 때는 탭이 포트보다 늦게 떠요.
    let page;
    for (let i = 0; !page; i++) {
      if (i > 100) throw new Error('브라우저 탭이 10초 안에 뜨지 않아요');
      page = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === 'page');
      if (!page) await sleep(100);
    }
    const socket = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((done) => { socket.onopen = done; });
    const waiting = new Map(), listeners = new Map(), errors = [];
    let id = 0;
    socket.onmessage = ({ data }) => {
      const m = JSON.parse(data);
      if (m.id) { waiting.get(m.id)?.(m); waiting.delete(m.id); }
      else if (listeners.has(m.method)) listeners.get(m.method)(m.params);
      else if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
      else if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push(m.params.args.map((a) => a.value ?? a.description).join(' '));
    };
    // 화면이 새로 열리면 답이 영영 안 올 수 있어서 기다리는 시간에 끝을 둬요.
    const call = (method, params = {}) => new Promise((done, fail) => {
      const n = ++id, timer = setTimeout(() => fail(new Error(`${method}의 답이 ${LIMIT / 1000}초 동안 없어요`)), LIMIT);
      waiting.set(n, (m) => { clearTimeout(timer); if (m.error) fail(new Error(`${method}: ${m.error.message}`)); else done(m.result); });
      socket.send(JSON.stringify({ id: n, method, params }));
    });
    const run = async (expression) => {
      const { result, exceptionDetails } = await call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true });
      if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
      return result.value;
    };
    const capture = async () => (await call('Page.captureScreenshot', { format: 'jpeg', quality: 88 })).data;
    /** 사진 여러 장을 한 장으로 붙여요. */
    const stitch = async (pictures, columns, width = 1920) => {
      // 게임이 도는 채로 페이지를 갈면 없어진 메뉴를 찾다가 게임에는 없는 오류가 적혀요.
      await run('window.requestAnimationFrame = () => 0; new Promise((r) => setTimeout(r, 50))');
      const { frameTree } = await call('Page.getFrameTree');
      await call('Emulation.setDeviceMetricsOverride', { width, height: 400, deviceScaleFactor: 1, mobile: false });
      const cells = pictures.map(({ data, name }) => `<figure><img src="data:image/jpeg;base64,${data}"><figcaption>${name}</figcaption></figure>`).join('');
      await call('Page.setDocumentContent', { frameId: frameTree.frame.id, html: `<style>body{margin:0;background:#000;display:grid;grid-template-columns:repeat(${columns},1fr);gap:4px}figure{margin:0;position:relative}img{width:100%;display:block}figcaption{position:absolute;right:0;bottom:0;background:#000b;color:#fff;font:13px sans-serif;padding:2px 6px}</style>${cells}` });
      const height = await run('Promise.all([...document.images].map(i=>i.decode())).then(()=>document.body.scrollHeight)');
      await call('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
      return capture();
    };
    await call('Page.enable'); await call('Runtime.enable');
    await call('Emulation.setFocusEmulationEnabled', { enabled: true });
    await call('Emulation.setDeviceMetricsOverride', SIZE[size]);
    if (INSETS[size]) await call('Emulation.setSafeAreaInsetsOverride', { insets: INSETS[size] });
    if (SIZE[size].mobile) await call('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
    if (quality) await call('Page.addScriptToEvaluateOnNewDocument', { source: `localStorage.setItem('cold-start.settings', JSON.stringify({ quality: '${quality}' }))` });
    await call('Page.navigate', { url: `${url.replace(/\/$/, '')}/#${code}` });
    // 측정 도구(rally)는 개발 서버에만 있고, 로딩이 걷힌 뒤에 떠요.
    for (let i = 0; ; i++) {
      if (i > 200) throw new Error('게임이 20초 안에 열리지 않아요');
      if (await run(`Boolean(document.querySelector('#loading.done') && (window.rally || location.hostname !== 'localhost'))`).catch(() => false)) break;
      await sleep(100);
    }
    // 따로 받는 나무까지 심어야 같은 그림이 나와요.
    await run('window.rally?.world?.dressed?.then(() => 1)');
    const value = await work({ call, run, capture, stitch, errors, on: (method, listener) => listeners.set(method, listener) });
    if (errors.length) console.log('페이지 오류', errors.slice(0, 5));
    return value;
  } finally {
    const gone = new Promise((done) => child.once('exit', done));
    process.off('exit', close);
    close();
    await Promise.race([gone, sleep(3000)]);
    await sleep(300);
    try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch (error) { console.log('임시 프로필을 못 지웠어요:', error.code); }
  }
}

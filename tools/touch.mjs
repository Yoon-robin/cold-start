// 터치 단추가 뜬 달리는 화면의 겹침을 보통 글씨와 1.5배로 재요(look.mjs walk는 키보드로 달려서 터치 단추를 못 봐요): node tools/touch.mjs [tall,thin,wide,low,pad] [단추 크기 1]
import { mkdirSync, writeFileSync } from 'node:fs'; import { SIZE, sleep, visit } from './browser.mjs';
SIZE.pad = { width: 820, height: 1180, deviceScaleFactor: 1, mobile: true }; SIZE.low = { width: 667, height: 320, deviceScaleFactor: 2, mobile: true };
mkdirSync('shots', { recursive: true });
for (const size of (process.argv[2] ?? 'tall,thin,wide,low,pad').split(',')) for (const scale of [1, 1.5]) await visit({ size, quality: 'low' }, async ({ call, run, capture, errors }) => {
  await call('Page.setFontSizes', { fontSizes: { standard: 16 * scale, fixed: Math.round(13 * scale) } });
  await run(`document.documentElement.style.setProperty('--thumb', ${process.argv[3] ?? 1})`);
  // 소개 카드가 떠 있는 동안에는 단추가 안 보여요. 넘기고 달리는 데서 재요.
  await run(`document.querySelector('.way').click()`); await sleep(900);
  await run(`document.getElementById('stage').dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1, pointerType: 'touch', bubbles: true }))`).catch(() => {});
  await run(`rally.place(300, 14, 0)`); await sleep(700);
  if (await run(`document.documentElement.classList.contains('opening') || getComputedStyle(document.getElementById('touch')).opacity !== '1'`)) throw new Error('단추가 안 보여요');
  const check = () => run(`(() => { const parts = { 핸들: '#touch p', 글: '#touch small', 속도: '.speed', 안내: '#hint', 왼쪽: '[data-pedal=left]', 브레이크: '[data-pedal=brake]', 가속: '[data-pedal=gas]', 손브레이크: '[data-pedal=hand]', 시간: '.trip', 멈춤: '#pauseButton' }, box = {}, out = [];
    for (const [n, q] of Object.entries(parts)) { const e = document.querySelector(q); if (!e || e.hidden || !e.getClientRects().length) continue; const r = document.createRange(); r.selectNodeContents(e); const b = n === '글' ? r.getBoundingClientRect() : e.getBoundingClientRect(); box[n] = b; if (b.left < -1 || b.right > innerWidth + 1 || b.top < -1 || b.bottom > innerHeight + 1) out.push(n + ' 화면 밖'); }
    const k = Object.keys(box); k.forEach((a, i) => k.slice(i + 1).forEach((b) => { const p = box[a], q = box[b], w = Math.min(p.right, q.right) - Math.max(p.left, q.left), h = Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top); if (w > 1 && h > 1) out.push(a + '×' + b + ' ' + Math.round(w) + 'x' + Math.round(h)); })); return out.join(', ') || '없음'; })()`);
  console.log(size, scale, '겹침', await check(), errors.length || ''); writeFileSync(`shots/touch-${size}-${scale}.jpg`, Buffer.from(await capture(), 'base64'));
}); process.exit(0);

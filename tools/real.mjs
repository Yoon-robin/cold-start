// 진짜 밤길 사진과 견주는 장면 여덟. 늘 같은 길, 자리, 빠르기, 우연으로 찍고 밝기를 적어요. 진짜 쪽 숫자와 까닭은 docs/REALISM.md에 있어요.
//   node tools/real.mjs 이름 [장면,…]      → shots/real/이름/장면.jpg. URL=…로 다른 버전도 찍어요
import { mkdirSync, writeFileSync } from 'node:fs';
import { sleep, visit } from './browser.mjs';

const SCENES = {
  start: { code: 1234, s: 75, speed: 20 },
  lamp: { code: 1234, s: 1500, speed: 17 },
  dark: { code: 3377, s: 2040, speed: 17 },
  bend: { code: 6160, s: 2720, speed: 14 },
  plain: { code: 9001, s: 1700, speed: 20 },
  tunnel: { code: 1234, s: 830, speed: 20 },
  hood: { code: 4242, s: 2200, speed: 17, view: 'hood' },
  replay: { code: 1234, s: 1100, speed: 18 },
};
/** 운전석에서 본 화면의 자리(0..1): 왼쪽, 위, 오른쪽, 아래 */
const PLACES = { '하늘과 숲': [0.36, 0.05, 0.62, 0.33], '비춘 길': [0.42, 0.47, 0.72, 0.56], '대시보드 위': [0.69, 0.61, 0.96, 0.68], '문': [0.17, 0.72, 0.28, 0.95] };
const [name = 'now', only] = process.argv.slice(2), out = new URL(`../shots/real/${name}/`, import.meta.url);
const wanted = only ? only.split(',') : Object.keys(SCENES);
mkdirSync(out, { recursive: true });

/** 자리마다 가운데 밝기(0~255), 16보다 어두운 몫, 파랑에서 빨강을 뺀 값 */
const TONE = (picture) => `(async () => { const image = await createImageBitmap(await (await fetch('data:image/jpeg;base64,${picture}')).blob()), canvas = new OffscreenCanvas(image.width, image.height), g = canvas.getContext('2d'); g.drawImage(image, 0, 0);
  return Object.entries(${JSON.stringify(PLACES)}).map(([place, [l, t, r, b]]) => { const { data } = g.getImageData(l * image.width, t * image.height, (r - l) * image.width, (b - t) * image.height), light = []; let blue = 0;
    for (let i = 0; i < data.length; i += 4) { light.push(.2126 * data[i] + .7152 * data[i + 1] + .0722 * data[i + 2]); blue += data[i + 2] - data[i]; }
    light.sort((a, b) => a - b); return place + ' ' + light[light.length >> 1].toFixed(0) + ' (까만 몫 ' + (light.filter((v) => v < 16).length / light.length * 100).toFixed(0) + '%, 파랑 ' + (blue / light.length).toFixed(0) + ')'; }).join(' · '); })()`;

for (const code of new Set(wanted.map((key) => SCENES[key].code))) {
  await visit({ code, quality: 'high' }, async ({ run, call, capture, errors }) => {
    await call('Emulation.setDeviceMetricsOverride', { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });
    await sleep(900);
    await run(`window.requestAnimationFrame = () => 0; document.head.append(Object.assign(document.createElement('style'), { textContent: '#hud,#menu,#result,#toast,#touch,#result *,#menu *{visibility:hidden!important}' }));
      window.seed = () => { let a = 7; Math.random = () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }; 1`);
    for (const key of wanted.filter((k) => SCENES[k].code === code)) {
      const { s, speed, view = 'cabin' } = SCENES[key];
      if (key === 'replay') {
        await run(`(async () => { seed(); const { Tape } = await import('/src/sim/tape.ts'); rally.start('sprint'); for (let i = 0; i < 150; i++) rally.frame(1 / 60); rally.place(${s}, ${speed}, 0); rally.ride(.5); const tape = new Tape();
          for (let i = 0; i < 60 * 12; i++) { rally.frame(1 / 60); tape.record(rally.drive, 1 / 60); } rally.world.play(tape); for (let i = 0; i < 300; i++) rally.world.render(1 / 60); return 1; })()`);
      } else await run(`seed(); rally.start('sprint'); rally.world.view = '${view}'; rally.place(${s}, ${speed}); rally.ride(.6); for (let i = 0; i < 80; i++) rally.frame(1 / 60); 1`);
      await sleep(500);
      const picture = await capture();
      writeFileSync(new URL(`${key}.jpg`, out), Buffer.from(picture, 'base64'));
      console.log(key.padEnd(7), view === 'cabin' && key !== 'replay' ? await run(TONE(picture)) : '');
    }
    if (errors.length) console.log(code, errors);
  });
}
console.log('진짜 사진  하늘과 숲 7~28 · 비춘 길 160 (파랑 -23~-32) · 대시보드 5~18 (파랑 -1~+4)');
process.exit(0);

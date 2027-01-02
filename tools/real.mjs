// 진짜 밤길 사진과 견주는 장면. 늘 같은 길, 자리, 빠르기, 우연으로 찍고 밝기를 적어요. 옛것과 새것의 자리와 빠르기가 같아야 견줄 수 있어요. 진짜 쪽 숫자와 묻는 법은 docs/REALISM.md에 있어요.
//   node tools/real.mjs 이름 [묶음 road] [장면,…]      → shots/real/이름/장면.jpg. 한 묶음에 75초쯤. URL=…로 다른 버전도 찍어요
//   묶음: road(버전끼리 견주는 자), woods(숲과 절개지), village(마을), mixed(나무와 창), crowd(관중 바로 앞), rocks(절개지를 천천히 지날 때), snow(보닛에서 본 눈길), replay(밖에서 본 차), moon(달밤의 그림자), tiles(메뉴 타일 사진. 찍은 뒤 ffmpeg -i 장면.jpg -vf scale=960:540 -quality 62 public/tile-장면.webp)
import { mkdirSync, writeFileSync } from 'node:fs';
import { sleep, visit } from './browser.mjs';

const SETS = {
  road: {
    start: { code: 261230, s: 190, speed: 20 }, lamp: { code: 1234, s: 560, speed: 17 }, dark: { code: 270101, s: 2125, speed: 17 }, bend: { code: 261230, s: 640, speed: 14 },
    plain: { code: 261231, s: 300, speed: 20 }, tunnel: { code: 261231, s: 640, speed: 20 }, hood: { code: 261231, s: 990, speed: 17, view: 'hood' }, replay: { code: 1234, s: 1100, speed: 18 },
  },
  woods: {
    start: { code: 261230, s: 455, speed: 17 }, lamp: { code: 1234, s: 400, speed: 14 }, dark: { code: 270101, s: 700, speed: 17 }, bend: { code: 3377, s: 350, speed: 17 },
    plain: { code: 4242, s: 905, speed: 14 }, tunnel: { code: 261228, s: 800, speed: 17 }, hood: { code: 3377, s: 300, speed: 14, view: 'hood' }, replay: { code: 261230, s: 440, speed: 16 },
  },
  village: {
    start: { code: 261230, s: 150, speed: 14 }, lamp: { code: 1234, s: 545, speed: 14 }, dark: { code: 270101, s: 1715, speed: 14 }, bend: { code: 261231, s: 205, speed: 14 },
    plain: { code: 261230, s: 290, speed: 14 }, tunnel: { code: 261228, s: 2480, speed: 14 }, hood: { code: 261231, s: 320, speed: 14, view: 'hood' }, replay: { code: 270101, s: 1800, speed: 14 },
  },
  mixed: {
    start: { code: 261230, s: 630, speed: 17 }, lamp: { code: 1234, s: 545, speed: 14 }, dark: { code: 270101, s: 700, speed: 17 }, bend: { code: 3377, s: 350, speed: 17 },
    plain: { code: 261231, s: 186, speed: 14 }, tunnel: { code: 261231, s: 635, speed: 17 }, hood: { code: 261231, s: 258, speed: 14, view: 'hood' }, replay: { code: 261230, s: 440, speed: 16 },
  },
  // 관중이 또렷이 보이는 때는 출발을 기다릴 때와 결승선, 천천히 지날 때예요. 빨리 달리면 번져서 차이가 안 보여요.
  crowd: {
    start: { code: 261230, s: 6, speed: 0 }, lamp: { code: 1234, s: 6, speed: 0 }, dark: { code: 270101, s: 706, speed: 2 }, bend: { code: 3377, s: 298, speed: 2 },
    plain: { code: 261231, s: 6, speed: 0 }, tunnel: { code: 261231, s: 212, speed: 2 }, hood: { code: 1234, s: 572, speed: 2, view: 'hood' }, replay: { code: 261230, s: 690, speed: 14, at: .9 },
  },
  rocks: {
    start: { code: 261230, s: 596, speed: 3 }, lamp: { code: 1234, s: 655, speed: 3 }, dark: { code: 261231, s: 84, speed: 3 }, bend: { code: 3377, s: 350, speed: 3 },
    plain: { code: 261230, s: 800, speed: 3 }, tunnel: { code: 270101, s: 600, speed: 3 }, hood: { code: 3377, s: 340, speed: 3, view: 'hood' }, replay: { code: 3377, s: 345, speed: 14, at: 1.5 },
  },
  // 여덟 장 모두 다시 보기라 이름은 자리일 뿐이에요. at(초)은 테이프의 어디를 찍는지예요.
  replay: {
    start: { code: 1234, s: 1100, speed: 18, at: 1 }, lamp: { code: 1234, s: 1100, speed: 18, at: 3.3 }, dark: { code: 1234, s: 1100, speed: 18, at: 5.5 }, bend: { code: 270101, s: 1800, speed: 14, at: 1.7 },
    plain: { code: 261231, s: 300, speed: 18, at: 2.5 }, tunnel: { code: 270101, s: 1800, speed: 14, at: 5.3 }, hood: { code: 261230, s: 440, speed: 16, at: 5 }, replay: { code: 261231, s: 300, speed: 18, at: 6.7 },
  },
  // 눈길이 화면의 반인 보닛 시점만. 길의 결과 바퀴 자국을 볼 때 써요.
  snow: {
    start: { code: 261230, s: 520, speed: 14, view: 'hood' }, lamp: { code: 1234, s: 560, speed: 14, view: 'hood' }, dark: { code: 261231, s: 300, speed: 14, view: 'hood' }, bend: { code: 270101, s: 2125, speed: 14, view: 'hood' },
    plain: { code: 4242, s: 905, speed: 14, view: 'hood' }, tunnel: { code: 261228, s: 800, speed: 17, view: 'hood' }, hood: { code: 3377, s: 300, speed: 14, view: 'hood' }, replay: { code: 261230, s: 190, speed: 17 },
  },
  // 달밤만. 나무와 난간의 그림자가 길과 눈둑에 지는 자리예요.
  moon: {
    start: { code: 261231, s: 300, speed: 14 }, lamp: { code: 4242, s: 905, speed: 14 }, dark: { code: 261228, s: 400, speed: 14 }, bend: { code: 261231, s: 900, speed: 14 },
    plain: { code: 4242, s: 420, speed: 14 }, tunnel: { code: 261228, s: 1300, speed: 14 }, hood: { code: 4242, s: 1500, speed: 14, view: 'hood' }, replay: { code: 261231, s: 300, speed: 18, at: 2.5 },
  },
  // 메뉴의 네 타일에 까는 사진(public/tile-*.webp). lead는 뒤쫓는 눈보라까지의 거리(m)예요. 960×540으로 줄이고, sprint는 왼쪽 위를 잘라(0, 40 ~ 1216, 724) 차가 지도 선의 오른쪽에 오게 해요.
  tiles: { sprint: { code: 1234, s: 1100, speed: 18, at: 1 }, endless: { code: 270101, s: 1800, speed: 14, at: 1.7, lead: 14 }, free: { code: 261230, s: 440, speed: 16, at: 5 }, party: { code: 1234, s: 1100, speed: 18, at: 3.3 } },
};
/** 운전석에서 본 화면의 자리(0..1): 왼쪽, 위, 오른쪽, 아래 */
const PLACES = { '하늘과 숲': [0.36, 0.05, 0.62, 0.33], '비춘 길': [0.42, 0.47, 0.72, 0.56], '대시보드 위': [0.69, 0.61, 0.96, 0.68], '문': [0.17, 0.72, 0.28, 0.95] };
const [name = 'now', set = 'road', only] = process.argv.slice(2), SCENES = SETS[set], out = new URL(`../shots/real/${name}/`, import.meta.url);
if (!SCENES) throw new Error(`묶음은 ${Object.keys(SETS).join(', ')} 가운데 하나예요`);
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
    await run(`window.requestAnimationFrame = () => 0; document.head.append(Object.assign(document.createElement('style'), { textContent: '#hud,#menu,#result,#toast,#touch,#last,#result *,#menu *{visibility:hidden!important}' }));
      window.seed = () => { let a = 7; Math.random = () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }; 1`);
    for (const key of wanted.filter((k) => SCENES[k].code === code)) {
      const { s, speed, view = 'cabin', at = 5, lead = 0 } = SCENES[key], isReplay = key === 'replay' || set === 'replay' || set === 'tiles';
      if (isReplay) {
        // 테이프는 그리지 않고 달려서 담고, 눈가루가 자리를 잡게 찍기 0.8초 앞에서부터만 그려요.
        await run(`(async () => { seed(); const { Tape } = await import('/src/sim/tape.ts'), { botInput } = await import('/test/bot.ts'); rally.start('sprint'); rally.world.stand = null; for (let i = 0; i < 5; i++) rally.frame(1 / 60); rally.place(${s}, ${speed}, 0); const tape = new Tape(), { drive } = rally;
          drive.started = true; for (let i = 0; i < 60 * 12; i++) { drive.step(botInput(drive, .5), 1 / 60); tape.record(drive, 1 / 60); } rally.world.play(tape); rally.world.replay.at = ${at} - .8; if (${lead}) { const { front } = rally.world, update = front.update.bind(front); front.update = (dt, road, at, show, ...rest) => update(dt, road, rally.world.seen.spot.s - ${lead}, 1, ...rest); } for (let i = 0; i < 48; i++) { if (${lead}) rally.world.blow = .55; rally.world.render(1 / 60); } return 1; })()`);
      } else await run(`seed(); rally.start('sprint'); rally.drive.hold?.(0); rally.world.view = '${view}'; rally.world.skipOpening?.(); rally.place(${s}, ${speed}); rally.ride(.6); for (let i = 0; i < 80; i++) rally.frame(1 / 60); 1`);
      await sleep(500);
      const picture = await capture();
      writeFileSync(new URL(`${key}.jpg`, out), Buffer.from(picture, 'base64'));
      const where = await run(`(({ spot, speed }) => spot.s.toFixed(1) + ' m ' + speed.toFixed(2) + ' m/s')(${isReplay ? 'rally.world.seen' : 'rally.drive'})`);
      console.log(key.padEnd(7), where, view === 'cabin' && !isReplay ? await run(TONE(picture)) : '');
    }
    if (errors.length) console.log(code, errors);
  });
}
console.log('진짜 사진  하늘과 숲 7~28 · 비춘 길 160 (파랑 -23~-32) · 대시보드 5~18 (파랑 -1~+4)');
process.exit(0);

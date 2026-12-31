// 게임 화면으로 public/의 그림을 만들어요. 개발 서버(5183)를 켜 두고 써요. 메뉴의 배치나 차의 모습을 바꿨으면 다시 만들어요.
//   node tools/cover.mjs night [길 번호 261231]   여는 동안 보이는 불 꺼진 차(night.webp, night-tall.webp)
//   node tools/cover.mjs                        링크 미리보기 그림(1200×630)과 홈 화면 아이콘
import { readFileSync, writeFileSync } from 'node:fs';
import { sleep, visit } from './browser.mjs';

const save = (name, data) => { writeFileSync(new URL(`../public/${name}`, import.meta.url), Buffer.from(data, 'base64')); console.log(name); };
const sign = decodeURIComponent(/rel="icon" href="data:image\/svg\+xml,([^"]+)"/.exec(readFileSync(new URL('../index.html', import.meta.url), 'utf8'))[1]);

if (process.argv[2] === 'night') {
  // 구도는 게임(NIGHT)이 정해요. 게임이 그 값으로 사진을 진짜 차의 자리에 맞춰요.
  for (const [name, way, screen, quality] of [['night', 'wide', { deviceScaleFactor: 1, mobile: false }, 68], ['night-tall', 'tall', { deviceScaleFactor: 2, mobile: true }, 60]]) {
    await visit({ code: +(process.argv[3] ?? 261231), quality: 'high' }, async ({ call, run }) => {
      const { width, height, room } = await run(`import('/src/view/stand.ts').then(({ NIGHT }) => NIGHT.${way})`);
      await call('Emulation.setDeviceMetricsOverride', { width, height, ...screen });
      await sleep(1200);
      await run(`window.requestAnimationFrame = () => 0; document.head.append(Object.assign(document.createElement('style'), { textContent: '#menu * { visibility: hidden !important } #menu { background: none !important }' })); dispatchEvent(new Event('resize'));
        rally.world.room = ${JSON.stringify(room)}; rally.world.ignition = -1e9; for (let i = 0; i < 40; i++) { rally.world.stand.now = 0; rally.world.render(1 / 60); } 1`);
      save(`${name}.webp`, (await call('Page.captureScreenshot', { format: 'webp', quality })).data);
    });
  }
  process.exit(0);
}

await visit({ code: 261231, quality: 'high' }, async ({ call, run }) => {
  await call('Emulation.setDeviceMetricsOverride', { width: 1200, height: 630, deviceScaleFactor: 1, mobile: false });
  // 작게 줄어도 읽히게 제목만 크게 남겨요.
  await run(`document.head.append(Object.assign(document.createElement('style'), { textContent: '#menu > :not(h1), #toast { display: none !important } #menu { padding: 56px 64px !important } #menu h1 { font-size: 118px !important }' })); dispatchEvent(new Event('resize')); 1`);
  await sleep(1500);
  await run(`rally.world.room = { x: 0.4, y: 0.24, w: 0.6, h: 0.76 }; 1`);
  await sleep(1000);
  save('cover.jpg', (await call('Page.captureScreenshot', { format: 'jpeg', quality: 86 })).data);
  for (const size of [180, 192, 512]) {
    save(`icon-${size}.png`, await run(`(async () => {
      const image = new Image(); image.src = 'data:image/svg+xml,' + encodeURIComponent(${JSON.stringify(sign)}.replace('<svg ', '<svg width="${size}" height="${size}" ')); await image.decode();
      const canvas = Object.assign(document.createElement('canvas'), { width: ${size}, height: ${size} }), g = canvas.getContext('2d');
      g.fillStyle = '#070d17'; g.fillRect(0, 0, ${size}, ${size}); g.drawImage(image, ${size} * .17, ${size} * .15, ${size} * .66, ${size} * .66);
      return canvas.toDataURL('image/png').split(',')[1]; })()`));
  }
});
process.exit(0);

// 링크 미리보기 그림(1200×630)과 홈 화면 아이콘을 게임 화면과 표지판 그림으로 만들어 public/에 둬요. 개발 서버(5183)를 켜 두고 써요: node tools/cover.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { sleep, visit } from './browser.mjs';

const save = (name, data) => { writeFileSync(new URL(`../public/${name}`, import.meta.url), Buffer.from(data, 'base64')); console.log(name); };
const sign = decodeURIComponent(/rel="icon" href="data:image\/svg\+xml,([^"]+)"/.exec(readFileSync(new URL('../index.html', import.meta.url), 'utf8'))[1]);

await visit({}, async ({ call, run }) => {
  await call('Emulation.setDeviceMetricsOverride', { width: 1200, height: 630, deviceScaleFactor: 1, mobile: false });
  // 작게 줄어도 읽히게 제목만 크게 남겨요.
  await run(`document.head.append(Object.assign(document.createElement('style'), { textContent: '#menu > :not(h1), #toast { display: none !important } #menu { justify-content: center !important } #menu h1 { font-size: 176px !important }' })); dispatchEvent(new Event('resize')); 1`);
  await sleep(2500);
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

// 받은 절벽 바위 모델 둘을 게임이 쓸 그림 한 장(public/rocks.webp)과 정점 묶음(public/rocks.bin), 차례표(src/view/rocks.json)로 구워요. 굽는 쪽은 rocks.page.js예요.
//   node tools/rocks.mjs          개발 서버(5183)를 켜 두고 써요. 원본은 reference/rocks/(git 밖)의 cliff7.glb와 cliff18.glb예요. 받는 곳은 README "빌려 쓴 것"에 있어요.
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { visit } from './browser.mjs';
await visit({ quality: 'low' }, async ({ run, errors }) => {
  const { image, bytes, grid, count, info } = await run(`import('/tools/rocks.page.js').then((page) => page.pack('/reference/rocks'))`);
  const files = { 'public/rocks.webp': Buffer.from(image, 'base64'), 'public/rocks.bin': Buffer.from(bytes, 'base64') }, hash = createHash('sha256');
  for (const [name, data] of Object.entries(files)) { writeFileSync(name, data); hash.update(data); console.log(name, `${(data.length / 1024).toFixed(0)} KB`); }
  writeFileSync('src/view/rocks.json', `${JSON.stringify({ tag: hash.digest('hex').slice(0, 8), grid, count }, null, 2)}\n`);
  console.log(info.join('\n'));
  if (errors.length) console.log(errors);
});
process.exit(0);

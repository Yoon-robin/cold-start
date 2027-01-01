// 받은 모델의 잔가지와 껍질 사진으로 전나무 넷과 소나무 넷을 지어 그림 한 장(public/trees.webp)과 정점 묶음(public/trees.bin), 차례표(src/view/trees.json)로 구워요. 굽는 쪽은 trees.page.js예요.
//   node tools/trees.mjs          개발 서버(5183)를 켜 두고 써요. 원본은 reference/trees/(git 밖)의 forest.glb와 spruce.glb예요. 받는 곳은 README "빌려 쓴 것"에 있어요.
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { visit } from './browser.mjs';
await visit({ quality: 'low' }, async ({ run, errors }) => {
  const { image, bytes, shapes } = await run(`import('/tools/trees.page.js').then((page) => page.pack(['/reference/trees/forest.glb', '/reference/trees/spruce.glb']))`);
  const files = { 'public/trees.webp': Buffer.from(image, 'base64'), 'public/trees.bin': Buffer.from(bytes, 'base64') }, hash = createHash('sha256');
  for (const [name, data] of Object.entries(files)) { writeFileSync(name, data); hash.update(data); console.log(name, `${(data.length / 1024).toFixed(0)} KB`); }
  writeFileSync('src/view/trees.json', `${JSON.stringify({ tag: hash.digest('hex').slice(0, 8), shapes }, null, 2).replace(/\[\s+(\d+),\s+(\d+)\s+\]/g, '[$1, $2]')}\n`);
  for (const [name, [points, index]] of Object.entries(shapes)) console.log(name.padEnd(8), `삼각형 ${index / 3}, 정점 ${points}`);
  if (errors.length) console.log(errors);
});
process.exit(0);

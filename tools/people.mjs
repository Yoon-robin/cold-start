// 받은 사람 모델을 겨울 관중으로 바꿔, 게임이 쓸 그림 한 장(public/people.webp)과 정점 묶음(public/people.bin), 차례표(src/view/people.json)로 구워요. 굽는 쪽은 people.page.js예요.
//   node tools/people.mjs [look]     개발 서버(5183)를 켜 두고 써요. 원본은 reference/people/walkers.glb(git 밖)이고 받는 곳은 README "빌려 쓴 것"에 있어요. look을 주면 굽지 않고 자세마다 줄지어 그린 그림만 shots/people.jpg에 남겨요
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { visit } from './browser.mjs';
const SOURCE = '/reference/people/walkers.glb';
await visit({ quality: 'low' }, async ({ run, errors }) => {
  const ask = (what) => run(`import('/tools/people.page.js').then((page) => page.${what}('${SOURCE}'))`);
  if (process.argv[2] === 'look') {
    const { info, png } = await ask('sheet');
    mkdirSync('shots', { recursive: true }); writeFileSync('shots/people.jpg', Buffer.from(png, 'base64')); console.log(info.join('\n'));
  } else {
    const { image, bytes, rows, people } = await ask('pack');
    const files = { 'public/people.webp': Buffer.from(image, 'base64'), 'public/people.bin': Buffer.from(bytes, 'base64') }, hash = createHash('sha256');
    for (const [name, data] of Object.entries(files)) { writeFileSync(name, data); hash.update(data); console.log(name, `${(data.length / 1024).toFixed(0)} KB`); }
    writeFileSync('src/view/people.json', `${JSON.stringify({ tag: hash.digest('hex').slice(0, 8), rows, people }, null, 2).replace(/\[\s+(\d+),\s+(\d+),\s+(\d+)\s+\]/g, '[$1, $2, $3]')}\n`);
    for (const [points, index, moving] of people) console.log(`삼각형 ${index / 3}, 정점 ${points}, 팔을 따라 움직이는 정점 ${moving}`);
  }
  if (errors.length) console.log(errors);
});
process.exit(0);

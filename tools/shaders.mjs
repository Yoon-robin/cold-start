// 빌드한 파일의 셰이더가 다 만들어지는지 봐요. 셰이더가 깨지면 그 물건만 조용히 안 그려져요(유리가 사라져도 시험은 통과해요).
//   node tools/shaders.mjs [폴더] [옛 폴더]   → 옛 빌드를 주면 셰이더가 같은지도 견줘요(빌드 설정만 바꿨을 때)
import { createServer } from 'node:http';
import { existsSync, readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { sleep, visit } from './browser.mjs';

const [folder = 'dist', older] = process.argv.slice(2);
const HOOK = `<script>window.shaders = []; window.broken = [];
  { const own = WebGL2RenderingContext.prototype, { shaderSource, compileShader } = own;
    own.shaderSource = function (shader, text) { shaders.push(text); return shaderSource.call(this, shader, text); };
    own.compileShader = function (shader) { compileShader.call(this, shader); if (!this.getShaderParameter(shader, this.COMPILE_STATUS)) broken.push(this.getShaderInfoLog(shader)); }; }</script>`;
/** 주석과 빈칸을 뺀 셰이더. #으로 시작하는 줄은 줄바꿈까지 뜻이 있어요. */
const bare = (text) => text.replace(/\/\*[^]*?\*\//g, '').split('\n').map((line) => line.replace(/\/\/.*/, '').replace(/\s+/g, ''))
  .map((line) => (line[0] === '#' ? `\n${line}\n` : line)).join('').replace(/\n+/g, '\n');

async function read(from) {
  const page = readFileSync(`${from}/index.html`, 'utf8').replace('<head>', `<head>${HOOK}`);
  const server = createServer(({ url }, reply) => {
    const path = new URL(url, 'http://localhost').pathname, file = `${from}/${basename(path)}`;
    if (path === '/') reply.setHeader('content-type', 'text/html; charset=utf-8').end(page);
    else if (existsSync(file)) reply.end(readFileSync(file));
    else reply.writeHead(404).end();
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  try {
    return await visit({ url: `http://127.0.0.1:${server.address().port}` }, async ({ run, errors }) => {
      await run(`document.getElementById('go')?.click()`);
      await sleep(3000);
      const all = await run('shaders'), broken = await run('broken');
      console.log(`${from}: 셰이더 ${all.length}개, 못 만든 것 ${broken.length}개, 페이지 오류 ${errors.length}개`);
      for (const why of broken) console.log(why.slice(0, 600));
      if (!all.length || broken.length || errors.length) process.exitCode = 1;
      return all.map(bare);
    });
  } finally { server.close(); }
}

const now = await read(folder);
if (older) {
  const before = await read(older), gone = before.filter((text) => !now.includes(text)), added = now.filter((text) => !before.includes(text));
  console.log(`옛것에만 ${gone.length}개, 새것에만 ${added.length}개`);
  if (gone.length + added.length) process.exitCode = 1;
  if (gone.length && added.length) { let i = 0; while (gone[0][i] === added[0][i]) i++; console.log('옛:', gone[0].slice(i - 60, i + 80), '\n새:', added[0].slice(i - 60, i + 80)); }
}
process.exit();

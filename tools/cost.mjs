// 장면을 멈춰 놓고 한 장 그리는 시간(ms)을 재요. PC가 바빠도 견줄 수 있어요. 옛 버전과는 번갈아 재요.
//   node tools/cost.mjs [크기 pc] [화질 high] [길:자리,…] [시점 cabin]      → 빠른 쪽 10% / 가운데 / 그리는 번 / 삼각형. URL=…로 다른 버전
import { visit } from './browser.mjs';
const [size = 'pc', quality = 'high', shots = '261231:300,261230:460,3377:360,1234:560', view = 'cabin'] = process.argv.slice(2);
await visit({ size, quality, code: +shots.split(':')[0] }, async ({ run, call }) => {
  await run(`(async () => { window.requestAnimationFrame = () => 0; window.bot = (await import('/test/bot.ts')).botInput; })()`);
  let last;
  for (const shot of shots.split(',')) {
    const [code, place] = shot.split(':').map(Number);
    if (code !== last) await run(`location.hash === '#${code}' || (location.hash = '#${code}'); new Promise((r) => setTimeout(r, 80))`);
    const out = await run(`(() => { rally.start('sprint'); rally.world.view = '${view}'; rally.input.read = () => bot(rally.drive, 1); for (let i = 0; i < ${code === last ? 20 : 150}; i++) rally.frame(1/60); rally.place(${place}, 20, 0); for (let i = 0; i < 40; i++) rally.frame(1/60);
      const w = rally.world, r = w.renderer, gl = r.getContext(), px = new Uint8Array(4), times = []; r.info.autoReset = false; r.info.reset(); w.post.composer.render(1/60); const { calls, triangles } = r.info.render; r.info.autoReset = true;
      for (let i = 0; i < 160; i++) { const t = performance.now(); w.post.composer.render(1/60); gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); times.push(performance.now() - t); }
      times.sort((a, b) => a - b); return [times[16].toFixed(1), times[80].toFixed(1), calls + '번', Math.round(triangles / 1000) + 'k'].join(' / '); })()`);
    last = code; console.log(shot.padEnd(12), out);
  }
});
process.exit(0);

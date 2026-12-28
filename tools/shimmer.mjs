// 자글거림 재기: node tools/shimmer.mjs 폴더 "길:자리[:시점],…" [주소]
// 0.3 m(60 Hz에 65 km/h) 떨어진 두 장을 보통과 가로세로 3배로 촘촘히 그려서, 촘촘한 것과 어긋난 정도가 두 장 사이에 얼마나 바뀌는지 봐요. 0..255의 눈금.
// 폴더/이름.jpg: 왼쪽은 그림, 오른쪽은 바뀐 자리(밝을수록 자글거림). 이름-crop.png는 가장 심한 자리 넷: 위가 보통, 아래가 촘촘한 것
import { mkdirSync, writeFileSync } from 'node:fs';
import { sleep, visit } from './browser.mjs';
const [out, list, url = 'http://localhost:5183'] = process.argv.slice(2); mkdirSync(out, { recursive: true });
const spots = list.split(',').map((x) => x.split(':'));
for (const code of new Set(spots.map((x) => x[0]))) await visit({ size: 'pc', code: +code, quality: 'high', url }, async ({ run, call, errors }) => {
  await call('Emulation.setDeviceMetricsOverride', { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });
  await sleep(500); await run(`window.requestAnimationFrame = () => 0; 1`); await sleep(300);
  await run(`(() => { const W = 1600, H = 900; rally.start('sprint'); const w = rally.world, p = w.post; p.rush.enabled = false; p.bloom.enabled = false; const m = p.grade.material; m.fragmentShader = m.fragmentShader.replace('* .026', '* 0.'); m.needsUpdate = true; w.scene.remove(w.snowfall.mesh, w.burst.mesh, w.spray.mesh);
    const c2 = new OffscreenCanvas(1, 1), g = c2.getContext('2d', { willReadFrequently: true });
    const shot = (s, n) => { rally.place(s, 0.01); w.rival.group.visible = false; w.renderer.setPixelRatio(n); w.renderer.setSize(W, H); p.resize(W, H, n); w.render(0); w.render(0); c2.width = W * n; c2.height = H * n; g.drawImage(w.renderer.domElement, 0, 0); const d = g.getImageData(0, 0, W * n, H * n).data, o = new Float32Array(W * H * 3);
      for (let y = 0, i = 0; y < H * n; y++) for (let x = 0; x < W * n; x++, i += 4) { const k = ((y / n | 0) * W + (x / n | 0)) * 3; o[k] += d[i]; o[k + 1] += d[i + 1]; o[k + 2] += d[i + 2]; } for (let i = 0; i < o.length; i++) o[i] /= n * n; return o; };
    window.shimmer = (s) => { const a = shot(s, 1), A = shot(s, 3), b = shot(s + .3, 1), B = shot(s + .3, 3), e = new Float32Array(W * H); let sum = 0, off = 0;
      for (let i = 0; i < e.length; i++) { for (let k = i * 3; k < i * 3 + 3; k++) { e[i] += Math.abs((a[k] - A[k]) - (b[k] - B[k])) / 3; off += Math.abs(a[k] - A[k]) / 3; } sum += e[i]; }
      const T = 20, tiles = []; for (let y = 0; y < H; y += T) for (let x = 0; x < W; x += T) { let q = 0; for (let j = 0; j < T; j++) for (let i = 0; i < T; i++) q += e[(y + j) * W + x + i]; tiles.push([q / T / T, x, y]); } tiles.sort((x, y) => y[0] - x[0]);
      const put = (w2, h2, f) => { const c = document.createElement('canvas'); c.width = w2; c.height = h2; f(c.getContext('2d')); return c; }, img = (f) => { const t = new ImageData(W, H); for (let i = 0; i < W * H; i++) { const v = f(i); t.data.set([v[0], v[1], v[2], 255], i * 4); } return createImageBitmap(t); };
      return Promise.all([img((i) => [a[i * 3], a[i * 3 + 1], a[i * 3 + 2]]), img((i) => [A[i * 3], A[i * 3 + 1], A[i * 3 + 2]]), img((i) => { const v = (a[i * 3] + a[i * 3 + 1] + a[i * 3 + 2]) / 9; return [Math.min(255, v + e[i] * 6), v, v]; })]).then(([n, r, h]) => {
        const picks = []; for (const t of tiles) if (picks.every((q) => Math.hypot(q[1] - t[1], q[2] - t[2]) > 200)) { picks.push(t); if (picks.length === 4) break; }
        const map = put(W * 2, H, (g) => { g.drawImage(n, 0, 0); g.drawImage(h, W, 0); }), crop = put(1600, 800, (g) => { g.imageSmoothingEnabled = false; picks.forEach((t, i) => { const x = Math.max(0, Math.min(W - 100, t[1] - 40)), y = Math.max(0, Math.min(H - 100, t[2] - 40)); g.drawImage(n, x, y, 100, 100, i * 400, 0, 396, 396); g.drawImage(r, x, y, 100, 100, i * 400, 400, 396, 396); }); });
        let hi = 0, lo = 0; for (let i = 0; i < e.length; i++) if (i < W * 330) hi += e[i]; else if (i < W * 560) lo += e[i]; return JSON.stringify([hi / W / 330, lo / W / 230, sum / e.length, off / e.length, tiles.slice(0, 36).reduce((q, t) => q + t[0], 0) / 36, map.toDataURL('image/jpeg', .9).slice(23), crop.toDataURL('image/png').slice(22)]); }); }; })()`);
  for (const [c, s, view = 'cabin'] of spots.filter((x) => x[0] === code)) {
    await run(`rally.world.view = '${view}'; rally.place(${s}, 0.01); for (let i = 0; i < 40; i++) rally.world.render(1 / 60); 1`);
    const [hi, lo, e, off, top, map, crop] = JSON.parse(await run(`shimmer(${s})`)), name = `${c}-${s}-${view}`;
    writeFileSync(`${out}/${name}.jpg`, Buffer.from(map, 'base64')); writeFileSync(`${out}/${name}-crop.png`, Buffer.from(crop, 'base64'));
    console.log(name, '나무 ' + hi.toFixed(2), '길 ' + lo.toFixed(2), '전체', e.toFixed(2), '어긋남', off.toFixed(2), '심한 1%', top.toFixed(1));
  }
  if (errors.length) console.log(errors);
}); process.exit(0);

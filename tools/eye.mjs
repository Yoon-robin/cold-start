// 고치는 동안 창 하나를 열어 두고 시키는 자리만 찍어요. 여는 시간이 없어 여섯 장에 6초쯤이에요.
//   node tools/eye.mjs [화질 high] [크기 pc]   뒤에서 켜요. 크기는 browser.mjs의 SIZE에서 골라요(tall은 세로 휴대폰). 25분 뒤에 스스로 꺼져요. 찍기와 끄기는 snap.py
import { createServer } from 'node:http';
import { mkdirSync, writeFileSync } from 'node:fs';
import { visit } from './browser.mjs';
await visit({ size: process.argv[3] ?? 'pc', quality: process.argv[2] ?? 'high' }, async ({ run, call, capture, errors }) => {
  const nap = (ms) => new Promise((r) => setTimeout(r, ms));
  /** 코드를 고치면 페이지가 새로 열려요. 그때만 다시 기다려요. */
  const ready = async () => {
    for (let i = 0; i < 300; i++) {
      const at = await run(`!document.querySelector('#loading.done') || !window.rally ? 0 : window.isStill ? 2 : 1`).catch(() => 0);
      if (at === 2) return;
      if (at === 1) await run(`window.requestAnimationFrame = () => 0; window.isStill = true; rally.world.dressed.then(() => new Promise((r) => setTimeout(r, 80)))`);
      else await nap(100);
    }
    throw new Error('게임이 30초 안에 안 열려요');
  };
  await new Promise((quit) => {
    const server = createServer(async (req, res) => {
      let text = ''; for await (const part of req) text += part;
      if (req.url === '/quit') { res.end('꺼요'); server.close(); return quit(); }
      const from = Date.now(), files = [];
      try {
        const { shots } = JSON.parse(text);
        errors.length = 0;
        mkdirSync('shots/eye/raw', { recursive: true });
        await ready();
        let last;
        for (const { code, s, v = 14, lat = 0, eye = 'cabin', mode = 'sprint', glance = 0, setup = '', probe = '', name, over = '', car = '' } of shots) {
          if (code !== last) await run(`location.hash === '#${code}' || (location.hash = '#${code}'); new Promise((r) => setTimeout(r, 60))`);
          const warm = code === last ? 25 : 130;
          last = s === null ? null : code;
          await run(s === null ? `${setup}; for (let i = 0; i < 40; i++) rally.frame(1 / 60); 1` : `rally.start('${mode}'); rally.world.view = '${eye}'; ${setup}; rally.place(${s}, ${v}, ${lat}); for (let i = 0; i < ${warm}; i++) { if (i === ${warm} - 25) rally.place(${s}, ${v}, ${lat}); rally.world.glance = { x: ${-glance}, y: 0 }; rally.frame(1 / 60); } 1`);
          if (over || car) await run(`(() => { const w = rally.world, r = w.render; w.render = function () {}; const c = w.camera, road = w.drive.road, spot = ${car ? '(x, y, z) => w.body.localToWorld(c.position.clone().set(x, y, z)).toArray()' : `(s, lat, up) => { const p = road.at(s); return [p.x + Math.cos(p.psi) * lat, p.y + up, p.z + Math.sin(p.psi) * lat]; }`}; const [from, to, fov = 50] = ${over || car}; c.position.set(...spot(...from)); c.lookAt(...spot(...to)); c.fov = fov; c.updateProjectionMatrix(); w.sky.mesh.position.copy(c.position); w.post.isCut = true; for (let i = 0; i < 8; i++) w.post.render(1 / 60, 1, [], null, null, w.fog.color); delete w.render; return 1; })()`);
          if (probe) console.log(name, JSON.stringify(await run(probe)));
          await nap(420);
          const file = `shots/eye/raw/${files.length}.jpg`;
          writeFileSync(file, Buffer.from(await capture(), 'base64'));
          files.push([file, name ?? `${code} · ${s ?? '메뉴'} m`]);
        }
        res.end(JSON.stringify({ files, took: (Date.now() - from) / 1000, errors }));
      } catch (error) { res.end(JSON.stringify({ files, failed: error.message, errors })); }
    }).listen(5299);
    setTimeout(() => { server.close(); quit(); }, 25 * 60_000).unref();
  });
});

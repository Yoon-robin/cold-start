// 여러 순간의 소리를 실시간보다 빨리 구워, 그림(가로 시간, 세로 음높이)과 0.5초마다의 크기(dB)로 보여 줘요. 개발 서버(5183)를 켜 두고 써요.
//   PLAIN=1이면 녹음 없이 계산해 낸 엔진 소리로 구워요.
//   node tools/bake.mjs 이름 [순간…]     순간을 안 적으면 전부. 그림은 shots/bake-이름.jpg
// 마지막 칸 "귀"는 사람 귀에 맞춘 크기(A 보정)예요. 3 dB쯤 달라야 알아채요. 원작과 견줄 때는 ears.mjs를 써요.
import { writeFileSync } from 'node:fs';
import { visit } from './browser.mjs';
const [, , name, ...only] = process.argv;
const PAGE = `(async (only, isPlain) => {
  const { Sound } = await import('/src/audio/sound.ts'), { Samples } = await import('/src/audio/samples.ts');
  const { Drive, Course } = await import('/src/sim/drive.ts'), { placeAt } = await import('/test/place.ts'), { botInput } = await import('/test/bot.ts');
  const { placeNeighbour } = await import('/src/audio/other.ts'), { fetchTakes } = await import('/src/audio/takes.ts');
  const { stopAt } = await import('/src/sim/stops.ts'), { buildStage, hearFans } = await import('/src/sim/stage.ts');
  const { START, STEP } = await import('/src/sim/road.ts');
  const rng = (n) => () => { n = (n * 1103515245 + 12345) % 2147483648; return n / 2147483648; }; const RATE = 48000, course = (n) => new Course(n), samples = new Samples();
  const find = (road, from, test) => { for (let s = from; s < from + 9000; s += 2) { road.extend(s + 300); if (test(road.at(s), s)) return s; } throw Error('없음'); };
  const gas = { steer: 0, throttle: 1, brake: 0 };
  const near = (code, test, back, v, mode) => { const c = course(code), s = find(c.road, 300, test); return placeAt(c, s - back, 0, v, mode); };
  const OPEN = (() => { const { road } = course(1234); return find(road, 500, (p, s) => { for (let d = -10; d < 170; d += 10) { road.extend(s + 500); const q = road.at(s + d); if (q.tunnel || q.ice > 0.1 || Math.abs(q.k) > 0.012) return false; } return true; }); })();
  const S = {
    '출발': { t: 7, make: () => new Drive('sprint', course(1234)), input: (d) => ({ ...botInput(d), throttle: 1 }) },
    '달리기': { t: 5, make: () => placeAt(course(1234), OPEN, 0, 24, 'sprint'), input: botInput },
    '미끄러짐': { t: 5, make: () => placeAt(course(1234), OPEN, 0, 22, 'sprint'), input: (d, t) => t < 1 ? gas : { steer: Math.sin((t - 1) * 1.7) > 0 ? 0.9 : -0.9, throttle: 1, brake: 0 } },
    '터널': { t: 9, make: () => near(1234, (p) => p.tunnel > 0.5, 50, 22, 'endless'), input: (d) => ({ ...botInput(d), throttle: 0.55, brake: 0 }), each: (d) => { const v = Math.hypot(d.car.vx, d.car.vy); d.car.vx *= 22 / v; d.car.vy *= 22 / v; }, say: (d) => d.road.at(d.spot.s).tunnel },
    '터널빠름': { t: 5, make: () => near(1234, (p) => p.tunnel > 0.5, 55, 30, 'endless'), input: (d) => ({ ...botInput(d), throttle: 0.8, brake: 0 }), each: (d) => { const v = Math.hypot(d.car.vx, d.car.vy); d.car.vx *= 30 / v; d.car.vy *= 30 / v; }, say: (d) => d.road.at(d.spot.s).tunnel },
    '터널출구': { t: 8, make: () => { const c = course(1234); find(c.road, 300, (p) => p.tunnel > 0.5); const n = c.road.notes.find((n) => n.kind === 'tunnel'); return placeAt(c, n.end - 100, 0, 20, 'endless'); }, input: (d, t) => ({ ...botInput(d), brake: 0, throttle: t > 2.5 && t < 3.7 ? 0 : 0.9 }), say: (d) => d.road.at(d.spot.s).tunnel },
    '빙판': { t: 5, make: () => near(1234, (p) => p.ice > 0.6, 35, 20, 'sprint'), input: (d) => botInput(d, 0.5) },
    '눈보라': { t: 6, make: () => { const d = placeAt(course(1234), 2650, 0, 20, 'endless'); d.distance = 2650; d.front = 2650 - 80; return d; }, input: botInput, each: (d, t) => { d.front = d.spot.s - Math.max(8, 80 - t * 14); } },
    '난간': { t: 4, make: () => near(1234, (p) => p.rail === 1 && !p.tunnel, 0, 22, 'sprint'), input: (d, t) => ({ steer: t < 2.5 ? 0.18 : -0.3, throttle: 0.7, brake: 0 }) },
    '뒤에서': { t: 7, make: () => new Drive('sprint', course(1234)), input: (d) => ({ ...botInput(d), throttle: 1 }), ear: 'chase' },
    '길가': { t: 7, make: () => placeAt(course(1234), OPEN, 0, 24, 'sprint'), input: botInput, ear: 1 },
    '눈속': { t: 6, make: () => placeAt(course(1234), OPEN, 0, 20, 'sprint'), input: (d) => ({ ...botInput(d), throttle: 0.6, brake: 0 }), each: (d, t) => { const lat = t < 1.5 ? 0 : t < 3 ? 3.9 : t < 4.5 ? 4.8 : 0, p = d.road.at(d.spot.s); Object.assign(d.car, { x: p.x + Math.cos(p.psi) * lat, z: p.z + Math.sin(p.psi) * lat, psi: p.psi, vx: 20, vy: 0, r: 0 }); } },
    '비비기': { t: 4, make: () => near(1234, (p) => p.rail === 1 && !p.tunnel, 0, 20, 'sprint'), input: (d) => ({ steer: 0.05, throttle: 0.6, brake: 0 }), each: (d, t) => { if (t > 1 && t < 3) { const p = d.road.at(d.spot.s); d.car.psi = p.psi + 0.05; } }, say: (d) => d.scrape.force },
    '사고터널': { t: 4, make: () => near(1234, (p) => p.tunnel > 0.5, -30, 26, 'endless'), input: () => ({ steer: 0.35, throttle: 1, brake: 0 }) },
    '사고': { t: 4, make: () => placeAt(course(1234), OPEN, 0, 24, 'sprint', 0.3), input: () => gas },
    '친구': { t: 8, make: () => placeAt(course(1234), OPEN, 0, 22, 'sprint'), input: botInput, beside: (d, t) => placeNeighbour({ s: 0, lat: 0, speed: d.speed }, { s: 32 - t * 8, lat: 2.6, along: d.speed - 8, pull: 0 }) },
    '제설차': { t: 5, make: () => { const c = course(1234); let n = 0; while (stopAt(c.road, c.forest, n)?.kind !== 'plough') n++; return placeAt(c, stopAt(c.road, c.forest, n).s - 55, 0, 20, 'endless'); }, input: (d) => ({ ...botInput(d), throttle: 0.4, brake: 0 }) },
    '눈둑': { t: 4, make: () => placeAt(course(1234), OPEN, 0, 22, 'sprint', 0.12), input: botInput },
  };
  const FFT = 4096, HOP = 400, H = 230;
  const cos = Float64Array.from({ length: FFT / 2 }, (_, i) => Math.cos(2 * Math.PI * i / FFT)), sin = Float64Array.from({ length: FFT / 2 }, (_, i) => -Math.sin(2 * Math.PI * i / FFT));
  const spectrum = (x, from) => { const re = new Float64Array(FFT), im = new Float64Array(FFT);
    for (let i = 0, j = 0; i < FFT; i++) { re[j] = (x[from + i] ?? 0) * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / FFT)); let b = FFT >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; }
    for (let half = 1; half < FFT; half *= 2) { const jump = FFT / 2 / half; for (let k = 0; k < half; k++) { const c = cos[k * jump], s = sin[k * jump]; for (let i = k; i < FFT; i += half * 2) { const a = i + half, p = re[a] * c - im[a] * s, q = re[a] * s + im[a] * c; re[a] = re[i] - p; im[a] = im[i] - q; re[i] += p; im[i] += q; } } }
    return Float64Array.from({ length: FFT / 2 }, (_, i) => (re[i] ** 2 + im[i] ** 2) * 16 / 3 / FFT / FFT); };
  const A = (f) => { const q = f * f; return (148693636 * q * q / ((q + 424.36) * Math.sqrt((q + 11599.29) * (q + 544496.41)) * (q + 148693636))) ** 2 * 1.585; };
  const bake = async (key) => {
    Math.random = rng(7); const { t: seconds, make, input, each, ear } = S[key], drive = make(), stage = drive.mode === 'sprint' && (drive.road.extend(3500), buildStage(drive.road, drive.course.forest)), ctx = new OfflineAudioContext(2, RATE * seconds, RATE), sound = new Sound(ctx, samples);
    await sound.load(); if (!isPlain) { await sound.useTakes(await fetchTakes()); await new Promise((d) => setTimeout(d, 200)); }
    const from = drive.road.at(drive.spot.s + 75), stand = { x: from.x + Math.cos(from.psi) * 7, z: from.z + Math.sin(from.psi) * 7 }, notes = [];
    const tick = (i) => { const t = i / 60; each?.(drive, t); drive.step(input(drive, t), 1 / 60);
      for (const impact of drive.impacts) { sound.hit(impact, drive.car); notes.push(t.toFixed(2) + impact.what + (impact.isFatal ? '!' : '')); }
      let e = 'seat';
      if (ear === 'chase') e = ear; else if (ear) { const { car } = drive, x = stand.x - car.x, z = stand.z - car.z, far = Math.hypot(x, z), s = Math.sin(car.psi), c = Math.cos(car.psi); e = { far, closing: ((car.vx * s + car.vy * c) * x + (car.vy * s - car.vx * c) * z) / Math.max(far, 1) }; }
      sound.update(drive, e, S[key].beside?.(drive, t) ?? null, stage ? hearFans(stage, drive) : null); if (S[key].say && i % 30 === 0) notes.push(S[key].say(drive).toFixed(1)); };
    for (let i = 1; i < seconds * 60; i++) ctx.suspend(i / 60).then(() => { try { tick(i); } catch (error) { notes.push(String(error)); } ctx.resume(); });
    tick(0);
    const out = await ctx.startRendering(), l = out.getChannelData(0), r = out.getChannelData(1), mono = l.map((x, i) => (x + r[i]) / 2);
    const W = Math.floor(mono.length / HOP), canvas = new OffscreenCanvas(W, H), g = canvas.getContext('2d'), img = g.createImageData(W, H), edges = [30, 60, 120, 250, 500, 1000, 2000, 4000, 8000, 16000], SL = 2, rows = Array.from({ length: seconds * SL }, () => Array(10).fill(0));
    for (let x = 0; x < W; x++) { const p = spectrum(mono, x * HOP - FFT / 2);
      for (let y = 0; y < H; y++) { const lo = 40 * 400 ** ((H - 1 - y) / H), hi = 40 * 400 ** ((H - y) / H), a = Math.max(1, Math.floor(lo * FFT / RATE)), b = Math.max(a + 1, Math.ceil(hi * FFT / RATE)); let m = 0; for (let k = a; k < b; k++) m = Math.max(m, p[k]);
        const v = Math.max(0, Math.min(1, (10 * Math.log10(m * A(lo) + 1e-12) + 84) / 46)), o = (y * W + x) * 4; img.data[o] = 255 * Math.min(1, v * 2.2 - 0.5); img.data[o + 1] = 255 * Math.max(0, v * 2 - 0.9); img.data[o + 2] = 255 * (v < 0.5 ? v * 1.3 : 1.3 - v * 1.1); img.data[o + 3] = 255; }
      const row = rows[Math.min(seconds * SL - 1, Math.floor(x * HOP / RATE * SL))]; p.forEach((q, k) => { row[9] += q * A(k * RATE / FFT) * HOP / RATE * SL; const f = k * RATE / FFT, n = edges.findLastIndex((e) => f >= e); if (n >= 0 && n < 9) row[n] += q * HOP / RATE * SL; }); }
    g.putImageData(img, 0, 0); g.fillStyle = '#fff'; g.font = '11px sans-serif'; g.fillText(key + '  ' + notes.slice(0, 20).join(' '), 6, 13);
    for (const f of [100, 300, 1000, 3000, 10000]) { const y = H - Math.log(f / 40) / Math.log(400) * H; g.fillRect(0, y, 5, 1); g.fillText(f, 7, y + 4); }
    let peak = 0; for (const x of l) peak = Math.max(peak, Math.abs(x));
    const url = async (blob) => { const b = new Uint8Array(await blob.arrayBuffer()); let s = ''; for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode(...b.subarray(i, i + 32768)); return btoa(s); };
    return { key, W, png: await url(await canvas.convertToBlob()), peak: peak.toFixed(2), rows: rows.map((r) => r.map((q) => Math.round(10 * Math.log10(q + 1e-12)))) };
  };
  const all = [{ key: 'OPEN ' + OPEN, bad: '' }]; for (const key of only.length ? only : Object.keys(S)) all.push(await bake(key).catch((e) => ({ key, bad: String(e.stack) }))); return all;
})`;
await visit({}, async ({ run, stitch, errors }) => {
  const all = await run(`${PAGE}(${JSON.stringify(only)}, ${Boolean(process.env.PLAIN)})`);
  for (const { key, bad, peak, rows } of all) { console.log(`== ${key}  (30 60 120 250 500 1k 2k 4k 8k | 귀)`, bad ?? `가장 큰 값 ${peak}`); rows?.forEach((r, i) => console.log(String(i / 2).padStart(4), r.map((x) => String(x).padStart(5)).join(''))); }
  const w = 860; const html = all.filter((a) => a.png);
  const pic = await run(`(async (list) => { const c = new OffscreenCanvas(1740, Math.ceil(list.length / 2) * 240), g = c.getContext('2d'); for (const [i, { png, W }] of list.entries()) { const b = await createImageBitmap(await (await fetch('data:image/png;base64,' + png)).blob()); g.drawImage(b, (i % 2) * 870, Math.floor(i / 2) * 240, Math.min(${w}, W), 230); } const u = new Uint8Array(await (await c.convertToBlob({ type: 'image/jpeg', quality: 0.9 })).arrayBuffer()); let s = ''; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768)); return btoa(s); })(${JSON.stringify(html.map(({ png, W }) => ({ png, W })))})`);
  writeFileSync(new URL(`../shots/bake-${name}.jpg`, import.meta.url), Buffer.from(pic, 'base64'));
  if (errors.length) console.log(errors.slice(0, 3));
});
process.exit(0);

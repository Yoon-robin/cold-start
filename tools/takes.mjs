// 진짜 랠리차 녹음에서 엔진 소리로 쓸 조각을 잘라 public/sounds.mp3와 src/audio/takes.json을 만들어요.
//   node tools/takes.mjs          녹음 원본은 reference/rally/(git 밖)에 있어요. ffmpeg가 있어야 해요.
// 조각마다 점화음의 위상을 따라가며 엔진 두 바퀴(점화 네 번)마다 자리를 적어요. 재생기는 그 자리에서만 건너뛰어서 이음매가 안 들려요.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

const SR = 48000, RATE = 24000, FIRES = 4;
const SOURCES = {
  seat: 'onboard.mp3', // efksound, "Interior Rally Racing Car.wav", CC BY 3.0, freesound.org/s/193679
  road: 'passby.mp3', // 지나가는 랠리차, CC0
};
/** kind: 어디서 어떻게 달릴 때의 소리인지, from~to: 초, low~high: 점화 높이(Hz)가 있을 자리 */
const TAKES = [
  { kind: 'idle', of: 'seat', from: 3.8, to: 6.0, low: 55, high: 75 },
  { kind: 'pull', of: 'seat', from: 35.62, to: 36.72, low: 95, high: 235 },
  { kind: 'pull', of: 'seat', from: 57.35, to: 62.0, low: 112, high: 245 },
  { kind: 'pull', of: 'seat', from: 117.2, to: 121.9, low: 140, high: 215 },
  { kind: 'pull', of: 'seat', from: 142.62, to: 144.02, low: 225, high: 265 },
  { kind: 'pull', of: 'seat', from: 94.75, to: 96.25, low: 225, high: 275 },
  { kind: 'pull', of: 'seat', from: 138.0, to: 138.88, low: 230, high: 290 },
  { kind: 'lift', of: 'seat', from: 147.85, to: 149.55, low: 125, high: 185 },
  { kind: 'lift', of: 'seat', from: 25.0, to: 26.45, low: 100, high: 235 },
  { kind: 'road', of: 'road', from: 4.0, to: 6.72, low: 150, high: 340 },
];
/** 점화를 따라갈 필요가 없는 소리. fade는 앞뒤를 여미는 길이(초)예요. */
const CLIPS = [
  { name: 'crowd', of: 'street.mp3', from: 118, to: 130, fade: 0.02 }, // 거리의 응원과 경적, CC0
  { name: 'cheer', of: 'cheer.mp3', from: 0.45, to: 9.5, fade: 0.05 }, // 스물다섯 명의 환호, CC0
];
/** 압축을 푸는 쪽마다 앞에 붙는 빈칸이 달라요. 맨 앞에 딱 소리를 하나 두고 거기부터 재요. */
const CLICK = 0.1, FIRST = 0.3, GAP = 0.08, EDGE = 0.05;
const pcm = (file, rate) => { const b = execFileSync('ffmpeg', ['-v', 'error', '-i', `reference/rally/${file}`, '-ac', '1', '-ar', String(rate), '-f', 'f32le', '-'], { maxBuffer: 1 << 28 }); return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); };
const middle = (list, n) => list.map((_, i) => { const w = list.slice(Math.max(0, i - n), i + n + 1).sort((p, q) => p - q); return w[w.length >> 1]; });
/** 앞뒤로 지나서 위상이 밀리지 않는 저역 필터 */
function smooth(a, hz) {
  const k = 1 - Math.exp((-2 * Math.PI * hz) / SR);
  for (let round = 0; round < 3; round++) {
    let y = a[0];
    for (let i = 0; i < a.length; i++) a[i] = y += (a[i] - y) * k;
    y = a[a.length - 1];
    for (let i = a.length - 1; i >= 0; i--) a[i] = y += (a[i] - y) * k;
  }
  return a;
}
/** 짧은 창마다 점화 높이와 그 배음의 합이 가장 큰 높이 */
export function coarse(x, from, to, low, high) {
  const list = [], size = 0.09 * SR | 0;
  for (let t = from; t <= to; t += 0.02) {
    const start = Math.round(t * SR - size / 2); let best = 0, at = low;
    for (let f = low; f <= high; f *= 1.006) {
      let sum = 0;
      for (const [n, weight] of [[1, 1], [2, 0.5], [3, 0.35]]) { let c = 0, s = 0; const w = (2 * Math.PI * f * n) / SR; for (let i = 0; i < size; i += 10) { const v = (x[start + i] ?? 0) * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size)); c += v * Math.cos(w * i); s += v * Math.sin(w * i); } sum += Math.hypot(c, s) * weight; }
      if (sum > best) { best = sum; at = f; }
    }
    list.push(at);
  }
  return middle(list, 4);
}
/** 점화음의 위상(라디안)과 높이(Hz)를 표본마다 */
export function follow(x, from, to, low, high) {
  const start = Math.round(from * SR), n = Math.round((to - from) * SR), rough = coarse(x, from, to, low, high);
  const f = Float64Array.from({ length: n }, (_, i) => { const k = i / SR / 0.02, a = Math.min(rough.length - 1, Math.floor(k)), b = Math.min(rough.length - 1, a + 1); return rough[a] + (rough[b] - rough[a]) * (k - Math.floor(k)); });
  smooth(f, 8);
  const phase = new Float64Array(n); let p = 0;
  for (let i = 0; i < n; i++) phase[i] = p += (2 * Math.PI * f[i]) / SR;
  for (const width of [30, 20, 14, 12]) {
    const re = new Float64Array(n), im = new Float64Array(n), off = new Float64Array(n); let last = 0, turn = 0;
    for (let i = 0; i < n; i++) { const v = x[start + i]; re[i] = v * Math.cos(phase[i]); im[i] = -v * Math.sin(phase[i]); }
    smooth(re, width); smooth(im, width);
    for (let i = 0; i < n; i++) { const a = Math.atan2(im[i], re[i]); while (i && a + turn - last > Math.PI) turn -= 2 * Math.PI; while (i && a + turn - last < -Math.PI) turn += 2 * Math.PI; off[i] = last = a + turn; }
    smooth(off, 12);
    for (let i = 0; i < n; i++) phase[i] += off[i];
  }
  for (let i = 1; i < n; i++) f[i] = ((phase[i] - phase[i - 1]) * SR) / 2 / Math.PI;
  f[0] = f[1];
  return { start, phase, f: smooth(f, 15) };
}


function build() {
  const sound = Object.fromEntries(Object.entries(SOURCES).map(([key, file]) => [key, pcm(file, SR)])), pieces = [], takes = [], clips = {};
  let at = FIRST;
  const lay = (x, from, to, gain, fade) => {
    const a = Math.round(from * SR), n = Math.round((to - from) * SR), cut = new Float32Array(n), edge = fade * SR;
    for (let i = 0; i < n; i++) cut[i] = (x[a + i] ?? 0) * gain * Math.min(1, i / edge, (n - 1 - i) / edge);
    pieces.push({ at, cut }); const here = at; at = Math.ceil((at + to - from + GAP) * 1000) / 1000; return here;
  };
  const loud = (x, from, to) => { let sum = 0; const a = Math.round(from * SR), b = Math.round(to * SR); for (let i = a; i < b; i++) sum += x[i] ** 2; return Math.sqrt(sum / (b - a)); };
  for (const { kind, of, from, to, low, high } of TAKES) {
    const x = sound[of], { start, phase, f } = follow(x, from, to, low, high), marks = [], turn = FIRES * 2 * Math.PI;
    for (let i = 1, next = Math.ceil(phase[0] / turn) * turn; i < phase.length; i++) if (phase[i] >= next) { marks.push(i - (phase[i] - next) / (phase[i] - phase[i - 1])); next += turn; }
    const gain = (kind === 'idle' ? 0.1 : 0.2) / loud(x, from, to), here = lay(x, from - EDGE, to + EDGE, gain, 0.01);
    // 자리는 딱 소리부터의 표본 수(48 kHz). 차이의 차이만 적으면 두세 글자로 끝나요.
    const spots = marks.map((m) => Math.round((here + EDGE - CLICK) * SR + m)), steps = spots.map((v, i) => i ? v - spots[i - 1] : v);
    takes.push({ kind, marks: steps.map((v, i) => i > 1 ? v - steps[i - 1] : v).join(' ') });
    console.log(kind, `${from}~${to}`, `점화 ${f[SR * 0.05 | 0].toFixed(0)}→${f[f.length - (SR * 0.05 | 0)].toFixed(0)} Hz`, `자리 ${marks.length}`, `크기 ×${gain.toFixed(2)}`, start ? '' : '?');
  }
  for (const { name, of, from, to, fade } of CLIPS) { const x = pcm(of, SR), here = lay(x, from, to, 0.16 / loud(x, from, to), fade); clips[name] = [+(here - CLICK).toFixed(3), +(to - from).toFixed(3)]; }
  const all = new Float32Array(Math.ceil((at + 0.1) * SR)); all[Math.round(CLICK * SR)] = 0.95; all[Math.round(CLICK * SR) + 1] = 0.95;
  for (const { at: t, cut } of pieces) all.set(cut, Math.round(t * SR));
  let peak = 0; for (let i = Math.round(FIRST * SR); i < all.length; i++) peak = Math.max(peak, Math.abs(all[i]));
  if (peak > 0.99) for (let i = Math.round(FIRST * SR); i < all.length; i++) all[i] = Math.tanh(all[i] * 1.1) / 1.1;
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'f32le', '-ar', String(SR), '-ac', '1', '-i', '-', '-ar', String(RATE), '-c:a', 'libmp3lame', '-b:a', '64k', '-map_metadata', '-1', 'public/sounds.mp3'], { input: Buffer.from(all.buffer), maxBuffer: 1 << 28 });
  // 소리가 바뀌면 주소도 바뀌어야, 하루 동안 남는 옛 소리에 새 자리표를 쓰지 않아요.
  const tag = createHash('sha256').update(readFileSync('public/sounds.mp3')).digest('hex').slice(0, 8);
  writeFileSync('src/audio/takes.json', JSON.stringify({ tag, takes, clips }) + '\n');
  console.log(`길이 ${(all.length / SR).toFixed(1)}초, 가장 큰 값 ${peak.toFixed(2)}`);
}
if (process.argv[1].endsWith('takes.mjs')) build();
export { pcm, SR };

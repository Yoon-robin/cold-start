// 달리는 소리를 스피커로 나가기 직전에 받아 음역별 크기(dB)를 재요. 개발 서버(5183)를 켜 두고 써요.
//   node tools/ears.mjs '[[0,"W"],[7,""],[8.5,"S"]]' 11     [초, 누르고 있을 키], 전체 초
// 귀로는 못 들으니, 원작을 같은 키로 잰 표(기록의 118차례)와 견줘요.
import { sleep, visit } from './browser.mjs';

const KEYS = { W: 87, A: 65, S: 83, D: 68 }, BANDS = [30, 60, 120, 250, 500, 1000, 2000, 4000, 8000, 16000], SIZE = 8192, STEP = 2048;
const HOOK = `(() => { const connect = AudioNode.prototype.connect, taps = new WeakMap(); window.ears = { heard: [], rate: 0, isOn: false };
  AudioNode.prototype.connect = function (to, ...rest) {
    if (to instanceof AudioDestinationNode && this.context instanceof AudioContext) {
      let tap = taps.get(this.context);
      if (!tap) {
        taps.set(this.context, tap = this.context.createScriptProcessor(4096, 2, 2)); ears.rate = this.context.sampleRate;
        tap.onaudioprocess = ({ inputBuffer: b }) => { if (!ears.isOn) return; const l = b.getChannelData(0), r = b.getChannelData(1); ears.heard.push(l.map((x, i) => (x + r[i]) / 2)); };
        connect.call(tap, to);
      }
      connect.call(this, tap);
    }
    return connect.call(this, to, ...rest);
  }; })()`;

/** 창 하나의 세기 스펙트럼 */
function spectrum(data, from) {
  const re = new Float64Array(SIZE), im = new Float64Array(SIZE);
  for (let i = 0, j = 0; i < SIZE; i++) {
    re[j] = data[from + i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / SIZE));
    let bit = SIZE >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
  }
  for (let half = 1; half < SIZE; half *= 2) for (let k = 0; k < half; k++) {
    const c = Math.cos((Math.PI * k) / half), s = -Math.sin((Math.PI * k) / half);
    for (let i = k; i < SIZE; i += half * 2) {
      const x = re[i + half] * c - im[i + half] * s, y = re[i + half] * s + im[i + half] * c;
      re[i + half] = re[i] - x; im[i + half] = im[i] - y; re[i] += x; im[i] += y;
    }
  }
  return re.subarray(0, SIZE / 2).map((x, i) => ((x * x + im[i] * im[i]) * 16) / 3 / SIZE / SIZE);
}

const plan = JSON.parse(process.argv[2] ?? '[[0,"W"]]'), seconds = Number(process.argv[3] ?? 8);
const { rate, text } = await visit({}, async ({ call, run }) => {
  await call('Page.addScriptToEvaluateOnNewDocument', { source: HOOK });
  await call('Page.reload');
  await sleep(500);
  while (!(await run(`Boolean(window.rally && document.querySelector('#loading.done'))`).catch(() => false))) await sleep(200);
  await run(`(document.querySelector('#modes button') ?? document.querySelector('.choice')).click(); 1`);
  await sleep(3500);
  await run('ears.isOn = true; 1');
  const start = Date.now(), held = new Set();
  for (let t = 0; t < seconds; t = (Date.now() - start) / 1000) {
    const want = plan.findLast(([at]) => t >= at)?.[1] ?? '';
    for (const [key, code] of Object.entries(KEYS)) {
      if (want.includes(key) === held.has(key)) continue;
      await call('Input.dispatchKeyEvent', { type: held.has(key) ? 'keyUp' : 'keyDown', code: `Key${key}`, key: key.toLowerCase(), windowsVirtualKeyCode: code });
      if (!held.delete(key)) held.add(key);
    }
    await sleep(15);
  }
  return run(`(() => { ears.isOn = false; const all = new Int16Array(ears.heard.length * 4096); ears.heard.forEach((b, i) => b.forEach((x, j) => { all[i * 4096 + j] = Math.max(-1, Math.min(1, x)) * 32767; }));
    const bytes = new Uint8Array(all.buffer); let text = ''; for (let i = 0; i < bytes.length; i += 32768) text += String.fromCharCode(...bytes.subarray(i, i + 32768)); return { rate: ears.rate, text: btoa(text) }; })()`);
});
const bytes = Buffer.from(text, 'base64'), data = Float32Array.from({ length: bytes.length / 2 }, (_, i) => bytes.readInt16LE(i * 2) / 32768);
console.log('  초 ' + BANDS.slice(0, -1).map((f) => String(f).padStart(5)).join('') + ' Hz부터');
for (let s = 0; (s + 1) * rate <= data.length; s++) {
  const sums = BANDS.slice(1).map(() => 0); let count = 0;
  for (let from = s * rate; from + SIZE <= Math.min(data.length, (s + 1) * rate); from += STEP, count++) {
    spectrum(data, from).forEach((power, i) => { const band = BANDS.findLastIndex((f) => (i * rate) / SIZE >= f); if (band >= 0 && band < sums.length) sums[band] += power; });
  }
  console.log(`${s + 0.5}`.padStart(4), ' ' + sums.map((x) => (10 * Math.log10(x / count + 1e-12)).toFixed(0).padStart(4)).join(' '));
}
console.log('가장 큰 값', data.reduce((most, x) => Math.max(most, Math.abs(x)), 0).toFixed(2), '(1이면 잘려요)');

// Cold Start 글자체를 그려서 src/ui/cold-start.ttf로 만들어요. 획의 가운데 선만 적으면 굵기를 입혀요.
// 고치고 나면: node tools/font.mjs
import { writeFileSync } from 'node:fs';

const CAP = 720, STEM = 122, BAR = 96, GAP = 34;
const B = BAR / 2, T = CAP - B, L = STEM / 2;

/** 점마다 [x, y, 모서리 반지름]. 모서리는 원보다 조금 네모나게 굴려요. */
function flatten(points, isClosed) {
  const out = [], n = points.length;
  points.forEach(([x, y, r = 0], i) => {
    const before = points[(i + n - 1) % n], after = points[(i + 1) % n];
    if (!r || (!isClosed && (i === 0 || i === n - 1))) { out.push([x, y]); return; }
    // 이웃도 둥근 모서리면 변을 반씩 나눠 써요. 겹치면 선이 되돌아가요.
    const toward = ([px, py, pr = 0]) => { const d = Math.hypot(px - x, py - y), k = Math.min(r, d * (pr ? 0.5 : 1)) / d; return [x + (px - x) * k, y + (py - y) * k]; };
    const a = toward(before), d = toward(after), k = 0.66;
    const b = [a[0] + (x - a[0]) * k, a[1] + (y - a[1]) * k], c = [d[0] + (x - d[0]) * k, d[1] + (y - d[1]) * k];
    for (let j = 0; j <= 14; j++) {
      const t = j / 14, u = 1 - t;
      out.push([0, 1].map((m) => u ** 3 * a[m] + 3 * u * u * t * b[m] + 3 * u * t * t * c[m] + t ** 3 * d[m]));
    }
  });
  return out.filter((p, i) => { const q = i ? out[i - 1] : isClosed && out.at(-1); return !q || Math.hypot(p[0] - q[0], p[1] - q[1]) > 0.5; });
}

function outline({ points, isClosed = false, weight = 1 }) {
  const line = flatten(points, isClosed), n = line.length;
  const normal = (i, j) => { const [dx, dy] = [line[j][0] - line[i][0], line[j][1] - line[i][1]], l = Math.hypot(dx, dy), w = Math.hypot(STEM * dy, BAR * dx) / l / 2 * weight; return [-dy / l, dx / l, w]; };
  const side = (sign) => line.map(([x, y], i) => {
    const isStart = !isClosed && i === 0, isEnd = !isClosed && i === n - 1;
    const a = isStart ? normal(0, 1) : normal((i + n - 1) % n, i), b = isEnd ? a : normal(i, (i + 1) % n);
    const det = a[0] * b[1] - a[1] * b[0];
    // 거의 곧은 자리는 두 변의 가운데로 밀고, 꺾인 자리는 민 두 변이 만나는 점을 써요.
    if (Math.abs(det) < 0.3) { const w = (a[2] + b[2]) / 2 / (1 + a[0] * b[0] + a[1] * b[1]); return [x + sign * (a[0] + b[0]) * w, y + sign * (a[1] + b[1]) * w]; }
    return [x + (sign * (a[2] * b[1] - b[2] * a[1])) / det, y + (sign * (a[0] * b[2] - b[0] * a[2])) / det];
  });
  const area = (c) => c.reduce((s, [x, y], i) => { const [p, q] = c[(i + 1) % c.length]; return s + x * q - p * y; }, 0);
  const turn = (c, sign) => (Math.sign(area(c)) === sign ? c : c.reverse());
  if (!isClosed) return [turn([...side(1), ...side(-1).reverse()], -1)];
  const [p, q] = [side(1), side(-1)], isBigger = Math.abs(area(p)) > Math.abs(area(q));
  return [turn(isBigger ? p : q, -1), turn(isBigger ? q : p, 1)];
}

const line = (...points) => ({ points }), ring = (x0, y0, x1, y1, r, weight) => ({ points: [[x0, y0, r], [x1, y0, r], [x1, y1, r], [x0, y1, r]], isClosed: true, weight });
const R = 612 - L, N = 552 - L;
/** 글자: 너비와 획들 */
const GLYPHS = {
  ' ': [230], C: [612, line([R, 470], [R, T, 230], [L, T, 230], [L, B, 230], [R, B, 230], [R, 250])],
  O: [612, ring(L, B, R, T, 230)], L: [540, line([L, CAP], [L, B], [540, B])], D: [612, { points: [[L, B], [R, B, 230], [R, T, 230], [L, T]], isClosed: true }],
  S: [600, line([R - 12, 500], [R - 12, T, 190], [L, T, 190], [L, 366, 150], [R - 12, 366, 150], [R - 12, B, 190], [L, B, 190], [L, 220])],
  T: [600, line([0, T], [600, T]), line([300, T], [300, 0])],
  A: [620, line([L, 0], [L, T, 250], [620 - L, T, 250], [620 - L, 0]), line([L, 236], [620 - L, 236])],
  B: [612, { points: [[L, B], [R, B, 170], [R, 366, 150], [L, 366]], isClosed: true }, { points: [[L, 366], [R - 20, 366, 140], [R - 20, T, 150], [L, T]], isClosed: true }],
  R: [612, line([L, 0], [L, T], [R, T, 160], [R, 310, 160], [L, 310]), line([330, 330], [548, 0])],
  0: [552, ring(L, B, N, T, 210)], 1: [552, line([330, 0], [330, CAP]), line([130, T], [330, T])],
  2: [552, line([L, 500], [L, T, 190], [N, T, 190], [N, 388, 150], [L, 316, 150], [L, B], [552, B])],
  3: [552, line([L, 510], [L, T, 190], [N, T, 190], [N, 366, 140], [200, 366]), line([200, 366], [N, 366, 140], [N, B, 190], [L, B, 190], [L, 210])],
  4: [552, line([300, CAP], [L, 330, 70], [L, 190], [552, 190]), line([400, 0], [400, 440])],
  5: [552, line([520, T], [L, T], [L, 404], [N, 404, 170], [N, B, 190], [L, B, 190], [L, 190])],
  6: [552, line([490, T], [L, T, 220], [L, B, 210], [N, B, 190], [N, 408, 170], [L, 408])],
  7: [552, line([20, T], [496, T], [230, 0])], 8: [552, ring(L + 20, 372, N - 20, T, 140), ring(L, B, N, 372, 160)],
  9: [552, line([62, B], [N, B, 220], [N, T, 210], [L, T, 190], [L, 312, 170], [N, 312])],
  ':': [150, line([75, 90], [75, 214]), line([75, 440], [75, 564])], '.': [150, line([75, 0], [75, 130])], ',': [150, line([82, 130], [40, -110])],
  '−': [400, line([20, 350], [380, 350])], '-': [400, line([20, 350], [380, 350])], '+': [440, line([20, 350], [420, 350]), line([220, 160], [220, 540])],
  '°': [250, ring(55, 500, 205, 670, 80, 0.62)], '/': [330, { points: [[20, -40], [310, 760]], weight: 0.76 }],
  k: [470, line([L, 0], [L, CAP]), line([90, 210], [430, 520]), line([215, 300], [410, 0])],
  m: [760, line([L, 0], [L, 464], [380, 464, 130], [380, 0]), line([300, 464], [760 - L, 464, 130], [760 - L, 0])],
  h: [500, line([L, 0], [L, CAP]), line([L, 464], [500 - L, 464, 150], [500 - L, 0])],
};

const u16 = (v) => [(v >> 8) & 255, v & 255], u32 = (v) => [...u16((v >>> 16) & 65535), ...u16(v & 65535)];
const chars = Object.keys(GLYPHS).sort((a, b) => a.codePointAt(0) - b.codePointAt(0));
const glyphs = [{ width: 500, contours: [] }, ...chars.map((char) => {
  const [width, ...strokes] = GLYPHS[char];
  return { width: Math.round(width + GAP * 2), contours: strokes.flatMap(outline).map((c) => c.map(([x, y]) => [Math.round(x + GAP), Math.round(y)])) };
})];
const box = (list) => { const p = list.flat(); return p.length ? [Math.min(...p.map((q) => q[0])), Math.min(...p.map((q) => q[1])), Math.max(...p.map((q) => q[0])), Math.max(...p.map((q) => q[1]))] : [0, 0, 0, 0]; };
const glyf = [], loca = [0];
for (const { contours } of glyphs) {
  if (contours.length) {
    const points = contours.flat(); let end = -1;
    const delta = (axis) => points.flatMap((p, i) => u16(p[axis] - (i ? points[i - 1][axis] : 0)));
    glyf.push(...u16(contours.length), ...box(contours).flatMap(u16), ...contours.flatMap((c) => u16((end += c.length))), 0, 0, ...points.map(() => 1), ...delta(0), ...delta(1));
    while (glyf.length % 4) glyf.push(0);
  }
  loca.push(glyf.length);
}
const all = box(glyphs.flatMap((g) => g.contours)), widest = Math.max(...glyphs.map((g) => g.width));
const codes = chars.map((c) => c.codePointAt(0)), segments = [...codes.map((c, i) => [c, c, i + 1 - c]), [65535, 65535, 1]];
const power = 2 ** Math.floor(Math.log2(segments.length));
const map = [...u16(4), ...u16(16 + segments.length * 8), 0, 0, ...u16(segments.length * 2), ...u16(power * 2), ...u16(Math.log2(power)), ...u16((segments.length - power) * 2),
  ...segments.flatMap((s) => u16(s[1])), 0, 0, ...segments.flatMap((s) => u16(s[0])), ...segments.flatMap((s) => u16(s[2])), ...segments.flatMap(() => [0, 0])];
const names = [[1, 'Cold Start'], [2, 'Regular'], [4, 'Cold Start'], [6, 'ColdStart']].map(([id, text]) => [id, [...text].flatMap((c) => u16(c.charCodeAt(0)))]);
let at = 0;
const tables = {
  'OS/2': [...u16(4), ...u16(560), ...u16(800), ...u16(5), 0, 0, ...Array(20).fill(0), 0, 0, ...Array(10).fill(0), ...u32(1), ...u32(0), ...u32(0), ...u32(0), ...[...'COLD'].map((c) => c.charCodeAt(0)), ...u16(64), ...u16(codes[0]), ...u16(65535),
    ...u16(800), ...u16(-200), ...u16(0), ...u16(800), ...u16(200), ...u32(1), ...u32(0), ...u16(520), ...u16(CAP), ...u16(0), ...u16(32), ...u16(1)],
  cmap: [...u16(0), ...u16(1), ...u16(3), ...u16(1), ...u32(12), ...map],
  glyf,
  head: [...u32(65536), ...u32(65536), ...u32(0), ...u32(0x5f0f3cf5), ...u16(3), ...u16(1000), ...Array(16).fill(0), ...all.flatMap(u16), ...u16(0), ...u16(8), ...u16(2), ...u16(1), ...u16(0)],
  hhea: [...u32(65536), ...u16(800), ...u16(-200), ...u16(0), ...u16(widest), ...u16(0), ...u16(0), ...u16(all[2]), ...u16(1), ...Array(14).fill(0), ...u16(glyphs.length)],
  hmtx: glyphs.flatMap((g) => [...u16(g.width), ...u16(box(g.contours)[0])]),
  loca: loca.flatMap(u32),
  maxp: [...u32(65536), ...u16(glyphs.length), ...u16(Math.max(...glyphs.map((g) => g.contours.flat().length))), ...u16(Math.max(...glyphs.map((g) => g.contours.length))), 0, 0, 0, 0, ...u16(2), ...Array(16).fill(0)],
  name: [...u16(0), ...u16(names.length), ...u16(6 + names.length * 12), ...names.flatMap(([id, text]) => { const row = [...u16(3), ...u16(1), ...u16(0x409), ...u16(id), ...u16(text.length), ...u16(at)]; at += text.length; return row; }), ...names.flatMap((n) => n[1])],
  post: [...u32(0x30000), ...Array(28).fill(0)],
};
const pad = (bytes) => { const b = [...bytes]; while (b.length % 4) b.push(0); return b; };
const sum = (bytes) => { let s = 0; for (let i = 0; i < bytes.length; i += 4) s = (s + ((bytes[i] << 24) | (bytes[i + 1] << 16) | (bytes[i + 2] << 8) | bytes[i + 3])) >>> 0; return s; };
const entries = Object.entries(tables), count = entries.length, top = 2 ** Math.floor(Math.log2(count));
let offset = 12 + count * 16;
const file = [...u32(65536), ...u16(count), ...u16(top * 16), ...u16(Math.log2(top)), ...u16((count - top) * 16)], body = [];
for (const [tag, bytes] of entries) {
  const padded = pad(bytes);
  file.push(...[...tag].map((c) => c.charCodeAt(0)), ...u32(sum(padded)), ...u32(offset), ...u32(bytes.length));
  offset += padded.length;
  for (const b of padded) body.push(b);
}
const whole = [...file, ...body];
whole.splice(12 + count * 16 + entries.slice(0, entries.findIndex(([t]) => t === 'head')).reduce((s, [, b]) => s + pad(b).length, 0) + 8, 4, ...u32((0xb1b0afba - sum(pad(whole))) >>> 0));
writeFileSync(new URL('../src/ui/cold-start.ttf', import.meta.url), Uint8Array.from(whole));
console.log(`${chars.length}자, ${whole.length} 바이트`);

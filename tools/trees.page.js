// tools/trees.mjs가 브라우저 안에서 돌리는 쪽이에요. 받은 모델의 잔가지 사진으로 큰 가지를 엮고, 그 가지를 층층이 붙여 나무를 지은 다음 그림 한 장과 정점 묶음으로 구워요.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createRng } from '/src/sim/random.ts';
import { BELOW, PINE, drift, litter, model } from '/src/view/trees.ts';
import { WIDE as PAINT_WIDE, TALL as PAINT_TALL, brush, grass, paintForest, powder, twigs } from '/src/view/treeTextures.ts';

const WIDE = 2048, TALL = 1024, HEIGHT = 12;
const noise = (x, y, seed) => {
  const at = (i, j) => { const n = Math.sin(i * 127.1 + j * 311.7 + seed * 74.7) * 43758.5453; return n - Math.floor(n); };
  const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v);
  return (at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b;
};
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v)), smooth = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };

/** 둘레 r 픽셀의 합. 가로로 한 번, 세로로 한 번 훑어요. */
function blur(from, w, h, r) {
  const mid = new Float32Array(w * h), to = new Float32Array(w * h);
  for (const [a, b, rows, length, at] of [[from, mid, h, w, (k, i) => k * w + i], [mid, to, w, h, (k, i) => i * w + k]])
    for (let k = 0; k < rows; k++) { let s = 0; for (let i = -r; i < length; i++) { if (i + r < length) s += a[at(k, i + r)]; if (i > r) s -= a[at(k, i - r - 1)]; if (i >= 0) b[at(k, i)] = s; } }
  return to;
}

/** 눈을 얹어요. load는 잎 가운데 눈이 덮는 몫(0~1), grain은 1 m가 몇 픽셀인지. 위에서 본 그림은 잔가지가 빽빽한 데부터, 옆에서 본 그림(isSide)은 위가 트인 데부터 쌓여요. */
function snow({ data, width: w, height: h }, { load, grain, isSide = false, seed }) {
  const size = (m) => Math.max(1, Math.round(grain * m)), average = (from, r) => blur(from, w, h, r).map((v) => v / (2 * r + 1) ** 2), solid = new Float32Array(w * h), score = new Float32Array(w * h).fill(-9), step = size(.09);
  for (let i = 0; i < w * h; i++) solid[i] = data[i * 4 + 3] > 110 ? 1 : 0;
  const thick = average(solid, size(.05)), list = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, u = x / grain, v = y / grain; if (thick[i] < .2) continue;
    score[i] = (isSide ? 1.5 * (thick[i] - (y >= step ? thick[i - step * w] : 0)) : thick[i]) + noise(u * 3.4, v * 3.4, seed) * .28 + noise(u * 11, v * 11, seed + 9) * .42 + noise(u * 28, v * 28, seed + 5) * .5 + noise(u * 60, v * 60, seed + 2) * .34; if (solid[i]) list.push(score[i]);
  }
  const edge = list.sort((m, n) => n - m)[Math.floor(list.length * load)], on = score.map((v) => smooth(edge - .05, edge + .1, v));
  // 눈덩이의 가운데는 높고 가장자리는 낮아요. 낮은 데일수록 그늘져서 덩이가 도톰해 보여요. 얇은 데는 바늘잎이 비쳐요.
  const high = average(on, size(.03)), wide = average(on, size(.09)), out = new Uint8ClampedArray(data.length);
  for (let i = 0; i < w * h; i++) {
    const p = i * 4, s = on[i] * clamp(.5 + 1.1 * wide[i] * high[i], 0, 1), c = clamp(.34 + .42 * high[i] + .32 * wide[i], .34, 1), from = solid[i] ? data.subarray(p, p + 3) : [20, 22, 20];
    [214, 222, 236].forEach((white, k) => { out[p + k] = from[k] * (1 - s) + white * c * s; }); out[p + 3] = Math.max(data[p + 3], thick[i] > .4 ? 255 * smooth(.5, .85, s) : 0);
  }
  return new ImageData(out, w, h);
}

/** 잔가지 사진 한 장. 눈은 잔가지의 등줄기를 따라 얹히고, 잎에는 서리와 가루눈이 얇게 묻어요. 안 묻히면 하늘을 등진 나무가 까만 종이 같아요(하늘이 161일 때 진짜는 51, 안 묻힌 것은 20). load는 등줄기를 덮는 몫 */
function sprig(image, load, seed) {
  const size = 256, canvas = new OffscreenCanvas(size, size), g = canvas.getContext('2d', { willReadFrequently: true }); g.imageSmoothingQuality = 'high'; g.filter = 'brightness(.72) saturate(.6)'; g.drawImage(image, 0, 0, size, size);
  const picture = g.getImageData(0, 0, size, size), { data } = picture, solid = new Float32Array(size * size).map((_, i) => (data[i * 4 + 3] > 110 ? 1 : 0)), core = blur(solid, size, size, 5), near = blur(solid, size, size, 2);
  for (let i = 0; i < size * size; i++) {
    const x = i % size, y = Math.floor(i / size), s = near[i] / 25 * smooth(0, .3, (core[i] / 121 - .74) * 1.6 + (noise(x / 26, y / 26, seed) - .5) * .9 + (noise(x / 7, y / 7, seed + 3) - .5) * .5 + load - .5), c = .72 + .36 * smooth(.6, 1, core[i] / 121), dust = Math.max(s, .16 + .36 * noise(x / 14, y / 14, seed + 7));
    [214, 222, 236].forEach((white, k) => { data[i * 4 + k] = data[i * 4 + k] * (1 - dust) + white * c * dust; }); data[i * 4 + 3] = Math.max(data[i * 4 + 3], 255 * smooth(.5, .9, s));
  }
  g.filter = 'none'; g.putImageData(picture, 0, 0); return canvas;
}

/** 잔가지를 엮어요. 사진은 아래 가운데가 뿌리예요. lay는 뿌리 자리, 뻗는 쪽(0이 아래), 길이, 너비, 밝기를 받아요. 먼저 놓은 것이 밑에 깔려 어두워요. */
function weave(w, h, sprigs, seed, draw) {
  const canvas = new OffscreenCanvas(w, h), g = canvas.getContext('2d', { willReadFrequently: true }), rng = createRng(seed); g.imageSmoothingQuality = 'high';
  draw((x, y, turn, long, wide, light) => {
    g.save(); g.translate(x, y); g.rotate(Math.PI + turn); if (rng() > .5) g.scale(-1, 1); g.filter = `brightness(${(light * (.85 + rng() * .3)).toFixed(2)})`;
    g.drawImage(sprigs[Math.floor(rng() * sprigs.length)], -wide / 2, -long, wide, long); g.restore();
  }, rng, g);
  return g.getImageData(0, 0, w, h);
}
/** 위에서 본 큰 가지. 위쪽 끝이 줄기에 붙고 아래로 뻗어요. 곁가지가 어긋나게 나서 끝으로 갈수록 짧아져요. full은 곁가지가 얼마나 촘촘한지 */
const bough = (w, h, sprigs, seed, full) => weave(w, h, sprigs, seed, (lay, rng, g) => {
  const mid = (t) => w / 2 + Math.sin(t * 3 + seed) * w * .03; g.strokeStyle = '#1d1612'; g.lineWidth = h / 90; g.beginPath(); g.moveTo(mid(0), 0); for (let t = 0; t <= .9; t += .1) g.lineTo(mid(t), t * h); g.stroke();
  for (const layer of [0, 1]) { const count = Math.round(11 * full); for (let i = 0; i < count; i++) for (const side of [-1, 1]) {
    const t = .02 + (i + rng() * .8) / count * .84, half = w * .48 * Math.min(1, .4 + t * 1.9) * (1 - Math.max(0, t - .4) / .62) ** .7 * (layer ? .5 + rng() * .5 : .7 + rng() * .36); if (rng() > full) continue;
    const a = (1.12 - t * .5) * (.8 + rng() * .4); lay(mid(t), t * h, -side * a, half / Math.sin(a), half * 1.05, layer ? 1 : .5);
  } }
  lay(mid(.66), h * .66, (rng() - .5) * .2, h * .33, h * .26, 1);
});
/** 위에서 본 소나무 잎 뭉치. 가운데에서 사방으로 뻗어요. */
const clump = (w, h, sprigs, seed) => weave(w, h, sprigs, seed, (lay, rng) => { for (let i = 0; i < 52; i++) { const a = i * 2.4 + rng(), out = i < 34 ? .1 + rng() ** .7 * .22 : rng() * .12, long = w * (i < 34 ? .09 + rng() * .1 : .14 + rng() * .06); lay(w / 2 + Math.sin(a) * -out * w, h / 2 + Math.cos(a) * out * h, a, long, long, i < 20 ? .55 : 1); } });
/** 옆에서 본 소나무 잎 뭉치. 납작한 구름처럼 위로 부풀고 아래는 성겨요. */
const tuft = (w, h, sprigs, seed) => weave(w, h, sprigs, seed, (lay, rng) => { for (let i = 0; i < 74; i++) { const isStray = i % 4 === 0, x = (rng() + rng() - 1) * (isStray ? 1.15 : 1), k = i / 74, long = h * (isStray ? .2 + rng() * .2 : .2 + rng() * .12), a = Math.PI + x * 1.3 + (rng() - .5) * (isStray ? 1.6 : .9); lay(w / 2 + x * w * .36, h * (.84 - Math.max(0, 1 - x * x) * (k * .3 + rng() * (isStray ? .34 : .2))), a, long, long * (isStray ? .7 : .95), .45 + .55 * k); } });
/** 옆에서 본 가지 밑의 잎 장막. 등줄기에서 아래로 늘어져요. 왼쪽이 줄기예요. */
const curtain = (w, h, sprigs, seed) => weave(w, h, sprigs, seed, (lay, rng) => { for (let i = 0; i < 44; i++) { const t = rng(), long = h * (.55 + rng() * .42) * (1 - .55 * t) * Math.min(1, .5 + t * 3); lay((.03 + t * .9) * w, rng() * h * .06, -.35 - rng() * .5, long, long * .7, .4 + rng() * .5); } });

/** 정점을 모아요. kind는 그늘, 표면 종류(0 줄기, 1 잎, 밑동의 눈과 풀은 trees.ts와 같아요), 거리 단계 */
class Shape {
  at = []; normal = []; uv = []; kind = []; index = [];
  add(p, n, u, v, shade, surface, detail = 0) { this.at.push(p.x, p.y, p.z); this.normal.push(n.x, n.y, n.z); this.uv.push(u / WIDE, v / TALL); this.kind.push(shade, surface, detail); return this.at.length / 3 - 1; }
  geometry() {
    const g = new THREE.BufferGeometry(), color = []; for (let i = 0; i < this.kind.length; i += 3) color.push(this.kind[i], this.kind[i], this.kind[i]);
    for (const [name, list, n] of [['position', this.at, 3], ['normal', this.normal, 3], ['uv', this.uv, 2], ['color', color, 3]]) g.setAttribute(name, new THREE.Float32BufferAttribute(list, n));
    return g.setIndex(this.index);
  }
}

/** 줄기를 둘러요. 밑동은 땅속까지 이어서 경사에서 뜨지 않게 해요. lean은 높이마다 줄기가 비켜난 거리, slim은 꼭대기에서 가늘어진 정도, rows는 마디의 높이 */
function trunk(shape, thick, tile, sides, shade, lean = () => [0, 0], slim = 1, rows = [-1.1, .1, .5, 1.4, 3, 4.5, 6.2, 8, 10, HEIGHT - .15]) {
  for (const [i, y] of rows.entries()) for (let j = 0; j <= sides; j++) {
    const a = j / sides * Math.PI * 2, n = new THREE.Vector3(Math.sin(a), 0, Math.cos(a)), t = Math.abs(((y + 1.1) / 3.6) % 2 - 1), r = thick * (1.02 - slim * Math.max(0, y) / HEIGHT) ** .85 * (1 + .5 * Math.exp(-Math.max(0, y) * 2.4)), [x, z] = lean(y);
    const k = shape.add(new THREE.Vector3(n.x * r + x, y, n.z * r + z), n, tile.x + 3 + j / sides * (tile.w - 6), tile.y + 3 + t * (tile.h - 6), i ? shade * (.72 + .28 * Math.min(1, y / 9)) : .2, 0);
    if (i && j) shape.index.push(k - sides - 2, k - sides - 1, k - 1, k - 1, k - sides - 1, k);
  }
}

/** 가지 하나. 등줄기에서 양옆으로 처진 지붕 모양이라 옆에서도 아래에서도 두께가 보여요. a는 뻗는 쪽, lift는 뿌리에서 들린 각, sag는 끝이 처진 정도, fold는 양옆이 처진 각, dim은 [뿌리, 끝]의 밝기 */
function limb(shape, tile, root, a, { long, wide, lift, sag, fold, dim, rows = 3, under = null }) {
  const out = new THREE.Vector3(Math.sin(a), 0, Math.cos(a)), side = new THREE.Vector3(out.z, 0, -out.x);
  for (let i = 0; i < rows; i++) for (const j of [-1, 0, 1]) {
    const t = i / (rows - 1), flat = long * t * Math.cos(lift * (1 - t * .5)) * (1 - sag * .22 * t), p = root.clone().addScaledVector(out, flat).addScaledVector(side, j * wide / 2 * Math.cos(fold));
    p.y += long * (Math.sin(lift) * t - sag * t * t) - Math.abs(j) * wide / 2 * Math.sin(fold) * (.35 + .65 * t);
    const n = out.clone().multiplyScalar(.5 + .35 * t).addScaledVector(side, j * .45).setY(.62).normalize();
    const k = shape.add(p, n, tile.x + 1 + (j + 1) / 2 * (tile.w - 2), tile.y + 1 + t * (tile.h - 2), (dim[0] + (dim[1] - dim[0]) * t ** .8) * (j ? .86 : 1), 1);
    if (i && j > -1) shape.index.push(k - 4, k - 3, k - 1, k - 1, k - 3, k);
  }
  if (!under) return;
  // 등줄기 밑으로 늘어진 잎 장막. 옆으로 뻗은 가지도 두께가 보여요.
  for (let i = 0; i < 2; i++) for (const v of [0, 1]) {
    const t = .06 + i * .84, p = root.clone().addScaledVector(out, long * t * Math.cos(lift * (1 - t * .5)) * (1 - sag * .22 * t)); p.y += long * (Math.sin(lift) * t - sag * t * t) - v * (long * .3 + .12);
    const k = shape.add(p, side.clone().multiplyScalar(.2).add(out).setY(.3).normalize(), under.x + 1 + t * (under.w - 2), under.y + 1 + v * (under.h - 2), (dim[0] + (dim[1] - dim[0]) * t) * (v ? .5 : .75), 1);
    if (i && v) shape.index.push(k - 3, k - 2, k - 1, k - 1, k - 2, k);
  }
}

/** 전나무와 가문비나무. 아래에서 위로 층마다 가지를 돌려 붙여요. low는 첫 가지의 높이, wide는 밑폭이 키의 몇 배인지, gap은 층 사이(m), lush는 한 층의 가지 수, sag는 눈에 처진 정도, ragged는 가지 길이가 들쭉날쭉한 정도 */
function fir(tiles, seed, { low, wide, gap, lush, sag, ragged }) {
  const shape = new Shape(), rng = createRng(seed), lopsided = rng() * 6.28, { boughs, curtain: under } = tiles, spread = (y) => { const t = clamp((HEIGHT - y) / (HEIGHT - low)); return HEIGHT * wide / 2 * (t ** .7) * (1 - .22 * Math.max(0, (t - .82) / .18) ** 2); };
  trunk(shape, .135, tiles.bark, 7, .42);
  // 속은 잔가지와 묵은 잎으로 어두워요. 줄기 둘레에 성긴 덩이를 둘러서 뚫려 보이지 않게 해요.
  const inner = [low + .5, low + 2.2, low + 4.4, 9, 11]; for (const [i, y] of inner.entries()) for (let j = 0; j <= 6; j++) {
    const a = j / 6 * 6.283, r = Math.max(.05, spread(y) * (.24 + .1 * Math.sin(j * 2.1 + i * 1.7))), tile = boughs[0], k = shape.add(new THREE.Vector3(Math.sin(a) * r, y, Math.cos(a) * r), new THREE.Vector3(Math.sin(a), .3, Math.cos(a)).normalize(), tile.x + tile.w * (.14 + .12 * j), tile.y + tile.h * (.08 + .2 * i), .02, 1);
    if (i && j) shape.index.push(k - 8, k - 7, k - 1, k - 1, k - 7, k);
  }
  for (let y = low, turn = 0; y < HEIGHT - .6; turn += 1.1 + rng()) {
    const t = (HEIGHT - y) / (HEIGHT - low), count = Math.max(3, Math.round(lush * (.55 + .45 * t)));
    for (let i = 0; i < count; i++) {
      const a = turn + (i + (rng() - .5) * .6) / count * Math.PI * 2, long = Math.max(.42, spread(y) * (1 - ragged + rng() * ragged * 1.5) * (1 + .12 * Math.sin(a + lopsided))); if (rng() < ragged * .2) continue;
      limb(shape, boughs[Math.floor(rng() * boughs.length)], new THREE.Vector3(0, y + (rng() - .5) * gap * .8, 0), a, { long, wide: Math.max(.5, long * (.78 + rng() * .2)), lift: .66 - t * .62 + rng() * .36, sag: sag * (.4 + .6 * t) * (.8 + rng() * .5), fold: .72 + rng() * .3, dim: [.16 + .2 * (1 - t), .8 + .2 * (1 - t)], under: long > .7 ? under : null });
    }
    y += gap * (.55 + .5 * t) * (.6 + rng() * .8);
  }
  // 꼭대기는 곧은 순 하나와 위로 선 짧은 가지들이에요.
  limb(shape, boughs[3], new THREE.Vector3(0, HEIGHT - .95, 0), seed, { long: .98, wide: .26, lift: 1.52, sag: 0, fold: .8, dim: [.7, 1] });
  for (let i = 0; i < 4; i++) limb(shape, boughs[i], new THREE.Vector3(0, HEIGHT - .8 + i * .07, 0), i * 1.57 + seed, { long: .44 - i * .04, wide: .32, lift: .75, sag: .1, fold: .6, dim: [.6, 1] });
  return shape;
}

/** 소나무. 곧게 오르다 위에서 굽는 줄기에 굵은 가지가 드문드문 나고, 잎 뭉치가 가지를 따라 겹쳐 울퉁불퉁한 덩어리가 돼요. 뭉치를 층마다 반듯이 놓으면 우산을 쌓은 것 같아서 높이, 크기, 기울기를 모두 흩어요.
 *  low는 첫 가지의 높이, wide는 수관의 폭이 키의 몇 배인지, count는 가지 수, bend는 줄기가 굽은 정도(m), round는 수관이 둥근지(1) 위가 뾰족한지(0), lush는 가지 하나의 잎 뭉치 수 */
function pine(tiles, seed, { low, wide, count, bend, round, lush }) {
  const shape = new Shape(), rng = createRng(seed), way = rng() * 6.28, up = new THREE.Vector3(0, 1, 0), bark = tiles.redbark;
  const lean = (y) => { const k = Math.max(0, y - 3) / 9, b = bend * (k * k + .22 * Math.sin(y * .8 + seed) * Math.min(1, Math.max(0, y) / 3)); return [Math.sin(way) * b, Math.cos(way) * b]; };
  // 마디가 성기면 굽은 줄기가 한 번 꺾인 막대기처럼 보이고, 꼭대기까지 올리면 잎 뭉치 위로 토막이 삐져나와요.
  trunk(shape, .17, bark, 7, .8, lean, .8, [-1.1, .1, .5, 1.3, 2.3, 3.4, 4.5, 5.6, 6.7, 7.8, 9, 10.2, HEIGHT - 1]);
  const middle = (y) => new THREE.Vector3(lean(y)[0], y, lean(y)[1]);
  const cloud = (at, size, dim) => {
    // 수관의 바깥쪽 뭉치일수록 바깥으로 기울어요.
    const out = at.clone().sub(middle(at.y)).setY(0), tall = size * (.72 + rng() * .6), axis = up.clone().addScaledVector(out, .06 + rng() * .14).add(new THREE.Vector3(rng() - .5, 0, rng() - .5).multiplyScalar(.4)).normalize(), turn = rng() * 6.28, across = new THREE.Vector3(Math.sin(turn), 0, Math.cos(turn)).cross(axis).normalize(), along = across.clone().cross(axis), top = tiles.clump;
    const point = (x, y, z) => at.clone().addScaledVector(across, x).addScaledVector(axis, y).addScaledVector(along, z), lit = (p, y) => p.clone().sub(at).multiplyScalar(.6).addScaledVector(out.clone().normalize(), size * .5).addScaledVector(up, size * y).normalize();
    for (let i = 0; i < 9; i++) { const u = i % 3 - 1, v = Math.floor(i / 3) - 1, q = point(u * size * .95, tall * (.3 - .32 * (u * u + v * v)), v * size * .95), k = shape.add(q, lit(q, 1), top.x + 1 + (u + 1) / 2 * (top.w - 2), top.y + 1 + (v + 1) / 2 * (top.h - 2), dim * (u || v ? .9 : 1), 1); if (u > -1 && v > -1) shape.index.push(k - 4, k - 3, k - 1, k - 1, k - 3, k); }
    for (let c = 0; c < 3; c++) { const a = c * 1.05 + .4, face = tiles.tufts[Math.floor(rng() * tiles.tufts.length)], flip = rng() > .5 ? -1 : 1, first = shape.at.length / 3; for (const [s, v] of [[-1, 0], [1, 0], [-1, 1], [1, 1]]) { const q = point(Math.sin(a) * s * size * 1.1, tall * (.62 - 1.3 * v), Math.cos(a) * s * size * 1.1); shape.add(q, lit(q, v ? .2 : .9), face.x + 1 + (s * flip + 1) / 2 * (face.w - 2), face.y + 1 + v * (face.h - 2), dim * (v ? .55 : 1), 1); } shape.index.push(first, first + 1, first + 2, first + 2, first + 1, first + 3); }
  };
  for (let i = 0; i < count; i++) {
    const t = (i + rng() * .7) / count, y = low + (HEIGHT - 1 - low) * t ** .85, a = way + i * 2.4 + (rng() - .5) * 1.4, root = middle(y), side = new THREE.Vector3(Math.cos(a), 0, -Math.sin(a)), out = new THREE.Vector3(Math.sin(a), 0, Math.cos(a));
    const reach = HEIGHT * wide / 2 * Math.max(.3, round * Math.sin(Math.min(1, .3 + t * .75) * Math.PI) ** .6 + (1 - round) * (1 - t * .8)) * (.68 + rng() * .42), rise = reach * (.06 + .5 * t + (rng() - .5) * .36);
    const elbow = root.clone().addScaledVector(out, reach * .5).addScaledVector(side, (rng() - .5) * reach * .4).setY(y + rise * .3), tip = root.clone().addScaledVector(out, reach).setY(y + rise);
    for (const [r, q] of [root, elbow, tip].entries()) for (let j = 0; j <= 3; j++) { const b = j / 3 * 6.283, n = side.clone().multiplyScalar(Math.sin(b)).setY(Math.cos(b)), k = shape.add(q.clone().addScaledVector(n, [.095, .07, .03][r] * (1.2 - t * .5)), n, bark.x + 3 + j / 3 * (bark.w - 6), bark.y + 3 + r / 2 * 150, .5, 0); if (r && j) shape.index.push(k - 5, k - 4, k - 1, k - 1, k - 4, k); }
    const clumps = Math.max(1, Math.round(lush * (.62 + reach / 1.7) * (.75 + rng() * .5)));
    // 마지막 뭉치는 가지 끝을 감싸요. 비켜나면 맨가지가 막대기처럼 삐져나와요.
    for (let c = 0; c < clumps; c++) { const u = clumps < 2 ? .9 : .16 + .88 * c / (clumps - 1), spot = u < .5 ? root.clone().lerp(elbow, u * 2) : elbow.clone().lerp(tip, u * 2 - 1); const stray = c < clumps - 1 ? 1 : .15; cloud(spot.addScaledVector(side, (rng() - .5) * reach * .8 * stray).add(up.clone().multiplyScalar((rng() - .4) * 1.3 * stray)), (.34 + rng() ** 1.5 * .56) * (1.12 - t * .25), (.5 + .5 * Math.min(1, u)) * (.72 + .28 * t)); }
  }
  for (let i = 0; i < 4; i++) cloud(middle(HEIGHT - .5 - i * .32).add(new THREE.Vector3((rng() - .5) * i * .5, 0, (rng() - .5) * i * .5)), .4 + i * .1 + rng() * .15, 1);
  return shape;
}

const FIRS = {
  A: { low: .7, wide: .4, gap: .37, lush: 5, sag: .34, ragged: .4 }, B: { low: 2.6, wide: .34, gap: .4, lush: 4.6, sag: .42, ragged: .5 },
  C: { low: 1.3, wide: .38, gap: .46, lush: 4.8, sag: .6, ragged: .44 }, D: { low: .35, wide: .47, gap: .37, lush: 6, sag: .28, ragged: .36 },
}, PINES = {
  A: { low: 6.4, wide: .42, count: 12, bend: .6, round: 1, lush: 3.4 }, B: { low: 4.4, wide: .32, count: 14, bend: 1, round: .7, lush: 3.1 },
  C: { low: 2.4, wide: .38, count: 17, bend: .25, round: .15, lush: 3 }, D: { low: 6.6, wide: .36, count: 11, bend: .9, round: .9, lush: 3.3 },
};

export async function bake(files) {
  const load = (file) => new GLTFLoader().loadAsync(file), [forest, spruce] = await Promise.all(files.map(load)), pictures = new Map();
  for (const { scene } of [forest, spruce]) scene.traverse(({ isMesh, material }) => { if (isMesh) pictures.set(material.name, material.map.image); });
  const picture = (name) => pictures.get(name) ?? (() => { throw new Error(`${name}이 없어요: ${[...pictures.keys()].join(' ')}`); })(), sprigs = ['big_branch_1', 'big_branch_2', 'average_branch_1', 'average_branch_2'].map(picture);
  const atlas = new OffscreenCanvas(WIDE, TALL), paint = atlas.getContext('2d', { willReadFrequently: true }), tiles = { boughs: [] };
  const put = (image, x, y) => { paint.putImageData(image, x, y); return { x, y, w: image.width, h: image.height }; };
  const light = sprigs.map((image, i) => sprig(image, .42, 5 + i)), heavy = sprigs.map((image, i) => sprig(image, .7, 15 + i)), mixed = [...light, ...heavy];
  for (const [i, full] of [1, .86, 1.1, .7].entries()) tiles.boughs.push(put(snow(bough(256, 384, mixed, 21 + i, full), { load: [.52, .4, .6, .32][i], grain: 190, seed: 3 + i }), i % 2 * 256, (i >> 1) * 384));
  tiles.clump = put(snow(clump(256, 256, mixed, 41), { load: .55, grain: 150, seed: 12 }), 0, 768); tiles.tufts = [0, 1].map((i) => put(snow(tuft(192, 128, light, 51 + i * 3), { load: [.46, .34][i], grain: 130, isSide: true, seed: 15 + i }), 256 + i * 192, 768)); tiles.curtain = put(curtain(256, 92, light, 61), 256, 932);
  // 껍질은 그늘 쪽에만 눈이 살짝 묻어요. 소나무는 위로 갈수록 붉어요.
  for (const [i, [name, filter]] of [['bark', 'brightness(.62) saturate(.55)'], ['redbark', 'brightness(.95) saturate(1.25) hue-rotate(-8deg)']].entries()) {
    const canvas = new OffscreenCanvas(64, 512), g = canvas.getContext('2d', { willReadFrequently: true }); g.filter = filter; g.drawImage(picture('Tree_Trunk_01'), 0, 0, 512, 512, 0, 0, 128, 512); tiles[name] = put(g.getImageData(0, 0, 64, 512), 512 + i * 64, 0);
  }

  const trees = {};
  for (const [i, [name, look]] of Object.entries(FIRS).entries()) trees[`fir${name}`] = fir(tiles, 61 + i * 7, look);
  for (const [i, [name, look]] of Object.entries(PINES).entries()) { const shape = trees[`pine${name}`] = pine(tiles, 97 + i * 5, look); for (let k = 2; k < shape.kind.length; k += 3) shape.kind[k] = PINE; }
  // 멀리 서는 나무는 옆에서 찍은 사진 몇 장을 엇갈려 세워요. 찍은 것이 가까운 나무 그대로라 바뀌는 순간이 안 보여요.
  const SCALE = 4, LOW = -.7, stage = document.createElement('canvas'), renderer = new THREE.WebGLRenderer({ canvas: stage, antialias: true, alpha: true, preserveDrawingBuffer: true }), map = new THREE.CanvasTexture(atlas); map.flipY = false; map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
  const skin = new THREE.MeshBasicMaterial({ map, vertexColors: true, alphaTest: .45, side: THREE.DoubleSide }); skin.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vAt;').replace('#include <project_vertex>', '#include <project_vertex>\nvAt = -mvPosition.xyz;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vAt;').replace('#include <color_fragment>', `#include <color_fragment>\n${BELOW.replace('SHEET', 'normalize(cross(dFdx(vAt), dFdy(vAt)))').replace('WHITE', 'smoothstep(.07, .48, diffuseColor.b / max(.05, vColor.b))')}`);
  };
  for (const [i, [name, near]] of Object.entries(trees).entries()) {
    const isPine = name.startsWith('pine'), [W, H, sides] = isPine ? [132, 268, 2] : [160, 512, 3], far = trees[isPine ? name.replace('pine', 'farPine') : name.replace('fir', 'far')] = new Shape(), scene = new THREE.Scene(), half = near.at.reduce((most, _, k) => (k % 3 ? most : Math.max(most, Math.hypot(near.at[k], near.at[k + 2]))), 0) * .96, mesh = new THREE.Mesh(near.geometry(), skin);
    renderer.setSize(W * SCALE, H * SCALE, false); mesh.frustumCulled = false; scene.add(mesh);
    for (let k = 0; k < sides; k++) {
      const a = k / sides * Math.PI, n = i * 3 + k, cell = (i - 4) * sides + k, x = isPine ? 640 + cell % 3 * (W + 4) : 1056 + n % 6 * (W + 4), y = isPine ? Math.floor(cell / 3) * (H + 4) : n < 6 ? 0 : H, cam = new THREE.OrthographicCamera(-half, half, HEIGHT + .05, LOW, 1, 60), right = new THREE.Vector3(Math.cos(a), 0, -Math.sin(a));
      cam.position.set(Math.sin(a) * 30, 0, Math.cos(a) * 30); cam.lookAt(0, 0, 0); renderer.render(scene, cam);
      const small = new OffscreenCanvas(W * 2, H * 2), g = small.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(stage, 0, 0, W * 2, H * 2); paint.imageSmoothingQuality = 'high'; paint.drawImage(small, x, y, W, H);
      // 줄마다 정점을 둬서, 자리마다 다른 굽이를 가까운 나무와 똑같이 받게 해요. 가운데 줄이 없으면 너비가 바뀌는 데에서 줄기가 꺾여요.
      for (let row = 0; row <= 6; row++) for (const side of [-1, 0, 1]) {
        const t = row / 6, id = far.add(right.clone().multiplyScalar(side * half).setY(HEIGHT + .05 + (LOW - HEIGHT - .05) * t), right.clone().multiplyScalar(side * .9).setY(.42).normalize(), x + 1 + (side + 1) / 2 * (W - 2), y + t * (H - 1) + .5, 1, 1, isPine ? PINE : 0);
        if (row && side > -1) far.index.push(id - 4, id - 3, id - 1, id - 1, id - 3, id);
      }
    }
  }
  renderer.dispose();

  // 밑동의 눈 접시와 마른 풀은 게임이 그리는 무늬를 그대로 옮겨 담아요.
  const painted = paintForest().image.data, spots = [[powder, [640, 836, 256, 32]], [grass, [640, 872, 256, 144]], [brush, [900, 836, 140, 114]]];
  for (const [[l, t, w, h], to] of spots) { const image = new ImageData(w, h); for (let j = 0; j < h; j++) image.data.set(painted.subarray(((t + j) * PAINT_WIDE + l) * 4, ((t + j) * PAINT_WIDE + l + w) * 4), j * w * 4); const canvas = new OffscreenCanvas(w, h); canvas.getContext('2d').putImageData(image, 0, 0); paint.drawImage(canvas, ...to); }
  // 잔가지 무늬는 덤불 무늬로 대신해요.
  const places = [...spots, ...twigs.map((tile) => [tile, spots[2][1]])];
  for (const [i, shape] of Object.entries(trees).filter(([name]) => !name.startsWith('far')).map(([, shape]) => shape).entries()) {
    const foot = model(); drift(foot, createRng(789 + i), 1.1, true); litter(foot, 251 + i * 3, .9, true);
    const { position, normal, uv, color } = foot.build().attributes, index = foot.build().index.array, first = shape.at.length / 3;
    for (let k = 0; k < position.count; k++) {
      const u = uv.getX(k) * PAINT_WIDE, v = uv.getY(k) * PAINT_TALL, [[l, t, w, h], [x, y, wide, tall]] = places.find(([[l, t, w, h]]) => u > l && u < l + w && v > t && v < t + h);
      shape.add(new THREE.Vector3().fromBufferAttribute(position, k), new THREE.Vector3().fromBufferAttribute(normal, k).normalize(), x + (u - l) / w * wide, y + (v - t) / h * tall, color.getX(k), color.getY(k), color.getZ(k));
    }
    shape.index.push(...Array.from(index, (k) => k + first));
  }
  return { atlas, trees };
}

const encode = (bytes) => { let text = ''; for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192)); return btoa(text); };
/** 그림(webp)과 정점 묶음. 정점은 종류별로 이어 담아요: 자리(mm), 그림 자리, 순서, 방향, 그늘과 종류 */
export async function pack(files) {
  const { atlas, trees } = await bake(files), list = Object.entries(trees), all = (key) => list.flatMap(([, shape]) => shape[key]);
  const parts = [Int16Array.from(all('at'), (v) => Math.round(v * 1000)), Uint16Array.from(all('uv'), (v) => Math.round(clamp(v) * 65535)), Uint16Array.from(all('index')), Int8Array.from(all('normal'), (v) => Math.round(v * 127)), Int8Array.from(all('kind'), (v, i) => Math.round(i % 3 ? v : v * 100))];
  const bytes = new Uint8Array(parts.reduce((sum, { byteLength }) => sum + byteLength, 0)); let at = 0; for (const part of parts) { bytes.set(new Uint8Array(part.buffer), at); at += part.byteLength; }
  const image = new Uint8Array(await (await atlas.convertToBlob({ type: 'image/webp', quality: .8 })).arrayBuffer());
  return { image: encode(image), bytes: encode(bytes), shapes: Object.fromEntries(list.map(([name, { at, index }]) => [name, [at.length / 3, index.length]])) };
}

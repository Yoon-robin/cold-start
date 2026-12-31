import * as THREE from 'three';
import { clamp, createRng, noise2, type Rng } from '../sim/random.ts';

export const SIZE = 1024;
export type Tile = readonly [number, number, number, number];
export const profile: Tile[] = [[0, 0, 448, 224], [0, 224, 448, 224], [0, 448, 448, 224]];
export const fan: Tile = [448, 0, 448, 320];
/** 소나무 잎뭉치를 옆에서 본 그림 */
export const tuft: Tile = [448, 320, 448, 320];
export const pine: Tile = [896, 0, 128, 304], redPine: Tile = [896, 304, 128, 304], birch: Tile = [896, 608, 128, 416];
export const twigs: Tile[] = [[0, 672, 320, 352], [320, 672, 320, 352]];
export const brush: Tile = [640, 672, 256, 208], grass: Tile = [640, 880, 256, 144];
export const powder: Tile = [640, 640, 256, 32];

type Pixels = Uint8ClampedArray;

/** 가는 잎이 한 픽셀 안에 들어가도 가장자리의 면적이 남게 해요. */
function pen(data: Pixels, [left, top, w, h]: Tile) {
  return (x: number, y: number, u: number, v: number, width: number, rgb: number) => {
    const r = width / 2 + 0.5;
    const x0 = Math.max(2, Math.floor(Math.min(x, u) - r)), x1 = Math.min(w - 3, Math.ceil(Math.max(x, u) + r));
    const y0 = Math.max(2, Math.floor(Math.min(y, v) - r)), y1 = Math.min(h - 3, Math.ceil(Math.max(y, v) + r));
    const dx = u - x, dy = v - y, inv = 1 / (dx * dx + dy * dy + 0.0001);
    for (let j = y0; j <= y1; j++) for (let i = x0; i <= x1; i++) {
      const t = clamp(((i - x) * dx + (j - y) * dy) * inv, 0, 1);
      const d = (i - x - t * dx) ** 2 + (j - y - t * dy) ** 2;
      if (d >= r * r) continue;
      const a = Math.min(1, r - Math.sqrt(d), width);
      const p = ((j + top) * SIZE + i + left) * 4;
      const keep = (1 - a) * data[p + 3] / 255;
      const mix = a / (a + keep);
      data[p] += ((rgb >> 16) - data[p]) * mix;
      data[p + 1] += (((rgb >> 8) & 255) - data[p + 1]) * mix;
      data[p + 2] += ((rgb & 255) - data[p + 2]) * mix;
      data[p + 3] = (a + keep) * 255;
    }
  };
}

// 다섯 가지 무늬가 거친 눈 표면을 공유해요.
function snowCrust() {
  const [, , w, h] = fan;
  const data = new Float32Array(w * h);
  const rng = createRng(9511);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    data[j * w + i] = noise2(i / 5, j / 4, 67) * 2.2 + noise2(i / 12, j / 10, 44) * 2.6 + rng() - 0.5;
  }
  return data;
}

/** 둥근 눈덩이를 찍는 붓. 겹친 곳은 앞쪽 표면만 남겨서 납작한 얼룩 대신 둥근 눈턱을 만들어요. lean은 윗면이 아랫면보다 밝은 정도 */
function lumps(data: Pixels, [left, top, w, h]: Tile, crust: Float32Array, lean: number) {
  const depth = new Float32Array(w * h);
  return (x: number, y: number, rx: number, ry: number, z: number, shade: number) => {
    const x0 = Math.max(3, Math.floor(x - rx)), x1 = Math.min(w - 4, Math.ceil(x + rx));
    const y0 = Math.max(3, Math.floor(y - ry)), y1 = Math.min(h - 4, Math.ceil(y + ry));
    for (let j = y0; j <= y1; j++) for (let i = x0; i <= x1; i++) {
      const grain = crust[j * w + i];
      const a = (i - x + grain * 0.55) / rx, b = (j - y + grain * 0.68) / ry;
      const d = 1 - a * a - b * b;
      if (d < 0) continue;
      const nz = Math.sqrt(d), k = j * w + i;
      if (depth[k] > z + nz * ry) continue;
      depth[k] = z + nz * ry;
      const light = clamp(0.38 + 0.36 * nz - b * lean + a * 0.09 + grain * 0.023, 0, 1);
      const v = (64 + light * 179) * shade + grain * 3;
      const p = ((j + top) * SIZE + i + left) * 4;
      data[p] = v * 0.96;
      data[p + 1] = v + 5;
      data[p + 2] = v * 0.88 + 39;
      data[p + 3] = 255;
    }
  };
}

/** 소나무 잎뭉치. 잔가지 끝마다 바늘 다발이 부챗살로 벌어지고, 다발 사이로 하늘이 비쳐요. */
function needlePad(data: Pixels, tile: Tile, rng: Rng, crust: Float32Array) {
  const [, , w] = tile, line = pen(data, tile), cap = lumps(data, tile, crust, 0.41);
  const greens = [0x16261d, 0x22352a, 0x2f452f, 0x3e5639, 0x1b2e26, 0x4b6040];
  const tips = Array.from({ length: 34 }, (_, i) => {
    const a = (i + rng()) / 34 * Math.PI, r = (0.2 + 0.8 * rng() ** 0.7) * (0.74 + 0.26 * Math.sin(a * 5.3 + 0.6 + 1.4 * Math.sin(a * 2.7)));
    return { x: w / 2 + Math.cos(a) * r * 176, y: 238 - Math.sin(a) * r * 158 + rng() * 14, a, r };
  }).sort((p, q) => q.r - p.r);
  for (const { x, y } of tips) {
    const bx = w / 2 + (x - w / 2) * 0.3 + rng() * 16 - 8, by = 262 - rng() * 26, mx = (x + bx) / 2, my = (y + by) / 2 + 13;
    line(bx, by, mx, my, 4.6, 0x46352a); line(mx, my, x, y, 2.8, 0x3b2d23);
  }
  for (const [i, { x, y, a }] of tips.entries()) {
    for (let j = 0; j < 54; j++) {
      const turn = -a + (rng() - 0.5) * 4.4, back = rng() * 17, px = x + Math.cos(a) * -back, py = y + Math.sin(a) * back, l = 17 + rng() * 17;
      line(px, py, px + Math.cos(turn) * l, py + Math.sin(turn) * l, 0.8 + rng() * 1.1, greens[Math.floor(rng() * 4) + (Math.sin(turn) < -0.4 ? 2 : 0)]);
    }
    if (rng() < 0.5) for (let j = 0; j < 4; j++) cap(x + (j - 1.5) * 9 + rng() * 5, y - 9 - rng() * 5 + Math.abs(j - 1.5) * 3, 8 + rng() * 6, 4.5 + rng() * 3, 1 + i * 0.3, 0.97);
  }
}

function bough(data: Pixels, tile: Tile, rng: Rng, crust: Float32Array, overhead: boolean, load: number) {
  const [left, top, w, h] = tile;
  const line = pen(data, tile), cap = lumps(data, tile, crust, overhead ? 0.19 : 0.41);
  const needles = [0x12231f, 0x283729, 0x425340, 0x273b32, 0x39493a, 0x192c28];

  /** 가지를 따라 이어지는 눈이에요. 잘게 흩으면 멀리서 회색으로 섞이니 한 가지에 한 덩어리로 얹어요. */
  function ridge(x: number, y: number, u: number, v: number, size: number, z: number) {
    const n = Math.max(2, Math.ceil(Math.hypot(u - x, v - y) / (size * 0.45)));
    const phase = rng() * 99;
    for (let j = 0; j <= n; j++) {
      const t = j / n;
      const r = size * (0.92 + noise2(phase + t * n * 0.27, 5, 21) * 0.62) * (1 - t * 0.34);
      cap(x + (u - x) * t, y + (v - y) * t - (overhead ? 1 : r * 0.62), r * (overhead ? 1.12 : 1.55), r * (overhead ? 0.94 : 0.8), z, 0.97);
    }
  }

  function spray(x: number, y: number, u: number, v: number, snow: number, z: number) {
    const angle = Math.atan2(v - y, u - x);
    line(x, y, u, v, 3, 0x3e3426);
    for (let j = 0; j < 29; j++) {
      const t = rng(), a = angle + (rng() - 0.5) * 2.95;
      const l = (5 + rng() * 10) * (1 - t * 0.28);
      const px = x + (u - x) * t, py = y + (v - y) * t;
      line(px, py, px + Math.cos(a) * l, py + Math.sin(a) * l, 0.85 + rng() * 1.55, needles[Math.floor(rng() * needles.length)]);
    }
    if (snow > 0) ridge(x, y, x + (u - x) * 0.72, y + (v - y) * 0.72, (5.5 + rng() * 3.5) * snow, z);
  }

  const mid = (t: number) => h * (overhead ? 0.5 : 0.43) + Math.sin(t * 5) * 8 + Math.sin(10 * t) * 4;
  for (let i = 0; i < 18; i++) line(i * 23, mid(i / 18), (i + 1) * 23, mid((i + 1) / 18), 10 - i * 0.45, 0x493528);
  for (let i = 0; i < 32; i++) {
    const t = (i + rng()) / 33, dir = i % 2 === 0 ? 1 : -1;
    const x = t * 381, y = mid(t);
    const reach = (0.58 + rng() * 0.46) * (1 - t ** 2) ** 0.7;
    const dx = 82 * reach + 19;
    const dy = overhead ? dir * reach * 115 : (rng() * 147 - 54) * reach;
    // 옆에서 보면 눈은 가지 윗면에만 있고 늘어진 잎은 어두워요. 이 대비가 가지의 층을 만들어요.
    const snow = rng() < load && (overhead || dy < 30) ? 0.8 + rng() * 0.5 : 0;
    const count = 4 + Math.floor(reach * 7);
    let px = x, py = y;
    for (let j = 1; j <= count; j++) {
      const f = j / count;
      const bx = x + dx * f, by = y + dy * f + (overhead ? dir : -1) * Math.sin(f * 3) * 10;
      line(px, py, bx, by, 4 - f * 2, 0x372e24);
      const s = j % 2 ? 1 : -1;
      const a = Math.atan2(dy, dx) + s * (0.45 + rng() * 0.88) + (overhead ? 0 : 0.33);
      const l = (18 + rng() * 26) * (0.6 + reach * 0.5);
      spray(bx, by, bx + Math.cos(a) * l, by + Math.sin(a) * l, rng() < 0.62 ? snow : 0, 1 + i * 0.36);
      px = bx; py = by;
    }
    if (snow) ridge(x, y, x + dx * 0.9, y + dy * 0.9, (overhead ? 13 : 14) * snow, 2 + i * 0.36);
  }
  for (let j = 0; j < 24; j++) {
    const t = j / 24, x = t * 408, y = mid(t) + rng() * 20 - 10;
    spray(x, y, x + 28, y + rng() * 35 - 24, 0, 16);
  }
  for (let j = 0; j < 9; j++) {
    const t = j / 9, u = t + 0.13;
    if (rng() < load) ridge(t * 380 + 20, mid(t), u * 396, mid(u) + rng() * 8 - 4, (overhead ? 15 : 20) * (1 - t * 0.45), 18);
  }
  // 끝에서 잘린 눈덩이와 이웃 칸의 색이 밉맵에 섞이지 않게 여백을 둬요.
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const border = Math.min(w - i, j, h - j, i + 7);
    if (border < 17) data[((j + top) * SIZE + i + left) * 4 + 3] *= clamp((border - 5) / 12, 0, 1);
  }
}

function shoots(data: Pixels, tile: Tile, rng: Rng, isBush: boolean) {
  const line = pen(data, tile);
  const [, , w, h] = tile;
  function grow(x: number, y: number, angle: number, length: number, width: number, depth: number) {
    const n = depth > 1 ? 5 : 3;
    let side = rng() < 0.5 ? 1 : -1;
    for (let i = 0; i < n; i++) {
      angle += (rng() - 0.5) * 0.5 - (angle * 0.039 + (x - w / 2) * 0.00044);
      const l = length * (0.65 + rng() * 0.66) / n;
      const u = x + Math.sin(angle) * l, v = y - Math.cos(angle) * l;
      if (u < 6 || u > w - 7 || v < 7) return;
      const r = width * (1 - i / n * 0.42);
      line(x, y, u, v, r, depth > 2 ? 0x6e5e52 : 0x46332b);
      if (rng() < 0.68 && (depth > 0 || Math.abs(angle) > 0.8)) {
        const d = r * 0.53;
        line(x - d, y - d * 0.7, u - d, v - d * 0.7, r * 0.46 + 0.52, rng() < 0.45 ? 0xb8c5ce : 0xe2e8ec);
      }
      if (depth && (i % 2 || i === n - 1 || i === 0 && depth > 2)) {
        grow(u, v, angle + side * (0.38 + rng() * 0.81), length * (0.45 + rng() * 0.32), width * 0.64, depth - 1);
        side *= -1;
      }
      if (depth === 0 && rng() < 0.5) line(u, v, u + side * 2, v - 2, 1.65, 0x503527);
      x = u; y = v;
    }
  }
  if (isBush) {
    for (let i = 0; i < 9; i++) grow(w / 2 + rng() * 76 - 38, h - 4, (rng() - 0.5) * 2, 41 + rng() * 51, 2 + rng() * 2, 3);
  } else {
    grow(w / 2, h - 4, 0, 126, 6.4, 5);
  }
}

function sedges(data: Pixels, rng: Rng) {
  const line = pen(data, grass);
  for (let i = 0; i < 55; i++) {
    const x = 128 + (rng() - 0.5) * 112, dx = (rng() - 0.5) * 149;
    const h = (44 + rng() * 89) * (1 - Math.abs(dx) / 195);
    const tone = [0x9b764c, 0x6c5033, 0xd0ad7c, 0x806641][i % 4];
    let u = x, v = 141;
    for (let j = 1; j <= 6; j++) {
      const t = j / 6;
      const a = x + dx * t ** 1.5, b = 141 - h * t + Math.abs(dx) * t ** 3 * 0.6;
      line(u, v, a, b, 2.1 - t, tone);
      u = a; v = b;
    }
    if (i % 4 === 0) for (let j = 0; j < 10; j++) {
      const y = v - j * 1.7;
      line(u, y, u + rng() * 10 - 5, y - 7, 1.4, rng() < 0.3 ? 0xe4dfcf : 0xb09369);
    }
  }
}

function bark(data: Pixels, tile: Tile, rng: Rng, white: boolean, isRed = false) {
  const [left, top, w, h] = tile;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const p = ((y + top) * SIZE + left + x) * 4;
    const grain = rng() - 0.5;
    const flake = noise2(x / 12, y / 23, 41);
    const crack = noise2(x / 2.7 + flake, y / 15, 18);
    const peel = noise2(x / 15, y / 2.5, 8);
    const c = white ? 172 + 30 * peel + 22 * flake - (flake + peel * 0.52 > 0.79 ? 88 : 0)
      : 71 + 21 * flake + 32 * crack - (Math.abs(crack) < 0.13 ? 27 : 0);
    const v = c + grain * 29;
    data[p] = isRed ? v * 1.08 + 8 : v + 6;
    data[p + 1] = isRed ? v * 0.84 + 3 : v - (white ? 1 : 9);
    data[p + 2] = isRed ? v * 0.68 : v - (white ? 12 : 19);
    data[p + 3] = 255;
  }
  const line = pen(data, tile);
  if (white) for (let i = 0; i < 230; i++) {
    const x = rng() * w, y = rng() * h, len = 1 + rng() ** 3 * 25;
    const r = 0.4 + rng() ** 4 * 2.1 + len * 0.06;
    line(x, y + r, x + len, y + r - 1, r * 0.7, 0xe1d4bd);
    line(x, y, x + len, y - 1, r, rng() < 0.5 ? 0x2e2725 : 0x60544c);
    if (r > 2.3) line(x + 2, y, x + len * 0.36, y - r * 1.7, r * 1.26, 0x382e2a);
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const snow = 0.85 - Math.abs(x / w - 0.52) * 4.8 + noise2(x / 12, y / 42, 3) * 0.64
      + noise2(x / 3, y / 7, 8) * 0.28 + (rng() - 0.5) * 0.28;
    if (snow < 0.12) continue;
    const p = ((y + top) * SIZE + left + x) * 4;
    const c = 145 + Math.min(1, snow) * 72 + rng() * 21;
    data[p] = c - 7;
    data[p + 1] = c + 3;
    data[p + 2] = c + 18;
  }
}

/** 빈 픽셀의 검정이 번지지 않게 알파로 가중하고, 가느다란 잎과 잔가지의 면적 손실을 보정해요. */
function mipmaps(data: Pixels) {
  const levels = [{ data: new Uint8Array(data.buffer), width: SIZE, height: SIZE }];
  for (let n = SIZE / 2; n >= 16; n /= 2) {
    const src = levels[levels.length - 1].data;
    const dst = new Uint8Array(n * n * 4);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const p = (y * n + x) * 4, a = (y * 2 * n + x) * 8, b = a + 8 * n;
      const s = src[a + 3], t = src[a + 7], u = src[b + 3], v = src[b + 7];
      const sum = s + t + u + v;
      if (!sum) continue;
      for (let i = 0; i < 3; i++) {
        dst[p + i] = (src[a + i] * s + src[a + 4 + i] * t + src[b + i] * u + src[b + 4 + i] * v) / sum;
      }
      dst[p + 3] = Math.min(255, sum * (n >= 64 ? 0.293 : 0.26));
    }
    levels.push({ data: dst, width: n, height: n });
  }
  return levels;
}

export function paintForest(): THREE.DataTexture {
  const data = new Uint8ClampedArray(SIZE * SIZE * 4);
  const rng = createRng(6412), crust = snowCrust();
  profile.forEach((tile, i) => bough(data, tile, createRng(631 + i), crust, false, [0.98, 0.78, 0.39][i]));
  bough(data, fan, createRng(438), crust, true, 0.8);
  needlePad(data, tuft, createRng(2217), crust);
  twigs.forEach(tile => shoots(data, tile, rng, false));
  shoots(data, brush, rng, true);
  sedges(data, rng);
  bark(data, pine, rng, false);
  bark(data, birch, rng, true);
  bark(data, redPine, rng, false, true);
  for (let y = 640; y < 672; y++) for (let x = 640; x < 896; x++) {
    const p = (y * SIZE + x) * 4, c = 212 + rng() * 28;
    data[p] = c - 6; data[p + 1] = c; data[p + 2] = c + 10;
    data[p + 3] = clamp((669 - y) / 8, 0, 1) * 255;
  }
  const levels = mipmaps(data);
  const texture = new THREE.DataTexture(levels[0].data, SIZE, SIZE);
  texture.mipmaps = levels;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

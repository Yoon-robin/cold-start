import * as THREE from 'three';
import { clamp, createRng, noise2, type Rng } from '../sim/random.ts';

export const WIDE = 1024, TALL = 512;
export type Tile = readonly [number, number, number, number];
export const twigs: Tile[] = [[0, 0, 320, 352], [320, 0, 320, 352]];
export const brush: Tile = [640, 0, 256, 208], grass: Tile = [640, 208, 256, 144], powder: Tile = [640, 352, 256, 32];
export const birch: Tile = [896, 0, 128, 416], pine: Tile = [0, 352, 128, 160];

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
      const p = ((j + top) * WIDE + i + left) * 4;
      const keep = (1 - a) * data[p + 3] / 255;
      const mix = a / (a + keep);
      data[p] += ((rgb >> 16) - data[p]) * mix;
      data[p + 1] += (((rgb >> 8) & 255) - data[p + 1]) * mix;
      data[p + 2] += ((rgb & 255) - data[p + 2]) * mix;
      data[p + 3] = (a + keep) * 255;
    }
  };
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

function bark(data: Pixels, tile: Tile, rng: Rng, white: boolean) {
  const [left, top, w, h] = tile;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const p = ((y + top) * WIDE + left + x) * 4;
    const grain = rng() - 0.5;
    const flake = noise2(x / 12, y / 23, 41);
    const crack = noise2(x / 2.7 + flake, y / 15, 18);
    const peel = noise2(x / 15, y / 2.5, 8);
    const c = white ? 172 + 30 * peel + 22 * flake - (flake + peel * 0.52 > 0.79 ? 88 : 0)
      : 71 + 21 * flake + 32 * crack - (Math.abs(crack) < 0.13 ? 27 : 0);
    const v = c + grain * 29;
    data[p] = v + 6;
    data[p + 1] = v - (white ? 1 : 9);
    data[p + 2] = v - (white ? 12 : 19);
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
    const p = ((y + top) * WIDE + left + x) * 4;
    const c = 145 + Math.min(1, snow) * 72 + rng() * 21;
    data[p] = c - 7;
    data[p + 1] = c + 3;
    data[p + 2] = c + 18;
  }
}

/** 빈 픽셀의 검정이 번지지 않게 알파로 가중하고, 가느다란 잎과 잔가지의 면적 손실을 보정해요. */
function mipmaps(data: Pixels) {
  const levels = [{ data: new Uint8Array(data.buffer), width: WIDE, height: TALL }];
  for (let w = WIDE / 2, h = TALL / 2; h >= 8; w /= 2, h /= 2) {
    const src = levels[levels.length - 1].data;
    const dst = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const p = (y * w + x) * 4, a = (y * 2 * w + x) * 8, b = a + 8 * w;
      const s = src[a + 3], t = src[a + 7], u = src[b + 3], v = src[b + 7];
      const sum = s + t + u + v;
      if (!sum) continue;
      for (let i = 0; i < 3; i++) {
        dst[p + i] = (src[a + i] * s + src[a + 4 + i] * t + src[b + i] * u + src[b + 4 + i] * v) / sum;
      }
      dst[p + 3] = Math.min(255, sum * (w >= 64 ? 0.293 : 0.26));
    }
    levels.push({ data: dst, width: w, height: h });
  }
  return levels;
}

export function paintForest(): THREE.DataTexture {
  const data = new Uint8ClampedArray(WIDE * TALL * 4), rng = createRng(6412);
  twigs.forEach(tile => shoots(data, tile, rng, false));
  shoots(data, brush, rng, true);
  sedges(data, rng);
  bark(data, pine, rng, false);
  bark(data, birch, rng, true);
  const [left, top, w, h] = powder;
  for (let y = top; y < top + h; y++) for (let x = left; x < left + w; x++) {
    const p = (y * WIDE + x) * 4, c = 212 + rng() * 28;
    data[p] = c - 6; data[p + 1] = c; data[p + 2] = c + 10;
    data[p + 3] = clamp((top + h - 3 - y) / 8, 0, 1) * 255;
  }
  const levels = mipmaps(data);
  const texture = new THREE.DataTexture(levels[0].data, WIDE, TALL);
  texture.mipmaps = levels;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

import * as THREE from 'three';
import { clamp, createRng, hash, noise2 as softNoise, smoothstep } from '../sim/random.ts';

export function paint(width: number, height: number, draw: (g: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  // 다 그린 뒤 점을 읽어 잔결을 더하는 무늬가 많아요. 그래픽 카드에 그리면 되가져올 때까지 기다려요.
  const g = canvas.getContext('2d', { willReadFrequently: true });
  if (!g) throw new Error('2D 캔버스를 만들 수 없어요');
  draw(g);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

// 질감은 백만 점씩 구우니, 해시 대신 미리 뽑아 둔 난수표를 읽어요.
const TABLE = (() => { const rng = createRng(99); return Float32Array.from({ length: 65536 }, () => rng() * 2 - 1); })();
/**
 * 가장자리가 이어지는 잡음 한 겹을 out에 더해요. across와 along은 가로와 세로에 들어가는 잡음 칸 수예요.
 * 여는 시간의 절반이 여기였어요. 한 줄 안에서 되풀이되는 값은 미리 구해 둬요.
 */
function addNoise(out: Float32Array, size: number, across: number, along: number, seed: number, period: number, gain: number): void {
  const left = new Uint16Array(size), right = new Uint16Array(size), blend = new Float64Array(size);
  for (let i = 0; i < size; i++) {
    const x = (i / size) * across, cell = Math.floor(x), f = x - cell;
    left[i] = cell % period;
    right[i] = (left[i] + 1) % period;
    blend[i] = f * f * (3 - 2 * f);
  }
  for (let j = 0, at = 0; j < size; j++) {
    const y = (j / size) * along, cell = Math.floor(y), f = y - cell, v = f * f * (3 - 2 * f), row = cell % period;
    const r0 = row * 347 + seed * 7919, r1 = ((row + 1) % period) * 347 + seed * 7919;
    for (let i = 0; i < size; i++, at++) {
      const u = blend[i], a = TABLE[(r0 + left[i]) & 65535], c = TABLE[(r1 + left[i]) & 65535];
      const top = a + (TABLE[(r0 + right[i]) & 65535] - a) * u, bottom = c + (TABLE[(r1 + right[i]) & 65535] - c) * u;
      out[at] += (top + (bottom - top) * v) * gain;
    }
  }
}

/** 갈수록 잘고 옅어지는 잡음을 여러 겹 쌓아요. */
function addFbm(out: Float32Array, size: number, period: number, seed: number, octaves: number, gain = 1): Float32Array {
  for (let i = 0; i < octaves; i++) addNoise(out, size, period * 2 ** i, period * 2 ** i, seed + i, period * 2 ** i, gain * 0.5 ** (i + 1));
  return out;
}

/** 가장자리가 이어지는 네모 흐림 */
function blur(from: Float32Array, size: number, r: number): Float32Array {
  const out = Float32Array.from(from), line = new Float32Array(size);
  for (const [step, next] of [[1, size], [size, 1]]) for (let j = 0; j < size; j++) {
    let sum = 0;
    for (let i = 0; i < size; i++) line[i] = out[j * next + i * step];
    for (let i = -r; i <= r; i++) sum += line[(i + size) % size];
    for (let i = 0; i < size; i++) {
      out[j * next + i * step] = sum / (2 * r + 1);
      sum += line[(i + r + 1) % size] - line[(i - r + size) % size];
    }
  }
  return out;
}

type Rgba = [number, number, number, number];
interface Relief { size: number; heights: Float32Array; strength: number; /** 점의 색을 out에 적어요. 알파는 거칠기 */ color: (at: number, h: number, out: Rgba) => void }

/** 높이에서 색과 법선을 같이 구워요. 가장자리가 이어져요. */
function bake({ size, heights, color, strength }: Relief, alpha: (h: number) => number = () => 1): { map: THREE.DataTexture; normalMap: THREE.DataTexture } {
  const colors = new Uint8Array(size * size * 4), normals = new Uint8Array(size * size * 4);
  const c: Rgba = [0, 0, 0, 0];
  for (let j = 0, at = 0; j < size; j++) {
    const above = ((j + size - 1) % size) * size, below = ((j + 1) % size) * size, row = j * size;
    for (let i = 0; i < size; i++, at++) {
      const o = at * 4, h = heights[at];
      color(at, h, c);
      for (let n = 0; n < 4; n++) colors[o + n] = clamp(c[n], 0, 1) * 255;
      const dx = (heights[row + ((i + size - 1) % size)] - heights[row + ((i + 1) % size)]) * strength, dy = (heights[above + i] - heights[below + i]) * strength;
      const l = 1 / Math.sqrt(dx * dx + dy * dy + 1);
      normals[o] = (dx * l * 0.5 + 0.5) * 255;
      normals[o + 1] = (dy * l * 0.5 + 0.5) * 255;
      normals[o + 2] = (l * 0.5 + 0.5) * 255;
      normals[o + 3] = alpha(h) * 255;
    }
  }
  const finish = (data: Uint8Array, isColor: boolean) => {
    const t = new THREE.DataTexture(data, size, size);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.generateMipmaps = true;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.magFilter = THREE.LinearFilter;
    t.anisotropy = 12;
    if (isColor) t.colorSpace = THREE.SRGBColorSpace;
    t.needsUpdate = true;
    return t;
  };
  return { map: finish(colors, true), normalMap: finish(normals, false) };
}

export const ROAD_SPAN = 16;

/** 다져진 눈길: 바퀴 자국은 어둡고 매끈하고, 가장자리는 희고 푸석해요. 가로는 길 폭 16m, 세로는 길이 16m. */
export function bakeRoad(size: number) {
  const layer = () => new Float32Array(size * size);
  // 길 방향으로 길게 늘어진 타이어 자국
  const heights = layer();
  addNoise(heights, size, 150, 6, 11, 6, 0.3);
  addNoise(heights, size, 64, 3, 12, 3, 0.25);
  const chunk = addFbm(layer(), size, 40, 20, 4), sway = layer();
  addNoise(sway, size, 0, 4, 5, 4, 0.16);
  for (let at = 0; at < heights.length; at++) {
    const a = Math.abs(((at % size) / size - 0.5) * ROAD_SPAN + sway[at]);
    const loose = smoothstep(2.6, 4.2, a);
    heights[at] = heights[at] * 0.7 * (1 - loose) + chunk[at] * (0.22 + loose * 0.3);
  }
  const scuff = addFbm(layer(), size, 12, 20, 4), grain = addFbm(layer(), size, 112, 40, 4);
  return bake({
    size, heights, strength: 5,
    color(at, _h, out) {
      out[0] = .72 + scuff[at] * .44;
      out[1] = .72 + chunk[at] * .44;
      out[2] = .72 + grain[at] * .44;
      out[3] = 1;
    },
  });
}

// 눈이 얇게 떨어져 나간 조각은 윗면이 평평하고 한쪽 모서리만 날카로워요.
function flakes(size: number) {
  const rng = createRng(138), pile = new Float32Array(size * size);
  for (let n = 0; n < 2200; n++) {
    const x = rng() * size, y = rng() * size, a = rng() * Math.PI, c = Math.cos(a), s = Math.sin(a);
    const r = 2 + 21 * rng() ** 3, narrow = 1 + rng() * 1.8, tilt = rng() * 0.52 - 0.26;
    const high = (0.22 + r * 0.026) * (0.59 + rng() * 0.58);
    for (let j = Math.floor(y - r); j <= y + r; j++) for (let i = Math.floor(x - r); i <= x + r; i++) {
      const u = ((i - x) * c + (j - y) * s) / r, v = ((j - y) * c - (i - x) * s) * narrow / r;
      const edge = 1 - Math.max(Math.abs(u), Math.abs(v), 0.72 * Math.abs(u + v), 0.86 * Math.abs(u - v));
      if (edge <= 0) continue;
      const k = (j + size) % size * size + (i + size) % size;
      pile[k] = Math.max(pile[k], high * Math.min(0.83 + u * tilt, edge * (3 + v * 1.9)));
    }
  }
  return pile;
}

// 바람에 쌓인 큰 결, 부서진 표면, 바위 틈, 눈 조각을 한 장에 담아요.
export function bakeSnow(size: number) {
  const field = (n: number, seed: number, layers: number) => addFbm(new Float32Array(size * size), size, n, seed, layers);
  const drift = field(6, 50, 5), crust = field(31, 152, 4), cuts = field(11, 76, 5);
  const data = new Uint8Array(size * size * 4), chips = flakes(size);
  for (let i = 0; i < drift.length; i++) {
    data[i * 4] = 128 + drift[i] * 127;
    data[i * 4 + 1] = 128 + crust[i] * 127;
    data[i * 4 + 2] = 255 * smoothstep(0, 0.19, Math.abs(cuts[i] + crust[i] * 0.17));
    data[i * 4 + 3] = 255 * clamp(0.14 + chips[i] + TABLE[(i + (i >> 9) * 73) & 65535] * 0.012 + crust[i] * 0.14, 0, 1);
  }
  return repeatMap(data, size);
}

// 한 절리 안에서는 경사가 일정하고, 위를 향한 파단면에만 눈이 걸려요.
export function bakeRock(size: number) {
  const field = (n: number, seed: number) => addFbm(new Float32Array(size * size), size, n, seed, 5);
  const bend = field(6, 84), split = field(15, 95), grit = field(47, 116);
  const data = new Uint8Array(size * size * 4);
  for (let i = 0; i < bend.length; i++) {
    const u = (i % size) / size, v = Math.floor(i / size) / size;
    const x = 8 * u + 2 * v + split[i] * 0.13 + grit[i] * 0.072;
    const y = 9 * v + bend[i] * 0.37 + grit[i] * 0.098;
    let near = Infinity, next = Infinity, face = 0, dx = 0, dy = 0, rise = 0, other = 0;
    for (let b = Math.floor(y) - 1; b <= Math.floor(y) + 1; b++) for (let a = Math.floor(x) - 1; a <= Math.floor(x) + 1; a++) {
      const k = ((a - 2 * Math.floor(b / 9) + 8) % 8 + (b + 9) % 9 * 8) * 5;
      const l = Math.abs(x - a - 0.5 - TABLE[k] * 0.44), h = y - b - 0.5 - TABLE[k + 1] * 0.43;
      const d = 0.65 * (l * l + h * h) + 0.35 * Math.max(l, Math.abs(h));
      if (d < near) {
        next = near; other = rise;
        near = d; rise = h;
        dx = TABLE[k + 2]; dy = TABLE[k + 3]; face = TABLE[k + 4];
      } else if (d < next) { next = d; other = h; }
    }
    const gap = next - near;
    const shelf = smoothstep(-0.25, 0.34, face + split[i] * 1.2) * smoothstep(0.34, 0.83, rise - other) * (1 - smoothstep(0.045, 0.53 + 0.28 * face, gap));
    data[i * 4] = 128 + 126 * dx;
    data[i * 4 + 1] = 128 + 126 * (dy * 0.68 * (1 - shelf) + shelf);
    data[i * 4 + 2] = 255 * smoothstep(0, 0.091 + 0.08 * split[i], gap);
    data[i * 4 + 3] = 255 * clamp(0.5 + face * 0.32 - 0.32 * smoothstep(0.4, 0.85, other - rise) * (1 - smoothstep(0, 0.32, gap)) + grit[i] * 0.22 + split[i] * 0.12, 0, 1);
  }
  return repeatMap(data, size);
}

function repeatMap(data: Uint8Array<ArrayBuffer>, size: number) {
  const map = new THREE.DataTexture(data, size, size);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.generateMipmaps = true;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.magFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  return map;
}

/** 크고 작은 눈덩이가 겹친 모습. RG는 법선, A는 높이예요. 가장자리가 이어져요. */
export function bakeClumps(size: number): THREE.DataTexture {
  const rng = createRng(31), heights = new Float32Array(size * size);
  for (let n = 0; n < 2600; n++) {
    const r = 2 + 26 * rng() ** 5, x = rng() * size, y = rng() * size, flat = 0.55 + rng() * 0.45, squash = 0.7 + rng() * 0.6;
    for (let j = Math.floor(y - r); j <= y + r; j++) for (let i = Math.floor(x - r); i <= x + r; i++) {
      const d = 1 - ((i - x) ** 2 * squash + (j - y) ** 2 / squash) / (r * r);
      if (d <= 0) continue;
      const at = ((j + size) % size) * size + ((i + size) % size);
      heights[at] = Math.max(heights[at], Math.sqrt(d) * r * flat);
    }
  }
  for (let at = 0; at < heights.length; at++) heights[at] *= 0.42;
  return bake({ size, heights: addFbm(heights, size, 24, 70, 4, 2.4), strength: 1, color() {} }, (h) => clamp(0.32 + h / 13, 0, 1)).normalMap;
}

/** 제설차가 밀어 쌓아 부서진 눈덩이. 모난 덩어리 위에 부스러기가 얹혀요. RG는 법선, B는 덩어리 사이로 빛이 드는 정도, A는 높이예요. 가장자리가 이어져요. */
export function bakeRubble(size: number): THREE.DataTexture {
  const rng = createRng(207), heights = new Float32Array(size * size), sides = 7, unit = size / 512;
  const at = (x: number, y: number) => ((Math.floor(y) + size) % size) * size + ((Math.floor(x) + size) % size);
  for (let n = 0, all = 5200; n < all; n++) {
    // 큰 덩어리를 먼저 쌓고 잔 것을 그 위에 흩어요.
    const r = (2.2 + 30 * (1 - n / all) ** 4 * (0.4 + rng() * 0.6)) * unit, x = rng() * size, y = rng() * size;
    const turn = rng() * 6.28, lean = rng() * 6.28, tip = rng() * 0.5, dx = Math.cos(lean) * tip, dy = Math.sin(lean) * tip;
    const cuts = Array.from({ length: sides }, (_, i) => { const a = turn + (i + rng() * 0.7) * 6.283 / sides, away = r * (0.62 + rng() * 0.38); return [Math.cos(a) / away, Math.sin(a) / away]; });
    const floor = heights[at(x, y)] * (0.45 + 0.4 * rng()), tall = r * (0.5 + rng() * 0.55), round = 1.5 + rng() * 2;
    for (let j = Math.floor(y - r); j <= y + r; j++) for (let i = Math.floor(x - r); i <= x + r; i++) {
      let out = 0;
      for (const [cx, cy] of cuts) out = Math.max(out, (i - x) * cx + (j - y) * cy);
      if (out >= 1) continue;
      const k = at(i, j);
      heights[k] = Math.max(heights[k], floor + tall * (1 - out ** round) + (i - x) * dx + (j - y) * dy);
    }
  }
  addFbm(heights, size, 64, 90, 3, 2.6 * unit);
  // 둘레보다 낮은 데에는 빛이 덜 들어요.
  const near = blur(heights, size, Math.round(5 * unit)), wide = blur(heights, size, Math.round(17 * unit));
  const map = bake({ size, heights, strength: 0.5 / unit, color() {} }, (h) => clamp(h / (40 * unit), 0, 1)).normalMap, data = map.image.data as Uint8Array;
  for (let i = 0; i < heights.length; i++) data[i * 4 + 2] = 255 * clamp(0.78 + ((heights[i] - near[i]) * 0.05 + (heights[i] - wide[i]) * 0.045) / unit, 0, 1);
  return map;
}

/** 전조등이 닿는 데까지: 가운데에서 옆과 위아래로 벌어진 각의 탄젠트 */
export const BEAM_REACH = { x: 1.96, y: 0.842 } as const;

/**
 * 할로겐 하향등이 그쪽으로 내는 세기 0..1. across와 up은 가운데에서 옆(오른쪽이 +)과 위로 벌어진 각의 탄젠트예요.
 * 빛은 옆으로 넓고 납작하고 위가 1도 안에서 또렷하게 잘려요. 잘린 선은 오른쪽 갓길 쪽으로 올라가서, 언덕과 눈벽에 진짜 차처럼 밝은 띠와 그늘의 경계가 생겨요.
 * 옆으로는 30도에서 가운데의 열에 하나, 45도에서 서른에 하나쯤이 남아요. 이것이 없으면 급한 굽이에서 지금 가려는 쪽 길이 까매요.
 */
export function beamAt(across: number, up: number): number {
  const flat = 0.018 - up, below = flat + clamp(across, 0, 0.22) * 0.24, under = Math.max(0, flat);
  // 두 등이 저마다 만드는 밝은 자리와, 렌즈의 세로 골이 옆으로 펴 놓은 빛
  const spots = 0.8 * Math.exp(-(((across + 0.13) / 0.17) ** 2)) + Math.exp(-(((across - 0.1) / 0.19) ** 2));
  const spread = 0.8 * Math.exp(-((across / 0.62) ** 2)) + 0.2 * Math.exp(-((across / 1.15) ** 2));
  const main = smoothstep(-0.011, 0.011, below) * (0.9 * spots * Math.exp(-(((flat - 0.022) / 0.055) ** 2)) + 0.58 * spread * Math.exp(-under * 7.5));
  // 잘린 선 위로도 렌즈에서 흩어진 빛이 조금 새서 표지와 나무 밑동이 보여요. 차 바로 앞에서는 거두어요. 보닛 시점에서 눈이 하얗게 타요.
  const glare = 0.035 * Math.exp(-((across / 0.7) ** 2)) * smoothstep(0.75, 0, Math.abs(up - 0.08)) * Math.exp(-under * 12);
  return 0.66 * (main + glare) * smoothstep(1.9, 0.85, Math.hypot(across, up * 1.6)) * smoothstep(-0.84, -0.45, up);
}

export function paintBeam(): THREE.CanvasTexture {
  const w = 1024, h = 512;
  return paint(w, h, (g) => {
    const image = g.createImageData(w, h);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const across = ((i / w) * 2 - 1) * BEAM_REACH.x, up = (1 - (j / h) * 2) * BEAM_REACH.y;
      const light = beamAt(across, up) * (1 + 0.12 * softNoise(across * 34, up * 6, 3));
      const v = clamp(light, 0, 1) ** (1 / 2.2) * 255;
      const o = (j * w + i) * 4;
      image.data[o] = image.data[o + 1] = image.data[o + 2] = v;
      image.data[o + 3] = 255;
    }
    g.putImageData(image, 0, 0);
  });
}

/** 등불의 번짐. 한가운데는 뾰족하고 꼬리는 길게 스러져요. */
export function paintGlow(): THREE.DataTexture {
  const size = 256, data = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    const x = ((i % size) + 0.5) / size * 2 - 1, y = Math.floor(i / size + 0.5 / size) / size * 2 - 1, r = Math.min(1, Math.hypot(x, y));
    const light = (1 - r) ** 3 / (1 + (r / 0.045) ** 1.7);
    // 세기를 색과 투명도에 반씩 나눠 담아요. 한쪽에만 담으면 옅은 꼬리가 여덟 비트의 계단으로 끊겨 둥근 고리가 보여요.
    const half = Math.sqrt(Math.min(1, light));
    data.fill(255 * half ** (1 / 2.2), i * 4, i * 4 + 3);
    data[i * 4 + 3] = 255 * half;
  }
  const map = new THREE.DataTexture(data, size, size);
  map.colorSpace = THREE.SRGBColorSpace;
  map.magFilter = THREE.LinearFilter;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.generateMipmaps = map.needsUpdate = true;
  return map;
}

/** 차에 묻은 눈과 때의 무늬. 반사되는 나뭇가지를 매 화소마다 계산하지 않도록 잡음의 옆 채널에 그려 둬요. */
export function paintGrain(): THREE.DataTexture {
  const data = new Uint8Array(256 * 256 * 2).fill(255);
  for (let i = 0; i < data.length; i += 2) data[i] = hash(i, 7, 19) * 256;
  for (let i = 0; i < 29; i++) {
    const x = Math.floor(hash(i, 1, 7) * 256), h = Math.floor(45 + 151 * hash(i, 2, 9));
    for (let y = 0; y < h; y++) {
      const d = h - y, w = .48 + d * .089 * (.29 + .57 * (d % 19) / 19 + .55 * hash(i, y, 3));
      for (let j = -Math.floor(w); j <= w; j++) data[(y * 256 + ((x + j) & 255)) * 2 + 1] = 28;
    }
  }
  const texture = new THREE.DataTexture(data, 256, 256, THREE.RGFormat);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

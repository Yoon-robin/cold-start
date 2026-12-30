import * as THREE from 'three';
import { clamp, createRng, noise2 as softNoise, smoothstep } from '../sim/random.ts';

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
  const chunk = addFbm(layer(), size, 40, 20, 4), patch = addFbm(layer(), size, 5, 30, 4), sway = layer(), wide = layer();
  addNoise(sway, size, 0, 4, 5, 4, 0.16);
  for (let at = 0; at < heights.length; at++) {
    const a = (wide[at] = Math.abs(((at % size) / size - 0.5) * ROAD_SPAN + sway[at]));
    const loose = smoothstep(2.6, 4.2, a);
    heights[at] = heights[at] * 0.7 * (1 - loose) + chunk[at] * (0.22 + loose * 0.3);
  }
  return bake({
    size, heights, strength: 5,
    color(at, h, out) {
      const a = wide[at];
      const rut = Math.max(Math.exp(-(((a - 0.85) / 0.42) ** 2)), 0.8 * Math.exp(-(((a - 2.3) / 0.4) ** 2)));
      const wear = clamp(rut * (0.35 + smoothstep(-0.25, 0.4, patch[at]) * 0.65), 0, 1);
      const base = 0.87 + h * 0.1 - wear * 0.36;
      out[0] = base; out[1] = base * (1.005 + wear * 0.01); out[2] = base * (1.02 + wear * 0.03); out[3] = 0.92 - wear * 0.42;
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
    const x = 7 * u + 2 * v + split[i] * 0.21, y = 10 * v + bend[i] * 0.53 + grit[i] * 0.1;
    let near = Infinity, next = Infinity, face = 0, rise = 0, other = 0;
    for (let b = Math.floor(y) - 1; b <= Math.floor(y) + 1; b++) for (let a = Math.floor(x) - 1; a <= Math.floor(x) + 1; a++) {
      // 세로로 한 바퀴 돌면 기울기만큼 가로 두 칸이 밀려요.
      const k = ((a + 7 - 2 * Math.floor(b / 10)) % 7 + (b + 10) % 10 * 7) * 5;
      const dx = x - a - 0.5 - TABLE[k] * 0.41, dy = y - b - 0.5 - TABLE[k + 1] * 0.4;
      const d = dx * dx + dy * dy;
      if (d < near) {
        next = near; other = rise;
        near = d; rise = dy;
        face = 0.56 + TABLE[k + 2] * 0.19 + dx * TABLE[k + 3] * 0.35 + dy * TABLE[k + 4] * 0.31;
      } else if (d < next) { next = d; other = dy; }
    }
    const gap = next - near, edge = smoothstep(0, 0.24, gap);
    const vein = Math.sin((v * 41 + bend[i] * 1.32 + split[i] * 0.62) * 6.283185);
    data[i * 4] = 255 * clamp(face * (0.42 + edge * 0.58) + grit[i] * 0.13 + vein * 0.032, 0, 1);
    data[i * 4 + 1] = 255 * smoothstep(0.13, 0.83, rise - other) * (1 - smoothstep(0.04, 0.49, gap));
    data[i * 4 + 2] = 255 * smoothstep(0, 0.13, gap);
    data[i * 4 + 3] = 255 * clamp(0.5 + split[i] * 0.57 + grit[i] * 0.37 + vein * 0.094, 0, 1);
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

/** 전조등이 닿는 데까지: 가운데에서 옆과 위아래로 벌어진 각의 탄젠트 */
export const BEAM_REACH = { x: 1.96, y: 0.842 } as const;

/**
 * 할로겐 하향등이 그쪽으로 내는 세기 0..1. across와 up은 가운데에서 옆(오른쪽이 +)과 위로 벌어진 각의 탄젠트예요.
 * 위는 어둡게 잘리고, 가운데 아래가 가장 밝아요. 옆으로는 30도에서 가운데의 열에 하나, 45도에서 서른에 하나쯤이 남아요. 이것이 없으면 급한 굽이에서 지금 가려는 쪽 길이 까매요.
 */
export function beamAt(across: number, up: number): number {
  const x = across / BEAM_REACH.y, y = up / BEAM_REACH.y;
  const spots = Math.exp(-(((x + 0.09) / 0.2) ** 2)) + Math.exp(-(((x - 0.13) / 0.22) ** 2));
  const wide = Math.exp(-((x / 0.8) ** 2));
  // 오른쪽 위로 살짝 올라가는 컷오프
  const below = 0.05 + clamp(x, 0, 1) * 0.16 - y;
  const upper = smoothstep(-0.07, 0.045, below);
  const fall = Math.exp(-Math.max(0, below) * 5) + 0.002;
  // 위로 새는 빛도 차 바로 앞에서는 거두어요. 보닛 시점에서 눈이 하얗게 타요.
  const near = Math.exp(-Math.max(0, below - 0.13) * 9);
  const main = (upper * fall * (spots * 0.5 + wide * 0.52) + wide * 0.13 * near * smoothstep(0.95, 0, Math.abs(y - 0.1))) * smoothstep(1, 0.3, Math.hypot(x, y));
  // 옆으로 퍼진 빛은 컷오프가 무뎌서 나무 밑동까지 조금 새요.
  const side = 0.13 * Math.exp(-(across ** 2)) * smoothstep(0.25, 0.7, Math.abs(across)) * smoothstep(-0.3, 0.12, below) * Math.exp(-Math.max(0, below) * 2.2);
  return main * smoothstep(Math.cos(0.7), Math.cos(0.35), 1 / Math.hypot(1, across, up)) + side;
}

export function paintBeam(): THREE.CanvasTexture {
  const w = 1024, h = 512;
  return paint(w, h, (g) => {
    const image = g.createImageData(w, h);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const across = ((i / w) * 2 - 1) * BEAM_REACH.x, up = (1 - (j / h) * 2) * BEAM_REACH.y;
      const light = beamAt(across, up) * (1 + 0.07 * softNoise((across / BEAM_REACH.y) * 24, (up / BEAM_REACH.y) * 5, 3));
      const v = clamp(light, 0, 1) ** (1 / 2.2) * 255;
      const o = (j * w + i) * 4;
      image.data[o] = image.data[o + 1] = image.data[o + 2] = v;
      image.data[o + 3] = 255;
    }
    g.putImageData(image, 0, 0);
  });
}

/** isSmeared면 와이퍼가 쓸고 간 젖은 유리에서처럼 빛줄기가 뻗어요. */
export function paintGlow(isSmeared = false): THREE.CanvasTexture {
  return paint(256, 256, (g) => {
    const glow = g.createRadialGradient(128, 128, 0, 128, 128, 128);
    glow.addColorStop(0, 'rgba(255,255,255,1)');
    glow.addColorStop(0.06, 'rgba(255,255,255,.55)');
    glow.addColorStop(0.2, 'rgba(255,255,255,.17)');
    glow.addColorStop(0.5, 'rgba(255,255,255,.045)');
    glow.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = glow;
    g.fillRect(0, 0, 256, 256);
    if (!isSmeared) return;
    g.globalCompositeOperation = 'lighter';
    g.translate(128, 128);
    for (const [turn, long, power] of [[0.12, 1, 0.5], [1.32, 0.8, 0.34], [1.74, 0.62, 0.22], [2.75, 0.5, 0.18]]) {
      g.save();
      g.rotate(turn);
      g.scale(long, 0.018);
      const ray = g.createRadialGradient(0, 0, 0, 0, 0, 127);
      ray.addColorStop(0, `rgba(255,255,255,${power})`);
      ray.addColorStop(0.35, `rgba(255,255,255,${power * 0.3})`);
      ray.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = ray;
      g.fillRect(-128, -128, 256, 256);
      g.restore();
    }
  });
}

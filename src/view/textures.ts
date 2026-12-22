import * as THREE from 'three';
import { clamp, createRng, noise2 as softNoise, smoothstep } from '../sim/random.ts';

export function paint(width: number, height: number, draw: (g: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const g = canvas.getContext('2d');
  if (!g) throw new Error('2D 캔버스를 만들 수 없어요');
  draw(g);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

// 질감은 백만 점씩 구우니, 해시 대신 미리 뽑아 둔 난수표를 읽어요.
const TABLE = (() => { const rng = createRng(99); return Float32Array.from({ length: 65536 }, () => rng() * 2 - 1); })();
function noise2(x: number, y: number, seed: number, period: number): number {
  const i = Math.floor(x), j = Math.floor(y);
  let u = x - i, v = y - j;
  u *= u * (3 - 2 * u); v *= v * (3 - 2 * v);
  const x0 = ((i % period) + period) % period, y0 = ((j % period) + period) % period;
  const x1 = x0 + 1 === period ? 0 : x0 + 1, y1 = y0 + 1 === period ? 0 : y0 + 1;
  const r0 = y0 * 347 + seed * 7919, r1 = y1 * 347 + seed * 7919;
  const a = TABLE[(r0 + x0) & 65535], b = TABLE[(r0 + x1) & 65535], c = TABLE[(r1 + x0) & 65535], d = TABLE[(r1 + x1) & 65535];
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

interface Relief { size: number; height: (u: number, v: number) => number; color: (u: number, v: number, h: number) => [number, number, number, number]; strength: number }

/** 높이 함수 하나에서 색(알파는 거칠기)과 법선을 같이 구워요. 가장자리가 이어져요. */
function bake({ size, height, color, strength }: Relief): { map: THREE.DataTexture; normalMap: THREE.DataTexture } {
  const heights = new Float32Array(size * size);
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) heights[j * size + i] = height(i / size, j / size);
  const colors = new Uint8Array(size * size * 4), normals = new Uint8Array(size * size * 4);
  const at = (i: number, j: number) => heights[((j + size) % size) * size + ((i + size) % size)];
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
    const o = (j * size + i) * 4;
    const c = color(i / size, j / size, at(i, j));
    for (let n = 0; n < 4; n++) colors[o + n] = clamp(c[n], 0, 1) * 255;
    const dx = (at(i - 1, j) - at(i + 1, j)) * strength, dy = (at(i, j - 1) - at(i, j + 1)) * strength;
    const l = 1 / Math.hypot(dx, dy, 1);
    normals.set([(dx * l * 0.5 + 0.5) * 255, (dy * l * 0.5 + 0.5) * 255, (l * 0.5 + 0.5) * 255, 255], o);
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

const fbm = (u: number, v: number, period: number, seed: number, octaves: number) => {
  let sum = 0, gain = 0.5;
  for (let i = 0; i < octaves; i++, period *= 2, gain *= 0.5) sum += noise2(u * period, v * period, seed + i, period) * gain;
  return sum;
};

export const ROAD_SPAN = 16;

/** 다져진 눈길: 바퀴 자국은 어둡고 매끈하고, 가장자리는 희고 푸석해요. u는 길 폭 16m, v는 길이 16m. */
export function bakeRoad(size: number) {
  return bake({
    size,
    strength: 5,
    height(u, v) {
      const lat = (u - 0.5) * ROAD_SPAN + noise2(v * 4, 1, 5, 4) * 0.16;
      const a = Math.abs(lat);
      const loose = smoothstep(2.6, 4.2, a);
      // 길 방향으로 길게 늘어진 타이어 자국
      const tread = noise2(u * 150, v * 6, 11, 6) * 0.3 + noise2(u * 64, v * 3, 12, 3) * 0.25;
      const chunk = fbm(u, v, 40, 20, 4);
      return tread * 0.7 * (1 - loose) + chunk * (0.22 + loose * 0.3);
    },
    color(u, v, h) {
      const lat = (u - 0.5) * ROAD_SPAN + noise2(v * 4, 1, 5, 4) * 0.16;
      const a = Math.abs(lat);
      const rut = Math.max(Math.exp(-(((a - 0.85) / 0.42) ** 2)), 0.8 * Math.exp(-(((a - 2.3) / 0.4) ** 2)));
      const patch = smoothstep(-0.25, 0.4, fbm(u, v, 5, 30, 4));
      const wear = clamp(rut * (0.35 + patch * 0.65), 0, 1);
      const base = 0.87 + h * 0.1 - wear * 0.36;
      return [base, base * (1.005 + wear * 0.01), base * (1.02 + wear * 0.03), 0.92 - wear * 0.42];
    },
  });
}

export function bakeSnow(size: number) {
  return bake({
    size,
    strength: 2.2,
    height: (u, v) => fbm(u, v, 5, 50, 6) * 1.1,
    color: (_u, _v, h) => [0.88 + h * 0.07, 0.9 + h * 0.07, 0.94 + h * 0.05, 1],
  });
}

/** 전나무 가지 한 장. 위쪽에 눈이 얹혀 있어요. */
export function paintBough(): THREE.CanvasTexture {
  return paint(512, 512, (g) => {
    const rng = createRng(12);
    const twigs: [number, number, number, number][] = [];
    for (let i = 0; i < 26; i++) {
      const t = i / 26;
      const y = 500 - t * 470;
      const reach = (1 - t) ** 0.8 * 215 + 24;
      for (const side of [-1, 1]) twigs.push([256, y, 256 + side * reach * (0.8 + rng() * 0.3), y - reach * (0.42 + rng() * 0.2)]);
    }
    g.lineCap = 'round';
    g.strokeStyle = '#2b211a';
    g.lineWidth = 9;
    g.beginPath(); g.moveTo(256, 512); g.lineTo(256, 30); g.stroke();
    const needles = (x0: number, y0: number, x1: number, y1: number, length: number, tones: string[], density: number) => {
      const n = Math.floor(Math.hypot(x1 - x0, y1 - y0) * density);
      const turn = Math.atan2(y1 - y0, x1 - x0);
      for (let i = 0; i < n; i++) {
        const t = i / n;
        const x = x0 + (x1 - x0) * t, y = y0 + (y1 - y0) * t;
        const a = turn + (rng() < 0.5 ? -1 : 1) * (0.5 + rng() * 0.6);
        const l = length * (0.7 + rng() * 0.5) * (1 - t * 0.35);
        g.strokeStyle = tones[Math.floor(rng() * tones.length)];
        g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke();
      }
    };
    g.lineWidth = 3.2;
    for (const [x0, y0, x1, y1] of twigs) needles(x0, y0, x1, y1, 25, ['#16241d', '#1d3026', '#26392c', '#101c17'], 0.8);
    g.lineWidth = 4;
    for (const [x0, y0, x1, y1] of twigs) {
      if (rng() < 0.2) continue;
      const from = 0.2 + rng() * 0.25;
      needles(x0 + (x1 - x0) * from, y0 + (y1 - y0) * from - 3, x1, y1 - 3, 17, ['#dfe7ee', '#c6d2dd', '#eef3f7', '#a9b8c6'], 0.62);
    }
    for (let i = 0; i < 80; i++) {
      const [x0, y0, x1, y1] = twigs[Math.floor(rng() * twigs.length)];
      const t = 0.15 + rng() * 0.8;
      g.fillStyle = rng() < 0.5 ? '#e4ebf1' : '#cfdae4';
      g.beginPath(); g.ellipse(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t - 4, 8 + rng() * 14, 5 + rng() * 6, 0, 0, 7); g.fill();
    }
  });
}

/** 잎이 진 잔가지 */
export function paintTwigs(): THREE.CanvasTexture {
  return paint(512, 512, (g) => {
    const rng = createRng(4);
    g.lineCap = 'round';
    const grow = (x: number, y: number, a: number, length: number, width: number, depth: number): void => {
      const x1 = x + Math.cos(a) * length, y1 = y + Math.sin(a) * length;
      g.strokeStyle = width > 5 ? '#8d8580' : '#4a3f3a';
      g.lineWidth = Math.max(2, width);
      g.beginPath(); g.moveTo(x, y); g.lineTo(x1, y1); g.stroke();
      if (depth && Math.abs(Math.cos(a)) > 0.25) {
        g.strokeStyle = '#dbe4ec';
        g.lineWidth = Math.max(1.6, width * 0.6);
        g.beginPath(); g.moveTo(x, y - width * 0.5); g.lineTo(x1, y1 - width * 0.5); g.stroke();
      }
      if (!depth) return;
      const n = depth > 3 ? 3 : 2;
      for (let i = 0; i < n; i++) grow(x1, y1, a + (rng() - 0.5) * 1.35, length * (0.66 + rng() * 0.2), width * 0.62, depth - 1);
    };
    grow(256, 512, -Math.PI / 2, 120, 11, 6);
  });
}

export function paintBark(isBirch: boolean): THREE.CanvasTexture {
  const texture = paint(128, 512, (g) => {
    const rng = createRng(isBirch ? 8 : 9);
    g.fillStyle = isBirch ? '#d6d3cb' : '#4a3a2f';
    g.fillRect(0, 0, 128, 512);
    for (let i = 0; i < (isBirch ? 150 : 700); i++) {
      const x = rng() * 128, y = rng() * 512;
      if (isBirch) {
        g.fillStyle = rng() < 0.3 ? '#1f1c1b' : `rgba(70,62,58,${0.2 + rng() * 0.5})`;
        g.fillRect(x, y, 5 + rng() * 38, 1 + rng() * (rng() < 0.15 ? 9 : 3));
      } else {
        g.fillStyle = ['#2d221b', '#5d4a3c', '#392b22', '#6a5748'][Math.floor(rng() * 4)];
        g.fillRect(x, y, 2 + rng() * 5, 12 + rng() * 44);
      }
    }
    // 바람 맞은 쪽에 붙은 눈
    const snow = g.createLinearGradient(0, 0, 60, 0);
    snow.addColorStop(0, 'rgba(228,236,243,.85)');
    snow.addColorStop(1, 'rgba(228,236,243,0)');
    g.fillStyle = snow;
    g.fillRect(0, 0, 60, 512);
  });
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  return texture;
}

/** 할로겐 하향등 무늬: 위는 어둡게 잘리고, 가운데 아래가 가장 밝아요. */
export function paintBeam(): THREE.CanvasTexture {
  return paint(512, 512, (g) => {
    const image = g.createImageData(512, 512);
    for (let j = 0; j < 512; j++) for (let i = 0; i < 512; i++) {
      const x = (i - 256) / 256, y = (256 - j) / 256;
      const spots = Math.exp(-(((x + 0.09) / 0.2) ** 2)) + Math.exp(-(((x - 0.13) / 0.22) ** 2));
      const wide = Math.exp(-((x / 0.62) ** 2));
      // 오른쪽 위로 살짝 올라가는 컷오프
      const cut = 0.05 + Math.max(0, x) * 0.16;
      const below = cut - y;
      const upper = smoothstep(-0.07, 0.045, below);
      const fall = Math.exp(-Math.max(0, below) * 17) + 0.002;
      // 차 바로 앞으로 떨어지는 빛은 거두어요. 보닛 시점에서 눈이 하얗게 타요.
      const near = Math.exp(-Math.max(0, below - 0.09) * 13);
      const streak = 1 + 0.07 * softNoise(x * 24, y * 5, 3);
      const light = (upper * fall * (spots * 0.72 + wide * 0.34) + wide * 0.13 * near * smoothstep(0.95, 0, Math.abs(y - 0.1))) * streak * smoothstep(1, 0.75, Math.hypot(x, y));
      const v = clamp(light, 0, 1) ** (1 / 2.2) * 255;
      image.data.set([v, v, v, 255], (j * 512 + i) * 4);
    }
    g.putImageData(image, 0, 0);
  });
}

export function paintGlow(): THREE.CanvasTexture {
  return paint(256, 256, (g) => {
    const glow = g.createRadialGradient(128, 128, 0, 128, 128, 128);
    glow.addColorStop(0, 'rgba(255,255,255,1)');
    glow.addColorStop(0.06, 'rgba(255,255,255,.55)');
    glow.addColorStop(0.2, 'rgba(255,255,255,.17)');
    glow.addColorStop(0.5, 'rgba(255,255,255,.045)');
    glow.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = glow;
    g.fillRect(0, 0, 256, 256);
  });
}

import { hash, noise1 } from '../sim/random.ts';
import { TUNNEL_LAMP_GAP, TUNNEL_WALL, type Road, type Sample } from '../sim/road.ts';
import { frame, frost, iron, mound, rubber, sides, steel, type Frame, type Parts } from './fixtures.ts';
import { font, lampWear } from './roadPaint.ts';
import { paint } from './textures.ts';

const wall = TUNNEL_WALL;
/** 벽 아래 연석: 길 가운데에서 from(m)부터 올라가 to부터 평평하고, 높이는 top(m)이에요. */
export const CURB = { from: wall - 0.81, to: wall - 0.767, top: 0.142 } as const;
const spring = 2.7, rise = 3.2, segments = 24;

function arch(i: number, width = 0) {
  const angle = Math.PI * i / segments;
  return [-Math.cos(angle) * (wall + width), spring + Math.sin(angle) * (rise + width)];
}
const profile = [
  [-wall, -0.3], [-wall, 0.18], [-wall, 2.44],
  ...Array.from({ length: segments + 1 }, (_, i) => arch(i)),
  [wall, 2.44], [wall, 0.18], [wall, -0.3],
];
const distance = [0];
for (let i = 1; i < profile.length; i++) {
  const [x, y] = profile[i - 1];
  distance.push(distance[i - 1] + Math.hypot(x - profile[i][0], y - profile[i][1]));
}

/** 등이 매달린 자리(가운데에서 옆으로, 바닥에서 위로, m)와 갓이 보는 쪽. 갓은 아래와 길 가운데를 봐요. */
const LAMP = { x: 3.31, y: 4.877, aim: { x: -0.465, y: -0.885 }, long: 1.3 } as const;

/**
 * 안벽의 한 점에 닿는 등불의 세기. u는 등 사이를 1로 센 자리, v는 왼쪽 바닥에서 천장을 넘어 오른쪽 바닥까지를 1로 센 자리예요.
 * 갓이 위를 막아서 등은 벽과 길을 비추고, 천장은 거기서 되튄 빛만 받아요. 진짜 터널 사진 넷에서 벽은 천장보다 1.4~3.7배 밝아요.
 */
export function wallLight(u: number, v: number): number {
  const d = v * distance.at(-1)!, i = Math.min(profile.length - 1, Math.max(1, distance.findIndex((far) => far >= d)));
  const [a, b] = [profile[i - 1], profile[i]], t = (d - distance[i - 1]) / (distance[i] - distance[i - 1]);
  const x = a[0] + (b[0] - a[0]) * t, y = a[1] + (b[1] - a[1]) * t, long = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const inward = { x: (b[1] - a[1]) / long, y: -(b[0] - a[0]) / long };
  let direct = 0;
  for (const side of sides) for (let n = -2; n <= 2; n++) {
    // 등은 점이 아니라 긴 상자라서, 등의 길이 안쪽은 바로 앞에 있는 셈이에요.
    const along = Math.max(0, Math.abs((n - u) * TUNNEL_LAMP_GAP) - LAMP.long / 2), dx = side * LAMP.x - x, dy = LAMP.y - y, r = Math.hypot(dx, dy, along);
    const out = -(side * LAMP.aim.x * dx + LAMP.aim.y * dy) / r, facing = (inward.x * dx + inward.y * dy) / r;
    direct += Math.max(0, Math.min(1, out / 0.35)) * Math.max(0, facing) / Math.max(1, r * r);
  }
  const up = Math.max(0, Math.min(1, (y - 3.4) / 1.6));
  return direct / (direct + 0.16) * 0.95 + 0.17 - 0.08 * up;
}

/** 구간마다 조금씩 다른 콘크리트의 밝기 */
const lit = ({ s }: Sample) => 0.78 + 0.1 * noise1(s / 5, 93) + 0.16 * noise1(s / 23, 71);

function lining(parts: Parts, rows: Sample[]) {
  const { tunnel, metal, snow } = parts;
  for (let j = 0; j < rows.length; j++) {
    const p = rows[j], f = frame(p);
    const light = lit(p);
    for (let i = 0; i < profile.length; i++) {
      const [x, y] = profile[i], k = tunnel.size, n = profile.length;
      tunnel.vertex(f(x, y), y > 2.5 ? 0xb1b2b2 : 0xe4e5de, p.s / TUNNEL_LAMP_GAP, distance[i] / distance[n - 1], light);
      if (j && i) tunnel.join(k - n - 1, k - 1, k, k - n);
    }
  }
  for (let j = 1; j < rows.length; j++) {
    const p = rows[j], q = rows[j - 1], f = frame(p), prev = frame(q), light = lit(p);
    for (const side of sides) {
      const x = (d: number) => side * (wall - d);
      const curb = [[wall - CURB.from, -0.12], [wall - CURB.from, 0.097], [wall - CURB.to, CURB.top], [0, CURB.top]];
      // 연석도 벽과 같은 등불을 받아요. 벽 그림의 맨콘크리트 띠를 빌려 써서 등 밑은 밝고 등 사이는 어두워요.
      for (let i = 1; i < curb.length; i++) {
        const [a, b] = curb[i - 1], [c, d] = curb[i], v = (y: number) => side < 0 ? y : 1 - y, k = tunnel.size;
        const [low, high] = i === 3 ? [0.181, 0.207] : [0.207, 0.209], color = i === 3 ? 0xb3aea2 : 0x8d877c;
        for (const [at, s, l] of [[prev, q.s, 0], [f, p.s, 1]] as const) {
          tunnel.vertex(at(x(a), b), color, s / TUNNEL_LAMP_GAP, v(high), light);
          tunnel.vertex(at(x(c), d), color, s / TUNNEL_LAMP_GAP, v(low), light);
          if (l) tunnel.join(k, k + 2, k + 3, k + 1);
        }
      }
      metal.quad(prev(x(0.23), 2.54), f(x(0.23), 2.54), f(x(0.23), 2.675), prev(x(0.23), 2.675), 0xb4b1a8);
      metal.quad(prev(x(0), 2.54), f(x(0), 2.54), f(x(0.23), 2.54), prev(x(0.23), 2.54), 0x6e6b65);
      for (const h of [2.78, 2.91]) metal.rod(prev(x(0.075), h), f(x(0.075), h), 0.044, 0xaaa69b, 5);
      metal.rod(prev(side * 3.38, 4.96), f(side * 3.38, 4.96), 0.049, iron, 5);
      for (const [a, b, c, d] of [[0, 10.8, 7, 10.45], [7, 10.45, 14, 9.25]]) {
        snow.quad(prev(side * a, b), prev(side * c, d), f(side * c, d), f(side * a, b), frost);
      }
    }
  }
}

function fixture(parts: Parts, p: Sample) {
  for (const side of sides) {
    const f = frame(p, side * LAMP.x, LAMP.y), m = parts.metal;
    const fit: Frame = (x, y, z) => f(0.885 * x + side * 0.465 * y, 0.885 * y - side * 0.465 * x, z);
    m.box(fit, iron, 0, 0, 0, 0.395, 0.187, 1.47);
    m.box(fit, steel, 0, -0.096, 0, 0.373, 0.057, 1.39);
    m.box(fit, rubber, 0, -0.124, 0, 0.347, 0.023, 1.315);
    const lamp = lampWear(p.s / TUNNEL_LAMP_GAP, side < 0 ? 0 : 1);
    const tint = lamp < 0.3 ? 0x120b06 : lamp < 0.6 ? 0x6a3a1c : lamp < 0.95 ? 0xcf9a5c : hash(p.s, side, 4) < 0.5 ? 0xffcf8e : 0xffe9c4;
    for (const z of sides) {
      parts.lamp.box(fit, tint, 0, -0.15, z * 0.31, 0.271, 0.047, 0.592);
      m.box(fit, rubber, 0, -0.163, z * 0.563, 0.308, 0.041, 0.026);
      m.box(fit, iron, 0, 0.113, z * 0.53, 0.072, 0.236, 0.065);
    }
  }
}

function fans(parts: Parts, p: Sample) {
  const m = parts.metal;
  for (const side of sides) {
    const f = frame(p, side * 1.21, 5.063);
    m.rod(f(0, 0, -1.49), f(0, 0, 1.49), 0.455, 0x9d9c94, 18);
    for (const z of sides) {
      m.rod(f(0, 0, z * 1.44), f(0, 0, z * 1.612), 0.46, steel, 18, 0.531);
      m.rod(f(0, 0, z * 1.612), f(0, 0, z * 1.594), 0.532, 0xb2afa5, 18, 0.473);
      m.rod(f(0, 0, z * 1.595), f(0, 0, z * 1.33), 0.475, 0x292b29, 18, 0.4);
      parts.fence.disc(f(0, 0, z * 1.604), f(0, 0, z * 2), 0.476, 0xffffff, 18, 1, 0, 0, 1.58);
      m.disc(f(0, 0, z * 1.345), f(0, 0, z * 2), 0.424, 0x131415, 18);
      m.rod(f(0, 0, z * 1.361), f(0, 0, z * 1.52), 0.149, iron, 10, 0.114, true);
      for (let j = 0; j < 9; j++) {
        const a = j * 2 * Math.PI / 9;
        const at = (t: number, r: number, d: number) => f(r * Math.cos(t), r * Math.sin(t), z * d);
        m.quad(at(a, 0.127, 1.41), at(a + 0.27, 0.423, 1.395), at(a + 0.6, 0.425, 1.47), at(a + 0.41, 0.135, 1.48), 0x66645c);
      }
      m.box(f, iron, 0, -0.451, z * 0.864, 1.012, 0.063, 0.086);
      m.rod(f(0, 0, z * 0.827), f(0, 0, z * 0.906), 0.474, iron, 16);
      for (const x of sides) m.rod(f(x * 0.461, -0.469, z * 0.866), f(x * 0.48, 0.89, z * 0.866), 0.037, iron, 6);
    }
  }
}

function emergency(parts: Parts, p: Sample, phone: boolean) {
  const side = phone ? 1 : -1;
  const f = frame(p, side * (wall - 0.278), 2.095, p.psi + side * 0.66);
  const { metal, sign } = parts;
  metal.box(f, 0x2a342f, 0, 0, -0.07, 0.659, 0.697, 0.156);
  sign.quad(f(-0.306, -0.32, 0.01), f(0.306, -0.32, 0.01), f(0.306, 0.32, 0.01), f(-0.306, 0.32, 0.01), 0xffffff, phone ? 0.002 : 0.252, 0.003, 0.246, 0.493);
  metal.box(f, iron, 0, 0.408, -0.1, 0.067, 0.193, 0.078);
  if (phone) {
    const box = frame(p, wall + 0.104, 0.865, p.psi + Math.PI * 0.5);
    metal.box(box, 0x962b1c, 0, 0, 0, 0.857, 1.234, 0.234);
    metal.box(box, 0x441c17, 0, 0.141, 0.126, 0.715, 0.728, 0.039);
    metal.box(box, 0x953425, 0, 0.14, 0.149, 0.665, 0.678, 0.035);
    metal.box(box, steel, -0.227, 0.16, 0.179, 0.041, 0.18, 0.042);
    parts.lamp.disc(box(0.199, 0.367, 0.176), box(0.199, 0.367, 1), 0.041, 0xea3016, 8);
  }
}

export function interior(parts: Parts, road: Road, a: number, b: number, start: number) {
  const rows = [road.at(a)];
  for (let s = Math.floor(a / 2) * 2 + 2; s < b; s += 2) rows.push(road.at(s));
  rows.push(road.at(b));
  lining(parts, rows);
  for (let s = Math.ceil(a / 4) * 4; s < b; s += 4) {
    const p = road.at(s), f = frame(p);
    for (const side of sides) {
      const x = side * (wall - 0.135);
      parts.metal.box(f, iron, x, 2.505, 0, 0.307, 0.058, 0.061);
      parts.metal.box(f, steel, side * (wall - 0.126), 2.76, 0, 0.048, 0.452, 0.051);
      parts.metal.box(f, iron, side * (wall - 0.4), 0.143, 0, 0.738, 0.009, 0.022);
      if (s % 24 === 0) {
        parts.metal.box(f, iron, x, 2.63, 0, 0.341, 0.368, 0.492);
        parts.metal.box(f, 0x79786e, side * (wall - 0.311), 2.63, 0, 0.043, 0.308, 0.443);
        parts.metal.rod(f(x, 2.8), f(side * 4.754, 3.329), 0.029, iron, 5);
      }
      if (s % 8 === 0) {
        const left = side * 4.08 - 0.048, right = left + 0.096;
        parts.sign.quad(f(left, 0.028, 0.056), f(right, 0.028, 0.056),
          f(right, 0.111, 0.056), f(left, 0.111, 0.056), 0xffad38, 0.8, 0.76, 0.036, 0.06);
      }
    }
    if (s % TUNNEL_LAMP_GAP === 0) fixture(parts, p);
  }
  for (let s = start + 42; s < b; s += 112) if (s >= a) fans(parts, road.at(s));
  for (let s = start + 22; s < b; s += 48) if (s >= a) emergency(parts, road.at(s), (s - start - 22) % 96 === 0);
}

function rim(parts: Parts, f: Frame) {
  // 한 번에 부어 만든 테두리예요. 돌을 하나씩 쌓은 것처럼 이음매를 고르게 그으면 그림책 속 터널이 돼요.
  const { concrete, metal, snow } = parts, z = 0.4, wide = 0.69;
  for (let i = 0; i < segments; i++) {
    const a = arch(i), b = arch(i + 1), c = arch(i + 1, wide), d = arch(i, wide), k = concrete.size;
    for (const [[x, y], u, v] of [[a, i, 0], [b, i + 1, 0], [c, i + 1, 1], [d, i, 1]] as const) {
      const tone = 0.62 + 0.2 * noise1(u * 0.7, 94) + 0.12 * noise1(u * 2.3, 8) - 0.1 * v;
      concrete.vertex(f(x, y, z), 0xd0cfc9, u * 0.079, 0.31 + v * 0.13, tone);
    }
    concrete.join(k, k + 1, k + 2, k + 3);
    concrete.quad(f(a[0], a[1], -0.116), f(b[0], b[1], -0.116), f(b[0], b[1], z), f(a[0], a[1], z), 0x918e84, i * 0.079, 0, 0.079, 0.14);
    concrete.quad(f(d[0], d[1]), f(c[0], c[1]), f(c[0], c[1], z), f(d[0], d[1], z), 0x7c786e);
    if (i % 8 === 4) metal.rod(f(a[0], a[1], z - 0.004), f(d[0], d[1], z - 0.004), 0.009, 0x3a362f, 4);
  }
  // 테두리 어깨에 얹힌 눈. 가파른 옆에서는 흘러내려 없어요.
  for (let i = 0; i <= 40; i++) {
    const u = 6 + i * 0.3, [x, y] = arch(u, wide - 0.02), level = Math.sin(Math.PI * u / segments) ** 3, k = snow.size;
    const h = level * Math.max(0, 0.05 + 0.09 * noise1(u * 1.7, 31) + 0.05 * noise1(u * 5, 12)), out = z + 0.03 * noise1(u * 3, 5);
    for (const [up, at] of [[0, 0], [h, 0.13], [h * 0.8, out - 0.07], [-0.02, out]]) snow.vertex(f(x, y + up, at), frost);
    if (i) for (let j = k; j < k + 3; j++) snow.join(j - 4, j, j + 1, j - 3);
  }
  for (const side of sides) {
    concrete.box(f, 0xb3b0a7, side * (wall + 0.345), spring / 2 - 0.25, 0.16, wide, spring + 0.5, 0.487);
    for (let i = 0; i < 8; i++) {
      const y = i * 0.265 + 0.124, x = side * (wall + 0.35);
      const a = y - side * 0.155, b = y + side * 0.155;
      metal.quad(f(x - 0.272, a, 0.417), f(x + 0.272, b, 0.417),
        f(x + 0.272, b + 0.262, 0.417), f(x - 0.272, a + 0.262, 0.417), i % 2 ? 0x2b2923 : hash(i, side, 7) < 0.3 ? 0x86662c : 0xb5852f);
    }
  }
}

export function portal(parts: Parts, p: Sample, exit: boolean) {
  const f = frame(p, 0, 0, p.psi + (exit ? Math.PI : 0));
  const { concrete, metal, snow } = parts;
  const top = 9.83;
  for (let i = 0; i < segments; i++) {
    const [x, y] = arch(i), [r, t] = arch(i + 1), k = concrete.size;
    for (const [u, v] of [[x, y], [r, t], [r, top], [x, top]]) concrete.vertex(f(u, v), 0xd0cfc9, u / 6, v / 5);
    concrete.join(k, k + 1, k + 2, k + 3);
  }
  for (const side of sides) {
    const x = side * wall, r = side * 15;
    concrete.quad(f(x, -2), f(r, -2), f(r, top), f(x, top), 0xd0cfc9, x / 6, -0.4, (r - x) / 6, (top + 2) / 5);
    concrete.quad(f(r, -2), f(r, -2, -1.4), f(r, top, -1.4), f(r, top), 0xbbbbb4, 0, 0, 0.24, 2.4);
    concrete.box(f, 0xaaaaa8, side * 8.4, 4.4, 0.15, 0.71, 10.7, 0.507);
    concrete.box(f, 0xcec9bf, side * 8.4, 9.37, 0.216, 1.035, 0.537, 0.648);
    const xPipe = side * 8.01;
    metal.rod(f(xPipe, -1, 0.287), f(xPipe, 9.454, 0.287), 0.095, 0x605f59, 8);
    for (let y = 0.66; y < 9.4; y += 1.66) metal.rod(f(xPipe, y, 0.287), f(xPipe, y + 0.089, 0.287), 0.123, steel, 8);
    mound(snow, f, side * 7.3, 0.153, 0.53, 2.365, 0.576, 1.38, frost, 13);
  }
  rim(parts, f);
  concrete.box(f, 0xb9b8ad, 0, 9.617, -0.076, 30.17, 0.429, 1.488);
  metal.box(f, 0x48433b, 0, 9.337, 0.214, 30, 0.087, 0.41);
  // 갓돌을 따라 눈이 이어지고 물이 고인 곳에만 고드름이 뭉쳐요.
  for (let i = 0; i <= 90; i++) {
    const x = i / 3 - 15, h = 0.21 + 0.1 * noise1(x * 0.64, 71) + 0.053 * noise1(x * 2, 42);
    const edge = 0.721 + 0.072 * noise1(x * 1.4, 13);
    const k = snow.size;
    snow.vertex(f(x, 9.756, edge), 0xb7bbc3);
    snow.vertex(f(x, 9.824 + h * 0.65, edge - 0.028), frost);
    snow.vertex(f(x, 9.84 + h, 0.246), frost);
    snow.vertex(f(x, 9.95, -0.824), frost);
    if (i) for (let j = k; j < k + 3; j++) snow.join(j - 4, j, j + 1, j - 3);
  }
  for (let i = 0; i < 60; i++) {
    if (hash(i, 22, 23) > 0.37) continue;
    const x = i * 0.5 - 14.89, length = 0.24 + 0.44 * hash(i, 4, 9);
    const count = 2 + Math.floor(hash(i, 8, 9) * 6);
    for (let j = 0; j < count; j++) {
      const u = x + j * 0.05 + hash(i, j, 18) * 0.029, z = 0.611 + 0.044 * hash(i, j, 71);
      const l = hash(i, j, 55) * length + 0.057;
      snow.rod(f(u, 9.48, z), f(u + 0.009, 9.48 - l, z), 0.012 + l * 0.031, 0xbdd0d7, 4, 0.001);
    }
  }
  metal.box(f, 0x433b31, 0, 7.655, 0.123, 6.43, 1.173, 0.285);
  metal.box(f, 0xb0986a, 0, 7.655, 0.274, 6.299, 1.087, 0.073);
  mound(snow, f, -0.42, 8.226, 0.187, 2.81, 0.145, 0.238);
  return f;
}

export function nameplate(length: number) {
  return paint(1024, 160, g => {
    g.fillStyle = '#262a27'; g.fillRect(0, 0, 1024, 160);
    g.strokeStyle = '#9e8864'; g.lineWidth = 3; g.strokeRect(5, 5, 1014, 150);
    g.textBaseline = 'middle'; g.font = font(102); g.textAlign = 'center';
    g.fillStyle = '#e9d5a3';
    [...'옛길터널'].forEach((letter, i) => g.fillText(letter, 125 + i * 144, 87));
    g.font = font(43); g.fillText(`연장 ${Math.round(length)}m`, 822, 92);
  });
}

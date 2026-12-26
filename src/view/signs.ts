import * as THREE from 'three';
import { hash } from '../sim/random.ts';
import { lampSide, POLE_LAT, type Road, type Sample, type Side } from '../sim/road.ts';
import { frame, frost, iron, mound, rubber, sides, steel, type Batch, type Frame, type Parts } from './fixtures.ts';

export function streetLight(parts: Parts, road: Road, p: Sample, lamp: Batch, glow: THREE.SpriteMaterial, group: THREE.Group) {
  const side = lampSide(p), f = frame(p, side * POLE_LAT), m = parts.metal;
  const foot = f(0, 0);
  const ground = road.hill(foot.x, foot.z) - p.y;
  m.rod(f(0, ground - 0.65), f(0, ground + 0.12), 0.256, 0x989487, 8, 0.225, true);
  m.rod(f(0, ground + 0.12), f(0, ground + 0.18), 0.196, iron, 8, 0.19, true);
  m.rod(f(0, ground + 0.18), f(0, 6.28), 0.092, steel, 12, 0.055);
  m.rod(f(0, ground + 0.17), f(0, ground + 0.38), 0.135, iron, 10, 0.094);
  m.box(f, iron, 0, ground + 0.83, 0.082, 0.102, 0.42, 0.027);
  m.box(f, 0x8a9295, 0, ground + 0.83, 0.097, 0.085, 0.39, 0.013);
  for (const h of [0.674, 0.989]) m.disc(f(0, ground + h, 0.106), f(0, ground + h, 1), 0.009, rubber, 6);
  for (const h of [1.18, 1.34]) m.rod(f(0, ground + h), f(0, ground + h + 0.072), 0.089, 0x38332b, 10, 0.088);
  for (const x of sides) for (const z of sides) m.rod(f(x * 0.109, ground + 0.17, z * 0.109), f(x * 0.109, ground + 0.23, z * 0.109), 0.016, steel, 6, 0.016, true);
  mound(parts.snow, f, 0, ground + 0.11, 0, 0.33, 0.138, 0.31);
  const reach = POLE_LAT - 3.3;
  let last = f(0, 6.25);
  for (let j = 1; j <= 7; j++) {
    const t = Math.PI * 0.48 * j / 7;
    const at = f(-side * 0.94 * (1 - Math.cos(t)), 6.25 + 0.77 * Math.sin(t));
    m.rod(last, at, 0.056, steel, 9, 0.056);
    last = at;
  }
  const neck = f(-side * (reach - 1.04), 7.115);
  m.rod(last, neck, 0.056, 0x84888a, 9, 0.045);
  m.rod(neck, f(-side * (reach - 0.94), 7.119), 0.062, iron, 9, 0.061);
  lamp.rod(neck, f(-side * reach, 7.155), 0.046, 0x211f1d, 9, 0.044);
  m.rod(f(0, 5.87), f(-side * 1.68, 7.055), 0.023, iron);
  for (const h of [5.85, 6.23]) m.rod(f(0, h), f(0, h + 0.09), 0.072, iron, 10);
  const head = frame(p, side * 3.3, 7.1);
  // 점광원이 불과 수십 cm 아래에 있어서 외함까지 하얗게 타요. 반사경 안팎의 음영을 따로 줘요.
  const n = 16;
  const rings = [
    [0.14, 0.155, 0.257, 0.117, 0x11141a], [0.093, 0.106, 0.489, 0.203, 0x0e131b],
    [0.065, 0.011, 0.571, 0.237, 0x101316], [0.059, -0.018, 0.576, 0.237, 0x272220],
    [0.054, -0.036, 0.543, 0.226, 0x0c0c0c], [0.044, -0.069, 0.523, 0.216, 0x1a1917],
    [-0.049, -0.075, 0.383, 0.184, 0x38332e], [-0.049, -0.086, 0.373, 0.179, 0xa6793d],
    [-0.057, -0.156, 0.307, 0.144, 0xe8b96b], [-0.066, -0.19, 0.199, 0.091, 0xffe7ae],
    [-0.071, -0.201, 0, 0, 0xfff7da],
  ];
  for (let i = 0; i < rings.length; i++) {
    const [x, y, w, d, color] = rings[i], base = lamp.size;
    for (let j = 0; j < n; j++) {
      const t = j * Math.PI * 2 / n;
      lamp.vertex(head(side * (x + w * Math.cos(t)), y, d * Math.sin(t)), color, 0, 0, 0.87 + 0.13 * Math.cos(t));
      const a = base + j, b = base + (j + 1) % n;
      if (i) lamp.join(a - n, b - n, b, a);
    }
  }
  lamp.rod(head(0.51 * side, 0.036), head(0.742 * side, 0.028), 0.076, 0x171919, 9, 0.067, true);
  for (const sign of sides) lamp.box(head, 0x2c2824, 0.155 * side, -0.025, sign * 0.221, 0.107, 0.054, 0.037);
  mound(parts.snow, head, side * 0.071, 0.118, 0, 0.464, 0.104, 0.19, frost, 13);
  const halo = new THREE.Sprite(glow);
  halo.position.copy(head(0, -0.239));
  halo.scale.setScalar(11);
  group.add(halo);
}

export function board(parts: Parts, f: Frame, w: number, h: number, isSoft: boolean) {
  const m = isSoft ? parts.soft : parts.metal;
  m.box(f, 0x9da6a6, 0, 0, -0.026, w + 0.025, h + 0.025, 0.041);
  for (const side of sides) {
    m.box(f, steel, 0, side * h * 0.493, -0.009, w + 0.032, 0.019, 0.039);
    m.box(f, iron, 0, side * h * 0.288, -0.071, w * 0.91, 0.047, 0.058);
    m.box(f, steel, 0, side * h * 0.288, -0.105, 0.163, 0.091, 0.041);
    m.box(f, steel, side * w * 0.491, 0, -0.009, 0.016, h, 0.038);
  }
}

export function cornerSign(parts: Parts, p: Sample, psi: number, side: Side, warning: boolean) {
  const { soft, sign } = parts;
  const f = frame(p, warning ? 5.9 : -side * 5.95, warning ? 2.26 : 1.51, psi + 0.068 * (hash(p.s, 5, 66) - 0.5));
  soft.rod(f(0, -3.86, -0.139), f(0, 0.274, -0.139), 0.042, steel, 8);
  if (warning) {
    for (const s of sides) {
      soft.box(f, iron, 0, s * 0.181, -0.074, s < 0 ? 0.65 : 0.29, 0.065, 0.095);
      soft.box(f, steel, 0, s * 0.181, -0.143, 0.156, 0.081, 0.061);
    }
    const a = f(-0.55, -0.47, -0.022), b = f(0.55, -0.47, -0.022), c = f(0, 0.498, -0.022);
    const i = soft.size;
    soft.vertex(a, steel); soft.vertex(b, steel); soft.vertex(c, steel); soft.triangle(i, i + 1, i + 2);
    for (const [u, v] of [[a, b], [b, c], [c, a]]) soft.rod(u, v, 0.018, steel, 5);
    const k = sign.size;
    // 전조등을 다 되비추면 노랑과 빨강이 한데 타서 불꽃처럼 보여요.
    sign.vertex(f(-0.551, -0.472), 0xb4b4b4, 0.375 - side * 0.122, 0.506);
    sign.vertex(f(0.551, -0.472), 0xb4b4b4, 0.375 + side * 0.122, 0.506);
    sign.vertex(f(0, 0.501), 0xb4b4b4, 0.375, 0.993);
    sign.triangle(k, k + 1, k + 2);
    mound(soft, f, 0.075, -0.463, 0.012, 0.395, 0.036, 0.048);
  } else {
    board(parts, f, 0.636, 0.775, true);
    sign.quad(f(-0.317, -0.386, 0.002), f(0.317, -0.386, 0.002), f(0.317, 0.386, 0.002), f(-0.317, 0.386, 0.002), 0xffffff, 0.125 - side * 0.123, 0.503, side * 0.246, 0.494);
    mound(soft, f, -0.054, 0.395, -0.021, 0.269, 0.032 + hash(p.s, 4, 9) * 0.064, 0.056);
    mound(soft, f, 0.13, -0.378, 0.016, 0.16, 0.025, 0.037);
    for (const y of [-0.222, 0.222]) soft.disc(f(0, y, 0.005), f(0, y, 1), 0.012, iron, 6);
  }
}

export function convexMirror(parts: Parts, p: Sample, psi: number, side: Side) {
  const f = frame(p, -side * 6.4, 2.46, psi), { soft, glass } = parts;
  const orange = 0xf26524;
  soft.rod(f(0, -4, -0.194), f(0, 0.23, -0.194), 0.064, orange, 10);
  soft.box(f, iron, 0, 0, -0.119, 0.16, 0.32, 0.19);
  soft.rod(f(0, 0, -0.112), f(0, 0, 0.006), 0.431, orange, 24, 0.508, true);
  soft.rod(f(0, 0, 0.006), f(0, 0, 0.039), 0.508, rubber, 24, 0.484);
  for (let i = 0; i <= 24; i++) {
    const t = Math.PI * 2 * i / 24, x = Math.cos(t), y = Math.sin(t);
    const k = glass.size;
    for (let j = 0; j <= 4; j++) {
      const r = 0.119 * j;
      glass.vertex(f(r * x, r * y, 0.145 - r * r * 0.485), 0xc2d4df, 0.5 + r * x, 0.5 + r * y);
      if (i && j) glass.join(k + j - 6, k + j - 5, k + j, k + j - 1);
    }
    if (i > 12) continue;
    const a = soft.size;
    soft.vertex(f(0.512 * x, 0.512 * y, -0.038), orange);
    soft.vertex(f(0.514 * x, 0.514 * y, 0.079 + y * 0.194), orange);
    if (i) soft.join(a - 2, a - 1, a + 1, a);
  }
  mound(soft, f, 0, 0.492, 0.054, 0.228, 0.06, 0.189);
  for (const y of [-1.475, -1.22, -0.965]) soft.rod(f(0, y, -0.194), f(0, y + 0.112, -0.194), 0.066, frost, 8);
}

export function gantry(parts: Parts, p: Sample, inside: boolean) {
  const f = frame(p), m = parts.metal;
  const y = inside ? 4.56 : 4.86, span = inside ? 3.35 : 9.65;
  for (const side of sides) {
    const x = side * span;
    if (inside) {
      m.rod(f(x, y - 0.415), f(x, y + 0.62), 0.057, iron, 7);
      m.rod(f(side * 2.25, y + 0.33), f(side * 2.25, y + 1.19), 0.049, iron, 7);
      continue;
    }
    m.rod(f(x, -6), f(x, y + 0.6), 0.165, steel, 10, 0.128, true);
    mound(parts.snow, f, x, y + 0.602, 0, 0.177, 0.092, 0.181);
    m.rod(f(x, -4), f(x, 2), 0.185, iron, 10, 0.185);
    for (const h of [-0.37, 0.36]) m.rod(f(x, y + h - 0.064), f(x, y + h + 0.064), 0.218, iron, 8, 0.218, true);
  }
  for (const h of [-0.357, 0.357]) m.rod(f(-span, y + h), f(span, y + h), 0.076, steel, 8);
  const n = inside ? 8 : 22;
  for (let j = 0; j < n; j++) {
    const x = span * (2 * j / n - 1), dy = (j % 2 ? 1 : -1) * 0.357;
    m.rod(f(x, y + dy), f(x + 2 * span / n, y - dy), 0.043, 0x889195, 6);
  }
  const w = inside ? 5 : 9.6, h = inside ? 0.84 : 1.6;
  const panel: Frame = (x, dy, z = 0) => f(x, y + dy, z + 0.274);
  board(parts, panel, w, h, false);
  for (let j = -2; j <= 2; j++) {
    m.box(panel, steel, j * w / 5, 0, -0.136, 0.085, h * 0.95, 0.103);
    for (const dy of [-0.357, 0.357]) m.box(panel, iron, j * w / 5, dy, -0.225, 0.215, 0.127, 0.13);
    if (j < 2) m.box(panel, iron, (j + 0.5) * w / 5, 0, 0.004, 0.013, h, 0.011);
    if (!inside) {
      const r = hash(j, 1, 7);
      mound(parts.snow, panel, (j + 0.1 * r) * w / 5, h / 2, -0.045, w * (0.08 + 0.06 * r), 0.059 + 0.11 * r, 0.147);
    }
  }
  return panel;
}

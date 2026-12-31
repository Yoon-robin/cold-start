import type { Vector3 } from 'three';
import { clamp, createRng, noise1, type Rng } from '../sim/random.ts';
import { crossSection, type Road, type Sample } from '../sim/road.ts';
import { V, frame, sides, type Batch, type Frame } from './fixtures.ts';
import { brokenSnow, LENGTH } from './roadbed.ts';

// 덩어리의 양 끝도 눈둑 단면을 따라야 급한 쪽에서 뜨거나 바퀴를 덮지 않아요.
function clod(b: Batch, road: Road, p: Sample, lat: number, r: number, rng: Rng) {
  const f = frame(p);
  const small = r < 0.082, n = small ? 4 : 5, angle = rng() * 6.28, stretch = 0.88 + rng() * 0.94;
  const fall = Math.abs(lat) > 5.4;
  const h = Math.min(0.082, r * (0.34 + rng() * 0.48));
  function floor(x: number) {
    if (!fall) return crossSection(x, p);
    const at = f(x, 0);
    return road.height(at.x, at.z, { s: p.s, lat: x, index: 0 }) - p.y;
  }
  const tint = Math.abs(lat) < 4.65 ? 0xe3e2de : 0xffffff;
  const base = b.size, light = 1.03 + rng() * 0.4;
  for (let j = 0; j < n; j++) {
    const a = angle + j * 6.283 / n, d = r * (0.65 + rng() * 0.45);
    const x = lat + Math.cos(a) * d, y = floor(x), along = Math.sin(a) * d * stretch;
    if (small) {
      b.vertex(f(x, y - 0.021, along), tint, 0, 0, 0.33);
      b.triangle(base + j, base + n, base + (j + 1) % n);
      continue;
    }
    b.vertex(f(x + (x - lat) * 0.27, y - 0.058, along), tint, 0, 0, 0.32);
    b.vertex(f(x, y + h * (0.54 + rng() * 0.39), along * 0.76), tint, 0, 0, light * (0.62 + rng() * 0.28));
    const i = base + j * 2, k = base + (j + 1) % n * 2;
    b.join(i, i + 1, k + 1, k);
    b.triangle(i + 1, base + 2 * n, k + 1);
  }
  b.vertex(f(lat, floor(lat) + h), tint, 0, 0, light);
}

function plough(b: Batch, road: Road, p: Sample, rng: Rng) {
  for (const side of sides) {
    const broken = brokenSnow(p.s, side);
    if (rng() < 0.71 - 0.68 * broken) continue;
    const lat = 4.27 + rng() * 0.88;
    const count = 2 + rng() * 3 + broken * 2;
    for (let j = 0; j < count; j++) {
      const a = j ? lat + (rng() - 0.5) * 0.83 : lat;
      const size = j ? 0.026 + 0.109 * rng() ** 2 : 0.086 + rng() * 0.067;
      clod(b, road, road.at(p.s + rng() - 0.5), side * Math.min(5.27, Math.max(3.98, a)), size, rng);
    }
  }
}

function slump(b: Batch, road: Road, p: Sample, rng: Rng) {
  const side = Math.sign(p.slope);
  const start = rng() * 0.28 + 5.95;
  for (let j = 0; j < 13; j++) {
    const t = rng(), spread = (rng() - 0.5) * (0.65 + t * 1.6);
    const q = road.at(p.s + spread);
    const r = (0.042 + rng() ** 2 * 0.12) * (1 - t * 0.39);
    clod(b, road, q, side * (start - t * 0.67), r, rng);
  }
}

function brush(b: Batch, f: Frame, rng: Rng) {
  const shrub = rng() < 0.28, h = shrub ? 0.62 + rng() * 0.55 : 0.26 + rng() * 0.44;
  const count = shrub ? 11 : 19;
  for (let j = 0; j < count; j++) {
    const a = rng() * 6.28, w = shrub ? 0.013 : 0.011;
    const x = Math.cos(a) * (0.11 + rng() * 0.28), z = Math.sin(a) * (0.17 + rng() * 0.42);
    const dx = Math.sin(a) * w, dz = -Math.cos(a) * w, y = h * (0.39 + rng() * 0.68);
    const color = shrub ? 0x503e30 : rng() < 0.45 ? 0xb39b71 : 0x776249;
    const i = b.size;
    b.vertex(f(x * 0.13 - dx, -0.54, z * 0.2 - dz), color);
    b.vertex(f(x * 0.13 + dx, -0.54, z * 0.2 + dz), color);
    b.vertex(f(x - dx, y * 0.71, z * 0.75 - dz), color);
    b.vertex(f(x + dx, y * 0.71, z * 0.75 + dz), color);
    b.vertex(f(x * 1.36, y, z), color);
    b.join(i, i + 1, i + 3, i + 2);
    b.triangle(i + 2, i + 3, i + 4);
    if (shrub) {
      b.vertex(f(x * 0.7, y * 0.97, z + rng() * 0.45 - 0.22), color);
      b.triangle(i + 2, i + 3, i + 5);
      if (j % 3) {
        b.vertex(f(x, y * 0.71, z * 0.75), 0xe1e4ea);
        b.vertex(f(x + 0.027, y * 0.71 + 0.058, z * 0.75), 0xffffff);
        b.vertex(f(x * 1.36, y, z), 0xffffff);
        b.triangle(i + 6, i + 7, i + 8);
      }
    }
  }
}

function icicles(b: Batch, a: Vector3, c: Vector3, out: Vector3, rng: Rng) {
  const count = Math.ceil(a.distanceTo(c) * 18), start = b.size;
  for (let j = 0; j <= count; j++) {
    const t = j / count, bulge = Math.sin(t * Math.PI);
    const top = a.clone().lerp(c, 0.19 + 0.62 * t), end = a.clone().lerp(c, t);
    const h = (0.13 + bulge * 0.88) * (0.67 + rng() * 0.42);
    const rib = rng() * 0.06, k = start + j * 3;
    const mid = top.clone().lerp(end, 0.6).addScaledVector(out, rib + bulge * 0.12);
    mid.y -= h * 0.53;
    end.y -= h;
    b.vertex(top, 0x81919a, 0, -2);
    b.vertex(mid, 0xc8dce4, 0, -2, 0.62 + rib * 6);
    b.vertex(end.addScaledVector(out, rib), 0x9db5c2, 0, -2);
    if (j) {
      b.join(k - 3, k - 2, k + 1, k);
      b.join(k - 2, k - 1, k + 2, k + 1);
    }
  }
  for (let j = 0; j < count; j++) {
    const root = a.clone().lerp(c, (j + rng()) / count);
    const h = 0.14 + 0.98 * rng() ** 2, r = 0.014 + h * 0.04, i = b.size;
    b.vertex(root.clone().add(new V(0, -h, 0)), 0xc1e3fa, 0, -2);
    for (let k = 0; k < 4; k++) {
      const t = k * 1.571;
      b.vertex(root.clone().add(new V(r * Math.cos(t), 0.016, r * Math.sin(t))), k % 2 ? 0x8196a3 : 0xedfcff, 0, -2);
      b.triangle(i, i + k + 1, i + (k + 1) % 4 + 1);
    }
  }
}

// 기존 처마의 난수 순서를 지켜 같은 길의 제설 자국이 달라지지 않게 해요.
function rubble(b: Batch, a: Vector3, c: Vector3, rng: Rng) {
  const count = Math.ceil(a.distanceTo(c) * 17), size = 0.04 + rng() * 0.09;
  for (let j = 0; j < count; j++) {
    const p = a.clone().lerp(c, (j + rng()) / count);
    const r = size * (0.38 + rng()), h = r * (0.5 + rng()), i = b.size;
    b.vertex(p.clone().add(new V(0, h, 0)), 0xffffff, 1, 0.07);
    for (let k = 0; k < 3; k++) {
      const t = k * 2.094 + j;
      b.vertex(p.clone().add(new V(r * Math.cos(t), -h, r * Math.sin(t))), 0xffffff, 1, 1, 0.26);
      b.triangle(i, i + (k + 1) % 3 + 1, i + k + 1);
    }
  }
}

const ROCK = [[1, -6, 0.13], [0.98, 0.09, 0.34], [0.7, 0.48, 0.31], [0.79, 0.55, 1], [0.68, 1.01, 0.85], [0.37, 1.07, 1]] as const;
function outcrop(b: Batch, f: Frame, w: number, h: number, d: number, tilt: number, side: number, rng: Rng) {
  const base = b.size, n = 9, rows = ROCK.length * 2;
  const grade = rng() * 0.24, hasShelf = w > 0.62 && rng() < 0.22, edge: Vector3[] = [];
  for (let j = 0; j < n; j++) {
    const a = (j + rng() * 0.6) * 6.283 / n, reach = 0.74 + rng() * 0.26;
    const isFace = j === (side > 0 ? 4 : 0) || j === (side > 0 ? 5 : 8);
    for (const [m, [wide, high, light]] of ROCK.entries()) {
      const r = reach * wide * (m && m < 5 ? 0.88 + rng() * 0.12 : 1) * (hasShelf && isFace && m < 3 ? 0.84 : 1);
      const x = w * Math.cos(a) * r, z = d * Math.sin(a) * r;
      const point = f(x, h * (high + (m > 1 ? (rng() - 0.5) * 0.17 : 0)) + tilt * z + grade * x * side, z);
      if (isFace && m === 3) edge.push(point);
      const tone = light * (0.68 + rng() * 0.56);
      b.vertex(point, 0xffffff, 1, m > 3 ? 0 : 0.5, tone);
      b.vertex(point, 0xffffff, 1, m > 3 ? 0 : 0.5, tone);
      if (!m) continue;
      const i = base + j * rows + m * 2, k = base + (j + 1) % n * rows + m * 2 + 1;
      b.join(i - 2, i, k, k - 2);
    }
    b.triangle(base + (j + 1) * rows - 2, base + n * rows, base + ((j + 1) % n + 1) * rows - 1);
  }
  b.vertex(f(0, h * 1.08, 0), 0xffffff, 1, 0);
  if (hasShelf) rubble(b, edge[0], edge[1], rng);
}

// 발치 돌의 밑면은 도로 리본의 불규칙한 눈 표면 아래까지 내려요.
function scree(b: Batch, f: Frame, rng: Rng) {
  for (let j = 0; j < 5; j++) {
    const r = 0.055 + rng() ** 2 * 0.24, z = (rng() - 0.5) * 1.33;
    const x = (rng() - 0.5) * 0.21, y = r * (0.5 + rng() * 0.83);
    const i = b.size;
    b.vertex(f(x, y, z), 0xffffff, 0.61, 0);
    for (let k = 0; k < 4; k++) {
      const a = k * 1.571 + j, dx = Math.cos(a) * r, dz = Math.sin(a) * r * 1.32;
      b.vertex(f(x + dx, -1.25, z + dz), 0xffffff, 1, 1, 0.14);
      b.vertex(f(x + dx * 0.84, y * rng(), z + dz * 0.82), 0xffffff, 1, 0.38, 0.82);
      const l = i + k * 2 + 1, m = i + (k + 1) % 4 * 2 + 1;
      b.join(l, l + 1, m + 1, m);
      b.triangle(l + 1, i, m + 1);
    }
  }
}

function ledge(b: Batch, f: Frame, w: number, d: number, h: number, dip: number, side: number, rng: Rng, ice: boolean) {
  const edge: Vector3[] = [];
  const n = 6, start = b.size, grade = rng() * 0.52 + 0.03;
  const snow = Math.min(0.31, w * (0.135 + rng() * 0.24)), light = 0.68 + rng() * 0.73;
  const center = f(0, h + snow * 0.94, 0);
  b.vertex(center, 0xffffff);
  for (let j = 0; j < n; j++) {
    const a = (j + 0.26 + rng() * 0.47) * 6.283 / n, r = (ice ? 0.82 : 0.35) + rng() * (ice ? 0.12 : 0.42);
    const x = Math.cos(a) * w, z = Math.sin(a) * d;
    const y = h + grade * side * x * r + dip * z * r + (rng() - 0.5) * w * 0.37;
    const foot = 0.72 + rng() * 0.28;
    const low = f(x * foot, -0.8 - w * 1.13, z * foot), top = f(x * r, y, z * r);
    if (ice && (side > 0 ? j === 2 || j === 3 : j === 5 || j === 0)) edge.push(top);
    const i = start + 1 + j * 9, k = start + 1 + (j + 1) % n * 9;
    const reach = (ice ? 0.42 : 0.58) + rng() * 0.42;
    const mid = f(x * reach, y - w * (0.18 + rng() * 0.51), z * reach);
    for (let m = 0; m < 2; m++) {
      b.vertex(low, 0xffffff, 1, 1, 0.04);
      b.vertex(mid, 0xffffff, 1, 1, light * (0.21 + rng() * 0.82));
      b.vertex(top, 0xffffff, 1, 1, light * 0.43);
    }
    b.join(i, i + 1, k + 4, k + 3);
    b.join(i + 1, i + 2, k + 5, k + 4);
    const depth = snow * (0.25 + rng() * 0.88);
    b.vertex(top, 0xffffff, 0.82, 0.23, 0.13);
    b.vertex(f(x * (r + 0.058), y + depth * 0.47, z * (r + 0.058)), 0xffffff, 0.25, 0, 0.66);
    b.vertex(f(x * r * 0.77, y + depth, z * r * 0.77), 0xffffff);
    b.join(i + 6, i + 7, k + 7, k + 6);
    b.join(i + 7, i + 8, k + 8, k + 7);
    b.triangle(i + 8, start, k + 8);
  }
  if (ice) icicles(b, edge[0], edge[1], f(-side, 0).sub(f(0, 0)), rng);
}

// 조사 지점 사이로 굽은 길에서도 눈 처마와 고드름까지 7.3 m 밖에 두어요.
function hasRoom(road: Road, at: Vector3, psi: number, w: number, d: number) {
  const c = Math.cos(psi), s = Math.sin(psi), list = road.samples;
  for (let i = Math.max(1, road.firstBelow(at.z + 11)); i < list.length && list[i - 1].z > at.z - 11; i++) {
    const a = list[i - 1], end = list[i], dx = end.x - a.x, dz = end.z - a.z;
    const t = clamp(((at.x - a.x) * dx + (at.z - a.z) * dz) / (dx * dx + dz * dz), 0, 1);
    const x = at.x - a.x - t * dx, z = at.z - a.z - t * dz, r = Math.hypot(x, z);
    const reach = Math.hypot(w * 1.04 * (x * c + z * s), d * (z * c - x * s));
    if (r * (r - 7.31) <= reach) return false;
  }
  return true;
}

export function* banks(b: Batch, road: Road, from: number) {
  b.clear();
  const rng = createRng(road.seed + from * 97), grass = createRng(road.seed + from * 71);
  const cut = createRng(road.seed + from * 173);
  const chips = createRng(road.seed + from * 171);
  const seep = 24 + Math.floor(createRng(road.seed + from * 19)() * 16);
  const loose = createRng(road.seed + from * 131);
  for (let m = 0; m < LENGTH; m++) {
    if (m % 6 === 1) yield;
    const s = from + m + rng(), p = road.at(s);
    if (p.tunnel || road.at(s - 2).tunnel || road.at(s + 2).tunnel) continue;
    plough(b, road, p, rng);
    if (grass() < 0.36) {
      const side = (Math.sign(p.slope) || 1) * (grass() < 0.74 ? 1 : -1);
      const lat = side * (8.32 + grass() ** 2 * 3.35), root = frame(p, lat)(0, 0);
      const site = road.survey(root.x, root.z);
      if (site.gap > Math.abs(lat) - 0.08 && !site.tunnel && !road.inYard(s, lat)) brush(b, frame(p, lat, site.y - p.y + 0.11), grass);
    }
    if (Math.abs(p.slope) < 0.34) continue;
    if (Math.abs(p.slope) + noise1(s / 12, 45) * 0.17 > 0.45) {
      const side = Math.sign(p.slope), dip = noise1(s / 24, 84) * 0.31;
      if (chips() < 0.26) {
        const lat = side * (7.79 + chips() * 0.42), at = frame(p, lat)(0, 0), site = road.survey(at.x, at.z);
        if (!site.tunnel && !site.yard && hasRoom(road, at, p.psi, 0.46, 1.34)) scree(b, frame(p, lat, site.y - p.y), chips);
      }
      for (let j = 0; j < (m % 3 ? 2 : 1); j++) {
        const ice = m === seep && !j;
        const w = j ? 0.23 + cut() * 0.54 : 0.78 + cut() * 0.85;
        const d = w * (0.76 + cut() * 1.08), margin = ice ? 0.24 : 0;
        const lat = side * (7.37 + margin + w + cut() ** 2 * (ice ? 0.14 : j ? 0.79 : 2.1));
        const at = frame(p, lat)(0, 0), site = road.survey(at.x, at.z);
        if (site.tunnel || site.yard || !hasRoom(road, at, p.psi, w + margin, d + margin)) continue;
        ledge(b, frame(p, lat, site.y - p.y), w, d, w * (ice ? 0.58 : 0.04 + cut() * 0.54), dip, side, cut, ice);
      }
    }
    if (loose() < 0.15 && !road.inYard(s, Math.sign(p.slope) * 7)) slump(b, road, p, loose);
    if (rng() > 0.137 + 0.117 * noise1(s / 17, 57)) continue;
    const side = Math.sign(p.slope), tilt = noise1(s / 35, 84) * 0.25;
    const count = 2 + rng() * 2.5;
    for (let j = 0; j < count; j++) {
      const q = road.at(s + (rng() - 0.5) * 5.9), w = 0.48 + rng() * 0.97;
      const lat = side * (7.66 + w * 1.07 + rng() ** 2 * 2.7);
      const at = frame(q, lat)(0, 0), site = road.survey(at.x, at.z);
      if (site.gap < Math.abs(lat) - 0.1 || site.tunnel || road.inYard(q.s, lat)) continue;
      const h = w * (0.51 + rng() * 0.83), d = w * (1.32 + rng() * 0.83);
      if (hasRoom(road, at, q.psi, w, d)) outcrop(b, frame(q, lat, site.y - q.y - w * 0.54), w, h, d, tilt, side, rng);
    }
  }
  yield;
  if (b.size) return b.geometry();
}

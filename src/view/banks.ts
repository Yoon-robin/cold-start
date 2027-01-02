import type { Vector3 } from 'three';
import { clamp, createRng, noise1, type Rng } from '../sim/random.ts';
import { crossSection, type Road, type Sample } from '../sim/road.ts';
import { V, frame, sides, type Batch, type Frame } from './fixtures.ts';
import type { Tape } from '../sim/stage.ts';
import { ledges } from './ledge.ts';
import { isRooted, type Rock } from './rocks.ts';
import { brokenSnow, LENGTH, ploughed } from './roadbed.ts';

// 덩어리의 양 끝도 눈둑 단면을 따라야 급한 쪽에서 뜨거나 바퀴를 덮지 않아요.
function clod(b: Batch, road: Road, p: Sample, lat: number, r: number, rng: Rng) {
  const f = frame(p);
  const small = r < 0.082, n = small ? 4 : 5, angle = rng() * 6.28, stretch = 0.88 + rng() * 0.94;
  const fall = Math.abs(lat) > 5.4;
  // 바퀴가 닿을 수 있는 데에는 낮은 것만 굴러 있어요.
  const h = Math.min(Math.abs(lat) < 4.7 ? 0.082 : 0.15, r * (0.34 + rng() * 0.48)), broken = brokenSnow(p.s, lat);
  function ground(x: number) {
    if (!fall) return crossSection(x, p);
    const at = f(x, 0);
    return road.height(at.x, at.z, { s: p.s, lat: x, index: 0 }) - p.y;
  }
  /** 눈둑의 겉에서 up만큼 위. 바퀴 높이를 넘지 않아요. */
  const above = (x: number, up: number) => ground(x) + Math.min(0.23, ploughed(p.s, x, broken) + up);
  const tint = Math.abs(lat) < 4.65 ? 0xd9d6d0 : 0xf4f5f8;
  const base = b.size, light = 0.9 + rng() * 0.32;
  for (let j = 0; j < n; j++) {
    const a = angle + j * 6.283 / n, d = r * (0.65 + rng() * 0.45);
    const x = lat + Math.cos(a) * d, along = Math.sin(a) * d * stretch;
    if (small) {
      b.vertex(f(x, above(x, -0.021), along), tint, -1, 0, 0.33);
      b.triangle(base + j, base + n, base + (j + 1) % n);
      continue;
    }
    const foot = x + (x - lat) * 0.27;
    b.vertex(f(foot, above(foot, -0.058), along), tint, -1, 0, 0.32);
    b.vertex(f(x, above(x, h * (0.54 + rng() * 0.39)), along * 0.76), tint, -1, 0, light * (0.62 + rng() * 0.28));
    const i = base + j * 2, k = base + (j + 1) % n * 2;
    b.join(i, i + 1, k + 1, k);
    b.triangle(i + 1, base + 2 * n, k + 1);
  }
  b.vertex(f(lat, above(lat, h)), tint, -1, 0, light);
}

function plough(b: Batch, road: Road, p: Sample, rng: Rng) {
  for (const side of sides) {
    const broken = brokenSnow(p.s, side);
    // 날 밖으로 굴러 나온 것은 몇 안 되고, 거의 눈둑의 비탈과 마루에 얹혀 있어요.
    for (let j = 0, count = 3 + rng() * 3 + broken * 6; j < count; j++) {
      const lat = rng() < 0.16 ? 3.98 + rng() * 0.5 : 4.5 + rng() ** 0.8 * 1.35;
      clod(b, road, road.at(p.s + rng() - 0.5), side * lat, 0.03 + (lat > 4.7 ? 0.19 : 0.1) * rng() ** 2.6, rng);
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

/** 바위를 세로로 나누는 올려본 각(라디안). 아래는 땅속까지 곧게 내려요. */
const ROWS = [-0.12, 0.24, 0.56, 0.88, 1.2] as const;
/** 모델을 받기 전에 세워 두는, 평면 여러 장으로 깎아 낸 바위. 판자를 얹은 것처럼 보이지 않게, 눈은 윗면 가장자리에서 얇고 가운데로 갈수록 두꺼워요. */
export function carve(b: Batch, { w, d, h, grade, dip, side, isIcy, ...at }: Rock) {
  const f = frame(at), rng = createRng(Math.round(at.x * 100) * 31 + Math.round(at.z * 100)), n = w < 0.77 ? 7 : 10;
  const base = b.size, rows = ROWS.length + 1, deep = 0.55 + rng() * 0.2, light = 0.74 + rng() * 0.5;
  const snow = Math.min(0.34, w * (0.13 + rng() * 0.22));
  const cuts: [number, number, number, number][] = [];
  function cut(x: number, y: number, z: number, r: number) {
    const long = Math.hypot(x, y, z);
    cuts.push([x / long, y / long, z / long, r]);
  }
  cut(-grade * side, 1, -dip * d / w, h / w + deep);
  for (let j = 0, a = rng() * 6.28; j < 6; j++, a += 0.8 + rng() * 0.5) cut(Math.cos(a), rng() * 0.44 - 0.08, Math.sin(a), 0.66 + rng() * 0.3);
  for (let j = 0; j < 4; j++) {
    const a = rng() * 6.28;
    // 눕혀 깎으면 윗면이 사라져 눈 덮인 천막처럼 뾰족해져요. 가파르게 깎아 모서리만 덜어 내요.
    cut(Math.cos(a), 0.2 + rng() * 0.46, Math.sin(a), (0.74 + rng() * 0.26) * Math.min(1.1, h / w + deep));
  }
  /** 가운데에서 이 방향으로 나가다 처음 만나는 면 위의 점 */
  function point(a: number, tall: number, flat: number): Vector3 {
    const x = Math.cos(a) * flat, z = Math.sin(a) * flat;
    let top = 0, r = Infinity;
    for (const [i, [nx, ny, nz, away]] of cuts.entries()) {
      const long = away / Math.max(0.05, x * nx + tall * ny + z * nz);
      if (i) r = Math.min(r, long); else top = long;
    }
    const pillow = clamp((r - top) / 0.17 + 0.12, 0, 1);
    r = Math.min(Math.min(top, r), 1 / Math.max(0.01, flat));
    return f(x * r * w, (tall * r - deep) * w + snow * pillow * (2 - pillow), z * r * d);
  }
  for (let j = 0; j < n; j++) for (let m = 0; m < rows; m++) {
    const a = (j + (m % 2) * 0.5 + (rng() - 0.5) * 0.5) * 6.283 / n;
    const e = m ? ROWS[m - 1] + (rng() - 0.5) * 0.14 : 0;
    const p = m ? point(a, Math.sin(e), Math.cos(e)) : f(Math.cos(a) * w * 0.8, -0.8 - w * 1.13, Math.sin(a) * d * 0.8);
    b.vertex(p, 0xffffff, 1, m > 3 ? 0 : 0.12, m ? Math.min(1, light * [0.36, 0.72, 0.95, 1.1, 1.2][m - 1] * (0.82 + rng() * 0.36)) : 0.05);
    if (!m) continue;
    const i = base + j * rows + m, k = base + (j + 1) % n * rows + m;
    b.join(i - 1, i, k, k - 1);
  }
  for (let j = 0; j < n; j++) b.triangle(base + (j + 1) * rows - 1, base + n * rows, base + ((j + 1) % n + 1) * rows - 1);
  b.vertex(point(0, 1, 0), 0xffffff, 1, 0);
  if (isIcy) {
    const out = side > 0 ? Math.PI : 0;
    const [left, right] = sides.map((turn) => point(out + turn * 0.5, Math.sin(0.42), Math.cos(0.42)));
    icicles(b, left, right, f(-side, 0).sub(f(0, 0)), rng);
  }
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

/** crowds는 관중이 서는 자리예요. 바위와 풀 대신 밟아 다진 눈 계단을 둬요. rocks를 주면 바위는 깎지 않고 놓을 자리만 거기에 담아요. */
export function* banks(b: Batch, road: Road, from: number, crowds: readonly Tape[] = [], rocks?: Rock[]) {
  const put = (rock: Rock) => { if (!isRooted(rock, road)) return; rocks?.push(rock); if (!rocks || rock.isIcy) carve(b, rock); };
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
    const isTrodden = (side: number, at = s, reach = 3) => crowds.some((c) => c.side === side && at > c.from - reach && at < c.to + reach);
    plough(b, road, p, rng);
    if (grass() < 0.36) {
      const side = (Math.sign(p.slope) || 1) * (grass() < 0.74 ? 1 : -1);
      const lat = side * (8.32 + grass() ** 2 * 3.35), root = frame(p, lat)(0, 0);
      const site = road.survey(root.x, root.z);
      if (site.gap > Math.abs(lat) - 0.08 && !site.tunnel && !road.inYard(s, lat) && !isTrodden(side)) brush(b, frame(p, lat, site.y - p.y + 0.11), grass);
    }
    if (Math.abs(p.slope) < 0.34 || isTrodden(Math.sign(p.slope))) continue;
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
        put({ s, x: at.x, y: site.y, z: at.z, psi: p.psi, side, w, d, h: w * (ice ? 0.58 : 0.04 + cut() * 0.54), grade: cut() * 0.52 + 0.03, dip, isIcy: ice });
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
      if (site.gap < Math.abs(lat) - 0.1 || site.tunnel || road.inYard(q.s, lat) || isTrodden(side, q.s, w * 2.2 + 1.2)) continue;
      const h = w * (0.51 + rng() * 0.83), d = w * (1.32 + rng() * 0.83);
      if (hasRoom(road, at, q.psi, w, d)) put({ s: q.s, x: at.x, y: site.y - w * 0.3, z: at.z, psi: q.psi, side, w, d, h, grade: rng() * 0.24, dip: tilt, isIcy: false });
    }
  }
  yield;
  for (const c of crowds) ledges(b, road, c, from, from + LENGTH);
  if (b.size) return b.geometry();
}

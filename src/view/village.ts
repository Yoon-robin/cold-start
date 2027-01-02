import * as THREE from 'three';
import type { House } from '../sim/land.ts';
import { clamp, hash } from '../sim/random.ts';
import type { Road } from '../sim/road.ts';
import { V, frost, iron, mound, sides, steel, type Frame, type Parts } from './fixtures.ts';
import { paint } from './textures.ts';
import { SKINS, SPAN, type Skin } from './walls.ts';
import { CELL, SHEET, type Cell } from './windows.ts';

/** 창에서 새어 벽과 눈밭에 넓게 번지는 빛 */
export const softLight = () => paint(128, 128, (g) => {
  const fall = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  for (const [at, power] of [[0, 1], [0.2, 0.8], [0.4, 0.45], [0.6, 0.18], [0.8, 0.045], [1, 0]] as const) fall.addColorStop(at, `rgba(255,255,255,${power})`);
  g.fillStyle = fall; g.fillRect(0, 0, 128, 128);
});

/** 벽의 겉과 빛깔. 시골에는 바른 벽과 붉은 벽돌이 많아요. */
const WALLS: readonly (readonly [Skin, number])[] = [['stucco', 0xd2c9b4], ['siding', 0xb7a68a], ['siding', 0xc9cdc8], ['brick', 0x8c5c4b], ['stucco', 0xa4b39e], ['brick', 0x9c7660], ['panel', 0xb4bab8]];
/** 시골집의 함석지붕 색 */
const ROOFS = [0x2c5f8c, 0x8c3d28, 0x3b6350, 0x55595d];
/** 방마다 전구의 밝기와 빛깔. 커튼 빛에 물들거나, 안쪽 복도의 등만 새어 나오는 방도 있어요. */
const DIM = [0xffffff, 0xc4b6a0, 0x5c5144, 0xc8ccd2, 0xb0764e, 0x857460, 0x3a342e, 0x7c8698];
/** 불을 켠 방들 */
const ROOMS: readonly Cell[] = ['curtain', 'kitchen', 'lounge', 'bedside', 'office', 'blind', 'curtain', 'lounge', 'screen'];
/** 방마다 앞의 눈에 떨어지는 빛. 불 켠 창은 제 둘레의 벽을 비추지 않아요. 벽까지 물들이면 발광판처럼 보여요. */
const LEAK: Partial<Record<Cell, number>> = { curtain: 0x4a2c10, kitchen: 0x5c3814, lounge: 0x5c3814, blind: 0x2e1c0a, bedside: 0x1e1006, office: 0x484c44, screen: 0x0a1018 };

/** 집의 마루에서 본 자리 [오른쪽, 길 쪽] */
type Spot = readonly [x: number, z: number];

/** 앞면(+z)이 길을 보는 마을 집 한 채 */
export function house(parts: Parts, road: Road, { kind, x: x0, y: y0, z: z0, psi, variant }: House): void {
  const c = Math.cos(psi), s = Math.sin(psi);
  const f: Frame = (x, y, z = 0) => new V(x0 + x * c + z * s, y0 + y, z0 - x * s + z * c);
  const { concrete, snow, metal, pane, shine, lamp } = parts, pick = (n: number) => hash(Math.floor(variant * 997), n, 5);
  const [skin, wall] = WALLS[Math.floor(variant * WALLS.length)], start = SPAN * SKINS[skin] + 1 + 9 * pick(33), roof = ROOFS[Math.floor(pick(12) * ROOFS.length)], trim = pick(11) < 0.5 ? 0xb9bab4 : 0x4a3a2c;

  function glass(x: number, y: number, z: number, w: number, h: number, cell: Cell, turn = 0, tint = 0xffffff) {
    const [u, v, a, b] = CELL[cell], at = (dx: number, dy: number) => turn ? f(x, y + dy, z + dx * turn) : f(x + dx, y + dy, z);
    pane.quad(at(-w / 2, -h / 2), at(w / 2, -h / 2), at(w / 2, h / 2), at(-w / 2, h / 2), tint, (u + 1) / SHEET[0], 1 - (v + b - 1) / SHEET[1], (a - 2) / SHEET[0], (b - 2) / SHEET[1]);
  }
  /** 창에서 새는 빛과, 앞의 눈에 떨어진 빛 */
  function spill(x: number, y: number, z: number, w: number, h: number, color: number) { shine.quad(f(x - w / 2, y - h / 2, z), f(x + w / 2, y - h / 2, z), f(x + w / 2, y + h / 2, z), f(x - w / 2, y + h / 2, z), color); }
  function pool(x: number, z: number, w: number, d: number, color: number) {
    const n = 4, base = shine.size;
    for (let i = 0; i <= n; i++) for (let j = 0; j <= n; j++) {
      const at = f(x + w * (i / n - 0.5), 0, z + d * (0.5 - j / n));
      shine.vertex(at.setY(road.hill(at.x, at.z) + 0.22), color, i / n, j / n);
      if (i && j) shine.join(base + (i - 1) * 5 + j - 1, base + i * 5 + j - 1, base + i * 5 + j, base + (i - 1) * 5 + j);
    }
  }
  /** 벽 한 면을 p에서 q까지 b에서 t까지 세워요. 처마 밑 shade만큼은 하늘이 가려 어두워요. along은 모퉁이를 돌아 잰 자리(m)예요. */
  function face([px, pz]: Spot, [qx, qz]: Spot, b: number, t: number, along = 0, shade = 0) {
    const long = Math.hypot(qx - px, qz - pz), base = parts.wall.size, rows = shade ? [b, t - shade, t] : [b, t];
    for (const [j, y] of rows.entries()) {
      parts.wall.vertex(f(px, y, pz), wall, start + along, y, j === 2 ? 0.5 : 1); parts.wall.vertex(f(qx, y, qz), wall, start + along + long, y, j === 2 ? 0.5 : 1);
      if (j) parts.wall.join(base + j * 2 - 2, base + j * 2 - 1, base + j * 2 + 1, base + j * 2);
    }
    return along + long;
  }
  function box(w: number, h: number, d: number, z = 0, y = 0, shade = 0) {
    const x = w / 2, front = z + d / 2, back = z - d / 2, ring: Spot[] = [[-x, front], [x, front], [x, back], [-x, back], [-x, front]];
    for (let i = 0, along = 0; i < 4; i++) along = face(ring[i], ring[i + 1], y - (y ? 0 : 3.2), y + h, along, shade);
  }
  /** 집을 받치는 콘크리트 기초 */
  function footing(w: number, d: number) { concrete.box(f, 0xa39c90, 0, -1.3, 0, w, 3.84, d); }
  /** 마룻대가 x를 따라 놓인 맞배지붕. 눈은 처마 밖으로 둥글게 흘러내려요. */
  function gable(at: Frame, w: number, d: number, eave: number, rise: number, slid = 0) {
    const half = d / 2, over = 0.62, drop = rise * over / half, lift = 0.34;
    for (const side of sides) {
      const x = side * w / 2;
      const i = parts.wall.size;
      for (const [out, up] of [[-half, 0], [half, 0], [0, rise]] as const) parts.wall.vertex(at(x, eave + up, out), wall, start + half + out, eave + up, up ? 0.6 : 0.85);
      parts.wall.triangle(i, i + 1, i + 2);
      const long = w / 2 + 0.45, hasSlid = side === slid, steps = hasSlid ? 16 : 7, base = snow.size;
      // 눈이 미끄러져 내린 쪽에는 골이 진 함석이 드러나요.
      if (hasSlid) {
        metal.quad(at(-long, eave - drop, side * (half + over)), at(long, eave - drop, side * (half + over)), at(long, eave + rise + 0.02, 0), at(-long, eave + rise + 0.02, 0), roof);
        for (let px = 0.2 - long; px < long; px += 0.42) metal.rod(at(px, eave - drop + 0.02, side * (half + over)), at(px, eave + rise + 0.03, 0), 0.035, roof, 4);
      }
      for (let i = 0; i <= steps; i++) {
        const cut = hasSlid ? (0.5 + 0.17 * Math.sin(i * 0.9 + variant * 30) + 0.22 * pick(80 + i)) * half : 0;
        const rows: [number, number][] = hasSlid
          ? [[cut, eave + rise * (1 - cut / half) + 0.02], [cut - 0.03, eave + rise * (1 - cut / half) + lift * 0.6], [cut - 0.2, eave + rise * (1 - (cut - 0.2) / half) + lift], [cut * 0.45, eave + rise * (1 - cut * 0.45 / half) + lift * 1.1], [0, eave + rise + lift]]
          : [[half + over, eave - drop - 0.06], [half + over + 0.07, eave - drop + lift * 0.5], [half + over - 0.12, eave - drop + lift], [half * 0.5, eave + rise * 0.5 + lift * 1.12], [0, eave + rise + lift]];
        for (const [j, [out, y]] of rows.entries()) {
          const px = -long + 2 * long * i / steps, sag = j && j < 4 ? 0.07 * Math.sin(px * 1.7 + variant * 40 + j) : 0;
          snow.vertex(at(px, y + sag, side * out), frost, 0, 0, j ? 0.94 : 0.5);
          if (i && j) snow.join(base + (i - 1) * 5 + j - 1, base + i * 5 + j - 1, base + i * 5 + j, base + (i - 1) * 5 + j);
        }
      }
      metal.quad(at(-long, eave - drop - 0.1, side * (half + over)), at(long, eave - drop - 0.1, side * (half + over)), at(long, eave - 0.1, side * half), at(-long, eave - 0.1, side * half), 0x3a2f28);
      if (!hasSlid) for (const e of sides) snow.quad(at(e * long, eave - drop - 0.06, side * (half + over)), at(e * long, eave - drop + lift, side * (half + over - 0.1)), at(e * long, eave + rise + lift, 0), at(e * long, eave + rise - 0.04, 0), 0xc9d4e4);
    }
  }
  /** 벽 밑에 바람이 쌓아 둔 눈 */
  function drift(x: number, z: number, w: number, h: number, d: number) { const at = f(x, 0, z); mound(snow, f, x, road.hill(at.x, at.z) - y0 - 0.05, z, w, h, d, frost, 13); }
  function drifts(w: number, d: number, door: number) {
    for (let i = 0; i < 6; i++) { const x = (i / 5 - 0.5) * w, tall = 0.3 + 0.55 * pick(20 + i); if (Math.abs(x - door) > 1.5) drift(x, d / 2 + 0.2, 1.1 + 0.5 * pick(30 + i), tall, 0.75); }
    for (const side of sides) for (let i = 0; i < 5; i++) drift(side * (w / 2 + 0.15), (i / 4 - 0.5) * d + 0.8 * (pick(46 + i + side * 5) - 0.5), 0.6 + 0.4 * pick(40 + i), 0.45 + 0.55 * pick(40 + i + side * 4) ** 2, 1.2 + 0.7 * pick(43 - i * side));
  }
  /** 처마 끝의 고드름. 길이가 제각각이고 군데군데 떨어져 나갔어요. */
  function icicles(w: number, y: number, z: number) {
    for (let i = 0; i < w * 4; i++) { const long = pick(60 + i); if (long > 0.35) metal.rod(f(i / 4 - w / 2 + 0.1 * long, y, z), f(i / 4 - w / 2 + 0.1 * long, y - 0.08 - 0.5 * (long - 0.35), z), 0.022, 0xb9c8d8, 4, 0.004); }
  }
  /** 벽에 단 에어컨 실외기 */
  function cooler(x: number, y: number, z: number) {
    metal.box(f, 0xc4c6c0, x, y, z + 0.2, 0.86, 0.6, 0.34);
    metal.rod(f(x - 0.12, y, z + 0.36), f(x - 0.12, y, z + 0.385), 0.23, 0x2c2e2d, 12, 0.23, true);
    mound(snow, f, x, y + 0.31, z + 0.2, 0.4, 0.13, 0.17);
  }
  /** 길을 비스듬히 달리면 앞벽보다 옆벽이 더 넓게 보여요. x는 벽의 자리, d는 집의 깊이, top은 벽의 높이예요. */
  function fittings(side: 1 | -1, x: number, d: number, top: number) {
    const out = (up: number, z: number, off = 0.05) => f(side * (x + off), up, z), pipe = 0xb9b08c, turn = pick(52 + side) * 0.5 - 0.25, riser = d * (0.3 + 0.1 * turn), low = 0.9 + 0.3 * turn;
    // 바깥에 드러난 가스관과 계량기
    metal.rod(out(-0.3, riser), out(top - 0.7, riser), 0.02, pipe, 5); metal.rod(out(low, riser), out(low, riser - d * 0.34), 0.02, pipe, 5); metal.rod(out(top - 0.7, riser), out(top - 0.7, riser - 1.3), 0.02, pipe, 5);
    metal.box((a, b, c = 0) => out(b, c, a), 0xc9c9c2, 0.1, low + 0.02, riser - d * 0.34, 0.16, 0.3, 0.24);
    // 부엌과 화장실의 환기구. 그 밑으로 기름때와 김이 흘러요.
    for (let up = 1.9, i = 0; up < top; up += 3.1, i++) {
      const z = -d * (0.3 + 0.06 * pick(54 + i));
      metal.rod(out(up, z, 0), out(up, z, 0.16), 0.085, 0x8e918e, 8, 0.1, true);
      glass(side * (x + 0.03), up + 0.1, d * 0.16 + 0.3 * turn, 0.62, 0.5, pick(56 + i + side) < 0.25 ? 'blind' : 'dark', side, 0x9c8a72);
      metal.box((a, b, c = 0) => out(b, c, a), trim, 0.03, up - 0.2, d * 0.16 + 0.3 * turn, 0.1, 0.05, 0.76);
    }
  }
  /** 박공벽: 지붕 밑의 환기창과 모서리를 덮은 널. rise는 처마에서 마루까지예요. */
  function gableEnd(side: 1 | -1, w: number, d: number, eave: number, rise: number) {
    const at: Frame = (a, b, c = 0) => f(side * (w / 2 + c), b, a), up = eave + rise * 0.42;
    metal.box(at, 0x1c1d1e, 0, up, 0.02, 0.5, 0.42, 0.03);
    for (let i = 0; i < 4; i++) metal.box(at, trim, 0, up - 0.16 + i * 0.11, 0.05, 0.54, 0.035, 0.06);
    for (const end of sides) metal.box(at, trim, end * (d / 2 - 0.03), eave / 2, 0.02, 0.14, eave, 0.06);
  }
  /** 위성 접시. 집이 어디를 보든 접시는 모두 같은 하늘을 봐요. */
  function dish(x: number, y: number, z: number) {
    const foot = f(x, y, z), at = foot.clone().setY(foot.y + 0.42), aim = new V(0.56, 0.62, 0.55).normalize(), to = (k: number) => at.clone().addScaledVector(aim, k);
    metal.rod(foot, at, 0.022, iron, 5); metal.rod(to(0.02), to(0.1), 0.06, 0xc8cbc8, 14, 0.29); metal.rod(at, to(0.4), 0.01, iron, 4); metal.rod(to(0.37), to(0.45), 0.035, 0x6a6e6e, 6);
  }
  /** 담장과 지붕 난간 위에 도톰하게 얹힌 눈 */
  function cap(x: number, y: number, z: number, long: number) {
    const base = snow.size, steps = 4;
    for (let i = 0; i <= steps; i++) for (let j = 0; j < 5; j++) {
      const px = x + long * (i / steps - 0.5), full = 0.8 + 0.35 * Math.sin(px * 2.3 + variant * 50) + 0.2 * Math.sin(px * 5.1);
      snow.vertex(f(px, y + [-0.03, 0.09, 0.2, 0.1, -0.03][j] * full, z + [-0.1, -0.13, 0.01, 0.13, 0.1][j]), frost, 0, 0, j === 2 ? 1 : 0.8);
      if (i && j) snow.join(base + (i - 1) * 5 + j - 1, base + (i - 1) * 5 + j, base + i * 5 + j, base + i * 5 + j - 1);
    }
  }
  const isFenced = kind === 'house' && pick(18) < 0.7;
  // 한 집의 창끼리는 같은 방이 이웃하지 않아요.
  const lit = (n: number): Cell => ROOMS[(n + Math.floor(pick(50) * ROOMS.length)) % ROOMS.length];
  const light = (n: number): Cell => (pick(n) < 0.45 ? 'dark' : lit(n));
  function window_(x: number, y: number, z: number, w: number, h: number, cell: Cell, turn = 0) {
    // 방마다 전구의 밝기와 색이 달라요.
    glass(x, y, z, w, h, cell, turn, DIM[Math.floor(hash(x * 9, y * 9, z * 9 + variant * 50) * DIM.length)]);
    if (turn) return;
    // 벽에서 튀어나온 창틀
    for (const side of sides) metal.box(f, trim, x + side * (w / 2 + 0.05), y, z + 0.05, 0.1, h + 0.1, 0.16);
    metal.box(f, trim, x, y + h / 2 + 0.05, z + 0.08, w + 0.24, 0.1, 0.24);
    mound(snow, f, x, y + h / 2 + 0.1, z + 0.09, w / 2 + 0.08, 0.06, 0.12);
    metal.box(f, trim, x, y - h / 2 - 0.05, z + 0.06, w + 0.22, 0.09, 0.2);
    mound(snow, f, x, y - h / 2 + 0.01, z + 0.08, w / 2, 0.07, 0.1);
    const leak = LEAK[cell];
    if (leak) pool(x, z + (isFenced ? 1.15 : 2.6), w * 2.4, isFenced ? 2.3 : 5.4, leak);
  }

  /** 집과 같은 겉을 입힌 담장 한 토막. 물때와 튄 흙은 발치에서 잰 높이를 따라요. */
  function block(x: number, z: number, w: number, d: number, foot: number, top: number, along: number) {
    const ring: Spot[] = [[x - w / 2, z + d / 2], [x + w / 2, z + d / 2], [x + w / 2, z - d / 2], [x - w / 2, z - d / 2], [x - w / 2, z + d / 2]];
    for (let i = 0; i < 4; i++) {
      const [px, pz] = ring[i], [qx, qz] = ring[i + 1], long = Math.hypot(qx - px, qz - pz), base = parts.wall.size;
      for (const y of [foot - 0.6, top]) { parts.wall.vertex(f(px, y, pz), wall, start + along, y - foot, 0.9); parts.wall.vertex(f(qx, y, qz), wall, start + along + long, y - foot, 0.9); }
      parts.wall.join(base, base + 1, base + 3, base + 2);
      along += long;
    }
  }
  /** 담장과 철대문. 땅을 따라 층이 져요. */
  function fence(z: number, gate: number) {
    const long = 1.6, door = pick(14) < 0.5 ? 0x2b5b7d : 0x47614f;
    const ground = (x: number) => { const at = f(x, 0, z); return road.hill(at.x, at.z) - y0; };
    for (let x = -6.4 + long / 2; x < 6.4; x += long) {
      if (Math.abs(x - gate) < 1.7) continue;
      const foot = ground(x), top = foot + 1.22;
      block(x, z, long, 0.16, foot, top, x + 6.4);
      cap(x, top, z, long);
    }
    const foot = ground(gate);
    for (const side of sides) {
      const x = gate + side * 1.42;
      block(x, z, 0.4, 0.4, foot, foot + 1.85, x + 6.4);
      mound(snow, f, x, foot + 1.84, z, 0.25, 0.2, 0.25);
      // 한 짝은 닫히고 한 짝은 마당 쪽으로 열려 있어요.
      const leaf: Frame = side > 0 ? (a, b, c = 0) => f(x - 0.22 - a, foot + b, z + c) : (a, b, c = 0) => f(x + 0.22 + c, foot + b, z - a);
      metal.box(leaf, door, 0.58, 0.92, 0, 1.14, 1.5, 0.05);
      for (const b of [0.2, 0.92, 1.64]) metal.box(leaf, door, 0.58, b, 0, 1.2, 0.07, 0.09);
    }
  }
  /** 눈을 인 비닐하우스 두 동. 한 동은 안에 불을 켜 뒀어요. */
  function greenhouse(x: number, long: number, isLit: boolean) {
    const r = 2.45, n = 12, hoops = 7, back = -long / 2, floor = -0.5;
    const spot = (i: number, k: number, swell = 0): [number, number, number] => { const a = Math.PI * i / n; return [x - Math.cos(a) * (r + swell), floor + Math.sin(a) ** 0.8 * (r * 1.12 + swell), back + long * k / hoops]; };
    // 옆면은 한 칸에 그림 한 장, 앞면은 통째로 한 장이에요.
    const film = (spots: readonly (readonly [number, number, number])[], over: (p: readonly [number, number, number]) => number, tint: number) => {
      const skin = isLit ? pane : metal, i = skin.size;
      for (const p of spots) skin.vertex(f(...p), isLit ? tint : 0x7f8b92, isLit ? (449 + 62 * over(p)) / SHEET[0] : over(p), isLit ? 1 - (254 - 124 * clamp((p[1] - floor) / (r * 1.12), 0, 1)) / SHEET[1] : p[1] / 4);
      for (let j = 2; j < spots.length; j++) skin.triangle(i, i + j - 1, i + j);
    };
    for (let k = 0; k < hoops; k++) for (let i = 0; i < n; i++) film([spot(i, k), spot(i, k + 1), spot(i + 1, k + 1), spot(i + 1, k)], (p) => (p[2] - back) * hoops / long - k, k % 3 ? 0x9c8c70 : 0x7d705a);
    for (let k = 0; k <= hoops; k++) for (let i = 0; i < n; i++) metal.rod(f(...spot(i, k, 0.02)), f(...spot(i + 1, k, 0.02)), 0.028, 0x8f999d, 4);
    const front = back + long;
    film(Array.from({ length: n + 1 }, (_, i) => spot(i, hoops)), (p) => (p[0] - x) / (2 * r) + 0.5, 0xb09f80);
    for (const up of [-1.62, -0.76, 0.76, 1.62]) metal.rod(f(x + up, floor, front + 0.02), f(x + up, floor + Math.sqrt(1 - (up / r) ** 2) * r * 1.1, front + 0.02), 0.03, 0x8f999d, 4);
    metal.box(f, 0x59636a, x, 0.45, front + 0.03, 1.5, 1.95, 0.07);
    // 눈은 꼭대기에만 남고 양옆으로 미끄러져 바닥에 쌓였어요.
    const base = snow.size, rows = 7, parts_ = 18;
    for (let k = 0; k <= parts_; k++) for (let j = 0; j < rows; j++) {
      const t = j / (rows - 1) * 2 - 1, wide = (0.62 + 0.2 * Math.sin(k * 0.8 + x * 3) + 0.2 * pick(90 + k + x)) * 1.5, a = Math.PI / 2 + t * wide, swell = j % (rows - 1) ? 0.2 : 0.015;
      snow.vertex(f(x - Math.cos(a) * (r + swell), floor + Math.max(0, Math.sin(a)) ** 0.8 * (r * 1.12 + swell), back - 0.08 + (long + 0.16) * k / parts_), frost, 0, 0, 0.95);
      if (k && j) snow.join(base + (k - 1) * rows + j - 1, base + k * rows + j - 1, base + k * rows + j, base + (k - 1) * rows + j);
    }
    for (const side of sides) for (let i = 0; i < 9; i++) drift(x + side * (r + 0.1), back + long * (i + 0.5) / 9, 0.7, 0.45 + 0.4 * pick(70 + i + side), 1.3);
    if (isLit) { spill(x, 0.9, front + 0.3, 7.5, 5, 0x3e3220); pool(x, front + 2.8, 7, 6, 0x3c2e18); }
  }

  if (kind === 'house' && pick(13) < 0.24) {
    const lit = pick(15) < 0.5 ? 0 : 1;
    for (const [i, side] of sides.entries()) greenhouse(side * 2.85, 8.2, i === lit);
    return;
  }
  if (kind === 'church') {
    box(7.4, 4.6, 12, -2.5);
    const nave: Frame = (x, y, z = 0) => f(z, y, x - 2.5);
    gable(nave, 12, 7.4, 4.6, 3);
    box(3, 10.4, 3, 4.6);
    for (const [y, w] of [[10.4, 3.5], [10.62, 3.1]] as const) metal.box(f, 0x8f9a98, 0, y, 4.6, w, 0.22, w);
    for (const side of sides) for (const [a, b] of [[[1.4, side * 1.4], [-1.4, side * 1.4]], [[side * 1.4, 1.4], [side * 1.4, -1.4]]] as const) {
      const i = metal.size;
      metal.vertex(f(a[0], 10.7, 4.6 + a[1]), 0x5d6b6c); metal.vertex(f(b[0], 10.7, 4.6 + b[1]), 0x5d6b6c); metal.vertex(f(0, 14.6, 4.6), 0x788586);
      metal.triangle(i, i + 1, i + 2);
    }
    // 종탑의 띠와 모서리 기둥, 비늘살 창. 띠마다 눈이 앉아요.
    for (const [y, w] of [[5.1, 3.24], [7.7, 3.2]] as const) { metal.box(f, 0xa9a59a, 0, y, 4.6, w, 0.16, w); snow.box(f, frost, 0, y + 0.12, 4.6, w - 0.03, 0.09, w - 0.03); }
    for (const a of sides) for (const b of sides) metal.box(f, 0xa9a59a, a * 1.5, 6.9, 4.6 + b * 1.5, 0.2, 6.9, 0.2);
    for (const side of sides) for (const at of [(a, b, c = 0) => f(a, b, 4.6 + side * 1.5 + c * side), (a, b, c = 0) => f(side * 1.5 + c * side, b, 4.6 + a)] as Frame[]) {
      metal.box(at, 0x17191a, 0, 9, 0, 1.25, 1.7, 0.03);
      for (let i = 0; i < 7; i++) metal.box(at, 0x8d8a80, 0, 8.3 + i * 0.23, 0.05, 1.3, 0.07, 0.1);
      mound(snow, at, 0, 8.12, 0.07, 0.66, 0.1, 0.1);
    }
    snow.box(f, frost, 0, 10.78, 4.6, 3.05, 0.14, 3.05);
    // 네온 십자가. 밤길에서 마을이 있다는 것을 가장 먼저 알려 줘요. 가는 관이 테두리를 돌고, 빛은 반 미터 안에서 사그라들어요.
    metal.rod(f(0, 14.3, 4.6), f(0, 15.1, 4.6), 0.05, iron, 6);
    metal.box(f, 0x5a1a12, 0, 16.25, 4.6, 0.4, 2.3, 0.1); metal.box(f, 0x5a1a12, 0, 16.65, 4.6, 1.36, 0.4, 0.1);
    const rim: Spot[] = [[-0.16, 15.14], [0.16, 15.14], [0.16, 16.49], [0.64, 16.49], [0.64, 16.81], [0.16, 16.81], [0.16, 17.36], [-0.16, 17.36], [-0.16, 16.81], [-0.64, 16.81], [-0.64, 16.49], [-0.16, 16.49]];
    for (const face of sides) for (const [i, [a, b]] of rim.entries()) { const [c, d] = rim[(i + 1) % rim.length], z = 4.6 + face * 0.08; parts.neon.rod(f(a, b, z), f(c, d, z), 0.028, 0xffffff, 5); }
    spill(0, 16.35, 4.74, 3.4, 4.2, 0x4a0a05);
    glass(0, 1.5, 6.13, 1.7, 2.9, 'door');
    glass(0, 6.4, 6.13, 1, 2.1, 'arch');
    spill(0, 1.6, 6.5, 6, 6, 0x6a421c);
    for (const side of sides) for (let i = 0; i < 4; i++) glass(side * 3.73, 2.5, i * 2.6 - 7.2, 1, 2.2, 'arch', side);
    mound(snow, f, 0, 0.05, 7.6, 1.9, 0.12, 0.9);
    return;
  }
  if (kind === 'shop') {
    box(9.6, 3.5, 6.6);
    metal.box(f, 0xb9bdb8, 0, 3.6, 0, 9.9, 0.3, 6.9);
    snow.box(f, frost, 0, 3.9, -0.1, 9.7, 0.36, 6.5);
    glass(-0.6, 1.42, 3.33, 7.4, 2.5, 'store', 0, 0xa8aca6);
    glass(0, 3.12, 3.62, 8.8, 0.86, 'sign', 0, 0xb4b4b4);
    metal.box(f, 0x3d4648, 0, 3.12, 3.46, 9, 0.98, 0.28);
    metal.box(f, 0x1d4f86, 0, 2.62, 4.1, 9.2, 0.07, 1.3);
    mound(snow, f, 0, 2.72, 4.1, 4.5, 0.13, 0.62, frost, 14);
    metal.box(f, 0xa52018, 4.1, 0.96, 3.85, 1, 1.92, 0.78);
    glass(4.1, 1.05, 4.25, 0.9, 1.7, 'vending', 0, 0xb4b4b4);
    metal.box(f, 0xdfe6e6, -4.2, 0.5, 4, 1.5, 0.92, 0.74);
    mound(snow, f, -4.2, 0.97, 4, 0.74, 0.12, 0.38);
    for (const x of [-3, 0, 3]) lamp.rod(f(x - 0.55, 2.56, 3.7), f(x + 0.55, 2.56, 3.7), 0.018, 0xffffff, 5);
    spill(-0.6, 1.6, 3.7, 12, 6, 0x3c4640);
    spill(0, 3.1, 3.72, 12, 2.6, 0x23456a);
    pool(-0.4, 6.9, 13, 9, 0x8fa096);
    return;
  }
  if (kind === 'block') {
    box(8.8, 6.3, 7.4);
    metal.box(f, 0x9b978e, 0, 3.15, 0, 9, 0.16, 7.6);
    box(9, 0.75, 7.6, 0, 6.2);
    snow.box(f, frost, 0, 6.86, 0, 8.7, 0.34, 7.3);
    // 옥상의 물탱크
    const tank = pick(9) < 0.5 ? 0xd8a52a : 0x2f6a9c;
    metal.rod(f(2.4, 7, -1.6), f(2.4, 8.5, -1.6), 0.82, tank, 14, 0.74, true);
    mound(snow, f, 2.4, 8.5, -1.6, 0.74, 0.2, 0.74, frost, 12);
    for (let floor = 0; floor < 2; floor++) for (let i = 0; i < 3; i++) window_(i * 2.8 - 2.8, 1.5 + floor * 3.1, 3.72, i === 1 ? 1.9 : 1.6, 1.35, !floor && i === 1 ? 'door' : light(floor * 3 + i));
    metal.box(f, 0xb7b3aa, 0, 3.3, 4.35, 8.6, 0.16, 1.25);
    for (let i = 0; i <= 16; i++) metal.rod(f(i * 0.53 - 4.24, 3.4, 4.92), f(i * 0.53 - 4.24, 4.25, 4.92), 0.018, steel, 4);
    metal.box(f, steel, 0, 4.27, 4.92, 8.6, 0.06, 0.06);
    mound(snow, f, 0, 4.3, 4.92, 4.3, 0.06, 0.07);
    for (const side of sides) window_(side * 4.43, 4.6, -0.6, 1.5, 1.2, light(7 + side), side);
    cooler(-3.3, 3.72, 3.75); cooler(1.4, 0.42, 3.72);
    icicles(8.4, 3.22, 4.95);
    for (const side of sides) metal.rod(f(side * 4.3, -0.4, 3.8), f(side * 4.3, 6.2, 3.8), 0.055, 0x8b8d88, 7);
    for (const side of sides) fittings(side, 4.4, 7.4, 6.2);
    dish(-3.9, 6.95, 3.6); if (pick(19) < 0.5) dish(3.6, 4.28, 4.92);
    drifts(8.8, 7.4, 0);
    return;
  }
  const deep = 6.6, w = 9.4;
  const hasWing = pick(16) < 0.42, slid = pick(17) < 0.55 ? 1 : 0;
  box(w, 2.75, deep, 0, 0, 0.8);
  footing(w + 0.08, deep + 0.08);
  gable(f, w, deep, 2.75, 1.7, slid);
  if (hasWing) {
    // 앞으로 꺾여 나온 ㄱ자 채
    const wing: Frame = (x, y, z = 0) => f(3.3 - z, y, 4.3 + x);
    const long = 3.4, wide = 2.9;
    for (const [a, b] of [[[1.85, 6], [4.75, 6]], [[4.75, 6], [4.75, 2.6]], [[1.85, 2.6], [1.85, 6]]] as const) face(a, b, -3.2, 2.4, a[0], 0.6);
    gable(wing, long, wide, 2.4, 1.05);
  }
  if (isFenced) fence(hasWing ? 7.1 : 5.9, 0.5);
  glass(0.5, 1.12, 3.32, 1.05, 2.1, 'door');
  for (const [i, x] of [-3, 3].entries()) window_(hasWing && i ? 3.3 : x, 1.55, hasWing && i ? 6.02 : 3.32, hasWing && i ? 1.5 : 1.9, 1.3, i === Math.floor(variant * 2) ? lit(i) : light(i));
  for (const side of sides) window_(side * (w / 2 + 0.03), 1.6, -0.4, 1.3, 1.1, light(4 + side), side);
  for (const side of sides) { fittings(side, w / 2, deep, 2.6); gableEnd(side, w, deep, 2.75, 1.7); }
  if (pick(19) < 0.6) dish(-w / 2 - 0.12, 2.3, 2.2);
  drifts(w, deep, 0.5);
  icicles(w, 2.5, deep / 2 + 0.66);
  // 처마의 물받이와 홈통, 벽 옆의 가스통
  metal.box(f, 0x7d7f7b, 0, 2.52, deep / 2 + 0.6, w + 0.7, 0.09, 0.13);
  metal.rod(f(w / 2 - 0.12, -0.4, deep / 2 + 0.08), f(w / 2 - 0.12, 2.6, deep / 2 + 0.1), 0.05, 0x7d7f7b, 7);
  cooler(-1.35, 0.5, deep / 2);
  for (const x of [1.45, 1.87]) { metal.rod(f(x, -0.2, 3.56), f(x, 1.12, 3.56), 0.19, 0x9ba19c, 10, 0.19); mound(snow, f, x, 1.12, 3.56, 0.19, 0.14, 0.19); }
  // 문 위의 전구와 굴뚝, 마당에 쌓아 둔 장작
  lamp.rod(f(0.5, 2.36, 3.42), f(0.5, 2.48, 3.42), 0.045, 0xffffff, 7, 0.03, true);
  spill(0.5, 1.75, 3.55, 4.4, 3.3, 0x8a5a26);
  pool(0.6, isFenced ? 4.6 : 5.6, isFenced ? 3.6 : 5.4, isFenced ? 2.3 : 4.6, 0x74481c);
  metal.rod(f(-2.6, 2.9, -1.1), f(-2.6, 5.4, -1.1), 0.12, 0x5d5a56, 8);
  mound(snow, f, -2.6, 5.42, -1.1, 0.13, 0.1, 0.13);
  for (let i = 0; i < 9; i++) metal.rod(f(-4.3 + (i % 5) * 0.24, 0.15 + Math.floor(i / 5) * 0.22, 3.6), f(-4.3 + (i % 5) * 0.24, 0.15 + Math.floor(i / 5) * 0.22, 4.3), 0.11, 0x7a5636, 6, 0.11, true);
  mound(snow, f, -3.8, 0.5, 3.95, 0.75, 0.16, 0.42);
}

export const NEON = new THREE.Color(8, 0.9, 0.22);

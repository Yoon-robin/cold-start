import * as THREE from 'three';
import { CELL, type Forest, type Tree } from '../sim/forest.ts';
import { createRng, hash, noise2, type Rng } from '../sim/random.ts';
import { SIZE, birch, brush, fan, grass, paintForest, pine, powder, profile, redPine, tuft, twigs, type Tile } from './treeTextures.ts';

type Point = THREE.Vector3;
type Level = 'near' | 'mid' | 'far';
const up = new THREE.Vector3(0, 1, 0);
const radial = (a: number, r = 1, y = 0) => new THREE.Vector3(Math.sin(a) * r, y, Math.cos(a) * r);
const offset = (p: Point, a: number, r: number, y: number) => radial(a, r, y).add(p);

function model() {
  const positions: number[] = [], normals: number[] = [], uv: number[] = [], colors: number[] = [], indices: number[] = [];
  function vertex(p: Point, n: Point, tile: Tile, u: number, v: number, shade: number, leaf = 0, detail = 0) {
    const [x, y, w, h] = tile;
    positions.push(p.x, p.y, p.z);
    normals.push(n.x, n.y, n.z);
    uv.push((x + 4 + u * (w - 8)) / SIZE, (y + 4 + v * (h - 8)) / SIZE);
    const surface = tile === profile[0] ? 2 : tile === profile[2] ? 3 : leaf;
    colors.push(shade, surface, detail);
    return positions.length / 3 - 1;
  }
  function quad(a: number, b: number, c: number, d: number) {
    indices.push(a, b, c, c, b, d);
  }
  function build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    g.setIndex(indices);
    return g;
  }
  return { vertex, quad, build };
}
type Model = ReturnType<typeof model>;

/** 줄기는 땅속까지 이어서, 경사와 지형 격자 오차로 밑동이 뜨지 않게 해요. */
function wood(g: Model, path: Point[], radii: number[], sides: number, tile: Tile, isLimb = false, detail = 0) {
  const across = isLimb ? path.at(-1)!.clone().sub(path[0]).cross(up).normalize() : new THREE.Vector3(1, 0, 0);
  const stride = sides + 1;
  let length = 0;
  for (let i = 0; i < path.length; i++) {
    const p = path[i];
    const axis = path[Math.min(path.length - 1, i + 1)].clone().sub(path[Math.max(i - 1, 0)]).normalize();
    const front = across.clone().cross(axis).normalize();
    const side = axis.clone().cross(front);
    if (i) length += p.distanceTo(path[i - 1]);
    const v = isLimb ? Math.min(1, length / 4) : i < 3 && path.length > 3 ? 1 - length / 3.2 : i % 2;
    for (let j = 0; j <= sides; j++) {
      const a = (j / sides - (isLimb ? Math.floor(sides / 2) / sides : 0.5)) * 2 * Math.PI;
      const n = front.clone().multiplyScalar(Math.cos(a)).addScaledVector(side, Math.sin(a));
      const cap = isLimb && n.y > 0.58 ? Math.min(0.024, radii[i] * 0.56) : 0;
      const r = radii[i] * (1 + Math.sin(a * 3 + i * 0.8) * 0.065) + cap;
      const light = isLimb ? 0.65 + n.y * 0.35 : p.y < 0 ? 0.23 : tile === pine ? 0.47 : tile === redPine ? 0.62 : 0.83;
      const u = isLimb ? 0.5 + a / 8.6 : j / sides;
      const k = g.vertex(p.clone().addScaledVector(n, r), n, tile, u, v, light, isLimb ? 0.5 : 0, detail);
      if (i && j) g.quad(k - stride - 1, k - stride, k - 1, k);
    }
  }
}

function drift(g: Model, rng: Rng, r: number, near: boolean) {
  const sides = near ? 12 : 6;
  const radii = Array.from({ length: sides }, () => r * (0.76 + rng() * 0.48));
  const rings = near ? [0, 1, 2, 3] : [1, 3];
  for (const i of rings) for (let j = 0; j <= sides; j++) {
    const a = 2 * Math.PI * j / sides;
    const s = radii[j % sides], h = [0.045, 0.19, 0.015, -0.48][i] * r;
    const p = radial(a, [0.12, 0.34, 0.59, 0.91][i] * s, h + 0.14 * (s - r));
    const n = radial(a, [-0.31, 0.1, 0.34, 0.39][i], 1);
    const shade = near ? [0.12, 0.54, 0.91, 0.94][i] : i === 1 ? 0.54 : 0.94;
    const k = g.vertex(p, n, powder, j / sides, i / 3, shade, -1);
    if (i !== rings[0] && j) g.quad(k - sides - 2, k - sides - 1, k - 1, k);
  }
}

function shoot(g: Model, p: Point, a: number, tilt: number, h: number, w: number, tile: Tile, detail = 0) {
  // 잔가지 무늬 위쪽의 빈 공간은 래스터화하지 않아요.
  const trim = tile === grass || tile === brush ? 0.16 : 0.22;
  const top = offset(p, a, h * Math.sin(tilt) * (1 - trim), h * Math.cos(tilt) * (1 - trim));
  function corner(at: Point, side: number, v: number) {
    const pos = offset(at, a + Math.PI / 2, w * side * 0.5, 0);
    return g.vertex(pos, radial(a + side * 0.8, 1, 0.46), tile, (side + 1) / 2, v, 0.88 - v * 0.32, p.y < 0 ? -2 : 1, detail);
  }
  g.quad(corner(p, -1, 1), corner(p, 1, 1), corner(top, -1, trim), corner(top, 1, trim));
}

function litter(g: Model, seed: number, radius: number, near: boolean) {
  const rng = createRng(seed);
  for (let i = 0; i < (near ? 9 : 3); i++) {
    const a = i * 2.4 + rng(), h = 0.61 + rng() * 0.86;
    const p = radial(a, radius * (0.54 + rng() * 1.04), -0.26);
    const twig = (seed + i) % 3 === 1;
    shoot(g, p, a + rng(), rng() * 0.58, h, h * 1.12, twig ? brush : grass, i < 3 ? 2 : 1);
    if (near && twig) shoot(g, p, a - 0.88, rng() * 0.37, h * 1.18, h, twigs[i % 2], 1);
  }
}

function shrub() {
  const g = model(), rng = createRng(509);
  for (let i = 0; i < 8; i++) {
    const a = i * 2.4, h = 0.83 + rng() * 1.23;
    shoot(g, radial(a, rng() * 0.48, -0.33), a, 0.1 + rng() * 0.87, h, h * 0.8, i % 2 ? brush : twigs[i % 3 === 0 ? 0 : 1]);
  }
  for (let i = 0; i < 3; i++) {
    const a = i * 2.4 + 0.6, reach = 0.19 + rng() * 0.45;
    const base = radial(a, 0.07, -0.42), bend = radial(a - 0.3, reach * 0.53, 0.29);
    const tip = radial(a + 0.19, reach, 0.43 + rng() * 0.44);
    wood(g, [base, bend, tip], [0.031, 0.019, 0.009], 3, pine, true, 2);
    shoot(g, tip, a, 0.21 + rng() * 0.49, 1 + rng() * 0.48, 0.73, twigs[i % 2], 2);
    shoot(g, bend, a - 0.87, 0.79, 1.1, 0.76, twigs[1 - i % 2], 2);
    shoot(g, bend, a + 1.5, 0.67, 0.95, 0.68, twigs[i % 2], 2);
  }
  litter(g, 509, 0.94, true);
  return g.build();
}

// 한 가지를 양옆으로 비스듬히 갈라서 끝과 옆 어디서 봐도 두께가 남게 해요.
function bough(g: Model, level: Level, p: Point, a: number, length: number, fall: number, roll: number, snow: number, detail = 0) {
  const far = level === 'far';
  const tip = offset(p, a, length, fall);
  const side = radial(a + Math.PI / 2);
  // 가지마다 그림의 다른 데서 시작해요. 다 같은 데서 시작하면 눈덩이가 놓인 자리가 가지마다 되풀이돼요.
  const crop = 0.34 * Math.abs(Math.sin(a * 37.7 + length * 11));
  function spray(wing: number, tile: Tile, lod: number) {
    const top = wing === 0;
    const width = length * (lod ? 0.62 : 0.84) + 0.13;
    function edge(t: number, v: number) {
      const s = v - (top ? 0.5 : 0.39);
      const reach = top ? 0.5 + t * 0.54 : t * (wing < 0 ? 0.93 + roll * 0.28 : 1);
      const pos = p.clone().lerp(tip, reach);
      const spread = top ? s * 0.84 : wing * (s * 0.85 + t * 0.16) + s * roll;
      pos.addScaledVector(side, width * spread);
      pos.y += width * (top ? 0.18 - t * 0.49 - s * roll : -s * (0.84 + wing * roll) - t * 0.05);
      const n = radial(a + spread * 1.91, 1, top ? 0.6 - t * 0.48 : 0.92 - v * 1.36);
      return g.vertex(pos, n, tile, crop + t * (1 - crop), v, (0.24 + reach * 0.88) * (lod === 1 ? 0.88 : 1), 1, lod);
    }
    g.quad(edge(0, 0), edge(0, 1), edge(1, 0), edge(1, 1));
  }
  spray(roll > 0 ? 1 : -1, profile[snow], detail);
  if (far || detail === 1) return;
  spray(roll > 0 ? -1 : 1, profile[(snow + 1) % 3], 3);
  if (level === 'near') spray(0, fan, 1);
}

/** 전나무의 네 모양: 밑동까지 잎이 찬 나무, 아래가 빈 숲 나무, 홀쭉한 나무, 한쪽이 성긴 늙은 나무. base는 잎이 시작하는 높이, girth는 맨 아래 가지의 길이(m) */
const FIRS = [
  { base: 1.65, girth: 2.15, full: 0.52, layers: 25, droop: 0.62, thin: 0.2 },
  { base: 4.6, girth: 1.9, full: 0.78, layers: 22, droop: 0.72, thin: 0.35 },
  { base: 2.7, girth: 1.45, full: 0.48, layers: 26, droop: 0.86, thin: 0.25 },
  { base: 3.4, girth: 2.2, full: 0.91, layers: 21, droop: 0.5, thin: 0.8 },
] as const;
/** 전나무. 처진 가지가 빈틈없이 겹쳐서 층이 안 보이는 원뿔이에요. */
function fir(variant: number, level: Level) {
  const g = model(), near = level === 'near', far = level === 'far';
  const { base, girth, full, layers, droop, thin } = FIRS[variant];
  const rng = createRng(971 + variant), fine = createRng(349 + variant), height = 12, lee = rng() * 6.3;
  const path = [new THREE.Vector3(0, -1.1, 0), new THREE.Vector3(0, 0.28, 0), new THREE.Vector3(0, 1.2, 0),
    new THREE.Vector3(0.09, 5.6, -0.06), new THREE.Vector3(0, 9, -0.13), new THREE.Vector3(-0.12, variant === 3 ? 11.08 : height, -0.04)];
  if (far) wood(g, [path[0], path[5]], [0.28, 0.024], 3, pine);
  else if (!near) wood(g, [path[0], path[3], path[5]], [0.29, 0.17, 0.035], 5, pine);
  else {
    wood(g, path, [0.38, 0.31, 0.23, 0.17, 0.09, 0.022], 9, pine);
    for (let i = 0; i < 8; i++) {
      const a = i * 2.4, y = 0.66 + fine() * (variant === 0 ? 9.8 : base + 0.7);
      const p = radial(a, 0.14, y), bend = offset(p, a, 0.18 + fine() * 0.54, -fine() * 0.38);
      const end = offset(bend, a - 0.22, 0.08 + fine() * 0.45, fine() * 0.22);
      wood(g, [p, bend, end], [0.051, 0.029, 0.014], 3, pine, true, 1);
      if (i % 2) shoot(g, bend, a, 1.55, 0.85, 0.98, twigs[i % 3 ? 0 : 1], 1);
    }
  }
  if (variant === 0) {
    // 잎이 다 떨어져도 멀리서 가지가 부러진 자국은 보여요.
    for (const y of [4.8, 7.3, 9.1]) {
      const root = new THREE.Vector3(.03, y, -.08);
      wood(g, [root, offset(root, y * 1.8, .33 + y * .035, .32 * Math.sin(y))], [.045, .017], 3, pine, true);
    }
  }
  if (!far) {
    drift(g, createRng(789 + variant), 1.18, near);
    litter(g, 251 + variant, 0.88, near);
  }
  for (let i = 0; i < layers; i++) {
    // 위로 갈수록 가지가 짧으니 더 촘촘히 달려요.
    const t = 1 - (1 - i / (layers - 1)) ** 1.45, y = base + (height - base - 0.3) * t;
    if (variant === 3 && t > .86) break;
    const span = girth * (1 - t) ** full * (0.77 + rng() * 0.43) + 0.17, count = t > 0.94 ? 4 : 6, start = i * 2.4;
    for (let j = 0; j < count; j++) {
      const a = start + (j + rng() * 0.7) * Math.PI * 2 / count;
      // 옆 나무에 가린 쪽은 가지가 짧고, 높이마다 조금씩 돌아가요.
      const shaded = Math.max(0, Math.cos(a - lee + Math.sin(i * 0.5) * 0.6)) ** 2;
      const length = span * (0.74 + rng() * 0.36) * (1 - thin * shaded);
      const fall = length * (0.5 * t + (rng() - 0.5) * 0.3 - droop) + t ** 5 * 0.5;
      const p = new THREE.Vector3(0.08 - t ** 2 * 0.2, y + (rng() - 0.5) * 0.4, -0.08), roll = rng() * 0.62 - 0.31, snow = Math.floor(rng() * 2.48);
      // 멀리서도 남는 큰 가지는 거리 단계와 무관하게 같은 자리에 자라요.
      const keep = j % 2 === 0;
      // 짧은 윗가지는 몇 개만 남기면 멀리서 구슬을 꿴 것처럼 보여서 다 남겨요.
      if (far && !keep && t < 0.45) continue;
      bough(g, level, p, a, length, fall, roll, snow, keep || far ? 0 : 3);
      if (!near || !keep) continue;
      for (const side of [-1, 1]) {
        const f = 0.19 + fine() * 0.51, l = length * (0.33 + fine() * 0.29);
        const root = offset(p, a, f * length, f * fall - 0.06);
        bough(g, level, root, a + side * (0.58 + fine() * 0.8), l, -l * (fine() * 0.51 + 0.21), fine() - 0.5, Math.floor(fine() * 3), 1);
      }
    }
  }
  if (variant === 3) return g.build();
  for (let i = 0; i < 3; i++) {
    const bud = path[5].clone().addScaledVector(up, -0.35 + i * 0.09);
    bough(g, level, bud, i * 2.1, 0.17 - i * 0.05, 0.5 + i * 0.14, i * 0.17 - 0.19, i % 2);
  }
  return g.build();
}

/** 소나무의 네 모양: 곧은 나무, 길 쪽으로 휜 나무, 갈래 진 나무, 아래까지 잎이 달린 어린 나무 */
const PINES = [
  { tall: 1, sway: 0.15, crown: 0.6, limbs: 11, reach: 2.6, lopsided: 0.25, isForked: false },
  { tall: 0.84, sway: 0.5, crown: 0.5, limbs: 9, reach: 3.7, lopsided: 0.62, isForked: false },
  { tall: 0.94, sway: 0.28, crown: 0.5, limbs: 13, reach: 2.4, lopsided: 0.3, isForked: true },
  { tall: 0.66, sway: 0.2, crown: 0.24, limbs: 14, reach: 2.3, lopsided: 0.2, isForked: false },
] as const;
/** 소나무. 붉은 줄기가 휘고, 잎은 위쪽 가지 끝에 잔 뭉치로 달려서 사이로 하늘이 보여요. */
function red(variant: number, level: Level) {
  const g = model(), near = level === 'near', far = level === 'far';
  const { tall, sway, crown, limbs, reach, lopsided, isForked } = PINES[variant];
  const rng = createRng(1457 + variant), bow = rng() * 6.3;
  const grow = (path: THREE.Vector3[], turn: number, steps: readonly number[]) => { for (const [i, step] of steps.entries()) path.push(offset(path.at(-1)!, turn + Math.sin(i * 1.15 + variant) * 1.5, sway * (0.5 + rng()), step * tall)); return path; };
  const trunk = grow([radial(0, 0, -1.1), radial(0, 0, 0.3)], bow, [1.9, 2.1, 2.1, 1.9, 1.6, 1.3]);
  const second = isForked ? grow([trunk[4].clone(), offset(trunk[4], bow + 2, 0.75, 1.3)], bow + 2, [1.7, 1.6, 1.2]) : trunk;
  const at = (path: THREE.Vector3[], t: number) => { const k = Math.min(path.length - 2, Math.floor(t * (path.length - 1))); return path[k].clone().lerp(path[k + 1], t * (path.length - 1) - k); };
  if (far) wood(g, [trunk[0], trunk[3], trunk[5], trunk[7]], [0.27, 0.2, 0.15, 0.04], 3, redPine);
  else {
    wood(g, trunk, [0.34, 0.27, 0.23, 0.2, 0.18, 0.15, 0.1, 0.035], near ? 9 : 5, redPine);
    drift(g, createRng(911 + variant), 1.1, near); litter(g, 311 + variant, 0.95, near);
  }
  if (isForked) wood(g, far ? [second[0], second[4]] : second, far ? [0.14, 0.03] : [0.16, 0.14, 0.12, 0.08, 0.03], near ? 7 : 3, redPine);
  /** 잎뭉치 하나: 선 그림이 엇갈리고, 가까이에서는 누운 그림이 속을 채워요. 가지와 잎의 우연을 따로 써야 멀어져서 잎이 줄어도 가지가 그 자리에 있어요. */
  function pad(p: Point, seed: number, size: number) {
    const rng = createRng(seed), standing = near ? 3 : 2, spin = rng() * Math.PI;
    for (let i = 0; i < standing + (far ? 0 : 1); i++) {
      const isFlat = i === standing, a = spin + (i / standing) * Math.PI + rng() * 0.5, lean = isFlat ? 1.2 : rng() * 0.9 - 0.45;
      const half = size * (0.8 + rng() * 0.6) * (rng() < 0.5 ? -1 : 1), side = radial(a), rise = radial(a + Math.PI / 2, Math.sin(lean), Math.cos(lean)), tall = Math.abs(half) * (1.15 + rng() * 0.4);
      const corner = (u: number, v: number) => {
        const at = p.clone().addScaledVector(side, (u - 0.5) * 2 * half).addScaledVector(rise, ((isFlat ? 0.55 : 0.78) - v) * tall);
        return g.vertex(at, side.clone().multiplyScalar((u - 0.5) * Math.sign(half) * 1.5).addScaledVector(up, 1 - v * 1.2).normalize(), tuft, u, v, isFlat ? 0.66 : 1.02 - v * 0.6, 1, 0);
      };
      g.quad(corner(0, 0), corner(0, 1), corner(1, 0), corner(1, 1));
    }
  }
  // 아래쪽에는 말라 죽은 가지 토막만 남아 있어요.
  const fine = createRng(617 + variant);
  if (near) for (let i = 0; i < 6; i++) {
    const p = at(trunk, (0.2 + fine() * 0.8) * crown), a = i * 2.4 + fine(), end = offset(p, a, 0.3 + fine() * 0.9, fine() * 0.3 - 0.12);
    wood(g, [p, end], [0.034, 0.012], 3, pine, true, 1);
    if (i % 2) shoot(g, end, a, 1.2, 0.8, 0.8, twigs[i % 3 ? 0 : 1], 1);
  }
  for (let i = 0; i < limbs; i++) {
    const t = i / (limbs - 1), isSecond = isForked && i % 2 === 1, p = isSecond ? at(second, 0.3 + 0.68 * t) : at(trunk, crown + (0.97 - crown) * t);
    const a = i * 2.4 + rng() * 1.3, r = 0.085 - t * 0.045;
    const long = (reach - (reach - 0.9) * t ** 1.4) * (0.5 + rng() * 0.8) * (1 - lopsided * (1 - Math.cos(a - bow)) / 1.6);
    const elbow = offset(p, a, long * 0.55, long * (0.02 + rng() * 0.24)), tip = offset(elbow, a + rng() * 1.1 - 0.55, long * 0.45, long * (0.06 + rng() * 0.26));
    wood(g, far ? [p, tip] : [p, elbow, tip], far ? [r, 0.03] : [r, r * 0.75, 0.025], near ? 5 : 3, redPine, true);
    const seed = 3000 + variant * 100 + i * 5, size = far ? 1.05 : 0.86;
    pad(tip, seed, size * (0.9 + rng() * 0.35));
    for (const [k, out] of [0.72, 0.36].entries()) {
      const spot = offset(elbow.clone().lerp(tip, out), a + (k ? -1.6 : 1.6), 0.3 + rng() * 0.45, 0.1 + rng() * 0.32);
      if (rng() < 0.82 && !(far && k)) pad(spot, seed + 1 + k, size * (0.7 + rng() * 0.4));
    }
  }
  for (const top of isForked ? [trunk[7], second[4]] : [trunk[7]]) pad(top, 2900 + variant, far ? 1.05 : 0.9);
  return g.build();
}

function bare(variant: number, level: Level) {
  const g = model(), near = level === 'near', far = level === 'far';
  const rng = createRng(73 + variant), fine = createRng(823 + variant);
  const bark = variant ? pine : birch;
  const path = [radial(0, 0, -1.2), radial(0, 0, 0.35), radial(0.35, 0.05, 1.6)];
  for (let i = 0; i < 6; i++) {
    const r = 0.17 + i * 0.046;
    path.push(offset(path.at(-1)!, rng() * 4.4 - 1.7, r, 1.14 + rng() * 0.7));
  }
  if (far) wood(g, [path[0], path[4], path[8]], [0.19, 0.12, 0.03], 4, bark);
  else wood(g, path, [0.28, 0.21, 0.15, 0.14, 0.117, 0.096, 0.071, 0.041, 0.018], near ? 9 : 5, bark);
  if (!far) {
    drift(g, createRng(79 + variant), 1.04, near);
    litter(g, 55 + variant, 1.12, near);
  }
  for (let i = 0; i < 12; i++) {
    const k = Math.floor(i / 2) + 2;
    const p = path[k].clone().lerp(path[k + 1], rng() * 0.86);
    const a = i * 2.4 + rng() * 0.87;
    const fork = i === 2 || i === 5;
    const span = (0.86 + rng() * 1.25) * (1.14 - i / 26);
    const lift = fork ? 4.6 : 0.25 + rng() * 1.38 + i * 0.07;
    const elbow = offset(p, a, span * 0.48, lift * 0.28);
    const mid = offset(elbow, a + rng() - 0.5, span * 0.3, lift * 0.43);
    const end = offset(mid, a - 0.26, span * 0.22, lift * 0.29);
    const h = 1.72 + rng() * 1.25, tilt = 0.97 - i * 0.055 + rng() * 0.21;
    const r = fork ? 0.097 : 0.037 + rng() * 0.03;
    if (far) {
      const j = k < 4 ? 0 : 4;
      const start = path[j], stop = path[j + 4];
      const root = start.clone().lerp(stop, (p.y - start.y) / (stop.y - start.y));
      wood(g, [root, end], [r, 0.033], 3, bark, true);
      shoot(g, end, a - 0.3, tilt * 0.59, h, h * 1.25, twigs[i % 2]);
      continue;
    }
    if (near) wood(g, [p, elbow, mid, end], [r, r * 0.79, r * 0.54, 0.023], 5, bark, true);
    else {
      wood(g, [p, elbow, end], [r, r * 0.79, 0.023], 3, bark, true);
      mid.lerpVectors(elbow, end, 0.55);
    }
    shoot(g, end, a - 0.3, tilt * 0.59, h, h, twigs[i % 2]);
    shoot(g, mid, a + 0.68, tilt, h * 0.89, h, twigs[1 - i % 2], 3);
    if (near) for (let j = 0; j < (fork ? 5 : 2); j++) {
      const angle = a + (j % 2 ? 1 : -1) * (0.62 + fine() * 1.6);
      const start = elbow.clone().lerp(mid, fine());
      const bend = offset(start, angle, 0.22 + fine() * 0.68, 0.18 + fine() * 0.48);
      const tip = offset(bend, angle - 0.4, 0.24 + fine() * 0.55, 0.24 + fine() * 0.55);
      wood(g, [start, bend, tip], [r * 0.52, 0.026, 0.012], 3, pine, true, 1);
      shoot(g, tip, angle, tilt * fine(), 1.68 + fine(), 1.86, twigs[j % 2], 1);
    }
  }
  shoot(g, path[8], 1, 0.25, 2.7, 2.48, twigs[0]);
  shoot(g, path[8], 3, 0.34, 2.5, 2.2, twigs[1]);
  return g.build();
}

function forestMaterial(time: { value: number }) {
  const material = new THREE.MeshLambertMaterial({
    map: paintForest(), vertexColors: true, alphaTest: 0.3, alphaToCoverage: true, side: THREE.DoubleSide,
    // 화면의 투명도는 빙판과 보닛이 비출 것을 고르는 데 써요(post.ts). 덮은 정도가 그대로 남으면 비친 나무가 까맣게 끊겨서, 덜 덮은 만큼은 뒤의 값을 남겨요.
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.ZeroFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
  });
  material.onBeforeCompile = shader => {
    shader.uniforms.windTime = time;
    // 같은 재질로 줄기와 잎, 눈을 한 번에 그리려고 정점색에 그늘, 표면 종류, 거리 단계를 담아요.
    // 인스턴스 색의 첫 값은 적설량이고 나머지 두 값은 밑동 주변의 기울기예요.
    shader.vertexShader = 'uniform float windTime;\n' + shader.vertexShader
      .replace('#include <color_vertex>', `
        float range = length(cameraPosition.xz - instanceMatrix[3].xz);
        float closeUp = 1.0 - smoothstep(17.0, 25.0, range);
        float leaf = color.g == -2. ? 1. : clamp(color.g, 0., 1.);
        float coverage = 1.;
        if (color.b == 1.) coverage = closeUp;
        if (color.b == 2.) coverage = 1. - smoothstep(34., 46., range);
        if (color.b == 3.) coverage = 1. - smoothstep(54., 69., range);
        // 고사목은 잎만 걷고 줄기와 마른 가지, 밑동의 풀을 남겨요.
        if (instanceColor.r == 0. && color.g >= 1.) coverage = 0.;
        float tint = color.g == -1. || instanceColor.r == 0. ? 1. : instanceColor.r;
        if (color.g == 2. && instanceColor.r < 0.84) vMapUv.y += ${profile[0][3] / SIZE};
        if (color.g == 3. && instanceColor.r > 1.17) vMapUv.y -= ${profile[0][3] / SIZE};
        // 바람이 털어 낸 가지와 눈을 이고 있는 가지가 섞여 있어요.
        vec3 limb = vec3(instanceMatrix[3].x * .37 + atan(position.x, position.z) * 1.9, position.y * 1.3, instanceMatrix[3].z * .41);
        float held = sin(limb.x + 2.1 * sin(limb.y + limb.z)) * sin(limb.y * 1.7 + limb.x * .8);
        // 나무가 어느 쪽으로 돌아 있어도 바람은 같은 쪽에서 불어요.
        vec3 branch = mat3(instanceMatrix) * vec3(position.x, 0., position.z);
        float lee = clamp(dot(branch.xz, vec2(.85, -.48)), -1., 1.);
        tint *= mix(1., clamp(.93 + .41 * held + .6 * lee, .24, 1.65), step(.75, leaf));
        vColor = vec4(color.r, leaf, tint, coverage);
      `)
      .replace('#include <begin_vertex>', `
        vec3 transformed = position;
        transformed.xz *= 1. + (instanceColor.r - 1.) * smoothstep(7., 12., position.y) * .66;
        // 모양은 넷뿐이라, 선 자리마다 가지가 뻗은 길이와 줄기의 굽이를 다르게 해요. 안 그러면 같은 윤곽이 줄지어 보여요.
        // 소나무처럼 멀리 뻗은 가지는 덜 늘여요. 그대로 늘이면 쟁반처럼 넓어져요.
        vec2 own = fract(instanceMatrix[3].xz * vec2(.1373, .1719)) * 6.283;
        float around = atan(position.x, position.z), crown = smoothstep(1., 3.5, position.y) * min(1., 1.5 / max(.1, length(position.xz)));
        transformed.xz *= 1. + crown * (.17 * sin(position.y * .83 + own.x * 3.) + .19 * sin(around + own.y + position.y * .31) + .15 * sin(position.y * 2.3 + own.y * 5. + 1.4 * sin(around * 2. + own.x)));
        transformed.xz += .0032 * position.y * position.y * vec2(sin(own.x), cos(own.y));
        if (color.g < 0.) {
          vec3 local = mat3(instanceMatrix) * position;
          transformed.y += dot(local.xz, instanceColor.gb) / length(instanceMatrix[1].xyz);
          if (color.g == -2.) transformed.y += position.y * (instanceColor.r * 0.46 - 0.59);
          if (color.g == -1.) {
            transformed.y += 0.079 / length(instanceMatrix[1].xyz) - smoothstep(34., 47., range) * 0.52;
            // 바위 벽에는 눈이 쌓이지 않아요. 얇은 눈 접시가 벽을 뚫고 나오지 않게 땅속에 넣어요.
            float steep = length(instanceColor.gb);
            transformed.y -= 0.23 * smoothstep(0.52, 0.94, steep) + 1.1 * smoothstep(0.72, 1.05, steep);
          }
        }
        if (leaf > 0. && range < 30.) {
          float gust = sin(windTime * 1.54 + instanceMatrix[3].x + position.y * 0.86);
          transformed.x += (1. - smoothstep(16., 30., range)) * gust * 0.014 * color.r;
        }
      `)
      .replace('#include <defaultnormal_vertex>', `#include <defaultnormal_vertex>
        if (color.g == -1.) {
          transformedNormal = normalize(transformedNormal) - normalMatrix * vec3(instanceColor.g, 0., instanceColor.b);
        }
      `);
    // 잎은 앞뒷면이 같은 덩어리예요. 광원이 뒤에 있어도 눈과 바늘잎 사이로 조금씩 빛이 돌아요.
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <color_fragment>', `
        vec3 viewDir = normalize(vViewPosition);
        vec3 sheet = normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition)));
        float edge = smoothstep(0.05, 0.34, abs(dot(sheet, viewDir)));
        diffuseColor.rgb *= vColor.r * mix(vec3(1.0), vec3(vColor.b, vColor.b, 1.0), 0.22);
        diffuseColor.rgb *= 1.0 + (vColor.b - 1.0) * smoothstep(0.07, 0.48, sampledDiffuseColor.b);
        float fade = vColor.a * mix(1., edge, step(0.75, vColor.g));
        fade *= mix(1., smoothstep(2., 3.2, length(vViewPosition)), step(0.25, vColor.g));
      `)
      .replace('#include <alphatest_fragment>', `
        float band = max(0.09, fwidth(diffuseColor.a) * 0.55);
        // 멀어서 한 점에 잔가지가 여럿 담기면 있다 없다로 가르지 않고 담긴 만큼만 덮어요. 안 그러면 가지가 덩어리로 뭉쳐 반짝여요.
        float shrunk = log2(max(length(dFdx(vMapUv)), length(dFdy(vMapUv))) * ${SIZE}.);
        diffuseColor.a = fade * mix(smoothstep(0.46 - band, 0.46 + band, diffuseColor.a), diffuseColor.a, clamp(shrunk, 0., 1.));
        if (diffuseColor.a < 0.08) discard;
      `)
      .replace('#include <normal_fragment_begin>', `
        vec3 normal = normalize(normalize(vNormal) + vColor.g * viewDir * 0.63);
      `)
      .replace('#include <lights_lambert_pars_fragment>', THREE.ShaderChunk.lights_lambert_pars_fragment.replace(
        'saturate( dot( geometryNormal, directLight.direction ) )',
        'saturate( (dot( geometryNormal, directLight.direction ) + 0.36 * vColor.g) / (1.0 + 0.36 * vColor.g) )'));
  };
  return material;
}

/** 소나무는 양지바른 데 모여 자라요. 그 밖에는 전나무 사이에 드문드문 섞여 있어요. */
const isRedPine = ({ species, x, z }: Tree, variant: number) => species === 'fir' && noise2(x / 58, z / 58, 131) > [-0.05, 0.1, 0.24, 0.5][variant];

export class Trees {
  readonly group = new THREE.Group();
  private readonly radius: number;
  private readonly firs: THREE.InstancedMesh[];
  private readonly reds: THREE.InstancedMesh[];
  private readonly bare: THREE.InstancedMesh[];
  private readonly brush: THREE.InstancedMesh;
  private readonly time = { value: 0 };
  private forest!: Forest;
  private x = Infinity;
  private z = Infinity;

  constructor(radius: number) {
    this.radius = radius;
    const material = forestMaterial(this.time);
    const make = (geometry: THREE.BufferGeometry, level: Level) => {
      const capacity = level === 'near' ? 160 : level === 'mid' ? 700 : 3200;
      const mesh = new THREE.InstancedMesh(geometry, material, capacity);
      mesh.frustumCulled = false;
      mesh.castShadow = level === 'near';
      mesh.receiveShadow = level !== 'far';
      mesh.count = 0;
      mesh.matrixAutoUpdate = false;
      mesh.setColorAt(0, new THREE.Color());
      mesh.instanceColor!.setUsage(THREE.DynamicDrawUsage);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.group.add(mesh);
      return mesh;
    };
    function variants(build: (variant: number, level: Level) => THREE.BufferGeometry, count: number, distant = count / 2) {
      const meshes: THREE.InstancedMesh[] = [];
      for (const level of ['near', 'mid', 'far'] as const) {
        for (let i = 0; i < (level === 'far' ? distant : count); i++) meshes.push(make(build(i, level), level));
      }
      return meshes;
    }
    this.firs = variants(fir, 4, 4);
    this.reds = variants(red, 4, 4);
    this.bare = variants(bare, 2);
    this.brush = make(shrub(), 'mid');
  }

  reset(forest: Forest): void {
    this.forest = forest;
    this.x = Infinity;
  }

  private pick(tree: Tree, d: number, variant: number) {
    if (tree.species === 'shrub') return this.brush;
    if (isRedPine(tree, variant)) return this.reds[Math.floor(hash(tree.z * 7, tree.x * 7, 57) * 4) + (d < 26 ? 0 : d < 70 ? 4 : 8)];
    if (tree.species === 'fir') return this.firs[variant + (d < 26 ? 0 : d < 70 ? 4 : 8)];
    return this.bare[d < 26 ? variant % 2 : d < 70 ? 2 + variant % 2 : 4];
  }

  /** (x, z) 둘레에 걸친 숲의 칸. 아직 심지 않은 칸은 꺼낼 때 심어요. */
  *cellsNear(x: number, z: number): Generator<readonly Tree[]> {
    const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL), reach = Math.ceil(this.radius / CELL);
    for (let i = cx - reach; i <= cx + reach; i++) for (let j = cz - reach; j <= cz + reach; j++) {
      if (Math.hypot((i + 0.5) * CELL - x, (j + 0.5) * CELL - z) <= this.radius + CELL * 0.71) yield this.forest.cell(i, j);
    }
  }

  update(x: number, z: number): void {
    this.time.value = performance.now() * 0.001;
    // 칸 너비만큼 기다리면 가까운 나무도 한꺼번에 모양이 바뀌어요.
    if ((x - this.x) ** 2 + (z - this.z) ** 2 < 4) return;
    const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL), reach = Math.ceil(this.radius / CELL);
    const hasMovedCell = cx !== Math.floor(this.x / CELL) || cz !== Math.floor(this.z / CELL);
    this.x = x; this.z = z;
    const matrix = new THREE.Matrix4(), rotation = new THREE.Quaternion(), euler = new THREE.Euler();
    const at = new THREE.Vector3(), size = new THREE.Vector3(), tint = new THREE.Color();
    const meshes = [...this.firs, ...this.reds, ...this.bare, this.brush];
    for (const mesh of meshes) mesh.count = 0;
    for (const trees of this.cellsNear(x, z)) {
      for (const tree of trees) {
        const d = Math.hypot(tree.x - x, tree.z - z);
        if (d > this.radius) continue;
        const choice = hash(tree.x * 10, tree.z * 10, 71);
        const variant = Math.floor(choice * 4);
        const mesh = this.pick(tree, d, variant);
        const { lean, scale } = tree;
        const plump = hash(tree.z * 9, tree.x * 9, 23);
        // 밑동은 충돌 자리에 두고, 같은 터의 어린나무들이 하늘을 함께 열어 줘요.
        // 소나무도 충돌 쪽에서는 fir예요. 굽은 줄기를 전나무처럼 늘이면 가지가 기괴하게 꺾여 보여서 본래 크기로 둬요.
        const isPine = isRedPine(tree, variant), fir = tree.species === 'fir' && !isPine;
        const stand = fir ? noise2(tree.x / 14, tree.z / 14, 81) : 0;
        const growth = hash(tree.x * 5, tree.z * 5, 39);
        const dead = choice < .035 && this.firs.includes(mesh);
        const width = dead ? .68 : fir ? 0.7 + plump * 0.61 + stand * 0.19 : isPine ? 0.84 + plump * 0.36 : 1;
        const height = fir ? Math.min(1.91 / scale, Math.max(.35 / scale, 0.81 + growth * 0.62 + stand * .67)) : isPine ? 0.8 + growth * 0.42 : 0.84 + choice * 0.29;
        const tilt = fir ? lean * (Math.abs(lean) > .031 ? 2.26 : 1) : lean;
        matrix.compose(at.set(tree.x, tree.y, tree.z), rotation.setFromEuler(euler.set(tilt, tree.turn, fir ? 0 : lean, fir ? 'YXZ' : 'XYZ')),
          size.set(width, height, width).multiplyScalar(scale));
        mesh.setMatrixAt(mesh.count, matrix);
        tint.setRGB(dead ? 0 : 0.66 + hash(tree.x * 7, tree.z * 7, 17) * 0.72, 0, 0);
        if (d < 50 || tree.species === 'shrub') [tint.g, tint.b] = this.forest.grade(tree);
        mesh.setColorAt(mesh.count++, tint);
      }
    }
    for (const mesh of meshes) {
      if (!mesh.count) continue;
      for (const buffer of [mesh.instanceMatrix, mesh.instanceColor!]) {
        buffer.clearUpdateRanges();
        buffer.addUpdateRange(0, mesh.count * buffer.itemSize);
        buffer.needsUpdate = true;
      }
    }
    if (hasMovedCell) this.forest.clear((i, j) => Math.abs(i - cx) <= reach + 2 && Math.abs(j - cz) <= reach + 2);
  }
}

import { hash, noise1 } from '../sim/random.ts';
import { crossSection, POST_GAP, POST_LAT, RAIL_LAT, railAt, TUNNEL_WALL, type Road, type Sample, type Side } from '../sim/road.ts';
import { frame, frost, iron, mound, rubber, sides, steel, type Frame, type Parts } from './fixtures.ts';

// 차 쪽 두 봉우리가 충돌면에 닿고, 위아래 끝은 뒤로 말려요.
const profile = [
  [0.102, -0.142], [0.102, -0.156], [0.092, -0.16], [0.07, -0.155], [0.013, -0.109], [0.001, -0.094],
  [0, -0.074], [0.009, -0.058], [0.073, -0.014], [0.077, 0], [0.073, 0.014], [0.009, 0.058],
  [0, 0.074], [0.001, 0.094], [0.013, 0.109], [0.07, 0.155], [0.092, 0.16], [0.102, 0.156], [0.102, 0.142],
];

const cap = [[-1, -0.45, 0.52], [-0.87, 0.53, 0.98], [0.05, 1, 1], [0.88, 0.62, 0.96], [1, -0.88, 0.52]];

/** 기둥마다 조금씩 다르게 박히고 처져서, 판이 이어지는 기둥에서 꺾여요. 매끄럽게만 휘면 그려 넣은 곡선처럼 보여요. -1..1 */
function kink(s: number, seed: number): number {
  const at = s / 4, i = Math.floor(at), one = hash(i, seed, 71) * 2 - 1;
  return one + (hash(i + 1, seed, 71) * 2 - 1 - one) * (at - i);
}
/** 차나 제설차가 들이받아 우그러진 깊이(m) */
const crush = (s: number) => 0.15 * Math.max(0, noise1(s * 0.73, 577) - 0.5);

/** 난간이 지나는 자리. 첫머리는 바깥으로 벌어져요. 제설차가 밀어 붙인 눈에 해마다 조금씩 휘고 기둥이 처져서, 부딪히는 자리(sim)와 몇 cm 달라요. */
const latAt = (p: Sample, side: Side, from: number) => side * (railAt(p.s, from).lat + 0.035 * noise1(p.s * 0.21, 61) + 0.032 * kink(p.s, 3));

function height(p: Sample, side: Side) {
  return 0.704 - side * RAIL_LAT * p.bank + 0.034 * noise1(p.s * 0.13, 29) + 0.03 * kink(p.s, 5);
}

function reflector(parts: Parts, f: Frame, side: Side, radius: number, soft = false) {
  const base = soft ? parts.soft : parts.metal;
  base.rod(f(0, 0, -0.036), f(0, 0, 0.018), radius * 1.24, rubber, 10, radius * 1.21, true);
  base.rod(f(0, 0, 0.016), f(0, 0, 0.025), radius * 1.19, steel, 10, radius * 1.1);
  parts.sign.disc(f(0, 0, 0.026), f(0, 0, 1), radius, side < 0 ? 0xff981d : 0xe4efff, 12, 1, 0.625, 0.75, 0.109);
}

function post(parts: Parts, p: Sample, side: Side) {
  const h = height(p, side), lat = latAt(p, side, p.railFrom), f = frame(p, lat, h);
  const m = parts.metal;
  // 판을 물린 자리는 고정하고 밑동 쪽으로 기울여요.
  const tilt = (hash(p.s, 5, 7) - .5) * .19, rake = (hash(p.s, 3, 8) - .5) * .21;
  const top = .11 + hash(p.s, 5, 11) * .071;
  const axis = (y: number) => f(side * .265 + y * tilt, y, y * rake);
  m.rod(axis(-1.25), axis(top), .064 + hash(p.s, 2, 9) * .015, hash(p.s, 6, 5) < .22 ? 0x75675a : 0x909699, 8);
  m.box(f, iron, side * 0.15, 0, 0, 0.154, 0.217, 0.116);
  m.box(f, steel, side * 0.127, 0.098, 0, 0.126, 0.016, 0.15);
  for (const dz of [-0.086, 0.04]) for (const y of [-0.082, 0.082]) {
    m.disc(f(-side * 0.008, y, dz), f(-side, y, dz), 0.021, 0x594231, 6);
    const i = m.size;
    m.vertex(f(-side * 0.021, y, dz), 0xd5d5ce);
    for (let j = 0; j < 6; j++) {
      const angle = j * Math.PI / 3;
      m.vertex(f(-side * 0.009, y + 0.016 * Math.sin(angle), dz + 0.016 * Math.cos(angle)), 0x87837b);
      m.triangle(i, i + 1 + j, i + 1 + (j + 1) % 6);
    }
  }
  mound(parts.snow, f, side * .265 + top * tilt, top, top * rake, .098, .023 + hash(p.s, 8, 1) * .078, .11, frost, 6);
  const pile = .025 + hash(p.s, 1, 4) ** 2 * .27;
  const length = 0.57 + hash(p.s, 2, 1) * 0.52;
  const snow = parts.snow, first = snow.size;
  for (let j = 0; j < 10; j++) {
    const t = j * Math.PI / 5, dx = Math.cos(t) * (0.33 + hash(p.s, j, 6) * 0.14), dz = Math.sin(t) * length;
    for (const r of [1, 0.48, 0.069]) {
      const x = 0.273 + r * dx;
      const floor = crossSection(lat + side * x, p) - h;
      const y = floor + pile * (1 - r * r) - 0.083 * r ** 3 + hash(j, p.s, 22) * 0.019;
      snow.vertex(f(side * x, y, r * dz), frost, 0, 0, r < 0.2 ? 0.48 : r > 0.7 ? 0.54 : 0.83);
    }
    const a = first + j * 3, b = first + (j + 1) % 10 * 3;
    snow.join(a, b, b + 1, a + 1);
    snow.join(a + 1, b + 1, b + 2, a + 2);
  }
  if (p.s % 8 === 0) {
    m.box(f, steel, side * 0.127, 0.219, 0, 0.042, 0.216, 0.035);
    const lens = frame(p, lat + side * 0.126, h + 0.318, p.psi + side * 0.18);
    reflector(parts, lens, side, 0.059);
    mound(parts.snow, lens, 0, 0.067, -0.008, 0.066, 0.023, 0.044);
  }
}

function terminal(parts: Parts, p: Sample, side: Side, dir: number, from: number) {
  const f = frame(p, latAt(p, side, from), height(p, side)), m = parts.metal;
  const base = m.size;
  for (let i = 0; i <= 10; i++) {
    const t = Math.PI * i / 10;
    for (const [r, y] of [[0.136, -0.155], [0.161, -0.15], [0.164, 0.15], [0.136, 0.155]]) {
      m.vertex(f(side * (0.164 - r * Math.cos(t)), y, dir * r * Math.sin(t)), steel);
    }
    if (i) for (let j = 0; j < 3; j++) {
      const k = base + i * 4 + j;
      m.join(k - 4, k, k + 1, k - 3);
    }
  }
  mound(parts.snow, f, side * 0.16, 0.153, 0, 0.18, 0.066, 0.183);
}

/** 호수를 가리지 않는 가드케이블: 줄의 높이는 길에서 잰 값(m)이고, 부딪히는 자리는 철판 난간과 같아요. */
const CABLES = [0.33, 0.47, 0.61, 0.75, 0.89];
const isCabled = (p: Sample) => p.land.kind === 'lake' && p.rail === p.land.side && p.ease > 0.25;

function cables(parts: Parts, road: Road, s: number, side: Side) {
  const p = road.at(s), { railFrom } = p, m = parts.metal, sink = -side * RAIL_LAT * p.bank;
  const at = (q: Sample, out: number) => frame(q, latAt(q, side, railFrom) + side * out, -side * RAIL_LAT * q.bank);
  const f = at(p, 0.085), lean = 0.014 * kink(s, 9);
  m.rod(f(0, -0.6), f(lean, 1), 0.057, 0xa4aaad, 8);
  mound(parts.snow, f, lean, 0.995, 0, 0.074, 0.075, 0.078, frost, 6);
  mound(parts.snow, f, 0, crossSection(latAt(p, side, railFrom), p) - sink - 0.02, 0, 0.3, 0.14 + hash(s, 1, 4) * 0.12, 0.5 + hash(s, 2, 1) * 0.3, frost, 8);
  reflector(parts, frame(p, latAt(p, side, railFrom) - side * 0.01, sink + 0.82, p.psi + side * 0.18), side, 0.045);
  const steps = Math.abs(p.k) < 0.012 ? 1 : 2;
  for (const [i, y] of CABLES.entries()) {
    m.box(f, iron, -side * 0.066, y, 0, 0.03, 0.05, 0.09);
    for (let j = 0; j < steps; j++) {
      const a = at(road.at(s + (4 * j) / steps), 0), b = at(road.at(s + (4 * (j + 1)) / steps), 0), dip = 0.012 * hash(s, i, 12);
      m.rod(a(0, y - (j ? dip : 0)), b(0, y - (j + 1 < steps ? dip : 0)), 0.0125, 0xb9c0c4, 5);
    }
  }
}

export function rails(parts: Parts, road: Road, from: number, to: number) {
  const { zinc, snow, soft } = parts;
  for (let s = from; s < to; s += 4) {
    const first = road.at(s), mid = road.at(s + 2);
    const p = first.rail ? first : mid, side = p.rail, { railFrom } = p;
    if (!side) continue;
    if (isCabled(p)) { cables(parts, road, s, side); continue; }
    // 충돌은 가장 가까운 2 m 표본으로 판정해서 시작과 끝은 표본 사이에 있어요.
    const entry = road.at(p.s - 2).rail !== side;
    const begin = entry ? p.s - 1 : p.s;
    const end = mid.rail !== side ? s + 1 : road.at(s + 4).rail !== side ? s + 3 : s + 4;
    if (entry) terminal(parts, road.at(begin), side, 1, railFrom);
    if (end < s + 4 || isCabled(road.at(s + 4))) terminal(parts, road.at(end), side, -1, railFrom);
    if (!entry && isCabled(road.at(s - 2))) terminal(parts, road.at(begin), side, 1, railFrom);
    post(parts, p, side);
    // 다시 단 새 판과 녹물이 밴 판이 섞여 있어요.
    const wear = hash(s, 4, 8), tint = wear < 0.12 ? 0.5 : wear > 0.9 ? 1.3 : 0.68 + 0.4 * wear, shift = hash(s, 5, 4) * 0.03;
    const isBent = railAt(begin, railFrom).lean !== 0;
    const count = end - begin, n = profile.length;
    const rim: { t: number; point: ReturnType<Frame> }[] = [];
    for (let j = 0; j <= count + 1; j++) {
      if (j === 1 && !isBent && Math.abs(p.k) < 0.025) continue;
      if (j === 3 && count === 4 && !isBent && Math.abs(p.k) < 0.018) continue;
      const t = j === 0 ? -0.109 : j - 1;
      const q = road.at(begin + t), f = frame(q, latAt(q, side, railFrom), height(q, side) + shift);
      const dent = crush(q.s);
      const overlap = j === 0 ? -0.009 : 0.005 * t / count;
      rim.push({ t, point: f(side * (.081 + overlap + dent * .37), .157) });
      for (let k = 0; k < n; k++) {
        const [x, y] = profile[k], i = zinc.size;
        zinc.vertex(f(side * (x + overlap + dent * (1 - 4 * y)), y), 0xffffff, (t + 0.11) / 4.12, (y + 0.16) / 0.32, tint);
        if (j && k) zinc.join(i - n - 1, i - 1, i, i - n);
      }
    }
    // 겹친 판 끝의 얇은 절단면이 옆에서 보이는 두께를 만들어요.
    const lip = road.at(begin - 0.109), edge = frame(lip, latAt(lip, side, railFrom), height(lip, side) + shift);
    const edgeStart = zinc.size, dent = crush(lip.s);
    for (const [x, y] of profile) {
      const i = zinc.size;
      const face = x - 0.009 + dent * (1 - 4 * y);
      zinc.vertex(edge(side * face, y), 0x8d8176, 0, 0.5);
      zinc.vertex(edge(side * (face + 0.006), y), 0x57514d, 0, 0.5);
      if (i !== edgeStart) zinc.join(i - 2, i - 1, i + 1, i);
    }
    // 굽이에서 눈이 뜨지 않도록 길의 곡선 대신 실제 철판 윗변을 따라가요.
    const runs = count >= 3 && hash(s, 2, 68) < .6 ? 2 : 1;
    let segment = 1;
    for (let r = 0; r < runs; r++) {
      const room = count / runs, length = .3 + hash(s, r, 41) * Math.min(2.7, room - .46);
      const start = r * room + .08 + hash(s, r, 42) * (room - length - .16);
      const depth = .025 + .065 * hash(s, r, 43), lean = hash(s, r, 44) - .5;
      const steps = 4 + Math.floor(length * 1.4);
      for (let j = 0; j <= steps; j++) {
        const endPiece = j === 0 || j === steps;
        const inset = Math.min(.11, length * .14);
        const t = start + (endPiece ? (j ? length : 0) : inset + (length - 2 * inset) * (j - 1) / (steps - 2));
        while (rim[segment].t < t) segment++;
        const a = rim[segment - 1], b = rim[segment];
        const center = a.point.clone().lerp(b.point, (t - a.t) / (b.t - a.t));
        const across = b.point.clone().sub(a.point).setY(0).normalize().multiplyScalar(side);
        const h = endPiece ? 0 : .02 + (depth - .02) * (.43 + .57 * hash(s + r, j, 45));
        for (const [x, y, l] of cap) {
          const i = snow.size, dx = h * (x * .81 + lean * y);
          const point = center.clone();
          const chip = (hash(s + r, j, 51 + x * 12) - .5) * h;
          point.x -= across.z * dx + across.x * chip;
          point.z += across.x * dx - across.z * chip;
          point.y += h * (y - lean * x * .43) + (x === .05 ? 0 : chip * .34);
          snow.vertex(point, frost, 0, 0, l);
          if (j && x > -1) snow.join(i - 6, i - 1, i, i - 5);
        }
      }
    }
  }

  for (let s = from; s < to; s += POST_GAP) {
    const p = road.at(s);
    for (const side of sides) {
      if (p.tunnel > 0) {
        reflector(parts, frame(p, side * (TUNNEL_WALL - 0.095), 0.79, p.psi + side * 0.5), side, 0.062);
        continue;
      }
      if (p.rail === side || road.isMouth(s, side)) continue;
      const lat = side * POST_LAT, y = crossSection(lat, p);
      const f = frame(p, lat, y);
      soft.rod(f(0, -0.24), f(0, 0.692), 0.052, 0xe3dfd3, 7, 0.041);
      soft.rod(f(0, 0.665, -0.041), f(0, 0.866, -0.041), 0.052, rubber, 7, 0.048);
      reflector(parts, frame(p, lat, y + 0.768, p.psi + side * 0.22), side, 0.057, true);
      mound(soft, f, 0, 0.853, 0, 0.068, 0.041, 0.062);
      if ((s / POST_GAP) % 3 === 0) {
        const x = side * 0.21;
        soft.rod(f(x, -0.12), f(x, 1.65), 0.021, 0xff5727, 6, 0.016);
        for (const h of [0.86, 1.18, 1.5]) soft.rod(f(x, h), f(x, h + 0.14), 0.022, frost, 6);
      }
    }
  }
}

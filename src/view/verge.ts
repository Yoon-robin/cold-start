import { hash, noise1 } from '../sim/random.ts';
import type { Road, Sample, Side } from '../sim/road.ts';
import { V, frame, frost, iron, mound, rubber, sides, steel, type Frame, type Parts } from './fixtures.ts';

function ground(road: Road, p: Sample, lat: number) {
  const at = frame(p, lat)(0, 0);
  const site = road.survey(at.x, at.z);
  if (site.gap < Math.max(9.5, Math.abs(lat) - 0.1) || site.tunnel || p.tunnel || road.inYard(p.s, lat)) return;
  return site.y - p.y;
}

function utility(road: Road, s: number) {
  const p = road.at(s);
  const lat = 10.38 + noise1(s / 36, 28) * 0.32;
  const floor = ground(road, p, lat);
  if (floor === undefined || road.at(s - 9).tunnel || road.at(s + 9).tunnel) return;
  // 기둥마다 키가 조금 다르고, 언 땅에 들려 저마다 1~2도씩 기울어요. 열에 하나는 눈에 띄게 기울어요.
  const pick = (k: number) => hash(s, k, 12) - 0.5, loose = hash(s, 6, 12) < 0.1 ? 3.2 : 1;
  const top = Math.max(8.46, floor + 9.3) + 0.28 * noise1(s / 45, 315) + 0.8 * pick(1), base = floor - top;
  const side = (pick(2) + pick(3)) * 0.045 * loose, along = (pick(4) + pick(5)) * 0.03 * loose, f = frame(p, lat, top);
  const leant: Frame = (x, y, z = 0) => f(x + (y - base) * side, y - x * side - z * along, z + (y - base) * along);
  // 완금은 기둥에 볼트로 물려 있어서 조금씩 돌아가 있어요.
  const yaw = pick(7) * 0.16, roll = pick(8) * 0.05;
  const arm: Frame = (x, y, z = 0) => leant(x - z * yaw, y + x * roll, z + x * yaw);
  return { f: leant, arm, base };
}

const up = new V(0, 1, 0);

function poles(parts: Parts, road: Road, s: number) {
  const pole = utility(road, s);
  if (!pole) return;
  const { f, arm, base } = pole, m = parts.metal;
  const next = utility(road, s + 32);
  // 한 번에 심은 기둥은 몇 개가 잇달아 같아요.
  const wood = noise1(s / 210, 46) < -0.3;
  m.rod(f(0, base - 1.36), f(0, 0.49), 0.193, wood ? 0x68503d : 0x978f7d, 9, 0.098, true);
  mound(parts.snow, f, 0, 0.497, 0, 0.129, 0.086, 0.124);
  m.box(arm, iron, 0, 0, 0, 2.62, 0.113, 0.135);
  m.box(arm, 0x706a60, 0.36, -1.48, 0, 1.04, 0.083, 0.124);
  for (const side of sides) m.rod(f(0, -0.91), arm(side * 0.897, -0.038), 0.031, iron, 5);
  brace(parts, road, s, pole);
  for (const y of [-0.87, -1.55, -1.65, -2.24]) m.rod(f(0, y), f(0, y + 0.09), 0.14, 0x393430, 7);
  for (const [x, y, sag] of [[-1.11, 0.292, 1.026], [-0.28, 0.292, 1.14], [1.105, 0.292, 1.08], [0.72, -1.294, 1.45], [0.092, -2.185, 1.32]]) {
    m.rod(arm(x, y - 0.25), arm(x, y + 0.046), 0.045, 0x5c6968, 6);
    for (let j = 0; j < 3; j++) m.rod(arm(x, y - j * 0.071), arm(x, y - j * 0.071 - 0.043), 0.048, 0x9fada6, 6, 0.091);
    if (!next) continue;
    // 위의 전선은 팽팽하고, 아래의 통신선은 칸마다 제멋대로 늘어지고 울퉁불퉁해요.
    const a = arm(x, y), b = next.arm(x, y), isCable = y < -1, radius = y < -2 ? 0.026 : 0.015;
    const hang = sag * (isCable ? 0.55 + 0.85 * hash(s, Math.round(y * 9), 77) : (0.5 + 0.3 * hash(s, 9, 77)) * (0.88 + 0.24 * hash(s, Math.round(x * 9), 78)));
    let prev = a;
    for (let i = 1; i <= 10; i++) {
      const t = i / 10, point = a.clone().lerp(b, t);
      point.y -= 4 * t * (1 - t) * hang;
      if (isCable && i < 10) point.y += 0.05 * (hash(s + i, Math.round(y * 9), 79) - 0.5);
      const a1 = prev.clone(), b1 = point.clone(), a2 = prev.clone(), b2 = point.clone();
      a1.y -= radius; b1.y -= radius;
      a2.y += radius; b2.y += radius;
      m.quad(a1, b1, b2, a2, 0x25252a);
      const right = point.clone().sub(prev).cross(up).normalize().multiplyScalar(radius);
      m.quad(prev.clone().sub(right), point.clone().sub(right), point.clone().add(right), prev.clone().add(right), 0x25252a);
      // 바람에 털리고 남은 눈
      if (isCable && hash(s + i, Math.round(y * 9), 80) < 0.55) {
        const lift = (p: typeof point, up: number) => p.clone().setY(p.y + up);
        parts.snow.quad(lift(prev, radius * 0.4), lift(point, radius * 0.4), lift(point, radius * 2.5), lift(prev, radius * 2.5), frost);
      }
      prev = point;
    }
  }
  if ((s - 8) % 160 !== 32) return;
  m.box(f, iron, -0.358, -2.77, 0, 1.11, 0.121, 0.238);
  m.rod(f(-0.524, -2.705), f(-0.524, -1.55), 0.341, 0x7a8482, 12, 0.341, true);
  for (const y of [-2.671, -2.428, -1.762, -1.613]) m.rod(f(-0.524, y), f(-0.524, y + 0.06), 0.368, iron, 12);
  mound(parts.snow, f, -0.524, -1.529, 0, 0.387, 0.102, 0.376);
  for (const x of [-0.702, -0.379]) {
    m.rod(f(x, -1.57), f(x, -1.196), 0.068, 0x604736, 7);
    m.rod(f(x, -1.193), f(x * 1.16, -0.22), 0.022, rubber, 4);
  }
}

/** 기둥이 넘어가지 않게 바깥에서 당기는 쇠줄. 아래쪽은 눈에 띄라고 노란 덮개를 씌워요. */
function brace({ metal }: Parts, road: Road, s: number, { f, base }: NonNullable<ReturnType<typeof utility>>) {
  if (hash(s, 10, 12) > 0.3) return;
  const reach = 3.1, p = road.at(s), here = ground(road, p, 10.38), there = ground(road, p, 10.38 + reach);
  if (here === undefined || there === undefined || Math.abs(there - here) > 1.6) return;
  const from = f(0, -1.1), to = f(reach, base + there - here - 0.2), at = (t: number) => from.clone().lerp(to, t);
  metal.rod(from, to, 0.012, iron, 4);
  metal.rod(at(0.72), at(0.97), 0.034, 0xd8a820, 6);
}

function grit(parts: Parts, f: Frame) {
  const { metal, sign, snow } = parts;
  const yellow = 0xf7b02a;
  metal.box(f, iron, 0, -0.141, 0, 1.35, 0.638, 0.634);
  metal.box(f, yellow, 0, 0.574, 0, 1.58, 0.846, 0.753);
  metal.box(f, 0x604829, 0, 0.916, 0, 1.641, 0.062, 0.82);
  const lid: Frame = (x, y, z = 0) => f(x, y - 0.14 * z, z);
  metal.box(lid, 0xfbc540, 0, 1, 0, 1.683, 0.113, 0.89);
  for (const side of sides) {
    metal.box(f, 0xd88a14, side * 0.706, 0.532, 0.38, 0.079, 0.757, 0.053);
    metal.box(f, iron, side * 0.532, 0.876, 0.416, 0.068, 0.158, 0.033);
    metal.box(f, steel, side * 0.532, 0.893, 0.442, 0.081, 0.031, 0.035);
  }
  sign.quad(f(-0.482, 0.345, 0.39), f(0.482, 0.345, 0.39), f(0.482, 0.748, 0.39), f(-0.482, 0.748, 0.39), 0xd2c894, 0.503, 0.003, 0.244, 0.494);
  mound(snow, lid, -0.043, 1.082, 0, 0.894, 0.193, 0.492, frost, 11);
  mound(snow, f, -0.511, 0.119, 0.348, 0.765, 0.289, 0.55);
}

function culvert(parts: Parts, f: Frame) {
  const { concrete, metal, snow } = parts;
  concrete.box(f, 0xb6b6ac, 0, 0.19, 0, 2.524, 1.54, 0.73);
  concrete.box(f, 0xd2cec3, 0, 0.971, 0, 2.668, 0.16, 0.825);
  for (const side of sides) {
    concrete.box(f, 0xbab7b1, side * 1.177, 0.097, 0.614, 0.249, 1.096, 1.09);
    mound(snow, f, side * 1.177, 0.645, 0.645, 0.178, 0.144, 0.596);
  }
  metal.rod(f(0, 0.274, 0.372), f(0, 0.274, 0.62), 0.582, 0x969790, 16, 0.555);
  metal.rod(f(0, 0.274, 0.62), f(0, 0.274, 0.624), 0.555, 0xcccabe, 16, 0.449);
  metal.rod(f(0, 0.274, 0.624), f(0, 0.274, 0.37), 0.449, 0x35322e, 16, 0.441);
  metal.disc(f(0, 0.274, 0.374), f(0, 0.274, 1), 0.45, 0x0e151a, 16);
  for (let j = -2; j <= 2; j++) metal.rod(f(0.16 * j, -0.19, 0.457), f(0.16 * j, 0.735, 0.457), 0.016, iron, 5);
  mound(snow, f, 0.047, 1.058, 0, 1.355, 0.22, 0.474, frost, 12);
}

function wallSpan(road: Road, s: number) {
  const p = road.at(s), q = road.at(s + 4);
  if (Math.abs(p.slope) < 0.44 || p.tunnel || q.tunnel || noise1((s + 27) / 78, 7) < -0.49) return;
  const side = Math.sign(p.slope) as Side, lat = 9.69 * side;
  const a = ground(road, p, lat), b = ground(road, q, lat);
  if (a === undefined || b === undefined) return;
  return { l: frame(p, lat, a), r: frame(q, lat, b), side, s };
}

function retaining(parts: Parts, span: NonNullable<ReturnType<typeof wallSpan>>, hasNext: boolean) {
  const { l, r, side, s } = span;
  const high = 1.7 + 0.46 * noise1(s / 48, 721), next = 1.7 + 0.46 * noise1((s + 4) / 48, 721);
  const { concrete, metal, snow } = parts;
  const dx = side * 0.31;
  concrete.quad(l(0, -1.32), r(0, -1.32), r(dx, next), l(dx, high), 0xd3d2ce, 0, 0, 1, 0.78);
  concrete.quad(l(dx, high), r(dx, next), r(side * 2, next - 0.48), l(side * 2, high - 0.48), 0xa7a798);
  for (const [f, h] of [[l, high], [r, next]] as const) {
    concrete.quad(f(0, -1.32), f(dx, h), f(side * 2, h - 0.48), f(side * 2, -1.32), 0xa4a298);
  }
  concrete.quad(l(dx * 0.5, high - 0.136), r(dx * 0.5, next - 0.136), r(dx * 0.5, next + 0.037), l(dx * 0.5, high + 0.037), 0xc3bfb5);
  snow.quad(l(dx * 0.45, high + 0.037), r(dx * 0.45, next + 0.037), r(dx * 2, next + 0.181), l(dx * 2, high + 0.181), frost);
  snow.quad(l(dx * 2, high + 0.181), r(dx * 2, next + 0.181), r(side * 2, next - 0.42), l(side * 2, high - 0.42), 0xd5dde8);
  // 쌓인 눈이 밀어서 기둥마다 기울고, 줄은 그 사이에서 처져요. near와 far는 벽에서 h만큼 위의 기둥 자리예요.
  const post = (f: Frame, at: number, y: number) => {
    const lean = (hash(at, 2, 41) - 0.5) * 0.15 * (hash(at, 3, 41) < 0.14 ? 2.6 : 1), slip = (hash(at, 4, 41) - 0.5) * 0.08, sink = (hash(at, 5, 41) - 0.5) * 0.1;
    return (h: number) => f(dx * 0.86 + lean * h, y + h + sink * Math.min(1, h), slip * h);
  };
  const near = post(l, s, high), far = post(r, s + 4, next), cap = (h: number) => new V(0, h, 0);
  metal.rod(near(-0.257), near(1.63), 0.051, 0x565651, 6);
  snow.rod(near(1.61), near(1.61).add(cap(0.05 + 0.05 * hash(s, 6, 41))), 0.062, frost, 6, 0.03, true);
  if (!hasNext) {
    metal.rod(far(-0.257), far(1.63), 0.051, 0x565651, 6);
    metal.rod(near(0.07), far(1.5), 0.032, iron, 5);
  }
  const dip = (h: number, k: number) => near(h).lerp(far(h), 0.5).sub(cap(0.02 + 0.09 * hash(s, k, 42)));
  const low = dip(0.07, 0), high2 = dip(1.51, 3);
  parts.fence.quad(near(0.07), low, high2, near(1.51), 0xffffff, 0, 0, 4, 3);
  parts.fence.quad(low, far(0.07), far(1.51), high2, 0xffffff, 4, 0, 4, 3);
  for (const [k, h] of [0.39, 0.93, 1.51].entries()) {
    const middle = dip(h, k + 1);
    for (const [a, b, half] of [[near(h), middle, 0], [middle, far(h), 1]] as const) {
      metal.rod(a, b, 0.025, iron, 4);
      if (k === 2 && hash(s, half, 43) < 0.7) snow.rod(a.clone().add(cap(0.032)), b.clone().add(cap(0.032)), 0.026, frost, 4);
    }
  }
  metal.disc(l(dx * 0.44, 0.27, -0.38), l(-side, 0.27, -0.38), 0.066, rubber, 7);
}

export function verge(parts: Parts, road: Road, from: number, to: number) {
  let span = wallSpan(road, from);
  for (let s = from; s < to; s += 4) {
    const next = wallSpan(road, s + 4);
    if (span) retaining(parts, span, next?.side === span.side);
    span = next;
    if ((s - 8) % 32 === 0) poles(parts, road, s);
    if ((s - 28) % 40 !== 0) continue;
    const p = road.at(s), side = Math.sign(p.slope) || 1;
    if (Math.abs(p.slope) < 0.177) {
      const lat = side * 10.27, floor = ground(road, p, lat);
      if (floor !== undefined) grit(parts, frame(p, lat, floor, p.psi + side * 0.78));
    } else if (Math.abs(p.slope) < 0.421 && hash(s, 81, 23) > 0.47) {
      const lat = side * 10.75, floor = ground(road, p, lat);
      if (floor !== undefined) culvert(parts, frame(p, lat, floor, p.psi + side * 1.52));
    }
  }
}

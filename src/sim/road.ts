import { acrossOf, buildLand, easeOf, landIndex, ridgeOf, slopeAt, type Land, type LandKind } from './land.ts';
import { clamp, createRng, lerp, noise1, noise2, smoothstep, type Rng } from './random.ts';

// 좌표: y가 위, 길은 -z 쪽으로 나아가요. psi는 위에서 볼 때 시계 방향(오른쪽 굽음)이 +예요.
// psi를 ±78° 안에 묶어 두면 z가 늘 줄어들어요. 그래서 길이 스스로를 가로지르지 않고,
// 땅 높이를 구할 때 가까운 표본을 z로 바로 찾을 수 있어요.

export const STEP = 2;
export const RAIL_LAT = 4.75;
/** 난간의 첫머리는 바깥으로 벌어져 있어서, 살짝 벗어난 차를 길로 돌려보내요(m). */
const FLARE = { wide: 1.5, long: 12 } as const;
export const TUNNEL_WALL = 4.9;
export const START = -80;
/** 출발 간판이 선 자리(m) */
export const GATE = 12;
export const LAMP_GAP = 32;
/** 가로등 기둥이 길 가운데에서 떨어진 거리. 나무만큼 물러서야 미끄러진 차가 돌아올 틈이 있어요. */
export const POLE_LAT = 7.6;
/** 길가 반사 봉의 간격과, 길 가운데에서 떨어진 거리 */
export const POST_GAP = 16, POST_LAT = 5.15;
export const TUNNEL_LAMP_GAP = 12;
const MAX_PSI = (78 * Math.PI) / 180;

export type Side = -1 | 1;
/** 0은 헤어핀, 1(아주 급함)부터 6(거의 직선)까지 */
export type Grade = 0 | 1 | 2 | 3 | 4 | 5 | 6;
export type Note =
  | { kind: 'corner'; s: number; end: number; side: Side; grade: Grade; isLong: boolean }
  | { kind: 'ice'; s: number; end: number }
  | { kind: 'tunnel'; s: number; end: number };

export interface Sample {
  s: number; x: number; y: number; z: number; psi: number;
  /** 곡률(1/m), 오른쪽이 + */
  k: number;
  bank: number;
  /** 산비탈 기울기. +면 오른쪽이 높아요. */
  slope: number;
  ice: number;
  tunnel: number;
  isLit: boolean;
  rail: Side | 0;
  /** 이 난간이 시작된 자리(m). 터널 벽에 이어져서 드러난 끝이 없으면 -Infinity */
  railFrom: number;
  /** 자작나무 비율 0..1 */
  birch: number;
  /** 둘레의 땅과, 그 땅다운 정도 0..1. 0이면 숲이 있는 산비탈이에요. */
  land: Land;
  ease: number;
  /** 호수에서만: 끝의 둔덕이 솟는 정도 0..1, 길 가장자리에서 건너편 물가까지의 거리(m) */
  ridge: number;
  across: number;
}

export interface Spot { s: number; lat: number; index: number }

export const GRADE_RADIUS: Record<Grade, number> = { 0: 14, 1: 21, 2: 31, 3: 46, 4: 68, 5: 100, 6: 155 };

/** 땅마다 평평한 정도와, 그 땅이 평평해지기까지 비탈이 이어지는 거리(m). 길 바로 옆의 비탈은 어디서나 같아서, 미끄러진 차를 똑같이 돌려보내요. */
const LEVEL = { forest: 0, field: 1, lake: 0, village: 0.9 }, TERRACE = 3.4;

/** 길 가운데에서 lat만큼 떨어진 땅이 길보다 높은 정도(m) */
const lateralRise = (lat: number, { y, slope, land, ease, across }: Sample) => {
  const out = Math.max(0, Math.abs(lat) - 5), signed = Math.sign(lat) * slope;
  const run = lerp(34 * Math.tanh(out / 34), TERRACE * Math.tanh(out / TERRACE) + 4 * Math.tanh(out / 34), ease * LEVEL[land.kind]);
  const rise = signed * run * (signed > 0 ? 1.25 : 1);
  if (land.kind !== 'lake' || Math.sign(lat) !== land.side) return rise;
  // 호수 쪽은 얼음 밑까지 내려갔다가 건너편 산으로 올라가요. 얼음은 화면에서 따로 덮어요(terrain.ts).
  const over = Math.max(0, out - across), bed = -1.4 + 4 * smoothstep(-5, 9, out - across) + 34 * Math.tanh(over / 75);
  return lerp(rise, land.level + bed - y, ease * smoothstep(4, 22, out));
};

/** 길 가운데에서 lat만큼 떨어진 곳의 단면 높이(눈둑 포함) */
export function crossSection(lat: number, p: Sample): number {
  const a = Math.abs(lat);
  const open = 1 - p.tunnel;
  const rut = -0.035 * Math.exp(-(((a - 0.85) / 0.33) ** 2)) * open;
  const size = 0.42 + 0.2 * noise1(p.s / 5 + (lat > 0 ? 400 : 0), 77);
  const berm = size * Math.exp(-(((a - 5.15) / 0.62) ** 2)) * open;
  return -lat * p.bank * smoothstep(8, 4, a) - 0.012 * a + rut + berm;
}

/** from에서 시작된 난간이 s에서 길 가운데로부터 떨어진 거리(m)와, 길에 견주어 기운 정도 */
export function railAt(s: number, from: number): { lat: number; lean: number } {
  const open = clamp(1 - (s - from) / FLARE.long, 0, 1);
  return { lat: RAIL_LAT + FLARE.wide * open * open, lean: (-2 * FLARE.wide * open) / FLARE.long };
}

/** 터널을 덮은 산이 문에서 안쪽으로 이어지는 길이(m). 그 뒤는 산마루에 가려 안 보여요. */
export const COVER = 48;
/** 덮은 산의 반쪽 너비(m) */
export const COVER_HALF = 30;

/** 터널 위를 덮은 산의 높이. 땅은 높이가 하나뿐인 격자라 길과 그 위의 산을 같이 못 담아요. lat은 길 가운데에서 떨어진 거리예요. 덮은 산이 없는 곳이면 -Infinity예요. */
export function coverHeight(road: Road, s: number, lat: number): number {
  const note = road.notes.find((n) => n.kind === 'tunnel' && n.s <= s && s <= n.end);
  const inside = note ? Math.min(s - note.s, note.end - s) : Infinity, a = Math.abs(lat);
  if (inside > COVER || a > COVER_HALF) return -Infinity;
  const p = road.at(s);
  // 문 위에서는 갓돌 바로 아래에서 시작하고, 옆은 산비탈 속으로 파묻혀요.
  const lumps = noise2(s / 13, lat / 11, road.seed + 3) * 2.2 + noise2(s / 4, lat / 4, road.seed + 4) * 0.4;
  return p.y + 9.4 + smoothstep(0, 30, inside) * (12 + lumps) + smoothstep(0, 5, inside) * lumps * 0.2 - Math.max(0, a - 12) ** 1.35 * 0.55;
}

/** 정상 휴게소의 빈터: 산비탈을 깎아 길 높이로 고른 곳. 길 가운데에서 wall(m)부터는 건물이 서 있어요. 결승선(3000 m) 앞의 땅은 기록과 자취가 달라지지 않게 건드리지 않아요. */
export const YARD = { from: 3012, to: 3090, long: 34, blend: 8, near: 6, deep: 23, back: 34, wall: 13 } as const;
export interface Yard { from: number; to: number; side: Side }

/** 가로등은 난간 맞은편에 서요. */
export const lampSide = (p: Sample): Side => (p.rail ? (-p.rail as Side) : 1);

export class Road {
  readonly seed: number;
  readonly samples: Sample[] = [];
  readonly notes: Note[] = [];
  /** 표본마다 길 방향의 코사인과 사인. 땅 높이를 셈할 때 수십만 번 쓰여서 미리 구해 둬요. */
  private readonly cos: number[] = [];
  private readonly sin: number[] = [];
  private readonly rng: Rng;
  private x = 0;
  private y = 0;
  private z = 0;
  private psi = 0;
  private lastSide: Side = 1;
  private untilTunnel: number;
  private tunnelFrom = Infinity;
  private tunnelTo = -1000;
  private land: Land | null = null;
  private past: LandKind[] = [];
  private landIndex = NaN;
  private found: Yard | null | undefined;

  constructor(seed: number) {
    this.seed = seed;
    this.rng = createRng(seed);
    this.untilTunnel = 650 + this.rng() * 450;
    this.z = -START;
    this.emit(() => 0, -START + 70);
  }

  get end(): number { return this.samples[this.samples.length - 1].s; }

  /** s까지, 그리고 z까지 길을 이어요. */
  extend(s: number, z = Infinity): void {
    while (this.end < s || this.samples[this.samples.length - 1].z > z) this.addPiece();
  }

  at(s: number): Sample {
    const f = clamp((s - START) / STEP, 0, this.samples.length - 1.001);
    const i = Math.floor(f), t = f - i;
    const a = this.samples[i], b = this.samples[i + 1];
    return {
      s, x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t), z: lerp(a.z, b.z, t), psi: lerp(a.psi, b.psi, t),
      k: lerp(a.k, b.k, t), bank: lerp(a.bank, b.bank, t), slope: lerp(a.slope, b.slope, t),
      ice: lerp(a.ice, b.ice, t), tunnel: lerp(a.tunnel, b.tunnel, t),
      isLit: a.isLit, rail: a.rail, railFrom: a.railFrom, birch: a.birch, land: a.land, ease: lerp(a.ease, b.ease, t), ridge: lerp(a.ridge, b.ridge, t), across: lerp(a.across, b.across, t),
    };
  }

  /** 정상 휴게소의 빈터. 터널이나 급한 굽이뿐이라 자리가 없는 길이면 null이에요. */
  get yard(): Yard | null {
    if (this.found !== undefined) return this.found;
    this.extend(YARD.to + 80);
    // 굽은 길이 빈터를 가로지르면, 빈터 안쪽에서 가장 가까운 길이 옆의 길이 아니에요.
    const isClear = (p: Sample, side: Side) => {
      const x = p.x + Math.cos(p.psi) * YARD.deep * side, z = p.z + Math.sin(p.psi) * YARD.deep * side;
      return this.samples.every((q) => Math.abs(q.s - p.s) > 120 || Math.hypot(q.x - x, q.z - z) > YARD.deep - 1.5);
    };
    for (let from: number = YARD.from; from + YARD.long <= YARD.to; from += STEP) {
      const to = from + YARD.long, near = this.samples.filter((p) => p.s >= from - YARD.blend && p.s <= to + YARD.blend);
      // 되도록 산 쪽을 깎아요.
      const up: Side = near[near.length >> 1].slope < 0 ? -1 : 1;
      const side = ([up, -up] as Side[]).find((side) => near.every((p) => !p.tunnel && p.rail !== side && isClear(p, side)));
      if (side) return this.found = { from, to, side };
    }
    return this.found = null;
  }

  /** 빈터로 드나드는 자리인지. 차가 지나는 곳이라 길가에 봉이나 표지를 세우지 않아요. */
  isMouth(s: number, side: number): boolean {
    if (s < YARD.from || s > YARD.to || !this.yard) return false;
    return side === this.yard.side && s >= this.yard.from && s <= this.yard.to;
  }

  /** 길을 따라 s, 길 가운데에서 lat만큼 떨어진 곳이 빈터인 정도 0..1 */
  inYard(s: number, lat: number): number {
    if (s < YARD.from - YARD.blend || s > YARD.to + YARD.blend || !this.yard) return 0;
    const { from, to, side } = this.yard, out = lat * side;
    return smoothstep(from - YARD.blend, from, s) * smoothstep(to + YARD.blend, to, s) * smoothstep(YARD.near - 1, YARD.near, out) * smoothstep(YARD.back, YARD.deep, out);
  }

  /** hint 표본 근처에서 (x, z)에 가장 가까운 길 위의 자리 */
  locate(x: number, z: number, hint: number): Spot {
    let best = 0, bestD = Infinity;
    const lo = Math.max(0, hint - 12), hi = Math.min(this.samples.length - 1, hint + 12);
    for (let i = lo; i <= hi; i++) {
      const p = this.samples[i];
      const d = (p.x - x) ** 2 + (p.z - z) ** 2;
      if (d < bestD) { bestD = d; best = i; }
    }
    const p = this.samples[best];
    const dx = x - p.x, dz = z - p.z;
    const along = dx * Math.sin(p.psi) - dz * Math.cos(p.psi);
    const across = dx * Math.cos(p.psi) + dz * Math.sin(p.psi);
    // 굽은 길에서는 안쪽이 짧아요.
    const s = p.s + clamp(along / Math.max(0.3, 1 - across * p.k), -STEP, STEP);
    const q = this.at(s);
    return { s, index: best, lat: (x - q.x) * Math.cos(q.psi) + (z - q.z) * Math.sin(q.psi) };
  }

  /** z를 지난 첫 표본의 차례. 길은 늘 -z 쪽으로 나아가서, 오래 달려 길이 길어져도 금방 찾아요. */
  firstBelow(z: number): number {
    let lo = 0, hi = this.samples.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (this.samples[mid].z > z) lo = mid + 1; else hi = mid;
    }
    return lo;
  }

  /** 길 바깥 산비탈이나 호수 얼음의 높이. 가까운 표본들이 저마다 예측한 높이를 거리로 섞어요. */
  hill(x: number, z: number): number { const { y, ice } = this.survey(x, z); return Math.max(y, ice); }

  /** 산비탈 높이, 길까지의 거리, 가장 가까운 길이 터널인 정도, 정상의 평평한 마당인 정도, 호수의 얼음 높이(호수가 아니면 -Infinity) */
  survey(x: number, z: number): { y: number; gap: number; tunnel: number; yard: number; ice: number } {
    const reach = 36;
    const list = this.samples;
    let sum = 0, total = 0, nearest = Infinity, tunnel = 0, by = 0, lean = 0, shore = 0, wet = 0, level = 0;
    for (let i = this.firstBelow(z + reach); i < list.length && list[i].z > z - reach; i += 2) {
      const p = list[i];
      const dx = x - p.x, dz = z - p.z;
      const d2 = dx * dx + dz * dz;
      const lat = dx * this.cos[i] + dz * this.sin[i];
      const edge = 1 - (dz / reach) ** 2, near = d2 + 1;
      const w = (edge * edge) / (near * near * near);
      const mound = p.tunnel > 0 ? p.tunnel * 13 * smoothstep(8.5, 12.5, Math.abs(lat)) : 0;
      sum += w * (p.y + lateralRise(lat, p) + mound);
      total += w;
      if (p.ridge && Math.sign(lat) === p.land.side) { shore += w * p.ridge; wet += w * p.ease; level = p.land.level; }
      if (d2 < nearest) { nearest = d2; tunnel = p.tunnel; by = i; lean = lat; }
    }
    if (total === 0) return { y: list[z > list[0].z ? 0 : list.length - 1].y, gap: Infinity, tunnel: 0, yard: 0, ice: -Infinity };
    const gap = Math.sqrt(nearest);
    const rough = clamp((gap - 5) / 12, 0, 1);
    const near = list[by], { land, ease } = near, open = land.kind === 'field' ? ease : 0;
    // 고원은 잔 굴곡 대신 크고 완만하게 굽이쳐요.
    let y = sum / total + rough * (noise2(x / 13, z / 13, this.seed) * 1.5 * (1 - 0.7 * open) + noise2(x / 4, z / 4, this.seed + 1) * 0.35)
      + open * smoothstep(10, 40, gap) * noise2(x / 47, z / 47, this.seed + 2) * 4;
    // 호수의 양 끝은 둔덕으로 막혀요. 표본을 섞은 높이로는 낮은 데가 남아서 얼음이 칼로 자른 듯 끊겨요.
    if (shore) y = lerp(y, Math.max(y, level + 1.3), smoothstep(0.1, 0.5, shore / total) * (1 - smoothstep(0.05, 0.6, wet / total)) * smoothstep(7, 15, gap));
    const along = near.s + (x - near.x) * this.sin[by] - (z - near.z) * this.cos[by], flat = this.inYard(along, lean);
    return { y: flat ? lerp(y, this.at(along).y - 0.08, flat) : y, gap, tunnel, yard: flat, ice: shore / total > 0.5 ? level : -Infinity };
  }

  /** 차가 밟는 높이. 화면의 길 메시도 같은 함수를 써요. */
  height(x: number, z: number, spot: Spot): number {
    const p = this.at(spot.s);
    const a = Math.abs(spot.lat);
    const road = p.y + crossSection(spot.lat, p);
    if (a < 5.4 || p.tunnel > 0.5) return road;
    return lerp(road, this.hill(x, z), smoothstep(5.4, 7.6, a));
  }

  private addPiece(): void {
    const { rng } = this;
    const from = this.end;
    const hard = clamp(from / 2200, 0, 1);
    // 정상(3 km)을 지난 뒤로는 갈수록 굽이가 급해지고 쉴 곳이 줄고 빙판이 잦아져요.
    const late = smoothstep(3000, 7000, from);

    if (from > this.untilTunnel) {
      this.untilTunnel = from + 1000 + rng() * 900;
      this.addTunnel();
      return;
    }

    const weights = [0.09 * hard + 0.09 * late, 0.12 * hard + 0.1 * late, 0.1 + 0.1 * hard, 0.2, 0.24, 0.2 - 0.08 * hard, 0.16 - 0.1 * hard];
    let pick = rng() * weights.reduce((a, b) => a + b);
    let grade = 6 as Grade;
    for (let g = 0; g < 7; g++) if ((pick -= weights[g]) < 0) { grade = g as Grade; break; }

    let side: Side = rng() < 0.72 ? (-this.lastSide as Side) : this.lastSide;
    let angle = grade === 0 ? 2 + rng() * 0.6 : 0.35 + rng() * (grade < 3 ? 1.1 : 0.85);
    const room = (dir: Side) => MAX_PSI - dir * this.psi;
    if (room(side) < 0.35) side = -side as Side;
    if (grade === 0 && room(side) < 1.9) {
      // 헤어핀을 돌 각도가 모자라면 반대쪽을 보고, 그래도 모자라면 급커브로 낮춰요.
      if (room(-side as Side) >= 1.9) side = -side as Side; else grade = 1;
    }
    angle = Math.min(angle, room(side));
    this.addCorner(side, grade, angle);

    const isLinked = rng() < 0.25 + 0.15 * hard + 0.15 * late;
    const length = isLinked ? 8 + rng() * 14 : 35 + rng() * (110 - 40 * hard - 20 * late);
    const icy = from > 450 && length > 45 - 8 * late && rng() < 0.3 + 0.35 * late;
    const start = this.end;
    this.emit(() => 0, length);
    if (icy) this.addIce(start + 8, Math.min(length - 12, 26 + rng() * 20));
  }

  private addCorner(side: Side, grade: Grade, angle: number): void {
    const k = 1 / GRADE_RADIUS[grade];
    const ramp = Math.min(GRADE_RADIUS[grade] * 0.45, 18, angle / k);
    const hold = Math.max(0, angle / k - ramp);
    const total = ramp * 2 + hold;
    const s = this.end;
    this.notes.push({ kind: 'corner', s, end: s + total, side, grade, isLong: grade > 0 && total > 78 });
    this.emit((d) => side * k * clamp(Math.min(d, total - d) / ramp, 0, 1), total);
    this.lastSide = side;
  }

  private addTunnel(): void {
    const s = this.end + 6;
    const length = 150 + this.rng() * 130;
    this.tunnelFrom = s;
    this.tunnelTo = s + length;
    this.notes.push({ kind: 'tunnel', s, end: s + length });
    const side: Side = this.psi > 0 ? -1 : 1;
    const angle = Math.min(0.5 + this.rng() * 0.3, Math.abs(this.psi) + 0.4);
    this.emit(() => 0, 40);
    this.addCorner(side, 5, angle);
    this.emit(() => 0, Math.max(20, s + length - this.end + 30));
  }

  private addIce(from: number, length: number): void {
    this.notes.push({ kind: 'ice', s: from, end: from + length });
    for (const p of this.samples) {
      if (p.s < from - 4 || p.s > from + length + 4) continue;
      p.ice = smoothstep(from - 4, from + 4, p.s) * (1 - smoothstep(from + length - 4, from + length + 4, p.s));
    }
  }

  /** s에서 길이 오르는 정도 */
  private gradeAt(s: number): number {
    return (0.02 + 0.05 * noise1(s / 150, this.seed + 2) + 0.028 * noise1(s / 38, this.seed + 3)) * smoothstep(20, 120, s);
  }

  /** 지금 만드는 자리 from에서 아직 안 만든 자리 to까지 올라갔을 때의 높이 */
  private climb(from: number, to: number): number {
    let y = this.y;
    for (let s = from; s < to; s += STEP) y += this.gradeAt(s) * STEP;
    return y;
  }

  private emit(curvature: (d: number) => number, length: number): void {
    const count = Math.max(1, Math.round(length / STEP));
    for (let i = 0; i < count; i++) {
      const s = START + this.samples.length * STEP;
      const k = curvature(i * STEP);
      const { seed } = this;
      const slope = slopeAt(seed, s), n = landIndex(s);
      if (n !== this.landIndex) {
        if (n % 4 === 0) this.past = [];
        this.landIndex = n;
        this.land = buildLand(seed, n, { heightAt: (at) => this.climb(s, at), open: [this.tunnelTo + 60, this.untilTunnel - 50], past: this.past });
        this.past.push(this.land.kind);
      }
      const land = this.land!;
      // 터널은 산을 뚫으니 그 앞뒤는 늘 산비탈이에요.
      const ease = easeOf(land, s) * smoothstep(this.untilTunnel, this.untilTunnel - 50, s) * smoothstep(this.tunnelTo + 10, this.tunnelTo + 60, s);
      const tunnel = s >= this.tunnelFrom && s <= this.tunnelTo ? 1 : 0;
      // 가로등은 거의 이어지고, 이따금 200 m쯤 끊겨서 전조등만 남아요.
      const isLit = !tunnel && s > -60 && (s < 90 || noise1(s / 90, seed + 5) > -0.3);
      const last = this.samples.at(-1);
      const rail = tunnel || Math.abs(slope) < 0.22 ? 0 : slope > 0 ? -1 : 1;
      this.samples.push({
        s, k, tunnel, isLit, ice: 0, land, ease, ridge: ridgeOf(land, s), across: land.kind === 'lake' ? acrossOf(seed, s) : 0,
        slope,
        x: this.x, y: this.y, z: this.z, psi: this.psi,
        bank: clamp(k * 1.4, -0.055, 0.055) * (1 - tunnel),
        rail,
        // 충돌은 가장 가까운 표본으로 봐서, 난간은 첫 표본의 반 걸음 앞에서 시작돼요.
        railFrom: last && last.rail === rail ? last.railFrom : last?.tunnel ? -Infinity : s - STEP / 2,
        birch: smoothstep(-0.05, 0.3, noise1(s / 260, seed + 6)),
      });
      this.cos.push(Math.cos(this.psi));
      this.sin.push(Math.sin(this.psi));
      const mid = this.psi + (k * STEP) / 2;
      this.x += Math.sin(mid) * STEP;
      this.z -= Math.cos(mid) * STEP;
      this.y += this.gradeAt(s) * STEP;
      this.psi += k * STEP;
    }
  }
}

/** 멈춘 차를 세워 두는 자리: 길 가운데에서 떨어진 거리(m). 반사 봉 바깥이라 달리는 자리를 막지 않아요. */
const REST_LAT = 6.15;

/** 간 거리(m)에 차를 세울 자리. 터널 안이었으면 그 앞이에요. */
export function findRest(road: Road, distance: number): { s: number; lat: number } {
  road.extend(distance + 20);
  let s = distance;
  while (road.at(s - 6).tunnel > 0 || road.at(s).tunnel > 0 || road.at(s + 6).tunnel > 0) s -= 2;
  return { s, lat: -(road.at(s).rail || 1) * REST_LAT };
}

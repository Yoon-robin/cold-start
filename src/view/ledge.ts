import { clamp, createRng, noise1, smoothstep } from '../sim/random.ts';
import { START, STEP, type Road, type Sample } from '../sim/road.ts';
import type { Tape } from '../sim/stage.ts';
import { frame, type Batch } from './fixtures.ts';

/** 관중이 비탈을 밟아 다진 눈 계단: 첫 칸의 앞 끝(길 가운데에서, m), 한 칸의 너비(m), 산비탈의 칸 수 */
const FROM = 6.22, DEEP = 0.82, COUNT = 4;
/** 난간 뒤는 길보다 낮아서, 길에서 치워 넘긴 눈 위에 올라서야 길이 보여요. 길보다 이만큼 낮아요(m). */
const PILE = 0.04;
/** uv.y가 이보다 작으면 사람이 밟아 다진 눈이에요(snow.ts). */
const TROD = -10;
/** 테이프 양 끝을 지나 비탈로 스며드는 데까지(m) */
const END = 1.2;

/** k번째 칸의 앞 끝(길 가운데에서, m). 사람들이 밟는 대로 무너져서 자로 그은 듯하지 않고 굽이쳐요. 사람도 이 끝을 따라 서요. */
const frontAt = (s: number, k: number) => FROM + DEEP * k + 0.04 + 0.26 * noise1(s / 2.3, 300) + 0.07 * noise1(s / 1.05, 310 + k);

/** 길 옆 lat(m)의 땅 높이 */
function groundAt(road: Road, p: Sample, s: number, lat: number): number {
  return road.height(p.x + Math.cos(p.psi) * lat, p.z + Math.sin(p.psi) * lat, { s, lat, index: Math.round((s - START) / STEP) });
}

/** k번째 칸의 높이. 칸 너비 안에서 가장 높은 땅에 맞춰요. 더 낮으면 칸 위로 비탈의 바위가 비쳐요. */
function treadAt(road: Road, s: number, side: number, k: number): number {
  const p = road.at(s), front = frontAt(s, k);
  const y = Math.max(...[0.3, 0.62, 0.95].map((t) => groundAt(road, p, s, side * (front + t * DEEP))));
  return p.rail === side ? Math.max(y, p.y - PILE) : y;
}

/** 계단이 양 끝에서 비탈로 스며들며 낮아지는 만큼(m) */
const sagAt = ({ from, to }: Tape, s: number) => 0.7 * (1 - smoothstep(0, END, Math.min(s - from, to - s) + END));

/** 눈 겉의 울퉁불퉁함 -1.7..1.7 */
const lumpAt = (s: number, seed: number) => noise1(s / 0.62, seed + 40) + 0.7 * noise1(s / 0.31, seed + 90);

/** k번째 칸에서 사람이 디디는 두 줄: 앞 끝에서의 거리, 밟혀 꺼진 깊이, 결의 씨앗. y는 그 칸의 높이(treadAt) */
const SOLES = [[0.34, 0.03, 6.8], [0.56, 0.01, 11.2]] as const;
const soleAt = (road: Road, p: Sample, s: number, side: number, k: number, y: number, [at, drop]: (typeof SOLES)[number]) => Math.max(y - drop, groundAt(road, p, s, side * (frontAt(s, k) + at)) + 0.07);
/** 신발이 다진 눈에 잠기는 깊이(m) */
const SINK = 0.07;

/** 길 옆 lat(m)에 선 사람이 딛는 자리. 칸 끝에 선 사람은 안쪽으로 조금 당겨요. y는 신발 바닥이라 눈보다 조금 낮아요. 평평한 눈밭이라 계단이 없으면 null */
export function stepAt(road: Road, tape: Tape, s: number, lat: number): { lat: number; y: number } | null {
  const side = Math.sign(lat), at = (Math.abs(lat) - FROM) / DEEP, k = Math.floor(at);
  if (!hasLedge(tape) || k < 0 || k >= COUNT) return null;
  const p = road.at(s), tread = treadAt(road, s, side, k), back = DEEP * (0.33 + 0.24 * (at - k));
  const [near, far] = SOLES.map((sole) => soleAt(road, p, s, side, k, tread, sole) + 0.03 * lumpAt(s, 11 * k + sole[2]));
  return { lat: side * (frontAt(s, k) + back), y: near + (far - near) * clamp((back - SOLES[0][0]) / (SOLES[1][0] - SOLES[0][0]), 0, 1) - sagAt(tape, s) - SINK };
}

/** 테이프를 멀리 친 눈밭은 평평해서 계단이 없어요. */
const hasLedge = ({ lat }: Tape) => Math.abs(lat) < 6;

/** side쪽 s(m)에서 관중이 밟아 다진 정도 0..1. 그 밑의 비탈에는 눈더미와 드러난 바위가 없어야 계단을 뚫고 나오지 않아요. */
export const trodden = (tapes: readonly Tape[], s: number, side: number) => tapes.reduce((most, t) => t.side === side && hasLedge(t) ? Math.max(most, smoothstep(2.4, 0.9, Math.max(t.from - s, s - t.to))) : most, 0);

/** 눈 계단의 from부터 to까지. 칸의 앞면은 군데군데 허물어져 누웠고, 발치에 떨어진 덩어리가 쌓였어요. 디딘 자리는 밟혀서 어두워요. */
export function ledges(b: Batch, road: Road, tape: Tape, from: number, to: number): void {
  if (!hasLedge(tape)) return;
  const { side } = tape, gap = 0.28, head = tape.from - END, tail = tape.to + END;
  if (from > tail || to < head) return;
  const first = Math.ceil(Math.max(from, head) / gap), last = Math.floor((Math.min(to, tail) + gap * 0.99) / gap);
  let before = -1;
  for (let i = first; i <= last; i++) {
    const s = i * gap, p = road.at(s), f = frame(p), start = b.size, count = p.rail === side ? 1 : COUNT;
    const low = sagAt(tape, s);
    /** 눈 위의 한 점. rough만큼 울퉁불퉁해요. uv는 길을 따라간 거리와 단면을 따라간 길이(-10부터 내려가요)라서, 가파른 앞면에서도 결이 늘어나지 않아요. */
    const point = (lat: number, y: number, light: number, seed: number, rough = 0.03) => {
      const lump = lumpAt(s, seed);
      if (b.size > start) along += Math.hypot(lat - edge.lat, y - edge.y);
      edge = { lat, y };
      b.vertex(f(side * (lat + 0.05 * noise1(s / 0.5, seed)), y - p.y - low + rough * lump, 0.1 * noise1(s / 0.4, seed + 130)), 0xffffff, s, TROD - along, light * (1 + 0.1 * lump));
    };
    let under = p.y - 0.5, along = 0, edge = { lat: 0, y: 0 };
    for (let k = 0; k < COUNT; k++) {
      const front = frontAt(s, k), y = k < count ? treadAt(road, s, side, k) : p.y - 3, rise = y - under;
      // 허물어진 데는 앞면이 누워요.
      const lean = 0.08 + 0.3 * smoothstep(-0.35, 0.55, noise1(s / 1.7, 330 + k)), seed = 11 * k;
      point(front - 0.02 - 0.56 * lean, under + (k ? 0.02 : -0.08), 0.62, seed, 0.03);
      point(front - 0.3 * lean, under + 0.36 * rise, 0.86, seed + 2, 0.07);
      point(front + 0.02, under + 0.8 * rise, 1.02, seed + 4, 0.06);
      point(front + 0.06 + 0.34 * lean, y + 0.01, 1.06, seed + 6);
      // 발자국이 모인 데는 눌려서 더 어두워요.
      const worn = 0.58 + 0.26 * clamp(noise1(s / 0.6, seed + 7) + 0.5, 0, 1);
      for (const sole of SOLES) point(front + sole[0], soleAt(road, p, s, side, k, y, sole), worn, seed + sole[2]);
      under = y;
    }
    point(frontAt(s, COUNT), under - 0.05, 0.9, 71);
    const wide = b.size - start;
    if (before >= 0) for (let j = 1; j < wide; j++) {
      const a = before + j, c = start + j;
      if (side > 0) b.join(a - 1, c - 1, c, a); else b.join(a - 1, a, c, c - 1);
    }
    before = start;
  }
  crumble(b, road, tape, Math.max(from, head + 1), Math.min(to, tail - 1));
}

/** 앞면에서 떨어져 칸의 발치에 쌓인 눈덩이 */
function crumble(b: Batch, road: Road, { side }: Tape, from: number, to: number): void {
  const rng = createRng(road.seed + Math.round(from * 7) + 5);
  for (let s = from + rng() * 0.3; s < to; s += 0.05 + rng() * 0.22) {
    const p = road.at(s), k = p.rail === side ? 0 : Math.floor(rng() ** 1.8 * COUNT);
    const r = 0.03 + 0.11 * rng() ** 2.5, lat = frontAt(s, k) - 0.06 - rng() * (k ? 0.24 : 0.42);
    const floor = (k ? treadAt(road, s, side, k - 1) : groundAt(road, p, s, side * lat)) - p.y;
    const f = frame(p, side * lat, floor), base = b.size, n = r < 0.06 ? 4 : 6, turn = rng() * 6.28, light = 0.84 + rng() * 0.3;
    for (let j = 0; j < n; j++) {
      const a = turn + j * 6.283 / n, d = r * (0.8 + rng() * 0.4), x = Math.cos(a) * d, z = Math.sin(a) * d * 1.2;
      b.vertex(f(x, -0.06, z), 0xffffff, s + x, TROD - z, 0.5);
      b.vertex(f(x * 0.72, r * (0.5 + rng() * 0.5), z * 0.72), 0xffffff, s + x * 0.5, TROD - z * 0.5, light * (0.75 + rng() * 0.3));
      const q = base + j * 2, m = base + (j + 1) % n * 2;
      b.join(q, q + 1, m + 1, m);
      b.triangle(q + 1, base + 2 * n, m + 1);
    }
    b.vertex(f(0, r * (0.9 + rng() * 0.3), 0), 0xffffff, s, TROD, light);
  }
}

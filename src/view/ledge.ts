import { clamp, noise1, smoothstep } from '../sim/random.ts';
import { START, STEP, type Road } from '../sim/road.ts';
import type { Tape } from '../sim/stage.ts';
import { frame, type Batch } from './fixtures.ts';

/** 관중이 비탈을 밟아 다진 눈 계단: 첫 칸의 앞 끝(길 가운데에서, m), 한 칸의 너비(m), 산비탈의 칸 수 */
const FROM = 6.22, DEEP = 0.82, COUNT = 4;
/** 난간 뒤는 길보다 낮아서, 길에서 치워 넘긴 눈 위에 올라서야 길이 보여요. 길보다 이만큼 낮아요(m). */
const PILE = 0.1;
/** 테이프 양 끝을 지나 비탈로 스며드는 데까지(m) */
const END = 1.2;

/** k번째 칸의 높이. 안쪽 끝의 땅에 맞춰요. 더 낮으면 칸 뒤쪽으로 비탈의 바위가 비쳐요. */
function treadAt(road: Road, s: number, side: number, k: number): number {
  const p = road.at(s), lat = side * (FROM + (k + 0.95) * DEEP);
  const y = road.height(p.x + Math.cos(p.psi) * lat, p.z + Math.sin(p.psi) * lat, { s, lat, index: Math.round((s - START) / STEP) });
  return p.rail === side ? Math.max(y, p.y - PILE) : y;
}

/** 길 옆 lat(m)에 선 사람이 딛는 자리. 칸 끝에 선 사람은 안쪽으로 조금 당겨요. 평평한 눈밭이라 계단이 없으면 null */
export function stepAt(road: Road, tape: Tape, s: number, lat: number): { lat: number; y: number } | null {
  const side = Math.sign(lat), at = (Math.abs(lat) - FROM) / DEEP, k = Math.floor(at);
  if (!hasLedge(tape) || k < 0 || k >= COUNT) return null;
  return { lat: side * (FROM + DEEP * (k + 0.34 + 0.4 * (at - k))), y: treadAt(road, s, side, k) };
}

/** 테이프를 멀리 친 눈밭은 평평해서 계단이 없어요. */
const hasLedge = ({ lat }: Tape) => Math.abs(lat) < 6;

/** 눈 계단의 from부터 to까지. 칸마다 앞 턱은 둥글고, 디딘 자리는 밟혀서 어두워요. */
export function ledges(b: Batch, road: Road, tape: Tape, from: number, to: number): void {
  if (!hasLedge(tape)) return;
  const { side } = tape, gap = 0.55, head = tape.from - END, tail = tape.to + END;
  if (from > tail || to < head) return;
  const first = Math.ceil(Math.max(from, head) / gap), last = Math.floor((Math.min(to, tail) + gap * 0.99) / gap);
  let before = -1;
  for (let i = first; i <= last; i++) {
    const s = i * gap, p = road.at(s), f = frame(p), start = b.size, count = p.rail === side ? 1 : COUNT;
    const low = 0.7 * (1 - smoothstep(0, 1.6, Math.min(s - head, tail - s)));
    const point = (lat: number, y: number, light: number, seed: number) => b.vertex(f(side * (lat + 0.09 * noise1(s / 0.9, seed)), y - p.y - low + 0.05 * noise1(s / 0.7, seed + 40)), 0xffffff, 0, 0, light);
    let under = p.y - 0.5;
    for (let k = 0; k < COUNT; k++) {
      const front = FROM + DEEP * k, y = k < count ? treadAt(road, s, side, k) : p.y - 3;
      point(front - 0.05, under - 0.08, 0.8, 11 * k);
      point(front + 0.04, y - 0.09, 1.05, 11 * k + 3);
      point(front + 0.17, y, 1, 11 * k + 5);
      // 발자국이 모인 데는 눌려서 더 어두워요.
      point(front + 0.5, y - 0.02, 0.6 + 0.2 * clamp(noise1(s / 0.6, 11 * k + 7) + 0.5, 0, 1), 11 * k + 7);
      under = y;
    }
    point(FROM + DEEP * COUNT, under - 0.05, 0.9, 71);
    const wide = b.size - start;
    if (before >= 0) for (let j = 1; j < wide; j++) {
      const a = before + j, c = start + j;
      if (side > 0) b.join(a - 1, c - 1, c, a); else b.join(a - 1, a, c, c - 1);
    }
    before = start;
  }
}

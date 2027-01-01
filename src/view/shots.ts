import type { Drive } from '../sim/drive.ts';
import { clamp, smoothstep } from '../sim/random.ts';
import { railAt, TUNNEL_WALL } from '../sim/road.ts';
import type { Tape } from '../sim/tape.ts';

/** 길가에 세워 둔 카메라. until(초)까지 이 자리에서 차를 따라 고개를 돌려요. */
export interface Shot { until: number; x: number; y: number; z: number }

/** 한 자리에서 이만큼(초)쯤 보여 줘요. 더 길면 빨리 다가와 박는 차가 처음에는 점처럼 멀어요. */
const HOLD = 3.1;
/** 차가 이보다 가까이(m) 오는 자리에는 세우지 않고, ROOMY보다 가까워지면 덜 골라요. 너무 가까우면 휴대폰의 좁은 빈자리에 차가 다 안 담겨요. */
const CLEAR = 2.8, ROOMY = 7;
const LATS = [4.2, -4.2, 6.4, -6.4, 3.2, -3.2], HEIGHTS = [1, 1.9, 3.1], WHENS = [0.15, 0.35, 0.55, 0.75, 0.95], LEADS = [0, 9, 18];
const CHECKS = 14;
/** 가드레일이 가리는 높이(m). 이보다 낮게 레일을 넘는 눈길은 막혀요. */
const RAIL_TOP = 1;

/** 카메라에서 차가 보이는지. 비탈, 눈둑, 가드레일, 굴의 벽만 봐요. */
export function canSee(drive: Drive, { x, y, z }: { x: number; y: number; z: number }): boolean {
  const { car, road, spot } = drive, top = drive.height(car.x, car.z) + 0.8;
  let wasOutside: boolean | undefined;
  for (let i = 0; i < 10; i++) {
    const t = i / 9, px = x + (car.x - x) * t, pz = z + (car.z - z) * t, at = road.locate(px, pz, spot.index);
    const { rail, railFrom } = road.at(at.s), up = y + (top - y) * t - road.height(px, pz, at);
    const isOutside = rail !== 0 && at.lat * rail > railAt(at.s, railFrom).lat;
    if (wasOutside !== undefined && isOutside !== wasOutside && up < RAIL_TOP) return false;
    wasOutside = isOutside;
    if (i === 0 || i === 9) continue;
    if (up < 0.1) return false;
    if (Math.abs(at.lat) > TUNNEL_WALL - 0.3 && (road.at(at.s - 3).tunnel > 0 || road.at(at.s + 3).tunnel > 0)) return false;
  }
  return true;
}

/** 이 자리에서 본 장면이 얼마나 볼만한지. 다가오는 차가 알맞게 가까이 보일수록 높아요. most를 넘지 못할 자리는 가려지는지 보지 않고 -1을 줘요. */
function rate(stills: readonly Drive[], shot: Omit<Shot, 'until'>, most: number): number {
  const views: number[] = [];
  for (const { car } of stills) {
    const dx = shot.x - car.x, dz = shot.z - car.z, far = Math.hypot(dx, dz);
    if (far < CLEAR) return -1;
    views.push(smoothstep(60, 14, far) * smoothstep(CLEAR - 1, ROOMY, far) * (1 + 0.35 * (dx * Math.sin(car.psi) - dz * Math.cos(car.psi)) / far));
  }
  let sum = views.reduce((a, b) => a + b);
  for (const [i, view] of views.entries()) {
    if (sum <= most) return -1;
    if (!canSee(stills[i], shot)) sum -= view;
  }
  return sum;
}

/** 테이프를 몇 토막으로 나누고, 토막마다 가장 잘 보이는 길가 자리를 골라요. */
export function planShots(tape: Tape): Shot[] {
  const count = Math.max(1, Math.round(tape.length / HOLD)), long = tape.length / count;
  return Array.from({ length: count }, (_, n) => {
    const stills = Array.from({ length: CHECKS }, (_, i) => tape.at((n + i / (CHECKS - 1)) * long));
    let best: Omit<Shot, 'until'> | undefined, most = -Infinity;
    for (const when of WHENS) for (const lead of LEADS) for (const lat of LATS) {
      const still = stills[Math.round(when * (CHECKS - 1))], p = still.road.at(still.spot.s + lead);
      const x = p.x + Math.cos(p.psi) * lat, z = p.z + Math.sin(p.psi) * lat, ground = still.height(x, z);
      for (const h of HEIGHTS) {
        const shot = { x, y: ground + h, z }, score = rate(stills, shot, most);
        if (!best || score > most) { most = score; best = shot; }
      }
    }
    return { until: (n + 1) * long, ...best! };
  });
}

/** 화면에서 차를 담을 자리. 왼쪽 위가 (0, 0), 오른쪽 아래가 (1, 1)이에요. */
export interface Room { x: number; y: number; w: number; h: number }

/** 차와 둘레가 담겨야 하는 크기의 절반(m). 가까이 오면 조금 커 보이게 거리의 PULL제곱만 따라가요. */
const FIT = { w: 3.6, h: 2 } as const, PULL = 0.75, USUAL = 12;
/** far(m) 떨어진 차가 room 안에 알맞게 담기는 세로 시야의 절반의 탄젠트 */
export function fitLens(far: number, room: Room, aspect: number): number {
  return clamp(Math.max(FIT.h / room.h, FIT.w / (room.w * aspect)) / (USUAL * (far / USUAL) ** PULL), 0.06, 0.95);
}

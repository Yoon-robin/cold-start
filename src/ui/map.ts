import { SPRINT } from '../sim/drive.ts';
import type { Road } from '../sim/road.ts';

const WIDTH = 460, HEIGHT = 96, EDGE = 14, GAP = 12;

/** "정상"까지 가는 길의 모양. 출발은 왼쪽, 정상은 오른쪽에 오게 돌려요. */
export function drawMap(road: Road): string {
  road.extend(SPRINT + 20);
  const line = Array.from({ length: SPRINT / GAP + 1 }, (_, i) => road.at(i * GAP));
  const first = line[0], last = line[line.length - 1];
  const turn = Math.atan2(last.z - first.z, last.x - first.x), c = Math.cos(turn), s = Math.sin(turn);
  const flat = line.map((p) => ({ x: (p.x - first.x) * c + (p.z - first.z) * s, y: (p.z - first.z) * c - (p.x - first.x) * s, isTunnel: p.tunnel > 0.5 }));
  const xs = flat.map((p) => p.x), ys = flat.map((p) => p.y);
  const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const scale = Math.min((WIDTH - EDGE * 2) / (right - left), (HEIGHT - EDGE * 2) / (bottom - top));
  const at = (p: { x: number; y: number }) => `${(WIDTH / 2 + (p.x - (left + right) / 2) * scale).toFixed(1)} ${(HEIGHT / 2 + (p.y - (top + bottom) / 2) * scale).toFixed(1)}`;
  const tunnels: string[] = [];
  flat.forEach((p, i) => { if (p.isTunnel && i) tunnels.push(`M${at(flat[i - 1])}L${at(p)}`); });
  const [x, y] = at(flat[0]).split(' '), [ex, ey] = at(flat[flat.length - 1]).split(' ').map(Number);
  return `<path class="road" d="M${flat.map(at).join('L')}"/><path class="tunnel" d="${tunnels.join('')}"/><circle cx="${x}" cy="${y}" r="5"/><path class="top" d="M${ex - 8} ${ey + 5}L${ex} ${ey - 9}L${ex + 8} ${ey + 5}Z"/>`;
}

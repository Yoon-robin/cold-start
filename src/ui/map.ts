import { SPRINT } from '../sim/drive.ts';
import type { Road } from '../sim/road.ts';
import type { Bend } from '../sim/trace.ts';

/** START는 출발 점이 글의 왼쪽 줄에 맞는 자리예요. 길이 좁으면 오른쪽이 비어요. */
const WIDTH = 460, HEIGHT = 96, START = 6, EDGE = 14, GAP = 12;
/** 이보다 작은 차이(초)는 색을 칠하지 않아요. */
const SAME = 0.15;

/** isStopped는 정상에 닿지 못하고 멈췄는지, isHere는 아직 달리는 중이라 지금 자리를 점으로 찍을지예요. */
interface Run { distance: number; bends?: Bend[]; worst?: Bend; finest?: Bend; isStopped?: boolean; isHere?: boolean }

/** "정상까지"의 거리, 올라가는 높이, 코너 수 */
export function describeRoad(road: Road): [number, number, number] {
  road.extend(SPRINT + 20);
  const corners = road.notes.filter(({ kind, s }) => kind === 'corner' && s > 0 && s < SPRINT).length;
  return [SPRINT / 1000, Math.round(road.at(SPRINT).y - road.at(0).y), corners];
}

/** "정상까지" 가는 길의 모양. 출발은 왼쪽, 정상은 오른쪽에 오게 돌려요. 달린 뒤에는 간 데까지 진하게, 벌고 잃은 굽이는 색으로, 멈춘 자리는 ×로, 지금 자리는 점으로 그려요. */
export function drawMap(road: Road, run?: Run): string {
  road.extend(SPRINT + 20);
  const line = Array.from({ length: SPRINT / GAP + 1 }, (_, i) => road.at(i * GAP));
  const first = line[0], last = line[line.length - 1];
  const turn = Math.atan2(last.z - first.z, last.x - first.x), c = Math.cos(turn), s = Math.sin(turn);
  const flat = line.map((p) => ({ x: (p.x - first.x) * c + (p.z - first.z) * s, y: (p.z - first.z) * c - (p.x - first.x) * s, isTunnel: p.tunnel > 0.5 }));
  const xs = flat.map((p) => p.x), ys = flat.map((p) => p.y);
  const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const scale = Math.min((WIDTH - START - EDGE) / (right - left), (HEIGHT - EDGE * 2) / (bottom - top));
  const at = (p: { x: number; y: number }) => `${(START + (p.x - left) * scale).toFixed(1)} ${(HEIGHT / 2 + (p.y - (top + bottom) / 2) * scale).toFixed(1)}`;
  const tunnels: string[] = [];
  flat.forEach((p, i) => { if (p.isTunnel && i) tunnels.push(`M${at(flat[i - 1])}L${at(p)}`); });
  const [x, y] = at(flat[0]).split(' '), [ex, ey] = at(flat[flat.length - 1]).split(' ').map(Number);
  const part = (name: string, from: number, to: number) => {
    const points = flat.slice(Math.round(from / GAP), Math.round(to / GAP) + 1).map(at);
    return points.length > 1 ? `<path class="${name}" d="M${points.join('L')}"/>` : '';
  };
  // 색을 못 가려도 알도록 늦은 곳에는 +, 빠른 곳에는 −를 적어요.
  const badge = (name: string, sign: string, bend?: Bend) => bend ? `<g class="${name}" transform="translate(${at(flat[Math.min(flat.length - 1, Math.round((bend.note.s + bend.note.end) / 2 / GAP))])})"><circle r="11"/><path d="${sign}"/></g>` : '';
  const now = run && at(flat[Math.min(flat.length - 1, Math.round(run.distance / GAP))]);
  const ran = run ? part('ran', 0, run.distance) + (run.bends ?? []).map((b) => Math.abs(b.gap) < SAME ? '' : part(b.gap > 0 ? 'lost' : 'won', b.from, b.to)).join('') + badge('won', 'M-5 0H5', run.finest) + badge('lost', 'M-5 0H5M0 -5V5', run.worst)
    + (run.isStopped ? `<path class="stop" transform="translate(${now})" d="M-8 -8L8 8M8 -8L-8 8"/>` : '') + (run.isHere ? `<circle class="here" transform="translate(${now})" r="8"/>` : '') : '';
  return `<path class="line" pathLength="1" d="M${flat.map(at).join('L')}"/><path class="tunnel" d="${tunnels.join('')}"/>${ran}<circle class="from" cx="${x}" cy="${y}" r="5"/><path class="top" d="M${ex - 8} ${ey + 5}L${ex} ${ey - 9}L${ex + 8} ${ey + 5}Z"/>`;
}

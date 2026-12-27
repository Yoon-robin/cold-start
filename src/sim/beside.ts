import { CAR } from './car.ts';
import type { Drive } from './drive.ts';
import { CELL } from './forest.ts';
import { LAMP_GAP, lampSide, POLE_LAT, railAt, TUNNEL_WALL } from './road.ts';
import { STOP, STOP_POSTS, stopAt } from './stops.ts';

/** 옆에 선 것이 차 소리를 되돌려 보내는 크기. 난간과 벽은 길게 이어져 있어서 스쳐 지나가지 않고 내내 들려요. */
const SIZE = { rail: 1.1, wall: 4.5, lamp: 7, tree: 7, stop: 16 } as const;
/** 이보다 멀리(m) 있는 것은 안 들려요. */
const REACH = 14;

/** 한쪽 창밖에 선 것들. near는 가까운 정도(0이면 아무것도 없음), ahead는 그것들이 앞에 있으면 +1, 지나갔으면 -1에 가까워요. */
interface Beside { near: number; ahead: number }

/** 왼쪽과 오른쪽 창밖에 무엇이 얼마나 가까이 있는지. 가까운 것은 짧고 크게, 먼 것은 길고 작게 지나가요. */
export function lookBeside({ car, spot, road, course }: Drive): { left: Beside; right: Beside } {
  const sides = { left: { near: 0, ahead: 0 }, right: { near: 0, ahead: 0 } };
  const s = Math.sin(car.psi), c = Math.cos(car.psi);
  const add = (right: number, along: number, size: number) => {
    const gap = Math.max(0.4, Math.abs(right) - CAR.halfWidth), far = Math.hypot(gap, along);
    if (far > REACH) return;
    const side = right > 0 ? sides.right : sides.left, near = (size / (far * far)) * (1 - (far / REACH) ** 2);
    side.near += near;
    side.ahead += near * (along / far);
  };
  const stand = (x: number, z: number, size: number) => { const dx = x - car.x, dz = z - car.z; add(dx * c + dz * s, dx * s - dz * c, size); };

  const here = road.at(spot.s);
  // 벽과 난간은 길을 따라 서 있으니, 차가 돌아서 있으면 반대쪽 창에서 들려요.
  const line = (lat: number, size: number) => stand(car.x + Math.cos(here.psi) * (lat - spot.lat), car.z + Math.sin(here.psi) * (lat - spot.lat), size);
  if (here.tunnel > 0.5) for (const side of [-1, 1]) line(side * TUNNEL_WALL, SIZE.wall);
  else if (here.rail) line(here.rail * railAt(spot.s, here.railFrom).lat, SIZE.rail);
  const nth = Math.round(spot.s / LAMP_GAP);
  for (let n = nth - 1; n <= nth + 1; n++) {
    const p = road.at(n * LAMP_GAP), lat = lampSide(p) * POLE_LAT;
    if (p.isLit && !p.tunnel) stand(p.x + Math.cos(p.psi) * lat, p.z + Math.sin(p.psi) * lat, SIZE.lamp);
  }
  const stop = stopAt(road, course.forest, Math.floor(spot.s / STOP.every));
  if (stop) { const p = road.at(stop.s), lat = stop.side * STOP_POSTS.lat; stand(p.x + Math.cos(p.psi) * lat, p.z + Math.sin(p.psi) * lat, SIZE.stop); }
  const ix = Math.floor(car.x / CELL), iz = Math.floor(car.z / CELL);
  if (here.tunnel <= 0.5) for (let i = ix - 1; i <= ix + 1; i++) for (let j = iz - 1; j <= iz + 1; j++) {
    for (const tree of course.forest.cell(i, j)) if (tree.radius) stand(tree.x, tree.z, SIZE.tree * tree.scale);
  }
  for (const side of [sides.left, sides.right]) if (side.near) side.ahead /= side.near;
  return sides;
}

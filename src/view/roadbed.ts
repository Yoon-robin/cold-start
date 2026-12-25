import * as THREE from 'three';
import { noise2, smoothstep } from '../sim/random.ts';
import type { Road } from '../sim/road.ts';
import { ROAD_SPAN } from './textures.ts';

/** 한 번에 까는 길의 길이(m) */
export const LENGTH = 64;
/** 눈덩이와 바큇자국이 보이게 1 m를 몇 줄로 나눌지 */
const FINE = 3;
const HALF_ROW = [0, 0.45, 0.85, 1.3, 2, 2.8, 3.4, 3.7, 3.9, 4.1, 4.28, 4.45, 4.62, 4.78, 4.94, 5.1, 5.26, 5.42, 5.6, 5.8, 6.05, 6.35, 6.7, 7.1, 7.6, 8.4];
const ROW = [...HALF_ROW.slice(1).reverse().map((v) => -v), ...HALF_ROW];
const COLS = ROW.length, ROWS = LENGTH * FINE + 1;

const INDEX = new Uint16Array((ROWS - 1) * (COLS - 1) * 6);
for (let r = 0, k = 0; r < ROWS - 1; r++) for (let i = 0; i < COLS - 1; i++) {
  const a = r * COLS + i, b = a + 1, c = a + COLS, d = c + 1;
  INDEX.set([a, b, c, b, d, c], k);
  k += 6;
}

/** 터널의 가까운 어귀에서 안으로 들어온 거리(m). 밖이면 0 */
function depth(road: Road, s: number): number {
  const tunnel = road.notes.find((note) => note.kind === 'tunnel' && note.s < s && note.end > s);
  return tunnel ? Math.min(s - tunnel.s, tunnel.end - s) : 0;
}

/** 길바닥 한 조각. 한 프레임에 다 만들면 느린 휴대폰에서 멈칫해서, 몇 밀리초씩 끊어 가며 만들어요. */
export function* layRoad(road: Road, from: number): Generator<void, THREE.BufferGeometry> {
  // 산비탈 높이는 계산이 무겁고 완만해서 1 m마다만 재고 사이는 이어요. 가장자리는 비탈 밑으로 파묻어요.
  const ground = new Float32Array((LENGTH + 1) * COLS);
  for (let m = 0; m <= LENGTH; m++) {
    const p = road.at(from + m), c = Math.cos(p.psi), s = Math.sin(p.psi);
    ROW.forEach((lat, i) => {
      const sink = p.tunnel > 0.5 ? 0 : 0.25 * smoothstep(7.5, 8.4, Math.abs(lat));
      ground[m * COLS + i] = road.height(p.x + c * lat, p.z + s * lat, { s: p.s, lat, index: 0 }) - sink;
    });
    if (m % 16 === 15) yield;
  }

  const position = new Float32Array(ROWS * COLS * 3), uv = new Float32Array(ROWS * COLS * 2), surface = new Float32Array(ROWS * COLS * 3);
  for (let r = 0, v = 0; r < ROWS; r++) {
    const p = road.at(from + r / FINE), c = Math.cos(p.psi), s = Math.sin(p.psi);
    const m = Math.min(LENGTH - 1, Math.floor(r / FINE)), t = r / FINE - m, inside = depth(road, p.s);
    for (let i = 0; i < COLS; i++, v++) {
      const lat = ROW[i], a = Math.abs(lat), low = ground[m * COLS + i];
      // 제설차가 밀어 둔 눈덩이. 바퀴가 다니는 곳에는 없어요.
      const pile = smoothstep(3.9, 4.7, a) * smoothstep(6.9, 5.5, a) * (1 - p.tunnel);
      const lump = pile && pile * (0.13 * noise2(p.s * 0.9, lat * 1.6, 61) + 0.075 * Math.abs(noise2(p.s * 2.6, lat * 3.4, 62)) - 0.02);
      position.set([p.x + c * lat, low + (ground[(m + 1) * COLS + i] - low) * t + lump, p.z + s * lat], v * 3);
      uv.set([lat / ROAD_SPAN + 0.5, p.s / ROAD_SPAN], v * 2);
      surface.set([p.ice, inside, p.s], v * 3);
    }
    if (r % 48 === 47) yield;
  }

  const normal = new Float32Array(ROWS * COLS * 3);
  for (let r = 0, v = 0; r < ROWS; r++) {
    for (let i = 0; i < COLS; i++, v++) {
      const l = (i ? v - 1 : v) * 3, e = (i < COLS - 1 ? v + 1 : v) * 3, b = (r ? v - COLS : v) * 3, f = (r < ROWS - 1 ? v + COLS : v) * 3;
      const ax = position[e] - position[l], ay = position[e + 1] - position[l + 1], az = position[e + 2] - position[l + 2];
      const bx = position[f] - position[b], by = position[f + 1] - position[b + 1], bz = position[f + 2] - position[b + 2];
      const x = ay * bz - az * by, y = az * bx - ax * bz, z = ax * by - ay * bx, size = Math.hypot(x, y, z) * (Math.sign(y) || 1);
      normal[v * 3] = x / size; normal[v * 3 + 1] = y / size; normal[v * 3 + 2] = z / size;
    }
    if (r === ROWS >> 1) yield;
  }

  const geometry = new THREE.BufferGeometry();
  for (const [name, list, size] of [['position', position, 3], ['uv', uv, 2], ['surface', surface, 3], ['normal', normal, 3]] as const) geometry.setAttribute(name, new THREE.BufferAttribute(list, size));
  geometry.setIndex(new THREE.BufferAttribute(INDEX, 1));
  return geometry;
}

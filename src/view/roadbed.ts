import * as THREE from 'three';
import { noise1, noise2, smoothstep } from '../sim/random.ts';
import { crossSection, type Road } from '../sim/road.ts';
import type { Tape } from '../sim/stage.ts';
import { trodden } from './ledge.ts';
import { ROAD_SPAN } from './textures.ts';

/** 한 번에 까는 길의 길이(m) */
export const LENGTH = 64;
/** 눈덩이와 바큇자국이 보이게 1 m를 몇 줄로 나눌지 */
const FINE = 6;
const HALF_ROW = [0, 0.45, 0.85, 1.3, 2, 2.8, 3.4, 3.7, 3.9, 4.1, 4.28, 4.45, 4.62, 4.78, 4.94, 5.1, 5.26, 5.49, 5.8, 6.05, 6.35, 6.6, 6.85, 7.1, 7.36, 7.64, 7.96, 8.52, 9.42, 10.4];
const ROW = [...HALF_ROW.slice(1).reverse().map((v) => -v), ...HALF_ROW];
const COLS = ROW.length, ROWS = LENGTH * FINE + 1;

const INDEX = new Uint16Array((ROWS - 1) * (COLS - 1) * 6);
for (let r = 0, k = 0; r < ROWS - 1; r++) for (let i = 0; i < COLS - 1; i++) {
  const a = r * COLS + i, b = a + 1, c = a + COLS, d = c + 1;
  INDEX.set([a, b, c, b, d, c], k);
  k += 6;
}

export function brokenSnow(s: number, lat: number) {
  return smoothstep(-0.72, 0.43, noise1(s / 6, lat > 0 ? 319 : -319));
}

/** 제설차가 밀어 쌓은 눈의 울퉁불퉁한 높이(m). 바퀴가 다니는 쪽은 날에 긁혀 낮고, 마루로 갈수록 덩어리가 커요. */
export function ploughed(s: number, lat: number, broken: number): number {
  const a = Math.abs(lat), blade = 4.56 + noise1(s / 3, lat > 0 ? 75 : 74) * 0.13;
  const cut = smoothstep(blade - 0.1, blade + 0.12, a) - smoothstep(4.03, 5.08, a);
  const crest = smoothstep(4.7, 5.2, a) * (0.1 * noise2(s * 1.9, lat * 2.1, 63) + 0.07 * noise2(s * 4.4, lat * 4.2, 64));
  const high = (0.35 + broken * 0.65) * smoothstep(3.9, 4.4, a) * smoothstep(6.35, 5.5, a) * (0.093 * cut + 0.034 * noise2(s, lat, 61) + 0.039 * noise2(s * 3, lat * 4, 62) + crest);
  // 차는 이 높이를 몰라요. 바퀴 높이에 가까워지면 눌러요.
  return high < 0.1 ? high : 0.1 + 0.09 * Math.tanh((high - 0.1) / 0.09);
}

/** 터널의 가까운 어귀에서 안으로 들어온 거리(m). 밖이면 0 */
function depth(road: Road, s: number): number {
  const tunnel = road.notes.find((note) => note.kind === 'tunnel' && note.s < s && note.end > s);
  return tunnel ? Math.min(s - tunnel.s, tunnel.end - s) : 0;
}

/** 길바닥 한 조각. 한 프레임에 다 만들면 느린 휴대폰에서 멈칫해서, 몇 밀리초씩 끊어 가며 만들어요. */
export function* layRoad(road: Road, from: number, crowds: readonly Tape[] = []): Generator<void, THREE.BufferGeometry> {
  // 산비탈 높이는 계산이 무겁고 완만해서 1 m마다만 재고 사이는 이어요. 가장자리는 비탈 밑으로 파묻어요.
  const ground = new Float32Array((LENGTH + 1) * COLS);
  for (let m = 0; m <= LENGTH; m++) {
    const p = road.at(from + m), c = Math.cos(p.psi), s = Math.sin(p.psi);
    ROW.forEach((lat, i) => {
      const sink = p.tunnel > 0.5 ? 0 : 0.55 * smoothstep(9.1, 10.4, Math.abs(lat));
      ground[m * COLS + i] = road.height(p.x + c * lat, p.z + s * lat, { s: p.s, lat, index: 0 }) - sink;
    });
    if (m % 8 === 7) yield;
  }

  const position = new Float32Array(ROWS * COLS * 3), uv = new Float32Array(ROWS * COLS * 2), surface = new Float32Array(ROWS * COLS * 3);
  for (let r = 0, v = 0; r < ROWS; r++) {
    const p = road.at(from + r / FINE), c = Math.cos(p.psi), s = Math.sin(p.psi);
    // 터널 벽에서 높이가 끊겨요. 벽 안쪽 첫 줄을 경계에 붙여 수직 단면을 만들어요.
    const wall = p.tunnel > 0.5 && p.tunnel < 0.75 ? road.at(Math.round(p.s)) : undefined;
    const m = Math.min(LENGTH - 1, Math.floor(r / FINE)), t = r / FINE - m, inside = depth(road, p.s);
    const wind = noise1(p.s / 13, 77) * 0.38;
    const left = noise1(p.s / 4.7, 174) * 0.62 + wind, right = noise1(p.s / 4.7, 173) * 0.62 + wind;
    const trod = [-1, 1].map((side) => trodden(crowds, p.s, side));
    for (let i = 0; i < COLS; i++, v++) {
      const lat = ROW[i], a = Math.abs(lat), low = ground[m * COLS + i];
      // 제설차가 밀어 둔 눈덩이. 바퀴가 다니는 곳에는 없어요.
      let lump = 0;
      // 바퀴 사이에 남는 굵은 등만 올려요. 좁은 홈은 정점 간격보다 가늘어요.
      if (a < 3.4 && p.tunnel < 1 && p.ice < 1) {
        const crest = Math.max(1 - a * 2, 1 - Math.abs(a - 1.55) * 1.55, 1 - Math.abs(a - 2.95) * 2);
        lump = Math.max(0, crest) * (1 - p.tunnel) * (1 - p.ice) * (0.018 + 0.01 * noise2(p.s * 1.3, lat * 2, 282));
      }
      const yard = a > 6 ? Math.max(road.inYard(p.s, lat), trod[lat > 0 ? 1 : 0]) : 0;
      const broken = a > 3.9 && a < 6.36 ? brokenSnow(p.s, lat) : 0;
      if (a > 3.9 && a < 6.36 && !p.tunnel) lump = ploughed(p.s, lat, broken);
      if (a > 5.8 && a < 10.4 && !p.tunnel) {
        const drift = noise2(p.s * 0.32, lat * 0.65, 89);
        const lip = noise2(p.s * 0.85 + drift, lat * 2.1 + drift, 94);
        const scale = 0.09 * smoothstep(5.8, 6.35, a) + 0.15 * smoothstep(6.6, 7.1, a) + 0.65 * smoothstep(7.3, 7.96, a);
        lump += scale * (1 - 0.85 * yard) * smoothstep(10.4, 9, a) * (0.18 + 0.36 * drift + 0.36 * lip + 0.18 * noise2(p.s * 2.6, lat * 3.7, 95));
      }
      const at = wall && a > 5.4 ? wall : p;
      const x = at.x + c * lat, z = at.z + s * lat;
      let y = low + (ground[(m + 1) * COLS + i] - low) * t;
      if (p.tunnel > 0 && p.tunnel < 1 && a > 5.4) {
        y = wall ? at.y + crossSection(lat, at) : road.height(x, z, { s: at.s, lat, index: 0 });
      }
      position.set([x, y + lump, z], v * 3);
      uv.set([lat / ROAD_SPAN + 0.5, p.s / ROAD_SPAN], v * 2);
      // 높은 눈더미 뒤로 가려지는 암반 경계는 길을 따라 수 m씩 움직여요.
      // 휴게소 마당은 눈을 고르게 치워 뒀고 관중 자리는 밟아 다져서, 바위가 드러나지 않아요.
      const cover = (a >= 6.05 ? (lat > 0 ? right : left) : broken) - 12 * yard;
      surface.set([a >= 4.62 ? cover : p.ice, inside, at.s], v * 3);
    }
    if (r % 32 === 31) yield;
  }

  const normal = new Float32Array(ROWS * COLS * 3);
  for (let r = 0, v = 0; r < ROWS; r++) {
    for (let i = 0; i < COLS; i++, v++) {
      const l = (i ? v - 1 : v) * 3, e = (i < COLS - 1 ? v + 1 : v) * 3, b = (r ? v - COLS : v) * 3, f = (r < ROWS - 1 ? v + COLS : v) * 3;
      const ax = position[e] - position[l], ay = position[e + 1] - position[l + 1], az = position[e + 2] - position[l + 2];
      const bx = position[f] - position[b], by = position[f + 1] - position[b + 1], bz = position[f + 2] - position[b + 2];
      const x = ay * bz - az * by, y = az * bx - ax * bz, z = ax * by - ay * bx, size = Math.hypot(x, y, z) * (Math.sign(y) || 1);
      // 움푹 팬 곳과 깨진 턱 아래는 하늘빛이 덜 닿아요. 터널 밖에서만 빈 거리 값을 써요.
      if (Math.abs(ROW[i]) > 3.8 && i && i < COLS - 1 && !surface[v * 3 + 1]) {
        const hollow = position[l + 1] + position[e + 1] + position[b + 1] + position[f + 1] - 4 * position[v * 3 + 1];
        surface[v * 3 + 1] = -Math.min(0.49, Math.max(0, hollow * (Math.abs(ROW[i]) < 6 ? 2.4 : 0.72)));
      }
      normal[v * 3] = x / size; normal[v * 3 + 1] = y / size; normal[v * 3 + 2] = z / size;
    }
    if (r % 64 === 63) yield;
  }

  const geometry = new THREE.BufferGeometry();
  for (const [name, list, size] of [['position', position, 3], ['uv', uv, 2], ['surface', surface, 3], ['normal', normal, 3]] as const) geometry.setAttribute(name, new THREE.BufferAttribute(list, size));
  geometry.setIndex(new THREE.BufferAttribute(INDEX, 1));
  return geometry;
}

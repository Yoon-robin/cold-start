import * as THREE from 'three';
import { smoothstep } from '../sim/random.ts';

/** 핸들 테의 굵기(반지름, mm) */
const RIM = 16.4;
/** 표면을 뜨는 격자 한 칸(mm) */
const CELL = 3.85;
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

// x는 테 바깥쪽, y는 검지 쪽, z는 운전자 쪽이에요. 손은 테를 비스듬히 가로질러서, 손목이 손가락 마디보다 운전자 쪽 9 cm 뒤에 있어요.
const forward = V(-0.1, 0.5, -0.86).normalize();
const back = V(1, 0, 0).addScaledVector(forward, -forward.x).normalize();
const across = back.clone().cross(forward);
const knuckle = V(29, -2, -5);
/** 손등 가운데 마디에서 손가락 쪽, 검지 쪽, 손등 쪽으로 간 자리 */
const at = (f: number, a: number, b: number) => knuckle.clone().addScaledVector(forward, f).addScaledVector(across, a).addScaledVector(back, b);
export const WRIST = at(-92, 0, -2);

type Bone = { a: THREE.Vector3; way: THREE.Vector3; long: number; from: number; to: number };
const bone = (a: THREE.Vector3, b: THREE.Vector3, from: number, to: number): Bone => ({ a, way: b.clone().sub(a), long: a.distanceToSquared(b), from, to });
const chain = (points: THREE.Vector3[], sizes: number[]) => points.slice(1).map((p, i) => bone(points[i], p, sizes[i], sizes[i + 1]));

/** 네 손가락: 마디의 자리(손가락 쪽, 검지 쪽, 손등 쪽)와 굵기, 길이 */
const FINGERS = [[2, 29, -1, 1, 1], [5, 10, 1, 1.03, 1.06], [1, -9, 0, 0.98, 1], [-7, -27, -4, 0.87, 0.84]].map(([f, a, b, thick, long]) => {
  const root = at(f, a, b), y = root.y;
  // 테를 감는 마디들: 테 가운데에서 잰 거리, 바깥에서 앞으로 돈 각, 테를 따라 밀린 만큼
  const joints = [[35, 88, 15], [30, 88 + 52 * long, 21], [26, 88 + 104 * long, 23]].map(([r, turn, slip]) => {
    const t = turn * Math.PI / 180;
    return V(r * Math.cos(t) - (y + slip) ** 2 / 364, y + slip, -r * Math.sin(t));
  });
  return chain([root, ...joints], [11.2, 10, 9, 8].map((r) => r * thick));
});
const PALM = [
  ...[[2, 29, -3], [5, 10, -1], [1, -9, -2], [-7, -27, -5]].map(([f, a, b]) => bone(at(-88, a * 0.55, -3), at(f, a, b), 16.5, 12.5)),
  bone(at(-78, -16, -9), at(-24, -27, -9), 15, 13),
];
const THUMB = chain([at(-76, 15, -10), V(11, 9, 41), V(-7, 34, 30.5), V(-17, 57, 24)], [18, 14.5, 11.8, 9.4]);
const WEB = [bone(V(14, 6, 38), at(-14, 24, -5), 9, 9)];

function distance({ a, way, long, from, to }: Bone, p: THREE.Vector3): number {
  const x = p.x - a.x, y = p.y - a.y, z = p.z - a.z;
  const t = Math.min(1, Math.max(0, (x * way.x + y * way.y + z * way.z) / long));
  return Math.hypot(x - way.x * t, y - way.y * t, z - way.z * t) - from - (to - from) * t;
}
/** 두 살이 만나는 데를 k만큼 둥글게 이어요. */
function melt(a: number, b: number, k: number): number {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}
const nearest = (bones: Bone[], p: THREE.Vector3, k: number) => bones.reduce((d, b) => melt(d, distance(b, p), k), 99);
const rim = (p: THREE.Vector3, radius: number) => Math.hypot(Math.hypot(p.x + radius, p.y) - radius, p.z) - RIM;

/** 장갑 표면까지의 거리(mm). 안쪽은 0보다 작아요. */
function hide(p: THREE.Vector3, radius: number): number {
  let d = nearest(PALM, p, 14);
  d = melt(d, melt(nearest(THUMB, p, 5), nearest(WEB, p, 1), 12), 15);
  let fingers = 99;
  for (const f of FINGERS) fingers = melt(fingers, nearest(f, p, 3), 2.4);
  d = melt(d, fingers, 9);
  // 가죽은 접히는 쪽으로 잔주름이 져요.
  const along = (p.x - knuckle.x) * forward.x + (p.y - knuckle.y) * forward.y + (p.z - knuckle.z) * forward.z;
  d += 0.5 * Math.sin(along * 0.42 + Math.sin(p.y * 0.21) * 1.6) * Math.sin(p.y * 0.13 + p.x * 0.09);
  return Math.max(d, -rim(p, radius));
}

/** 테를 쥔 오른손 장갑. radius는 핸들의 반지름(mm), fabric은 손등에서 엄지 옆까지 감싼 천의 빛깔이에요. 손가락과 손바닥은 leather예요. */
export function gloveSkin(radius: number, leather: THREE.Color, fabric = leather): THREE.BufferGeometry {
  const low = V(-46, -82, -52), size = [35, 53, 53], [nx, ny, nz] = size;
  const field = new Float32Array(nx * ny * nz), p = V(0, 0, 0);
  for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) for (let k = 0; k < nz;) {
    const d = hide(p.set(low.x + i * CELL, low.y + j * CELL, low.z + k * CELL), radius);
    // 표면에서 먼 칸은 그 거리만큼 건너뛰어요.
    for (let n = Math.max(1, Math.floor((Math.abs(d) - 8) / CELL)); n-- && k < nz; k++) field[(i * ny + j) * nz + k] = d;
  }
  const pos: number[] = [], index: number[] = [], own = new Int32Array(field.length).fill(-1), step = [ny * nz, nz, 1];
  for (let i = 0; i < nx - 1; i++) for (let j = 0; j < ny - 1; j++) for (let k = 0; k < nz - 1; k++) {
    const c = (i * ny + j) * nz + k, sum = [0, 0, 0];
    let n = 0;
    // 부호가 바뀌는 모서리들의 가운데에 꼭짓점을 하나 놓아요.
    for (let e = 0; e < 12; e++) {
      const axis = e >> 2, u = (axis + 1) % 3, v = (axis + 2) % 3, corner = [0, 0, 0];
      corner[u] = e & 1; corner[v] = (e >> 1) & 1;
      const from = c + corner[0] * step[0] + corner[1] * step[1] + corner[2], a = field[from], b = field[from + step[axis]];
      if (a < 0 === b < 0) continue;
      corner[axis] = a / (a - b);
      for (let q = 0; q < 3; q++) sum[q] += corner[q];
      n++;
    }
    if (!n) continue;
    own[c] = pos.length / 3;
    pos.push(low.x + (i + sum[0] / n) * CELL, low.y + (j + sum[1] / n) * CELL, low.z + (k + sum[2] / n) * CELL);
    if (!i || !j || !k) continue;
    for (let axis = 0; axis < 3; axis++) {
      const isIn = field[c] < 0;
      if (isIn === field[c + step[axis]] < 0) continue;
      const u = step[(axis + 1) % 3], v = step[(axis + 2) % 3], q = [own[c], own[c - u], own[c - u - v], own[c - v]];
      index.push(...(isIn ? [q[0], q[1], q[2], q[0], q[2], q[3]] : [q[0], q[2], q[1], q[0], q[3], q[2]]));
    }
  }
  const geo = new THREE.BufferGeometry(), count = pos.length / 3;
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(index);
  geo.computeVertexNormals();
  const n = V(0, 0, 0), tint = new THREE.Color(), color = new Float32Array(count * 3), uv = new Float32Array(count * 2);
  for (let i = 0; i < count; i++) {
    p.fromArray(pos, i * 3);
    uv.set([(p.dot(across) + p.dot(back)) / 95, p.dot(forward) / 95], i * 2);
    n.fromBufferAttribute(geo.attributes.normal, i);
    const along = (p.x - knuckle.x) * forward.x + (p.y - knuckle.y) * forward.y + (p.z - knuckle.z) * forward.z;
    tint.copy(leather).lerp(fabric, smoothstep(0.12, 0.3, n.dot(back) + n.dot(across)) * smoothstep(-15, -19, along));
    // 손가락 사이와 테에 눌린 자리에는 빛이 덜 들어요.
    p.addScaledVector(n, 9);
    const open = Math.min(1, Math.max(0.06, Math.min(hide(p, radius), rim(p, radius)) / 9));
    color.set([tint.r * open, tint.g * open, tint.b * open], i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(color, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return geo;
}

/** 손등에서 표면까지 내려앉은 자리들. 바느질 선을 놓을 때 써요. f는 손가락 쪽으로 간 만큼(mm) */
export function seam(radius: number, a: number, from: number, to: number, n = 14): [number, number, number][] {
  return Array.from({ length: n }, (_, i) => {
    const p = at(from + (to - from) * i / (n - 1), a * (1 - 0.35 * (1 - i / (n - 1))), 40);
    for (let j = 0; j < 12; j++) p.addScaledVector(back, -hide(p, radius) * 0.9);
    // 바깥으로 꿰맨 실이라 가죽 위로 도드라져요.
    return p.addScaledVector(back, 0.9).toArray();
  });
}

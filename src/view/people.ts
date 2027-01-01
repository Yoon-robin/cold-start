import * as THREE from 'three';
import { fetchModel } from './models.ts';
import list from './people.json' with { type: 'json' };

/** 받은 관중. 팔이 움직이는 정점은 자세마다의 자리와 방향을 그림(poses)에 담아 셰이더가 읽어요. movers는 그런 정점의 수예요. */
export interface People { map: THREE.Texture; poses: THREE.DataTexture; movers: number; bodies: THREE.BufferGeometry[] }

/** poses 한 줄의 칸 수 */
export const SPREAD = 1024;
/** 옷 그림은 밝은 회색이라 여기에서 빛깔을 입혀요. 외투와 모자의 빛깔은 사람마다 달라서 crowd.ts가 더 곱해요. */
const TINT: Record<number, [hue: number, gain: number]> = {
  1: [0xffffff, 1.5], 2: [0x3d424e, 2.4], 4: [0xc64b32, 1.3], 5: [0x202230, 1.3], 6: [0xe7dec6, 1], 7: [0x343336, 1.3], 8: [0xecfaff, 1], 13: [0x161720, 1], 16: [0xdde6f2, 1.35],
  17: [0xffffff, 1.5], 18: [0xffffff, 1], 19: [0xffffff, 1], 20: [0x2a2b33, 1.8], 21: [0xffffff, 1.45], 22: [0xb8a48c, 1.2], 24: [0xffffff, 1.4],
};

/** 길이가 1인 방향을 수 하나로. 셰이더의 unfold가 되돌려요. */
function fold(x: number, y: number, z: number): number {
  const n = Math.abs(x) + Math.abs(y) + Math.abs(z);
  const [u, v] = z < 0 ? [(1 - Math.abs(y / n)) * (x < 0 ? -1 : 1), (1 - Math.abs(x / n)) * (y < 0 ? -1 : 1)] : [x / n, y / n];
  return Math.round((u + 1) * 511.5) * 1024 + Math.round((v + 1) * 511.5);
}

/** 정점 묶음(public/people.bin)을 사람마다 나눠요. 담는 차례는 tools/people.page.js의 pack과 같아요. */
export function readPeople(bytes: ArrayBuffer): Omit<People, 'map'> {
  const { rows } = list, sum = (i: number) => list.people.reduce((n, person) => n + person[i], 0), points = sum(0), order = sum(1), movers = sum(2), extra = (rows - 1) * movers;
  if (bytes.byteLength !== points * 16 + order * 2 + extra * 9) throw new Error(`관중 묶음이 ${bytes.byteLength}바이트예요`);
  let from = 0;
  const take = <T>(Kind: { new(b: ArrayBuffer, at: number, n: number): T; BYTES_PER_ELEMENT: number }, n: number) => { const part = new Kind(bytes, from, n); from += n * Kind.BYTES_PER_ELEMENT; return part; };
  const at = take(Int16Array, points * 3), moved = take(Int16Array, extra * 3), uv = take(Uint16Array, points * 2), index = take(Uint16Array, order), normal = take(Int8Array, points * 3), turned = take(Int8Array, extra * 3), kind = take(Int8Array, points * 3);
  const data = new Float32Array(SPREAD * Math.ceil(rows * movers / SPREAD) * 4), color = new THREE.Color();
  let p = 0, q = 0, m = 0;
  const bodies = list.people.map(([n, count, moving]) => {
    for (let row = 0; row < rows; row++) for (let i = 0; i < moving; i++) {
      const [spot, way, k] = row ? [moved, turned, ((rows - 1) * m + (row - 1) * moving + i) * 3] : [at, normal, (p + i) * 3];
      data.set([spot[k] / 1000, spot[k + 1] / 1000, spot[k + 2] / 1000, fold(way[k], way[k + 1], way[k + 2])], (row * movers + m + i) * 4);
    }
    const g = new THREE.BufferGeometry(), part = new Float32Array(n * 3), colors = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const [what, arm, shade] = kind.subarray((p + i) * 3, (p + i) * 3 + 3), [hue, gain] = TINT[what];
      part.set([what, arm / 100, i < moving ? m + i : -1], i * 3);
      color.setHex(hue).multiplyScalar(gain * shade / 100).toArray(colors, i * 3);
    }
    g.setAttribute('position', new THREE.BufferAttribute(Float32Array.from(at.subarray(p * 3, (p + n) * 3), (v) => v / 1000), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(Float32Array.from(normal.subarray(p * 3, (p + n) * 3), (v) => v / 127), 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uv.slice(p * 2, (p + n) * 2), 2, true));
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    g.setAttribute('part', new THREE.BufferAttribute(part, 3));
    g.setIndex(new THREE.BufferAttribute(index.slice(q, q + count), 1));
    p += n; q += count; m += moving;
    return g;
  });
  const poses = new THREE.DataTexture(data, SPREAD, data.length / SPREAD / 4, THREE.RGBAFormat, THREE.FloatType);
  poses.needsUpdate = true;
  return { poses, movers, bodies };
}

/** 관중을 받아요. 못 받으면 null이고, 그동안은 코드로 그린 사람(spectator.ts)이 서요. */
export const fetchPeople = (): Promise<People | null> => fetchModel('people', list.tag, (map, bytes) => ({ map, ...readPeople(bytes) }));

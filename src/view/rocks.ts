import * as THREE from 'three';
import { clamp, hash } from '../sim/random.ts';
import type { Road } from '../sim/road.ts';
import { fetchModel } from './models.ts';
import { createBoulder, layStone } from './snow.ts';
import { cast } from './shadows.ts';
import list from './rocks.json' with { type: 'json' };

/** 비탈에 박힌 바위 하나. (x, y, z)는 바위 한가운데 밑의 땅, psi는 길이 뻗은 쪽, side는 바위가 선 쪽(오른쪽이 1)이에요.
 *  w는 길에서 비탈 쪽으로, d는 길을 따라 잰 반지름, h는 땅 위로 솟은 높이(m)예요. dip은 길을 따라 기운 켜, grade는 비탈 쪽으로 기운 윗면의 기울기예요. */
export interface Rock { s: number; x: number; y: number; z: number; psi: number; side: number; w: number; d: number; h: number; dip: number; grade: number; isIcy: boolean }

/** 바둑판 한 변의 정점 수. 모양이 달라도 바둑판은 하나라서, 정점의 자리는 그림(shapes)에서 꺼내고 모든 바위를 한꺼번에 그려요. */
const ROW = list.grid + 1;
/** 거리 단계: 이보다 가까우면(m) 바둑판을 몇 칸씩 건너뛰어 그릴지와, 한꺼번에 그릴 수 있는 수 */
const LEVELS = [{ near: 14, skip: 1, room: 200 }, { near: 40, skip: 2, room: 420 }, { near: Infinity, skip: 4, room: 1400 }] as const;
/** 눈이 덮이기 전의 바위 꼭대기는 눈 두께만큼 낮아요(m). */
const CAP = 0.09;
/** 꼭대기는 한 점뿐이라, h에 맞추면 몸통이 길가에 밀린 눈 밑으로 잠겨요. 너비에 견줘 이만큼 더 올려요. */
const LIFT = 0.38;

interface Model { map: THREE.Texture; shapes: THREE.DataTexture; stone: THREE.DataTexture }

/** 정점 묶음을 모양마다 두 줄(자리, 방향)인 그림으로 풀어요. */
export function readShapes(bytes: ArrayBuffer): THREE.DataTexture {
  const from = new Int16Array(bytes), size = ROW * ROW, data = new Float32Array(size * list.count * 8);
  const at = (n: number, i: number, j: number) => new THREE.Vector3().fromArray(from, (n * size + clamp(j, 0, list.grid) * ROW + clamp(i, 0, list.grid)) * 3).divideScalar(8192);
  for (let n = 0; n < list.count; n++) for (let j = 0; j < ROW; j++) for (let i = 0; i < ROW; i++) {
    const p = at(n, i, j), normal = at(n, i, j + 1).sub(at(n, i, j - 1)).cross(at(n, i + 1, j).sub(at(n, i - 1, j))).normalize();
    p.toArray(data, (n * 2 * size + j * ROW + i) * 4);
    normal.toArray(data, ((n * 2 + 1) * size + j * ROW + i) * 4);
  }
  const shapes = new THREE.DataTexture(data, size, list.count * 2, THREE.RGBAFormat, THREE.FloatType);
  shapes.needsUpdate = true;
  return shapes;
}

/** 그림 맨 아래 줄의 회색 그림 셋(밝기, 옆으로 기운 정도, 위로 기운 정도)을 이어 붙일 수 있는 결 하나로 모아요. */
function readStone({ image }: THREE.Texture<HTMLImageElement>): THREE.DataTexture {
  const size = image.width / 3, canvas = document.createElement('canvas');
  Object.assign(canvas, { width: image.width, height: size });
  const g = canvas.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(image, 0, size - image.height);
  const from = g.getImageData(0, 0, image.width, size).data, data = new Uint8Array(size * size * 4).fill(255);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) for (let k = 0; k < 3; k++) data[(y * size + x) * 4 + k] = from[(y * image.width + k * size + x) * 4];
  const stone = new THREE.DataTexture(data, size, size);
  Object.assign(stone, { wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, magFilter: THREE.LinearFilter, minFilter: THREE.LinearMipmapLinearFilter, generateMipmaps: true, anisotropy: 4, needsUpdate: true });
  return stone;
}

/** 바위 모델을 받아요. 못 받으면 null이고, 그동안은 코드로 깎은 바위(banks.ts)가 서 있어요. */
export const fetchRocks = (): Promise<Model | null> => fetchModel('rocks', list.tag, (map, bytes) => {
  // 그림의 아래 절반은 색이 아니라 방향이라, 숫자를 그대로 읽어요.
  map.colorSpace = THREE.NoColorSpace;
  return { map, shapes: readShapes(bytes), stone: readStone(map as THREE.Texture<HTMLImageElement>) };
});

function lattice(skip: number): THREE.BufferGeometry {
  const at: number[] = [], index: number[] = [];
  for (let j = 0; j < ROW; j++) for (let i = 0; i < ROW; i++) at.push(i, j, 0);
  for (let j = 0; j < list.grid; j += skip) for (let i = 0; i < list.grid; i += skip) {
    const a = j * ROW + i, b = a + skip, c = a + skip * ROW, d = c + skip;
    // 대각선이 꼭대기에서 사방으로 뻗게 놓아야 바위의 등줄기가 톱니가 되지 않아요.
    if ((i < list.grid / 2) === (j < list.grid / 2)) index.push(a, c, d, a, d, b); else index.push(a, c, b, b, c, d);
  }
  const spots = new THREE.Float32BufferAttribute(at, 3);
  // 방향도 그림에서 꺼내지만, 비워 두면 three.js가 면마다 꺾인 모양으로 그려요.
  return new THREE.BufferGeometry().setAttribute('position', spots).setAttribute('normal', spots).setIndex(index);
}

/** 바위의 세로 크기. 땅 위로 솟은 만큼과 길 쪽으로 낮아지는 비탈까지 덮어요. */
const tallness = ({ w, d, h }: Rock) => Math.max(0.6 * w + 0.3 * d, (h + (0.9 + LIFT) * w + 0.35) / 1.6);

/** 바위의 길 쪽 밑동이 모두 땅에 묻히는지. 터널 어귀나 갈림길 옆에서는 땅이 갑자기 꺼져서 바위가 떠 보여요. */
export function isRooted(rock: Rock, road: Road): boolean {
  const { x, y, z, psi, side, w, d, h, dip, grade } = rock, c = Math.cos(psi), s = Math.sin(psi), low = y + h + LIFT * w - CAP - 1.15 * tallness(rock);
  return [[-0.85, 0], [-0.6, 0.6], [-0.6, -0.6]].every(([a, b]) => road.hill(x + c * side * a * w - s * b * d, z + s * side * a * w + c * b * d) > low + grade * w * 0.6 * a + dip * d * b);
}

/** 바위를 세우는 자리. 모양은 반지름과 꼭대기가 1이고 바닥은 -0.7쯤이에요. 켜가 기운 만큼은 돌리지 않고 밀어서, 옆으로 w와 d를 넘지 않아요. */
export function stand(rock: Rock, to: THREE.Matrix4): THREE.Matrix4 {
  const { x, y, z, psi, side, w, d, h, dip, grade } = rock;
  const pick = hash(x * 10, z * 10, 61), yaw = (hash(x * 10, z * 10, 62) - 0.5) * 1.1, flip = pick * 97 % 1 < 0.5 ? -1 : 1;
  const c = Math.cos(psi), s = Math.sin(psi), tall = tallness(rock);
  // 열마다 바위의 x(비탈 쪽), 위, z(길 쪽)가 세상에서 향하는 데예요.
  to.set(
    c * side * w, 0, -s * d, x,
    grade * w * 0.6, tall, dip * d, y + h + LIFT * w - CAP - tall,
    s * side * w, 0, c * d, z,
    0, 0, 0, 1,
  );
  const a = Math.cos(yaw), b = Math.sin(yaw);
  return to.multiply(TURN.set(a, 0, b * flip, 0, 0, 1, 0, 0, -b, 0, a * flip, 0, 0, 0, 0, 1));
}
const TURN = new THREE.Matrix4();
export const shapeOf = ({ x, z }: Rock) => Math.floor(hash(x * 10, z * 10, 63) * list.count);

/** 길가의 바위 전부 */
export class Boulders {
  readonly group = new THREE.Group();
  private readonly meshes: THREE.InstancedMesh[];

  constructor({ map, shapes, stone }: Model) {
    layStone(stone);
    const material = createBoulder(map, shapes, ROW);
    this.meshes = LEVELS.map(({ skip, room }) => {
      const mesh = new THREE.InstancedMesh(lattice(skip), material, room);
      mesh.geometry.setAttribute('shape', new THREE.InstancedBufferAttribute(new Float32Array(room), 1).setUsage(THREE.DynamicDrawUsage));
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      Object.assign(mesh, { frustumCulled: false, receiveShadow: true, matrixAutoUpdate: false, count: 0 });
      cast(mesh, 'moon');
      return mesh;
    });
    this.group.matrixAutoUpdate = false;
    this.group.add(...this.meshes);
  }

  /** s(m)에 있는 차에서 가까운 바위일수록 촘촘하게 세워요. */
  place(rocks: Iterable<Rock>, s: number): void {
    const matrix = new THREE.Matrix4();
    for (const mesh of this.meshes) mesh.count = 0;
    for (const rock of rocks) {
      const gap = Math.abs(rock.s - s), mesh = this.meshes[LEVELS.findIndex(({ near }) => gap < near)];
      if (mesh.count === mesh.instanceMatrix.count) continue;
      mesh.geometry.attributes.shape.setX(mesh.count, shapeOf(rock));
      mesh.setMatrixAt(mesh.count++, stand(rock, matrix));
    }
    for (const mesh of this.meshes) mesh.instanceMatrix.needsUpdate = mesh.geometry.attributes.shape.needsUpdate = true;
  }
}

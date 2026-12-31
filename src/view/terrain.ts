import * as THREE from 'three';
import { noise2, smoothstep } from '../sim/random.ts';
import { COVER, COVER_HALF, coverHeight, type Road } from '../sim/road.ts';
import type { Shore } from './shore.ts';
import { createIce, createSlope } from './snow.ts';

const SIZE = 48, CELLS = 20;

// 모든 타일이 같은 격자와 눈 덮임 값을 써서 처음에 한 번만 만들어요.
function tileGrid() {
  const g = new THREE.PlaneGeometry(SIZE, SIZE, CELLS, CELLS);
  g.rotateX(-Math.PI / 2);
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, 1, 0);
  g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(uv.count * 3).fill(1), 3));
  return g;
}
/** 터널을 덮은 산의 칸 크기(m) */
const COVER_STEP = 2;

/** 길 둘레의 눈 덮인 산비탈. 타일을 한 프레임에 몇 장씩만 만들어요. */
export class Terrain {
  readonly group = new THREE.Group();
  private readonly grid = tileGrid();
  private readonly tiles = new Map<string, THREE.Mesh>();
  /** 터널의 문마다 하나씩, 문의 자리(길을 따라 잰 m)로 찾아요. */
  private readonly covers = new Map<number, THREE.Mesh>();
  private readonly material: THREE.MeshStandardMaterial;
  private readonly ice: THREE.MeshStandardMaterial;
  /** 호수가 걸친 타일에만 얹는 얼음 */
  private readonly sheets = new Map<string, THREE.Mesh>();
  private road!: Road;
  /** 출발선. 다시 달리면 늘 여기로 돌아와서 둘레의 타일을 버리지 않아요. */
  private home!: { x: number; z: number };
  private readonly radius: number;

  constructor(radius: number, lights: Shore['lights']) {
    this.radius = radius;
    this.material = createSlope();
    this.ice = createIce(lights);
    this.group.matrixAutoUpdate = false;
  }

  /** 다른 길로 갈아타요. 질감은 그대로 써요. */
  reset(road: Road): void {
    this.road = road;
    this.home = road.at(0);
    for (const mesh of [...this.tiles.values(), ...this.covers.values(), ...this.sheets.values()]) mesh.geometry.dispose();
    this.tiles.clear();
    this.sheets.clear();
    this.covers.clear();
    this.group.clear();
  }

  update(x: number, z: number, budget: number): void {
    const cx = Math.floor(x / SIZE), cz = Math.floor(z / SIZE);
    const reach = Math.ceil(this.radius / SIZE);
    const wanted: { i: number; j: number; d: number }[] = [];
    for (let i = cx - reach; i <= cx + reach; i++) for (let j = cz - reach; j <= cz + reach; j++) {
      const d = Math.hypot((i + 0.5) * SIZE - x, (j + 0.5) * SIZE - z);
      if (d < this.radius + SIZE * 0.7 && !this.tiles.has(`${i},${j}`)) wanted.push({ i, j, d });
    }
    wanted.sort((a, b) => a.d - b.d);
    for (const { i, j } of wanted.slice(0, budget)) this.addTile(i, j);
    this.updateCovers(x, z);
    for (const [key, mesh] of this.tiles) {
      const [i, j] = key.split(',').map(Number);
      const isNear = (to: { x: number; z: number }) => Math.hypot((i + 0.5) * SIZE - to.x, (j + 0.5) * SIZE - to.z) < this.radius + SIZE * 2;
      const sheet = this.sheets.get(key);
      mesh.visible = isNear({ x, z });
      if (sheet) sheet.visible = mesh.visible;
      if (mesh.visible || isNear(this.home)) continue;
      if (sheet) { sheet.geometry.dispose(); this.group.remove(sheet); this.sheets.delete(key); }
      mesh.geometry.dispose();
      this.group.remove(mesh);
      this.tiles.delete(key);
    }
  }

  private updateCovers(x: number, z: number): void {
    const isNear = (s: number, reach: number) => { const p = this.road.at(s); return Math.hypot(p.x - x, p.z - z) < reach; };
    for (const note of this.road.notes) {
      if (note.kind !== 'tunnel' || note.end + COVER > this.road.end) continue;
      if (!this.covers.has(note.s) && isNear(note.s, this.radius)) this.addCover(note.s, 1);
      if (!this.covers.has(note.end) && isNear(note.end, this.radius)) this.addCover(note.end, -1);
    }
    for (const [s, mesh] of this.covers) {
      if (isNear(s, this.radius + SIZE * 2)) continue;
      mesh.geometry.dispose();
      this.group.remove(mesh);
      this.covers.delete(s);
    }
  }

  /** gate의 문에서 way(1이면 길이 나아가는 쪽) 쪽으로 터널 위에 산을 얹어요. */
  private addCover(gate: number, way: 1 | -1): void {
    const { road } = this, cols = (COVER_HALF * 2) / COVER_STEP, rows = COVER / COVER_STEP;
    const at: number[] = [], uv: number[] = [], color: number[] = [], index: number[] = [];
    for (let j = 0; j <= rows; j++) for (let i = 0; i <= cols; i++) {
      const lat = (i * COVER_STEP - COVER_HALF) * way, s = gate + Math.max(0.4, j * COVER_STEP) * way, p = road.at(s);
      const x = p.x + Math.cos(p.psi) * lat, z = p.z + Math.sin(p.psi) * lat;
      at.push(x, coverHeight(road, s, lat), z);
      uv.push(1, 0);
      color.push(1, 1, 1);
      if (i < cols && j < rows) { const k = j * (cols + 1) + i; index.push(k, k + 1, k + cols + 1, k + 1, k + cols + 2, k + cols + 1); }
    }
    const g = new THREE.BufferGeometry().setIndex(index);
    g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
    g.computeVertexNormals();
    const mesh = new THREE.Mesh(g, this.material);
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    this.covers.set(gate, mesh);
    this.group.add(mesh);
  }

  private addTile(ix: number, iz: number): void {
    const { road } = this;
    const cells = CELLS, g = this.grid.clone();
    const p = g.attributes.position as THREE.BufferAttribute, n = g.attributes.normal as THREE.BufferAttribute;
    // 가장자리 법선까지 이어지게 한 칸 넓은 격자로 높이를 한 번씩만 구해요.
    const step = SIZE / cells, row = cells + 3;
    const spots = Array.from({ length: row * row }, (_, i) => {
      const x = ix * SIZE + ((i % row) - 1) * step, z = iz * SIZE + (Math.floor(i / row) - 1) * step;
      const spot = road.survey(x, z);
      // survey는 4 m 간격으로 재서 가장 가까운 표본이 실제 길보다 최대 2 m 더 멀어요.
      if (spot.gap > 11.5 && spot.gap < 25 && !spot.tunnel) {
        // 솟기만 해요. 꺼지면 원래 높이에 심은 나무와 기둥이 떠요.
        spot.y += 0.29 * (1 - spot.yard) * smoothstep(11.5, 13, spot.gap) * smoothstep(25, 17, spot.gap) * (1 + noise2(x / 4, z / 5, 93));
      }
      return spot;
    });
    for (let i = 0; i < p.count; i++) {
      const at = (Math.floor(i / (cells + 1)) + 1) * row + (i % (cells + 1)) + 1;
      const { y, gap, tunnel, yard } = spots[at];
      // 길 메시 아래에서는 땅을 낮춰 비집고 올라오지 않게 해요. 터널은 벽에서 한 칸 떨어진 데까지 깊이 낮춰요.
      const floor = y - 1.8 * (1 - smoothstep(6.6, 9.4, gap)) - tunnel * 7 * (1 - smoothstep(8.5, 10.5, gap));
      p.setXYZ(i, p.getX(i) + (ix + 0.5) * SIZE, floor, p.getZ(i) + (iz + 0.5) * SIZE);
      const gx = (spots[at + 1].y - spots[at - 1].y) / (2 * step), gz = (spots[at + row].y - spots[at - row].y) / (2 * step);
      const l = 1 / Math.hypot(gx, 1, gz);
      n.setXYZ(i, -gx * l, l, -gz * l);
      const rim = smoothstep(9.6, 11.4, gap) * smoothstep(15, 12, gap);
      g.attributes.uv.setXY(i, 1 - yard, -rim);
    }
    g.computeBoundingSphere();
    const mesh = new THREE.Mesh(g, this.material);
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    this.tiles.set(`${ix},${iz}`, mesh);
    this.group.add(mesh);
    this.addSheet(`${ix},${iz}`, ix, iz, (i, j) => spots[(j + 1) * row + i + 1]);
  }

  /** 땅이 얼음보다 낮은 칸을 얼음으로 덮어요. 물가의 모양은 땅과 만나는 데서 저절로 나와요. */
  private addSheet(key: string, ix: number, iz: number, spot: (i: number, j: number) => { y: number; ice: number }): void {
    const at: number[] = [], step = SIZE / CELLS;
    for (let i = 0; i < CELLS; i++) for (let j = 0; j < CELLS; j++) {
      const corners = [spot(i, j), spot(i + 1, j), spot(i, j + 1), spot(i + 1, j + 1)], y = Math.max(...corners.map(({ ice }) => ice));
      if (!corners.some((c) => c.y < y)) continue;
      const x = ix * SIZE + i * step, z = iz * SIZE + j * step, far = x + step, low = z + step;
      at.push(x, y, z, x, y, low, far, y, z, far, y, z, x, y, low, far, y, low);
    }
    if (!at.length) return;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(at.map((_, i) => Number(i % 3 === 1)), 3));
    const sheet = new THREE.Mesh(g, this.ice);
    sheet.receiveShadow = true;
    sheet.matrixAutoUpdate = false;
    this.sheets.set(key, sheet);
    this.group.add(sheet);
  }
}

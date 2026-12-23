import { clamp, createRng, hash } from './random.ts';
import type { Road } from './road.ts';

export const CELL = 32;
export type Species = 'fir' | 'birch' | 'shrub';
export interface Tree { x: number; y: number; z: number; radius: number; scale: number; turn: number; lean: number; species: Species }

/** 숲을 바둑판 칸으로 나눠 필요한 칸만 심어요. 같은 길이면 늘 같은 나무예요. */
export class Forest {
  private readonly cells = new Map<string, Tree[]>();
  private readonly road: Road;
  constructor(road: Road) { this.road = road; }

  cell(ix: number, iz: number): Tree[] {
    const key = `${ix},${iz}`;
    let trees = this.cells.get(key);
    if (!trees) this.cells.set(key, (trees = this.plant(ix, iz)));
    return trees;
  }

  clear(keep: (ix: number, iz: number) => boolean): void {
    for (const key of this.cells.keys()) {
      const [ix, iz] = key.split(',').map(Number);
      if (!keep(ix, iz)) this.cells.delete(key);
    }
  }

  private plant(ix: number, iz: number): Tree[] {
    const { road } = this;
    const rng = createRng(Math.floor(hash(ix, iz, road.seed + 9) * 2 ** 32));
    const x0 = ix * CELL, z0 = iz * CELL;
    const near = road.samples.slice(road.firstBelow(z0 + CELL + 30), road.firstBelow(z0 - 30)).filter((p) => p.x > x0 - 40 && p.x < x0 + CELL + 40);
    const trees: Tree[] = [];
    const side = 6;
    for (let i = 0; i < side * side; i++) {
      // 칸을 다시 나눠 흩뿌리면 뭉치거나 휑한 곳이 줄어요.
      const x = x0 + (((i % side) + rng()) / side) * CELL;
      const z = z0 + ((Math.floor(i / side) + rng()) / side) * CELL;
      const roll = rng(), size = rng(), turn = rng() * Math.PI * 2, lean = (rng() - 0.5) * 0.09;
      let d2 = Infinity, birch = 0, tunnel = 0;
      for (const p of near) {
        const d = (p.x - x) ** 2 + (p.z - z) ** 2;
        if (d < d2) { d2 = d; birch = p.birch; tunnel = p.tunnel; }
      }
      const d = Math.sqrt(d2);
      if (d < 7.6 || (tunnel && d < 14)) continue;
      const y = road.hill(x, z) - 0.15;
      const species: Species = d < 11 && roll > 0.72 ? 'shrub' : roll < birch * 0.85 ? 'birch' : 'fir';
      const scale = species === 'fir' ? 0.55 + size * 0.75 : species === 'birch' ? 0.75 + size * 0.5 : 0.7 + size * 0.7;
      const radius = species === 'fir' ? 0.24 * scale : species === 'birch' ? 0.15 * scale : 0;
      trees.push({ x, y, z, radius, scale: clamp(scale, 0.5, 1.4), turn, lean, species });
    }
    return trees;
  }
}

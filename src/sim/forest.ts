import { clamp, createRng, hash } from './random.ts';
import { HOUSE_CLEAR, housesOf, thin } from './land.ts';
import { coverHeight, type Road, type Sample } from './road.ts';

export const CELL = 32;
type Species = 'fir' | 'birch' | 'shrub';
export interface Tree { x: number; y: number; z: number; radius: number; scale: number; turn: number; lean: number; species: Species; grade?: [number, number] }

/** 숲을 바둑판 칸으로 나눠 필요한 칸만 심어요. 같은 길이면 늘 같은 나무예요. */
export class Forest {
  private readonly cells = new Map<string, Tree[]>();
  private readonly road: Road;
  constructor(road: Road) { this.road = road; }

  /** 밑동 둘레의 땅이 x와 z 쪽으로 오르는 정도. 눈과 마른 풀이 지면을 따라가는 데 써요. */
  grade(tree: Tree): [number, number] {
    const { road } = this, { x, z } = tree, reach = 0.7;
    return tree.grade ??= [
      (road.hill(x + reach, z) - road.hill(x - reach, z)) / (2 * reach),
      (road.hill(x, z + reach) - road.hill(x, z - reach)) / (2 * reach),
    ];
  }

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
      let d2 = Infinity, tunnel = 0, s = 0, lat = 0, by: Sample | undefined;
      for (const p of near) {
        const d = (p.x - x) ** 2 + (p.z - z) ** 2;
        if (d < d2) { d2 = d; by = p; tunnel = p.tunnel; s = p.s; lat = (x - p.x) * Math.cos(p.psi) + (z - p.z) * Math.sin(p.psi); }
      }
      const d = Math.sqrt(d2);
      // 터널 위를 덮은 산에도 숲이 이어져요. 문 바로 위는 비워요.
      const cover = tunnel ? coverHeight(road, s, d) : -Infinity, isAbove = d < 14 && cover > -Infinity;
      if (isAbove ? cover < road.at(s).y + 11 : d < 7.6 || (tunnel && d < 14) || road.inYard(s, lat) > 0.3) continue;
      const land = road.survey(x, z);
      if (by && isBare(road, by, lat, x, z, land)) continue;
      const y = Math.max(land.y, cover) - 0.15;
      const species: Species = d < 11 && roll > 0.72 ? 'shrub' : roll < (by?.birch ?? 0) * 0.85 ? 'birch' : 'fir';
      const scale = species === 'fir' ? 0.55 + size * 0.75 : species === 'birch' ? 0.75 + size * 0.5 : 0.7 + size * 0.7;
      // 부딪힘은 위에서 본 자리로만 따져서, 위의 나무가 터널 안의 차를 막지 않게 해요.
      const radius = isAbove ? 0 : species === 'fir' ? 0.24 * scale : species === 'birch' ? 0.15 * scale : 0;
      trees.push({ x, y, z, radius, scale: clamp(scale, 0.5, 1.4), turn, lean, species });
    }
    return trees;
  }
}

/** 땅마다 나무를 솎는 정도. 호수는 물가 쪽 비탈만 비워서 길에서 얼음이 보여요. */
const THINNED = { forest: 0, field: 0.97, lake: 0.93, village: 0.62 };

/** 나무가 없는 자리: 얼음 위, 집 둘레, 솎아 낸 땅 */
function isBare(road: Road, { land, ease, across }: Sample, lat: number, x: number, z: number, ground: { y: number; ice: number }): boolean {
  if (ground.y < ground.ice + 0.6) return true;
  if (land.kind === 'lake' && (Math.sign(lat) !== land.side || Math.abs(lat) > across)) return false;
  if (thin(x, z, road.seed) < ease * THINNED[land.kind]) return true;
  return housesOf(road, land).some((house) => Math.hypot(house.x - x, house.z - z) < HOUSE_CLEAR);
}

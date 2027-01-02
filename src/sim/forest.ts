import { clamp, createRng, hash, noise2 } from './random.ts';
import { HOUSE_CLEAR, housesOf, thin } from './land.ts';
import { coverHeight, type Road, type Sample } from './road.ts';

export const CELL = 32;
/** sapling은 길가에 저절로 난 어린 전나무예요. 밟고 지나가니 shrub처럼 부딪히지 않아요. */
type Species = 'fir' | 'birch' | 'shrub' | 'sapling';
export interface Tree { x: number; y: number; z: number; radius: number; scale: number; turn: number; lean: number; species: Species; /** 길 가운데에서 떨어진 거리(m) */ away: number; grade?: [number, number] }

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
      // 길보다 낮은 비탈의 어린나무는 난간에 가려 안 보이니 덤불로 둬요.
      const isSprouting = d < 11 && roll > 0.72 && !isAbove && by && y > by.y - 1.6 && noise2(x / 24, z / 24, road.seed + 5) > -0.25;
      const species: Species = isSprouting ? 'sapling' : d < 11 && roll > 0.72 ? 'shrub' : roll < (by?.birch ?? 0) * 0.85 ? 'birch' : 'fir';
      const scale = species === 'fir' ? 0.55 + size * 0.75 : species === 'birch' ? 0.75 + size * 0.5 : 0.7 + size * 0.7;
      // 부딪힘은 위에서 본 자리로만 따져서, 위의 나무가 터널 안의 차를 막지 않게 해요.
      const radius = isAbove ? 0 : species === 'fir' ? 0.24 * scale : species === 'birch' ? 0.15 * scale : 0;
      trees.push({ x, y, z, radius, scale: clamp(scale, 0.5, 1.4), turn, lean, species, away: d });
      if (isSprouting && by) this.sprout(trees, trees[trees.length - 1], by, lat, near);
    }
    return trees;
  }

  /** 어린나무는 볕이 드는 숲 가장자리에 무리 지어 나요. 길에서 먼 쪽으로 흩고, 되돌아오는 굽이의 차도에도 안 들어가요. */
  private sprout(trees: Tree[], first: Tree, by: Sample, lat: number, near: readonly Sample[]): void {
    const { road } = this, { psi, s } = by, side = Math.sign(lat);
    for (let i = 1, count = 2 + Math.floor(hash(first.x * 9, first.z * 9, 61) * 4); i <= count; i++) {
      const out = side * (0.3 + hash(first.x * 9, first.z * 9, 61 + i) * 3.2), on = (hash(first.x * 9, first.z * 9, 71 + i) - 0.5) * 6;
      if (road.inYard(s, lat + out) > 0.3) continue;
      const x = first.x + Math.cos(psi) * out + Math.sin(psi) * on, z = first.z + Math.sin(psi) * out - Math.cos(psi) * on;
      const away = Math.sqrt(near.reduce((least, p) => Math.min(least, (p.x - x) ** 2 + (p.z - z) ** 2), Infinity));
      const land = road.survey(x, z);
      if (away < 7.6 || isBare(road, by, lat + out, x, z, land)) continue;
      trees.push({ x, y: land.y - 0.15, z, radius: 0, scale: 1, turn: i * 2.4 + first.turn, lean: 0, species: 'sapling', away });
    }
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

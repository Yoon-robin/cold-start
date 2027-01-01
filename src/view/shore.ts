import * as THREE from 'three';
import type { Land } from '../sim/land.ts';
import { hash } from '../sim/random.ts';
import type { Road } from '../sim/road.ts';
import { frame } from './fixtures.ts';
import { SHINE } from './snowfall.ts';
import { paintGlow } from './textures.ts';

/** 호수 건너편 물가에 켜진 불의 수와, 보이기 시작하는 거리(m) */
export const FAR_LIGHTS = 9;
const SEEN = 330;

/** 언 호수 건너 마을의 불빛. 얼음에 길게 비친 모습은 얼음 재질이 같은 자리로 그려요(snow.ts). */
export class Shore {
  readonly group = new THREE.Group();
  readonly lights = { uFar: { value: Array.from({ length: FAR_LIGHTS }, () => new THREE.Vector3(0, -1000, 0)) }, uFarTint: { value: Array.from({ length: FAR_LIGHTS }, () => new THREE.Color(0)) } };
  private readonly sprites: THREE.Sprite[];
  private readonly tints: THREE.Color[] = [];
  private land: Land | null = null;
  private road: Road | null = null;

  constructor() {
    const map = paintGlow();
    this.sprites = Array.from({ length: FAR_LIGHTS }, () => new THREE.Sprite(new THREE.SpriteMaterial({ map, ...SHINE, depthWrite: false, fog: false })));
    this.group.add(...this.sprites);
  }

  /** dim은 눈보라가 덮은 만큼 1에서 0으로 */
  update(road: Road, s: number, dim: number): void {
    // 다른 길로 옮기면 지난 길의 불빛을 걷어요.
    if (road !== this.road) { this.road = road; this.land = null; }
    const land = [road.at(s).land, road.at(s + 260).land].find((land) => land.kind === 'lake');
    if (land && land !== this.land) this.place(road, land);
    const near = this.land ? Math.max(0, this.land.from - s, s - this.land.to) : Infinity, seen = Math.min(1, Math.max(0, (SEEN - near) / 120)) * dim;
    this.group.visible = seen > 0;
    this.sprites.forEach((sprite, i) => {
      const tint = this.tints[i];
      if (tint) (sprite.material as THREE.SpriteMaterial).color.copy(tint).multiplyScalar(2.4 * seen);
      this.lights.uFarTint.value[i].copy(tint ?? sprite.material.color).multiplyScalar(tint ? seen : 0);
    });
  }

  private place(road: Road, land: Land): void {
    this.land = land;
    road.extend(land.to + 120);
    this.sprites.forEach((sprite, i) => {
      const p = road.at(land.from + 15 + (land.to - land.from - 30) * (i + hash(i, 1, road.seed) * 0.8) / FAR_LIGHTS);
      sprite.position.copy(frame(p, land.side * (p.across + 7 + hash(i, 2, road.seed) * 5))(0, 0));
      sprite.position.y = Math.max(land.level, road.hill(sprite.position.x, sprite.position.z)) + 2.2 + hash(i, 3, road.seed) ** 2 * 3.5;
      sprite.scale.setScalar(4.5 + hash(i, 4, road.seed) * 4);
      const roll = hash(i, 6, road.seed);
      (this.tints[i] ??= new THREE.Color()).setRGB(...(roll < 0.6 ? [1, 0.62, 0.26] : roll < 0.85 ? [0.8, 0.9, 1] : [1, 0.24, 0.12]) as [number, number, number]).multiplyScalar(0.9 + hash(i, 7, road.seed) * 1.3);
      this.lights.uFar.value[i].copy(sprite.position);
    });
  }
}

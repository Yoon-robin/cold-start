import * as THREE from 'three';
import { CAR, type Car } from '../sim/car.ts';
import { clamp, lerp } from '../sim/random.ts';
import type { Road } from '../sim/road.ts';
import type { Leader } from './other.ts';

/** 1 m를 몇 칸에 적고, 몇 칸을 두는지. 다 차면 가장 먼 곳부터 덮어써요. */
const FINE = 4, COLUMNS = 512;
/** 자국이 남는 길이(m) */
export const RUT_REACH = COLUMNS / FINE;
/** 내 바퀴 넷(앞왼, 앞오, 뒤왼, 뒤오)과 앞차의 두 줄 */
export const RUT_ROWS = 6;
/** 바퀴가 눈을 누르는 너비의 반과 길이의 반(m) */
const TREAD = 0.1, PATCH = 0.13;
const GAUGE = 0.78;

/** 바퀴가 눈길에 남긴 자국. 바퀴마다 길을 따라 지나간 자리를 적어 두면 길바닥 셰이더(snow.ts)가 그려요. 한 칸은 [길 가운데에서 떨어진 거리, 너비의 반, 눌린 정도, 옆으로 밀린 정도(오른쪽이 +)]예요. */
export class Ruts {
  readonly texture: THREE.DataTexture;
  /** 내 차와 앞차의 자국이 어디까지 왔는지(길을 따라 잰 m) */
  readonly ends = { value: new THREE.Vector2(-1e4, -1e4) };
  private readonly data = new Uint16Array(COLUMNS * RUT_ROWS * 4);
  private readonly last: ([s: number, lat: number] | null)[] = Array.from({ length: RUT_ROWS }, () => null);
  /** 줄마다 가장 멀리 간 칸 */
  private readonly tops: number[] = Array<number>(RUT_ROWS).fill(-Infinity);

  constructor() {
    this.texture = new THREE.DataTexture(this.data, COLUMNS, RUT_ROWS, THREE.RGBAFormat, THREE.HalfFloatType);
    this.texture.wrapS = THREE.RepeatWrapping;
    this.texture.magFilter = this.texture.minFilter = THREE.LinearFilter;
    this.texture.needsUpdate = true;
  }

  /** 내 차가 서 있는 자리까지 곧게 몰고 온 자국을 깔아요. 앞차의 자국은 지워요. */
  lay(car: Car, road: Road, near: number): void {
    this.data.fill(0);
    this.last.fill(null);
    this.tops.fill(-Infinity);
    this.ends.value.setScalar(-1e4);
    for (const [row, { s, lat }] of this.wheels(car, road, near).entries()) {
      this.press(row, 0, s - RUT_REACH + 4, lat, TREAD, 0);
      this.press(row, 0, s, lat, TREAD, 0);
    }
  }

  /** 내 차가 이번 장면에 지나간 자리를 눌러요. */
  roll(car: Car, road: Road, near: number): void {
    for (const [row, { s, lat, slip }] of this.wheels(car, road, near).entries()) {
      // 옆으로 미끄러지는 바퀴는 누운 만큼 넓게 쓸고, 눈을 밀려나는 쪽에 쌓아요.
      const skew = Math.min(1, Math.abs(slip) / Math.max(1, Math.hypot(car.vx, car.vy)));
      this.press(row, 0, s, lat, lerp(TREAD, PATCH + 0.03, skew), clamp(slip / 4, -1, 1));
    }
  }

  /** 앞차의 뒷바퀴가 지나간 자리. 길 바닥만 고쳐 그리는 것이라 두 줄이면 돼요. */
  follow({ s, lat, turn }: Leader): void {
    for (const side of [-1, 1]) this.press(side < 0 ? 4 : 5, 1, s - CAR.rear, lat + side * GAUGE - Math.sin(turn) * CAR.rear, TREAD, 0);
  }

  private wheels(car: Car, road: Road, near: number) {
    const s = Math.sin(car.psi), c = Math.cos(car.psi);
    return [0, 1, 2, 3].map((i) => {
      const right = i % 2 ? GAUGE : -GAUGE, isFront = i < 2, ahead = isFront ? CAR.front : -CAR.rear;
      const spot = road.locate(car.x + s * ahead + c * right, car.z - c * ahead + s * right, near);
      const across = car.vy + ahead * car.r;
      return { s: spot.s, lat: spot.lat, slip: isFront ? across * Math.cos(car.steer) - car.vx * Math.sin(car.steer) : across };
    });
  }

  private press(row: number, who: 0 | 1, s: number, lat: number, half: number, toss: number): void {
    const ends = this.ends.value, before = this.last[row] ?? [s, lat];
    // 새로 나타났거나 길 위로 되돌려 놓은 차는 앞자리와 잇지 않아요.
    const [from, start] = Math.abs(s - before[0]) > RUT_REACH || Math.abs(lat - before[1]) > 1.5 ? [s, lat] : before;
    const a = Math.floor(from * FINE), b = Math.floor(s * FINE), step = b < a ? -1 : 1;
    for (let i = a; i !== b + step; i += step) this.write(row, i, b === a ? lat : lerp(start, lat, (i - a) / (b - a)), half, 1, toss);
    // 한 바퀴 돌아온 옛 자국이 바퀴 바로 앞에 이어지지 않게 비워요.
    if (b > this.tops[row]) for (const i of [1, 2, 3]) this.write(row, (this.tops[row] = b) + i, lat, half, 0, 0);
    ends.setComponent(who, Math.max(ends.getComponent(who), s));
    this.last[row] = [s, lat];
    this.texture.needsUpdate = true;
  }

  private write(row: number, column: number, lat: number, half: number, depth: number, toss: number): void {
    const at = (row * COLUMNS + (((column % COLUMNS) + COLUMNS) % COLUMNS)) * 4;
    [lat, half, depth, toss].forEach((value, i) => { this.data[at + i] = THREE.DataUtils.toHalfFloat(value); });
  }
}

import * as THREE from 'three';
import type { Drive } from '../sim/drive.ts';
import { clamp, lerp } from '../sim/random.ts';

/** 차 뒤로 떨어진 거리와 높이, 바라보는 곳(차 앞쪽 거리와 높이). 단위는 m */
const BACK = 5.6, UP = 1.75, AIM = { ahead: 4, up: 0.95 };
/** 미끄러지는 쪽으로 카메라가 따라 도는 몫. 1이면 나아가는 쪽만 봐서 차가 완전히 옆으로 눕고, 0이면 뒤꽁무니만 보여요. */
const DRIFT = 0.55;
/** 1초에 따라붙는 빠르기: 도는 각도, 떨어진 거리, 높이 */
const EASE = { yaw: 6.5, back: 2.5, rise: 9 };
/** 터널 벽에 부딪히지 않는 옆 거리(m)와, 눈둑에 묻히지 않는 높이(m) */
const WALL = 3.6, CLEAR = 0.9;

/** 터널 안이면 벽에 묻히지 않는 데까지 안쪽으로 옮긴 자리 */
export function keepInside(drive: Drive, x: number, z: number): { x: number; z: number } {
  const here = drive.road.locate(x, z, drive.spot.index), p = drive.road.at(here.s), over = p.tunnel ? here.lat - clamp(here.lat, -WALL, WALL) : 0;
  return { x: x - Math.cos(p.psi) * over, z: z - Math.sin(p.psi) * over };
}

const wrap = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle));

/** 달리는 차를 뒤에서 따라가는 카메라. 차가 돌면 조금 늦게 따라 돌아서, 미끄러질 때 차의 옆이 보여요. */
export class Chase {
  private yaw = 0;
  private back = BACK;
  private rise = 0;
  private isFresh = true;

  /** 다른 자리로 옮겼을 때 늦게 따라오지 않고 바로 뒤에 서요. */
  settle(): void { this.isFresh = true; }

  /** y는 차체의 높이, around는 둘러보느라 돌린 각도(rad) */
  follow(drive: Drive, y: number, around: number, dt: number): { at: THREE.Vector3; to: THREE.Vector3 } {
    const { car, speed } = drive;
    // 후진하거나 거의 서 있을 때의 나아가는 쪽은 믿을 수 없어요.
    const slide = car.vx > 1 ? clamp(Math.atan2(car.vy, car.vx), -1.1, 1.1) * clamp((speed - 2) / 6, 0, 1) : 0;
    const yaw = car.psi + slide * DRIFT, back = BACK + clamp(speed / 40, 0, 1) * 0.7 + clamp(car.ax * 0.07, -0.6, 0.45);
    const near = (rate: number) => this.isFresh ? 1 : 1 - Math.exp(-rate * dt);
    this.yaw = this.isFresh ? yaw : wrap(this.yaw + wrap(yaw - this.yaw) * near(EASE.yaw));
    this.back += (back - this.back) * near(EASE.back);
    const look = this.yaw - around, s = Math.sin(look), c = Math.cos(look);
    const { x, z } = keepInside(drive, car.x - s * this.back, car.z + c * this.back);
    const ground = drive.height(x, z), front = drive.height(car.x + s * AIM.ahead, car.z - c * AIM.ahead);
    // 비탈을 따라 기울되, 뒤의 턱과 눈둑을 넘을 때마다 출렁이지 않게 천천히 맞춰요.
    const rise = Math.max(lerp(y, ground, 0.6) + UP, ground + CLEAR) - y;
    this.rise += (rise - this.rise) * near(EASE.rise);
    this.isFresh = false;
    return {
      at: new THREE.Vector3(x, Math.max(y + this.rise, ground + CLEAR * 0.6), z),
      to: new THREE.Vector3(car.x + s * AIM.ahead, lerp(y, front, 0.6) + AIM.up, car.z - c * AIM.ahead),
    };
  }
}

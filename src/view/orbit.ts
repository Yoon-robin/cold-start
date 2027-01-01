import * as THREE from 'three';
import type { Drive } from '../sim/drive.ts';
import { clamp } from '../sim/random.ts';
import { keepInside } from './chase.ts';
import { canSee } from './shots.ts';

/** 차에서 떨어질 수 있는 거리(m) */
export const FAR = { least: 3.5, most: 25 } as const;
/** 올려다보고 내려다볼 수 있는 각(rad) */
const RISE = { least: -0.12, most: 1.35 } as const;
/** 바라보는 곳의 높이와, 눈에 묻히지 않는 카메라의 높이(m) */
const AIM = 0.62, CLEAR = 0.28;
/** 처음 서는 쪽(차 앞에서 시계 방향, rad). 비탈에 가리면 다음 것을 써요. */
const FIRST = [-0.62, 0.62, -2.4, 2.4] as const;
/** 가장 넓게 볼 때의 세로 시야 절반의 탄젠트. 세로 화면에서 더 넓히면 차가 휘어 보여요. */
const WIDEST = 1.2;

/** 멈춰 세운 차 둘레를 도는 카메라. 사진기처럼 거리와 렌즈와 셔터를 골라요. */
export class Orbit {
  /** 차에서 떨어진 거리(m) */
  far = 7.5;
  /** 렌즈의 초점 거리(mm). 짧은 변이 24 mm인 필름에 맞춘 값이에요. */
  lens = 35;
  /** 셔터가 열려 있는 시간(초). 길수록 배경이 흘러요. */
  open = 1 / 60;
  private turn = 0;
  private rise = 0.1;

  constructor(drive: Drive) {
    this.turn = FIRST.find((turn) => { this.turn = turn; return canSee(drive, this.place(drive, drive.height(drive.car.x, drive.car.z), 1).at); }) ?? FIRST[0];
  }

  /** 카메라를 만진 적이 있는지 견줄 때 써요. 같으면 같은 사진이에요. */
  get look(): string { return [this.turn, this.rise, this.far, this.lens, this.open].join(); }

  /** 카메라를 시계 방향으로 turn, 위로 rise만큼(rad) 옮겨요. */
  swing(turn: number, rise: number): void {
    this.turn = (this.turn + turn) % (2 * Math.PI);
    this.rise = clamp(this.rise + rise, RISE.least, RISE.most);
  }

  /** 거리를 몇 배로 바꿔요. */
  move(times: number): void { this.far = clamp(this.far * times, FAR.least, FAR.most); }

  /** y는 차체의 높이예요. tan은 세로 시야 절반의 탄젠트예요. */
  place(drive: Drive, y: number, aspect: number): { at: THREE.Vector3; to: THREE.Vector3; tan: number } {
    const { car } = drive, way = car.psi + this.turn, flat = Math.cos(this.rise) * this.far, to = new THREE.Vector3(car.x, y + AIM, car.z);
    const { x, z } = keepInside(drive, car.x + Math.sin(way) * flat, car.z - Math.cos(way) * flat);
    return { at: new THREE.Vector3(x, Math.max(to.y + Math.sin(this.rise) * this.far, drive.height(x, z) + CLEAR), z), to, tan: Math.min(WIDEST, 12 / this.lens / Math.min(1, aspect)) };
  }
}

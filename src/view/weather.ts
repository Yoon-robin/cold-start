import * as THREE from 'three';

/** 하늘과 그 하늘이 비추는 빛. 밝기는 모두 같은 자로 재요(전조등이 비춘 가까운 눈이 1쯤). */
export interface Weather {
  /** 메뉴에서 길 번호 옆에 적는 이름 */
  name: string;
  /** 먼 데가 묻히는 빛깔과 짙기 */
  fog: THREE.Color; haze: number;
  /** 하늘 전체에서 오는 빛과 달이나 해 쪽에서 오는 빛 */
  hemi: { sky: number; ground: number; power: number }; moon: { color: number; power: number };
  /** 달이 또렷한 그림자를 던지는 정도 0..1. 구름이나 눈이 가리면 사방으로 퍼져서 그림자가 없어요. */
  shade: number;
  /** 내리는 눈의 양 0..1 */
  flakes: number;
  /** 구름이 걷힌 정도와 동틀 무렵인 정도 0..1 */
  bare: number; dawn: number;
  /** 멀리 선 물건의 색(pasture.ts) */
  far: THREE.Color;
  /** 등이 없어도 차에 닿는 하늘빛(가로등과 같은 자)과, 그것만으로 차가 보이는 정도 0..1 */
  air: THREE.Color; lit: number;
}

const WEATHERS: readonly Weather[] = [
  {
    name: '달밤', fog: new THREE.Color(0.030, 0.050, 0.087), haze: 0.0065, hemi: { sky: 0x7f95c0, ground: 0x2a2f3a, power: 0.34 }, moon: { color: 0xa9bfe6, power: 2.7 },
    shade: 1, flakes: 0.06, bare: 1, dawn: 0, far: new THREE.Color(0.100, 0.145, 0.220), air: new THREE.Color(0.009, 0.0125, 0.0195), lit: 0.75,
  },
  {
    name: '눈 오는 밤', fog: new THREE.Color(0.0040, 0.0044, 0.0050), haze: 0.0145, hemi: { sky: 0x8a93a3, ground: 0x2a2c30, power: 0.045 }, moon: { color: 0xb4bccc, power: 0.07 },
    shade: 0, flakes: 1, bare: 0, dawn: 0, far: new THREE.Color(0.0065, 0.0070, 0.0078), air: new THREE.Color(0.0011, 0.0014, 0.0018), lit: 0,
  },
  {
    name: '새벽', fog: new THREE.Color(0.106, 0.126, 0.166), haze: 0.0055, hemi: { sky: 0x8399c2, ground: 0x3b4153, power: 0.76 }, moon: { color: 0xd2c6bb, power: 0.28 },
    shade: 0, flakes: 0.3, bare: 0.4, dawn: 1, far: new THREE.Color(0.126, 0.146, 0.186), air: new THREE.Color(0.0155, 0.0195, 0.0270), lit: 1,
  },
];

/** 길 번호가 하늘도 정해요. 날짜가 곧 길 번호라서 날마다 바뀌어요. */
export const weatherOf = (code: number): Weather => WEATHERS[code % WEATHERS.length];

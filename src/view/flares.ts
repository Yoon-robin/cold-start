import * as THREE from 'three';
import { SPRINT } from '../sim/drive.ts';
import { noise1 } from '../sim/random.ts';
import { START, STEP, type Road } from '../sim/road.ts';
import type { Burst } from './burst.ts';
import type { Lamp } from './roadside.ts';
import { SHINE } from './snowfall.ts';
import { paintGlow } from './textures.ts';

/** 길가의 불꽃 신호와 관중의 불꽃이 내는 빛 */
export const RED = new THREE.Color(1, 0.075, 0.035);
const LAT = 4;
const LENGTH = 0.42;

/** 정상 문 양쪽 눈에 꽂힌 도로용 불꽃 신호. 문을 지나는 순간 붉은 빛이 차 안을 훑고 지나가요. */
export class Flares {
  readonly group = new THREE.Group();
  private readonly tips = [new THREE.Vector3(), new THREE.Vector3()];
  private readonly glow = new THREE.SpriteMaterial({ map: paintGlow(), ...SHINE, depthWrite: false, fog: true });

  constructor() {
    const stick = new THREE.CylinderGeometry(0.018, 0.018, LENGTH, 8).translate(0, -LENGTH / 2, 0);
    const paper = new THREE.MeshStandardMaterial({ color: 0x8f1a14, roughness: 0.8 });
    const core = new THREE.SpriteMaterial({ map: this.glow.map, color: new THREE.Color(26, 9, 6), ...SHINE, depthWrite: false, fog: true });
    for (const tip of this.tips) {
      const flare = new THREE.Group().add(new THREE.Mesh(stick, paper), new THREE.Sprite(this.glow), new THREE.Sprite(core));
      flare.children[1].scale.setScalar(3.4);
      flare.children[2].scale.setScalar(0.34);
      flare.position.copy(tip);
      this.group.add(flare);
    }
  }

  place(road: Road): void {
    road.extend(SPRINT + 20);
    const p = road.at(SPRINT);
    this.tips.forEach((tip, i) => {
      const lat = i ? LAT : -LAT, x = p.x + Math.cos(p.psi) * lat, z = p.z + Math.sin(p.psi) * lat;
      tip.set(x, road.height(x, z, road.locate(x, z, Math.round((SPRINT - START) / STEP))) + LENGTH - 0.08, z);
      this.group.children[i].position.copy(tip);
    });
  }

  /** 불꽃이 내는 빛. dim(0..1)만큼 낮춰요. 흔들림을 끈 사람에게는 깜박이지 않아요. */
  burn(dt: number, now: number, s: number, burst: Burst, shake: number, dim: number): Lamp[] {
    this.group.visible = Math.abs(s - SPRINT) < 220;
    if (!this.group.visible) return [];
    // 세기가 아니라 색을 낮춰야 연기와 눈송이가 받는 빛도 같이 줄어요.
    const color = RED.clone().multiplyScalar(dim), lamps = this.tips.map((tip, i) => {
      const power = 1 + (noise1(now * 13, 21 + i) * 0.22 + noise1(now * 31, 31 + i) * 0.12) * shake;
      if (Math.abs(s - SPRINT) < 90) burst.burn(tip, dt);
      // 심지 바로 옆 눈이 하얗게 타지 않게 빛은 조금 위에 둬요.
      return { at: tip.clone().setY(tip.y + 0.5), color, power: 13 * power, d: Math.abs(s - SPRINT) };
    });
    this.glow.color.copy(color).multiplyScalar(lamps[0].power / 13 * 1.3);
    return lamps;
  }
}

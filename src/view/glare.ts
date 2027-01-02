import * as THREE from 'three';
import { clamp, lerp } from '../sim/random.ts';
import { LED } from './beam.ts';
import { SHINE } from './snowfall.ts';

/** 브레이크등의 번짐과, 안 밟았을 때 남는 몫 */
const TAIL = new THREE.Color(1.5, 0.06, 0.035), REST = 0.2;
/** 렌즈 속에서 번지는 것이라 크기가 차가 아니라 화면을 따라가요: 한가운데와 둘레의 크기를 거리로 나눈 값, 코앞에서의 크기(m), 세기 */
const SPOTS = [{ size: 0.1, least: 1.2, power: 7 }, { size: 0.9, least: 7, power: 0.34 }] as const;

/** 길가의 카메라를 마주 본 랠리차의 등. 경기 영상에서는 등이 차의 앞을 다 가릴 만큼 하얗게 번지고 둘레의 공기까지 뿌예져요(docs/REALISM.md). 차체에 붙여 써요. */
export class Glare {
  readonly group = new THREE.Group();
  private readonly front: THREE.Sprite[];
  private readonly tail: THREE.SpriteMaterial;

  constructor(map: THREE.Texture) {
    const glow = () => new THREE.SpriteMaterial({ map, ...SHINE, depthWrite: false, depthTest: false, fog: false });
    this.front = SPOTS.map(() => new THREE.Sprite(glow()));
    for (const spot of this.front) spot.position.set(0, 0.86, -1.9);
    this.tail = glow();
    this.tail.depthTest = true;
    for (const x of [-0.6, 0.6]) {
      const spot = new THREE.Sprite(this.tail);
      spot.position.set(x, 0.88, 2.2);
      spot.scale.setScalar(1.5);
      this.group.add(spot);
    }
    this.group.add(...this.front);
  }

  /** eye는 카메라의 자리, ahead는 차가 보는 쪽, beam은 전조등의 세기 0..1, brake는 밟은 정도예요. */
  update(eye: THREE.Vector3, ahead: THREE.Vector3, beam: number, brake: number): void {
    const way = eye.clone().sub(this.group.getWorldPosition(new THREE.Vector3())), far = way.length(), faced = clamp((way.dot(ahead) / far - 0.5) / 0.46, 0, 1) ** 2 * beam;
    for (const [i, { size, least, power }] of SPOTS.entries()) {
      const spot = this.front[i];
      spot.visible = faced > 0.002;
      spot.scale.set(1.35, 1, 1).multiplyScalar(least + size * far);
      spot.material.color.copy(LED).multiplyScalar(power * faced);
    }
    this.tail.color.copy(TAIL).multiplyScalar(lerp(REST, 1, brake) * Math.min(1, beam * 2.3));
  }
}

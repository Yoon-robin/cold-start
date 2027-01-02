import * as THREE from 'three';
import { clamp, createRng, lerp, noise2 } from '../sim/random.ts';
import { LED } from './beam.ts';
import { pods } from './rally.ts';
import { SHINE } from './snowfall.ts';

/** 브레이크등의 번짐과, 안 밟았을 때 남는 몫 */
const TAIL = new THREE.Color(1.5, 0.06, 0.035), REST = 0.2;
/** 번지는 등: 옆과 위의 자리(m), 세기, 겨눈 쪽에서 벗어나도 밝은 폭(라디안). 좁은 등은 카메라를 지나치는 순간에만 확 타올라서 여섯이 저마다 다르게 번져요. */
const LAMPS = [...pods.map(([x, , , power], i) => [x, 0.78, power, [0.5, 0.17, 0.24, 0.4][i]]), [-0.63, 0.58, 0.34, 0.3], [0.63, 0.58, 0.4, 0.34]];
/** 렌즈 속에서 번지는 것이라 크기가 차가 아니라 화면을 따라가요: 거리로 나눈 크기, 코앞에서의 크기(m), 세기. 등 하나하나와, 그 빛을 모두 더한 만큼 둘레가 뿌예지는 막이에요. */
const CORE = { size: 0.13, least: 1.2, power: 7 }, VEIL = { size: 0.75, least: 5.5, power: 0.11 };

/** 번짐 한 장. 렌즈에 묻은 물때와 긁힌 자국이 빛을 길이가 다른 가는 살(count개)로 찢고, 둘레는 얼룩져요(rough). 매끈한 동그라미는 그려 넣은 것처럼 보여요. */
function paintBurst(size: number, count: number, core: number, rough: number): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4), rng = createRng(213);
  const rays = Array.from({ length: count }, () => { const a = rng() * 6.283; return { c: Math.cos(a), s: Math.sin(a), long: 0.05 + 0.25 * rng() ** 2, power: 0.02 + 0.26 * rng() ** 3, wide: 0.004 + 0.008 * rng() }; });
  for (let i = 0; i < size * size; i++) {
    const x = ((i % size) + 0.5) / size * 2 - 1, y = Math.floor(i / size + 0.5 / size) / size * 2 - 1, r = Math.min(1, Math.hypot(x, y));
    let light = 1 / (1 + (r / core) ** 1.9) * (1 + (rough && rough * clamp(r * 5, 0, 1) * (noise2(x * 3.1, y * 4.3, 7) + 0.6 * noise2(x * 8, y * 9, 9))));
    for (const ray of rays) {
      const off = (x * ray.s - y * ray.c) / ray.wide;
      if (off * off < 9 && x * ray.c + y * ray.s > 0) light += ray.power * Math.exp(-off * off - r / ray.long);
    }
    // 세기를 색과 투명도에 반씩 나눠 담아요(textures.ts의 paintGlow).
    const half = Math.sqrt(clamp(light * (1 - r) ** 2, 0, 1));
    data.fill(255 * half ** (1 / 2.2), i * 4, i * 4 + 3);
    data[i * 4 + 3] = 255 * half;
  }
  const map = new THREE.DataTexture(data, size, size);
  Object.assign(map, { colorSpace: THREE.SRGBColorSpace, magFilter: THREE.LinearFilter, minFilter: THREE.LinearMipmapLinearFilter, generateMipmaps: true, needsUpdate: true });
  return map;
}

/** 길가의 카메라를 마주 본 랠리차의 등. 경기 영상에서는 등이 차의 앞을 다 가릴 만큼 하얗게 번지고 둘레의 공기까지 뿌예져요(docs/REALISM.md). 차체에 붙여 써요. */
export class Glare {
  readonly group = new THREE.Group();
  private readonly front: THREE.Sprite[];
  private readonly veil: THREE.Sprite;
  private readonly tail: THREE.SpriteMaterial;

  constructor(glow: THREE.Texture) {
    const burst = paintBurst(256, 46, 0.05, 0), shine = (map: THREE.Texture, depthTest = false) => new THREE.SpriteMaterial({ map, ...SHINE, depthWrite: false, depthTest, fog: false });
    this.tail = shine(glow, true);
    for (const x of [-0.6, 0.6]) {
      const spot = new THREE.Sprite(this.tail);
      spot.position.set(x, 0.88, 2.2);
      spot.scale.setScalar(1.5);
      this.group.add(spot);
    }
    this.front = LAMPS.map(([x, y], i) => {
      const spot = new THREE.Sprite(shine(burst));
      spot.position.set(x, y, -2);
      spot.material.rotation = i * 2.4;
      return spot;
    });
    this.veil = new THREE.Sprite(shine(paintBurst(96, 0, 0.16, 0.8)));
    this.veil.position.set(0.1, 1, -1.9);
    this.group.add(...this.front, this.veil);
  }

  /** eye는 카메라의 자리, ahead는 차가 보는 쪽, beam은 전조등의 세기 0..1, brake는 밟은 정도예요. */
  update(eye: THREE.Vector3, ahead: THREE.Vector3, beam: number, brake: number): void {
    const way = eye.clone().sub(this.group.getWorldPosition(new THREE.Vector3())), far = way.length(), along = way.dot(ahead) / far, off = Math.acos(clamp(along, -1, 1));
    const faced = clamp((along - 0.5) / 0.46, 0, 1) ** 2 * beam;
    let sum = 0;
    for (const [i, [, , power, wide]] of LAMPS.entries()) {
      const spot = this.front[i], light = power * lerp(0.45, 1, Math.exp(-((off / wide) ** 2)));
      sum += light;
      spot.visible = faced > 0.002;
      spot.scale.setScalar((CORE.least + CORE.size * far) * (0.25 + 1.5 * light));
      spot.material.color.copy(LED).multiplyScalar(CORE.power * light * faced);
    }
    this.veil.visible = faced > 0.002;
    this.veil.scale.set(1.5, 1, 1).multiplyScalar(VEIL.least + VEIL.size * far);
    this.veil.material.color.copy(LED).multiplyScalar(VEIL.power * sum * faced);
    this.tail.color.copy(TAIL).multiplyScalar(lerp(REST, 1, brake) * Math.min(1, beam * 2.3));
  }
}

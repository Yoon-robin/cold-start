import * as THREE from 'three';
import { TUNNEL_REACH } from './haze.ts';
import { LAMPS, SHINE, TRAIL, type SnowLight } from './snowfall.ts';

/** 등에서 이만큼(m) 안의 눈송이를 그려요. */
const REACH = 6.5;
/** 눈송이 한 겹마다 등에서 떨어진 깊이, 칸의 크기, 가장 큰 송이의 반지름(m). 칸마다 한 송이예요. 잔 눈이 안개처럼 촘촘히 깔리고 굵은 송이는 드문드문해요. 비슷한 점만 뿌리면 유리구슬 속의 눈처럼 보여요. */
const LAYERS = [[0.2, 0.075, 0.007], [-0.7, 0.11, 0.0085], [1.1, 0.16, 0.011], [-1.8, 0.27, 0.017], [2.4, 0.5, 0.03]] as const;
/** 등의 세기(칸델라)에서 눈송이의 밝기로 옮기는 값 */
const SPARKLE = 0.3;

/**
 * 등불 둘레에서 빛을 받아 반짝이는 눈송이 떼.
 * 눈 오는 밤의 등은 둥글게 번진 동그라미가 아니라 낱낱의 눈송이로 보여요(docs/REALISM.md). 공기에 흩날리는 눈(snowfall.ts)만큼 촘촘히 뿌리면 수십만 송이가 들어서, 등마다 한 장씩 세운 판에 칸을 나눠 그려요.
 */
export class Swarm {
  readonly mesh: THREE.Mesh;
  private readonly uniforms;
  private readonly right = new THREE.Vector3(1, 0, 0);

  constructor(light: SnowLight, flow: { value: THREE.Vector3 }, layers: number) {
    const corners = Array.from({ length: LAMPS }, (_, i) => [-1, -1, i, 1, -1, i, 1, 1, i, -1, 1, i]).flat();
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(corners, 3));
    geometry.setIndex(Array.from({ length: LAMPS }, (_, i) => [0, 1, 2, 0, 2, 3].map((n) => n + i * 4)).flat());
    this.uniforms = { ...light, uFlow: flow, uPower: { value: Array<number>(LAMPS).fill(0) }, uSlide: { value: new THREE.Vector2() }, uMany: { value: 0 } };
    const material = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, ...SHINE, side: THREE.DoubleSide, uniforms: this.uniforms,
      vertexShader: /* glsl */ `
        uniform vec3 uLamps[${LAMPS}], uTints[${LAMPS}], uFlow; uniform float uShade[${LAMPS}], uPower[${LAMPS}];
        varying vec2 vSpot; flat varying vec3 vGlow, vKind; flat varying vec2 vStreak;
        void main() {
          int i = int(position.z + .5);
          vec3 way = uLamps[i] - cameraPosition; float gap = length(way); way /= gap;
          vec3 right = normalize(cross(way, vec3(0., 1., 1e-4))), up = cross(right, way);
          vSpot = position.xy * ${REACH.toFixed(1)};
          // 판이 기둥을 가르지 않게 조금 앞에 세워요. 눈에서 보이는 자리는 그대로예요.
          float front = max(.5, 1. - .8 / gap);
          vec3 p = cameraPosition + (way * gap + right * vSpot.x + up * vSpot.y) * front;
          // 코앞에서는 흩날리는 눈(snowfall.ts)이 이어받아요. 멀리서는 안개의 번짐과 같이 켜져요.
          vGlow = uTints[i] * uPower[i] * smoothstep(6., 17., gap) * (1. - smoothstep(30., 58., gap));
          vStreak = vec2(dot(uFlow, right), dot(uFlow, up)) * ${TRAIL};
          vKind = vec3(gap, uShade[i], floor(mod(uLamps[i].x * 7. + uLamps[i].z * 3., 61.)));
          gl_Position = vGlow == vec3(0.) ? vec4(2., 2., 2., 1.) : projectionMatrix * viewMatrix * vec4(p, 1.);
        }`,
      fragmentShader: /* glsl */ `
        uniform vec2 uSlide; uniform float uMany; varying vec2 vSpot; flat varying vec3 vGlow, vKind; flat varying vec2 vStreak;
        float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
        float flakes(float deep, float cell, float most, float seed, float pixel) {
          vec2 q = vSpot * (1. + deep / vKind.x);
          float far = dot(q, q) + deep * deep;
          // 줄마다 떨어지는 빠르기가 달라서 칸이 드러나지 않아요.
          float across = (q.x - uSlide.x) / cell, column = floor(across), own = hash(vec2(column, seed));
          vec2 g = vec2(across, (q.y - uSlide.y * (.85 + .3 * own)) / cell + own * 57.), id = vec2(column, floor(g.y));
          // 바람이 뭉치를 지어 몰고 와서, 한쪽은 짙고 한쪽은 비어요. 고르게 뿌리면 유리에 맺힌 물방울처럼 보여요.
          vec2 puff = (q - uSlide) * vec2(.8, .62) + seed;
          float thick = .5 + .5 * sin(puff.x + 1.7 * sin(puff.y * .9)) * sin(puff.y + 1.9 * sin(puff.x * .7));
          if (hash(id + seed * 5.3) > uMany * (.08 + .92 * thick * thick)) return 0.;
          // 몇 송이만 하얗게 타고, 나머지는 안개의 번짐(haze.ts)에 묻혀요.
          float kind = max(0., hash(id + seed * 3.1) - .5) * 2.;
          vec2 at = .22 + .56 * vec2(hash(id + 7.7 + seed), hash(id.yx + 3.3 + seed)), e = (fract(g) - at) * cell;
          float streak = length(vStreak), run = min(streak, cell * .36);
          if (streak > 1e-4) { vec2 way = vStreak / streak; e -= way * clamp(dot(e, way), -run * .5, run * .5); }
          float much = hash(id + seed * 9.7), size = most * (.35 + .65 * much * much * much), wide = max(size, pixel);
          // 화소보다 작거나 줄로 늘어난 눈은 그만큼 옅어요.
          float seen = exp(-dot(e, e) / (wide * wide)) * size * size / (wide * (wide + streak * .35));
          // 갓이 위를 막아요.
          float under = mix(1., mix(.1, 1.25, smoothstep(-.45, .6, -q.y / sqrt(far))), vKind.y);
          return seen * (kind * kind * 11.) * under / (.35 + far);
        }
        void main() {
          float sum = 0., pixel = length(vec2(dFdx(vSpot.x), dFdy(vSpot.x))) * .8, edge = length(vSpot) / ${REACH.toFixed(1)};
          if (edge > 1.) discard;
          ${LAYERS.slice(0, layers).map(([deep, cell, most], i) => `sum += flakes(${deep.toFixed(1)}, ${cell}, ${most}, vKind.z + ${i * 11 + 1}., pixel);`).join('\n          ')}
          gl_FragColor = vec4(vGlow * sum * (1. - smoothstep(.15, 1., edge)), 1.);
        }`,
    });
    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
    this.mesh.onBeforeRender = (_renderer, _scene, camera) => { this.right.setFromMatrixColumn(camera.matrixWorld, 0); };
  }

  /** many는 눈이 내리는 정도(0..1)예요. 0이면 그리지 않아요. */
  update(dt: number, wind: THREE.Vector3, lamps: readonly THREE.PointLight[], many: number): void {
    const { uSlide, uPower } = this.uniforms;
    uSlide.value.x += wind.dot(this.right) * dt;
    uSlide.value.y += wind.y * dt;
    lamps.forEach((l, i) => { uPower.value[i] = l.distance === TUNNEL_REACH ? 0 : l.intensity * SPARKLE; });
    this.uniforms.uMany.value = many;
    this.mesh.visible = many > 0 && uPower.value.some((power) => power > 0);
  }
}

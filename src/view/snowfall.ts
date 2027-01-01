import * as THREE from 'three';
import { clamp } from '../sim/random.ts';
import { airGlow, BARE_REACH } from './haze.ts';
import { Swarm } from './swarm.ts';

const BOX = new THREE.Vector3(44, 18, 60);
/** 전조등 바로 앞의 눈은 따로 촘촘히 채워요. 넓은 상자에 고르게 뿌리면 빛줄기 안에는 몇 송이밖에 없어요. 눈보라에서는 길이 보이도록 이 몫과 밝기를 줄여요. */
const NEAR = new THREE.Vector3(14, 4, 15), NEAR_SHARE = 0.55, STORM_SHARE = 0.36;
/** 눈에 남는 줄의 길이(초). 바람에 날리는 몫은 눈보라가 아니면 줄여요. 다 늘이면 서 있을 때도 눈이 우박처럼 막대로 쏟아져요. */
export const TRAIL = 0.034;
const SWAY = 0.4;
/** 초점 거리(m)와 번지는 정도. 코앞의 눈은 초점이 나가 크고 옅은 동그라미가 돼요. */
const FOCUS = 9, BLUR = 0.02;
/** 눈송이가 보이는 가장 작은 반지름(화면 높이의 절반을 1로). 화소보다 작은 눈은 깜박여서, 키운 만큼 옅게 그려요. */
const SMALLEST = 0.0016;
/** 등 바로 앞의 낮은 눈. 진짜 밤길 사진에서는 길바닥이 아니라 이 눈이 굵고 노랗게 타요(docs/REALISM.md). 몇 송이만 지나가면 안 보여서 낮은 상자에 따로 몰아요. */
const BEAM = new THREE.Vector3(11, 1.7, 12), BEAM_SHARE = 0.2;
export const LAMPS = 3;

export interface SnowLight { [name: string]: THREE.IUniform; uCar: { value: THREE.Matrix4 }; uLamps: { value: THREE.Vector3[] }; uTints: { value: THREE.Color[] }; uHaze: { value: number[] }; uShade: { value: number[] } }

const glsl = (v: THREE.Vector3) => `vec3(${v.toArray().map((n) => n.toFixed(1)).join(', ')})`;

/** 줄로 늘어난 눈에서 눈에 가장 가까운 곳까지의 거리. a와 b는 눈에서 본 두 끝이에요. */
export const NEAREST = /* glsl */ `float nearest(vec3 a, vec3 b) { vec3 way = b - a; return length(a + way * clamp(-dot(a, way) / max(dot(way, way), 1e-6), 0., 1.)); }`;

/** 날리는 눈이 전조등과 가로등에서 받는 빛. car는 차에서 본 자리예요. */
export const SNOW_LIGHT = /* glsl */ `
  uniform mat4 uCar; uniform vec3 uLamps[${LAMPS}], uTints[${LAMPS}]; uniform float uStorm, uBeam;
  vec3 snowLight(vec3 p, vec3 car) {
    float ahead = -car.z - 2.;
    float cone = (1. - smoothstep(.12, .55, abs(car.x) / max(ahead, .1))) * (1. - smoothstep(.02, .34, (car.y - .7) / max(ahead, .1))) * step(0., ahead);
    vec3 light = vec3(1., .85, .66) * cone * uBeam * (8. + uStorm * 6.5) / (1. + ahead * ahead * .016) + vec3(.008, .0088, .0098);
    for (int i = 0; i < ${LAMPS}; i++) { vec3 d = uLamps[i] - p; light += uTints[i] * 5. / (3. + dot(d, d)); }
    return light;
  }`;

/** 카메라 둘레를 돌며 다시 쓰이는 눈송이. 빠를수록 바람과 속도 방향으로 늘어나요. */
/** 빛을 더하기만 하고 투명도는 그대로 두는 섞기. 화면의 투명도에는 빙판의 매끈함이 들어 있어요(post.ts). */
export const SHINE = { blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor } as const;

export class Snowfall {
  readonly mesh: THREE.Mesh;
  readonly light = {
    uCar: { value: new THREE.Matrix4() },
    uLamps: { value: Array.from({ length: LAMPS }, () => new THREE.Vector3()) },
    uTints: { value: Array.from({ length: LAMPS }, () => new THREE.Color(0)) },
    /** 등마다 눈안개에 번지는 세기(haze.ts) */
    uHaze: { value: Array<number>(LAMPS).fill(0) },
    // 갓이 있는 등은 1, 사방을 비추는 등은 0
    uShade: { value: Array<number>(LAMPS).fill(0) },
    uStorm: { value: 0 },
    /** 전조등의 세기 0..1 */
    uBeam: { value: 1 },
    /** 등이 없어도 공기가 머금은 빛 */
    uAir: { value: new THREE.Color(0) },
    /** 하늘과 달이 비춘 눈의 밝기. 떠오른 눈가루도 길의 눈만큼 희어요. */
    uPale: { value: new THREE.Color(0) },
    /** 차 뒤의 눈가루가 붉게 물드는 정도 */
    uTail: { value: 0 },
  };
  private readonly uniforms = {
    ...this.light,
    uTime: { value: 0 },
    uEye: { value: new THREE.Vector3() },
    uBox: { value: BOX },
    uFront: { value: new THREE.Vector3() },
    uBeamAt: { value: new THREE.Vector3() },
    uDrift: { value: new THREE.Vector3() },
    uFlow: { value: new THREE.Vector3() },
    uDoor: { value: new THREE.Vector3(0, 0, 1) },
    uClose: { value: 1.4 },
    /** 맑은 밤에는 등 앞의 눈도 드물어요. 몇 송이만 환하게 지나가면 차선 조각처럼 보여서 같이 어둡게 해요. */
    uFew: { value: 1 },
  };
  private readonly geometry: THREE.InstancedBufferGeometry;
  private readonly most: number;
  private readonly swarm: Swarm;
  private readonly placed = new THREE.Matrix4();

  constructor(count: number) {
    this.most = count;
    const g = (this.geometry = new THREE.InstancedBufferGeometry());
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    g.setAttribute('seed', new THREE.InstancedBufferAttribute(Float32Array.from({ length: count * 4 }, Math.random), 4));
    const material = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, ...SHINE, side: THREE.DoubleSide, uniforms: this.uniforms,
      vertexShader: /* glsl */ `
        attribute vec4 seed;
        uniform vec3 uEye, uFront, uBeamAt, uBox, uDrift, uFlow; uniform vec3 uDoor; uniform float uTime, uClose, uFew;
        varying vec2 vShape; varying float vLong; varying vec3 vLight;
        ${SNOW_LIGHT}
        // 등 두 개의 하향등. 등에 가까운 눈이 훨씬 밝고, 등보다 높은 눈은 거의 빛을 못 받아요.
        float lowBeam(vec3 car) {
          float sum = 0.;
          for (float side = -.62; side < 1.; side += 1.24) {
            vec3 d = car - vec3(side, .61, -1.906);
            float ahead = max(-d.z, .05), wide = d.x / ahead / .55;
            sum += exp(-wide * wide) * (1. - smoothstep(-.03, .12, d.y / ahead)) * smoothstep(.2, .8, -d.z) / (3. + dot(d, d));
          }
          return sum;
        }
        ${NEAREST}
        float pow2(float x) { return x * x; }
        bool isIndoor(vec3 car) { return abs(car.x) < 1.05 && car.y < 1.6 && car.z > -2.08 && car.z < 2.18; }
        void main() {
          float share = fract(seed.w * 37.), few = mix(${NEAR_SHARE}, ${STORM_SHARE}, uStorm);
          bool isNear = share < few, isLow = uFlow != vec3(0.) && share < few * ${BEAM_SHARE};
          vec3 box = isLow ? ${glsl(BEAM)} : isNear ? ${glsl(NEAR)} : uBox, middle = isLow ? uBeamAt : isNear ? uFront : uEye;
          vec3 p = seed.xyz * box + uDrift * (.8 + seed.w * .5);
          p += vec3(sin(uTime * 1.3 + seed.w * 40.), 0., cos(uTime * 1.1 + seed.x * 40.)) * .3;
          p = mod(p - middle, box) - box * .5 + middle;
          vec3 car = (uCar * vec4(p, 1.)).xyz;
          vec3 tail = p + uFlow * ${TRAIL};
          // 차가 가른 바람이 보닛 앞에서 소용돌이쳐서, 낮은 눈은 짧고 저마다 다른 쪽으로 흘러요.
          if (isLow) tail = p + (uFlow + length(uFlow) * .16 * (fract(seed.yzx * 57.) - .5)) * ${TRAIL} * (.12 + .7 * fract(seed.w * 29.));
          // 옆으로 미끄러질 때는 줄의 한끝만 차 안이나 눈앞에 걸려요. 그 끝이 천장과 기둥 앞으로 넓게 번지니 줄 전체를 봐요.
          bool inside = isIndoor(car) || isIndoor((uCar * vec4(tail, 1.)).xyz) || isIndoor((uCar * vec4(mix(p, tail, .5), 1.)).xyz);
          vec4 a = viewMatrix * vec4(p, 1.), b = viewMatrix * vec4(tail, 1.);
          float grain = isNear ? fract(seed.w * 91.) : seed.w;
          grain *= grain;
          // 눈송이는 거의 다 2~3 mm이고 어쩌다 한 송이만 굵어요. 굵은 것이 많으면 길에 차선 조각이 흩어진 것처럼 보여요.
          float size = isNear ? .0018 + grain * grain * (isLow ? .007 : .008) + uStorm * (isLow ? .0006 : .002) : .004 + grain * (.008 + uStorm * .006);
          float depth = max(.1, -a.z), width = max(size, depth * ${SMALLEST} / projectionMatrix[1][1]) + ${BLUR} * max(0., 1. - depth / ${FOCUS.toFixed(1)});
          vec2 dir = (b.xy / max(.1, -b.z)) - (a.xy / max(.1, -a.z));
          dir = length(dir) > 1e-5 ? normalize(dir) : vec2(0., 1.);
          vec4 at = mix(a, b, position.y);
          at.xy += vec2(-dir.y, dir.x) * position.x * width + dir * (position.y * 2. - 1.) * width;
          gl_Position = projectionMatrix * at;
          vShape = vec2(position.x, position.y * 2. - 1.);
          float streak = length(b.xy - a.xy) * .5;
          vLong = streak / width;
          // 덩이진 눈 몇 송이만 하얗게 타고 나머지는 어스름해야 흩뿌린 색종이처럼 안 보여요.
          float lump = fract(seed.w * 53.) * fract(seed.x * 71.);
          vLight = snowLight(p, car) + (isLow ? vec3(1., .78, .5) : vec3(1., .9, .76)) * lowBeam(car) * uBeam * mix(isLow ? 900. : 230., isLow ? 30. : 80., uStorm) * uFew;
          vLight *= (isLow ? .12 + 2.4 * lump * lump : .3 + 1.6 * lump) + uStorm * .4;
          // 바람이 뭉치를 지어 몰고 와서 눈발은 짙은 데와 빈 데가 번갈아 지나가요.
          vec3 gust = (p - uDrift * .9) * vec3(.43, .7, .31);
          vLight *= .9 + 2.6 * pow2(.5 + .5 * sin(gust.x + 1.7 * sin(gust.z + gust.y)) * sin(gust.z * 1.3 + 2.1 * sin(gust.x * .6)));
          // 길가 카메라에서는 또렷한 차 앞에 멈춘 듯한 흰 점으로 찍혀서, 등 앞의 눈을 어둡게 해요.
          if (uFlow == vec3(0.)) vLight *= .3;
          // 등 바로 앞의 눈이 등불처럼 하얗게 타지 않게 눌러요.
          vLight /= 1. + vLight.r * (isLow ? .05 : .2);
          // 길게 늘어나거나 번진 만큼 옅어져요.
          vLight *= size / (size + length(tail - p) * .16) * 1.5 * size * (size + streak) / (width * (width + streak));
          float near = nearest(p - uEye, tail - uEye);
          vec3 rim = abs(p - middle) / box;
          float edge = (1. - smoothstep(.4, .5, max(rim.x, max(rim.y, rim.z))));
          // 등 앞의 굵은 눈은 보닛 카메라의 코앞에서 널따란 노란 쐐기가 되니 더 멀리서부터 옅어져요.
          vLight *= smoothstep(uClose * (isLow ? .8 : .35), uClose * (isLow ? 4. : 1.), near) * (isNear ? edge : (1. - smoothstep(uBox.z * .3, uBox.z * .5, near))) * (1. - smoothstep(0., 1.5, dot(p.xz, uDoor.xy) - uDoor.z));
          if (inside) gl_Position = vec4(2., 2., 2., 1.);
        }`,
      fragmentShader: /* glsl */ `
        varying vec2 vShape; varying float vLong; varying vec3 vLight;
        void main() {
          // 끝이 둥근 줄. 네모나게 자르면 밝은 눈이 종잇조각처럼 보여요.
          float r = length(vec2(vShape.x, max(0., abs(vShape.y) * (vLong + 1.) - vLong)));
          float a = (1. - smoothstep(0., 1., r)); a *= a * 1.5;
          gl_FragColor = vec4(vLight * a, 1.);
        }`,
    });
    this.mesh = new THREE.Mesh(g, material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
    this.swarm = new Swarm(this.light, this.uniforms.uFlow, count > 10000 ? 5 : 2);
    this.mesh.add(this.swarm.mesh);
  }

  /** 이보다(m) 가까운 눈은 옅어져요. 멀리 당겨 찍는 렌즈에서는 코앞의 눈이 종잇조각처럼 커져요. */
  set close(distance: number) { this.uniforms.uClose.value = distance; }

  /** door는 가까운 터널의 문. 문에서 안쪽을 보는 쪽(x, z)과, 그쪽으로 잰 문의 자리(m)예요. 그 너머에는 눈이 내리지 않아요. velocity는 카메라의 빠르기. null이면 눈을 둥근 점으로 그려요. 고개를 돌리는 카메라는 화면 전체를 한 번 더 번지게 해서(post.ts), 줄로 그린 눈이 네모난 종잇조각이 돼요. */
  update(dt: number, eye: THREE.Vector3, carInverse: THREE.Matrix4, velocity: THREE.Vector3 | null, lamps: THREE.PointLight[], fog: number, door: THREE.Vector3, storm: number, gust: THREE.Vector3, flakes: number): void {
    const u = this.uniforms;
    const wind = new THREE.Vector3(1.4 + storm * 6, -1.7 - storm * 1.6, 0.8 + storm * 2).add(gust);
    u.uTime.value += dt;
    u.uDrift.value.addScaledVector(wind, dt);
    u.uEye.value.copy(eye);
    // 눈이 카메라에 대해 어디서 왔는지: 차 속도 빼기 바람
    if (velocity) u.uFlow.value.copy(velocity).addScaledVector(wind, -SWAY - (1 - SWAY) * storm); else u.uFlow.value.setScalar(0);
    u.uCar.value.copy(carInverse);
    this.placed.copy(carInverse).invert();
    u.uFront.value.set(0, 1.5, -8).applyMatrix4(this.placed);
    u.uBeamAt.value.set(0, 0.8, -7).applyMatrix4(this.placed);
    lamps.forEach((l, i) => {
      u.uLamps.value[i].copy(l.position);
      u.uHaze.value[i] = l.intensity * fog * airGlow();
      u.uShade.value[i] = Number(l.distance < BARE_REACH);
      u.uTints.value[i].copy(l.color).multiplyScalar(l.intensity ? 1 : 0);
    });
    u.uDoor.value.copy(door);
    u.uStorm.value = storm;
    u.uFew.value = Math.min(1, flakes * 1.1 + storm * 0.5);
    // 눈이 거의 그친 밤에 등 둘레에만 몇 송이 남으면 벌레 떼 같아요.
    this.swarm.update(dt, wind, lamps, clamp(flakes + storm - 0.15, 0, 1));
    this.geometry.instanceCount = Math.floor(this.most * (0.55 * flakes + storm * (1 - 0.55 * flakes)));
  }
}

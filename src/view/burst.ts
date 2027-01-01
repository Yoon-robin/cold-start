import * as THREE from 'three';
import type { Impact } from '../sim/drive.ts';
import { noise2 } from '../sim/random.ts';
import { LAMP_HAZE } from './haze.ts';
import { crustMap } from './snow.ts';
import { LAMPS, NEAREST, SNOW_LIGHT, TRAIL, type SnowLight } from './snowfall.ts';

/** 가루: 바퀴 뒤에 짙게 깔려 퍼지는 눈. 김: 그 위로 피어오르거나 부딪혀 날려서 옅게 떠 있는 눈. 땅눈: 바람을 따라 길고 옅게 깔리는 가루. 덩이: 튀어서 떨어지는 눈. 불티: 쇠가 긁힌 자국. 연기: 가루와 같지만 떠올라요. */
const SMOKE = -1, POWDER = 0, VEIL = 0.05, DRIFT = 0.25, CHUNK = 1, SPARK = 2;
/** 차가 끌고 가는 가루가 화면에서 번지는 정도. 1이면 길과 같이, 0.4면 차처럼 또렷해요. */
const CARRIED = 0.68;
const spread = (size: number) => (Math.random() - 0.5) * 2 * size;

/** 부딪히거나 눈둑을 헤칠 때 튀는 것들. 처음 자리와 빠르기만 적어 두면 움직임은 GPU가 풀어요. */
export class Burst {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  private readonly start: THREE.InstancedBufferAttribute;
  private readonly motion: THREE.InstancedBufferAttribute;
  private readonly look: THREE.InstancedBufferAttribute;
  private readonly now = { value: 0 };
  /** 카메라의 빠르기와, 덩이가 화면에 남기는 줄의 길이(초) */
  private readonly flow = { value: new THREE.Vector3() };
  private readonly trail = { value: 0 };
  /** 차 뒤에서 따라갈 때 1. 차와 카메라 사이의 가루를 옅게 해요. */
  private readonly near = { value: 0 };
  private readonly most: number;
  private next = 0;
  private quiet = Infinity;

  constructor(count: number, light: SnowLight) {
    this.most = count;
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    const add = (name: string, size: number) => {
      const attribute = new THREE.InstancedBufferAttribute(new Float32Array(count * size), size).setUsage(THREE.DynamicDrawUsage);
      g.setAttribute(name, attribute);
      return attribute;
    };
    this.start = add('start', 4);
    this.motion = add('motion', 4);
    this.look = add('look', 4);
    g.instanceCount = count;
    const material = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
      // 투명도 채널은 어디를 흐리게 할지 적는 곳이라 건드리지 않아요.
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor, blendAlpha: CARRIED,
      uniforms: { ...light, uNow: this.now, uFlow: this.flow, uTrail: this.trail, uClear: this.near, uCrust: { value: crustMap() } },
      vertexShader: /* glsl */ `
        // look: 크기, 종류, 처음 자리의 땅 높이, 날아가는 쪽 땅이 올라가는 빠르기
        attribute vec4 start, motion, look;
        uniform float uNow, uTrail, uTail, uClear; uniform vec3 uFlow, uAir, uPale;
        varying vec2 vAt; varying vec4 vTint; varying vec3 vCar; varying float vKind, vLong, vLift, vRise, vAge; flat varying float vSeed;
        uniform float uHaze[${LAMPS}], uShade[${LAMPS}];
        ${SNOW_LIGHT}
        ${LAMP_HAZE}
        ${NEAREST}
        // 앞유리와 옆 창의 안쪽
        bool isIndoor(vec3 car) { return abs(car.x) < .9 && car.y < 1.5 && car.z < 1.7 && car.z > max(0., car.y - .9) * 1.256 - 1.1; }
        void main() {
          float t = uNow - start.w, life = motion.w, kind = look.y;
          gl_Position = vec4(2., 2., 2., 1.);
          vAt = position.xy; vLong = 0.; vAge = 0.; vLift = 1.; vRise = 0.; vKind = kind; vSeed = fract(start.x * 7.3 + start.z * 3.1); vTint = vec4(0.); vCar = vec3(9.);
          if (life <= 0. || t < 0. || t > life) return;
          float drag = kind < .5 ? 2.6 : kind < 1.5 ? .7 : .9;
          vec3 fall = kind < -.5 ? vec3(.7, 1.1, .4) : kind < .5 ? vec3(.5, -.45, .3) : vec3(0., -9.8 / drag, 0.);
          vec3 p = start.xyz + (motion.xyz - fall) * (1. - exp(-drag * t)) / drag + fall * t;
          vec3 car = (uCar * vec4(p, 1.)).xyz;
          if (isIndoor(car)) return;
          vec4 at = viewMatrix * vec4(p, 1.);
          float push = 0., age = vAge = t / life, near = length(p - cameraPosition); // 거울의 카메라 코앞도 옅어져야 해서, 운전자의 눈이 아니라 그리는 카메라로 재요.
          if (kind < 1.5) {
            // 코앞의 덩이는 초점이 나가 크고 옅어요.
            float blur = kind < .5 ? 0. : uTrail * .2 * (1. - smoothstep(.5, 2.2, near)), size = look.x * (kind < .5 ? 1. + 3.4 * (1. - exp(-2.2 * t)) : 1.) + blur;
            float turn = vSeed * 6.28 + t * (kind < .5 ? .3 : 5.);
            vec3 from = p - ((motion.xyz - fall) * exp(-drag * t) + fall - uFlow) * uTrail;
            vec4 tail = viewMatrix * vec4(from, 1.);
            if (kind > .5) {
              // 덩이는 창밖에 있어도 줄의 꼬리가 차 안을 지나면 천장과 기둥 앞에 커다란 원뿔로 번져요.
              if (isIndoor((uCar * vec4(from, 1.)).xyz) || isIndoor((uCar * vec4(mix(p, from, .5), 1.)).xyz)) return;
              if (min(at.z, tail.z) > -.2) return;
              near = nearest(at.xyz, tail.xyz);
              // 카메라 옆을 지나 뒤로 간 쪽은 앞에 남은 데까지만 그려요.
              vec4 cut = mix(at, tail, (-.2 - at.z) / (tail.z - at.z + 1e-6));
              if (tail.z > -.2) tail = cut;
              else if (at.z > -.2) at = cut;
            }
            float streak = kind < .5 ? 0. : length(at.xy - tail.xy) * .5;
            if (streak > size) {
              // 창 바로 밖을 스치는 덩이는 셔터가 열린 동안 줄이 돼요.
              vec2 along = at.xy / -at.z - tail.xy / -tail.z;
              along = length(along) > 1e-5 ? normalize(along) : vec2(0., 1.);
              at = mix(tail, at, position.y * .5 + .5);
              vec2 off = vec2(-along.y, along.x) * position.x + along * position.y;
              at.xy += off * size;
              vRise = off.y;
              vLong = streak / size;
            } else {
              vec2 off = mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * position.xy * size;
              if (kind > -.5 && kind < .5) {
                vec3 blow = (viewMatrix * vec4(motion.xyz, 0.)).xyz / length(motion.xyz);
                vec2 along = blow.xy - at.xy * blow.z / min(at.z, -.2);
                float fast = min(length(along), 1.);
                along = fast > 1e-3 ? along / length(along) : vec2(1., 0.);
                off = (along * position.x * (1. + (kind > .1 ? 2.6 : 1.7) * fast) + vec2(-along.y, along.x) * position.y) * size;
              }
              if (kind < .5) {
                // 판이 차체와 만나는 자리는 칼로 자른 듯 끊겨요. 차 밖의 가루는 판 크기만큼 앞에, 차 밑의 가루는 뒤에 그려요.
                push = size * (2. * smoothstep(-.15, .15, max(abs(car.x) - .938, abs(car.z - .055) - 2.055)) - 1.) * (1. - smoothstep(3.5, 5., length(car.xz)));
                // 카메라를 보는 판이라 낮은 길가 카메라에서는 아래가 땅에 칼로 자른 듯 잘려요. 땅 위에 얹고, 땅에 닿기 전에 옅어지게 해요.
                float sunk = look.z + look.w * (1. - exp(-drag * t)) / drag + size * .3 - p.y;
                vec3 up = (viewMatrix * vec4(0., 1., 0., 0.)).xyz;
                at.xyz += up * max(sunk, 0.);
                vLift = (max(-sunk, 0.) + size * .3 + dot(off, up.xy)) / (size * .7);
              }
              at.xy += off;
              vRise = off.y / size;
            }
            float a = kind < .5 ? (kind < -.5 ? .14 : kind < .02 ? .95 : kind < .1 ? .5 : .24) * smoothstep(0., .05, t) * (1. - age) * (1. - age) / (1. + 1.6 * (1. - exp(-2.2 * t))) : (1. - smoothstep(.7, 1., age));
            // 차 코앞의 눈은 눈밭에 되비친 전조등 빛도 받아요.
            vec3 lit = snowLight(p, car) * .22 + vec3(1., .86, .68) * uBeam * .6 * exp(-.8 * length(car - vec3(0., .72, -2.28))) * (1. - smoothstep(-2., -1., car.z));
            // 눈가루는 길의 눈과 같은 하늘빛을 받아요. 뿌연 공기만큼만 밝히면 눈 위에서 잿빛 그림자처럼 보여요. 차 뒤에서는 미등에 붉게 물들어요.
            lit += vec3(.010, .011, .0125) + (kind > .1 ? uAir : max(uAir, uPale));
            // 등불이 번진 안개 속에서는 가루도 그 빛에 잠겨요. 빼면 주황 불빛 속에서 혼자 새파랗게 떠요.
            for (int i = 0; i < ${LAMPS}; i++) lit += lampHaze((viewMatrix * vec4(uLamps[i], 1.)).xyz, normalize(at.xyz), near, uTints[i], viewMatrix[1].xyz * uShade[i]) * uHaze[i] + uTints[i] * 4. / (12. + dot(uLamps[i] - p, uLamps[i] - p));
            if (kind < .5) lit += vec3(1., .05, .02) * uTail * .5 * exp(-2. * length(car - vec3(0., .79, 2.15))) * smoothstep(1.78, 2.21, car.z);
            // 바람에 깔린 눈은 얇아서 등 앞에서도 솜뭉치처럼 하얗게 타지 않아요.
            if (kind > -.5 && kind < .5) lit /= 1. + (kind > .1 ? 1.4 : .7) * max(lit.r, lit.b);
            vTint = vec4(lit * vec3(.92, .97, 1.08) * (kind < .5 ? 1. : 1.4), a * (kind < .5 ? smoothstep(.6, 1.6, near) : smoothstep(.35, .7, near) * look.x / (size * (1. + vLong * .2))));
          } else {
            vec3 v = (motion.xyz - fall) * exp(-drag * t) + fall;
            vec4 tail = viewMatrix * vec4(p - v * .028, 1.);
            vec2 along = at.xy / -at.z - tail.xy / -tail.z;
            along = length(along) > 1e-5 ? normalize(along) : vec2(0., 1.);
            vLong = length(at.xy - tail.xy) * .5 / look.x;
            at = mix(tail, at, position.y * .5 + .5);
            at.xy += (vec2(-along.y, along.x) * position.x + along * position.y) * look.x;
            // 쇳가루는 식으면서 노란빛에서 붉은빛으로 바뀌고, 알갱이마다 밝기가 달라요.
            vTint = vec4(mix(vec3(17., 8., 2.6), vec3(6., .9, .08), min(1., age * 1.6)) * (1. - age) * (.7 + 2. * vSeed * vSeed) * smoothstep(.5, 1.5, near), 0.);
          }
          vec3 seat = (uCar * vec4(cameraPosition, 1.)).xyz;
          // 운전석에서 볼 때는 판에서 차 안에 걸친 데를 지워요. 그대로 두면 문 안쪽과 계기판에 뿌연 김이 서려요.
          bool isSeated = abs(seat.x) < .8 && abs(seat.z) < 1.2;
          if (kind < .5 && (isSeated || uClear > 0.)) { vCar = (uCar * vec4(cameraPosition + at.xyz * mat3(viewMatrix), 1.)).xyz; if (isSeated) push = 0.; }
          gl_Position = projectionMatrix * at;
          vec4 there = projectionMatrix * vec4(0., 0., min(at.z + push, -.2), 1.);
          if (push != 0.) gl_Position.z = there.z / there.w * gl_Position.w;
        }`,
      fragmentShader: /* glsl */ `
        varying vec2 vAt; varying vec4 vTint; varying vec3 vCar; varying float vKind, vLong, vLift, vRise, vAge; flat varying float vSeed; uniform sampler2D uCrust; uniform mat4 uCar; uniform float uClear;
        float hash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1)) + vSeed * 50.) * 4375.85); }
        float cloud(vec2 p) {
          vec2 i = floor(p), f = fract(p); f *= f * (3. - 2. * f);
          return mix(mix(hash(i), hash(i + vec2(1., 0.)), f.x), mix(hash(i + vec2(0., 1.)), hash(i + 1.), f.x), f.y);
        }
        void main() {
          float r = length(vec2(vAt.x, max(0., abs(vAt.y) * (vLong + 1.) - vLong))), a = vTint.a;
          // 불티는 머리가 가장 밝고 꼬리로 갈수록 가늘고 어두워요.
          if (vKind > 1.5) { float head = vAt.y * .5 + .5; gl_FragColor = vec4(vTint.rgb * head * head * (1. - smoothstep(0., .2 + .8 * head, r)), 0.); return; }
          float billow = 0.;
          if (vKind < .5) {
            // 미끄러질 때는 큰 판 수백 장이 겹쳐요. 안 보일 점은 무늬를 읽기 전에 버려요. 갈라진 뒤에 읽으니 무늬의 굵기는 먼저 셈해 둬요.
            float lod = log2(length(dFdx(vAt)) * float(textureSize(uCrust, 0).x) * .1 + 1e-4);
            vec2 up = normalize(dFdy(vAt) + 1e-6) * .018;
            a *= (1. - smoothstep(.72, 1., r)) * smoothstep(0., 1., vLift) * smoothstep(.84, 1.15, max(abs(vCar.x), max(-vCar.z * .7, vCar.y - .5)));
            // 차 뒤에서는 카메라와 차를 잇는 길목을 비워요. 다 그리면 미끄러질 때 차와 굽이를 통째로 가려요. 지붕 위로 솟은 것도 앞길을 가려서 옅게 하고, 옆으로 낮게 퍼지는 것만 남겨요.
            if (uClear > 0.) {
              vec3 seat = (uCar * vec4(cameraPosition, 1.)).xyz, way = vec3(0., 1.1, .3) - seat, from = vCar - seat;
              float far = length(way), along = dot(from, way) / far, aside = length(from - way / far * along) / max(along, .1);
              a *= smoothstep(.15, .6, along / far) * mix(.2, 1., max(smoothstep(.15, .36, aside), smoothstep(.85, 1.1, along / far))) * mix(1., .2, smoothstep(.8, 1.9, vCar.y));
            }
            if (a < .004) discard;
            // 무늬를 무늬로 비틀면 덩이가 깃털처럼 갈라져요. 오래된 가루일수록 옅은 데부터 뚫려서 결만 남아요.
            vec2 q = vAt * .1 + vec2(vSeed * 7.7, vSeed * 3.3), bend = (textureLod(uCrust, q * .45 + vAge * .03, lod - 1.2).rg - .5) * .22;
            float thick = textureLod(uCrust, q + bend, lod).r * .7 + textureLod(uCrust, q * 2.3 - bend, lod + 1.2).r * .3, above = textureLod(uCrust, q + bend + up, lod).r * .7 + textureLod(uCrust, q * 2.3 - bend + up, lod + 1.2).r * .3;
            billow = thick - above;
            a *= smoothstep(0., .62, max(0., 1. - r * r) + (thick - .5) * 2.6 - .25 - .3 * vAge);
          }
          else a *= vLong > 0. ? (1. - smoothstep(0., 1., r)) : (1. - smoothstep(.35, 1., r + (cloud(vAt * 2.) - .5) * .8));
          // 덩이도 가루도 위가 밝고 아래가 그늘져요. 고르게 칠하면 종잇조각이나 막처럼 보여요.
          float shade = vKind < -.5 ? 1. : vKind < .5 ? mix(.5, 1.3, smoothstep(-.9, .9, vRise * .8 + billow * 13.)) : mix(.42, 1.12, smoothstep(-.8, .7, vRise + (cloud(vAt * 3.) - .5) * .9));
          gl_FragColor = vec4(vTint.rgb * shade * a, a);
        }`,
    });
    this.mesh = new THREE.Mesh(g, material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 3;
    this.mesh.visible = false;
  }

  clear(): void {
    (this.motion.array as Float32Array).fill(0);
    this.motion.needsUpdate = true;
    this.quiet = Infinity;
  }

  /** 부딪힌 자리에서 밀려난 쪽으로 튀어요. y는 그 자리 땅의 높이예요. */
  hit({ what, speed, x, z, nx, nz }: Impact, y: number): void {
    if (what === 'post') return;
    const power = Math.min(1, speed / 16);
    const toss = (kind: number, count: number, size: number, life: number, reach: number, lift: number) => {
      for (let i = 0; i < count; i++) {
        const v = reach * (0.3 + Math.random());
        this.add(kind, x + spread(0.3), y + 0.35 + Math.random() * 0.5, z + spread(0.3),
          nx * v + spread(reach * 0.8), lift * (0.2 + Math.random()), nz * v + spread(reach * 0.8), kind === CHUNK ? size * (0.2 + 1.2 * Math.random() ** 3) : size * (0.5 + Math.random()), life * (0.6 + Math.random() * 0.4), y);
      }
    };
    if (what !== 'tree') toss(SPARK, Math.round(3 + power * 45), 0.0024, 0.6, 2 + speed * 0.35, 1 + speed * 0.22);
    if (what === 'wall') return;
    toss(VEIL, Math.round(power * this.most * 0.023), 0.3, 2.6, 1.5 + speed * 0.22, 1.5 + speed * 0.3);
    toss(CHUNK, Math.round(power * this.most * 0.1), 0.02, 1.5, 1.5 + speed * 0.2, 1.5 + speed * 0.28);
    if (what !== 'tree' || speed < 3) return;
    // 흔들린 나무가 이고 있던 눈을 쏟아요.
    for (let i = 0; i < this.most * 0.127; i++) {
      const isPowder = i % 5 === 0, far = Math.sqrt(Math.random()) * 2.6, turn = Math.random() * 6.28;
      this.add(isPowder ? VEIL : CHUNK, x + Math.cos(turn) * far, y + 2.5 + Math.random() * 4.5, z + Math.sin(turn) * far,
        spread(0.5), isPowder ? -2.5 : -Math.random() * 2, spread(0.5), isPowder ? 0.35 : 0.007 + Math.random() * 0.02, isPowder ? 3 : 1.8, y, 0, Math.random() * 0.45);
    }
  }

  /** 눈둑을 헤치는 바퀴에서 앞으로 밀려 올라오는 눈. 덩이는 차를 앞지르지만, 고운 가루는 공기에 붙들려 바로 뒤처져요. */
  plow(x: number, y: number, z: number, vx: number, vz: number, amount: number): void {
    const count = Math.floor(amount + Math.random());
    for (let i = 0; i < count; i++) {
      const isPowder = Math.random() < 0.3;
      const carry = isPowder ? 0.65 + Math.random() * 0.3 : 0.8 + Math.random() * 0.5;
      this.add(isPowder ? VEIL : CHUNK, x + spread(0.5), y + 0.1 + Math.random() * 0.3, z + spread(0.5),
        vx * carry + spread(1.6), 1.2 + Math.random() * (isPowder ? 1.4 : 4), vz * carry + spread(1.6), isPowder ? 0.2 + Math.random() * 0.2 : 0.007 + Math.random() * 0.016, isPowder ? 0.8 : 1.1, y);
    }
  }

  /** 난간이나 벽을 긁는 자리의 불티. 차와 벽 사이 좁은 틈이라 옆으로는 못 가고 위로 솟으며 뒤로 처져요. (vx, vz)는 차의 빠르기예요. */
  grind(x: number, y: number, z: number, vx: number, vz: number, amount: number): void {
    const count = Math.floor(amount + Math.random());
    for (let i = 0; i < count; i++) {
      const isPowder = Math.random() < 0.12, carry = 0.6 + Math.random() * 0.6;
      this.add(isPowder ? VEIL : SPARK, x + spread(0.04), y + spread(0.12), z + spread(0.04),
        vx * carry + spread(0.4), Math.random() * 4.2 - 0.6, vz * carry + spread(0.4), isPowder ? 0.14 : 0.002 + Math.random() * 0.002, isPowder ? 0.7 : 0.2 + Math.random() * 0.4, y - 0.7);
    }
  }

  /** 달리는 차의 뒷바퀴가 끌고 가는 눈가루. 꼬리등을 가리지 않게 낮게 깔려요. (vx, vz)는 차의 빠르기, amount는 이번 장면에 날릴 알갱이 수, kick은 옆으로 미끄러지며 퍼 올리는 정도, suck은 빠른 차 뒤의 빈자리로 끌려 들어가며 말려 오르는 정도(0..1)예요. */
  wake(x: number, y: number, z: number, vx: number, vz: number, amount: number, kick = 0, suck = 0): void {
    // 길에 앉은 눈은 고르지 않아서 덩이져 피어올라요.
    const loose = Math.max(0.15, 1 + suck * (1.5 * noise2(x * 0.45, z * 0.45, 3) + 0.8 * noise2(x * 1.3, z * 1.3, 5)));
    const count = Math.floor(amount * loose + Math.random());
    for (let i = 0; i < count; i++) {
      // 바퀴 뒤에는 짙은 눈이 범퍼 높이까지 깔리고, 고운 김만 그 위로 피어올라요. 미끄러지면 짙은 눈째로 솟아요.
      const isVeil = Math.random() < 0.4 * suck, rise = isVeil ? 0.8 + 1.6 * suck : 0.5 + 0.5 * suck;
      const carry = 0.25 + Math.random() * (0.35 + suck * 0.3), wild = 0.5 + kick + suck * (isVeil ? 0.7 : 0.3);
      this.add(isVeil ? VEIL : POWDER, x + spread(0.16 + suck * 0.16), y + 0.05 + Math.random() * 0.1, z + spread(0.16 + suck * 0.16),
        vx * carry + spread(wild), 0.1 + Math.random() * (rise + kick * 3.4) * loose, vz * carry + spread(wild), (0.1 + Math.random() * 0.14) * (0.55 + kick * 1.2 + suck * (isVeil ? 1.75 : 1.15)), 0.8 + Math.random() * (0.6 + kick + suck), y);
      // 굵은 알갱이는 바퀴에 채여 튀었다가 바로 떨어지고, 고운 가루만 남아 떠요.
      if (Math.random() < 0.7) {
        const toss = 0.3 + Math.random() * 0.55;
        this.add(CHUNK, x + spread(0.12), y + 0.04 + Math.random() * 0.12, z + spread(0.12),
          vx * toss + spread(0.5 + kick * 1.2), 0.5 + Math.random() ** 2 * (2.2 + kick * 1.6), vz * toss + spread(0.5 + kick * 1.2), 0.0025 + Math.random() ** 3 * (0.008 + kick * 0.007), 0.75, y);
      }
    }
  }

  /** 옆으로 미끄러지는 앞바퀴가 미끄러지는 쪽(ox, oz)으로 밀어 던지는 눈. 차가 그 속을 지나가서 옆 창으로 스쳐요. push는 옆으로 가는 빠르기(m/s)예요. */
  fling(x: number, y: number, z: number, vx: number, vz: number, ox: number, oz: number, push: number, amount: number): void {
    const count = Math.floor(amount + Math.random());
    for (let i = 0; i < count; i++) {
      const isPowder = Math.random() < 0.12, carry = 0.6 + Math.random() * 0.35, out = 0.4 + Math.random() * (0.8 + push * 0.25);
      this.add(isPowder ? VEIL : CHUNK, x + spread(0.3), y + 0.1 + Math.random() * 0.2, z + spread(0.3),
        vx * carry + ox * out, 2.6 + Math.random() * 4.4, vz * carry + oz * out, isPowder ? 0.12 + Math.random() * 0.2 : 0.003 + Math.random() ** 2 * 0.014, 0.55, y);
    }
  }

  /** 차를 앞지르는 눈보라. (sx, sz)는 부는 쪽, slope는 그쪽으로 1 m마다 땅이 올라가는 높이(m), speed는 차의 빠르기예요. */
  gust(x: number, y: number, z: number, sx: number, sz: number, slope: number, speed: number, amount: number): void {
    const count = Math.floor(amount + Math.random());
    for (let i = 0; i < count; i++) {
      const ahead = Math.random() * 9 - 3, right = spread(5), blow = speed + 12 + Math.random() * 16;
      const isPowder = Math.random() < 0.3, ground = y + slope * ahead, climb = slope * blow;
      this.add(isPowder ? DRIFT : CHUNK, x + sx * ahead - sz * right, ground + 0.05 + Math.random() ** 2 * (isPowder ? 0.7 : 2.6), z + sz * ahead + sx * right,
        sx * blow + spread(1.5), climb + (isPowder ? 0.2 : 0.6 + Math.random() * 1.6), sz * blow + spread(1.5), isPowder ? 0.2 + Math.random() * 0.26 : 0.005 + Math.random() * 0.012, 0.9, ground, climb);
    }
  }

  /** 깨진 라디에이터에서 새어 오르는 김 */
  steam(x: number, y: number, z: number, amount: number): void {
    const count = Math.floor(amount + Math.random());
    for (let i = 0; i < count; i++) this.add(SMOKE, x + spread(0.4), y + spread(0.08), z + spread(0.4), spread(0.35), 0.8 + Math.random() * 0.9, spread(0.35), 0.14 + Math.random() * 0.2, 2.2, y - 0.7);
  }

  /** 불꽃 신호가 타며 내는 연기와 불티 */
  burn(at: THREE.Vector3, dt: number): void {
    if (Math.random() < 14 * dt) this.add(SMOKE, at.x, at.y + 0.08, at.z, spread(0.4), 1.2 + Math.random(), spread(0.4), 0.1 + Math.random() * 0.14, 2.4, at.y);
    if (Math.random() < 40 * dt) this.add(SPARK, at.x, at.y, at.z, spread(1.3), 1 + Math.random() * 2, spread(1.3), 0.003, 0.35 + Math.random() * 0.25, at.y);
  }

  /** from은 어디서 보는지, velocity는 카메라의 빠르기. null이면 덩이를 둥글게 그려요(snowfall.ts와 같아요). */
  update(dt: number, velocity: THREE.Vector3 | null, from: 'seat' | 'chase' | 'roadside'): void {
    // 차가 끌고 가는 가루는 배경보다 덜 번져요(post.ts는 투명도만큼 흐리게 해요). 차 안에서는 창밖이 모두 스쳐 가니 그대로 둬요.
    const { material } = this.mesh, isOutside = from !== 'seat';
    this.near.value = Number(from === 'chase');
    material.blendSrcAlpha = isOutside ? THREE.ConstantAlphaFactor : THREE.ZeroFactor;
    material.blendDstAlpha = isOutside ? THREE.OneMinusSrcAlphaFactor : THREE.OneFactor;
    this.trail.value = velocity ? TRAIL : 0;
    if (velocity) this.flow.value.copy(velocity);
    this.now.value += dt;
    this.quiet += dt;
    this.mesh.visible = this.quiet < 4;
  }

  private add(kind: number, x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, life: number, ground: number, climb = 0, wait = 0): void {
    const i = this.next;
    this.next = (i + 1) % this.most;
    this.start.setXYZW(i, x, y, z, this.now.value + wait);
    this.motion.setXYZW(i, vx, vy, vz, life);
    this.look.setXYZW(i, size, kind, ground, climb);
    for (const attribute of [this.start, this.motion, this.look]) attribute.needsUpdate = true;
    this.quiet = 0;
  }
}

import * as THREE from 'three';
import type { Road } from '../sim/road.ts';
import { airGlow, LAMP_HAZE } from './haze.ts';
import { LAMPS, SNOW_LIGHT, type SnowLight } from './snowfall.ts';

const WIDE = 170, TALL = 58;
/** 막 사이의 거리(m). 앞의 막은 성글고 뒤로 갈수록 짙어요. */
const LAYERS = [0, 5, 12, 22, 36];

/** 뒤쫓아오는 눈보라의 앞면. 길을 가로막고 서서 부풀며 다가오는 눈의 벽이에요. */
export class Stormfront {
  readonly mesh: THREE.InstancedMesh;
  private readonly uniforms: { uNow: { value: number }; uShow: { value: number }; uTunnel: { value: number }; uFog: { value: number }; uGlow: { value: THREE.Color[] } } & SnowLight;

  constructor(light: SnowLight) {
    this.uniforms = { ...light, uNow: { value: 0 }, uShow: { value: 0 }, uTunnel: { value: 0 }, uFog: { value: 0 }, uGlow: { value: Array.from({ length: LAMPS }, () => new THREE.Color(0)) } };
    const material = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
      // 투명도 채널은 어디를 흐리게 할지 적는 곳이라 건드리지 않아요.
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
      uniforms: this.uniforms,
      vertexShader: /* glsl */ `
        uniform mat4 uCar;
        varying vec2 vPane; varying vec3 vAt, vCar; flat varying float vLayer;
        void main() {
          vLayer = ${(LAYERS.length - 1).toFixed(1)} - float(gl_InstanceID);
          vPane = position.xy;
          vec4 at = modelMatrix * instanceMatrix * vec4(position, 1.);
          vAt = at.xyz; vCar = (uCar * at).xyz;
          gl_Position = projectionMatrix * viewMatrix * at;
        }`,
      fragmentShader: /* glsl */ `
        uniform float uNow, uShow, uTunnel, uFog, uShade[${LAMPS}]; uniform vec3 uGlow[${LAMPS}];
        // 층의 번호를 화소마다 이으면 아주 작은 오차가 hash에서 커져 모래알처럼 튀어요.
        varying vec2 vPane; varying vec3 vAt, vCar; flat varying float vLayer;
        ${SNOW_LIGHT}
        ${LAMP_HAZE}
        float hash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1)) + vLayer * 17.) * 4375.85); }
        float cloud(vec2 p) {
          vec2 i = floor(p), f = fract(p); f *= f * (3. - 2. * f);
          return mix(mix(hash(i), hash(i + vec2(1., 0.)), f.x), mix(hash(i + vec2(0., 1.)), hash(i + 1.), f.x), f.y);
        }
        void main() {
          // 아래는 앞으로 말려들고 위는 솟아요.
          vec2 p = vPane * .11 + vec2(uNow * .22 * (mod(vLayer, 2.) * 2. - 1.), -uNow * .55);
          // 겹마다 결을 돌리고 서로 밀어요. 나란히 겹치면 칸이 보여요.
          mat2 twist = mat2(.8, .6, -.6, .8);
          vec2 q = twist * p * 2.1 + 4., curl = vec2(cloud(q), cloud(q + 31.)) - .5;
          float n = cloud(p + curl * .9) * .48 + cloud(twist * q + curl * 1.6) * .3 + cloud(p * 9.3 - uNow * .4 + curl * 2.) * .22;
          float top = 15. + vLayer * 6. + (n - .5) * 26.;
          float body = (1. - smoothstep(top - 15., top, vPane.y)) * (1. - smoothstep(${(WIDE / 2 - 30).toFixed(1)}, ${(WIDE / 2).toFixed(1)}, abs(vPane.x)));
          // 터널 벽과 만나는 곳이 칼로 자른 듯 보이지 않게 해요.
          body *= mix(1., (1. - smoothstep(2., 5.6, abs(vPane.x))), uTunnel);
          float a = body * clamp(.2 + vLayer * .17 + (n - .5) * 1.5, 0., .96) * uShow * smoothstep(1.5, 9., length(vCar));
          // 눈이 스스로 띠는 희미한 밤빛에 가로등과 미등이 비쳐요.
          vec3 light = vec3(.045, .049, .056) + snowLight(vAt, vCar) * vec3(.2, .21, .22);
          vec3 tail = vCar - vec3(0., .8, 2.2);
          light += vec3(1., .07, .03) * step(0., tail.z) * 3.2 / (9. + dot(tail, tail));
          light *= .1 + n * n * 3.;
          // 막이 덮은 만큼 그 앞의 안개에 번진 가로등 빛도 지워져요. 다시 더하지 않으면 주황 안개 속에 파란 구멍이 뚫려 보여요.
          vec3 ray = vAt - cameraPosition; float far = length(ray);
          for (int i = 0; i < ${LAMPS}; i++) light += lampHaze(uLamps[i] - cameraPosition, ray / far, far, uGlow[i], vec3(0., uShade[i], 0.)) * uFog;
          gl_FragColor = vec4(light * a, a);
        }`,
    });
    this.mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(WIDE, TALL).translate(0, TALL / 2 - 7, 0), material, LAYERS.length);
    // 먼 막부터 그려요.
    LAYERS.forEach((back, i) => this.mesh.setMatrixAt(LAYERS.length - 1 - i, new THREE.Matrix4().makeTranslation(0, 0, back)));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 4;
    this.mesh.visible = false;
  }

  /** s는 눈보라 앞면이 와 있는 자리(길을 따라 잰 m), show는 드러난 정도 0..1, fog는 안개의 짙기 */
  update(dt: number, road: Road, s: number, show: number, lamps: THREE.PointLight[], fog: number): void {
    this.mesh.visible = show > 0;
    if (!show) return;
    const p = road.at(s);
    this.uniforms.uNow.value += dt;
    this.uniforms.uShow.value = show;
    this.uniforms.uTunnel.value = p.tunnel;
    this.uniforms.uFog.value = fog * airGlow(fog);
    lamps.forEach((lamp, i) => this.uniforms.uGlow.value[i].copy(lamp.color).multiplyScalar(lamp.intensity));
    this.mesh.position.set(p.x, p.y, p.z);
    this.mesh.rotation.y = -p.psi;
  }
}

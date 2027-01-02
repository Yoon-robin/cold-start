import * as THREE from 'three';
import type { Road } from '../sim/road.ts';
import { airGlow, LAMP_HAZE } from './haze.ts';
import { crustMap, WISP } from './snow.ts';
import { LAMPS, SNOW_LIGHT, type SnowLight } from './snowfall.ts';

const WIDE = 170, TALL = 58;
/** 막 사이의 거리(m). 앞의 막은 성글고 뒤로 갈수록 짙어요. */
const LAYERS = [0, 5, 12, 22, 36];

/** 뒤쫓아오는 눈보라의 앞면. 길을 가로막고 서서 부풀며 다가오는 눈의 벽이에요. */
export class Stormfront {
  readonly mesh: THREE.InstancedMesh;
  private readonly uniforms: { uNow: { value: number }; uShow: { value: number }; uTunnel: { value: number }; uFog: { value: number }; uGlow: { value: THREE.Color[] }; uCrust: { value: THREE.Texture } } & SnowLight;

  constructor(light: SnowLight) {
    this.uniforms = { ...light, uNow: { value: 0 }, uShow: { value: 0 }, uTunnel: { value: 0 }, uFog: { value: 0 }, uGlow: { value: Array.from({ length: LAMPS }, () => new THREE.Color(0)) }, uCrust: { value: crustMap() } };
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
        uniform float uNow, uShow, uTunnel, uFog, uShade[${LAMPS}]; uniform vec3 uGlow[${LAMPS}], uAir, uPale;
        varying vec2 vPane; varying vec3 vAt, vCar; flat varying float vLayer;
        ${SNOW_LIGHT}
        ${LAMP_HAZE}
        ${WISP}
        void main() {
          // 진짜 눈보라의 벽은 거의 고른 막이고, 떨어지는 눈이 세로로 늘어진 옅은 결만 있어요(docs/REALISM.md). 겹마다 다른 자리를 읽고 서로 엇갈려 밀려요.
          float way = mod(vLayer, 2.) * 2. - 1.;
          vec2 q = vPane * vec2(.017, .008) + vec2(vLayer * .37 + uNow * .03 * way, vLayer * .21 - uNow * .035);
          float lod = log2(length(fwidth(q)) * 360. + 1e-4);
          float n = wisp(q, bendOf(q * .45 + uNow * .004, lod), vec2(0.), lod);
          // 꼭대기는 넓고 둥근 덩이로 부풀고 하늘에 녹아들어요.
          float top = 30. + vLayer * 6. + (texture2D(uCrust, vec2(vPane.x * .0035 + uNow * .004 * way, vLayer * .31 + uNow * .003)).r - .5) * 42. + (n - .5) * 10.;
          float body = (1. - smoothstep(top - 30., top, vPane.y)) * (1. - smoothstep(${(WIDE / 2 - 30).toFixed(1)}, ${(WIDE / 2).toFixed(1)}, abs(vPane.x)));
          // 터널 벽과 만나는 곳이 칼로 자른 듯 보이지 않게 해요.
          body *= mix(1., (1. - smoothstep(2., 5.6, abs(vPane.x))), uTunnel);
          float a = body * clamp(.24 + vLayer * .17 + (n - .5) * 1.3, 0., .97) * uShow * smoothstep(1.5, 9., length(vCar));
          // 떠 있는 눈도 둘레의 하늘과 눈밭만큼 밝아요. 거기에 가로등과 미등이 비쳐요.
          vec3 light = vec3(.034, .036, .04) * (1.3 - .5 * smoothstep(0., 24., vPane.y)) + max(uAir, .7 * uPale) + snowLight(vAt, vCar) * vec3(.2, .21, .22);
          vec3 tail = vCar - vec3(0., .8, 2.2);
          float back = dot(tail, tail);
          // 미등은 몇 미터 안의 눈만 물들여요. 멀리까지 번지면 눈보라가 통째로 분홍빛이 돼요.
          light += vec3(1., .07, .03) * step(0., tail.z) * 3.2 / (9. + back + .02 * back * back);
          light *= .4 + n * 1.2;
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
    this.uniforms.uFog.value = fog * airGlow();
    lamps.forEach((lamp, i) => this.uniforms.uGlow.value[i].copy(lamp.color).multiplyScalar(lamp.intensity));
    this.mesh.position.set(p.x, p.y, p.z);
    this.mesh.rotation.y = -p.psi;
  }
}

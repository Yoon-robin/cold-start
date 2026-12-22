import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';

// 빠를수록 화면 바깥이 흘러요. 차 안은 함께 움직이니 흐려지지 않아요(차 안 그림은 투명도가 0이에요).
const Rush = {
  uniforms: { tDiffuse: { value: null }, uSpeed: { value: 0 }, uTurn: { value: 0 } },
  vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }',
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse; uniform float uSpeed, uTurn; varying vec2 vUv;
    void main() {
      vec4 own = texture2D(tDiffuse, vUv);
      vec2 c = vUv - .5;
      vec2 flow = c * dot(c, c) * uSpeed + vec2(uTurn, 0.);
      vec4 sum = vec4(own.rgb, 1.) * .001;
      // 표본 사이가 줄무늬로 보이지 않게 점마다 조금씩 어긋나게 찍어요.
      float shift = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - .5;
      for (float i = -4.; i <= 4.; i++) {
        vec4 s = texture2D(tDiffuse, vUv + flow * (i + shift) / 9.);
        sum += vec4(s.rgb, 1.) * smoothstep(.4, .9, s.a);
      }
      gl_FragColor = vec4(mix(own.rgb, sum.rgb / sum.a, smoothstep(.4, .9, own.a)), 1.);
    }`,
};

const Grade = {
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uFade: { value: 1 }, uLens: { value: 1 } },
  vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }',
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse; uniform float uTime, uFade, uLens; varying vec2 vUv;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(41.31, 289.17)) + uTime * 61.) * 43758.5453); }
    vec3 film(vec3 x) { return clamp((x * (2.51 * x + .03)) / (x * (2.43 * x + .59) + .14), 0., 1.); }
    void main() {
      vec2 c = vUv - .5;
      // 넓은 렌즈: 가운데가 살짝 부풀고, 가장자리에서 색이 조금 어긋나요. 네 귀퉁이는 그대로 둬요.
      vec2 bent = c * (1. + uLens * .14 * dot(c, c)) / (1. + uLens * .07);
      float split = uLens * .006 * dot(c, c);
      vec3 color = vec3(texture2D(tDiffuse, .5 + bent * (1. - split)).r, texture2D(tDiffuse, .5 + bent).g, texture2D(tDiffuse, .5 + bent * (1. + split)).b);
      color *= mix(1., smoothstep(.95, .2, length(c)), .5);
      float l = dot(color, vec3(.2126, .7152, .0722));
      // 밤눈: 어두운 곳은 채도를 낮추고 푸르게
      color = mix(vec3(l) * vec3(.74, .92, 1.22), color, smoothstep(.0, .05, l));
      color = film(color);
      color = mix(color * 12.92, 1.055 * pow(max(color, 0.), vec3(1. / 2.4)) - .055, step(.0031308, color));
      color += (hash(gl_FragCoord.xy) - .5) * .026;
      gl_FragColor = vec4(color * uFade, 1.);
    }`,
};

export class Post {
  readonly composer: EffectComposer;
  private readonly grade: ShaderPass;
  private readonly bloom: UnrealBloomPass;
  private readonly rush = new ShaderPass(Rush);

  constructor(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, samples: number) {
    const target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples });
    this.composer = new EffectComposer(renderer, target);
    this.composer.addPass(new RenderPass(scene, camera));
    this.composer.addPass(this.rush);
    this.bloom = new UnrealBloomPass(new THREE.Vector2(4, 4), 0.34, 0.75, 1.1);
    this.composer.addPass(this.bloom);
    this.grade = new ShaderPass(Grade);
    this.composer.addPass(this.grade);
  }

  resize(width: number, height: number, ratio: number): void {
    this.composer.setPixelRatio(ratio);
    this.composer.setSize(width, height);
  }

  /** 렌즈 느낌(흐름, 부풂)을 켜고 꺼요. */
  setLens(isOn: boolean, hasRush: boolean): void {
    this.grade.uniforms.uLens.value = Number(isOn);
    this.rush.enabled = isOn && hasRush;
  }

  /** speed는 m/s, turn은 도는 빠르기(rad/s) */
  render(dt: number, fade: number, speed: number, turn: number): void {
    this.rush.uniforms.uSpeed.value = speed * 0.013;
    this.rush.uniforms.uTurn.value = turn * 0.011;
    this.grade.uniforms.uTime.value = (this.grade.uniforms.uTime.value + dt) % 10;
    this.grade.uniforms.uFade.value = fade;
    this.composer.render(dt);
  }
}

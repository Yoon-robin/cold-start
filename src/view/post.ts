import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { FullScreenQuad, Pass } from 'three/addons/postprocessing/Pass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { lerp } from '../sim/random.ts';

/** 카메라에 가장 가까이 그려지는 거리(m) */
export const NEAR = 0.06;
/**
 * 셔터가 열려 있는 시간(초). move는 나아가서, turn은 고개가 돌아서 생기는 번짐이에요.
 * 운전석에서 도는 것까지 길게 열면 미끄러질 때마다 굽이와 표지가 뭉개져요.
 * 길가의 카메라는 차를 따라 고개를 돌려서 배경이 흘러요.
 */
const SHUTTER = { seat: { move: 1 / 40, turn: 1 / 75 }, roadside: { move: 1 / 48, turn: 1 / 48 } } as const;
/** 함께 달리는 차를 감싸는 상자의 가운데 높이와, 옆·위·앞으로 뻗은 길이(m), 되짚을 차의 가장 많은 수. 바닥은 길이라 빼요. */
const HULL = { y: 0.85, half: new THREE.Vector3(1.08, 0.79, 2.6), most: 3 } as const;

// 점마다 지난 프레임에 어디 있었는지 깊이로 되짚어, 셔터가 열린 동안 움직인 만큼 흐리게 해요.
// 가까운 길가는 흐르고 먼 산과 굽이는 또렷해요. 함께 달리는 차(uHull 안의 점)는 그 차가 있던 자리로 되짚어요. 길처럼 서 있다고 보면 바짝 따라갈 때 번져요. 차 안은 함께 움직이니 흐려지지 않아요(차 안 그림은 투명도가 0이에요).
// 두 번에 나눠 찍어요. 먼저 짧게(uIsShort) 번져 둔 것을 다시 성기게 찍으면, 열넷씩 두 번으로 이백 번 가까이 찍은 것처럼 이어져요. 한 번에 찍으면 반짝이는 눈이 점선으로 끊기고, 어긋나게 찍어 감추면 천 같은 무늬가 깔려요.
const Rush = {
  uniforms: { tDiffuse: { value: null as THREE.Texture | null }, tDepth: { value: null as THREE.Texture | null }, uBack: { value: new THREE.Matrix4() }, uHull: { value: Array.from({ length: HULL.most }, () => new THREE.Matrix4()) }, uHullBack: { value: Array.from({ length: HULL.most }, () => new THREE.Matrix4()) }, uHulls: { value: 0 }, uOpen: { value: 0 }, uTick: { value: 0 }, uIsShort: { value: false }, uIsPan: { value: false }, uNear: { value: 0 } },
  vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }',
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse; uniform highp sampler2D tDepth; uniform highp mat4 uBack, uHull[${HULL.most}], uHullBack[${HULL.most}]; uniform int uHulls; uniform float uOpen, uTick, uNear; uniform bool uIsShort, uIsPan; varying vec2 vUv;
    void main() {
      vec4 own = texture2D(tDiffuse, vUv);
      highp vec4 seen = vec4(vec3(vUv, texture2D(tDepth, vUv).r) * 2. - 1., 1.), was = uBack * seen;
      // 밖에서 본 내 차. 따라 찍는 손이 어긋난 만큼은 차도 번져요.
      bool isFollowed = false;
      for (int i = 0; i < uHulls; i++) {
        highp vec4 hull = uHull[i] * seen;
        vec3 at = abs(hull.xyz / hull.w);
        if (max(at.x, max(at.y, at.z)) < 1.) { was = uHullBack[i] * seen; isFollowed = own.a < .4; break; }
      }
      vec2 flow = (vUv - (was.xy / was.w * .5 + .5)) * uOpen;
      flow *= min(1., .12 / max(length(flow), 1e-5));
      vec4 sum = vec4(own.rgb, 1.) * .001;
      // 한 번에 찍는 수의 제곱이 번진 길이(점)를 채워야 사이가 안 비어요.
      int taps = int(clamp(ceil(sqrt(length(flow * vec2(textureSize(tDiffuse, 0))) / 1.3)), 2., 14.));
      if (uIsShort) flow /= float(taps);
      highp float front = texture2D(tDepth, vUv).r;
      for (int i = 0; i < taps; i++) {
        vec2 at = vUv + flow * ((float(i) + .5) / float(taps) - .5);
        vec4 s = texture2D(tDiffuse, at);
        // 사진에서 차 앞을 스치는 기둥에는 뒤의 차가 비쳐야 해요. 차를 빼고 번지면 기둥이 계단처럼 끊겨요.
        float seen = uIsPan && !isFollowed && texture2D(tDepth, at).r > front ? 1. : 0.;
        sum += vec4(s.rgb, 1.) * max(seen, isFollowed ? 1. - smoothstep(.1, .6, s.a) : smoothstep(.4, .9, s.a));
      }
      vec3 still = isFollowed ? sum.rgb / sum.a : own.rgb;
      if (!uIsShort && own.a < .4) {
        // 눈은 먼 길에 초점을 맞춰요. 코앞의 계기판과 핸들은 살짝 번져요.
        vec2 tall = vec2(float(textureSize(tDiffuse, 0).y) / float(textureSize(tDiffuse, 0).x), 1.);
        // 넓게 번질수록 촘촘히 찍어야 물방울 하나가 여러 점으로 갈라지지 않아요.
        float dots = uNear > .004 ? 40. : 8.; still /= dots + 1.;
        for (float k = 0.; k < dots; k++) still += texture2D(tDiffuse, vUv + uNear * sqrt((k + .6) / dots) * tall * vec2(cos(k * 2.4), sin(k * 2.4))).rgb / (dots + 1.);
        // 틈, 손과 핸들이 맞닿은 곳, 송풍구 안에는 빛이 못 들어가요. 양옆의 점이 둘 다 더 가까우면 움푹 팬 자리예요.
        // 깊이 값은 평평한 면에서 화면을 따라 곧게 변해서, 양옆의 가운데와 견주기만 하면 돼요.
        highp float here = texture2D(tDepth, vUv).r, far = ${NEAR.toFixed(2)} / max(1. - here, 1e-4);
        float turn = 6.283 * fract(sin(dot(gl_FragCoord.xy, vec2(12.99, 78.23)) + uTick) * 43758.55), shut = 0.;
        for (float k = 1.; k <= SHADES; k++) {
          float reach = .042 / SHADES * k;
          vec2 o = tall * reach * .8 / far * vec2(cos(turn + k * 2.4), sin(turn + k * 2.4));
          highp float sunk = (here - .5 * (texture2D(tDepth, vUv + o).r + texture2D(tDepth, vUv - o).r)) * far * far / ${NEAR.toFixed(2)} / reach;
          shut += clamp(sunk * 1.6, 0., 1.) * (1. - smoothstep(1.2, 3.5, sunk));
        }
        // 등불이 바로 비추는 데와 창밖의 눈가루에는 그늘이 덜 져요. 밖에서 본 차에는 앞에 낀 눈가루 위로 외곽선처럼 그려져서 넣지 않아요.
        if (!isFollowed) still *= 1. - .8 * smoothstep(0., .75, shut / SHADES) * (1. - smoothstep(.015, .08, dot(still, vec3(.3, .6, .1))));
      }
      gl_FragColor = vec4(mix(still, sum.rgb / sum.a, smoothstep(.4, .9, own.a)), uIsShort ? own.a : 1.);
    }`,
};

/** 짧게 번진 그림을 따로 두어요. composer의 두 장을 쓰면 되짚는 데 쓸 깊이가 덮어써져요. */
class RushPass extends Pass {
  private readonly material: THREE.ShaderMaterial;
  private readonly quad: FullScreenQuad;
  private readonly short = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false });
  /** shades는 틈의 그늘을 재는 횟수예요. */
  constructor(shades: number) {
    super();
    this.material = new THREE.ShaderMaterial({ ...Rush, defines: { SHADES: shades.toFixed(1) } });
    this.quad = new FullScreenQuad(this.material);
  }
  get uniforms(): typeof Rush.uniforms { return this.material.uniforms as typeof Rush.uniforms; }

  override setSize(width: number, height: number): void { this.short.setSize(width, height); }
  override render(renderer: THREE.WebGLRenderer, out: THREE.WebGLRenderTarget, seen: THREE.WebGLRenderTarget): void {
    this.draw(renderer, seen, this.short, true);
    this.draw(renderer, this.short, out, false);
  }
  private draw(renderer: THREE.WebGLRenderer, from: THREE.WebGLRenderTarget, to: THREE.WebGLRenderTarget, isShort: boolean): void {
    this.uniforms.tDiffuse.value = from.texture;
    this.uniforms.uIsShort.value = isShort;
    renderer.setRenderTarget(to);
    this.quad.render(renderer);
  }
}

// 빙판에 앞 풍경을 비춰요. 빙판 그림은 투명도가 1을 넘는데, 넘은 만큼이 매끈한 정도예요(snow.ts).
// 이미 그린 화면에서 빛이 튕겨 가는 길을 되짚어 부딪힌 곳의 색을 가져와요. 화면 밖이면 밤하늘이 비쳐요.
const Mirror = {
  uniforms: { tDiffuse: { value: null }, tDepth: { value: null }, uProject: { value: new THREE.Matrix4() }, uUnproject: { value: new THREE.Matrix4() }, uEye: { value: new THREE.Matrix4() }, uUp: { value: new THREE.Vector3(0, 1, 0) }, uSky: { value: new THREE.Color() }, uBody: { value: new THREE.Matrix4() }, uHasPaint: { value: false } },
  vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }',
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse; uniform highp sampler2D tDepth; uniform highp mat4 uProject, uUnproject, uEye, uBody; uniform bool uHasPaint; uniform vec3 uUp, uSky; varying vec2 vUv;
    float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
    float soft(vec2 p) { vec2 i = floor(p), f = fract(p); f *= f * (3. - 2. * f); return mix(mix(hash(i), hash(i + vec2(1., 0.)), f.x), mix(hash(i + vec2(0., 1.)), hash(i + 1.), f.x), f.y); }
    highp vec3 place(vec2 at) { highp vec4 p = uUnproject * vec4(vec3(at, texture2D(tDepth, at).r) * 2. - 1., 1.); return p.xyz / p.w; }
    // 보닛이 바라보는 쪽(차 좌표). cabin-glass.ts의 bonnet이 그리는 모양의 기울기예요.
    vec3 bonnet(vec3 at) {
      float v = abs(at.x) / .8, t = clamp((-.996 - at.z) / 1.17, 0., 1.), crease = (v - .51 - t * .12) * 11.;
      float side = (-70. * v - 294. * pow(v, 5.) - 286. * crease * exp(-crease * crease)) / 800.;
      return normalize(vec3(-sign(at.x) * side, 1., -(45. + 505. * pow(t, 4.)) / 1170.));
    }
    void main() {
      vec4 own = texture2D(tDiffuse, vUv);
      bool isPaint = own.a < 0.;
      float ice = isPaint ? min(-own.a, 1.) : clamp(own.a - 1., 0., 1.);
      if (ice < .02 || isPaint && !uHasPaint) { gl_FragColor = vec4(own.rgb, clamp(own.a, 0., 1.)); return; }
      highp vec3 from = place(vUv);
      vec3 look = normalize(from);
      // 얼음은 거울처럼 평평하지 않고 살짝 울어요.
      highp vec2 ground = (uEye * vec4(from, 1.)).xz;
      vec2 wave = vec2(soft(ground * .9), soft(ground * .9 + 40.)) - .5 + (vec2(soft(ground * 5.), soft(ground * 5. + 40.)) - .5) * .4;
      vec3 up = normalize(uUp + (vec4(wave.x, 0., wave.y, 0.) * uEye).xyz * .022);
      if (isPaint) up = bonnet((uBody * vec4(from, 1.)).xyz) * mat3(uBody);
      vec3 ray = reflect(look, up);
      float shift = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))));
      vec3 seen = uSky;
      float t = .5 * (1. + shift * .3), last = 0.;
      if (isPaint) {
        // 부딪히는 것이 없으면 그쪽 하늘이 비쳐요. 가로등 불빛과 번짐도 여기서 와요.
        highp vec4 p = uProject * vec4(ray, 0.);
        vec2 at = p.xy / p.w * .5 + .5;
        vec2 rim = smoothstep(vec2(0.), vec2(.12), at) * smoothstep(vec2(0.), vec2(.12), 1. - at);
        vec4 s = texture2D(tDiffuse, at);
        if (p.w > 0. && s.a > .9) seen = mix(uSky, min(s.rgb, 8.), rim.x * rim.y);
      }
      for (int i = 0; i < 20; i++) {
        highp vec4 p = uProject * vec4(from + ray * t, 1.);
        vec2 at = p.xy / p.w * .5 + .5;
        if (p.w < 0. || at.x < 0. || at.x > 1. || at.y > 1.) break;
        float over = place(at).z - (from.z + ray.z * t);
        if (over > 0. && over < 1. + (t - last) * 1.5 && abs(texture2D(tDiffuse, at).a - 1.) < .1) {
          float near = last, far = t;
          for (int k = 0; k < 4; k++) {
            float mid = (near + far) * .5;
            p = uProject * vec4(from + ray * mid, 1.); at = p.xy / p.w * .5 + .5;
            if (place(at).z > from.z + ray.z * mid) far = mid; else near = mid;
          }
          // 눈길의 얼음은 바퀴에 긁히고 서리가 앉아서, 비친 그림이 위아래로 길게 번져요. 닿는 데서 멀어질수록 더 번져서 차는 바퀴 둘레만 알아볼 수 있어요.
          float blur = (isPaint ? .004 + .02 * (1. - ice) : .012 + .075 * (1. - ice * .55)) * far / (far + (isPaint ? 6. : 2.5));
          vec4 sum = vec4(0.);
          for (float k = -2.5; k <= 2.5; k++) { float o = (k + shift - .5) * .4; vec4 s = texture2D(tDiffuse, at + vec2(isPaint ? 0. : blur * .16 * sin(k * 2.4 + shift * 6.28), o * blur * 2.)); sum += vec4(min(s.rgb, 8.), 1.) * step(.9, s.a) * step(s.a, 1.1); }
          vec2 rim = smoothstep(vec2(0.), vec2(.06), at) * smoothstep(vec2(0.), vec2(.06), 1. - at);
          if (sum.a > 0.) seen = mix(uSky, sum.rgb / sum.a, rim.x * rim.y);
          break;
        }
        last = t; t *= 1.32;
      }
      float bounce = .04 + .96 * pow(1. - clamp(dot(-look, up), 0., 1.), 5.);
      gl_FragColor = vec4(mix(own.rgb, seen, bounce * ice), isPaint ? 0. : 1.);
    }`,
};

const Grade = {
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uFade: { value: 1 }, uLens: { value: 1 }, uLight: { value: 1 }, uGain: { value: 1 }, uGrain: { value: 1 } },
  vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }',
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse; uniform float uTime, uFade, uLens, uLight, uGain, uGrain; varying vec2 vUv;
    // 낟알은 영상처럼 1초에 서른 번만 바뀌어요. 그림마다 바꾸면 빠른 화면에서 섞여 사라져요.
    vec3 hash(vec2 p) { vec3 q = fract(vec3(p.xyx + floor(uTime * 30.) * 7.) * vec3(.1031, .1030, .0973)); q += dot(q, q.yxz + 33.33); return fract((q.xxy + q.yzz) * q.zyx) - .5; }
    vec3 film(vec3 x) { return clamp((x * (2.51 * x + .03)) / (x * (2.43 * x + .59) + .14), 0., 1.); }
    void main() {
      vec2 c = vUv - .5;
      // 넓은 렌즈: 가운데가 살짝 부풀고, 가장자리에서 색이 조금 어긋나요. 네 귀퉁이는 그대로 둬요.
      vec2 bent = c * (1. + uLens * .14 * dot(c, c)) / (1. + uLens * .07);
      float split = uLens * .006 * dot(c, c);
      vec3 color = vec3(texture2D(tDiffuse, .5 + bent * (1. - split)).r, texture2D(tDiffuse, .5 + bent).g, texture2D(tDiffuse, .5 + bent * (1. + split)).b);
      color *= uGain * mix(1., (1. - smoothstep(.2, .95, length(c))), .5);
      // 밤에 찍은 카메라: 어두운 곳은 색이 빠지며 까맣게 잠기고, 등불의 한가운데는 색을 잃고 하얗게 타요.
      float l = dot(color, vec3(.2126, .7152, .0722)), peak = max(color.r, max(color.g, color.b));
      color = mix(vec3(l), color, mix(.5, 1., smoothstep(.0, .05, peak)));
      color *= l / (l + .006);
      color = mix(color, vec3(peak), .75 * smoothstep(1.2, 7., peak));
      // 카메라의 세 빛깔은 서로 조금씩 섞여요. 안 섞으면 노란 표지와 빨간 등이 물감처럼 순한 원색이에요.
      color = mix(color, vec3(dot(color, vec3(.33, .5, .17))), .07);
      color = film(color);
      color = mix(color * 12.92, 1.055 * pow(max(color, 0.), vec3(1. / 2.4)) - .055, step(.0031308, color));
      // 밝기 설정: 어두운 곳만 들어 올려요. 전조등과 표지판은 하얗게 날아가지 않아요.
      color = pow(color, vec3(1. / uLight));
      // 낟알: 까만 곳에는 거의 없고 어스름한 곳에서 가장 굵어요. 색 얼룩은 더 크고 옅어요.
      // 이웃한 점끼리 조금씩 섞어야 뭉친 낟알이 돼요. 칸을 부드럽게 이으면 천 같은 무늬가 깔려요.
      vec2 at = floor(gl_FragCoord.xy / max(1., floor(float(textureSize(tDiffuse, 0).y) / 1000. + .5)));
      vec3 grain = hash(at) + .7 * hash(at + vec2(1., 0.)) + .7 * hash(at + vec2(0., 1.)) + .5 * hash(at + 1.);
      float shown = dot(color, vec3(.3, .6, .1)), rough = .007 + .06 * sqrt(max(shown, 0.)) * (1. - .75 * shown);
      color += mix(vec3(grain.g), grain, .3) * rough * uGrain * (.3 + .7 * uLens);
      gl_FragColor = vec4(color * uFade, 1.);
    }`,
};

export class Post {
  readonly composer: EffectComposer;
  private readonly grade: ShaderPass;
  private readonly bloom: UnrealBloomPass;
  private readonly mirror = new ShaderPass(Mirror);
  private readonly rush: RushPass;
  private readonly camera: THREE.PerspectiveCamera;
  /** 지난 프레임의 시점 */
  private readonly before = { at: new THREE.Vector3(), turn: new THREE.Quaternion(), stood: new Map<THREE.Object3D, THREE.Matrix4>() };
  private isFirst = true;
  /** 시점이 막 건너뛰었는지. 지난 프레임과 이어지지 않으니 흐름을 넣지 않아요. */
  isCut = true;
  private hasLens = true;
  /** 멈춘 장면을 찍을 때 카메라와 차들이 함께 달리던 빠르기(m/s)와 셔터가 열려 있는 시간(초). 차는 또렷하고 둘레가 흘러요. null이면 지난 그림에서 움직인 만큼 흘려요. */
  pan: { readonly velocity: THREE.Vector3; readonly open: number } | null = null;
  private shutter: (typeof SHUTTER)[keyof typeof SHUTTER] = SHUTTER.seat;

  constructor(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera, samples: number, shades: number) {
    this.camera = camera;
    this.rush = new RushPass(shades);
    const target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples, depthTexture: new THREE.DepthTexture(4, 4) });
    this.composer = new EffectComposer(renderer, target);
    this.composer.addPass(new RenderPass(scene, camera));
    this.composer.addPass(this.mirror);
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
  setLens(isOn: boolean): void {
    this.grade.uniforms.uLens.value = Number(isOn);
    this.hasLens = isOn;
  }

  /** 화면 밝기. 1이 본래 밝기예요. */
  setLight(light: number): void { this.grade.uniforms.uLight.value = light; }

  /** 조리개를 연 정도. 1이 달릴 때예요. */
  set gain(gain: number) { this.grade.uniforms.uGain.value = gain; }

  /** 낟알의 굵기. 1이 밤이에요. 밝을수록 카메라가 감도를 낮춰서 고와져요. */
  set grain(grain: number) { this.grade.uniforms.uGrain.value = grain; }

  /** 옆 창을 보는 정도 0..1. 길가가 바로 앞이라, 앞을 볼 때만큼 셔터를 열면 눈둑이 통째로 뭉개져요. */
  aside = 0;
  set shot(shot: keyof typeof SHUTTER) { this.shutter = SHUTTER[shot]; }

  /** hulls는 나와 함께 달리거나 카메라가 따라가는 차들. ice는 앞에 보이는 빙판이 바라보는 쪽(세계 좌표), body는 보닛이 보일 때 차의 자리. 둘 다 없으면 비추는 단계를 건너뛰어요. */
  render(dt: number, fade: number, hulls: readonly THREE.Object3D[], ice: THREE.Vector3 | null, body: THREE.Matrix4 | null, sky: THREE.Color): void {
    const { camera, before, pan } = this;
    camera.updateMatrixWorld();
    this.rush.enabled = this.hasLens || pan !== null;
    this.rush.uniforms.uIsPan.value = pan !== null;
    const depth = this.composer.readBuffer.depthTexture;
    this.rush.uniforms.tDepth.value = this.mirror.uniforms.tDepth.value = depth;
    // 첫 그림에는 빙판이 없어도 켜요. 셰이더를 그때 만들어 두면 첫 빙판에서 멈칫하지 않아요.
    this.mirror.enabled = ice !== null || body !== null || this.isFirst;
    this.isFirst = false;
    if (ice || body) {
      const { uniforms } = this.mirror;
      uniforms.uHasPaint.value = body !== null;
      uniforms.uProject.value.copy(camera.projectionMatrix);
      uniforms.uUnproject.value.copy(camera.projectionMatrixInverse);
      uniforms.uEye.value.copy(camera.matrixWorld);
      if (ice) uniforms.uUp.value.copy(ice).transformDirection(camera.matrixWorldInverse);
      if (body) uniforms.uBody.value.copy(body).invert().multiply(camera.matrixWorld);
      uniforms.uSky.value.copy(sky);
    }
    const { turn } = this.shutter, move = lerp(this.shutter.move, turn, this.aside), at = new THREE.Vector3(), facing = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1);
    camera.matrixWorld.decompose(at, facing, new THREE.Vector3());
    if (pan) {
      const back = pan.velocity.clone().multiplyScalar(-pan.open), shift = new THREE.Matrix4().makeTranslation(back);
      before.at.copy(at).add(back); before.turn.copy(facing);
      before.stood = new Map(hulls.map((hull) => [hull, shift.clone().multiply(hull.matrixWorld)]));
    }
    const past = new THREE.Matrix4().compose(before.at, facing.clone().slerp(before.turn, turn / move), one);
    this.rush.uniforms.uBack.value.multiplyMatrices(camera.projectionMatrix, past.invert()).multiply(camera.matrixWorld).multiply(camera.projectionMatrixInverse);
    const { uHull, uHullBack, uHulls } = this.rush.uniforms;
    // 막 나타난 차는 어디 있었는지 몰라서 다음 그림부터 되짚어요.
    const known = hulls.filter((hull) => before.stood.has(hull)).slice(0, HULL.most);
    uHulls.value = known.length;
    for (const [i, hull] of known.entries()) {
      const back = hull.matrixWorld.clone().invert();
      uHull.value[i].makeScale(1 / HULL.half.x, 1 / HULL.half.y, 1 / HULL.half.z).multiply(new THREE.Matrix4().makeTranslation(0, -HULL.y, 0)).multiply(back).multiply(camera.matrixWorld).multiply(camera.projectionMatrixInverse);
      uHullBack.value[i].multiplyMatrices(camera.projectionMatrix, past).multiply(before.stood.get(hull)!).multiply(back).multiply(camera.matrixWorld).multiply(camera.projectionMatrixInverse);
    }
    before.stood = new Map(hulls.map((hull) => [hull, hull.matrixWorld.clone()]));
    before.at.copy(at); before.turn.copy(facing);
    this.rush.uniforms.uOpen.value = pan ? 1 : this.isCut ? 0 : move / Math.max(dt, 0.004);
    this.isCut = false;
    this.grade.uniforms.uTime.value = (this.grade.uniforms.uTime.value + dt) % 10;
    this.rush.uniforms.uNear.value = body ? 0.0055 : 0.0025;
    this.rush.uniforms.uTick.value = Math.floor(this.grade.uniforms.uTime.value * 30) * 0.37;
    this.grade.uniforms.uFade.value = fade;
    this.composer.render(dt);
  }
}

import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

/** 내 눈만 보는 칸. 거울과 둘레를 찍는 카메라는 작은 그림이라 그늘을 재지 않아요. */
const MINE = 3;
/** 그늘을 찾는 둘레(m)와 재는 횟수. 눈둑 아래, 나무 밑동, 집의 처마까지 닿아요. */
const REACH = 2.6, TAPS = 12;
/** 이보다 먼 데는 그늘이 한 점보다 작아요(m). */
const FAR = 95;

const VERTEX = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }';
/** 깊이를 눈에서 본 자리(m)로 되돌려요. 깊이 그림의 칸 한가운데를 읽어요. 칸 사이를 읽으면 줄마다 다른 칸이 잡혀서, 평평한 길에 어두운 가로줄이 그어져요. */
const PLACE = /* glsl */ `
  uniform highp sampler2D tDepth; uniform vec4 uLens; uniform highp vec2 uDeep; varying vec2 vUv;
  highp float gap(vec2 at) { return uDeep.y / (texture2D(tDepth, at).r * 2. - 1. + uDeep.x); }
  highp vec3 place(highp vec2 at) { highp vec2 size = vec2(textureSize(tDepth, 0)); at = (floor(at * size) + .5) / size; highp float far = gap(at); return vec3(((at * 2. - 1.) * uLens.xy + uLens.zw) * far, -far); }`;

/** 점마다 둘레에서 하늘을 가리는 몫. x는 남는 빛 0..1, y는 거리예요. */
const MEASURE = /* glsl */ `
  ${PLACE}
  void main() {
    // 절반 크기로 재서 점의 가운데가 네 칸이 만나는 모서리예요. 살짝 옮겨 한 칸을 골라요.
    highp vec2 dot1 = 1. / vec2(textureSize(tDepth, 0)), mid = vUv + dot1 * .25;
    highp vec3 here = place(mid);
    if (-here.z > ${FAR.toFixed(1)}) { gl_FragColor = vec4(1., -here.z, 0., 1.); return; }
    // 모서리를 넘지 않게, 양옆 가운데 가까운 쪽으로 면의 기울기를 재요.
    highp vec3 right = place(mid + vec2(dot1.x, 0.)) - here, left = here - place(mid - vec2(dot1.x, 0.));
    highp vec3 top = place(mid + vec2(0., dot1.y)) - here, low = here - place(mid - vec2(0., dot1.y));
    vec3 up = normalize(cross(abs(right.z) < abs(left.z) ? right : left, abs(top.z) < abs(low.z) ? top : low));
    // 네 점씩 네 줄이 저마다 다른 쪽을 재고, 흐릴 때 한데 모여요.
    vec2 cell = mod(floor(gl_FragCoord.xy), 4.);
    float turn = 6.283 * (cell.x * 4. + cell.y + .5) / 16., shut = 0.;
    vec2 wide = min(${REACH.toFixed(2)} / -here.z, .5) * .5 / uLens.xy;
    for (float k = 0.; k < ${TAPS.toFixed(1)}; k++) {
      float far = (k + .6) / ${TAPS.toFixed(1)};
      vec3 off = place(mid + wide * far * far * vec2(cos(turn + k * 2.4), sin(turn + k * 2.4))) - here;
      float span = length(off);
      shut += clamp(dot(off, up) / max(span, 1e-4) - .04 - .001 * -here.z, 0., 1.) * clamp(1. - span * span / ${(REACH * REACH).toFixed(3)}, 0., 1.);
    }
    gl_FragColor = vec4(clamp(1. - 3.2 * shut / ${TAPS.toFixed(1)}, 0., 1.), -here.z, 0., 1.);
  }`;

const SMOOTH = /* glsl */ `
  uniform sampler2D tShade; varying vec2 vUv;
  void main() {
    vec2 dot1 = 1. / vec2(textureSize(tShade, 0)), sum = vec2(0.);
    float far = texture2D(tShade, vUv).g;
    for (float x = -1.5; x < 2.; x++) for (float y = -1.5; y < 2.; y++) {
      vec2 s = texture2D(tShade, vUv + (vec2(x, y) + .5) * dot1).rg;
      sum += vec2(s.r, 1.) * (max(0., 1. - abs(s.g - far) / (.12 + far * .04)) + 1e-4);
    }
    gl_FragColor = vec4(sum.r / sum.g, far, 0., 1.);
  }`;

// 하늘빛만 가려요. 전조등과 달이 곧장 비춘 몫에는 그늘이 지지 않아요. 하늘빛만 받은 눈의 밝기(uSky)를 넘는 만큼이 곧장 받은 빛이에요.
const LAY = /* glsl */ `
  ${PLACE}
  uniform sampler2D tShade, tSeen; uniform float uSky, uHaze;
  void main() {
    highp float far = gap(vUv);
    vec4 own = texture2D(tSeen, vUv);
    if (far > ${FAR.toFixed(1)} || own.a < .4) discard;
    vec2 size = vec2(textureSize(tShade, 0)), at = vUv * size - .5, f = fract(at), sum = vec2(0.);
    for (float x = 0.; x < 2.; x++) for (float y = 0.; y < 2.; y++) {
      vec2 s = texture2D(tShade, (floor(at) + vec2(x, y) + .5) / size).rg;
      sum += vec2(s.r, 1.) * (mix(1. - f.x, f.x, x) * mix(1. - f.y, f.y, y) * max(0., 1. - abs(s.g - far) / (.15 + far * .05)) + 1e-4);
    }
    float sky = min(1., uSky / max(dot(own.rgb, vec3(.2126, .7152, .0722)), 1e-5));
    float seen = exp(-uHaze * far * uHaze * far) * (1. - smoothstep(${(FAR * 0.6).toFixed(1)}, ${FAR.toFixed(1)}, far));
    gl_FragColor = vec4(vec3(1. - (1. - sum.r / sum.g) * sky * seen), 1.);
  }`;

const quad = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>) => new FullScreenQuad(new THREE.ShaderMaterial({ vertexShader: VERTEX, fragmentShader, uniforms, depthTest: false, depthWrite: false }));
const sheet = () => new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, format: THREE.RGFormat, depthBuffer: false });

/**
 * 틈의 그늘. 눈둑과 길이 만나는 자리, 돌과 기둥과 나무의 밑동처럼 하늘이 덜 보이는 데를 어둡게 해요.
 * 불투명한 것을 다 그린 바로 뒤, 눈가루와 유리를 그리기 전에 끼어들어요. 다 그린 뒤에 얹으면 앞에 낀 눈가루 위로 외곽선처럼 비쳐요.
 */
export class NookShade {
  readonly mesh: THREE.Mesh;
  private readonly measured = sheet();
  private readonly smoothed = sheet();
  private readonly uniforms = { tDepth: { value: null as THREE.Texture | null }, tSeen: { value: null as THREE.Texture | null }, tShade: { value: null as THREE.Texture | null }, uLens: { value: new THREE.Vector4() }, uDeep: { value: new THREE.Vector2() }, uSky: { value: 0 }, uHaze: { value: 0 } };
  private readonly measure = quad(MEASURE, this.uniforms);
  private readonly smooth = quad(SMOOTH, { tShade: { value: this.measured.texture } });

  constructor(camera: THREE.Camera) {
    camera.layers.enable(MINE);
    this.uniforms.tShade.value = this.smoothed.texture;
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
      vertexShader: VERTEX, fragmentShader: LAY, uniforms: this.uniforms, transparent: true, depthTest: false, depthWrite: false,
      blending: THREE.CustomBlending, blendSrc: THREE.ZeroFactor, blendDst: THREE.SrcColorFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    }));
    this.mesh.layers.set(MINE);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -100;
    this.mesh.onBeforeRender = (renderer, _, eye) => this.find(renderer, eye as THREE.PerspectiveCamera);
  }

  /** sky는 하늘빛만 받은 눈의 밝기, haze는 안개의 짙기예요. */
  update(sky: number, haze: number): void {
    this.uniforms.uSky.value = sky;
    this.uniforms.uHaze.value = haze;
  }

  private find(renderer: THREE.WebGLRenderer, { projectionMatrix: { elements } }: THREE.PerspectiveCamera): void {
    const target = renderer.getRenderTarget();
    if (!target?.depthTexture) return;
    resolve(renderer, target);
    const { uniforms, measured, smoothed } = this, width = target.width >> 1, height = target.height >> 1;
    for (const each of [measured, smoothed]) each.setSize(width, height);
    uniforms.tDepth.value = target.depthTexture;
    uniforms.tSeen.value = target.texture;
    uniforms.uLens.value.set(1 / elements[0], 1 / elements[5], elements[8] / elements[0], elements[9] / elements[5]);
    uniforms.uDeep.value.set(elements[10], elements[14]);
    for (const [step, out] of [[this.measure, measured], [this.smooth, smoothed]] as const) { renderer.setRenderTarget(out); step.render(renderer); }
    renderer.setRenderTarget(target);
  }
}

/** 점마다 네 번 찍던 그림을 지금까지 그린 만큼 한 장으로 모아요. three.js는 다 그린 뒤에만 모아서, 그리는 도중에는 직접 해요. */
function resolve(renderer: THREE.WebGLRenderer, target: THREE.WebGLRenderTarget): void {
  const gl = renderer.getContext() as WebGL2RenderingContext, { state } = renderer, { width, height } = target;
  const { __webglMultisampledFramebuffer: many, __webglFramebuffer: one } = renderer.properties.get(target) as Record<string, WebGLFramebuffer | undefined>;
  if (!many || !one) return;
  state.bindFramebuffer(gl.READ_FRAMEBUFFER, many);
  state.bindFramebuffer(gl.DRAW_FRAMEBUFFER, one);
  gl.blitFramebuffer(0, 0, width, height, 0, 0, width, height, gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT, gl.NEAREST);
}

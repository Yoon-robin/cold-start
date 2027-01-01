import * as THREE from 'three';
import { FullScreenQuad, Pass } from 'three/addons/postprocessing/Pass.js';

/** 카메라에 가장 가까이 그려지는 거리(m) */
export const NEAR = 0.06;
/** 함께 달리는 차를 감싸는 상자의 가운데 높이와, 옆·위·앞으로 뻗은 길이(m), 되짚을 차의 가장 많은 수. 바닥은 길이라 빼요. */
export const HULL = { y: 0.85, half: new THREE.Vector3(1.08, 0.79, 2.6), most: 3 } as const;
/** 둘레에서 가장 크게 흐르는 것을 찾는 칸의 줄 수. 번짐은 화면 너비의 .12까지라, 그 절반이 네 칸 안에 들어와요. */
const ROWS = 36;

const WHOLE = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }';
const slot = <T>(value: T) => ({ value });

// 점마다 지난 프레임에 어디 있었는지 깊이로 되짚어, 셔터가 열린 동안 움직인 만큼을 적어요. 셋째 값은 가까운 정도(거리에 반비례), 넷째 값은 투명도인데 카메라가 따라가는 차는 -1이에요.
// 가까운 길가는 흐르고 먼 산과 굽이는 또렷해요. 함께 달리는 차(uHull 안의 점)는 그 차가 있던 자리로 되짚어요. 길처럼 서 있다고 보면 바짝 따라갈 때 번져요.
const Flow = {
  uniforms: { tDiffuse: slot<THREE.Texture | null>(null), tDepth: slot<THREE.Texture | null>(null), uBack: slot(new THREE.Matrix4()), uHull: slot(Array.from({ length: HULL.most }, () => new THREE.Matrix4())), uHullBack: slot(Array.from({ length: HULL.most }, () => new THREE.Matrix4())), uHulls: slot(0), uOpen: slot(0) },
  vertexShader: WHOLE,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse; uniform highp sampler2D tDepth; uniform highp mat4 uBack, uHull[${HULL.most}], uHullBack[${HULL.most}]; uniform int uHulls; uniform float uOpen; varying vec2 vUv;
    void main() {
      highp float depth = texture2D(tDepth, vUv).r;
      float solid = texture2D(tDiffuse, vUv).a;
      highp vec4 seen = vec4(vec3(vUv, depth) * 2. - 1., 1.), was = uBack * seen;
      for (int i = 0; i < uHulls; i++) {
        highp vec4 hull = uHull[i] * seen;
        vec3 at = abs(hull.xyz / hull.w);
        // 밖에서 본 내 차. 따라 찍는 손이 어긋난 만큼은 차도 번져요.
        if (max(at.x, max(at.y, at.z)) < 1.) { was = uHullBack[i] * seen; if (solid < .4) solid = -1.; break; }
      }
      // 차 안은 흐리지 않으니 0으로 둬요. 화면의 절반이라 찍는 수가 크게 줄어요.
      vec2 flow = solid < .4 && solid >= 0. ? vec2(0.) : (vUv - (was.xy / was.w * .5 + .5)) * uOpen;
      gl_FragColor = vec4(flow * min(1., .12 / max(length(flow), 1e-5)), 1. - depth, solid);
    }`,
};

// 칸마다 가장 크게 흐르는 점을 골라요.
const Tile = {
  uniforms: { tFlow: slot<THREE.Texture | null>(null), uCell: slot(new THREE.Vector2()) },
  vertexShader: WHOLE,
  fragmentShader: /* glsl */ `
    uniform highp sampler2D tFlow; uniform vec2 uCell; varying vec2 vUv;
    void main() {
      vec4 best = vec4(0.); float most = 0.;
      for (int i = 0; i < 100; i++) {
        vec4 f = texture2D(tFlow, vUv + uCell * ((vec2(float(i % 10), float(i / 10)) + .5) / 10. - .5));
        float trail = length(f.xy * uCell.yx);
        if (f.w > .6 && trail > most) { most = trail; best = f; }
      }
      gl_FragColor = best;
    }`,
};

// 둘레 네 칸 안에서 여기까지 번져 올 수 있는 가장 큰 흐름이에요. 화면 높이를 1로 잰 길이예요.
// 왼쪽으로 흐르든 오른쪽으로 흐르든 번진 모양은 같아서, 각을 두 배로 적어 둬요. 그래야 칸 사이를 이을 때 서로 지우지 않아요.
const Around = {
  uniforms: Tile.uniforms,
  vertexShader: WHOLE,
  fragmentShader: /* glsl */ `
    uniform highp sampler2D tFlow; uniform vec2 uCell; varying vec2 vUv;
    void main() {
      vec2 best = vec2(0.); float most = 0., near = 0.;
      for (int i = 0; i < 81; i++) {
        vec2 k = vec2(float(i % 9), float(i / 9)) - 4.;
        vec4 f = texture2D(tFlow, vUv + uCell * k);
        vec2 way = f.xy * vec2(uCell.y / uCell.x, 1.); float trail = length(way);
        if (trail > most && length(max(abs(k) - 1., 0.)) * uCell.y < trail * .5) { most = trail; best = way; near = f.z; }
      }
      gl_FragColor = vec4(most > 0. ? vec2(best.x * best.x - best.y * best.y, 2. * best.x * best.y) / most : vec2(0.), near, 1.);
    }`,
};

// 적어 둔 흐름을 따라 흐리게 해요. 차 안은 함께 움직이니 흐려지지 않아요(차 안 그림은 투명도가 0이에요).
// 두 번에 나눠 찍어요. 먼저 짧게(uIsShort) 번져 둔 것을 다시 성기게 찍으면, 열넷씩 두 번으로 이백 번 가까이 찍은 것처럼 이어져요. 한 번에 찍으면 반짝이는 눈이 점선으로 끊기고, 어긋나게 찍어 감추면 천 같은 무늬가 깔려요.
const Smear = {
  uniforms: { tDiffuse: slot<THREE.Texture | null>(null), tDepth: slot<THREE.Texture | null>(null), tFlow: slot<THREE.Texture | null>(null), tAround: slot<THREE.Texture | null>(null), uTick: slot(0), uIsShort: slot(false), uIsPan: slot(false), uNear: slot(0) },
  vertexShader: WHOLE,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse, tAround; uniform highp sampler2D tDepth, tFlow; uniform float uTick, uNear; uniform bool uIsShort, uIsPan; varying vec2 vUv;
    // 한 번에 찍는 수의 제곱이 번진 길이(점)를 채워야 사이가 안 비어요.
    int dabs(float dots) { return int(clamp(ceil(sqrt(dots / 1.3)), 2., 14.)); }
    void main() {
      vec4 own = texture2D(tDiffuse, vUv), here = texture2D(tFlow, vUv);
      vec2 size = vec2(textureSize(tDiffuse, 0)), tall = vec2(size.y / size.x, 1.), flow = here.xy;
      bool isFollowed = here.w < 0.;
      // 나무가 하늘 앞을 스치면 하늘 쪽 점에도 나무가 비치게 번져요. 제 흐름만 따라가면 나무의 가장자리가 톱니로 끊기고 가지 사이의 하늘이 점으로 남아요.
      vec4 around = texture2D(tAround, vUv), over = vec4(0.);
      float wide = length(around.xy);
      bool isCrossed = !uIsShort && (own.a > .4 || isFollowed) && wide > length(flow / tall) * 1.1 + 1. / size.y && around.z > here.z * 1.6;
      if (isCrossed) {
        vec2 twice = around.xy / wide, way = normalize(twice.x > 0. ? vec2(1. + twice.x, twice.y) : vec2(twice.y, 1. - twice.x));
        // 줄기처럼 가는 것은 먼저 짧게 번진 폭이 좁아서, 더 촘촘히 찍어야 여러 줄로 갈라지지 않아요.
        // 밖에서 보는 화면은 차가 안 흘러서 그 앞을 지나는 기둥의 줄이 더 잘 보여요.
        int taps = uIsPan ? int(clamp(wide * size.y / 3., 8., 64.)) : dabs(wide * size.y * 2.);
        float open = 0., behind = max(here.z, 1e-6);
        for (int i = 0; i < taps; i++) {
          float o = (float(i) + .5) / float(taps) - .5;
          vec2 at = vUv + way * tall * wide * o;
          vec4 f = texture2D(tFlow, at);
          // 앞에 있고, 셔터가 열린 동안 이 점을 지나간 것만 덮어요. 짧게 흐른 것은 그만큼 오래 머물렀어요.
          float solid = smoothstep(.4, .9, f.w), trail = max(abs(dot(f.xy / tall, way)), 1e-5);
          float share = solid * smoothstep(behind * 1.1, behind * 1.35, f.z) * min(wide / trail, 4.) * (1. - smoothstep(.42, .58, abs(o) * wide / trail));
          over += vec4(texture2D(tDiffuse, at).rgb, 1.) * share; open += f.w < 0. ? 1. : solid;
        }
        over = vec4(over.rgb / max(over.a, 1e-5), min(1., over.a / max(open, 1.)));
      }
      vec4 sum = vec4(own.rgb, 1.) * .001;
      int taps = dabs(length(flow * size));
      if (uIsShort) flow /= float(taps);
      for (int i = 0; i < taps; i++) {
        vec2 at = vUv + flow * ((float(i) + .5) / float(taps) - .5);
        vec4 s = texture2D(tDiffuse, at);
        float front = uIsPan || isCrossed ? texture2D(tFlow, at).z : 0.;
        // 사진에서 차 앞을 스치는 기둥에는 뒤의 차가 비쳐야 해요. 차를 빼고 번지면 기둥이 계단처럼 끊겨요.
        float seen = uIsPan && !isFollowed && front < here.z ? 1. : 0.;
        float share = max(seen, isFollowed ? 1. - smoothstep(.1, .6, s.a) : smoothstep(.4, .9, s.a));
        sum += vec4(s.rgb, 1.) * (isCrossed && front > here.z * 1.2 ? 0. : share);
      }
      vec3 still = isFollowed ? sum.rgb / sum.a : own.rgb;
      if (!uIsShort && own.a < .4) {
        // 눈은 먼 길에 초점을 맞춰요. 코앞의 계기판과 핸들은 살짝 번져요.
        // 넓게 번질수록 촘촘히 찍어야 물방울 하나가 여러 점으로 갈라지지 않아요.
        float dots = uNear > .004 ? 40. : 8.; still /= dots + 1.;
        for (float k = 0.; k < dots; k++) still += texture2D(tDiffuse, vUv + uNear * sqrt((k + .6) / dots) * tall * vec2(cos(k * 2.4), sin(k * 2.4))).rgb / (dots + 1.);
        // 틈, 손과 핸들이 맞닿은 곳, 송풍구 안에는 빛이 못 들어가요. 양옆의 점이 둘 다 더 가까우면 움푹 팬 자리예요.
        // 깊이 값은 평평한 면에서 화면을 따라 곧게 변해서, 양옆의 가운데와 견주기만 하면 돼요.
        highp float depth = texture2D(tDepth, vUv).r, far = ${NEAR.toFixed(2)} / max(1. - depth, 1e-4);
        float turn = 6.283 * fract(sin(dot(gl_FragCoord.xy, vec2(12.99, 78.23)) + uTick) * 43758.55), shut = 0.;
        for (float k = 1.; k <= SHADES; k++) {
          float reach = .042 / SHADES * k;
          vec2 o = tall * reach * .8 / far * vec2(cos(turn + k * 2.4), sin(turn + k * 2.4));
          highp float sunk = (depth - .5 * (texture2D(tDepth, vUv + o).r + texture2D(tDepth, vUv - o).r)) * far * far / ${NEAR.toFixed(2)} / reach;
          shut += clamp(sunk * 1.6, 0., 1.) * (1. - smoothstep(1.2, 3.5, sunk));
        }
        // 등불이 바로 비추는 데와 창밖의 눈가루에는 그늘이 덜 져요. 밖에서 본 차에는 앞에 낀 눈가루 위로 외곽선처럼 그려져서 넣지 않아요.
        if (!isFollowed) still *= 1. - .8 * smoothstep(0., .75, shut / SHADES) * (1. - smoothstep(.015, .08, dot(still, vec3(.3, .6, .1))));
      }
      float moves = smoothstep(.4, .9, own.a);
      gl_FragColor = vec4(mix(mix(still, sum.rgb / sum.a, moves), over.rgb, over.a * (isFollowed ? 1. : moves)), uIsShort ? own.a : 1.);
    }`,
};

const sheet = (type: THREE.MagnificationTextureFilter) => new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false, minFilter: type, magFilter: type });

/** 달릴 때의 흐림. 점마다 움직인 만큼을 적고, 둘레에서 가장 크게 흐르는 것을 찾고, 두 번에 나눠 번져요. */
export class RushPass extends Pass {
  private readonly flow = new THREE.ShaderMaterial(Flow);
  private readonly tile = new THREE.ShaderMaterial(Tile);
  private readonly around = new THREE.ShaderMaterial(Around);
  private readonly smear: THREE.ShaderMaterial;
  private readonly quad = new FullScreenQuad();
  private readonly flows = sheet(THREE.NearestFilter);
  private readonly tiles = sheet(THREE.NearestFilter);
  private readonly widest = sheet(THREE.LinearFilter);
  /** 짧게 번진 그림. composer의 두 장을 쓰면 되짚는 데 쓸 깊이가 덮어써져요. */
  private readonly short = sheet(THREE.LinearFilter);

  /** shades는 틈의 그늘을 재는 횟수예요. */
  constructor(shades: number) {
    super();
    this.smear = new THREE.ShaderMaterial({ ...Smear, defines: { SHADES: shades.toFixed(1) } });
  }
  /** 카메라와 차가 움직인 만큼 */
  get moved() { return this.flow.uniforms as typeof Flow.uniforms; }
  /** 차 안의 초점과 그늘 */
  get look() { return this.smear.uniforms as typeof Smear.uniforms; }

  override setSize(width: number, height: number): void {
    const columns = Math.ceil(width / height * ROWS);
    this.flows.setSize(width, height); this.short.setSize(width, height);
    this.tiles.setSize(columns, ROWS); this.widest.setSize(columns, ROWS);
    for (const { uniforms } of [this.tile, this.around]) uniforms.uCell.value.set(1 / columns, 1 / ROWS);
  }
  override render(renderer: THREE.WebGLRenderer, out: THREE.WebGLRenderTarget, seen: THREE.WebGLRenderTarget): void {
    const { flow, tile, around, smear, flows, tiles, widest, short } = this;
    const draw = (material: THREE.ShaderMaterial, to: THREE.WebGLRenderTarget, from: Record<string, THREE.WebGLRenderTarget>) => {
      for (const [name, { texture }] of Object.entries(from)) material.uniforms[name].value = texture;
      this.quad.material = material; renderer.setRenderTarget(to); this.quad.render(renderer);
    };
    this.look.tDepth.value = this.moved.tDepth.value;
    draw(flow, flows, { tDiffuse: seen });
    draw(tile, tiles, { tFlow: flows });
    draw(around, widest, { tFlow: tiles });
    this.look.uIsShort.value = true; draw(smear, short, { tDiffuse: seen, tFlow: flows, tAround: widest });
    this.look.uIsShort.value = false; draw(smear, out, { tDiffuse: short });
  }
}

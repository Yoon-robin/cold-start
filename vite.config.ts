import { defineConfig, type Plugin } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

/**
 * 셰이더는 글이라 묶어도 안 줄어요. 줄 머리의 빈칸, 빈 줄, 줄을 통째로 쓴 주석을 걷어 내면 20 KB가 줄어요.
 * 괄호 안쪽의 빈칸도 뜻이 없어서 걷어요. three의 글을 찾아 바꾸는 우리 쪽 글에도 똑같이 해서 서로 어긋나지 않아요.
 * three는 셰이더를 한 줄짜리 문자열로도 담아서, 글자로 적힌 줄바꿈 뒤의 탭도 같이 걷어요. #으로 시작하는 줄 때문에 줄바꿈은 남겨요.
 */
const trimShaders: Plugin = {
  name: 'trim-shaders',
  apply: 'build',
  enforce: 'pre',
  transform(code, id) {
    // 소리 일꾼의 코드도 글로 실려서 저절로는 안 줄어요. 줄바꿈이 글자(\\n)로 적혀 있어요.
    if (/-worklet\.js\?raw/.test(id)) return { code: code.replace(/\/\*\*.*?\*\/|(?<=\\n|;|"|\{) *\/\/.*?(?=\\n)/g, '').replace(/(\\n *)+/g, '\\n'), map: null };
    if (!/\/src\/view\/|\/three\//.test(id)) return;
    return { code: code.replace(/^[ \t]*(\/\/.*)?(\r?\n|$)/gm, '').replace(/^[ \t]+/gm, '').replace(/(\\n)(\\n|\\t)+/g, '$1').replace(/([([]) +| +(?=[)\]])/g, '$1'), map: null };
  },
};

/** 우리 재질이 켜지 않는 three의 효과. 소스에서 쓰기 시작하면 빌드가 멈춰서 알려 줘요. */
const UNUSED = {
  transmission: ['TRANSMISSION'], iridescence: ['IRIDESCENCE'], dispersion: ['DISPERSION'], sheen: ['SHEEN'], clearcoat: ['CLEARCOAT', 'CLEARCOAT_NORMALMAP'], retroreflection: ['RETROREFLECTION'],
  aoMap: ['AOMAP'], lightMap: ['LIGHTMAP'], displacementMap: ['DISPLACEMENTMAP'], alphaHash: ['ALPHAHASH'], envMap: ['ENVMAP'], environment: ['ENVMAP'],
  SkinnedMesh: ['SKINNING'], BatchedMesh: ['BATCHING'], morphAttributes: ['MORPHTARGETS'], reversedDepthBuffer: ['REVERSED_DEPTH_BUFFER'],
};
const DEAD = new Set(Object.values(UNUSED).flat().map((name) => `USE_${name}`));
/** 하나도 켜지 않는 등과 그림자. `#if NUM_… > 0` 묶음을 걷어요. */
const NONE = /^#if NUM_(SUN_LIGHTS|RECT_AREA_LIGHTS|LIGHT_PROBE_GRIDS|CLIPPING_PLANES|(SUN|POINT)_LIGHT_SHADOWS) > 0$/;
/** 쓰는 재질의 셰이더. 나머지 재질(툰, 점, 배경…)의 글은 비워요. 여기 없는 재질을 쓰면 화면에 안 나오니 이름을 더해 주세요. */
const KEPT = /^(meshbasic|meshlambert|meshphysical|depth|sprite)_/;
const LOST = /\b(Mesh(Phong|Toon|Matcap|Normal|Distance)Material|Points|PointsMaterial|Line\w*Material|ShadowMaterial|RectAreaLight|SunLight|CubeTexture|PMREMGenerator|VSMShadowMap|Raycaster|Animation\w+|\w*KeyframeTrack|clippingPlanes|uniformsGroups)\b/;
const USED = new RegExp(`\\b(${Object.keys(UNUSED).join('|')})\\b`);

/** 줄바꿈이 글자(\\n)로 적힌 셰이더에서 `#ifdef 안 쓰는 효과` 묶음을 걷어요. */
function dropDead(text: string): string {
  const kept: string[] = [], stack: { isDead: boolean; isOn: boolean }[] = [];
  for (const line of text.slice(1, -1).split('\\n')) {
    const code = line.replaceAll('\\t', '').trim(), top = stack.at(-1);
    if (code.startsWith('#if')) {
      const [, not, name] = /^#if(n?)def (\w+)$/.exec(code) ?? [], isDead = DEAD.has(name) || NONE.test(code);
      stack.push({ isDead, isOn: !isDead || not === 'n' });
      if (isDead) continue;
    } else if (/^#e/.test(code)) {
      if (!top || (top.isDead && code.startsWith('#elif'))) return text;
      const isShown = stack.every((each) => each.isOn);
      if (code.startsWith('#endif')) stack.pop();
      if (top.isDead) { top.isOn = !top.isOn; continue; }
      if (isShown) kept.push(line);
      continue;
    }
    if (stack.every((each) => each.isOn)) kept.push(line);
  }
  return stack.length ? text : `"${kept.join('\\n')}"`;
}

/** 안 쓰는 일꾼을 갈음하는 빈 껍데기: 안경(XR), 둘레를 비추는 그림(환경 맵), 모양 바꾸기, 잘라 내는 평면, 묶어 보내는 값(40 KB) */
const SHELLS = {
  WebXRManager: `class WebXRManager extends EventDispatcher {
  enabled = false; isPresenting = false;
  setAnimationLoop() {} dispose() {} getEnvironmentBlendMode() { return 'opaque'; }
}`,
  WebGLEnvironments: 'function WebGLEnvironments() { return { get: (texture) => texture ?? null, dispose() {} }; }',
  BackgroundBlurGenerator: 'class BackgroundBlurGenerator {}',
  WebGLMorphtargets: 'function WebGLMorphtargets() { return { update() {} }; }',
  WebGLClipping: 'function WebGLClipping() { return { uniform: { value: null, needsUpdate: false }, numPlanes: 0, numIntersection: 0, init: () => false }; }',
  WebGLUniformsGroups: 'function WebGLUniformsGroups() { return { dispose() {} }; }',
};
/** 움직임 트랙은 부르지 않아도 이 줄들 때문에 통째로 남아요. */
const TRACKS = /^(\w*KeyframeTrack|PropertyBinding)\.(prototype\.)?\w+ = [^]*?;$/gm;

/** 색은 모두 숫자로 적어서 'aliceblue' 같은 이름표(3 KB)는 안 써요. */
const COLOR_NAMES = /^(const _colorKeywords = )\{[^}]*\};/m;

const CHANGED = 'three의 모양이 바뀌었어요. vite.config.ts의 dropParts를 고쳐 주세요.';
/** 우리가 안 부르는 three의 큰 덩어리를 걷어요. three의 모양이 바뀌어 못 찾으면 빌드가 멈춰요. */
function dropParts(code: string): string {
  const names = [...code.matchAll(/^\t(\w+_(?:vert|frag)): ((?:vertex|fragment)\$\w+)/gm)].filter(([, name]) => !KEPT.test(name));
  if (names.length < 20) throw new Error(CHANGED);
  for (const [, , name] of names) code = code.replace(new RegExp(`^(const ${name.replace('$', '\\$')} = )".*"`, 'm'), '$1""');
  for (const [name, shell] of Object.entries(SHELLS)) {
    const body = new RegExp(`^(class|function) ${name}\\b[^]*?^\\}$`, 'm');
    if (!body.test(code)) throw new Error(CHANGED);
    code = code.replace(body, () => shell);
  }
  return code;
}

const dropUnused: Plugin = {
  name: 'drop-unused',
  apply: 'build',
  enforce: 'pre',
  transform(code, id) {
    if (/\/src\/view\//.test(id)) {
      const used = USED.exec(code) ?? LOST.exec(code);
      if (used) this.error(`${used[1]}: 빌드에서 걷어 낸 효과예요. vite.config.ts의 UNUSED나 LOST에서 빼 주세요.`);
    }
    if (/\/three\.module\.js$/.test(id)) code = dropParts(code);
    if (/\/three\.core\.js$/.test(id)) {
      if (!COLOR_NAMES.test(code)) throw new Error(CHANGED);
      code = code.replace(TRACKS, '').replace(COLOR_NAMES, '$1{};');
    }
    return /\/three\/build\//.test(id) ? { code: code.replace(/"(?:[^"\\\n]|\\.)*#ifn?def(?:[^"\\\n]|\\.)*"/g, dropDead), map: null } : null;
  },
};

type Node = { type: string; start: number; end: number; key?: Node & { name?: string }; value?: unknown; quasis?: Node[] };
type Cut = [start: number, end: number, text: string];
const isNode = (v: unknown): v is Node => typeof (v as Node | null)?.type === 'string';
function visitNodes(node: unknown, see: (node: Node) => void): void {
  if (Array.isArray(node)) { for (const each of node) visitNodes(each, see); return; }
  if (!isNode(node)) return;
  see(node);
  for (const each of Object.values(node)) if (typeof each === 'object') visitNodes(each, see);
}
const cutOut = (code: string, cuts: Cut[]) => cuts.sort((a, b) => b[0] - a[0]).reduce((text, [start, end, put]) => text.slice(0, start) + put + text.slice(end), code);

/** three에서 안 부르는 메서드: 장면을 JSON으로 담고 꺼내기(33 KB), 광선으로 물건 집기(11 KB), 그 밖의 셈(13 KB) */
const JSON_AND_RAYS = '(?:to|from)JSON|raycast|_computeIntersections';
const MATHS = `computeTangents|computeFrenetFrames|toNonIndexed|fromEquirectangularTexture|setAxisAngleFrom(?:RotationMatrix|Quaternion)|closestPointToPoint|slerpFlat|multiplyQuaternionsFlat|determinant
  |transformUv|[sg]etMorphAt|intersectLine|intersectsLine|extractBasis|copyAt|clampLength|getInterpolatedAttribute|roundToZero|getStyle|lerpHSL|lerpColors|manhattan(?:Length|DistanceTo)|setFromMatrixScale
  |rotateAround|randomDirection|setFromAttributeAndIndices|setFromCenterAndSize|setFocalLength|loadAsync|attach`.replace(/\s/g, '');
const UNCALLED = new RegExp(`^(${JSON_AND_RAYS}|${MATHS})$`), CALLED = new RegExp(`\\.(${MATHS})\\(`);
const dropMethods: Plugin = {
  name: 'drop-methods',
  apply: 'build',
  transform(code, id) {
    if (!/\/three\//.test(id)) return;
    const cuts: Cut[] = [];
    visitNodes(this.parse(code), ({ type, start, end, key }) => { if (type === 'MethodDefinition' && UNCALLED.test(key?.name ?? '')) cuts.push([start, end, '']); });
    return cuts.length ? { code: cutOut(code, cuts), map: null } : null;
  },
  renderChunk(code) {
    const call = CALLED.exec(code);
    if (call) this.error(`${call[1]}: 빌드에서 걷어 낸 메서드를 불러요. vite.config.ts의 MATHS에서 빼 주세요.`);
  },
};

/** 셰이더 글에서 뜻 없는 빈칸, 줄바꿈, 줄 끝 주석을 걷어요. #으로 시작하는 줄은 그대로 둬요. */
const squeeze = (glsl: string) => glsl.split('\n').map((line, i, all) => {
  if (/^\s*#/.test(line)) return line + '\n';
  const tight = line.replace(/\s*\/\/.*/, '').replace(/[ \t]*([=*/,;{}<>?:()])[ \t]*/g, '$1');
  return /[;{}]$/.test(tight) && i < all.length - 1 && !/^\s*(#|$)/.test(all[i + 1]) ? tight : tight + '\n';
}).join('').slice(0, -1);
/** three의 글과 그 글을 찾아 바꾸는 우리 글이 어긋나지 않게, 그림 쪽의 글에는 모두 똑같이 해요. 한글이 든 표지 글만 둬요. */
const squeezeShaders: Plugin = {
  name: 'squeeze-shaders',
  apply: 'build',
  transform(code, id) {
    if (!/\/src\/view\/|\/three\//.test(id)) return;
    const cuts: Cut[] = [];
    const add = (start: number, end: number) => {
      // three는 줄바꿈과 탭을 글자(\\n, \\t)로 적어요.
      const text = code.slice(start, end).replaceAll('\\t', '\t');
      if (/\\(?!n)|[가-힣]/.test(text.replace(/\/\/.*?(\\n|\n|$)/g, ''))) return;
      const tight = squeeze(text.replaceAll('\\n', '\n'));
      if (tight !== code.slice(start, end)) cuts.push([start, end, text.includes('\\n') ? tight.replaceAll('\n', '\\n') : tight]);
    };
    visitNodes(this.parse(code), (node) => {
      if (node.type === 'Literal' && typeof node.value === 'string') add(node.start + 1, node.end - 1);
      if (node.type === 'TemplateElement') add(node.start, node.end);
    });
    return { code: cutOut(code, cuts), map: null };
  },
};

/** HTML의 들여쓰기도 걷어요. 줄바꿈은 낱말 사이의 빈칸이라 남겨요. */
const trimPage: Plugin = { name: 'trim-page', apply: 'build', transformIndexHtml: (html) => html.replace(/\n\s+/g, '\n') };

/** 게임 코드(900 KB)가 화면보다 앞에 있으면 다 받을 때까지 까만 화면이에요. 스타일을 맨 앞에, 코드를 맨 뒤에 둬서 첫 화면이 받는 대로 떠요. */
const paintFirst: Plugin = {
  name: 'paint-first',
  apply: 'build',
  enforce: 'post',
  generateBundle(_, bundle) {
    const page = bundle['index.html'];
    if (page?.type !== 'asset') return this.error('index.html이 없어요');
    let html = String(page.source);
    const cut = (from: string, to: string) => {
      const start = html.indexOf(from), end = html.indexOf(to, start) + to.length;
      if (start < 0 || end < to.length) return this.error(`${from}을 못 찾았어요`);
      const part = html.slice(start, end);
      html = html.slice(0, start) + html.slice(end);
      return part;
    };
    const script = cut('<script', '</script>'), body = html.lastIndexOf('</body>');
    page.source = html.slice(0, body) + script + html.slice(body);
  },
};

// 빌드 결과는 더블클릭으로도 열리는 HTML 파일 하나예요.
export default defineConfig({
  base: './',
  plugins: [dropUnused, trimShaders, dropMethods, squeezeShaders, trimPage, viteSingleFile(), paintFirst],
  server: { port: 5183, strictPort: true },
  build: { target: 'es2022', chunkSizeWarningLimit: 2000 },
});

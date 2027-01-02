import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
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
const LOST = /\b(Mesh(Phong|Toon|Matcap|Normal|Distance)Material|Points|PointsMaterial|Line\w*Material|ShadowMaterial|RectAreaLight|SunLight|CubeTexture|PMREMGenerator|VSMShadowMap|ArrayCamera|Data(?:3D|Array)Texture|wireframe|(?:Linear|Reinhard|Cineon|ACESFilmic|AgX|Neutral|Custom)ToneMapping|Raycaster|Animation\w+|\w*KeyframeTrack|clippingPlanes|uniformsGroups)\b/;
/** 안 걷은 셰이더에는 없는 꼴의 값. 값을 보내는 함수도 걷어서, 쓰면 조용히 0이 돼요. */
const ODD_UNIFORM = /\buniform (?:\w+p )?((?:[iub]vec|mat2|sampler(?:3D|2DArray))\w* \w+|u?int \w+\[)/;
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

/** 안 쓰는 일꾼을 갈음하는 빈 껍데기: 안경(XR), 둘레를 비추는 그림(환경 맵), 모양 바꾸기, 잘라 내는 평면, 묶어 보내는 값, 따로 둔 마무리 그림(45 KB) */
const SHELLS = {
  WebXRManager: `class WebXRManager extends EventDispatcher {
  enabled = false; isPresenting = false;
  setAnimationLoop() {} dispose() {} getEnvironmentBlendMode() { return 'opaque'; }
}`,
  WebGLEnvironments: 'function WebGLEnvironments() { return { get: (texture) => texture ?? null, dispose() {} }; }',
  BackgroundBlurGenerator: 'class BackgroundBlurGenerator {}',
  WebGLMorphtargets: 'function WebGLMorphtargets() { return { update() {} }; }',
  WebGLClipping: 'function WebGLClipping() { return { uniform: { value: null, needsUpdate: false }, numPlanes: 0, numIntersection: 0, init: () => false }; }',
  WebGLOutput: 'function WebGLOutput() {}',
  WebGLUniformsGroups: 'function WebGLUniformsGroups() { return { dispose() {} }; }',
};
/** 움직임 트랙과 파일 받는 일꾼은 부르지 않아도 이 줄들 때문에 통째로 남아요. */
const TRACKS = /^(\w*KeyframeTrack|PropertyBinding|Loader)\.(prototype\.)?\w+ = [^]*?;$/gm;

/** 색은 모두 숫자로 적어서 'aliceblue' 같은 이름표(3 KB)는 안 써요. */
const COLOR_NAMES = /^(const _colorKeywords = )\{[^}]*\};/m;

const CHANGED = 'three의 모양이 바뀌었어요. vite.config.ts의 dropParts를 고쳐 주세요.';
const OURS = readdirSync('src/view').map((name) => readFileSync(`src/view/${name}`, 'utf8')).join('\n');
const GLSL_FUNCTION = /(?:float|vec[234]|mat[234]|void|bool) (\w+) ?\(/g;
/** 아무 셰이더도 안 부르는 조각을 비우고, 남은 조각에서 아무도 안 부르는 함수를 걷어요(14 KB). three의 셰이더는 `const 이름 = "글";`로 한 줄씩 적혀 있어요. */
function dropChunks(code: string): string {
  const names = new Map([...code.slice(code.indexOf('const ShaderChunk = {')).matchAll(/^\t(\w+): ([\w$]+),?$/gm)].map(([, name, holder]) => [name, holder] as const));
  const texts = new Map([...code.matchAll(/^const ([\w$]+) = "(.*)";$/gm)].map(([, holder, text]) => [holder, text] as const));
  const live = new Set<string>(), reach = (text: string) => {
    for (const [, name] of text.matchAll(/#include <(\w+)>/g)) if (!live.has(name)) { live.add(name); reach(texts.get(names.get(name)!) ?? ''); }
  };
  for (const [name, holder] of names) if (/_(vert|frag)$/.test(name)) { live.add(name); reach(texts.get(holder) ?? ''); }
  reach(OURS);
  // 셰이더의 머리말에 three가 이름으로 집어넣는 조각이에요.
  live.add('colorspace_pars_fragment');
  const idle = [...names].filter(([name]) => !live.has(name));
  if (names.size < 100 || idle.length < 8) throw new Error(CHANGED);
  const put = (holder: string, text: string) => { code = code.replace(`const ${holder} = "${texts.get(holder)}";`, () => `const ${holder} = "${text}";`); texts.set(holder, text); };
  for (const [, holder] of idle) if (texts.get(holder)) put(holder, '');
  for (let isDone = false; !isDone;) {
    isDone = true;
    for (const [name, holder] of names) for (const { index, 1: called } of (live.has(name) ? texts.get(holder) ?? '' : '').matchAll(GLSL_FUNCTION)) {
      if ((code + OURS).match(new RegExp(`\\b${called}\\b`, 'g'))!.length > 1) continue;
      const text = texts.get(holder)!;
      let end = text.indexOf('{', index);
      for (let depth = 1; depth;) { end = text.slice(end + 1).search(/[{}]/) + end + 1; depth += text[end] === '{' ? 1 : -1; }
      put(holder, text.slice(0, index) + text.slice(end + 1));
      isDone = false;
      break;
    }
  }
  return code;
}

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
  return dropChunks(code);
}

const dropUnused: Plugin = {
  name: 'drop-unused',
  apply: 'build',
  enforce: 'pre',
  transform(code, id) {
    if (/\/src\/view\//.test(id)) {
      const used = USED.exec(code) ?? LOST.exec(code) ?? ODD_UNIFORM.exec(code);
      if (used) this.error(`${used[1]}: 빌드에서 걷어 낸 효과예요. vite.config.ts의 UNUSED나 LOST나 IDLE에서 빼 주세요.`);
    }
    if (/\/three\.module\.js$/.test(id)) code = dropParts(code);
    if (/\/MaskPass\.js$/.test(id)) return { code: 'export class MaskPass {} export class ClearMaskPass {}', map: null };
    if (/\/three\.core\.js$/.test(id)) {
      if (!COLOR_NAMES.test(code)) throw new Error(CHANGED);
      code = code.replace(TRACKS, '').replace(COLOR_NAMES, '$1{};');
    }
    return /\/three\/build\//.test(id) ? { code: code.replace(/"(?:[^"\\\n]|\\.)*#ifn?def(?:[^"\\\n]|\\.)*"/g, dropDead), map: null } : null;
  },
};

type Node = { type: string; start: number; end: number; name?: string; callee?: Node; key?: Node; id?: Node; value?: unknown; expression?: Node; left?: Node; right?: Node; object?: Node; property?: Node; body?: unknown };
type Cut = [start: number, end: number, text: string];
const isNode = (v: unknown): v is Node => typeof (v as Node | null)?.type === 'string';
function visitNodes(node: unknown, see: (node: Node) => void): void {
  if (Array.isArray(node)) { for (const each of node) visitNodes(each, see); return; }
  if (!isNode(node)) return;
  see(node);
  for (const each of Object.values(node)) if (typeof each === 'object') visitNodes(each, see);
}
/** 다른 덩이 안에 든 것은 바깥 덩이와 함께 걷히니 빼요. */
const cutOut = (code: string, cuts: Cut[]) => cuts.filter(([start, end]) => !cuts.some(([from, to]) => from <= start && end <= to && to - from > end - start)).sort((a, b) => b[0] - a[0]).reduce((text, [start, end, put]) => text.slice(0, start) + put + text.slice(end), code);

/** three에서 안 부르는 메서드: 장면을 JSON으로 담고 꺼내기(33 KB), 광선으로 물건 집기(11 KB), 그 밖의 셈(18 KB) */
const JSON_AND_RAYS = '(?:to|from)JSON|raycast|_computeIntersections';
const MATHS = `computeTangents|computeFrenetFrames|toNonIndexed|fromEquirectangularTexture|setAxisAngleFrom(?:RotationMatrix|Quaternion)|closestPointToPoint|slerpFlat|multiplyQuaternionsFlat|determinant
  |transformUv|[sg]etMorphAt|intersectLine|intersectsLine|extractBasis|copyAt|clampLength|getInterpolatedAttribute|roundToZero|getStyle|lerpHSL|lerpColors|manhattan(?:Length|DistanceTo)|setFromMatrixScale
  |rotateAround|randomDirection|setFromAttributeAndIndices|setFromCenterAndSize|setFocalLength|loadAsync|attach
  |copyTextureToTexture|copyFramebufferToTexture|readRenderTargetPixels(?:Async)?|setRenderTarget(?:Textures|Framebuffer)|init(?:Texture|RenderTarget)|resetState|forceContext(?:Loss|Restore)|setDrawingBufferSize|setNodesHandler
  |intersectsTriangle|makeRotationAxis|setScissor|transposeIntoArray|getBounding(?:Sphere|Box)|containsBox|setFromCoplanarPoints|clampScalar|rotateTowards|makeBasis|setFromArray|getColorAt
  |setFromMatrix3(?:Column)?|getSpacedPoints|getWorld(?:Quaternion|Scale)|insertPass|getViewSize|addColors|getFocalLength|setIndirect|getDrawingBufferSize|rotateOnWorldAxis|projectPoint
  |makeShear|getTangentAt|getHexString|unproject|setFromObject|applyAxisAngle|multiplyVectors|offsetHSL|getEffectiveFOV|setRotationFrom(?:AxisAngle|Euler|Matrix|Quaternion)|distanceToSphere
  |setFromCylindrical|setFromSpherical|expandByVector|getCurrentViewport|applyEuler|subScalar|getObjectByName|convert(?:SRGBToLinear|LinearToSRGB)`.replace(/\s/g, '');
/** three.module.js에서 게임을 처음부터 끝까지 돌려도 한 번도 안 불리는 함수(묶은 것의 안쪽 이름). 속을 비워요. */
const IDLE: Record<string, RegExp> = {
  WebGLRenderer: /^(renderTransmissionPass|getReadableState)$/,
  WebGLTextures: /^(uploadCubeTexture|setTexture2DArray|setTexture3D|rebindTextures)$/,
  WebGLState: /^reset$/,
  WebGLShadowMap: /^VSMPass$/,
  WebGLBackground: /^getBlurred$/,
  WebGLGeometries: /^(get|update)WireframeAttribute$/,
  WebGLMaterials: /^refreshUniforms(Points|Distance|Line|Dash|Phong|Toon|Matcap)$/,
  '': /^setValue(V[234]u?i|V[1-4]u?iArray|M2|M2Array|T2DArray1|T3D1|T(2DArray|3D|6)Array)$/,
};
const UNCALLED = new RegExp(`^(${JSON_AND_RAYS}|${MATHS})$`), CALLED = new RegExp(`\\.(${MATHS})\\(`);
const dropMethods: Plugin = {
  name: 'drop-methods',
  apply: 'build',
  transform(code, id) {
    if (!/\/three\//.test(id)) return;
    const cuts: Cut[] = [];
    visitNodes(this.parse(code), (node) => {
      // 잘못 부른 것을 콘솔에 일러 주는 글(6 KB). 개발 서버에서는 그대로 나와요.
      if (node.type === 'ExpressionStatement' && /^warn(Once)?$/.test(node.expression?.callee?.name ?? '')) cuts.push([node.start, node.end, ';']);
      if (node.type === 'MethodDefinition' && UNCALLED.test(node.key?.name ?? '')) cuts.push([node.start, node.end, '']);
      // three.module.js의 일꾼은 `this.이름 = function …;`으로 적혀 있어요.
      const { left, right } = node.expression ?? {};
      if (left?.object?.type === 'ThisExpression' && right?.type === 'FunctionExpression' && UNCALLED.test(left.property?.name ?? '')) cuts.push([node.start, node.end, '']);
    });
    if (/\/three\.module\.js$/.test(id)) for (const top of (this.parse(code) as { body: Node[] }).body) {
      const empty = ({ body }: Node) => cuts.push([(body as Node).start, (body as Node).end, '{}']), name = top.id?.name ?? '';
      if (top.type === 'FunctionDeclaration' && IDLE[''].test(name)) empty(top);
      if (IDLE[name]) visitNodes(top.body, (node) => { if (node.type === 'FunctionDeclaration' && IDLE[name].test(node.id!.name!)) empty(node); });
    }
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
/** 사진 주소 뒤에 내용의 지문을 붙여요. 이름이 그대로면 브라우저와 그 앞의 캐시가 하루 동안 옛 사진을 보여 줘요. */
const stampPictures: Plugin = {
  name: 'stamp-pictures',
  apply: 'build',
  // vite가 srcset을 마지막에 다시 적어서, 그 뒤에 붙여요.
  enforce: 'post',
  generateBundle(_, bundle) {
    const page = bundle['index.html'];
    if (page?.type !== 'asset') return this.error('index.html이 없어요');
    page.source = String(page.source).replace(/([\w-]+\.(?:webp|jpg))(?=")/g, (name) => `${name}?v=${createHash('sha256').update(readFileSync(`public/${name}`)).digest('hex').slice(0, 8)}`);
  },
};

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
  plugins: [dropUnused, trimShaders, dropMethods, squeezeShaders, trimPage, stampPictures, viteSingleFile(), paintFirst],
  server: { port: 5183, strictPort: true },
  build: { target: 'es2022', chunkSizeWarningLimit: 2000 },
});

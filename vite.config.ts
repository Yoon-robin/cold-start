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
const USED = new RegExp(`\\b(${Object.keys(UNUSED).join('|')})\\b`);

/** 줄바꿈이 글자(\\n)로 적힌 셰이더에서 `#ifdef 안 쓰는 효과` 묶음을 걷어요. */
function dropDead(text: string): string {
  const kept: string[] = [], stack: { isDead: boolean; isOn: boolean }[] = [];
  for (const line of text.slice(1, -1).split('\\n')) {
    const code = line.replaceAll('\\t', '').trim(), top = stack.at(-1);
    if (code.startsWith('#if')) {
      const [, not, name] = /^#if(n?)def (\w+)$/.exec(code) ?? [], isDead = DEAD.has(name);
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

const dropUnused: Plugin = {
  name: 'drop-unused',
  apply: 'build',
  enforce: 'pre',
  transform(code, id) {
    if (/\/src\/view\//.test(id)) {
      const used = USED.exec(code);
      if (used) this.error(`${used[1]}: 빌드에서 걷어 낸 효과예요. vite.config.ts의 UNUSED에서 빼 주세요.`);
    }
    return /\/three\/build\//.test(id) ? { code: code.replace(/"(?:[^"\\\n]|\\.)*#ifn?def(?:[^"\\\n]|\\.)*"/g, dropDead), map: null } : null;
  },
};

/** HTML의 들여쓰기도 걷어요. 줄바꿈은 낱말 사이의 빈칸이라 남겨요. */
const trimPage: Plugin = { name: 'trim-page', apply: 'build', transformIndexHtml: (html) => html.replace(/\n\s+/g, '\n') };

// 빌드 결과는 더블클릭으로도 열리는 HTML 파일 하나예요.
export default defineConfig({
  base: './',
  plugins: [dropUnused, trimShaders, trimPage, viteSingleFile()],
  server: { port: 5183, strictPort: true },
  build: { target: 'es2022', chunkSizeWarningLimit: 2000 },
});

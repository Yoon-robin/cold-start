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

/** HTML의 들여쓰기도 걷어요. 줄바꿈은 낱말 사이의 빈칸이라 남겨요. */
const trimPage: Plugin = { name: 'trim-page', apply: 'build', transformIndexHtml: (html) => html.replace(/\n\s+/g, '\n') };

// 빌드 결과는 더블클릭으로도 열리는 HTML 파일 하나예요.
export default defineConfig({
  base: './',
  plugins: [trimShaders, trimPage, viteSingleFile()],
  server: { port: 5183, strictPort: true },
  build: { target: 'es2022', chunkSizeWarningLimit: 2000 },
});

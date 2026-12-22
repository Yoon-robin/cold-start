import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

// 빌드 결과는 더블클릭으로도 열리는 HTML 파일 하나예요.
export default defineConfig({
  base: './',
  plugins: [viteSingleFile()],
  server: { port: 5183, strictPort: true },
  build: { target: 'es2022', chunkSizeWarningLimit: 2000 },
});

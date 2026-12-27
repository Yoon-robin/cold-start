import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { createGameServer } from './serve.ts';

// PORT: 여는 포트. ORIGINS: 방을 써도 되는 게임 주소(쉼표로). PAGE: 보여 줄 게임 파일(없으면 방만 열어요). 옆에 놓인 그림과 앱 정보도 같이 보여 줘요. PROXIED=1: Cloudflare 터널 뒤
const { PORT = '5186', ORIGINS = 'http://localhost:5183,http://localhost:5184', PAGE = '', PROXIED = '' } = process.env;
const beside = PAGE ? readdirSync(dirname(PAGE)).filter((name) => /\.(jpg|png|webmanifest)$/.test(name)) : [];
const files = new Map(beside.map((name) => [`/${name}`, readFileSync(join(dirname(PAGE), name))]));
const server = createGameServer({ page: PAGE ? readFileSync(PAGE) : null, files, origins: new Set(ORIGINS.split(',')), isProxied: PROXIED === '1' });
server.listen(Number(PORT), () => console.log(`Cold Start: 포트 ${PORT}, 게임 ${PAGE || '없음'}, 방을 쓰는 주소 ${ORIGINS}`));
for (const signal of ['SIGTERM', 'SIGINT'] as const) process.on(signal, () => server.close(() => process.exit(0)));

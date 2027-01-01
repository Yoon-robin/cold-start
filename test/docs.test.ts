import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { test } from 'node:test';

// 문서가 코드와 어긋나거나 길어지면 여기서 걸려요. 무엇을 어디에 적는지는 AGENTS.md에 있어요.
const read = (path: string) => readFileSync(path, 'utf8');
const DOCS = ['README.md', 'AGENTS.md', ...readdirSync('docs').map((name) => `docs/${name}`)];
/** 지난 기록에는 이제 없는 파일의 이름도 나와요. */
const CURRENT = DOCS.filter((path) => path !== 'docs/HISTORY.md');
const files = (folder: string): string[] => readdirSync(folder).flatMap((name) => { const path = join(folder, name); return statSync(path).isDirectory() ? files(path) : [path]; });
const CODE = ['src', 'test', 'tools', 'server', 'public', '.github'].flatMap(files), ROOT = readdirSync('.');
const log = read('docs/IMPROVEMENT_LOG.md');
/** 기록에 남은 차례들. 뒤로 갈수록 새것 */
const laps = log.split(/^(?=## \d+차례)/m).slice(1).map((text) => ({ lap: Number(/\d+/.exec(text)![0]), lines: text.split('\n').filter((line) => line.trim()).length }));
const last = laps.at(-1)!.lap;

test('문서의 링크가 모두 있는 파일을 가리킨다', () => {
  const broken = DOCS.flatMap((path) => [...read(path).matchAll(/\]\((?!https?:|#)([^)#\s]+)/g)].filter(([, to]) => !existsSync(join(dirname(path), to))).map(([, to]) => `${path} → ${to}`));
  assert.deepEqual(broken, []);
});

test('문서에 적힌 파일과 명령이 있다', () => {
  const names = new Set([...CODE, ...ROOT].map((path) => basename(path))), { scripts } = JSON.parse(read('package.json')), look = read('tools/look.mjs'), missing: string[] = [];
  for (const path of CURRENT) for (const [, code] of read(path).matchAll(/`([^`\n]+)`/g)) {
    // 올리지 않는 폴더의 것은 있는지 알 수 없어요.
    for (const [file] of code.matchAll(/(?<![\w./*-])[\w./-]+\.(?:ts|mjs|py|sh|css|json|yml|ttf)\b/g)) if (!/^(?:dist|shots|reference|handover)\//.test(file) && !(file.includes('/') ? existsSync(file) : names.has(file))) missing.push(`${path}: ${file}`);
    for (const [, script] of code.matchAll(/npm run (\S+)/g)) if (!scripts[script]) missing.push(`${path}: npm run ${script}`);
    for (const [, job] of code.matchAll(/look\.mjs (\w+)/g)) if (!look.includes(`async ${job}(`)) missing.push(`${path}: look.mjs ${job}`);
  }
  assert.deepEqual(missing, []);
});

test('문서가 "그 파일의 무엇"이라고 적은 이름이 그 파일에 있다', () => {
  const missing = CURRENT.flatMap((path) => [...read(path).matchAll(/`([\w/.-]+\.ts)`의 ((?:`\w+`[·, ]*(?:과 |와 )?)+)/g)].flatMap(([, file, list]) => {
    const code = read(CODE.find((one) => one.replaceAll('\\', '/').endsWith(`/${file.replace(/^src\//, '')}`))!);
    return [...list.matchAll(/\w+/g)].filter(([name]) => !new RegExp(`\\b${name}\\b`).test(code)).map(([name]) => `${path}: ${file}의 ${name}`);
  }));
  assert.deepEqual(missing, []);
});

test('도구마다 맨 위에 쓰는 법이 있고, 문서나 코드 어딘가에서 가리킨다', () => {
  const tools = readdirSync('tools'), texts = [...CURRENT, ...CODE.filter((path) => /\.(?:ts|mjs|js|py|sh|yml)$/.test(path)), 'package.json'].map((path) => ({ name: basename(path), text: read(path) }));
  assert.deepEqual(tools.filter((name) => !/^(?:#!.*\n)?(?:\/\/|#) ?\S/.test(read(`tools/${name}`))), []);
  assert.deepEqual(tools.filter((tool) => !texts.some(({ name, text }) => name !== tool && text.includes(tool))), [], '아무도 안 쓰는 도구는 지우거나, 언제 쓰는지 문서에 적어요');
});

test('차례 번호가 문서끼리 이어진다', () => {
  assert.equal(Number(/^## 지금 상태 \(.*?(\d+)차례\)/m.exec(log)![1]), last, '기록의 "지금 상태"가 마지막 차례와 달라요');
  assert.deepEqual(laps.map(({ lap }) => lap), laps.map((_, i) => laps[0].lap + i), '빠지거나 뒤섞인 차례가 있어요');
  assert.equal(Number(/\(1~(\d+)차례\)/.exec(read('docs/HISTORY.md'))![1]), laps[0].lap - 1, '지난 기록의 끝과 기록의 처음이 안 이어져요');
  assert.ok(Number(/^## 지금 \((\d+)차례\)/m.exec(read('docs/REALISM.md'))![1]) <= last);
  for (const row of read('docs/MOMENTS.md').matchAll(/^\| (?!순간)([^|]+)\|.*\| *([^|]+?) *\|$/gm)) if (!/^-+$/.test(row[2])) assert.ok(Number(row[2]) <= last, `"${row[1].trim()}"의 마지막 칸은 잰 차례여야 해요: ${row[2]}`);
});

test('기록은 최근 다섯 차례만, 한 차례는 스무 줄 안쪽이다', () => {
  assert.ok(laps.length <= 5, `${laps.length}차례가 있어요. 오래된 것을 간추려 docs/HISTORY.md로 옮겨요`);
  assert.deepEqual(laps.filter(({ lines }) => lines > 20), []);
  assert.ok(Buffer.byteLength(log) < 30_000, '기록이 너무 길어요');
});

test('PC 경로와 이메일이 새어 나가지 않는다', () => {
  const leaks = [...DOCS, ...CODE.filter((path) => /\.(?:ts|mjs|py|sh|css|yml|webmanifest)$/.test(path)), 'index.html'].filter((path) => /[A-Za-z]:[\\/]+Users[\\/]|\/c\/Users\/|[\w.+-]+@[\w-]+\.(?:com|net|org|xyz|kr)\b/.test(read(path)));
  assert.deepEqual(leaks, []);
});

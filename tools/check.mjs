// 올리기 전에 보는 것을 한 번에 돌려요. 하나라도 틀리면 X를 적고 실패로 끝나요. 개발 서버(5183)를 켜 두고 써요.
//   npm run check                          모두. 5분쯤이고 브라우저는 한 번에 하나만 열어요
//   node tools/check.mjs 타입 시험 빌드      고른 것만. 이름은 아래 표에 있어요
//   OLD=http://localhost:5184 node tools/check.mjs 속도      지난 버전과 번갈아 한 장 시간을 재요. PC가 바쁠 수 있으니 숫자를 보고 정해요
// 자세한 출력은 shots/check/이름.txt에 남아요.
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';

const LIMIT = 5 * 60_000, OUT = 'shots/check';
const now = process.env.URL ?? 'http://localhost:5183', old = process.env.OLD;
/** 이름: [명령, 요약으로 보여 줄 줄] */
const JOBS = {
  타입: ['npx tsc --noEmit', /error/],
  시험: ['npm test', /^ℹ (pass|fail)|^✖/],
  // 타입은 위에서 보니 묶기만 해요.
  빌드: ['npx vite build', /index\.html/],
  셰이더: ['node tools/shaders.mjs dist', /셰이더/],
  늦은셰이더: ['node tools/look.mjs late 1234', /./],
  메모리: ['node tools/look.mjs leak', /버퍼/],
  출발: ['node tools/look.mjs count', /^X|Error/],
  걷기: ['node tools/look.mjs walk check 1 pc,tall', /페이지 오류|Error/],
  걷기2: ['node tools/look.mjs walk check 1 wide,thin', /페이지 오류|Error/],
  친구: ['node tools/party.mjs', /^X|틀린 것|Error/],
};
/** 묶은 파일의 한도(KB) */
const HEAVIEST = 1050;

mkdirSync(OUT, { recursive: true });
const failed = [];
function run(name, [command, shown], env = {}) {
  const from = performance.now(), child = spawn(command, { shell: true, env: { ...process.env, ...env } });
  let text = '';
  for (const stream of [child.stdout, child.stderr]) { stream.setEncoding('utf8'); stream.on('data', (part) => { text += part; }); }
  // 셸만 끄면 브라우저가 남아요.
  const late = setTimeout(() => { text += '\nError: 5분이 지나 껐어요'; if (process.platform !== 'win32' || spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F']).status) child.kill(); }, LIMIT);
  return new Promise((done) => child.on('close', (code) => {
    clearTimeout(late);
    writeFileSync(`${OUT}/${name}.txt`, text);
    const lines = text.replace(/\x1b\[\d+m/g, '').split('\n').map((line) => line.trimEnd());
    const size = name === '빌드' && Number(/index\.html\s+([\d,.]+) kB/.exec(lines.join('\n'))?.[1].replace(',', ''));
    const isGood = !code && (size === false || size < HEAVIEST);
    if (!isGood) failed.push(name);
    console.log(`${isGood ? 'O' : 'X'} ${name} ${Math.round((performance.now() - from) / 1000)}초  ${lines.filter((line) => shown.test(line)).join('\n    ').slice(0, 900)}`);
    done(lines);
  }));
}

const NAMES = [...Object.keys(JOBS), '속도'], picked = process.argv.slice(2), wants = (name) => !picked.length || picked.includes(name);
const unknown = picked.filter((name) => !NAMES.includes(name));
if (unknown.length) { console.log(`모르는 이름: ${unknown.join(', ')}. 있는 것: ${NAMES.join(' ')}`); process.exit(1); }
const check = (name) => (wants(name) ? run(name, JOBS[name]) : undefined);
// 진짜 시계를 안 쓰는 다섯은 PC가 바빠도 결과가 같아서 시험이 도는 동안 봐요. 실제 시계로 달리는 걷기와 친구는 PC가 비어야 해요.
await Promise.all([check('타입'), check('시험'), (async () => { for (const name of ['빌드', '셰이더', '늦은셰이더', '메모리', '출발']) await check(name); })()]);
for (const name of ['걷기', '걷기2', '친구']) await check(name);
if (wants('속도') && old) for (const quality of ['high', 'low']) for (const lap of [1, 2]) for (const [who, url] of [['옛것', old], ['새것', now]]) await run(`속도-${quality}-${lap}-${who}`, [`node tools/cost.mjs pc ${quality} 261231:300,1234:560`, /\d번/], { URL: url });
else if (picked.includes('속도')) { console.log('OLD=http://localhost:5184처럼 지난 버전의 주소를 주세요'); process.exit(1); }
console.log(failed.length ? `틀린 것: ${failed.join(', ')}` : '모두 통과');
process.exit(failed.length ? 1 : 0);

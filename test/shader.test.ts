import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

const FOLDER = new URL('../src/view/', import.meta.url);
/** 파일마다 따옴표와 백틱 안에 적은 셰이더 조각. 바깥의 smoothstep(sim/random.ts)은 우리 것이라 거꾸로 써도 괜찮아요. */
const shaders = readdirSync(FOLDER).flatMap((name) => {
  const text = readFileSync(new URL(name, FOLDER), 'utf8').replace(/^\s*\/\/.*$/gm, '');
  const [plain, glsl] = [text.split('`').filter((_, i) => i % 2 === 0), text.split('`').filter((_, i) => i % 2)];
  return [...glsl, ...plain.flatMap((part) => part.match(/'[^'\n]*'/g) ?? [])].map((part) => [name, part] as const);
});

/** open 바로 뒤부터 닫는 괄호까지 쉼표로 나눈 인자 */
function splitArguments(text: string, open: number): string[] {
  const found = [''];
  for (let i = open, depth = 0; i < text.length; i++) {
    const c = text[i];
    if (')]}'.includes(c) && !depth--) return found;
    if ('([{'.includes(c)) depth++;
    if (c === ',' && !depth) found.push(''); else found[found.length - 1] += c;
  }
  return [];
}

/** 변수에 아무 양수나 넣어 셈해요. 함수를 부르는 식은 셈하지 않아요. */
function measure(expression: string, values: (name: string) => number): number {
  const plain = expression.replace(/\$\{/g, '(').replace(/\}/g, ')').replace(/\.toFixed\(\d\)/g, '');
  if (/[A-Za-z_]\w*\s*\(/.test(plain)) return NaN;
  const sum = plain.replace(/(?<![\w.])[A-Za-z_][\w.]*/g, (name) => `(${values(name)})`);
  return /^[\d\s.+\-*/()?:<>e]+$/.test(sum) ? Number(new Function(`return ${sum}`)()) : NaN;
}

test('셰이더의 smoothstep은 작은 값에서 큰 값으로 적는다', () => {
  // 거꾸로 적으면 규격에 없는 셈이라, 이 PC에서는 그려져도 어떤 휴대폰에서는 비어 버려요.
  const calls = shaders.flatMap(([name, text]) => [...text.matchAll(/smoothstep\(/g)].map((call) => ({ name, parts: splitArguments(text, call.index + call[0].length) })));
  assert.ok(calls.length > 200, `${calls.length}개만 읽었어요`);
  const isBackward = ([from, to]: string[]) => [3, 7, 11].every((seed) => {
    const values = (name: string) => ([...name].reduce((sum, c) => (sum * 31 + c.charCodeAt(0)) % 9973, seed) + 1) / 9973;
    return measure(from, values) >= measure(to, values);
  });
  assert.deepEqual(calls.filter(({ parts }) => parts.length === 3 && isBackward(parts)).map(({ name, parts }) => `${name}: ${parts.join(',')}`), []);
});

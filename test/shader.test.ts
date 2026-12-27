import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

/** 셰이더를 담은 문자열만 봐요. 우리 smoothstep(sim/random.ts)은 거꾸로 써도 괜찮아요. */
const FOLDER = new URL('../src/view/', import.meta.url);
const shaders = readdirSync(FOLDER).map((name) => [name, readFileSync(new URL(name, FOLDER), 'utf8')] as const).filter(([, text]) => !/import \{[^}]*\bsmoothstep\b/.test(text));

test('셰이더의 smoothstep은 작은 값에서 큰 값으로 적는다', () => {
  // 거꾸로 적으면 규격에 없는 셈이라, 이 PC에서는 그려져도 어떤 휴대폰에서는 비어 버려요.
  const wrong = shaders.flatMap(([name, text]) => [...text.matchAll(/smoothstep\(\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*,/g)].filter(([, from, to]) => Number(from) >= Number(to)).map(([found]) => `${name}: ${found}`));
  assert.deepEqual(wrong, []);
});

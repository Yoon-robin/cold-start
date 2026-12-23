import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dayCode, listDays } from '../src/ui/week.ts';

test('오늘까지 일곱 날의 길을 오래된 날부터 준다. 달과 해가 바뀌어도 이어진다', () => {
  const days = listDays(new Date(2027, 0, 3, 23, 59));
  assert.deepEqual(days.map((d) => d.code), [261228, 261229, 261230, 261231, 270101, 270102, 270103]);
  assert.deepEqual(days.map((d) => d.name), ['월', '화', '수', '목', '금', '토', '오늘']);
  assert.equal(days[6].code, dayCode(new Date(2027, 0, 3)));
});

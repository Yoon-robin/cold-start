import assert from 'node:assert/strict';
import { test } from 'node:test';
import { describeFarthest, describeGap, describeReach, formatDistance, formatTime, nameTarget, toPlace, write } from '../src/ui/hud.ts';

test('시간과 거리는 아직 이르지 못한 값으로 올려서 보여 주지 않는다', () => {
  assert.deepEqual([0, 59.999, 61.239, 600.5].map(formatTime), ['0:00.00', '0:59.99', '1:01.23', '10:00.50']);
  assert.deepEqual([0, 999.9, 1000, 2999.9].map(formatDistance), ['0 m', '999 m', '1.00 km', '2.99 km'].map((text) => text.replace(' ', '\u00a0')));
});

test('화면의 글은 바뀐 때만 새로 쓴다', () => {
  let text = '', writes = 0;
  const element = { get textContent() { return text; }, set textContent(value: string) { text = value; writes++; } };
  for (const word of ['', '50 km/h', '50 km/h', '51 km/h', '51 km/h', '']) write(element, word);
  assert.deepEqual([text, writes], ['', 3]);
});

test('다음 굽이의 작은 표지가 큰 표지 자리로 옮겨 온다', () => {
  // 작은 표지가 왼쪽에 있을 때예요. 가운데끼리 견주어 −100 px, −10 px이고 크기는 절반이에요.
  assert.equal(toPlace({ x: 100, y: 20, width: 80, height: 30 }, { x: 180, y: 15, width: 120, height: 60 }), 'translate(-100px, -10px) scale(0.5)');
  assert.equal(toPlace({ x: 5, y: 5, width: 9, height: 9 }, { x: 5, y: 5, width: 9, height: 9 }), 'translate(0px, 0px) scale(1)');
});

test('구간 차이는 숫자와 함께 무엇보다 빠른지 늦은지 말한다', () => {
  assert.deepEqual(describeGap(-3.214, '목표'), { side: -1, number: '−3.21', words: '목표보다 빠름' });
  assert.deepEqual(describeGap(0.8, '기록'), { side: 1, number: '+0.80', words: '기록보다 느림' });
  // 화면에 0.00으로 보일 차이는 빠르다고도 늦다고도 하지 않아요.
  for (const same of [0, 0.004, -0.004]) assert.deepEqual(describeGap(same, '기록'), { side: 0, number: '0.00', words: '기록, 차이 없음' });
  assert.equal(describeGap(0, '목표 3:30').words, '목표 3:30, 차이 없음');
});

test('목표는 다섯이라 어느 목표와 견주는지 말한다', () => {
  const goal = { time: 210, splits: [], trace: [] };
  assert.equal(nameTarget({ ...goal, name: '목표' }), '목표 3:30');
  assert.equal(nameTarget({ ...goal, name: '기록' }), '기록');
  assert.equal(nameTarget({ ...goal, name: '친구' }), '친구');
});

test('"무한 주행"의 결과는 최고 기록까지 얼마나 모자랐는지, 얼마나 더 갔는지 말한다', () => {
  assert.deepEqual(describeReach(4000, 0), ['최고 기록', '첫 기록']);
  assert.deepEqual(describeReach(0, 0), ['최고 기록', '아직 없음']);
  assert.deepEqual(describeReach(6550.4, 6670), ['최고 기록 6.67\u00a0km', '120\u00a0m 부족']);
  assert.deepEqual(describeReach(6670.2, 6670), ['이전 기록 6.67\u00a0km', '1\u00a0m 더 멀리']);
});

test('완주하지 못한 "정상까지"에서는 늘어난 거리를 최장 거리처럼 적지 않는다', () => {
  assert.deepEqual(describeFarthest(629, 34), ['이전 기록 34\u00a0m', '595\u00a0m 더 멀리']);
  assert.deepEqual(describeFarthest(120, 629), ['최장 거리', '629\u00a0m']);
  assert.deepEqual([describeFarthest(34.6, 34), describeFarthest(300, 0)], [null, null]);
});

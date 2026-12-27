import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Coach, type Moment } from '../src/ui/coach.ts';

/** 그동안 보인 글을 차례대로(같은 글이 이어지면 하나로) */
function watch(coach: Coach, moments: Partial<Moment>[]): string[] {
  const said: string[] = [];
  let last = '', slid = 0;
  moments.forEach((moment, i) => {
    // 따로 적지 않으면, 미끄러지다 멎은 순간은 부딪히지 않고 잡은 거예요.
    const isCaught = slid > 0 && !moment.slide;
    slid = moment.slide ?? 0;
    const tip = coach.update({ time: i / 10, isTooFast: false, isBraking: false, slide: 0, side: 1, isCaught, speed: 18, isOff: false, isOver: false, hasCorner: false, ...moment }, 'S를 눌러');
    if (tip && tip !== last) said.push(tip);
    last = tip;
  });
  return said;
}
const many = (count: number, moment: Partial<Moment>) => Array.from({ length: count }, () => moment);
const FAST = '너무 빨라요. S를 눌러 속도를 줄여요';

test('빨간 표지에 브레이크를 두 번 밟은 사람에게는 너무 빠르다고 더 말하지 않는다', () => {
  const bend = [...many(5, { isTooFast: true }), ...many(5, { isTooFast: true, isBraking: true }), ...many(20, {})];
  assert.deepEqual(watch(new Coach(), [...bend, ...bend, ...bend, ...bend]), [FAST, FAST]);
});

test('브레이크를 안 밟는 사람에게는 굽이마다 말하고, 이미 밟고 있으면 말하지 않는다', () => {
  const bend = [...many(5, { isTooFast: true }), ...many(20, {})];
  assert.equal(watch(new Coach(), [...bend, ...bend, ...bend, ...bend]).length, 4);
  assert.deepEqual(watch(new Coach(), many(20, { isTooFast: true, isBraking: true })), []);
});

test('흐르는 동안에도 너무 빠르면 브레이크를 알려 주고, 잠깐 비틀거린 것은 배운 것으로 치지 않는다', () => {
  const wobble = [...Array.from({ length: 15 }, (_, i) => ({ slide: i })), ...many(30, {})], SLIP = '미끄러져요. 핸들을 오른쪽으로 꺾어요';
  assert.deepEqual(watch(new Coach(), [...wobble, ...wobble]), [SLIP, SLIP]);
  // 잡는 법을 먼저 다 읽게 하고, 그래도 빠르면 말해요.
  assert.deepEqual(watch(new Coach(), Array.from({ length: 40 }, (_, i) => ({ slide: 5 + i, isTooFast: true }))), [SLIP, FAST]);
});

test('첫 굽이 표지가 뜨면 숫자의 뜻을 한 번만 알려 주고, 급한 말이 생기면 바로 비켜 준다', () => {
  const SCALE = '숫자가 작을수록 급한 코너예요';
  assert.deepEqual(watch(new Coach(), [...many(5, {}), ...many(60, { hasCorner: true }), ...many(20, {}), ...many(60, { hasCorner: true })]), [SCALE]);
  // 0.5초 읽었을 때 너무 빨라졌다면 남은 시간을 기다리지 않아요.
  const coach = new Coach(), base: Moment = { time: 0, isTooFast: false, isBraking: false, slide: 0, side: 0, isCaught: false, speed: 18, isOff: false, isOver: false, hasCorner: true };
  assert.equal(coach.update(base, 'S를 눌러'), SCALE);
  assert.equal(coach.update({ ...base, time: 0.5, isTooFast: true }, 'S를 눌러'), FAST);
  assert.deepEqual(watch(new Coach(), [...many(5, { hasCorner: true, isTooFast: true }), ...many(40, { hasCorner: true })]), [FAST, SCALE]);
});

test('다시 시작하면 지난 판에 하던 말이 남지 않는다', () => {
  const coach = new Coach(), moment: Moment = { time: 40, isTooFast: false, isBraking: false, slide: 6, side: 1, isCaught: false, speed: 18, isOff: false, isOver: false, hasCorner: false };
  assert.notEqual(coach.update(moment, ''), '');
  coach.restart();
  assert.equal(coach.update({ ...moment, time: 0, slide: 0 }, ''), '');
});

test('길게 미끄러졌다가 잡으면 드리프트였다고 한 번만 알려 주고, 사고로 끝나면 말하지 않는다', () => {
  const slide = [...Array.from({ length: 30 }, (_, i) => ({ slide: i })), ...many(40, {})];
  assert.deepEqual(watch(new Coach(), [...slide, ...slide, ...slide]), ['미끄러져요. 핸들을 오른쪽으로 꺾어요', '드리프트 성공, 29 m']);
  assert.ok(!watch(new Coach(), slide.map((m, i) => ({ ...m, isOver: i > 28 }))).some((tip) => tip.startsWith('드리프트 성공')));
});

test('미끄러지다 길 밖으로 나간 것은 칭찬하지 않는다', () => {
  const slide = Array.from({ length: 30 }, (_, i) => ({ slide: i }));
  assert.deepEqual(watch(new Coach(), [...slide, ...many(40, { isOff: true })]), ['미끄러져요. 핸들을 오른쪽으로 꺾어요']);
  const coach = new Coach(), caught = watch(coach, [...slide, ...many(6, {})]);
  assert.ok(caught.at(-1)!.startsWith('드리프트 성공'));
  assert.equal(coach.update({ time: 3.6, isTooFast: false, isBraking: false, slide: 0, side: 0, isCaught: false, speed: 10, isOff: true, isOver: false, hasCorner: false }, ''), '');
});

test('미끄러지다 눈둑에 박혀 느려진 것은 칭찬하지 않고, 다음에 제대로 잡으면 칭찬한다', () => {
  const slide = Array.from({ length: 30 }, (_, i) => ({ slide: i })), stuck = many(40, { speed: 4 });
  const said = watch(new Coach(), [...slide, ...stuck, ...slide, ...many(40, {})]).filter((tip) => tip.startsWith('드리프트 성공'));
  assert.equal(watch(new Coach(), [...slide, ...stuck]).filter((tip) => tip.startsWith('드리프트 성공')).length, 0);
  assert.equal(said.length, 1);
});

test('미끄러지다 부딪힌 것은 빠르기가 남아 있어도 칭찬하지 않는다', () => {
  const slide = Array.from({ length: 30 }, (_, i) => ({ slide: i }));
  assert.deepEqual(watch(new Coach(), [...slide, ...many(40, { isCaught: false })]), ['미끄러져요. 핸들을 오른쪽으로 꺾어요']);
});

test('미끄러지면 차가 미끄러져 가는 쪽으로 꺾으라고 말한다', () => {
  const slide = Array.from({ length: 8 }, (_, i) => ({ slide: i }));
  assert.deepEqual([-2, 2].map((side) => watch(new Coach(), slide.map((moment) => ({ ...moment, side })))), [['미끄러져요. 핸들을 왼쪽으로 꺾어요'], ['미끄러져요. 핸들을 오른쪽으로 꺾어요']]);
});

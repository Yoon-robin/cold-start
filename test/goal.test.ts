import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Course, Drive, SPLIT, SPRINT } from '../src/sim/drive.ts';
import { buildGoals, buildMatch, buildSteps, chooseTarget, findGoal, gapOver, gapTo, GUIDE } from '../src/sim/goal.ts';
import { findFast, findNext, paceOf, type Corner } from '../src/sim/notes.ts';
import { findMark, findPull, isBraking, stayAhead, TRACE_STEP } from '../src/sim/trace.ts';
import { isNewcomer, loadBest, saveReach, saveResult } from '../src/ui/store.ts';
import { botInput } from './bot.ts';

const SEEDS = [7, 42, 1234, 31337, 261222, 999983];

test('목표의 어려움은 어느 길에서나 비슷하고, 칸마다 눈에 띄게 어려워진다', () => {
  for (const seed of SEEDS) {
    const drive = new Drive('sprint', new Course(seed));
    while (!drive.outcome && drive.time < 300) drive.step(botInput(drive, 0.4), 1 / 60);
    assert.equal(drive.outcome?.kind, 'finish');
    const times = buildGoals(new Course(seed).road).map((goal) => goal.time);
    // 같은 솜씨로 달리면 언제나 셋째 목표를 넘고 넷째에서 멈춰요.
    assert.ok(drive.time < times[2] && drive.time > times[3], `${seed}: ${drive.time.toFixed(1)} / ${times}`);
    times.slice(1).forEach((time, i) => assert.ok(times[i] - time >= 5, `${seed}: ${times}`));
  }
});

test('목표의 차는 목표 시간에 맞춰 길을 벗어나지 않고 정상까지 간다', () => {
  for (const seed of SEEDS) for (const { time, splits, trace } of buildGoals(new Course(seed).road)) {
    assert.equal(splits.length, SPRINT / SPLIT);
    assert.equal(Math.ceil(splits.at(-1)!), time);
    splits.forEach((split, i) => assert.ok(Math.abs(findMark(trace, Math.min(split, time - 1.5))!.s - Math.min((i + 1) * SPLIT, SPRINT)) < 60));
    for (let t = 1; t < time - 1.5; t++) assert.ok(findMark(trace, t)!.s > findMark(trace, t - 1)!.s, `${seed}: ${t}초`);
  }
});

test('앞차는 언제나 내 앞에 보이는 거리에 있고, 급한 굽이에 닿기 1초 넘게 전에 브레이크를 밟는다', () => {
  for (const seed of SEEDS) {
    const { road } = new Course(seed), { trace } = buildGoals(road)[GUIDE];
    for (let s = 0; s < SPRINT - 80; s += 7) {
      const gap = findMark(trace, stayAhead(trace, 0, s, 1 / 60))!.s - s;
      assert.ok(gap > 17.5 && gap < 75, `${seed}: ${s} m에서 ${gap.toFixed(0)} m 앞`);
    }
    // 앞이 트여 있다가 나오는 급한 굽이만 봐요. 출발한 지 얼마 안 됐거나 바로 앞 굽이에서 이미 느려졌으면 밟을 것이 없어요.
    for (const note of road.notes) {
      if (note.kind !== 'corner' || note.s < 150 || note.s > SPRINT - 80 || paceOf(note) > 50 || findNext(road, note.s - 120, 1)[0] !== note) continue;
      let time = 0;
      while (findMark(trace, time)!.s < note.s) time += 0.05;
      // 일찍 다 줄이고 들어가는 것도 괜찮아요.
      assert.ok(isBraking(trace, time - 1) || isBraking(trace, time - 1.6), `${seed}: ${Math.round(note.s)} m`);
    }
  }
});

/** 처음 빠르기 v에서 pull(m/s²)로 고르게 바뀌며 달린 자취 */
const buildTrace = (v: number, pull: number, seconds: number) => Array.from({ length: seconds / TRACE_STEP }, (_, i) => { const t = i * TRACE_STEP; return [Math.round((v * t + (pull * t * t) / 2) * 100), 110, 0]; }).flat();

test('브레이크등은 발로 줄일 때만 켜지고, 가속·정속·가속만 뗀 때에는 꺼져 있다', () => {
  for (const [pull, isLit] of [[2.6, false], [0, false], [-0.8, false], [-1.8, true], [-5, true]] as const) {
    const trace = buildTrace(25, pull, 4), { speed, pull: seen } = findPull(trace, 2);
    assert.equal(isBraking(trace, 2), isLit, `${pull} m/s²`);
    assert.ok(Math.abs(speed - (25 + pull * 2)) < 0.1 && Math.abs(seen - pull) < 0.35, `${pull}: ${speed.toFixed(2)} ${seen.toFixed(2)}`);
  }
});

test('앞차는 빠를 때 2초 앞, 느릴 때 18 m 앞을 달린다', () => {
  for (const [v, gap] of [[20, 40], [15, 30], [4, 18]]) {
    const trace = buildTrace(v, 0, 60), found = findMark(trace, stayAhead(trace, 0, 100, 1 / 60))!.s - 100;
    assert.ok(Math.abs(found - gap) < 0.2, `${v} m/s: ${found.toFixed(1)} m`);
  }
});

test('길을 보여 주는 앞차는 권장 속도를 넘지 않고, 앞차만큼 달리는데 표지만 빨개지는 일은 없다시피 하다', () => {
  for (const seed of SEEDS) {
    const { road } = new Course(seed), { trace } = buildGoals(road)[GUIDE];
    let time = 0;
    for (const note of road.notes.filter((n): n is Corner => n.kind === 'corner' && n.s > 100 && n.end < SPRINT - 40)) {
      const middle = (note.s + note.end) / 2;
      while (findMark(trace, time)!.s < middle) time += 0.05;
      const pace = findPull(trace, time).speed * 3.6;
      assert.ok(pace < paceOf(note) * 1.02, `${seed}: ${Math.round(note.s)} m에서 ${pace.toFixed(0)}, 권장 ${paceOf(note)} km/h`);
    }
    let odd = 0, all = 0;
    for (let t = 1; findMark(trace, t)!.s < SPRINT - 30; t += 0.05, all++) {
      const { s } = findMark(trace, t)!;
      if (findFast(findNext(road, s, 2, SPRINT), s, findPull(trace, t).speed) && !isBraking(trace, t)) odd++;
    }
    assert.ok(odd / all < 0.01, `${seed}: ${((odd / all) * 100).toFixed(1)}%`);
  }
});

test('앞차는 내가 갑자기 서거나 뒤로 가도 물러나지 않고, 뚝 멈추지도 않는다', () => {
  const dt = 1 / 60;
  for (const seed of SEEDS) {
    const { trace } = buildGoals(new Course(seed).road)[GUIDE];
    let mine = 200, ahead = 0, before = 0, pace = 0;
    for (let t = 0; t < 40; t += dt) {
      // 달리다가 부딪힌 듯 서고, 후진했다가 다시 달려요.
      mine += (t < 12 ? 13 : t < 15 ? 0 : t < 17 ? -2 : 13) * dt;
      ahead = stayAhead(trace, ahead, mine, dt);
      const { s } = findMark(trace, ahead)!, now = (s - before) / dt;
      assert.ok(s - mine > 14, `${seed}: ${t.toFixed(1)}초에 ${(s - mine).toFixed(1)} m 앞`);
      if (before) assert.ok(now >= -0.01, `${seed}: ${t.toFixed(1)}초에 뒤로 갔어요`);
      if (t > 1) assert.ok(Math.abs(now - pace) < 2.5, `${seed}: ${t.toFixed(1)}초에 ${pace.toFixed(1)} → ${now.toFixed(1)} m/s`);
      before = s;
      pace = now;
    }
  }
});

test('함께 달리는 차는 자취의 점을 지날 때 빠르기가 뚝 바뀌지 않는다', () => {
  for (const seed of SEEDS) {
    const { trace, time: end } = buildGoals(new Course(seed).road)[GUIDE], dt = 1 / 60;
    const speed = (t: number) => (findMark(trace, t + dt)!.s - findMark(trace, t)!.s) / dt;
    // 가장 세게 줄일 때도 한 장면에 0.05 m/s쯤이에요.
    for (let t = 1; t < end - 2; t += dt) assert.ok(Math.abs(speed(t + dt) - speed(t)) < 0.12, `${seed}: ${t.toFixed(2)}초`);
  }
});

test('친구 기록의 차는 받은 시간에 딱 맞춰 정상에 닿고, 나올 수 없는 시간은 무시한다', () => {
  for (const seed of SEEDS) {
    const { road } = new Course(seed);
    for (const time of [152.3, 174.7, 209.05, 380, 1500, 3600]) {
      const match = buildMatch(road, time)!;
      assert.equal(match.time, time);
      assert.equal(match.splits.length, SPRINT / SPLIT);
      assert.ok(Math.abs(match.splits.at(-1)! - time) < 0.01, `${seed}: ${time}초인데 ${match.splits.at(-1)}`);
      for (let t = 1; t < time - 1.5; t++) assert.ok(findMark(match.trace, t)!.s > findMark(match.trace, t - 1)!.s, `${seed}: ${t}초`);
    }
    for (const time of [0, 1, 60, 9999]) assert.equal(buildMatch(road, time), null, `${seed}: ${time}초`);
  }
});

test('이길 상대는 못 넘은 친구 기록, 내 최고 기록, 다음 목표 차례로 고른다', () => {
  const goals = [200, 180].map((time) => ({ time, splits: [time], trace: [1] })), friend = { time: 170, splits: [170], trace: [2] };
  const none = { sprint: null, trace: [] }, mine = { sprint: [185], trace: [3] };
  assert.deepEqual([chooseTarget(none, goals, null)?.name, chooseTarget(none, goals, null)?.time], ['목표', 200]);
  assert.deepEqual(chooseTarget(none, goals, friend), { name: '친구', ...friend });
  assert.equal(chooseTarget(mine, goals, friend)?.name, '친구');
  assert.deepEqual(chooseTarget(mine, goals, null), { name: '기록', time: 185, splits: [185], trace: [3] });
  // 화면에 같은 숫자로 보이면 넘은 것이에요.
  assert.equal(chooseTarget({ sprint: [170.004], trace: [3] }, goals, friend)?.name, '기록');
  // 자취 없이 기록만 남아 있으면 보여 줄 차가 있는 목표와 겨뤄요.
  assert.equal(chooseTarget({ sprint: [185], trace: [] }, goals, null)?.name, '목표');
  assert.equal(chooseTarget({ sprint: [150], trace: [] }, goals, null)?.name, '기록');
});

test('다음 목표는 아직 못 넘은 것 가운데 가장 쉬운 것이고, 딱 맞추면 넘은 것으로 친다', () => {
  const goals = [200, 180, 160].map((time) => ({ time, splits: [], trace: [] }));
  assert.equal(findGoal(goals)?.time, 200);
  assert.equal(findGoal(goals, 200)?.time, 180);
  assert.equal(findGoal(goals, 180.01)?.time, 180);
  assert.equal(findGoal(goals, 160.004), undefined);
});

test('완주하기 전에는 가장 멀리 간 곳을 남기고, 그것만으로는 처음 온 사람으로 친다', () => {
  saveReach(3, 400);
  saveReach(3, 250);
  assert.equal(loadBest(3).reach, 400);
  assert.equal(isNewcomer(), true);
  saveResult(3, 'endless', [], 900);
  assert.equal(loadBest(3).reach, 400);
  // 무한 주행을 조금 달리다 박은 사람에게서 앞차와 안내를 거두지 않아요.
  assert.equal(isNewcomer(), true);
  saveResult(3, 'endless', [], 1200);
  assert.equal(isNewcomer(), false);
  saveResult(3, 'sprint', [30, 60, 90, 120, 150, 180], 3000);
  saveReach(3, 2000);
  assert.equal(loadBest(3).reach, 0);
});

test('목표를 깼으면 결승을 지날 때도 그 목표보다 빠르다고 말한다', () => {
  // 목표 시간은 1초로 올림해서, 마지막 구간 기록과 그 사이에 들어오면 두 셈이 달라요.
  for (const code of SEEDS) {
    const goal = buildGoals(new Course(code).road)[0], last = goal.splits.at(-1)!, time = (last + goal.time) / 2, splits = [...goal.splits.slice(0, -1), time];
    assert.ok(gapTo(goal, time) < 0);
    assert.equal(gapOver({ ...goal, name: '목표' }, splits), gapTo(goal, time));
    assert.equal(gapOver({ ...goal, name: '목표' }, splits.slice(0, 2)), 0);
  }
});

test('목표 칸은 전에 넘은 것과 이번에 넘은 것, 다음 것을 가린다', () => {
  const goals = [200, 190, 180, 170, 160].map((time) => ({ time, splits: [time], trace: [] }));
  assert.deepEqual(buildSteps(goals, Infinity, 210), ['next', 'left', 'left', 'left', 'left']);
  assert.deepEqual(buildSteps(goals, 195, 175), ['had', 'new', 'new', 'next', 'left']);
  // 이번이 더 느려도 전에 넘은 칸은 그대로예요.
  assert.deepEqual(buildSteps(goals, 175, 205), ['had', 'had', 'had', 'next', 'left']);
  assert.deepEqual(buildSteps(goals, 185, 160.004), ['had', 'had', 'new', 'new', 'new']);
  assert.deepEqual(buildSteps(goals, 190), ['had', 'had', 'next', 'left', 'left']);
});

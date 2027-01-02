import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Texture, Vector2, Vector3, type InstancedMesh } from 'three';
import { Course, Drive, SPRINT } from '../src/sim/drive.ts';
import { CELL } from '../src/sim/forest.ts';
import { housesOf } from '../src/sim/land.ts';
import { GATE, LAMP_GAP, lampSide, POLE_LAT, START, STEP } from '../src/sim/road.ts';
import { buildStage, hearFans } from '../src/sim/stage.ts';
import { stopAt } from '../src/sim/stops.ts';
import { Crowd } from '../src/view/crowd.ts';
import { banks } from '../src/view/banks.ts';
import { Batch } from '../src/view/fixtures.ts';
import { stepAt } from '../src/view/ledge.ts';
import { layRoad, LENGTH } from '../src/view/roadbed.ts';
import { ROAD_SPAN } from '../src/view/textures.ts';
import { readPeople } from '../src/view/people.ts';
import { spectator } from '../src/view/spectator.ts';
import { placeAt } from './place.ts';

test('길을 미리 이은 정도에 관계없이 같은 관중이 서고 길 모양은 그대로다', () => {
  for (let i = 0; i < 40; i++) {
    const { road, forest } = new Course(i * 41 + 3);
    const before = JSON.stringify([road.samples, road.notes]);
    const early = buildStage(road, forest);
    assert.equal(JSON.stringify([road.samples, road.notes]), before);
    road.extend(4800);
    const shape = JSON.stringify([road.samples, road.notes]);
    assert.deepEqual(buildStage(road, forest), early);
    assert.equal(JSON.stringify([road.samples, road.notes]), shape);
  }
});

test('마흔 길에서 관중이 테이프 뒤에 서고 나무·집·정류장·가로등을 피한다', () => {
  for (let i = 0; i < 40; i++) {
    const course = new Course(i * 41 + 3), { road, forest } = course;
    road.extend(4800);
    const { crowds, marshals, tapes, boards, start, finish } = buildStage(road, forest);
    const people = [...marshals, ...crowds.flatMap(c => c.people)];
    assert.equal(start, GATE);
    assert.equal(finish, SPRINT);
    assert.ok(crowds.length >= 10 && crowds.length <= 14);
    assert.equal(crowds.length, tapes.length);
    assert.ok(crowds.every(c => c.people.length >= 6 && c.people.length <= 40));
    assert.ok(crowds.every(c => crowds.every(d => c.s === d.s || Math.abs(c.s - d.s) >= 130)));
    assert.ok(people.length <= 480);
    assert.ok(people.filter(p => p.role === 'photographer').length >= 1);
    assert.ok(crowds.some(c => c.s === GATE + 11) && crowds.some(c => c.s > SPRINT - 260), '출발선이나 결승선 앞에 관중이 없어요');
    for (const [i, { side, lat }] of tapes.entries()) assert.ok(crowds[i].people.every(p => Math.sign(p.lat) === side && Math.abs(p.lat) > Math.abs(lat) + 1), '테이프를 넘어 선 사람이 있어요');
    assert.equal(marshals.filter(p => p.s < 20).length, 2);
    assert.equal(boards.filter(b => b.kind === 'bales').length, 2);
    assert.ok(crowds.filter(c => c.fire).length <= 2);
    const homes = [...new Set(road.samples.map(p => p.land))].flatMap(l => housesOf(road, l));
    const stops = [0, 1, 2].map(n => stopAt(road, forest, n));
    for (const q of people) {
      const { x, y, z, lat, s, height } = q, side = Math.sign(lat), p = road.at(s);
      const spot = { s, lat, index: Math.round((s - START) / STEP) };
      assert.ok(s >= 0 && s <= SPRINT && height >= 1.2 && height <= 1.9);
      assert.equal(y, road.height(x, z, spot));
      assert.equal(p.tunnel, 0);
      assert.equal(road.survey(x, z).tunnel, 0);
      const gap = Math.sqrt(road.samples.reduce((d, a) => Math.min(d, (a.x - x) ** 2 + (a.z - z) ** 2), Infinity));
      assert.ok(gap > 5.6 && y >= p.y - .9 && y <= p.y + 4.2);
      assert.ok(homes.every(h => Math.hypot(x - h.x, z - h.z) >= 8));
      assert.ok(stops.every(stop => !stop || stop.side !== side || Math.abs(s - stop.s) >= 8));
      const l = road.at(Math.round(s / LAMP_GAP) * LAMP_GAP), r = lampSide(l) * POLE_LAT;
      assert.ok(Math.hypot(x - l.x - Math.cos(l.psi) * r, z - l.z - Math.sin(l.psi) * r) > .65);
      const ix = Math.floor(x / CELL), iz = Math.floor(z / CELL);
      for (let j = ix - 1; j <= ix + 1; j++) for (let k = iz - 1; k <= iz + 1; k++)
        for (const tree of forest.cell(j, k)) assert.ok(Math.hypot(tree.x - x, tree.z - z) > tree.radius + .45);
    }
    const close = people.find(p => road.at(p.s).rail === Math.sign(p.lat) && p.s > 40 && p.s < SPRINT - 40);
    if (close) {
      const d = placeAt(course, close.s, 0, 110 / 3.6, 'sprint', Math.sign(close.lat) * Math.PI / 2);
      for (let j = 0; j < 60 && !d.outcome; j++) d.step({ throttle: 1, steer: 0, brake: 0 }, 1 / 60);
      assert.deepEqual(d.outcome, { kind: 'crash', cause: 'rail' });
    }
  }
});

test('관중은 사진처럼 어깨를 맞대고 뭉쳐 서고, 혼자 선 사람은 드물다', () => {
  const gaps: number[] = [];
  for (let i = 0; i < 12; i++) {
    const { road, forest } = new Course(i * 41 + 3);
    for (const { people } of buildStage(road, forest).crowds) for (const p of people) gaps.push(Math.min(...people.filter((q) => q !== p).map((q) => Math.hypot(q.x - p.x, q.z - p.z))));
  }
  gaps.sort((a, b) => a - b);
  const mid = gaps[gaps.length >> 1];
  // 몬테카를로 랠리의 관중은 0.57 m씩 떨어져 서요.
  assert.ok(mid > .5 && mid < .64, `옆 사람까지 ${mid.toFixed(2)} m`);
  assert.ok(gaps[0] > .33, `${gaps[0].toFixed(2)} m로 겹쳐 서요`);
  assert.ok(gaps.filter((gap) => gap > 1).length < gaps.length * .12, '혼자 선 사람이 많아요');
});

test('앞줄의 몇만 쪼그려 앉고, 난간 뒤에서는 모두 선다', () => {
  let low = 0, all = 0;
  for (const code of [3, 225, 1234, 261231]) {
    const course = new Course(code), stage = buildStage(course.road, course.forest), crowd = new Crowd();
    for (const c of stage.crowds) {
      // 난간이 중간에 끊기는 무리는 건너뛰어요.
      const [isRail, ...rest] = new Set(c.people.map((p) => course.road.at(p.s).rail === Math.sign(p.lat)));
      if (rest.length) continue;
      crowd.reset(course.road, { ...stage, crowds: [c], marshals: [], tapes: [stage.tapes[stage.crowds.indexOf(c)]] });
      const drive = placeAt(course, c.s, 0, 0, 'sprint');
      crowd.update(.016, 0, drive);
      for (const mesh of crowd.group.children.slice(0, -1) as InstancedMesh[]) for (let i = 0; i < mesh.count; i++) {
        const { action, puff } = mesh.geometry.attributes;
        if (action.getX(i) === 4) continue;
        all++;
        if (!puff.getZ(i)) continue;
        low++;
        assert.ok(!isRail && [0, 2].includes(action.getX(i)), '난간 뒤에서나 깃발을 들고 앉았어요');
      }
    }
  }
  assert.ok(low > all * .04 && low < all * .2, `${all}명 가운데 ${low}명`);
});

test('비탈의 관중은 층층이 나뉘어 눈 계단을 딛고, 바위에 묻히거나 길보다 낮은 데 숨지 않는다', () => {
  const rows = [0, 0, 0, 0], sunk: number[] = [], shown: number[] = [];
  for (const code of [1234, 225, 50, 261231]) {
    const { road, forest } = new Course(code);
    road.extend(4800);
    const { crowds, tapes } = buildStage(road, forest), batch = new Batch();
    for (const [i, tape] of tapes.entries()) {
      const people = crowds[i].people.flatMap((p) => { const step = stepAt(road, tape, p.s, p.lat); return step ? [{ ...step, s: p.s }] : []; });
      if (!people.length) continue;
      const isRail = road.at(crowds[i].s).rail === tape.side;
      if (isRail) assert.ok(people.every((p) => p.y > road.at(p.s).y - .2), `${code}: 난간 뒤 관중이 길보다 낮아요`);
      else for (const p of people) rows[Math.floor((Math.abs(p.lat) - 6.22) / .82)]++;
      // 앞 절반은 발 디딘 데, 뒤 절반은 거기서 길 쪽으로 12 cm 앞이에요.
      const spots = [...people, ...people.map((p) => ({ ...p, lat: p.lat - .12 * tape.side }))], tops = spots.map(() => -Infinity);
      for (let from = Math.floor(tape.from / LENGTH) * LENGTH; from < tape.to; from += LENGTH) {
        const job = banks(batch, road, from, tapes);
        let step = job.next();
        while (!step.done) step = job.next();
        const { position: at, uv } = step.value!.attributes, index = step.value!.index!;
        for (let j = 0; j < index.count; j += 3) {
          const [a, b, c] = [0, 1, 2].map((k) => index.getX(j + k)), isRock = uv.getX(a) === 1;
          for (const [k, { s, lat, y }] of spots.entries()) {
            const r = road.at(s), x = r.x + Math.cos(r.psi) * lat, z = r.z + Math.sin(r.psi) * lat;
            if (Math.abs(at.getX(a) - x) > 3 || Math.abs(at.getZ(a) - z) > 3) continue;
            const area = (at.getZ(b) - at.getZ(c)) * (at.getX(a) - at.getX(c)) + (at.getX(c) - at.getX(b)) * (at.getZ(a) - at.getZ(c));
            const u = ((at.getZ(b) - at.getZ(c)) * (x - at.getX(c)) + (at.getX(c) - at.getX(b)) * (z - at.getZ(c))) / area, v = ((at.getZ(c) - at.getZ(a)) * (x - at.getX(c)) + (at.getX(a) - at.getX(c)) * (z - at.getZ(c))) / area;
            if (!(u >= 0 && v >= 0 && u + v <= 1)) continue;
            const top = u * at.getY(a) + v * at.getY(b) + (1 - u - v) * at.getY(c);
            assert.ok(!isRock || k >= people.length || top < y, `${code} ${s.toFixed(0)} m: 관중이 바위에 묻혀요`);
            if (!isRock) tops[k] = Math.max(tops[k], top - y);
          }
        }
      }
      // 신발 바닥은 눈에 조금 잠겨요. 눈보다 높으면 떠 보이고, 깊으면 다리가 잘려 보여요. 떨어진 눈덩이가 발을 덮은 데만 더 깊어요.
      const found = tops.slice(0, people.length);
      sunk.push(...found); shown.push(...tops.slice(people.length));
      for (const [k, gap] of found.entries()) assert.ok(gap > 0 && gap < .18, `${code} ${people[k].s.toFixed(0)} m: 신발이 눈에 ${gap.toFixed(2)} m 잠겨요`);
    }
  }
  assert.ok(sunk.filter((gap) => gap > .05 && gap < .1).length > sunk.length * .9, '신발이 눈에 잠기는 깊이가 들쭉날쭉해요');
  // 칸의 끝이 발보다 높으면 길에서 올려다볼 때 흰 선이 발목을 잘라서 떠 보여요.
  assert.ok(shown.filter((gap) => gap < .08).length > shown.length * .8, '눈 계단의 끝이 발을 가려요');
  const all = rows.reduce((a, b) => a + b);
  assert.ok(rows.every((n) => n > all * .1 && n < all * .5), `층마다 ${rows}`);
});

test('관중이 딛는 눈 계단을 밑의 비탈이 뚫고 올라오지 않는다', () => {
  let seen = 0;
  for (const code of [1234, 225, 50, 261231, 3377]) {
    const { road, forest } = new Course(code);
    road.extend(4800);
    const { crowds, tapes } = buildStage(road, forest);
    for (const [i, tape] of tapes.entries()) {
      const people = crowds[i].people.flatMap((p) => { const step = stepAt(road, tape, p.s, p.lat); return step ? [{ ...step, s: p.s }] : []; });
      for (let from = Math.floor(tape.from / LENGTH) * LENGTH; people.length && from < tape.to; from += LENGTH) {
        const job = layRoad(road, from, tapes);
        let step = job.next();
        while (!step.done) step = job.next();
        const { position, uv } = step.value.attributes;
        for (let j = 0; j < uv.count; j++) for (const { s, lat, y } of people) {
          if (Math.abs(uv.getY(j) * ROAD_SPAN - s) > .25 || Math.abs((uv.getX(j) - .5) * ROAD_SPAN - lat) > .25) continue;
          seen++;
          // y는 눈에 7 cm 잠긴 신발 바닥이에요.
          assert.ok(position.getY(j) < y + .15, `${code} ${s.toFixed(0)} m, 옆으로 ${lat.toFixed(1)} m: 비탈이 발보다 ${(position.getY(j) - y).toFixed(2)} m 높아요`);
        }
      }
    }
  }
  assert.ok(seen > 500, `견준 자리 ${seen}`);
});

test('관중은 정상까지에서만 보이고 여섯 묶음 안에 들어간다', () => {
  const crowd = new Crowd(), course = new Course(3);
  const stage = buildStage(course.road, course.forest);
  crowd.reset(course.road, stage);
  for (let i = 0; i < 5; i++) {
    const count = spectator(i).index!.count / 3;
    assert.ok(count >= 500 && count <= 900);
  }
  assert.ok(crowd.group.children.length <= 6);
  for (const mode of ['sprint', 'free', 'endless', 'sprint'] as const) {
    crowd.update(.016, 0, new Drive(mode, course));
    assert.equal(crowd.group.visible, mode === 'sprint');
  }
});

test('관중 무리 셋에 하나 넘게 불꽃을 들고, 가까이 지나는 동안만 둘레를 비춘다', () => {
  const crowd = new Crowd(), course = new Course(3), stage = buildStage(course.road, course.forest);
  crowd.reset(course.road, stage);
  const lit = stage.crowds.filter((c) => c.people.some((p) => p.mood === 'flare'));
  assert.ok(lit.length > stage.crowds.length / 3, `${lit.length}/${stage.crowds.length}`);
  for (const c of lit) {
    const near = crowd.burn(0, c.s - 12, 0, 1), dim = crowd.burn(0, c.s - 12, 0, .5), lamp = near.find((l) => l.d < .1)!;
    assert.ok(lamp.power! > 50 && lamp.at.y > road(course, c.s), `${lamp.power}`);
    assert.equal(dim.find((l) => l.d < .1)!.power, lamp.power! / 2, '잦아드는 빛');
    assert.ok(crowd.burn(0, c.s + 31, 0, 1).every((l) => l.at !== lamp.at), '지나간 뒤');
  }
});

const road = (course: Course, s: number) => course.road.at(s).y;
const walkers = () => { const { buffer, byteOffset, byteLength } = readFileSync(new URL('../public/people.bin', import.meta.url)); return readPeople(buffer.slice(byteOffset, byteOffset + byteLength) as ArrayBuffer); };

test('받은 관중이 코드로 그린 관중의 자리를 이어받고, 아홉 묶음 안에서 모두 그려진다', () => {
  assert.throws(() => readPeople(new ArrayBuffer(8)));
  const crowd = new Crowd(), course = new Course(1234), stage = buildStage(course.road, course.forest), before = new Drive('sprint', course), count = (from: number) => crowd.group.children.slice(from).reduce((n, mesh) => n + (mesh as InstancedMesh).count, 0);
  crowd.reset(course.road, stage);
  crowd.update(.016, 0, before);
  // 맨 끝의 하나는 불꽃과 플래시예요.
  const [fire] = crowd.group.children.slice(-1) as InstancedMesh[], standing = count(0) - fire.count;
  crowd.seat({ map: new Texture(), ...walkers() });
  crowd.update(.016, 0, before);
  const bodies = crowd.group.children.filter((mesh) => mesh !== fire).slice(0, 7) as InstancedMesh[];
  assert.ok(crowd.group.children.length <= 9 && standing > 40);
  assert.equal(bodies.reduce((n, mesh) => n + mesh.count, 0), standing);
  // 한 사람만 되풀이해 서면 복제한 인형으로 보여요.
  assert.ok(bodies.every((mesh) => mesh.count > standing * .08 && mesh.count < standing * .22), `${bodies.map((mesh) => mesh.count)}`);
  crowd.update(.016, 0, new Drive('free', course));
  assert.equal(crowd.group.visible, false);
});

test('받은 관중은 사람 크기이고, 손이 쥔 것에 닿아 있다', () => {
  const { poses, movers, bodies } = walkers(), at = poses.image.data as Float32Array, crowd = new Crowd();
  crowd.seat({ map: new Texture(), ...walkers() });
  const held = crowd.group.children.at(-1) as InstancedMesh, thing = (kind: number) => { const { part, position } = held.geometry.attributes; return Array.from({ length: part.count }, (_, i) => i).filter((i) => part.getX(i) === kind).map((i) => new Vector3().fromBufferAttribute(position, i)); };
  // 줄 6은 찍는 자세, 7은 쥔 자세예요. 손(19)에서 물건까지 가장 가까운 거리를 봐요.
  const grips = [[6, 9, 1], [6, 9, -1], [7, 15, 1], [7, 23, 1], [7, 12, 1]] as const;
  for (const [n, body] of bodies.entries()) {
    const { part } = body.attributes;
    body.computeBoundingBox();
    const { min, max } = body.boundingBox!;
    assert.ok(max.y > 1.6 && max.y < 1.9 && min.y > -.06 && min.y < .02 && Math.max(max.x, -min.x) < .4, `${n}번 ${min.y}~${max.y}`);
    for (const [row, kind, side] of grips) {
      const hand = Array.from({ length: part.count }, (_, i) => i).filter((i) => part.getX(i) === 19 && part.getY(i) * side > 0 && part.getZ(i) >= 0).map((i) => new Vector3().fromArray(at, (row * movers + part.getZ(i)) * 4));
      // 막대는 위아래 끝에만 정점이 있어서, 깃대와 손잡이는 높이를 빼고 견줘요.
      const flat = ({ x, z }: Vector3) => new Vector2(x, z), box = thing(kind).filter(({ x }) => kind === 9 || Math.abs(x - .418) < .03);
      const gap = Math.min(...hand.map((p) => Math.min(...box.map((q) => kind === 9 ? p.distanceTo(q) : flat(p).distanceTo(flat(q))))));
      assert.ok(hand.length > 20 && box.length && gap < (kind === 9 ? .06 : .03), `${n}번의 손에서 ${kind}까지 ${(gap * 100).toFixed(0)} cm`);
      const mid = hand.reduce((sum, { y }) => sum + y, 0) / hand.length, ys = box.map(({ y }) => y);
      assert.ok(mid > Math.min(...ys) - .03 && mid < Math.max(...ys) + .03, `${n}번의 손이 ${kind}보다 높거나 낮아요`);
    }
  }
});

test('다가갈수록 환호가 커지고, 지나가면 사그라들고, 결승선을 넘으면 모두 소리친다', () => {
  const course = new Course(1234), stage = buildStage(course.road, course.forest), one = { ...stage, crowds: [stage.crowds.find((c) => c.s > 200 && c.s < SPRINT - 200)!] }, { s } = one.crowds[0];
  const hear = (at: number, v = 25) => hearFans(one, placeAt(course, at, 0, v, 'sprint'));
  assert.deepEqual(hear(s - 140), { size: 0, thrill: 0, pan: 0 });
  assert.ok(hear(s - 60).thrill < hear(s - 25).thrill && hear(s - 25).thrill < hear(s - 5).thrill);
  assert.ok(hear(s + 60).thrill === 0 && hear(s + 20).thrill < hear(s).thrill);
  assert.equal(hear(s, 0).thrill, 0);
  assert.equal(Math.sign(hear(s).pan), Math.sign(one.crowds[0].people[0].lat));
  const home = placeAt(course, SPRINT + 5, 0, 20, 'sprint');
  home.outcome = { kind: 'finish' };
  assert.equal(hearFans(one, home).thrill, 1);
});

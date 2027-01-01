import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { Course } from '../src/sim/drive.ts';
import { Tape } from '../src/sim/tape.ts';
import { Finder } from '../src/ui/finder.ts';
import { MOMENTS, momentAt } from '../src/view/exposure.ts';
import { FAR, Orbit } from '../src/view/orbit.ts';
import { canSee } from '../src/view/shots.ts';
import { placeAt } from './place.ts';

const COAST = { steer: 0, throttle: 0, brake: 0 }, STILL = { x: 0, y: 0 };
const course = new Course(261231), body = (drive: ReturnType<typeof placeAt>) => drive.height(drive.car.x, drive.car.z);

test('사진을 찍는 카메라는 어디로 돌려도 땅과 터널 벽에 묻히지 않는다', () => {
  let inTunnel = 0;
  for (const seed of [261231, 4242, 1234]) {
    const course = new Course(seed);
    for (let s = 200; s < 2400; s += 110) {
      const drive = placeAt(course, s, 0, 15, 'sprint'), orbit = new Orbit(drive), y = body(drive);
      for (const times of [0.1, 2, 9]) {
        orbit.move(times);
        for (let i = 0; i < 24; i++) {
          orbit.swing(Math.PI / 12, i % 2 ? -3 : 0.3);
          const { at } = orbit.place(drive, y, 16 / 9), here = drive.road.locate(at.x, at.z, drive.spot.index);
          assert.ok(at.y - drive.height(at.x, at.z) > 0.25, `${seed} ${s} m: 땅에서 ${(at.y - drive.height(at.x, at.z)).toFixed(2)} m`);
          if (drive.road.at(here.s).tunnel && drive.road.at(drive.spot.s).tunnel === 1 && orbit.far < 9) { inTunnel++; assert.ok(Math.abs(here.lat) < 3.8, `${seed} ${s} m: 벽 쪽으로 ${here.lat.toFixed(2)} m`); }
        }
      }
    }
  }
  assert.ok(inTunnel > 50, `터널에서 잰 것이 ${inTunnel}번뿐이에요`);
});

test('처음에는 비탈에 가리지 않는 쪽에서 차가 다 담기게 본다', () => {
  let seen = 0, all = 0;
  for (let s = 200; s < 2400; s += 90) {
    const drive = placeAt(course, s, 0, 15, 'sprint'), orbit = new Orbit(drive), { car } = drive, y = body(drive), { at } = orbit.place(drive, y, 1);
    all++; seen += Number(canSee(drive, at));
    for (const aspect of [16 / 9, 393 / 740]) {
      const { at, to, tan } = orbit.place(drive, y, aspect), camera = new THREE.PerspectiveCamera(Math.atan(tan) * 360 / Math.PI, aspect, 0.06, 700);
      camera.position.copy(at); camera.lookAt(to); camera.updateMatrixWorld();
      for (const ahead of [-2, 2]) for (const right of [-0.9, 0.9]) for (const up of [0.1, 1.4]) {
        const p = new THREE.Vector3(car.x + Math.sin(car.psi) * ahead + Math.cos(car.psi) * right, y + up, car.z - Math.cos(car.psi) * ahead + Math.sin(car.psi) * right).project(camera);
        assert.ok(Math.abs(p.x) < 1 && Math.abs(p.y) < 1, `${s} m, 화면비 ${aspect.toFixed(2)}: (${p.x.toFixed(2)}, ${p.y.toFixed(2)})`);
      }
    }
  }
  assert.ok(seen > all * 0.9, `${all}곳 가운데 ${seen}곳에서만 보여요`);
});

/** 손잡이 넷과 끄는 자리가 있는 화면 */
function open() {
  const heard = new Map<string, (e: object) => void>();
  const aim = { addEventListener: (type: string, listener: (e: object) => void) => { heard.set(type, listener); }, setPointerCapture() {} };
  const [time, ...dials] = ['at', 'far', 'lens', 'open'].map((name) => { const output = { value: '' }; return { name, output, max: '', valueAsNumber: 0, ariaValueText: '', oninput: () => {}, style: { setProperty() {} }, parentElement: { hidden: false, querySelector: () => output } }; });
  const finder = new Finder({ querySelectorAll: () => [time, ...dials], querySelector: () => aim } as unknown as HTMLElement);
  const drive = placeAt(course, 600, 0, 15, 'sprint'), orbit = new Orbit(drive);
  finder.hold(orbit);
  /** 카메라가 선 쪽(rad, 시계 방향)과 높이(m) */
  const stand = () => { const { at } = orbit.place(drive, body(drive), 1); return { way: Math.atan2(at.x - drive.car.x, -(at.z - drive.car.z)), up: at.y - body(drive) }; };
  const touch = (type: string, pointerId: number, clientX: number, clientY: number) => heard.get(type)!({ pointerId, clientX, clientY });
  return { finder, orbit, stand, touch, heard, time, dials };
}
const turned = (from: number, to: number) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

test('끄는 쪽으로 차가 따라 돌고, 두 손가락을 벌리면 다가간다', () => {
  const { orbit, stand, touch } = open(), from = stand();
  touch('pointerdown', 1, 100, 100); touch('pointermove', 1, 160, 130);
  // 카메라가 시계 방향으로 가면 차는 오른쪽으로 도는 것처럼 보여요.
  assert.ok(turned(from.way, stand().way) > 0.2 && stand().up > from.up);
  const { way } = stand(), { far } = orbit;
  touch('pointerdown', 2, 260, 130); touch('pointermove', 2, 360, 130);
  assert.ok(Math.abs(orbit.far - far / 2) < 0.01, `${far} → ${orbit.far}`);
  assert.ok(Math.abs(turned(way, stand().way)) < 1e-6, '두 손가락으로는 돌지 않아요');
  touch('lostpointercapture', 2, 0, 0); touch('pointermove', 1, 100, 130);
  assert.ok(turned(way, stand().way) < -0.2);
});

test('오른쪽 키와 스틱은 카메라를 오른쪽으로, 위쪽은 위로 옮기고, 방아쇠는 다가간다', () => {
  const { finder, orbit, stand } = open(), from = stand();
  finder.update(0.3, { ...COAST, steer: 1, throttle: 1 }, STILL, false);
  const keys = stand();
  assert.ok(turned(from.way, keys.way) < -0.2 && keys.up > from.up);
  const { far } = orbit;
  // 패드의 오른쪽 스틱은 오른쪽으로 밀면 glance.x가 음수예요(input.ts). 핸들 스틱은 손잡이를 고르는 데 써서 돌지 않아요.
  finder.update(0.3, { steer: 1, throttle: 1, brake: 0 }, { x: -1.25, y: 0.5 }, true);
  assert.ok(turned(keys.way, stand().way) < -0.3 && stand().up > keys.up && orbit.far < far);
});

test('손잡이는 사진기의 눈금을 고르고 지금 값을 읽어 준다', () => {
  const { finder, orbit, dials: [far, lens, shutter], heard } = open();
  assert.deepEqual([far, lens, shutter].map(({ output }) => output.value), ['7.5 m', '35 mm', '1/60초']);
  lens.valueAsNumber = 6; lens.oninput(); shutter.valueAsNumber = 0; shutter.oninput();
  assert.deepEqual([orbit.lens, orbit.open, lens.ariaValueText, shutter.output.value], [85, 1 / 500, '85 mm', '1/500초']);
  for (let i = 0; i < 90; i++) heard.get('wheel')!({ deltaY: 120, preventDefault() {} });
  assert.deepEqual([orbit.far, far.valueAsNumber, far.output.value], [FAR.most, Number(far.max), '25 m']);
  finder.hold(null);
  lens.valueAsNumber = 0; lens.oninput();
  assert.equal(orbit.lens, 85, '닫은 뒤에는 움직이지 않아요');
});

test('지난 장면을 찍을 때는 한순간을 고를 수 있고, 달리다 멈췄을 때는 그 손잡이가 없다', () => {
  const { finder, orbit, time } = open();
  assert.equal(time.parentElement.hidden, true);
  const tape = new Tape(), drive = placeAt(course, 600, 0, 15, 'sprint');
  for (let i = 0; i < 240; i++) { drive.car.z -= 15 / 60; tape.record(drive, 1 / 60); }
  const reel = { tape, at: 1.5 };
  finder.hold(orbit, reel);
  assert.deepEqual([time.parentElement.hidden, time.valueAsNumber, time.ariaValueText], [false, 1.5, `${(tape.length - 1.5).toFixed(1)}초 전`]);
  time.valueAsNumber = Number(time.max); time.oninput();
  assert.ok(Math.abs(reel.at - tape.length) < 0.06 && time.output.value === '끝', `${reel.at} ${time.output.value}`);
  finder.hold(null);
  time.valueAsNumber = 0; time.oninput();
  assert.ok(reel.at > 3, '닫은 뒤에는 움직이지 않아요');
});

test('사진 한 장은 셔터가 열린 동안을 고르게 나눠 담고, 겹치는 도중에도 한쪽으로 쏠리지 않는다', () => {
  const parts = Array.from({ length: MOMENTS }, (_, part) => momentAt(part));
  const sorted = [...parts].sort((a, b) => a - b);
  for (const [i, at] of sorted.entries()) assert.ok(Math.abs(at - ((i + 0.5) / MOMENTS - 0.5)) < 1e-9, `${i}번째 ${at}`);
  let sum = 0;
  for (const [i, at] of parts.entries()) { sum += at; if (i >= 5) assert.ok(Math.abs(sum / (i + 1)) < 0.12, `${i + 1}장까지의 가운데 ${(sum / (i + 1)).toFixed(3)}`); }
});

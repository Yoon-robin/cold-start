import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { CAR } from '../src/sim/car.ts';
import { addMark, findMark, findPull, findSteer, TRACE_STEP } from '../src/sim/trace.ts';
import { Course } from '../src/sim/drive.ts';
import { Road } from '../src/sim/road.ts';
import { crush } from '../src/view/crush.ts';
import { buildBerm, buildShell, buildOwnShell, buildDriver, buildHeadlamps, buildPlates, buildShade, buildWheel, buildTails, poseWheel, repaint, MY_NUMBER, SLOTS, HALF_TRACK } from '../src/view/rally.ts';
import { placeBerms } from '../src/view/own.ts';
import { placeAt } from './place.ts';

const shell = buildShell();

test('휠 살 열다섯 개 사이로 안쪽의 디스크와 캘리퍼가 보인다', () => {
  const wheel = new THREE.Mesh(buildWheel());
  const depth = (angle: number) => {
    const from = new THREE.Vector3(1, .12 * Math.cos(angle), .12 * Math.sin(angle));
    return new THREE.Raycaster(from, new THREE.Vector3(-1, 0, 0)).intersectObject(wheel)[0].point.x;
  };
  assert.equal(SLOTS, 15);
  const gaps = [];
  for (let i = 0; i < SLOTS; i++) {
    const spoke = depth(2 * Math.PI * i / SLOTS), gap = depth(2 * Math.PI * (i + .5) / SLOTS);
    assert.ok(spoke - gap > .035);
    gaps.push(gap);
  }
  assert.ok(Math.max(...gaps) - Math.min(...gaps) > .02);
});

test('보조등 네 개의 광축은 모두 다르고 정면에서 2~5도 벗어난다', () => {
  const lamps = new THREE.Mesh(buildHeadlamps()), forward = new THREE.Vector3(0, 0, -1);
  const axes = [-.285, -.095, .095, .285].map(x => {
    const hit = new THREE.Raycaster(new THREE.Vector3(x, .78, -3), forward.clone().negate()).intersectObject(lamps)[0];
    const axis = hit.face!.normal;
    const angle = THREE.MathUtils.radToDeg(axis.angleTo(forward));
    assert.ok(angle >= 2 && angle <= 5, String(angle));
    return axis.x.toFixed(3);
  });
  assert.equal(new Set(axes).size, 4);
});

test('보조등마다 아래에서부터 낀 눈의 높이가 달라, 네 등의 빛이 똑같이 보이지 않는다', () => {
  const lamps = buildHeadlamps(), at = lamps.attributes.position, color = lamps.attributes.color;
  const covered = [-.285, -.095, .095, .285].map((x) => {
    const light = [0, 0], count = [0, 0];
    for (let i = 0; i < at.count; i++) {
      const up = at.getY(i) - .78, r = Math.hypot(at.getX(i) - x, up);
      // 광원을 빼고 반사판 바깥쪽만 봐요.
      if (r < .04 || r > .075) continue;
      light[Number(up < 0)] += color.getY(i); count[Number(up < 0)]++;
    }
    return light[1] / count[1] / (light[0] / count[0]);
  });
  assert.ok(Math.min(...covered) < .5 && Math.max(...covered) > .8, covered.join(' '));
  const sorted = covered.toSorted((a, b) => a - b);
  for (let i = 1; i < 4; i++) assert.ok(sorted[i] - sorted[i - 1] > .04, covered.join(' '));
});

test('네 바퀴 바로 밑은 문턱보다 어둡다', () => {
  const shade = new THREE.Mesh(buildShade());
  const darkness = (x: number, z: number) => {
    const ray = new THREE.Raycaster(new THREE.Vector3(x, 1, z), new THREE.Vector3(0, -1, 0));
    const { face, barycoord } = ray.intersectObject(shade)[0], c = shade.geometry.attributes.color;
    return barycoord!.dot(new THREE.Vector3(c.getW(face!.a), c.getW(face!.b), c.getW(face!.c)));
  };
  for (const x of [-HALF_TRACK, HALF_TRACK]) {
    const sill = darkness(x, 0);
    assert.ok(sill > .82);
    for (const z of [-CAR.front, CAR.rear]) assert.ok(darkness(x, z) > sill + .06);
  }
});

/** from에서 dir로 쏜 선이 side 면에 처음 닿는 거리(m). 안 닿으면 Infinity */
function reach(side: THREE.Side, from: THREE.Vector3, dir: THREE.Vector3): number {
  return new THREE.Raycaster(from, dir).intersectObject(new THREE.Mesh(shell, new THREE.MeshBasicMaterial({ side })))[0]?.distance ?? Infinity;
}

test('옆판은 허리에서 칼로 접히지 않고 굽어서, 법선이 2 cm 사이에 크게 꺾이지 않는다', () => {
  for (const [name, geometry] of [['내 차', buildOwnShell().body], ['앞차', shell]] as const) {
    const side = new THREE.Mesh(geometry), { normal } = geometry.attributes, inward = new THREE.Vector3(1, 0, 0);
    for (const z of [-.5, -.2, .6]) {
      const turns: THREE.Vector3[] = [];
      for (let y = .6; y < .84; y += .005) {
        const { face, barycoord } = new THREE.Raycaster(new THREE.Vector3(-2, y, z), inward).intersectObject(side)[0], n = new THREE.Vector3(), at = new THREE.Vector3();
        for (const [i, k] of (['a', 'b', 'c'] as const).entries()) n.addScaledVector(at.fromBufferAttribute(normal, face![k]), barycoord!.getComponent(i));
        turns.push(n.normalize());
      }
      const sharpest = Math.max(...turns.slice(4).map((n, i) => THREE.MathUtils.radToDeg(n.angleTo(turns[i]))));
      assert.ok(sharpest < 12, `${name} ${z}: ${sharpest.toFixed(1)}도`);
    }
  }
});

test('바퀴에 밀린 눈은 타이어 아래를 가릴 만큼 솟고, 바깥에서는 길에 녹아든다', () => {
  const geometry = buildBerm(), berm = new THREE.Mesh(geometry), { position, color } = geometry.attributes, down = new THREE.Vector3(0, -1, 0);
  const rise = (x: number, z: number) => new THREE.Raycaster(new THREE.Vector3(x, 1, z), down).intersectObject(berm)[0]?.point.y ?? 0;
  for (const side of [-1, 1]) for (const z of [-.08, 0, .08]) {
    // 타이어의 바깥 면은 굴대에서 10 cm 밖이에요.
    const top = Math.max(...[.11, .12, .13, .14, .15].map((x) => rise(side * x, z)));
    assert.ok(top > .035 && top < .1, `${side} ${z}: ${top}`);
  }
  for (let i = 0; i < position.count; i++) if (Math.hypot(position.getX(i) / .32, position.getZ(i) / .6) > .999) assert.equal(color.getW(i), 0);
});

test('멈춰 선 바퀴에는 밀린 눈이 붙고, 마른 터널 안에서는 안 붙는다', () => {
  const course = new Course(1234);
  course.road.extend(1000);
  const tunnel = course.road.notes.find((n) => n.kind === 'tunnel')!;
  const sizeAt = (s: number) => {
    const drive = placeAt(course, s, 0, 0), car = new THREE.Object3D(), berms = new THREE.InstancedMesh(buildBerm(), undefined, 4), found = new THREE.Matrix4();
    car.position.set(drive.car.x, drive.height(drive.car.x, drive.car.z), drive.car.z);
    car.updateMatrixWorld();
    placeBerms(car, berms, drive);
    return Math.max(...[0, 1, 2, 3].map((i) => (berms.getMatrixAt(i, found), found.getMaxScaleOnAxis())));
  };
  assert.ok(sizeAt(300) > .9);
  assert.equal(sizeAt(tunnel.s + 60), 0);
});

test('앞차는 뒤에서도 옆에서도 속이 비쳐 보이지 않는다', () => {
  let hits = 0, holes = 0;
  const look = (from: THREE.Vector3, dir: THREE.Vector3) => {
    const any = reach(THREE.DoubleSide, from, dir);
    if (any === Infinity) return;
    hits++;
    // 화면에는 나를 보는 면만 그려져요. 그 면이 훨씬 뒤에 있으면 구멍이에요.
    if (reach(THREE.FrontSide, from, dir) > any + 0.1) holes++;
  };
  for (let y = 0.3; y < 1.4; y += 0.05) {
    for (let x = -0.8; x <= 0.8; x += 0.08) look(new THREE.Vector3(x, y, 9), new THREE.Vector3(0, 0, -1));
    for (let z = -2; z <= 2; z += 0.2) for (const side of [-1, 1]) look(new THREE.Vector3(side * 9, y, z), new THREE.Vector3(-side, 0, 0));
  }
  assert.ok(hits > 1000 && holes / hits < 0.01, `${holes}/${hits}`);
});

test('랠리카는 길이 4.10 m로 충돌 범위 안에 있고, 등은 차체보다 뒤에 보인다', () => {
  shell.computeBoundingBox();
  const { min, max } = shell.boundingBox!;
  assert.ok(max.z <= CAR.halfLength && min.z >= -CAR.halfLength);
  assert.ok(Math.abs(max.z - min.z - 4.10) < .02);
  assert.ok(Math.abs(max.y - 1.5) < .025);
  assert.ok(max.x > CAR.halfWidth && max.x < CAR.halfWidth + 0.2);
  const at = buildTails().getAttribute('position');
  for (let i = 0; i < at.count; i += 11) assert.ok(reach(THREE.FrontSide, new THREE.Vector3(at.getX(i), at.getY(i), 9), new THREE.Vector3(0, 0, -1)) > 9 - at.getZ(i));
});

test('해치백이라 지붕이 뒷바퀴를 지나서 끝난다', () => {
  const height = (z: number) => 5 - reach(THREE.FrontSide, new THREE.Vector3(0, 5, z), new THREE.Vector3(0, -1, 0));
  assert.ok(height(CAR.rear + .1) > 1.28, String(height(CAR.rear + .1)));
});

test('뒤에서 보면 범퍼 아래로 흙받이와 까만 밑바닥이 보인다', () => {
  for (const car of [shell, buildOwnShell().body]) {
    const mesh = new THREE.Mesh(car), color = car.getAttribute('color');
    // 범퍼가 땅에 붙으면 타이어를 가려서, 눈 위에 배를 깔고 떠 가는 것처럼 보여요.
    for (const x of [-.82, -.4, .25, .4, .82]) {
      const hit = new THREE.Raycaster(new THREE.Vector3(x, .25, 5), new THREE.Vector3(0, 0, -1)).intersectObject(mesh)[0];
      const light = hit ? color.getY(hit.face!.a) : 0;
      assert.ok(light < .02 && (!hit || hit.point.z < 1.95), `${x} m 옆에 ${hit?.point.z.toFixed(2)}, 밝기 ${light.toFixed(3)}`);
    }
  }
});

test('차 밑 그늘은 범퍼와 문턱까지 짙고, 차에서 반 미터 떨어지면 옅고, 판의 끝에서 사라진다', () => {
  const at = buildShade().getAttribute('position'), color = buildShade().getAttribute('color');
  for (let i = 0; i < at.count; i++) {
    const x = Math.abs(at.getX(i)), z = Math.abs(at.getZ(i)), away = Math.hypot(Math.max(0, x - .89), Math.max(0, z - 1.95)), dark = color.getW(i);
    if (x < .8 && z < 1.9) assert.ok(dark > .8, `${x}, ${z}: ${dark}`);
    else if (away > .5) assert.ok(dark < .35, `${x}, ${z}: ${dark}`);
    if (away > 1.45) assert.ok(dark < .01);
  }
});

test('앞차의 바퀴는 넷 다 앞으로 구르고, 앞바퀴만 꺾인다', () => {
  for (let i = 0; i < 4; i++) {
    const at = (steer: number, roll: number, x: number, y: number, z: number) => new THREE.Vector3(x, y, z).applyMatrix4(poseWheel(new THREE.Matrix4(), i, steer, roll));
    const hub = at(0, 0, 0, 0, 0), side = i % 2 ? 1 : -1;
    assert.ok(Math.abs(hub.x - side * .8325) < 1e-9);
    assert.ok(Math.abs(hub.y - CAR.wheelRadius) < 1e-9 && Math.abs(hub.z - (i < 2 ? -CAR.front : CAR.rear)) < 1e-9);
    assert.ok((at(0, 0, 0.1, 0, 0).x - hub.x) * side > 0.09, '덮개가 밖을 봐요');
    // 앞(-z)으로 구르면 맨 위의 점이 앞으로 가요.
    assert.ok(at(0, 0.3, 0, 0.3, 0).z < hub.z - 0.05);
    const nose = [0, 0.4].map((steer) => at(steer, 0, 0, 0, side < 0 ? 0.3 : -0.3));
    assert.ok(nose[0].z < hub.z && (i < 2 ? nose[1].x > hub.x + 0.1 : Math.abs(nose[1].x - hub.x) < 1e-9));
  }
});

test('앞차의 앞바퀴는 실제로 가는 쪽을 본다. 뒤가 흐르면 반대로 꺾인다', () => {
  assert.equal(findSteer(0, { speed: 15, side: 0 }, 0), 0);
  // 오른쪽 굽이를 그냥 돌면 오른쪽으로, 머리를 0.3 rad 안쪽으로 넣고 흐르면 왼쪽으로 꺾어요.
  assert.ok(findSteer(0, { speed: 12, side: 0 }, 0.5) > 0.03);
  assert.ok(findSteer(0.3, { speed: 12, side: 0 }, 0.5) < -0.2);
  assert.ok(Math.abs(findSteer(2, { speed: 12, side: 0 }, 0)) <= 0.6);
  // 자취에서 읽은 옆 빠르기: 머리를 돌린 채 그쪽으로 곧게 가면 바퀴도 곧아요.
  const road = new Road(1234), trace: number[] = [];
  for (let i = 0; i < 9; i++) addMark(trace, road, { s: 100 + i * 3, lat: i * 0.3, index: 0 }, road.at(100 + i * 3).psi + Math.atan2(0.3, 3));
  const time = TRACE_STEP * 4, pace = findPull(trace, time);
  assert.ok(Math.abs(pace.side - 1.2) < 0.05);
  assert.ok(Math.abs(findSteer(findMark(trace, time)!.turn, pace, 0)) < 0.02);
});

test('정면으로 박으면 부딪힌 쪽 앞이 밀려 들어오고, 앞유리부터 뒤는 그대로다', () => {
  const before = shell.getAttribute('position');
  const nose = (g: THREE.BufferGeometry, side: number) => {
    const p = g.getAttribute('position');
    let most = 0;
    for (let i = 0; i < p.count; i++) if (Math.sign(before.getX(i)) === side && Math.abs(before.getX(i)) > 0.4 && before.getZ(i) < -1.9) most = Math.max(most, p.getZ(i) - before.getZ(i));
    return most;
  };
  const ram = (deep: number) => crush(shell, { dents: [{ x: 0.5, z: -2, nx: 0, nz: 1, deep }], rubs: [0, 0] });
  const hurt = ram(0.42), after = hurt.getAttribute('position');
  assert.ok(nose(hurt, 1) > 0.3 && nose(hurt, 1) > nose(hurt, -1) * 1.5, `${nose(hurt, 1).toFixed(2)}, ${nose(hurt, -1).toFixed(2)}`);
  assert.ok(nose(ram(0.21), 1) < nose(hurt, 1) * 0.6);
  for (let i = 0; i < before.count; i++) {
    if (before.getZ(i) > -0.79) assert.ok(after.getX(i) === before.getX(i) && after.getY(i) === before.getY(i) && after.getZ(i) === before.getZ(i));
    else assert.ok(after.getZ(i) < -0.6, '앞유리까지 밀려 들어왔어요');
  }
});

test('내 차와 앞차는 바퀴 넷과 그늘을 넣어도 삼각형 예산 안이다', () => {
  const count = (g: THREE.BufferGeometry) => g.index!.count / 3;
  const { body, cabin, glass, parts } = buildOwnShell();
  body.computeBoundingBox();
  const at = body.getAttribute('position');
  let arch = 0;
  for (let i = 0; i < at.count; i++) if (at.getY(i) > .33 && at.getY(i) < .74) arch = Math.max(arch, Math.abs(at.getX(i)));
  assert.ok(Math.abs(arch * 2 - 1.875) < .005, String(arch));
  const common = count(buildTails()) + count(buildHeadlamps()) + count(buildShade());
  const wheel = count(buildWheel());
  assert.ok(wheel <= 2200);
  const own = count(body) + count(cabin) + count(glass) + Object.values(parts).reduce((sum, part) => sum + count(part), 0) + count(buildDriver()) + common + count(buildPlates(MY_NUMBER)) + 4 * wheel;
  const other = count(shell) + common + count(buildPlates('8888')) + 4 * count(buildWheel(true));
  assert.ok(own <= 34000 && other <= 14000, [own, other].join(', '));
});

test('칠을 바꿔도 판 좌표와 유리, 탄소 섬유, 눈의 색은 남는다', () => {
  const fresh = repaint(shell, 0x803117);
  const { color, gloss, uv, uv1 } = shell.attributes;
  assert.equal(fresh.attributes.uv, uv);
  assert.equal(uv1.count, uv.count);
  let changed = 0;
  for (let i = 0; i < color.count; i++) {
    if (fresh.attributes.color.getX(i) !== color.getX(i)) {
      changed++;
      assert.equal(gloss.getX(i), 1);
    }
    assert.ok(uv1.getX(i) >= 0 && uv1.getX(i) <= 1 && uv1.getY(i) >= 0 && uv1.getY(i) <= 1);
  }
  assert.ok(changed > 100);
});

test('보닛 위 네 등과 양옆 전조등이 그릴이나 덮개에 가리지 않는다', () => {
  const { body, cabin, glass } = buildOwnShell();
  for (const part of [body, cabin, glass, shell, buildWheel()]) {
    const n = part.getAttribute('normal');
    for (let i = 0; i < n.count; i++) assert.ok(Math.abs(Math.hypot(n.getX(i), n.getY(i), n.getZ(i)) - 1) < 1e-5);
  }
  const nose = new THREE.Mesh(body), lamps = new THREE.Mesh(buildHeadlamps());
  const ray = new THREE.Raycaster();
  for (const [x, y] of [[-.63, .58], [.63, .58], ...[-.285, -.095, .095, .285].map(x => [x, .78])]) {
    ray.set(new THREE.Vector3(x, y, -4), new THREE.Vector3(0, 0, 1));
    assert.ok(ray.intersectObject(lamps)[0]?.distance < ray.intersectObject(nose)[0]?.distance);
  }
});

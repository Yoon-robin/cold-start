import * as THREE from 'three';
import type { Car } from '../sim/car.ts';
import { clamp, createRng, noise2, smoothstep } from '../sim/random.ts';
import { START, STEP, type Road } from '../sim/road.ts';
import { Batch, frame, iron, mound, sides, steel, V, type Frame } from './fixtures.ts';
import type { Lamp } from './roadside.ts';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { buildPlates, buildShell, HALF_TRACK, livery, repaint } from './rally.ts';
import { SHINE } from './snowfall.ts';
import { plaster, shopfront } from './summitPaint.ts';

/** 휴게소가 보이기 시작하는 거리(m)와 굴뚝 김의 덩이 수 */
const SEEN = 240, PUFFS = 18;
const shared = { vertexColors: true, side: THREE.DoubleSide };
const amber = new THREE.Color(1, .48, .17);
/** 휴게소 가운데에서 정상석까지(m) */
const STONE = 4.08;
/** 자리에 놓기 전의 빈 모양. 법선까지 있는 모양으로 셰이더를 미리 만들어야 처음 보이는 순간 멈칫하지 않아요. */
const plate: THREE.BufferGeometry = new THREE.PlaneGeometry();

/** 휴게소 옆에 먼저 들어와 있는 다른 선수의 차 */
function parkedCar() {
  const body = mergeGeometries([repaint(buildShell(), 0x5788a6), buildPlates('18')]);
  const { color, normal, gloss, position } = body.attributes;
  // 밤에도 유리와 도장이 구분되도록 창의 반사광을 법선에 따라 칠해요.
  for (let i = 0; i < color.count; i++) {
    const g = gloss.getX(i);
    const t = Math.max(.045, .14 + .22 * normal.getY(i) + .08 * normal.getZ(i));
    if (g >= 1 && g < 1.3) for (let j = 0; j < 3; j++) color.array[3 * i + j] *= .39 + .03 * j;
    const shine = g > 1.3 ? .008 + .037 * Math.sin(position.getY(i) * 11 + position.getZ(i) * .34) ** 8 : 0;
    for (let j = 0; j < 3; j++) color.array[3 * i + j] = color.array[3 * i + j] * t + shine * (1 - j * .29);
  }
  return new THREE.Mesh(body, new THREE.MeshBasicMaterial({ vertexColors: true, map: livery() }));
}

function build(side: number, ground: (x: number) => number) {
  const shade = new Batch(), wall = new Batch(), lit = new Batch(), bulb = new Batch();
  const glow = new Batch(), snow = new Batch(), rand = createRng(412);
  const floor = Math.max(ground(-8), ground(8)) + .16;
  const front: Frame = (x, y, z = 0) => new V(x, floor + y, 1 + z);
  const end: Frame = (x, y, z = 0) => new V(side * (8.4 + z), floor + y, -2.6 - side * x);
  const white = 0xffffff, trim = 0x43392e, stucco = 0x875b39;
  function panel(f: Frame, x: number, y: number, z: number, w: number, h: number,
    u: number, v: number, a: number, b: number, light = 1, color = white, batch = lit) {
    const i = batch.size;
    for (const dx of sides) for (const dy of sides) {
      batch.vertex(f(x + dx * w / 2, y + dy * h / 2, z), color,
        (u + a / 2 + dx * (a / 2 - 2)) / 1024, 1 - (v + b / 2 - dy * (b / 2 - 2)) / 448, light);
    }
    batch.join(i, i + 2, i + 3, i + 1);
  }
  function halo(f: Frame, x: number, y: number, z: number, w: number, h: number, power: number, color = 0xffa455) {
    panel(f, x, y, z, w, h, 640, 312, 128, 136, power, color, glow);
  }
  const yard: Frame = (x, z, y = 0) => new V(x, ground(x) + y, z);
  // 처마 아래로 말리는 눈에 간판의 반사광을 구워 넣어요. 가장자리는 더 촘촘히 나눠요.
  function cap(f: Frame, x: number, y: number, z: number, w: number, h: number, depth: number, tint = 0x8797b0) {
    const nx = 4 + Math.ceil(w * 3.4), nz = 4 + Math.ceil(depth * 1.6);
    const color = new THREE.Color(), warm = new THREE.Color(0xdfa96c);
    for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) {
      const u = -Math.cos(Math.PI * i / nx), v = -Math.cos(Math.PI * j / nz);
      const a = u * w / 2, b = v * depth / 2;
      const n = noise2(a * 1.6, b * 1.6, 47), lump = n * .16 + noise2(a * 4, b * 4, 7) * .083;
      const edge = Math.min(1, (1 - Math.abs(u)) * w / h, (1 - Math.abs(v)) * depth / h);
      const rise = Math.sqrt(edge * (2 - edge));
      const p = f(x + a + u * h * (lump - .3 * v ** 8), y + h * (rise * .95 + lump - .06), z + b + v * h * lump);
      const k = snow.size;
      const pool = w > 15 ? smoothstep(.76, 1, v) * (.11 + .48 * smoothstep(4.4, 6.4, Math.abs(a))) : 0;
      snow.vertex(p, color.setHex(tint).lerp(warm, pool).getHex(), 0, 0, (.23 + .37 * rise + lump) * (1 + .24 * Math.sin(a + b)));
      if (i && j) snow.join(k - nx - 2, k - 1, k, k - nx - 1);
    }
  }
  snow.box(front, 0x2c2522, 0, -.65, -3.12, 17, 1.3, 8.5);
  snow.box(front, 0x704627, 0, 1.72, -3.7, 16.6, 3.44, 6.98);
  snow.box(front, 0x43261a, 0, .31, -3.55, 16.83, .62, 7.18);
  cap((x, y, z = 0) => front(x, y - Math.hypot(z, .32) * .38, z - 3.6), 0, 5, 0, 19.18, .57, 10.15, 0x596b86);
  cap(front, side * 8.04, 0, -3.25, 1, .19, 8.8);
  for (const d of sides) {
    cap(front, d * 4.96, 0, 1.07, 7.2, .16, .42, 0x8c7969);
    const roof: Frame = (x, y, z = 0) => front(x, 5 + y - z * .38, -3.6 + d * z);
    wall.box(roof, 0x365358, 0, -.11, 2.46, 18.8, .22, 4.92);
    for (let i = 0; i < 59; i++) {
      const x = i * .32 - 9.27;
      if (d > 0 && rand() < .7) snow.rod(roof(x, .1, 4.99), roof(x, -.12 - rand() ** 2 * .54, 5), .018 + rand() * .027, 0xb59f81, 5, .002);
    }
    const gable: Frame = (x, y, z = 0) => new V(d * (8.4 + z), floor + y, -2.6 - d * x);
    snow.quad(gable(-3.6, 3), gable(3.6, 3), gable(0, 4.98), gable(0, 4.98), 0x674631);
    for (const e of sides) {
      wall.rod(gable(0, 4.92, 1), gable(e * 4.95, 3.04, 1), .138, 0x713423, 6);
      wall.box(front, trim, d * 8.46, 1.54, e * 3.6 - 3.6, .16, 3.1, .15);
    }
    for (let i = 0; i < 4; i++) wall.box(front, 0x5d3928, d * (2.1 + i * 2.1), 3.12, .62, .09, .18, i < 2 ? 2.04 : 1.18);
  }
  function window(f: Frame, x: number, w: number, variant: number) {
    panel(f, x, 1.52, -.075, w, 1.84, 128 + variant * 384, 112, 384, 192, variant ? .82 : .96);
    wall.box(f, steel, x, .58, .07, w + .15, .09, .34);
    for (const y of [.65, 1.04, 2.04, 2.43]) wall.box(f, trim, x, y, .063, w, .047, .078);
    for (let i = 0; i <= 4; i++) {
      const j = x + w * (i / 4 - .5);
      wall.box(f, trim, j, 1.53, .035, .055, 1.87, .16);
      wall.box(f, steel, j, 1.53, .12, .016, 1.86, .012);
    }
    halo(f, x, 1.65, .15, w * 1.6, 4.6, .072);
    for (let j = 0; j < 5; j++) {
      const y = .012 + .11 * j;
      for (let i = 0; i < 10; i++) {
        const a = x + (i - 5 + j % 2 * .5) * w / 10;
        const b = Math.min(x + w / 2, a + w / 10) - .009;
        snow.quad(f(a, y, .048), f(b, y, .048), f(b, y + .102, .048), f(a, y + .102, .048), (i + j * 3) % 7 < 3 ? 0x562f20 : 0x4b291e);
      }
    }
  }
  for (const d of sides) {
    window(front, 3 * d, 4.02, Number(d === side));
    window(front, 6.75 * d, 2.94, Number(d !== side));
    window(end, 1.61 * d, 2.99, Number(d < 0));
    for (const x of [.86, 5.14, 8.3]) snow.box(front, stucco, x * d, 1.57, -.06, .24, 3.14, .36);
    wall.box(front, trim, 5.14 * d, 1.48, 1, .13, 3.02, .13);
    wall.box(front, steel, 5.14 * d, .21, 1, .22, .42, .22);
    for (const z of [-.01, .58]) {
      bulb.box(front, 0xffd692, 3 * d, 2.85, z, 2.3, .06, .08);
      halo(front, 3 * d, 2.84, z + .05, 5.5, 1.9, .42);
    }
    halo(yard, 4 * d, 2.65, .075, 10, 9, .47);
  }
  // 자판기는 점포의 바닥 높이에 맞춰 처마 아래에 둬요.
  for (const d of sides) {
    const x = side * 6.89 + d * .53;
    wall.box(front, iron, x, .08, .55, .95, .16, .6);
    snow.box(front, d === side ? 0x87291c : 0x756759, x, .99, .54, 1.01, 1.79, .82);
    cap(front, x, 1.88, .56, 1.08, .125, .93, 0xc2a47c);
    wall.box(front, trim, x, 1.35, .956, .94, .92, .04);
    panel(front, x, 1.35, .98, .87, .86, d < 0 ? 384 : 512, 312, 128, 136, .79);
    wall.box(front, iron, x + .31, .7, .97, .21, .35, .05);
    wall.box(front, 0x181511, x, .32, .96, .72, .18, .035);
    wall.box(front, steel, x, .41, .99, .72, .03, .08);
    bulb.box(front, 0x70ed96, x + .3, .79, 1, .11, .04, .02);
    halo(front, x, 1.3, 1.04, 2.8, 2.9, .042, 0xd9faff);
    halo(yard, x, 2.63, .065, 2.4, 3.3, .25, 0x99dbff);
  }
  wall.box(front, trim, 0, 1.17, -.06, 1.71, 2.34, .16);
  panel(front, 0, 1.22, .023, 1.53, 2.04, 542, 112, 160, 192, .82);
  for (const x of [-.73, 0, .73]) wall.box(front, steel, x, 1.14, .055, .058, 2.23, .065);
  wall.box(front, steel, 0, .86, .06, 1.55, .12, .06);
  wall.box(front, steel, -.14, 1.13, .13, .043, .46, .053);
  for (let i = 0; i < 4; i++) {
    snow.box(front, 0x46362c, 0, -.74 - i * .16, 1.29 + i * .32, 2.65, 1.4, .33);
    snow.box(front, 0x846a50, 0, -.05 - i * .16, 1.45 + i * .32, 2.65, .024, .045);
  }
  panel(front, .36, 1.53, .1, .53, .25, 768, 312, 128, 136);
  function fascia(f: Frame, y: number, z: number, w: number, h: number) {
    wall.box(f, iron, 0, y, z, w + .13, h + .12, .22);
    cap(f, 0, y + h / 2 + .05, z, w + .25, .18, .38, 0xa1ada4);
    panel(f, 0, y, z + .115, w, h, 128, 0, 768, 104, 1.22);
  }
  fascia(front, 3.16, 1.72, 9.55, 1.1);
  fascia(end, 3.13, .26, 5.92, .89);
  for (let i = 0; i < 6; i++) {
    const x = (i - 2.5) * .3;
    snow.box(front, i % 2 ? 0x8c2716 : 0x762418, x, 2.09, .61, .289, .56 + rand() * .06, .028);
  }
  wall.rod(front(-1, 2.4, .61), front(1, 2.4, .61), .035, steel);
  panel(front, -side * 6.75, 1.64, .18, 2.35, 1.16, 128, 312, 256, 136, .56);
  wall.box(front, iron, -side * 6.75, 2.24, .18, 2.48, .041, .044);
  for (const d of sides) {
    const x = d * 6.84;
    wall.box(front, trim, x, 2.91, 1.3, 4.05, .34, .2);
    bulb.box(front, 0xffc27c, x, 2.74, 1.29, 3.84, .044, .16);
    halo(front, x, 2.73, 1.44, 5, 1.5, .37);
  }

  const sx = 14.7 * side, sy = ground(sx);
  const sign: Frame = (x, y, z = 0) => new V(sx + .38 * x + .925 * side * z, sy + y, 4.85 + .38 * z - .925 * side * x);
  wall.box(sign, iron, 0, 1.5, 0, .34, 3.4, .34);
  wall.box(sign, 0x615c51, 0, .13, 0, 1, .6, .85);
  wall.box(sign, 0x773428, 0, 5.73, 0, 2.28, 6.48, .43);
  for (const d of sides) {
    const face: Frame = (x, y, z = 0) => sign(x * d, y, z * d);
    panel(face, 0, 5.73, .22, 2.15, 6.34, 0, 0, 128, 448, .74);
    halo(face, 0, 5.73, .27, 6.4, 11, .028);
    wall.box(sign, steel, 1.14 * d, 5.73, 0, .03, 6.5, .44);
  }
  cap(sign, 0, 8.96, 0, 2.54, .38, .71, 0xb3b7c2);
  cap(sign, 0, .41, 0, 1.13, .17, .95);
  halo(yard, sx, 4.85, .058, 7, 6, .16);
  const rx = -side * STONE, ry = ground(rx) + .18;
  const stone: Frame = (x, y, z = 0) => new V(rx + .78 * x + side * .626 * z, ry + y, 5.68 + .78 * z - side * .626 * x);
  // 정상석의 앞면은 글씨를 새기려고 깎았고 그 뒤로는 자연석의 모서리를 남겨요.
  const outline = [[-.72, -.06], [-.83, .49], [-.79, 1.05], [-.7, 1.57], [-.42, 2.09],
    [-.16, 2.24], [.35, 2.15], [.53, 1.94], [.7, 1.37], [.73, 1.05], [.85, .63], [.81, .03]];
  // 같은 돌 무늬를 각 면에 감고 모서리에서 조도만 달라지게 해요.
  const n = outline.length * 3;
  function granite(p: THREE.Vector3, face: boolean, shade: number) {
    const u = face ? p.x * 71 : p.z * 69;
    lit.vertex(stone(p.x, p.y, p.z), white, (960 + u) / 1024, (face ? .98 : .48) - (2.23 - p.y) * .20, shade);
  }
  const start = lit.size;
  granite(new V(0, 1, .46), true, .78);
  let last = Array.from({ length: n }, (_, i) => {
    const j = Math.floor(i / 3);
    const [x, y] = outline[j], [a, b] = outline[(j + 1) % outline.length];
    const t = (i % 3) / 3;
    const p = new V(x + (a - x) * t + rand() * .08 - .04, y + (b - y) * t, .39 + rand() * .06);
    granite(p, true, .3 + rand() * .19);
    lit.triangle(start, start + i + 1, start + (i + 1) % n + 1);
    return p;
  });
  for (const z of [.26, -.08, -.45, -.69]) {
    const next = last.map(p => new V(p.x * (z < -.5 ? .72 : 1.06) + rand() * .14 - .07,
      p.y + rand() * .16 - .09, z - rand() * .14));
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n, k = lit.size;
      const shade = (.49 + z * .48) * (.34 + rand() * .56);
      for (const p of [last[i], next[i], next[j], last[j]]) granite(p, false, shade);
      lit.join(k, k + 1, k + 2, k + 3);
      if (z < -.5) {
        granite(new V(0, 1, -.78), false, .15);
        lit.triangle(k + 1, k + 2, k + 4);
      }
    }
    last = next;
  }
  cap((x, y, z) => stone(x, y - .54 * x * x - .085 * x, z), 0, 2.11, -.03, 1.42, .29, 1.19);
  mound(snow, stone, 0, -.17, 0, 1.39, .49, 1.1, 0x524b48);
  for (const d of sides) mound(snow, stone, d * .8, -.12, .51, .54, .32, .49, 0x655e57);
  wall.box(stone, iron, 0, .03, 1.02, .38, .54, .25);
  bulb.box(stone, 0xffefbb, 0, .3, 1.02, .33, .04, .2);
  halo(stone, 0, .34, 1.07, 1.7, 1.08, .125, 0xffde9c);
  halo(yard, rx, 6.4, .061, 5.2, 3.8, .43, 0xffdfa7);
  const cx = side * 11, angle = -.55 * side;
  const pose = new THREE.Matrix4().makeRotationZ((ground(cx + 1) - ground(cx - 1)) / 2)
    .multiply(new THREE.Matrix4().makeRotationY(angle)).setPosition(cx, ground(cx) - .045, 2.45);
  const car: Frame = (x, y, z = 0) => new V(x, y, z).applyMatrix4(pose);
  cap((x, y, z = 0) => car(x, y - .66 * Math.max(0, Math.abs(z - .3) - .61), z), 0, 1.408, .49, 1.23, .048, 1.32);
  cap((x, y, z = 0) => car(x, y + .14 * (z + 1.35), z), 0, .92, -1.43, 1.62, .17, 1.43);
  cap(car, 0, .971, 1.77, 1.44, .126, .47);
  const under: Frame = (x, z, y = 0) => car(x, y, z);
  panel(under, 0, 0, .072, 3.65, 7.8, 640, 312, 128, 136, 1, 0, shade);
  panel(under, 0, 0, .073, 1.98, 4.35, 689, 365, 30, 30, 1, 0, shade);
  for (const d of sides) {
    snow.box(car, 0x601814, d * .65, .79, 2.012, .31, .098, .021);
    for (const z of [-1.22, 1.36]) {
      const hub = car(.925 * d, .31, z);
      wall.rod(car(.737 * d, .31, z), hub, .31, 0x19191b, 16, .31, true);
      snow.disc(car(.929 * d, .31, z), hub, .19, 0x484747, 12);
      snow.disc(car(.932 * d, .31, z), hub, .12, 0x25262b, 12);
      snow.disc(car(.936 * d, .31, z), hub, .075, 0x49484a, 8);
      mound(snow, car, d * .88, .055, z, .23, .096, .48, 0x4a4643);
    }
    const bottle = (h: number) => yard(-side * 8.94, .51 + d * .24, h);
    snow.rod(bottle(-.14), bottle(.95), .19, 0x64605a, 10);
    snow.rod(bottle(.95), bottle(1.08), .19, 0x888178, 10, .09);
    snow.rod(bottle(1.08), bottle(1.21), .098, 0x524848, 9, .098, true);
    snow.rod(bottle(.67), bottle(.74), .195, 0x6b3020, 10);
    const rut: Frame = (x, z, y = 0) => car(d * HALF_TRACK + x + side * .17 * Math.max(0, z - 2.5) ** 2, y, z);
    for (let i = 0; i < 21; i++) panel(rut, 0, 1.6 + i * .16, .082, .32, .29, 647, 361, 114, 38, 1, 0, shade);
    const drift: Frame = (x, y, z = 0) => yard(x, z, y);
    const tint = new THREE.Color(), moon = new THREE.Color(0x373842);
    for (let i = 0; i < 18; i++) {
      const z = 3.1 + i * .29, x = .12 * side * (z - 3);
      mound(snow, drift, x + d * (.92 + .23 * rand()), .034, z, .21 + .27 * rand(), .1 + .135 * rand(), .46, tint.setHex(0x795b40).lerp(moon, smoothstep(3, 6.5, z)).getHex());
      if (i % 2) panel(yard, x + d * .115, z + d * .15, .064, .19, .39, 661, 337, 86, 86, 1, 0, shade);
    }
    for (let i = 0; i < 22; i++) {
      mound(snow, drift, d * (10 + rand() * 4), -.06, -1.6 - rand() * 3, .81 + rand(), .25 + rand() * .79, 1.45, i % 2 ? 0x303849 : 0x262c35);
    }
  }
  panel(yard, side * .3, 5.4, .04, 2, 5.8, 660, 351, 88, 58, 1, 0, shade);
  halo(yard, 0, 3.32, .086, 5.2, 6.8, .36);
  halo(yard, cx, 1, .064, 7, 8, .2);
  const vent = front(6.3 * side, 5.98, -1.6);
  const pipe = (y: number) => front(vent.x, y, -1.6);
  snow.rod(pipe(4), pipe(5.84), .145, 0x3f3e40, 10);
  for (const h of [4.95, 5.74]) snow.rod(pipe(h), pipe(h + .06), .17, 0x70645a, 10);
  wall.rod(pipe(5.92), vent, .28, steel, 10, .09);
  // 김은 마지막에 모아서 그 부분의 꼭짓점만 움직여요.
  for (let i = 0; i < PUFFS; i++) halo(front, vent.x, 6, -1.6, 1, 1, 0);
  return { shade, wall, lit, glow, bulb, snow, floor, pose, vent };
}

/** 기념사진: 차들이 설 자리와 방향, 카메라의 자리와 보는 곳, 세로 시야 절반의 탄젠트. near는 휴게소 앞 길의 표본 차례라, 차 밑의 길을 여기서부터 찾아요. */
export interface Portrait { readonly near: number; readonly cars: readonly { x: number; z: number; psi: number }[]; readonly at: THREE.Vector3; readonly to: THREE.Vector3; readonly tan: number }

/** 결승선 바로 너머 빈터에 불을 켠 산마루 휴게소. 자리가 없는 길에서는 비어 있어요. */
export class Summit {
  readonly group = new THREE.Group();
  private s = Infinity;
  /** 달려오는 차가 보는 방향(rad)과 휴게소가 있는 쪽 */
  private psi = 0;
  private side = 1;
  private vent = new V();
  private readonly empty: Lamp[] = [];
  private readonly lamps: Lamp[] = [];
  private readonly car = parkedCar();
  private readonly wall = new THREE.Mesh(plate, new THREE.MeshLambertMaterial({ ...shared, map: plaster() }));
  private readonly snow = new THREE.Mesh(plate, new THREE.MeshBasicMaterial({ ...shared, map: this.wall.material.map }));
  private readonly lit = new THREE.Mesh(plate, new THREE.MeshBasicMaterial({ ...shared, map: shopfront() }));
  private readonly bulb = new THREE.Mesh(plate, new THREE.MeshBasicMaterial({ ...shared, color: new THREE.Color(3, 2.8, 2.4) }));
  private readonly glow = new THREE.Mesh(plate, new THREE.MeshBasicMaterial({
    ...shared, ...SHINE, map: this.lit.material.map, transparent: true, depthWrite: false,
  }));

  private readonly shade = new THREE.Mesh(plate, new THREE.MeshBasicMaterial({
    ...shared, ...SHINE, blendDst: THREE.OneMinusSrcAlphaFactor, map: this.lit.material.map,
    transparent: true, opacity: .68, depthWrite: false, forceSinglePass: true,
  }));

  constructor() {
    this.glow.material.forceSinglePass = true;
    this.car.matrixAutoUpdate = false;
    this.group.add(this.shade, this.car, this.wall, this.lit, this.glow, this.bulb, this.snow);
  }

  /** 길이 바뀌면 그 길의 빈터에 옮겨 세워요. 원점은 빈터 가운데, +z는 늘 길 쪽이에요. side가 1이면 달려오는 차가 +x에서, -1이면 -x에서 와요. */
  place(road: Road): void {
    const { yard } = road;
    this.s = yard ? (yard.from + yard.to) / 2 : Infinity;
    this.lamps.length = 0;
    this.group.visible = false;
    if (!yard) return;
    const { side } = yard, p = road.at(this.s);
    Object.assign(this, { side, psi: p.psi });
    this.group.position.copy(frame(p, side * 15)(0, 0));
    this.group.rotation.y = -p.psi - side * Math.PI / 2;
    const ground = (x: number) => road.at(this.s - side * x).y - p.y - .08;
    const b = build(side, ground);
    for (const key of ['shade', 'wall', 'lit', 'glow', 'bulb', 'snow'] as const) {
      this[key].geometry.dispose();
      this[key].geometry = b[key].geometry(key === 'wall' || key === 'snow');
    }
    this.vent = b.vent;
    this.car.matrix.copy(b.pose);
    this.car.matrixWorldNeedsUpdate = true;
    this.group.updateMatrix();
    for (const d of sides) this.lamps.push({ at: new V(d * 4.3, b.floor + 2.6, 2.65).applyMatrix4(this.group.matrix), color: amber.clone(), power: 26, d: 0 });
  }

  /** 정상석 옆에 차를 세우고 길에서 휴게소를 보고 찍는 구도. 여럿이면 정상석 양옆으로 번갈아 서고, 먼저 닿은 차가 가운데예요. 자리가 없는 길이면 null이에요. */
  compose(count: number): Portrait | null {
    if (this.s === Infinity) return null;
    const spot = (x: number, y: number, z: number) => new V(-this.side * x, y, z).applyMatrix4(this.group.matrix);
    const park = (x: number, z: number, turn: number) => { const at = spot(x, 0, z); return { x: at.x, z: at.z, psi: this.psi - this.side * turn }; };
    const near = Math.round((this.s - START) / STEP);
    if (count === 1) return { near, cars: [park(-.4, 7.5, .42)], at: spot(4.2, 1.5, 13.9), to: spot(1.3, 1.45, 5), tan: .4 };
    const cars = Array.from({ length: count }, (_, i) => {
      const row = i >> 1, edge = i % 2 ? 1 : -1;
      return park(STONE + edge * (3 + 2.5 * row), 7 - .3 * row, Math.PI / 2 + edge * .3);
    });
    // 많이 설수록 물러나되 길을 벗어나지는 않아요. 길 건너에서는 나무가 가려요.
    const middle = STONE - (count % 2 ? 1.25 : count === 2 ? .8 : 0), wide = (4.1 + 1.1 * count) / 1.6, back = clamp(2 * wide, 7.4, 11.4);
    return { near, cars, at: spot(middle, 2.9, 7 + back), to: spot(middle, 1.35, 6), tan: wide / back };
  }

  private steam(now: number) {
    const { position, color } = this.glow.geometry.attributes;
    const { x, y, z } = this.vent, d = Math.sign(x);
    for (let i = 0; i < PUFFS; i++) {
      const t = (now * .26 + i / PUFFS) % 1, r = .29 + 1.67 * t;
      const a = .075 * (1 - t) ** 2 * smoothstep(0, .09, t);
      const drift = t * (t * 4 + .4 * Math.sin(18 * t + i));
      for (let j = 0; j < 4; j++) {
        const k = position.count - 4 * (i + 1) + j, u = j < 2 ? -r : r;
        position.setXYZ(k, x + u - d * drift, y + 2.3 * t + (j % 2 ? r : -r), z - d * u * (.3 + .37 * Math.sin(i)));
        color.setXYZ(k, a, a * .87, a * .79);
      }
    }
    position.needsUpdate = color.needsUpdate = true;
  }

  /** 차에서 휴게소를 보려면 고개를 돌려야 하는 각(rad, 오른쪽이 +). 휴게소가 없거나 이미 지나쳤으면 없어요. */
  findBearing({ x, z, psi }: Car): number | undefined {
    if (this.s === Infinity) return undefined;
    const dx = this.group.position.x - x, dz = this.group.position.z - z, s = Math.sin(psi), c = Math.cos(psi);
    const angle = Math.atan2(dx * c + dz * s, dx * s - dz * c);
    return Math.abs(angle) < 1.45 ? clamp(angle * .6, -.52, .52) : undefined;
  }

  /** 휴게소가 내는 빛. dim(0..1)만큼 낮춰요. */
  update(now: number, s: number, dim: number): Lamp[] {
    const distance = Math.abs(s - this.s);
    this.group.visible = distance < SEEN;
    if (!this.group.visible) return this.empty;
    this.steam(now);
    // 먼 거리에서 안개에 묻히는 간판과 창의 밝기를 보충해요.
    this.lit.material.color.setScalar(1 + 3.4 * smoothstep(53, 116, distance));
    for (const lamp of this.lamps) {
      lamp.d = distance;
      lamp.color.copy(amber).multiplyScalar(dim);
    }
    return this.lamps;
  }
}

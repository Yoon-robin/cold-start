import * as THREE from 'three';
import type { Course } from '../sim/drive.ts';
import { STOP, stopInSight, type Stop } from '../sim/stops.ts';
import { createRng, noise2, smoothstep } from '../sim/random.ts';
import { Batch, frame, iron, mound, sides, steel, V, type Frame } from './fixtures.ts';
import type { Lamp } from './roadside.ts';
import { SHINE } from './snowfall.ts';
import { stopPaint } from './stopPaint.ts';

const SEEN = 260;
const shared = { vertexColors: true, side: THREE.DoubleSide };

function buildKind(bus: boolean, side: number, map: THREE.Texture) {
  const ground = new Batch(), body = bus ? ground : new Batch();
  const lit = new Batch(), signs = new Batch(), glow = new Batch(), rand = createRng(524);
  const f: Frame = (x, y, z = 0) => new V(side * x, y, z);
  const dark = 0x26282b, white = 0xffffff, orange = 0xf58413, green = 0x24615e, red = 0xbb2819;
  function box(c: number, x: number, y: number, z: number, w: number, h: number, d: number, b = body) {
    b.box(f, c, x, y, z, w, h, d);
  }
  function panel(at: Frame, x: number, y: number, z: number, w: number, h: number,
    u: number, v: number, a: number, b: number, k: number, batch = signs, c = white) {
    // 좌우 배치로 뒤집힌 수평축을 글자에서만 되돌려요.
    const i = batch.size;
    for (const dx of sides) for (const dy of sides) {
      batch.vertex(at(x + dx * w / 2, y + dy * h / 2, z), c,
        (u + a / 2 + side * dx * (a / 2 - 2)) / 1024, 1 - (v + b / 2 - dy * (b / 2 - 2)) / 512, k);
    }
    batch.join(i, i + 2, i + 3, i + 1);
  }
  function snow(x: number, y: number, z: number, w: number, h: number, d: number) {
    const n = Math.ceil(6 * w) + 6;
    for (let j = 0; j <= 12; j++) for (let i = 0; i <= n; i++) {
      const a = Math.cos(i * Math.PI / n), b = Math.cos(j * Math.PI / 12);
      const t = Math.min(1, (1 - Math.abs(a)) * w / h, (1 - Math.abs(b)) * d / h);
      const k = lit.size, lump = .065 * Math.sin(5 * a + b) + rand() * .13;
      const p = f(x + a * (w / 2 + lump * .1), y + h * (Math.sqrt(t * (2 - t)) + lump - .2), z + b * (d / 2 + lump * .1));
      lit.vertex(p, bus ? 0x8da1bb : 0xb09a87, 0, 0, .15 + t * .16 + lump * .4);
      if (i && j) lit.join(k - n - 2, k - 1, k, k - n - 1);
    }
  }
  // 비탈 아래에서 봐도 기초의 모서리가 보이지 않도록 눈 비탈을 지면 아래로 이어요.
  box(0x505359, 0, -1.38, 0, 5.1, 1.24, 1.45, ground);
  const bank = [[-2, 0], [-1, .02], [-.75, .05], [-.51, .09], [-.34, .13],
    [-.2, .19], [-.11, .24], [-.046, .31], [0, .4], [-.03, .49], [-.1, .57], [-.17, .69], [-.17, 1.3]];
  for (let i = 0; i <= 224; i++) {
    const t = i % 224 * Math.PI / 112, a = Math.cos(t), b = Math.sin(t);
    const r = (a ** 8 + b ** 8) ** (-1 / 8), x = a * r, z = b * r;
    const entry = bus && z > .8 && Math.abs(3 * x + .4) < .93;
    for (const [y, inset] of bank) {
      const k = ground.size, u = x * (3.2 - inset * 1.25), v = z * (1.3 - inset);
      const n = noise2(u * 3, (v + y) * 3, 86) + .48 * noise2(u * 9, (v + y) * 8, 11);
      const track = bus ? 0 : .285 * Math.max(0, 1 - Math.abs(Math.abs(u) - 1.55) * 1.37);
      const h = y === -2 ? -2 : inset >= .69 ? 0 : y + .17 + .12 * n + track;
      ground.vertex(f(u, entry && inset < .7 ? Math.min(h, -.69) : h,
        v * (1 - Math.min(inset, .048) * (1 + .64 * n))), 0xc9d6e5, 0, 0, .67 + .21 * n + track);
      if (i && y > -2) ground.join(k - bank.length - 1, k - 1, k, k - bank.length);
    }
  }
  if (bus) {
    const plaster = 0xd1cbb5;
    box(iron, -.4, -.39, -.23, 4.68, 1.05, 1.41);
    for (let i = 0; i < 4; i++) {
      const y = .075 - i * .18, z = .54 + i * .215;
      box(0x7a7b80, -.4, y - .51, z, 1.81, 1, .22);
      box(0xc9d5dc, -.4, y, z, 1.84, .043, .23);
    }
    box(plaster, -.4, 1.31, -.387, 4.48, 2.42, .18);
    panel(f, -.4, 1.32, -.29, 4.34, 2.38, 0, 0, 768, 384, .73);
    for (const d of sides) {
      const x = -.4 + d * 2.14;
      box(plaster, x, 1.32, -.33, .2, 2.4, .61);
      box(plaster, x, 1.32, .81, .18, 2.4, .18);
      box(green, x, .52, 0, .22, .85, 1.84);
      box(steel, x, .97, 0, .26, .06, 1.88);
      box(iron, -.4 + d * 1.06, .36, .055, .095, .45, .46);
      box(iron, -.4 + d * 1.06, .8, -.23, .05, .63, .05);
    }
    for (let i = 0; i < 4; i++) {
      box(0xa55827, -.4, .61, -.15 + i * .124, 2.68, .065, .115);
      if (i < 3) box(0xba6c32, -.4, .78 + i * .121, -.184, 2.68, .11, .048);
    }
    for (const d of sides) {
      body.rod(f(-.4 + d * .91, -.47, 1.1), f(-.4 + d * .91, .48, 1.1), .032, iron);
      body.rod(f(-.4 + d * .91, .48, 1.1), f(-.4 + d * .91, .99, .42), .036, iron);
      body.rod(f(-.4 + d * .91, .99, .42), f(-.4 + d * .91, .1, .42), .032, iron);
    }
    box(green, -.4, 2.59, 0, 4.94, .23, 2.44);
    box(0xb4c6bc, -.4, 2.48, 0, 4.82, .06, 2.36);
    snow(-.4, 2.69, 0, 5.11, .37, 2.59);
    for (let i = 0; i < 63; i++) {
      const x = i * .078 - 2.82;
      if (rand() < .66 && Math.abs(x + .4) > .85) {
        body.rod(f(x, 2.7, 1.28), f(x, 2.6 - rand() ** 3 * .45, 1.28), .014 + rand() * .022, 0xb6d5e1, 5, .002);
      }
    }
    box(green, -.4, 2.52, 1.225, 1.66, .4, .06);
    panel(f, -.4, 2.52, 1.26, 1.58, .36, 128, 384, 288, 128, .52);
    box(iron, -.4, 2.4, .32, 1.48, .094, .22);
    lit.rod(f(-1.075, 2.324, .32), f(.275, 2.324, .32), .038, 0xe7ffff, 10, .038, true);
    panel(f, -.4, 2.3, .42, 3.9, 1.33, 896, 256, 128, 128, .46, glow, 0xaceaff);
    box(red, -2.14, 1, .11, .62, 1.74, .67);
    panel(f, -2.14, 1.49, .455, .56, .62, 768, 256, 128, 128, 1.37);
    panel(f, -2.14, 1.42, .47, 1.5, 1.72, 896, 256, 128, 128, .15, glow, 0xff9c48);
    box(dark, -2.14, .76, .458, .42, .28, .03);
    for (let i = 0; i < 4; i++) box(0xffb84b, -2.34 + i * .125, 1.1, .47, .07, .035, .02, lit);
    box(steel, -2.14, .91, .482, .44, .026, .045);
    box(iron, -1.925, 1.01, .46, .11, .12, .05);
    body.rod(f(-2.14, .642, .49), f(-2.14, .755, .49), .036, 0xefdeb2, 9, .05, true);
    box(red, 1.32, .57, .04, .46, .065, .44);
    box(red, 1.32, .95, -.17, .46, .12, .04);
    for (const d of sides) for (const e of sides) {
      const x = 1.32 + d * .19;
      body.rod(f(x + d * .04, .1, .25 * e), f(x, e < 0 ? .94 : .57, .17 * e), .032, red);
    }
    for (const d of sides) body.rod(f(1.32 + d * .069, .57, -.15), f(1.32 + d * .069, .95, -.17), .023, red);
    body.rod(f(1.47, .18, .55), f(1.72, 1.72, .67), .022, 0xbc8856);
    box(0x345492, 1.47, .29, .56, .36, .31, .05);
    body.rod(f(1.64, 1.72, .67), f(1.8, 1.72, .67), .033, red);
    body.rod(f(2.63, -.3, .82), f(2.63, 2.67, .82), .052, steel);
    box(green, 2.63, .46, .82, .14, .9, .14);
    const pole: Frame = (x, y, z = 0) => f(2.63 + .67 * x + .74 * z, 2.48 + y, .82 - .74 * x + .67 * z);
    body.rod(pole(0, 0, -.05), pole(0, 0, .05), .468, steel, 32, .468, true);
    for (const d of sides) {
      const k = signs.size;
      for (let i = 0; i < 32; i++) {
        const x = Math.cos(i * Math.PI / 16), y = Math.sin(i * Math.PI / 16);
        signs.vertex(pole(.45 * x, .45 * y, d * .055), white, (896 + 125 * x * side * d) / 1024, (384 + y * 125) / 512, .71);
        if (i > 1) signs.triangle(k, k + i - 1, k + i);
      }
    }
    mound(body, f, 2.63, 2.9, .82, .24, .095, .19);
  } else {
    const end: Frame = (x, y, z = 0) => f(z, y, -x);
    const cab: Frame = (x, y, z = 0) => f(x + .19 * Math.max(0, y - 1.67), y, z);
    box(dark, .05, .78, 0, 4.82, .32, 1.64);
    box(orange, -1.51, 1.34, 0, 1.69, .81, 2.08);
    body.box(cab, dark, -1.51, 2.17, 0, 1.64, .98, 2.04);
    body.box(cab, orange, -1.51, 2.68, 0, 1.75, .21, 2.15);
    // 실내등이 비치는 유리 윗부분과 계기판의 빛만 남겨요.
    function glass(at: Frame, w: number) {
      for (const d of sides) {
        lit.vertex(at(d * w, 1.8), 0x162028);
        lit.vertex(at(d * w, 2.54), 0x755337);
      }
      const k = lit.size;
      lit.join(k - 4, k - 2, k - 1, k - 3);
    }
    glass((x, y) => cab(-2.341, y, x), .96);
    for (const d of sides) {
      const x = d * .49;
      body.rod(cab(-2.384, 1.79, x - .21), cab(-2.384, 2, x + .29), .022, dark);
      body.rod(cab(-2.382, 1.94, x - .25), cab(-2.382, 2.02, x + .46), .018, dark);
      box(0xffb12e, -2.21, 2.68, x * 1.7, .058, .045, .16, lit);
    }
    snow(-1.31, 2.78, 0, 1.88, .15, 2.18);
    body.rod(f(-1.54, 2.76, .35), f(-1.54, 3.13, .35), .15, dark, 12);
    lit.rod(f(-1.54, 3.13, .35), f(-1.54, 3.33, .35), .13, 0xff980b, 14, .1, true);
    box(iron, -2.37, .77, 0, .21, .27, 2.16);
    box(dark, -2.372, 1.22, 0, .058, .52, 1.23);
    for (let i = 0; i < 4; i++) box(iron, -2.41, 1.08 + i * .1, 0, .03, .032, 1.2);
    for (const d of sides) {
      const z = d * 1.05;
      for (const x of [-1.63, 1.49]) {
        const wheel = (v: number) => f(x, .48, v * d);
        body.rod(wheel(.53), wheel(1.065), .496, 0x201e1b, 28, .496, true);
        for (const [r, c, v] of [[.33, iron, 1.07], [.235, dark, 1.08], [.13, steel, 1.09]]) {
          body.rod(wheel(v - .02), wheel(v), r, c, 20, r, true);
        }
        for (let i = 0; i < 10; i++) {
          const t = i * .628;
          box(0xb39c75, x + .183 * Math.cos(t), .48 + .183 * Math.sin(t), d * 1.093, .045, .045, .033);
        }
        for (let i = 0; i < 28; i++) {
          const t = i * Math.PI / 14;
          box(i % 4 ? 0x352f29 : 0x484239, x + .472 * Math.cos(t), .48 + .472 * Math.sin(t), d * .92, .078, .078, .32);
        }
        box(dark, x, 1.03, d * .91, 1.19, .102, .45);
        box(dark, x + .59, .68, d * .91, .07, .76, .42);
      }
      box(iron, -.02, .59, d * .91, 1.28, .54, .32);
      for (const x of [-.43, .4]) box(dark, x, .59, d * 1.08, .086, .56, .04);
      body.box(cab, orange, -.8, 2.17, d * 1.01, .27, .94, .082);
      glass((x, y) => cab(x - 1.62, y, d * 1.03), .61);
      body.box(cab, dark, -1.26, 2.01, d * 1.041, .22, .46, .015);
      for (const x of [-2.3, -1.95, -1.01]) body.box(cab, x === -1.95 ? dark : orange, x, 2.17, z, .075, .9, .058);
      for (const x of [-2.21, -.784]) box(0x723910, x, 1.364, z, .017, .681, .014);
      box(0x874008, -1.51, 1.316, z, 1.41, .037, .017);
      box(0xff9829, -2.11, 1.185, z, .16, .073, .032, lit);
      box(dark, -.93, 1.56, z, .23, .063, .05);
      box(dark, -2.24, 2.41, d * 1.14, .05, .06, .27);
      box(iron, -2.24, 2.21, d * 1.22, .13, .37, .15);
      box(steel, -2.38, 1.18, d * .84, .066, .34, .34);
      box(orange, -2.39, 1.42, d * .84, .07, .096, .34);
      box(dark, -1.44, .92, d * .81, 1.49, .17, .22);
      box(orange, .96, 1.23, d * 1.03, 3.38, .24, .14);
      for (let i = 0; i < 7; i++) box(i % 2 ? red : steel, -.49 + .48 * i, 1.225, d * 1.108, .46, .065, .02);
      box(dark, 2.57, .93, .8 * d, .25, .33, .56);
      for (const y of [.89, 1]) box(0xff1d09, 2.71, y, .8 * d, .04, .078, .39, lit);
      panel(end, .8 * d, .95, 2.75, 1.6, 1.32, 896, 256, 128, 128, .78, glow, 0xff1b04);
    }
    for (const x of [-.57, -.18]) body.rod(f(x, .75, 1.183), f(x, 2.65, 1.183), .026, steel);
    for (let i = 0; i < 7; i++) box(steel, -.375, .82 + .285 * i, 1.182, .415, .027, .04);
    box(iron, .99, 1.13, 0, 3.24, .24, 2.12);
    const bin: Frame = (x, y, z = 0) => f(x, y, z * (.52 + (y - 1.18) * .52));
    body.box(bin, 0xcc5112, .99, 1.65, 0, 3.1, .95, 2.04);
    for (let i = 0; i <= 5; i++) body.box(bin, orange, -.56 + i * .62, 1.68, 0, .088, .94, 2.16);
    box(orange, .99, 2.24, 0, 3.18, .54, 2.04);
    box(0xa93c08, .99, 2.53, 0, 3.34, .105, 2.22);
    snow(.99, 2.58, 0, 3.4, .23, 2.26);
    box(dark, 1, 2.25, 1.063, 2.21, .44, .115);
    panel(f, 1, 2.25, 1.13, 2.15, .4, 416, 384, 352, 128, .45);
    box(dark, 2.61, 1.94, 0, .17, 1.07, 2.13);
    panel(end, 0, 1.93, 2.704, 2.04, .96, 768, 384, 256, 128, .39);
    box(dark, 2.735, 1.97, 0, .05, .41, 1.63);
    panel(end, 0, 1.97, 2.768, 1.56, .35, 416, 384, 352, 128, .62);
    box(iron, 2.77, 1.18, 0, .15, .99, .51);
    body.rod(f(2.93, 1.49), f(2.93, .57), .235, orange, 8, .1);
    for (const y of [.69, 1.43]) body.rod(f(2.93, y), f(2.93, y + .054), y < 1 ? .135 : .252, iron, 12);
    body.rod(f(2.84, .49), f(2.84, .57), .36, steel, 18, .36, true);
    for (let i = 0; i < 6; i++) {
      const a = i * 1.047;
      body.rod(f(2.84, .58), f(2.84 + .32 * Math.cos(a), .58, .32 * Math.sin(a)), .034, steel);
    }
    for (const d of sides) {
      box(steel, 2.73, .71, .78 * d, .11, .09, .62);
      box(orange, 2.72, 1.19, .94 * d, .055, .102, .22, lit);
    }
    const blade: Frame = (x, y, z = 0) => f(-2.92 + x + .21 * z - .61 * (y - .56) ** 2, y, z);
    for (let i = 0; i < 9; i++) {
      const y = .144 + i * .108;
      body.box(blade, i === 0 ? iron : i === 8 ? orange : 0xc6bdb1, 0, y, 0, .085, .108, 2.8);
      for (let j = -3; j <= 3; j++) body.box(blade, orange, .089, y, j * .43, .11, .108, .057);
    }
    for (const d of sides) {
      body.rod(f(-2.27, .73, .47 * d), blade(.05, .38, .7 * d), .09, dark);
      body.rod(blade(0, .94, 1.34 * d), blade(.6, 1.56, 1.34 * d), .022, red);
    }
  }
  const group = new THREE.Group();
  const halo = new Batch();
  const plane: Frame = (x, y) => new V(x, y, 0);
  for (const [r, k] of [[1, 3], [5, .3]]) panel(plane, 0, 0, 0, r, r, 896, 256, 128, 128, k, halo, bus ? 0xb1e2ff : 0xff970f);
  if (!bus) panel(plane, 0, 0, 0, 3.5, .23, 896, 256, 128, 128, 1.2, halo, 0xffae21);
  const shine = new THREE.MeshBasicMaterial({ ...shared, map, ...SHINE, fog: false, transparent: true, depthWrite: false });
  shine.forceSinglePass = true;
  const lamp = new THREE.Mesh(halo.geometry(), shine);
  group.add(new THREE.Mesh(ground.geometry(), new THREE.MeshLambertMaterial(shared)),
    new THREE.Mesh(lit.geometry(), new THREE.MeshBasicMaterial(shared)),
    new THREE.Mesh(signs.geometry(), new THREE.MeshBasicMaterial({ ...shared, map })),
    new THREE.Mesh(glow.geometry(), shine.clone()), lamp);
  if (!bus) {
    // 뒤집힌 면의 법선을 되돌려 양쪽 길에서 같은 방향으로 빛을 받아요.
    const shell = body.geometry(), { normal, position, color, uv } = shell.attributes;
    for (let i = 0; i < color.count; i++) {
      const h = position.getY(i), z = normal.getZ(i), y = normal.getY(i);
      const k = (.126 + side * (.044 * z + .067 * y)) * (.74 + .35 * h) * (.81 + rand() * .34);
      uv.setXY(i, (4 + 120 * uv.getX(i)) / 1024, (4 + 120 * uv.getY(i)) / 512);
      for (let j = 0; j < 3; j++) color.array[i * 3 + j] *= k;
    }
    group.add(new THREE.Mesh(shell, new THREE.MeshBasicMaterial({ ...shared, map })));
  }
  return { group, lamp, side, bus };
}

export class Stops {
  readonly group = new THREE.Group();
  private readonly kinds;
  private stop: Stop | null = null;
  private course: Course | null = null;

  constructor() {
    const map = stopPaint();
    this.kinds = sides.flatMap(side => [buildKind(true, side, map), buildKind(false, side, map)]);
    for (const k of this.kinds) this.group.add(k.group);
  }

  /** 원점은 자리 가운데, +z는 길 쪽. side가 1이면 달려오는 차가 +x에서, -1이면 -x에서 와요. */
  private place(course: Course, stop: Stop): void {
    const { road } = course, p = road.at(stop.s), lat = stop.side * (STOP.near + STOP.far) / 2, spots = [];
    for (const at of [-1, 0, 1]) for (const out of [STOP.near, STOP.far]) {
      const q = road.at(stop.s + at * STOP.long / 2), { x, z } = frame(q, out * stop.side)(0, 0);
      spots.push(road.survey(x, z).y);
    }
    this.group.position.copy(frame(p, lat)(0, 0)).setY(Math.max(p.y - 0.05, ...spots) + 0.08);
    this.group.rotation.y = -p.psi - stop.side * Math.PI / 2;
    for (const k of this.kinds) k.group.visible = k.side === stop.side && k.bus === (stop.kind === 'bus');
    this.group.updateMatrixWorld();
  }

  update(now: number, course: Course, s: number, shake: number, dim: number): Lamp[] {
    const stop = stopInSight(course.road, course.forest, s);
    if (stop && (stop !== this.stop || course !== this.course)) this.place(course, stop);
    this.stop = stop;
    this.course = course;
    const distance = stop ? Math.abs(stop.s - s) : Infinity;
    this.group.visible = distance < SEEN;
    if (!stop || !this.group.visible) return [];
    const { side } = stop, bus = stop.kind === 'bus';
    const { lamp } = this.kinds.find(k => k.group.visible)!, angle = shake ? now * Math.PI * 2.4 : 0;
    // 안개가 먼 불빛까지 지우지 않도록 번짐만 거리에 비례해 키워요.
    const a = Math.atan2(stop.s - s, 9);
    const flash = bus || !shake ? 1 : .47 + 2.2 * Math.max(0, Math.cos(angle - a)) ** 6;
    lamp.position.set((bus ? -.4 : -1.54 + .14 * Math.sin(angle)) * side, bus ? 2.28 : 3.23, bus ? 1.3 : .35 + .14 * Math.cos(angle));
    lamp.rotation.y = side * a;
    lamp.scale.setScalar((bus ? .67 : .86) + distance * .025);
    lamp.material.color.setScalar(dim * flash * (bus ? .055 + smoothstep(8, 51, distance) : 1) * smoothstep(SEEN, 200, distance));
    lamp.updateMatrixWorld();
    const at = new V(side * (bus ? -.4 : -1.54 + 1.45 * Math.sin(angle)), bus ? 2.14 : 3.52,
      bus ? 1.43 : .35 + 1.09 * Math.cos(angle)).applyMatrix4(this.group.matrixWorld);
    return [{ at, color: new THREE.Color(bus ? 0xc5eaff : 0xff850d).multiplyScalar(dim), power: bus ? 9 : 5 + 6 * flash, d: distance }];
  }
}

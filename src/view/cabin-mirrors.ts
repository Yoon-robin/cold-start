import * as THREE from 'three';
import { createRng } from '../sim/random.ts';
import type { Finishes } from './cabin-finish.ts';
import { batch, bend, face, group, pad, part, range, shell, skin, TAU, tube, type Geometry, type Point } from './cabin-parts.ts';

function charm(parent: THREE.Group, m: Finishes) {
  const beads = group(parent, -31, 1267, -438);
  beads.scale.setScalar(0.94);
  const rand = createRng(450);
  const loop = (t: number): Point => {
    const a = t * TAU;
    return [Math.sin(a) * (13 - 2 * Math.cos(a)), -44 + 42 * Math.cos(a), 4 * Math.sin(a + 0.7)];
  };
  part(beads, m.trim, tube(range(36).map(loop), 0.66, 5), 0x60332a);
  for (let i = 0; i < 24; i++) {
    const a = (i + 0.5) / 24 * TAU;
    const t = (a + 0.16 * Math.sin(2 * a)) / TAU;
    const r = 3.15 + rand() * 0.65;
    part(beads, m.trim, new THREE.SphereGeometry(r, 8, 6).translate(...loop(t)), i % 6 === 0 ? 0xc48545 : rand() > 0.45 ? 0x823e20 : 0x602a15);
  }
  for (const [y, r, c] of [[-87, 5.3, 0xa45723], [-94, 2.9, 0xd1a563], [-99, 4, 0x86201b], [-103, 3.2, 0xbd8440]]) {
    part(beads, m.trim, new THREE.SphereGeometry(r, 10, 6).translate(0, y, -2), c);
  }
  for (let j = 0; j < 18; j++) {
    const a = j * 2.4, x = Math.sin(a), z = Math.cos(a);
    const end = -129 - rand() * 6;
    part(beads, m.trim, tube([[1.2 * x, -101, 1.2 * z - 2], [2 * x, -108, 2 * z - 2], [3 * x - 1, -119, 3 * z - 2], [5 * x - 2 + rand(), end, 4 * z - 2]], 0.88, 4), j % 4 ? 0x95171b : 0xc33221);
  }
  batch(beads);
  return beads;
}

export function mirrors(body: THREE.Group, moving: THREE.Group, m: Finishes, rear: THREE.Texture) {
  // 거울은 받은 빛을 조금 잃어요. 1을 넘기면 캄캄한 길에서 거울만 대낮처럼 떠요.
  const reflection = new THREE.MeshBasicMaterial({ map: rear, color: new THREE.Color(0.79, 0.84, 0.86) });
  const mirror = group(body, -30, 1292, -420, 0.102, -0.355);
  part(mirror, m.trim, shell(255, 72, 16, [[17, -36], [10, -34], [5, -30], [1, -21], [0, -14], [0, 0], [1, 3], [3, 5], [6, 5], [8, 3], [8, -3]], 6), 0x29292b);
  part(mirror, m.rubber, pad(238, 63, 23, 12, 5).translate(0, 0, -15), 0x17171a);
  part(mirror, m.metal, shell(240, 57, 9, [[0, 0], [1, 1.2], [2, 0], [2, -2]], 6), 0x626365);
  part(mirror, reflection, face(237, 54, 8, 1, 0, 0, 1).translate(0, 0, -0.5));
  part(mirror, m.trim, pad(33, 11, 17, 4).translate(0, -39, -9), 0x232327);
  part(body, m.trim, tube([[-33, 1284, -445], [-30, 1290, -476], [-32, 1310, -480], [-30, 1352, -430]], 9.5, 10, 8), 0x1d1c1f);
  part(body, m.rubber, pad(56, 74, 27, 14, 6).rotateX(0.9).translate(-30, 1356, -433), 0x141417);
  const rand = createRng(531);
  for (const s of [-1, 1]) {
    const wing = group(body, s * 943, 958, -630, 0.05, -s * 0.44);
    const taper = (g: Geometry) => bend(g, (x, y, z) => [x + s * y * 0.073, y * (1 + s * x * 0.0011) + s * x * 0.036, z - 0.00048 * x * x]);
    part(wing, m.enamel, taper(shell(210, 119, 35, [[44, -76], [28, -70], [11, -54], [3, -34], [0, -13], [0, 1], [2, 5], [6, 6], [9, 5], [12, 0]], 6)), 0x435362);
    part(wing, m.rubber, taper(shell(196, 106, 29, [[1, -13], [0, 6], [2, 10], [5, 10], [8, 7], [9, -6]], 6)), 0x222328);
    part(wing, m.trim, taper(pad(187, 99, 16, 26, 4).translate(0, 0, -11)), 0x101114);
    // 왼쪽 거울은 룸미러의 왼쪽과 같은 곳을 비춰요.
    const u0 = s < 0 ? 1 : 0.42;
    part(wing, reflection, taper(face(179, 90, 20, u0, 0.12, u0 - 0.42, 0.88).translate(0, 0, 3)));
    part(body, m.trim, skin([[782, 887, -672, 38, 54], [813, 887, -675, 32, 48], [848, 892, -679, 20, 31],
      [885, 901, -682, 19, 29], [919, 919, -685, 25, 38], [937, 939, -686, 31, 46]].map(([x, y, z, h, d]) =>
      range(11).map((t): Point => [s * x, y + h * Math.cos(t * TAU * 11 / 12), z + d * Math.sin(t * TAU * 11 / 12)])), true, true), 0x27272a);
    const bank = skin(range(32).map(t => {
      const x = 179 * t - 89.5;
      const h = (1 - ((t - 0.5) * 2) ** 6) * (9 + 2 * Math.sin(t * 22) + rand() * 3);
      return [[-44, 48], [-36, 54 + h * 0.5], [-19, 58 + h], [-4, 57 + h * 0.82], [7 + rand() * 4, 56 + h * 0.4], [10 + rand() * 3, 50 - rand() * 4]].map(([z, y]): Point => [x, y - Math.pow(x / 90, 8) * 9, z]);
    }));
    part(wing, m.snow, taper(bank), 0xbecbd3);
  }
  return charm(moving, m);
}

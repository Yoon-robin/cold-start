import * as THREE from 'three';
import type { Finishes } from './cabin-finish.ts';
import { batch, dial, group, pad, part, tube, type Point } from './cabin-parts.ts';

export function trim(body: THREE.Group, mm: THREE.Group, m: Finishes) {
  const bar = (points: Point[], r = 22.5, color = 0x272b31) => part(body, m.trim, tube(points, r, 12), color);
  const foam = (points: Point[], r: number) => part(body, m.suede, tube(points, r, 12), 0x202124);
  part(body, m.cloth, new THREE.BoxGeometry(1660, 60, 2230).translate(0, 244, 320), 0x15151a);
  part(body, m.suede, pad(1580, 71, 1875, 12).translate(0, 1465, 541), 0x1e1f22);
  part(body, m.carbon, new THREE.BoxGeometry(1560, 1140, 60).translate(0, 844, 1400), 0x20212a);
  bar([[-670, 1413, -308], [670, 1413, -308]]);
  for (const s of [-1, 1]) {
    const foot: Point = [s*790, 862, -968], top: Point = [s*620, 1413, -308];
    bar([foot, top, [s*635, 1413, 530], [s*717, 868, 712], [s*739, 265, 730]]);
    foam([[s*625, 1413, -204], [s*634, 1413, 465]], 34);
    foam([[s*676, 1251, -538], top], 30);
    bar([[s*836, 871, -985], [s*668, 1437, -291]], 24, 0x222329);
    bar([foot, [s*729, 830, -795], [s*721, 315, -750]]);
    bar([[s*721, 315, -750], [s*717, 868, 712]]);
    bar([[s*729, 830, -795], [s*723, 328, 677]]);
    for (const z of [-771, 695]) part(body, m.trim, new THREE.BoxGeometry(11, 135, 92).rotateX(.5).translate(s*720, 796, z), 0x3a3f46);
    part(body, m.trim, new THREE.BoxGeometry(82, 46, 7).rotateZ(.75*s).translate(s*596, 1393, -305), 0x3a3f46);
    const door = group(body, s*787, 567, -74, 0, -s*Math.PI/2);
    part(door, m.carbon, pad(1728, 603, 39, 18).translate(0, 0, -22), 0x24272c);
    part(door, m.suede, pad(1690, 31, 51, 12).translate(0, 304, 0), 0x26272a);
    for (let i = -7;i<=7;i++) for (const a of [-1, 1])
      part(door, m.cloth, tube([[i*29, -206, 12], [i*29+a*68, -61, 43]], 2, 4), 0x62656b);
    part(door, m.trim, tube([[-273, -63, 44], [275, -63, 44]], 6), 0x171a21);
    part(door, m.cloth, tube([[-115*s, 201, 0], [-165*s, 124, 72], [-238*s, 196, 0]], 12, 5, 8), 0x4a1210);
  }
  part(body, m.carbon, pad(307, 212, 963, 32, 9).translate(0, 374, -182), 0x41434d);
  part(body, m.carbon, pad(117, 119, 292, 12).translate(-22, 509, -288), 0x383a44);
  for (const x of [-55, 11]) {
    part(body, m.metal, pad(8, 100, 127, 4).translate(x, 593, -297), 0x8a8e94);
    part(body, m.metal, tube([[x, 611, -297], [x, 552, -513]], 6, 8), 0x6d737b);
  }
  part(body, m.metal, new THREE.CylinderGeometry(12, 12, 99, 12).rotateZ(Math.PI/2).translate(-22, 621, -297), 0xa4a9af);
  const lever = group(mm, -22, 621, -297);
  part(lever, m.metal, dial([[18, -29], [18, 32], [11, 57], [8, 217], [16, 222], [16, 229]], 16).rotateX(-Math.PI/2), 0x6b7077);
  part(lever, m.trim, new THREE.SphereGeometry(26, 20, 14).translate(0, 240, 0), 0x25262b);
  batch(lever);
  const brake = group(mm, 76, 480, -241, -.12);
  part(brake, m.metal, dial([[25, 0], [18, 52], [10, 224], [15, 238]], 12).rotateX(-Math.PI/2), 0x969daa);
  part(brake, m.cloth, dial([[16, 207], [17, 213], [16, 329], [18, 334], [18, 343], [0, 346]], 14).rotateX(-Math.PI/2), 0x303039);
  batch(brake);
  part(body, m.cloth, new THREE.BoxGeometry(1620, 612, 65).translate(0, 566, -836), 0x141622);
  return { lever, brake };
}

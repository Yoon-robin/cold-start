import * as THREE from 'three';
import { batch, dial, group, pad, part, TAU, tube, range } from './cabin-parts.ts';
import type { Finishes } from './cabin-finish.ts';
import { Hands } from './hands.ts';

export function steering(parent: THREE.Group, dash: THREE.Group, m: Finishes) {
  const axis = group(parent, -370, 821, -260, -.39);
  const wheel = group(axis), hands = new Hands(159, m);
  axis.add(hands.group);
  const column = group(dash, ...axis.position.toArray(), axis.rotation.x);
  part(column, m.metal, dial([[15, -360], [15, -91], [29, -89], [29, -68], [35, -66], [35, -43], [24, -39], [24, -12]]), 0x6b737b);
  part(column, m.metal, dial([[36, -68], [38, -63], [38, -59], [35, -58], [35, -53], [38, -52], [38, -46], [34, -44]]), 0xc49b48);
  part(wheel, m.cloth, new THREE.TorusGeometry(159, 16, 14, 96), 0x37373b);
  part(wheel, m.cloth, new THREE.TorusGeometry(159, 16.6, 16, 6, .118).rotateZ(Math.PI/2-.059), 0xc99d14);
  for (const a of [-.067, .067]) part(wheel, m.trim, new THREE.TorusGeometry(159, 16.35, 14, 2, .009).rotateZ(Math.PI/2+a), 0x0c0e10);
  for (const a of [0, Math.PI, -Math.PI/2]) {
    const spoke = group(wheel);
    spoke.rotation.z = a;
    part(spoke, m.carbon, pad(146, 34, 9, 9).translate(86, 0, -4), 0x26282d);
    part(spoke, m.cloth, pad(32, 47, 24, 12, 4).translate(139, 0, -1), 0x242529);
  }
  part(wheel, m.carbon, pad(187, 80, 8, 27, 2).translate(0, -9, 3), 0x2c2e34);
  part(wheel, m.metal, dial([[35, -18], [35, 9], [31, 12], [21, 12], [19, 10], [0, 10]]), 0x252731);
  for (let i = 0;i<6;i++) {
    const a = TAU*i/6;
    part(wheel, m.metal, dial([[4, 12], [4, 14], [2, 14], [2, 12]], 6).translate(27*Math.cos(a), 27*Math.sin(a), 0), 0xb1b3ae);
  }
  for (const s of [-1, 1]) {
    const bank = group(wheel, 63*s, 0, 7);
    const colors = s<0?[0x98231d, 0x1f5f93, 0xa9810f]:[0x2f7a46, 0xa97d10, 0x94271e];
    colors.forEach((c, i) => {
      const x = (i-1)*24;
      part(bank, m.metal, dial([[11, 0], [11, 4], [8, 6], [7, 4]], 12).translate(x, 10, 0), 0x777983);
      part(bank, m.trim, dial([[7, 4], [7, 9], [6, 10], [0, 11]], 12).translate(x, 10, 0), c);
    });
    const knob = group(bank, 0, -24);
    knob.rotation.z = s*.53;
    part(knob, m.trim, dial([[16, 0], [16, 4], [14, 6], [14, 19], [12, 21], [0, 21]], 16), 0x161825);
    part(knob, m.trim, pad(8, 24, 8, 3).translate(0, 0, 22), 0x525867);
    part(knob, m.glow, new THREE.BoxGeometry(2, 9, 1).translate(0, 7, 26), 0xe7d9bf);
    for (const a of range(10)) {
      const mark = group(bank, 0, -24, 1);
      mark.rotation.z = (a-.5)*4.8;
      part(mark, m.trim, new THREE.BoxGeometry(1, 4, 1).translate(0, 19, 0), 0xe2e6ea);
    }
  }
  part(dash, m.trim, tube(range(54).map(t=>[-327+10*Math.sin(52*t), 785-63*t+11*Math.cos(52*t), -324-144*t]), 3), 0x14151c);
  batch(wheel);
  return { wheel, hands };
}

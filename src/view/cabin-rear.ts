import * as THREE from 'three';
import { batch, group, pad, part, tube, type Point } from './cabin-parts.ts';
import type { Finishes } from './cabin-finish.ts';
import { smoothstep } from '../sim/random.ts';

export function navigatorSeat(body: THREE.Group, mm: THREE.Group, m: Finishes) {
  const suit = 0x22293c;
  const oval = (parent: THREE.Group, x: number, y: number, z: number, w: number, h: number, d: number, c: number) => 
    part(parent, m.cloth, new THREE.SphereGeometry(1, 14, 10).scale(w, h, d).translate(x, y, z), c);
  for (const s of [-1, 1]) {
    part(body, m.carbon, pad(441, 814, 128, 62, 22).rotateX(.17).translate(s*372, 801, s>0?609:499), 0x242631);
    part(body, m.cloth, pad(424, 127, 491, 42, 13).translate(s*372, 409, s>0?358:247), 0x22242a);
  }
  oval(body, 376, 732, 398, 188, 294, 123, suit);
  for (const s of [-1, 1]){
    const x = 376+s*97;
    part(body, m.cloth, tube([[x, 511, 371], [x, 553, -27], [x, 334, -233]], 77, 10, 6), suit);
    part(body, m.cloth, tube([[376+s*157, 912, 395], [376+s*195, 699, 294], [376+s*162, 688, 38]], 54, 10, 7), suit);
    part(body, m.cloth, pad(56, 322, 15, 7).rotateZ(-s*.19).rotateX(.12).translate(x, 765, 276), 0x992824);
    oval(body, 376+s*152, 705, 12, 35, 32, 60, 0x31343e);
    for (let i = 0;i<4;i++) oval(body, 376+s*(139-i*6), 713, 12-14*i, 26, 11, 9, 0x393b44);
  }
  const head = group(mm, 376, 951, 406);
  oval(head, 0, 96, 0, 142, 160, 151, 0xc4c7ce);
  oval(head, 0, 75, -93, 121, 113, 82, 0x131620);
  oval(head, 0, 65, -121, 92, 90, 60, 0x785445);
  for (const s of [-1, 1])oval(head, s*109, 60, -54, 33, 83, 69, 0x878f9a);
  part(head, m.trim, tube([[-124, 57, -90], [-118, 21, -153], [-47, 9, -193]], 5, 6, 7), 0x202028);
  oval(head, -41, 8, -191, 23, 14, 14, 0x101213);
  for (const s of [-1, 1]) {
    part(head, m.trim, new THREE.CylinderGeometry(36, 38, 16, 16).rotateZ(Math.PI/2).translate(s*136, 62, -54), 0x262830);
    part(head, m.metal, new THREE.CylinderGeometry(19, 22, 17, 12).rotateZ(Math.PI/2).translate(s*141, 62, -54), 0x616573);
  }
  part(head, m.trim, tube([[-141, 51, -54], [-137, 5, 24], [-148, -92, 59], [-124, -170, 23]], 4, 6, 12), 0x151622);
  batch(head);

  const book = group(body, 376, 701, -36, -1.19);
  part(book, m.cloth, pad(309, 229, 17, 5), 0xe8d7b7);
  const leaf = group(mm, 376, 711, -32, book.rotation.x);

  part(leaf, m.cloth, new THREE.BoxGeometry(145, 220, 1).translate(78, 0, 0), 0xffefd2);
  for (let j = -9;j<=9;j++)
    part(book, m.metal, new THREE.TorusGeometry(9, 1, 4, 10).rotateX(Math.PI/2).translate(0, j*11, 9), 0x30323a);
  for (const s of [-1, 1]) for (let i = 0;i<7;i++) {
    const sheet = s<0?book: leaf;
    for (let j = 0;j<14;j++) part(sheet, m.cloth, new THREE.BoxGeometry(j%3?6:2, j%3?2:12, .4)
      .rotateZ(Math.sin(i*7+j)*.6).translate(s*(21+j*8), 87-i*28+Math.sin(j*3+i)*4, s<0?9:1), 0x252335);
  }
  batch(leaf);
  const neck: Point[]=[[550, 850, -569], [531, 876, -327], [465, 895, -215], [414, 860, -149]];
  part(body, m.trim, tube(neck, 5, 8, 16), 0x292934);
  part(body, m.trim, tube(neck.slice(-2), 14, 10), 0x24232a);
  part(body, m.glow, new THREE.SphereGeometry(10, 8, 6).translate(410, 856, -142), 0xffcb85);
  return (now: number, acceleration: number) => {
    head.rotation.x = -.24+.047*Math.sin(now*2.3)+.08*Math.tanh(acceleration*.13);
    // 반대쪽 종이에 포개진 순간 다음 장으로 바꿔요.
    leaf.rotation.y = -Math.PI*smoothstep(10.1, 10.95, now%11);
  };
}

import * as THREE from 'three';
import type { Finishes } from './cabin-finish.ts';
import { consolePanel, vent } from './cabin-console.ts';
import { group, pad, part, range, skin, tube, type Point } from './cabin-parts.ts';

export function dashboard(dash: THREE.Group, m: Finishes, display: THREE.Material) {
  const xs = range(40).map(t => (t - 0.5) * 1520);
  const bow = (x: number) => 76 * (x / 760) ** 2;
  part(dash, m.rubber, skin(range(28).map(t => {
    const x = (t - 0.5) * 1660;
    return [[x, 906, -1002], [x, 899, -985], [x, 886, -927], [x, 873, -761]];
  })), 0x18191c);
  const top = skin(xs.map(x => {
    const b = bow(x), drop = 15 * (x / 760) ** 6;
    return [[-1040 + b, 875], [-922 + b, 894], [-823 + b, 902], [-787 + b, 904], [-785 + b, 901], [-782 + b, 901], [-780 + b, 905],
      [-696 + b, 909], [-615 + b * 0.8, 907], [-572 + b * 0.7, 901], [-550 + b * 0.6, 889], [-540 + b * 0.6, 872],
      [-538 + b * 0.6, 851], [-540 + b * 0.6, 824], [-546 + b * 0.6, 786], [-551 + b * 0.6, 779], [-560 + b * 0.6, 778],
    ].map(([z, y]): Point => [x, y - drop, z]);
  }));
  part(dash, m.vinyl, top, 0x39393c);
  // 덮개에 가려지는 뿌리와 유리 밑 홈에 닿는 빛은 정점에 미리 줄여 둬요.
  const pos = top.attributes.position, color = top.attributes.color;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    const gap = Math.max(Math.abs(x + 370) - 198, -z - 665);
    const shade = Math.min(1, Math.max(.28, (gap + 25) / 109), Math.max(.19, (z + 983 - bow(x)) / 210));
    color.setXYZ(i, color.getX(i) * shade, color.getY(i) * shade, color.getZ(i) * shade);
  }
  for (const s of [-1, 1]) {
    const defrost = group(dash, s * 322, 900, -841, -0.074, -s * 0.075);
    part(defrost, m.rubber, pad(482, 8, 54, 4, 2), 0x131316);
    for (const z of [-15, -6, 3, 12]) part(defrost, m.trim, new THREE.BoxGeometry(460, 4, 3).translate(0, 5, z), 0x363638);
    for (let i=-3; i<=3; i++) part(defrost, m.trim, new THREE.BoxGeometry(3, 4, 44).translate(i * 61, 5, 0), 0x28282b);
  }
  part(dash, m.trim, tube(xs.map(x => [x, 903 - 15 * (x / 760) ** 6, -783 + bow(x)]), 1.4), 0x171819);
  const knee = skin(xs.map(x => [[-562, 786], [-547, 776], [-536, 770], [-532, 752], [-527, 713], [-515, 687],
    [-503, 667], [-500, 638], [-504, 587], [-516, 544], [-541, 510], [-604, 479], [-684, 466],
  ].map(([z, y]): Point => [x, y, z + bow(x) * 0.55])));
  part(dash, m.rubber, knee, 0x595855);
  part(dash, m.trim, skin(xs.map(x => [[x, 782, -546 + bow(x) * 0.6], [x, 772, -540 + bow(x) * 0.6], [x, 751, -531 + bow(x) * 0.6]])), 0x111113);
  part(dash, m.metal, tube(xs.map(x => [x, 765, -532 + bow(x) * 0.6]), 2), 0x948f82);

  const hood = skin(range(46).map(u => {
    const a = Math.PI * u, x = -238 * Math.cos(a), t = Math.sin(a) ** 0.57;
    const y = 817 + 151 * t, front = -398 - 38 * (1 - t);
    return [[-816, 865], [-740, 875 + 34 * t], [-661, 868 + 69 * t], [-592, 849 + 105 * t], [-535, y + 4],
      [front - 36, y + 3], [front - 12, y + 1], [front - 4, y - 1], [front, y - 6], [front + 1, y - 11],
      [front - 1, y - 15], [front - 6, y - 18], [front - 22, y - 19], [-537, y - 21], [-595, y - 34],
    ].map(([z, h]): Point => [x - 370, h, z]);
  }));
  part(dash, m.vinyl, hood, 0x303033);
  const recess = group(dash, -370, 807, -529, -0.32);
  part(recess, m.rubber, pad(468, 199, 29, 78, 8, 7), 0x151617);
  part(dash, m.vinyl, pad(464, 80, 102, 32, 12, 5).translate(-370, 728, -472), 0x313133);
  for (const s of [-1, 1]) {
    const demist = group(dash, s * 684, 896, -652, -0.026, -s * 0.17);
    demist.rotation.z = -s * 0.073;
    part(demist, m.rubber, pad(48, 116, 10, 14, 2).rotateX(-Math.PI / 2), 0x19191b);
    for (let j = -2; j <= 2; j++) {
      part(demist, m.trim, new THREE.BoxGeometry(2.8, 3, 101 - 4 * j * j).translate(j * 7, 5, 0), 0x37373a);
    }
    const inlet = group(dash, s * 657, 817, -477, -0.21, -s * 0.22);
    part(inlet, m.vinyl, pad(117, 105, 68, 24, 9, 5).translate(0, 0, -32), 0x343435);
    vent(inlet, m, 98, 72, s);
  }
  const cover = group(dash, 391, 836, -534 + bow(391) * .6, 0, -0.062);
  part(cover, m.rubber, pad(380, 79, 12, 16, 3, 4), 0x101114);
  part(cover, m.vinyl, pad(375, 74, 15, 14, 4, 4), 0x39393b);
  const box = group(dash, 393, 626, -474, -0.07, -0.1);
  part(box, m.rubber, pad(440, 205, 37, 25, 6), 0x171718);
  part(box, m.vinyl, pad(433, 198, 40, 23, 5).translate(0, 0, 1), 0x55524f);
  part(box, m.rubber, pad(120, 41, 9, 11).translate(0, 55, 21), 0x151518);
  part(box, m.trim, pad(107, 21, 11, 7, 3).translate(0, 61, 24), 0x474441);
  part(box, m.metal, tube([[-47, 68, 29], [0, 68, 30], [47, 68, 29]], 1.15), 0x888680);
  consolePanel(dash, m, display);
}

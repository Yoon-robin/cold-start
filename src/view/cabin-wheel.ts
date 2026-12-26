import * as THREE from 'three';
import { batch, bend, dial, group, pad, part, range, shell, skin, TAU, tube, type Point } from './cabin-parts.ts';
import type { Finishes } from './cabin-finish.ts';
import { Hands } from './hands.ts';
import { paint } from './textures.ts';

function rim(wheel: THREE.Group, m: Finishes, radius: number) {
  const point = (a: number, t: number, lift = 0): Point => {
    const grip = 2.1 * Math.exp(-(((Math.abs(Math.sin(a)) - 0.48) * 6) ** 2));
    const width = 15.5 + grip + 0.6 * Math.cos(3 * a) + lift;
    const r = radius + width * Math.cos(t) - 1.8 * Math.max(0, -Math.sin(a)) ** 22;
    return [r * Math.cos(a), r * Math.sin(a), (17.2 + lift) * Math.sin(t) + 0.8 * Math.cos(t * 3) * Math.cos(a * 28)];
  };
  // 펼친 가죽의 양 끝은 안쪽 봉제선에 숨겨요. 손바닥이 닿는 어깨는 염료가 조금 닳았어요.
  const count = 144;
  const leather = skin(range(count).map(u => range(15).map(v => point(u * TAU, (6 + v * 15) * TAU / 16))), true);
  part(wheel, m.hide, leather, 0x39322e);
  const { uv, color } = leather.attributes;
  for (let i = 0; i < uv.count; i++) {
    const u = Math.floor(i / 16) / count, v = (i % 16) / 16;
    uv.setXY(i, u * 9, v);
    const hand = Math.exp(-(((Math.sin(u * TAU) - .5) * 4) ** 2));
    const wear = hand * (1 - Math.cos(v * TAU)) * (.28 + .12 * Math.sin(u * TAU * 19));
    color.setXYZ(i, color.getX(i) + wear * .034, color.getY(i) + wear * .023, color.getZ(i) + wear * .016);
  }
  for (const t of [2.36, 2.66]) part(wheel, m.hide, tube(range(100).map(u => point(u * TAU, t, 0.18)), 0.56, 4), 0x140f0e);
  for (let i = 0; i < 176; i++) {
    const a = i * TAU / 176;
    const stitch = (offset: number) => [point(a + offset, 2.36, 0.56), point(a + offset + 0.019, 2.66, 0.6)];
    part(wheel, m.hide, skin([stitch(0), stitch(0.006)]), 0xb59e86);
  }
  for (const a of [0.78, Math.PI - 0.78, 3.68, TAU - 0.54]) {
    part(wheel, m.hide, tube(range(18).map(t => point(a, t * TAU, 0.1)), 0.87), 0x120f0c);
  }
}

function switches(wheel: THREE.Group, m: Finishes) {
  const map = paint(512, 128, g => {
    g.fillStyle = '#bacdbe';
    g.font = 'bold 38px Arial';
    g.textAlign = 'center';
    g.fillText('RES +', 384, 48);
    g.fillText('SET −', 384, 108);
    g.lineWidth = 7;
    g.strokeStyle = g.fillStyle;
    g.beginPath();
    g.moveTo(81, 54); g.lineTo(119, 54); g.lineTo(147, 32); g.lineTo(147, 96);
    g.lineTo(119, 74); g.lineTo(81, 74); g.closePath(); g.stroke();
    for (const r of [22, 39]) {
      g.beginPath(); g.arc(150, 64, r, -0.83, 0.83); g.stroke();
    }
  });
  const ink = new THREE.MeshBasicMaterial({ map, alphaTest: 0.4, color: 0x83897d });
  for (const s of [-1, 1]) {
    const b = group(wheel, s * 121, -4, 8, 0, s * 0.24);
    b.rotation.z = s * 0.1;
    part(b, m.rubber, pad(45, 35, 7, 9, 2), 0x0c0c0e);
    for (const y of s > 0 ? [-8, 8] : [0]) part(b, m.trim, pad(40, s > 0 ? 15 : 30, 8, 5, 1.8).translate(0, y, 1.5), 0x373638);
    const label = new THREE.PlaneGeometry(38, 26);
    const uv = label.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * 0.5 + (s > 0 ? 0.5 : 0));
    part(b, ink, label.translate(0, 0, 5.7));
  }
}

export function steering(parent: THREE.Group, dash: THREE.Group, m: Finishes) {
  const axis = group(parent, -370, 683, -221, -0.434);
  const wheel = group(axis);
  const radius = 182;
  rim(wheel, m, radius);
  for (const s of [-1, 1]) {
    for (const lower of [true, false]) {
      const a = lower ? -1.06 : 0.045;
      const rows = [[46, 42, -18, 20], [75, 36, -14, 21], [98, 27, -11, 18], [126, 22, -9, 16], [151, 20, -7, 14], [168, 23, -5, 13], [179, 28, -3, 11]];
      part(wheel, m.vinyl, skin(rows.map(([x, w, z, d]) =>
        range(13).map((t): Point => {
          const y = Math.cos(t * TAU * 13 / 14) * w * (lower ? 0.63 : 1);
          return [s * (x * Math.cos(a) - y * Math.sin(a)), x * Math.sin(a) + y * Math.cos(a), z + Math.sin(t * TAU * 13 / 14) * d];
        })), true), 0x343232);
    }
  }
  const shape = (x: number, y: number, z: number): Point =>
    [x * (1 + 0.002 * y), y - 11 - 0.00065 * x * x, z - x * x * 0.0008 - y * y * 0.0011];
  part(wheel, m.rubber, bend(pad(207, 161, 62, 54, 16, 7), shape).translate(0, 0, -18), 0x221f1e);
  part(wheel, m.trim, bend(shell(200, 152, 50, [[0, 10], [2, 16], [6, 18], [11, 18]], 8), shape), 0x09090a);
  const cushion = [[0.94, 12], [0.995, 15], [1, 18], [0.991, 20], [0.965, 23], [0.926, 26], [0.84, 29], [0.73, 31], [0.61, 32.4], [0.45, 34], [0.3, 34.6], [0.15, 35], [0.03, 35.1]];
  function contour(t: number, size: number, z: number) {
    const x = Math.cos(t * TAU), y = Math.sin(t * TAU);
    const k = size * (Math.abs(x) ** 3.45 + Math.abs(y) ** 3.45) ** (-1 / 3.45);
    return shape(97 * k * x, 73 * k * y, z);
  }
  const cover = skin(cushion.map(([size, z]) => range(47).map(t => contour(t * 47 / 48, size, z))), true, true);
  part(wheel, m.vinyl, cover, 0x46413f);
  part(wheel, m.rubber, tube(range(52).map(t => contour(t, 0.966, 23)), 0.89, 5), 0x211e1d);
  const seam = range(32).map(t => {
    const x = (t - 0.5) * 148, y = -32 + 16 * (x / 74) ** 2;
    const r = (Math.abs(x / 97) ** 3.45 + Math.abs(y / 73) ** 3.45) ** (1 / 3.45);
    return shape(x, y, 35.4 - 8.25 * r * r);
  });
  part(wheel, m.rubber, tube(seam, 0.63, 5), 0x191717);
  switches(wheel, m);
  batch(wheel);
  const hands = new Hands(radius, m);
  axis.add(hands.group);
  const fixed = group(dash);
  fixed.position.copy(axis.position);
  fixed.rotation.copy(axis.rotation);
  part(fixed, m.rubber, dial([[54, -110], [60, -84], [58, -67], [54, -64], [53, -58], [49, -52], [0, -52]]), 0x201e20);
  part(fixed, m.vinyl, pad(146, 104, 195, 36, 14).translate(0, 0, -175), 0x353538);
  for (const s of [-1, 1]) {
    const lever = group(fixed, 0, 0, -106, 0, -s * 0.22);
    lever.rotation.z = s * 0.21;
    part(lever, m.trim, tube([[s * 55, 0, 0], [s * 111, 0, 0], [s * 133, 5, 0], [s * 161, 6, 0]], 7, 10, 7), 0x282729);
    const end = group(lever, s * 122, 5, 0, 0, s * Math.PI / 2);
    part(end, m.trim, dial([[7, 0], [11, 5], [13, 23], [12, 25], [13, 27], [14, 44], [13, 46], [14, 48], [14, 59], [12, 62], [0, 64]], 16), 0x313132);
    for (const z of [24, 46]) part(end, m.rubber, dial([[13, z - 1], [13, z + 1]], 16), 0x0b0b0c);
    for (const z of [12, 19, 31, 36, 41, 54]) part(end, m.vinyl, new THREE.BoxGeometry(2, 4, 1.3).translate(-s * 13, 1, z), 0xb4b6aa);
  }
  return { wheel, hands };
}

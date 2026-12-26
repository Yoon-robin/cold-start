import * as THREE from 'three';
import type { Finishes } from './cabin-finish.ts';
import { batch, bend, dial, face, group, pad, part, range, shell, skin, tube, type Point } from './cabin-parts.ts';
import { paint } from './textures.ts';
import { rear } from './cabin-rear.ts';

/** 중립에서 기어봉이 누운 각(rad) */
export const LEVER_TILT = 0.15;

function door(body: THREE.Group, m: Finishes, side: number, back = false) {
  const panel = group(body, side * 743, 0, back ? 1052 : -121, 0, -side * Math.PI / 2);
  if (back) panel.scale.x = .564;
  const run = range(back ? 5 : 15), n = back ? 8 : 16;
  const profile = [[-106, 862], [-103, 881], [-99, 886], [-91, 886], [-87, 882], [-86, 871],
    [-75, 870], [-72, 876], [-68, 884], [-61, 885], [-58, 883], [-56, 873], [-48, 873], [-44, 876],
    [-41, 883], [-39, 886], [-29, 887], [6, 881], [21, 876], [32, 865], [37, 852], [38, 837], [37, 825],
    [36, 822], [33, 821], [33, 814], [36, 811], [37, 776], [36, 744], [32, 704], [33, 605], [36, 535], [26, 413], [20, 289]];
  const edge = (u: number, z: number, h: number): Point => {
    const t = (u - 0.5) * 2;
    return [(u - 0.5) * 1500, h - 8 * t * t + side * t * (back ? -4 : 4), z - 32 * t * t];
  };
  for (const [start, end, c] of [[0, 14, 0x1c1e20], [14, 24, 0x404044], [24, 26, 0x101114], [26, 33, 0x4a4845]]) {
    part(panel, m.vinyl, skin(run.map(u => profile.slice(start, end + 1).map(([z, h]) => edge(u, z, h)))), c);
  }
  part(panel, m.metal, tube(run.map(u => edge(u, 37, 816)), 1.5), 0x938b7d);
  part(panel, m.cloth, pad(924, 224, 28, 68, 9, back ? 1 : 4).translate(0, 678, 33), 0x494340);
  const pin = group(panel, -side * 46, 884, -17, -Math.PI / 2);
  part(pin, m.rubber, dial([[15,-4],[14,1],[10,3],[6,3],[6,0]], n), 0x1a191b);
  part(pin, m.metal, dial([[10,3],[9,4],[7,4],[6,2]], n), 0x827d74);
  part(pin, m.trim, dial([[5,0],[5,23],[6,24],[6,30],[5,32],[0,32]], n), 0x373538);
  part(pin, m.metal, dial([[5,21],[5.4,22],[5.4,24]], n), 0x898783);
  const lock = group(panel, -side * (back ? 297 : 208), 765, 49);
  lock.scale.x = back ? 1.43 : 1;
  part(lock, m.trim, pad(186, 70, 25, 22, 6), 0x262528);
  part(lock, m.rubber, pad(163, 51, 12, 16, 4).translate(0, 0, 10), 0x0c0d0f);
  part(lock, m.metal, bend(pad(118, 19, 18, 9, 4), (x, y, z) => [x, y + 0.0009 * x * x, z + 10 - 0.0024 * x * x]).translate(side * 8, 0, 22), 0x726e69);
  part(lock, m.trim, pad(22, 26, 17, 5).translate(side * 64, 0, 20), 0x474447);
  part(lock, m.trim, pad(6, 17, 2, 1).translate(side * 57, 0, 29), 0x9b3221);
  const rest = group(panel, side * (back ? -41 : 74), 618, 68);
  part(rest, m.rubber, pad(684, 85, 115, 41, 22, back ? 1 : 5), 0x353334);
  part(rest, m.vinyl, pad(471, 42, 104, 19, 16).translate(side * 77, 37, 4), 0x565350);
  if (back) {
    const crank = group(panel, -side * 410, 535, 54);
    crank.scale.x = 1.77;
    crank.rotation.z = side * .65;
    part(crank, m.trim, pad(106, 25, 21, 12, 5).translate(36, 0, 8), 0x272528);
    part(crank, m.rubber, dial([[17, 15], [19, 46], [15, 49], [0, 49]], 12).translate(76, 0, 0), 0x454241);
    return;
  }
  part(rest, m.trim, pad(157, 76, 11, 14, 3).rotateX(-Math.PI / 2).translate(-side * 238, 43, 5), 0x19191b);
  for (const x of [-29, 21]) for (const z of [-16, 16]) {
    part(rest, m.trim, pad(43, 28, 14, 5, 2, 1).rotateX(-1.44).translate(-side * 238 + x, 51, 5 + z), 0x464548);
    part(rest, m.glow, new THREE.BoxGeometry(8, 1, 3).translate(-side * 238 + x, 59, z + 4), 0x64917e);
  }
  const speaker = group(panel, -side * 396, 487, 38);
  part(speaker, m.trim, pad(191, 155, 22, 61, 7), 0x383738);
  for (let i=-10; i<=10; i++) part(speaker, m.rubber, new THREE.BoxGeometry(167 - 0.54 * i * i, 3.4, 2).translate(0, i * 6, 11), 0x141415);
  part(panel, m.rubber, pad(585, 111, 53, 27, 11).translate(side * 60, 416, 39), 0x303033);
  part(panel, m.trim, pad(558, 15, 41, 7, 4).translate(side * 60, 466, 55), 0x171719);
}

function roof(body: THREE.Group, m: Finishes) {
  part(body, m.cloth, skin(range(32).map(t => {
    const x = 660 - t * 1320, d = (x / 660) ** 2;
    return [[-365, 1442], [-344, 1426], [-303, 1415], [-275, 1414], [-221, 1418], [-80, 1430], [100, 1438], [282, 1435], [720, 1430], [970, 1392], [1060, 1350]].map(([z, y]): Point => [x, y - 39 * d, z + 14 * d]);
  })), 0x605d59);
  part(body, m.rubber, tube(range(30).map(t => {
    const x = t * 1260 - 630;
    return [x, 1424 - 38 * (x / 660) ** 2, -348 + 12 * (x / 660) ** 2];
  }), 8, 8), 0x29282a);
  const label = paint(512, 176, g => {
    g.fillStyle = '#8e8980'; g.fillRect(0, 0, 512, 176);
    g.fillStyle = '#d3a84a'; g.fillRect(0, 0, 512, 45);
    g.fillStyle = '#222124'; g.font = 'bold 26px "Malgun Gothic", sans-serif';
    g.fillText('⚠  경 고    AIR BAG', 22, 33);
    g.font = '20px "Malgun Gothic", sans-serif';
    g.fillText('안전벨트를 항상 착용하십시오.', 23, 84);
    g.fillText('어린이는 뒷좌석에 앉히십시오.', 23, 120);
    g.fillRect(22, 143, 454, 2);
  });
  for (const s of [-1, 1]) {
    const visor = group(body, s * 355, 1394, -144, 1.514);
    visor.rotation.y = -s * 0.066;
    part(visor, m.rubber, pad(452, 201, 23, 27, 8, 5), 0x373738);
    part(visor, m.cloth, pad(449, 197, 24, 26, 9, 5).translate(0, 0, 2), 0x827d75);
    part(visor, m.vinyl, shell(431, 180, 20, [[0, 13.8], [1, 14.7], [2, 13.8]]), 0x595751);
    if (s > 0) part(visor, new THREE.MeshBasicMaterial({ map: label, color: 0x555863 }), face(194, 66, 3).translate(0, 0, 14.4));
    else {
      part(visor, m.cloth, pad(29, 193, 10, 5).translate(-113, 0, 14), 0x4a4846);
      const paper = m.trim.clone();
      paper.onBeforeCompile = m.trim.onBeforeCompile;
      paper.map = paint(256, 112, g => {
        g.fillStyle = '#bbb398'; g.fillRect(0, 0, 256, 112);
        g.fillStyle = '#407376'; g.fillRect(0, 10, 256, 5);
        g.fillRect(0, 90, 256, 13);
        g.font = 'bold 32px "Malgun Gothic", sans-serif'; g.fillText('통 행 권', 23, 54);
        g.font = '20px monospace'; g.fillText('03  047218', 22, 80);
      });
      const stub = group(visor, -150, -5, 16);
      stub.rotation.z = -0.094;
      part(stub, m.trim, pad(121, 54, 2, 3).translate(0, 0, -1), 0x3a3430);
      part(stub, paper, face(120, 53, 2).translate(0, 0, .2));
    }
    for (const x of [166, -166]) {
      part(visor, m.trim, tube([[x, 78, 1], [x, 105, 1], [x + 18, 110, 0], [x + 20, 110, -22]], 5, 8, 7), 0x585657);
      part(visor, m.vinyl, pad(38, 24, 20, 9).translate(x + 17, 105, -16), 0x666564);
    }
  }
  const light = group(body, 0, 1411, -127, 1.5);
  part(light, m.vinyl, pad(188, 181, 44, 34, 13, 5), 0x66625d);
  for (const s of [-1, 1]) {
    part(light, m.trim, pad(73, 94, 11, 9, 3).translate(s * 39, 19, 22), 0x302e2e);
    part(light, m.trim, pad(69, 88, 11, 8, 3).translate(s * 39, 19, 24), 0x837f76);
    for (let j=-7; j<=7; j++) part(light, m.trim, new THREE.BoxGeometry(61, 2, 2).translate(s * 39, j * 5 + 19, 30), 0x525155);
    part(light, m.trim, pad(43, 31, 13, 7, 3).translate(s * 32, -53, 24), 0x2e2d2c);
  }
}

function posts(body: THREE.Group, m: Finishes, s: number) {
  const path = (t: number, x: number, z: number): Point => {
    const foot = Math.max(0, 1 - 6 * t);
    return [s * (821 - 207 * t + x * (0.74 + 0.38 * foot) - 6 * Math.sin(t * 3.14)), 869 + 581 * t, -984 + 711 * t + z + foot * 36];
  };
  const profile = [[-32, -24], [-33, -16], [-30, -7], [-21, 14], [-12, 28], [-2, 37], [12, 40], [21, 36],
    [24, 31], [25, 24], [28, 23], [30, 28], [38, 29], [42, 20], [44, -16], [35, -26], [6, -36], [-28, -32], [-32, -24]];
  for (const [i, j] of [[0, 8], [8, 18]]) {
    const post = skin(range(15).map(t => profile.slice(i, j + 1).map(([x, z]) => path(t, x, z))));
    // 기둥이 기본 투영 방향과 거의 나란해서 천의 올이 길게 늘어나요.
    const uv = post.attributes.uv;
    for (let k = 0; k < uv.count; k++) uv.setXY(k, (k % (j - i + 1)) * .09, Math.floor(k / (j - i + 1)) * .48);
    part(body, i ? m.rubber : m.cloth, post, i ? 0x1b1b1e : 0x79746b);
    if (!i) {
      // 고무에 눌린 가장자리와 지붕 밑에는 빛이 덜 닿아요.
      const c = post.attributes.color, fold = [.18, .45, .96, .74, .56, .65, .81, .46, .16];
      for (let k = 0; k < c.count; k++) {
        const t = Math.floor(k / fold.length) / 15;
        const a = fold[k % fold.length] * Math.min(1, t * 5, (1 - t) * 5);
        c.setXYZ(k, c.getX(k) * a, c.getY(k) * a, c.getZ(k) * a);
      }
    }
  }
  part(body, m.vinyl, tube(range(15).map(t => path(t, -21, 14)), 1.55, 6), 0x423f3d);
  part(body, m.trim, skin(range(15).map(t => [
    path(t, -31, -19), [s * (796 - 200 * t), 900 + 540 * t, -996 + 678 * t],
  ])), 0x131417);
  part(body, m.trim, tube(range(12).map(t => path(t, -30, -24)), 6, 8), 0x18181a);
  part(body, m.rubber, tube(range(12).map(t => path(t, 30, 29)), 5, 8), 0x28282c);
  const roll = tube([path(.91, 6, 10), [s * 631, 1407, -264], [s * 641, 1411, -181], [s * 642, 1406, 300], [s * 648, 1383, 950]], 32, 12, 22);
  const uv = roll.attributes.uv;
  for (let k = 0; k < uv.count; k++) uv.setXY(k, uv.getX(k) * 12, uv.getY(k) * 2);
  part(body, m.cloth, roll, 0x605d58);
  part(body, m.trim, tube([path(.89, 22, 22), [s * 655, 1390, -230], [s * 670, 1392, 314], [s * 660, 1363, 944]], 22, 10, 16), 0x202125);
  part(body, m.vinyl, pad(98, 600, 128, 36, 19).rotateZ(s * 0.2).translate(s * 696, 1121, 474), 0x514e4c);
  part(body, m.trim, skin([[-896, 953], [-802, 976], [-713, 928], [-627, 876], [-590, 814]].map(([z, h]) =>
    [[s * 843, 790, z], [s * 833, h - 13, z], [s * 814, h, z], [s * 783, h - 5, z], [s * 749, 797, z]])), 0x27272b);
}

/** 움직이는 기어봉은 묶이지 않게 mm에 따로 붙여 돌려줘요. */
function floor(body: THREE.Group, mm: THREE.Group, m: Finishes): THREE.Group {
  part(body, m.cloth, skin([-797, 797].map(x => [[-765, 598], [-703, 397], [-475, 275], [-100, 255], [1010, 274], [1500, 300], [1500, 920]].map(([z, y]): Point => [x, y, z]))), 0x1c1b20);
  part(body, m.rubber, pad(268, 224, 940, 45, 26, 5).translate(0, 337, -44), 0x383638);
  const tunnel = group(body, 0, 443, -82, -1.48), seat = group(mm, 0, 443, -82, -1.48);
  part(tunnel, m.vinyl, pad(238, 510, 54, 35, 14), 0x393838);
  part(tunnel, m.trim, pad(191, 228, 16, 31, 5).translate(0, 38, 27), 0x1c1c1f);
  part(tunnel, m.metal, shell(161, 180, 24, [[0, 34], [2, 37], [5, 37], [7, 35]]).translate(0, 39, 0), 0x89867f);
  const lever = group(seat, 0, 40, 34, LEVER_TILT);
  const gaiter = dial([[77, 0], [68, 14], [54, 19], [61, 26], [53, 34], [43, 35], [46, 46], [32, 54], [29, 59], [17, 67], [12, 76]], 24);
  part(lever, m.hide, bend(gaiter, (x, y, z) => [x + 3 * Math.sin(y * 0.2), y, z + Math.sin(x * 0.23 + y * 0.12) * 4]), 0x302d2a);
  part(lever, m.metal, dial([[12, 58], [10, 60], [10, 138]], 14), 0x827f79);
  part(lever, m.hide, dial([[12, 119], [17, 122], [27, 158], [31, 169], [31, 179], [28, 187], [22, 191], [0, 192]]), 0x383230);
  part(lever, m.trim, dial([[22, 190], [20, 193], [0, 194]]), 0x151518);
  for (const x of [-9, 0, 9]) part(lever, m.vinyl, new THREE.BoxGeometry(1.6, 18, 1).translate(x, 0, 194), 0xbbbbb4);
  part(lever, m.vinyl, new THREE.BoxGeometry(18, 1.6, 1).translate(0, 0, 194), 0xbbbbb4);
  batch(lever);
  for (const x of [-482, -351, -248]) {
    const pedal = group(body, x, 395, -535, -0.51);
    part(pedal, m.metal, tube([[0, 0, 0], [0, 64, -26], [5, 126, -45]], 8), 0x242426);
    part(pedal, m.rubber, pad(x===-248 ? 48 : 78, 98, 16, 8), 0x28292b);
    for (let j=-3; j<=3; j++) part(pedal, m.trim, new THREE.BoxGeometry(44, 4, 6).translate(0, j * 11, 9), 0x19191c);
  }
  return lever;
}

export function trim(body: THREE.Group, mm: THREE.Group, m: Finishes): { lever: THREE.Group } {
  roof(body, m);
  rear(body, m);
  for (const s of [-1, 1]) {
    door(body, m, s);
    door(body, m, s, true);
    posts(body, m, s);
  }
  return { lever: floor(body, mm, m) };
}

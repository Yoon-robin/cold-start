import * as THREE from 'three';
import type { Finishes } from './cabin-finish.ts';
import { dial, group, part, range, shell, skin, tube, TAU, type Point } from './cabin-parts.ts';

const sides = [-1, 1];

export function rear(body: THREE.Group, m: Finishes): void {
  const { vinyl, cloth, metal, trim, rubber } = m;
  function block(parent: THREE.Group, mat: THREE.Material, color: number, x: number, y: number, z: number,
    w: number, h: number, d: number, r = 10, pitch = 0) {
    const b = Math.min(r * .6, d * .43), a = d / 2;
    part(parent, mat, shell(w, h, r, [[b,-a],[0,b-a],[0,a-b],[b,a]], 1, true).rotateX(pitch).translate(x, y, z), color);
  }

  // 양 끝 단면의 깊이를 50으로 모아 방석과 등받이의 겉감이 틈 없이 닫히게 해요.
  function upholstery(parent: THREE.Group, length: number) {
    const rows = [[0, 7], [.02, 10], [.06, 0], [.22, -7], [.31, -3], [.33, 4], [.34, 4], [.36, -3],
      [.49, -8], [.63, -4], [.65, 3], [.66, 3], [.68, -4], [.84, -6], [.94, 0], [.98, 12], [1, 7]];
    const outline = [[136, 7], [149, -12], [169, -46], [191, -54], [210, -50], [225, -35], [232, -9],
      [232, 67], [225, 88], [204, 101], [136, 104], [0, 105]];
    function point(t: number, x: number, z: number): Point {
      const a = 2 * t - 1, k = a ** 6;
      return [x * (1 - .125 * k - .04 * t), t * length - a * k * Math.max(0, Math.abs(x)-136) * .23,
        50 * k + (1-k) * (z - 13 * Math.sin(5*t))];
    }
    const panel = rows.map(([t, depth]) => [136,127,95,92,90,0,-90,-92,-95,-127,-136].map(x =>
      point(t, x, Math.abs(x)===136 ? 7 : depth - 6 * (x / 136) ** 2)));
    for (const j of [5,10]) for (let x=-119; x<119; x+=8) {
      const [t,z] = rows[j];
      part(parent, cloth, skin([t,t+.0026].map(u => [x+5,x].map(v => point(u, v, z-1.6-6*(v/136)**2)))), 0xb5a58d);
    }
    const fabric = skin(panel);
    part(parent, cloth, fabric);
    // 솔기 골에는 빛이 덜 닿고 가장자리의 두 줄은 날실이 닳아 밝아요.
    const c = fabric.attributes.color;
    panel.forEach((row, j) => row.forEach((_, i) => {
      const shade = [5,6,10,11].includes(j) ? .4 : [.28,1,1,1.55,.72,1][Math.min(i,10-i)];
      c.setXYZ(j * row.length + i, .086*shade, .078*shade, .072*shade);
    }));
    for (const s of sides) {
      const bands = rows.map(([t]) => outline.map(([x,z]) => point(t, s * x, z)));
      part(parent, vinyl, skin(s < 0 ? bands : bands.reverse()), 0x413c39);
      part(parent, rubber, skin(bands.map(row => {
        const [x,y,z] = row[4];
        return [[x,y,z-2],[x+s*2,y,z+1]];
      })), 0x221e1d);
    }
  }

  function head(parent: THREE.Group, y: number) {
    for (const s of sides) {
      const a = 73 * s;
      part(parent, metal, tube([[a,y-35,60],[a,y+92,60]], 7, 10), 0x9e9b90);
      block(parent, trim, 0x212024, a,y,60, 38,10,34);
    }
    const rings = [-1,-.93,-.9,-.88,-.8,-.5,0,.5,.8,.88,.9,.93,1].map(t =>
      range(19).map((u): Point => {
        const a = u * TAU * 19 / 20, b = Math.cos(a), c = Math.sin(a);
        const k = (1 - .55 * t ** 16 - .07 * t ** 2) / (b ** 4 + c ** 4) ** .18;
        return [143*t, y+120+77*b*k, 38+65*c*k-14*t*t-19*b];
      }));
    const cushion = skin(rings, true, true);
    part(parent, cloth, cushion, 0x5a534d);
    // 옆면은 폭 방향으로 투영하면 씨실이 늘어나서 깊이와 높이로 펼쳐요.
    const { uv, color } = cushion.attributes;
    rings.forEach((row, i) => row.forEach(([,b,c], j) => {
      const n = i*20+j;
      if (i<3 || i>9) uv.setXY(n, c/95,b/95);
      if (i===2 || i===10) color.setXYZ(n,.023,.019,.016);
    }));
  }

  for (const s of sides) {
    const x = s * 380;
    const seat = group(body, x, 477, 442, .21);
    upholstery(seat, 554);
    head(seat, 554);
    if (s > 0) {
      upholstery(group(body, x, 507, -60, 1.68), 540);
      block(body, rubber, 0x29282a, x,346,198, 423,145,444,37);
      part(body, trim, dial([[43,0],[44,26],[39,32],[0,32]], 20).rotateY(-1.57).translate(184,486,493), 0x312e2e);
    }

    const post = group(body, s * 696, 1121, 474, 0, -s * Math.PI / 2);
    post.rotateX(.2);
    block(post, trim, 0x222124, 0,0,-29, 141,601,76,19);
    block(body, vinyl, 0x403d3c, s*720,564,474, 99,641,154,19);
    block(post, trim, 0x282629, 0,76,52, 78,139,18,13);
    block(post, vinyl, 0x4a4744, 0,81,68, 66,54,24,13);
    part(post, trim, dial([[14,79],[14,81],[12,83],[0,83]], 16).translate(0,81,0), 0x323133);
    part(post, metal, tube([[-19,68,70],[-33,43,76],[-30,32,80],[30,32,80],[33,43,76],[19,68,70]], 4, 6, 12), 0x77736f);
    part(post, cloth, skin([[36,68],[28,78],[33,86],[-256,119],[-730,200],[-810,202]].map(([y,z]) =>
      [24,-24].map((d): Point => [d,y,z]))), 0x2e2c2d);
    block(body, rubber, 0x231f21, s*151,495,391, 32,126,64,9,.23);
    block(body, vinyl, 0x9e3428, s*151,556,405, 27,13,45,4,.23);

    block(body, rubber, 0x29282a, s*749,297,354, 141,100,2250,28);
    block(body, cloth, 0x343033, s*666,462,1270, 238,442,480,103);
    const pillar: Point[][] = [[840,820,1240,725,1610],[901,789,1223,671,1610],
      [1240,664,965,582,1190],[1400,622,814,541,1000]].map(([y,a,z,b,end]) =>
      [[s*a,y,z],[s*(a-37),y,z+62],[s*b,y,end]]);
    part(body, cloth, skin(s > 0 ? pillar : pillar.reverse()), 0x645e56);
    part(body, rubber, tube([[s*814,866,1230],[s*666,1240,965],[s*640,1383,823]], 13), 0x242326);
    part(body, rubber, tube([[s*666,915,1615],[s*582,1240,1190],[s*541,1360,1044]], 15), 0x242326);
    const back = group(body, x, 724, 1300, .24);
    const rest = group(body, x, 964, 1293, -.14);
    rest.scale.setScalar(.84);
    head(rest, 0);
    part(back, cloth, skin([[-230,-32],[-200,-76],[-80,-82],[-70,-68],[-60,-82],[84,-82],[94,-68],[104,-82],[210,-76],[238,-28]].map(([y,z]) =>
      [218,204,183,0,-183,-204,-218].map((u): Point => [u,y,z+62*(u/218)**16]))), 0x554f4b);
  }
  for (let y=972; y<1334; y+=39) {
    part(body, rubber, skin([y+1.6,y].map(h => sides.map((s): Point =>
      [s*(899-.26*h), h, 2821-1.31*h]))), 0x634637);
  }
  block(body, cloth, 0x4c4641, 0,425,1100, 1300,172,476,67,.09);
  block(body, cloth, 0x413d3c, 0,720,1340, 1320,521,158,55,.24);
  block(body, cloth, 0x353335, 0,889,1505, 1560,78,250);
  block(body, cloth, 0x272529, 0,312,741, 245,116,770,44);
  const mat = group(body, 401, 271, -206, 1.526);
  block(mat, rubber, 0x282629, 0,0,0, 486,560,13,34);
  for (let x=-200; x<=200; x+=20) part(mat, rubber, skin([236,-236].map(y =>
    [x,x+5].map((a): Point => [a,y,-8]))), 0x171619);
  block(body, vinyl, 0x7b8378, 0,957,1492, 212,60,83);
  part(body, cloth, skin([[-69,987,0],[-44,1002,9],[9,1022,-16],[58,987,7]].map(([x,y,z]) =>
    [[x,986,1480],[x,y,1481+z]])), 0xd4cdbc);
  const blanket = group(body, 359, 530, 1026, .09, -.19);
  for (let i=0; i<3; i++) block(blanket, cloth, 0x693936, i*i*4,i*32,5*i, 358,39,245,19);
  for (const x of [-122,-108,145,155]) block(blanket, cloth, 0xac8670, x,84,10, 6,2,227,1);
}

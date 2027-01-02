import { Batch, frost, iron, V, type Frame } from './fixtures.ts';
import { Float32BufferAttribute } from 'three';

/** 겨울 구경꾼의 외투. 절반은 검정, 남색, 잿빛이고, 사진처럼 일곱에 하나는 빨강, 열에 하나는 형광 노랑이에요. */
export const coats = [0x2c2f37, 0x2f3850, 0x992f26, 0x41454e, 0x27395a, 0x9da23c, 0x31353f, 0x30598c, 0x70757d, 0x4c3b34, 0xa93a2c, 0x3a3e47, 0xa07c40, 0x3c4254, 0x3b5e60, 0x7d2637, 0x2a2d33, 0xb4b6ae, 0x46535f, 0xb25c34, 0x5a5342, 0x8698ad, 0x343a45, 0x8f9a45, 0x35567a, 0x4b5144];
const dark = 0x202230, black = 0x161720, wool = 0xc64b32, shell = 0xffffff;
const local: Frame = (x, y, z = 0) => new V(x, y, z);
type Ring = [number, number, number, number ? , number ? , number ? ];

// 옷감과 관절은 따로 표시해요. 장갑에 쥔 물건도 손목과 함께 돌아가요.
export function spectator(pose: number) {
  const b = new Batch(), parts: number[] = [];
  let arm = 0;
  function mark(kind = 0) {
    while (parts.length < b.size * 2) parts.push(kind, arm);
  }
  function loft(color: number, n: number, rows: Ring[], kind = 0) {
    for (let j = 0; j < rows.length; j++) {
      const [y, w, d, z = 0, x = 0, shade = 1] = rows[j], start = b.size;
      for (let i = 0; i < n; i++) {
        const a = i * Math.PI * 2 / n, k = start + i, l = start + (i + 1) % n;
        b.vertex(local(x + w * Math.sin(a), y, z + d * Math.cos(a)), color, 0, 0, shade * (.82 + .18 * Math.cos(a)));
        if (j) b.join(k - n, l - n, l, k);
      }
    }
    mark(kind);
  }
  for (const s of [-1, 1]) {
    const x = s * (.094 + .012 * (pose % 3)) + (s > 0 ? .014 : 0), step = s * (pose % 2 ? -.044 : .067);
    loft(black, 5, [[-.025, .086, .154, step + .04, x], [.071, .086, .157, step + .04, x], [.116, .077, .093, step, x], [.21, .075, .08, step, x]]);
    // 겨울 바지는 두툼해서 두 다리가 거의 맞닿아요.
    loft(0x3d424e, 6, [[.136, .1, .108, step, x, .5], [.21, .106, .116, step, x], [.36, .101, .108, step * .6, x * .96],
      [.45, .098, .112, .042 + step * .5, x * .95, .68], [.5, .11, .118, .04 + step * .5, x * .94], [.75, .124, .136, 0, x * .82], [.882, .09, .1, 0, x * .7, .4]], 2);
  }
  const body: Ring[] = [[.78, .17, .115, 0, 0, .4], [.81, .229, .161]];
  for (let i = 1; i < 5; i++) {
    const w = .218 - .012 * Math.sin(i * 1.3), y = .91 + .11 * i;
    body.push([y - .055, w + .01, .166, .007, 0, .93], [y, w, .15, .01, 0, .74]);
  }
  body.push([1.375, .213, .163, .01], [1.43, .158, .132, .012], [1.475, .08, .08]);
  loft(shell, 7, body, 1);
  loft(0x272735, 6, [[1.32, .1, .085, -.105], [1.4, .175, .126, -.085], [1.52, .146, .118, -.066], [1.56, .07, .055, -.04]], 3);
  loft(0xb98d78, 8, [[1.47, .055, .061, .087, 0, .45], [1.515, .086, .097, .065], [1.6, .102, .117, .051], [1.68, .091, .104, .041, 0, .32]]);
  loft(wool, 6, [[1.385, .139, .145, .037, 0, .55], [1.432, .149, .153, .043], [1.492, .124, .138, .04]], 4);
  loft(dark, 7, [[1.628, .111, .129, .035], [1.662, .117, .134, .037], [1.673, .105, .119, .037, 0, .48], [1.739, .084, .097, .032], [1.77, .025, .03, .03]], 5);
  loft(0xe7dec6, 5, [[1.738, .018, .018, .027], [1.78, .052, .052, .027], [1.825, .003, .003, .027]], 6);
  loft(0x343336, 5, [[.977, .118, .06, -.155], [1.028, .146, .103, -.178], [1.298, .155, .106, -.167], [1.357, .095, .06, -.161]], 7);
  for (const s of [-1, 1]) {
    const strap = (edge: number, y: number, z: number) => local(s * (.151 + edge * .022), y, z);
    for (const [a, h, z, d] of [[1.012, 1.31, .139, .15], [1.31, 1.451, .15, .088]]) {
      b.quad(strap(-1, a, z), strap(1, a, z), strap(1, h, d), strap(-1, h, d), 0x242327);
    }
  }
  mark(7);
  b.box(local, 0xecfaff, 0, 1.652, .175, .064, .035, .026); mark(8);
  for (const s of [-1, 1]) {
    arm = s;
    const up = pose === 1 || (pose >= 3 && s > 0);
    const film = pose === 2;
    const shoulder = local(.2 * s, 1.35, .018);
    const elbow = up ? local(.358 * s, 1.565, .151) : film ? local(.234 * s, 1.194, .25) : local(.263 * s, 1.06, .013);
    const hand = up ? local(.418 * s, 1.866 + s * .032, .217) : film ? local(.081 * s, 1.493, .323) : local(.144 * s, .955, .119);
    const path = [shoulder.clone().lerp(elbow, -.21), shoulder, shoulder.clone().lerp(elbow, .74), elbow, elbow.clone().lerp(hand, .32), hand];
    for (let j = 0; j < path.length; j++) {
      const axis = path[Math.min(5, j + 1)].clone().sub(path[Math.max(0, j - 1)]).normalize();
      const right = new V(1, 0, 0).cross(axis).normalize(), up = axis.clone().cross(right);
      const start = b.size, r = [.025, .112, .092, .089, .083, .061][j];
      for (let i = 0; i < 6; i++) {
        const a = i * Math.PI / 3, k = start + i, l = start + (i + 1) % 6;
        b.vertex(path[j].clone().addScaledVector(right, r * Math.cos(a)).addScaledVector(up, r * Math.sin(a)), shell, 0, 0, j === 3 ? .65 : .96);
        if (j) b.join(k - 6, l - 6, l, k);
      }
    }
    mark(1);
    const { x, y, z } = hand;
    loft(black, 5, [[y - .084, .035, .03, z, x], [y - .023, .062, .067, z, x], [y + .048, .057, .057, z, x], [y + .083, .022, .02, z, x]]);
    if (s < 0) continue;
    if (film) {
      b.box(local, black, 0, 1.523, .339, .152, .083, .019); mark(9);
      b.box(local, 0xb9dfff, 0, 1.523, .327, .14, .074, .008); mark(10);
      b.box(local, black, 0, 1.561, .292, .212, .149, .105);
      b.rod(local(0, 1.56, .34), local(0, 1.56, .595), .066, black, 7, .088, true);
      b.box(local, 0xf1f4ff, 0, 1.687, .31, .104, .063, .051); mark(11);
    } else if (pose === 1) {
      b.rod(local(x, y - .12, z), local(x, y + .08, z), .016, black, 5);
      b.rod(local(x, y - .235, z), local(x, y - .11, z), .086, 0xd7a450, 6, .044, true);
      b.rod(local(x, y - .27, z), local(x, y - .21, z), .018, iron, 5);
      mark(15);
    } else if (pose === 3) {
      b.rod(local(x, 1.24, z), local(x, 2.84, z), .015, 0xb7a180, 5);
      // 체커기예요. 빨강은 밝은 칸이고 빛깔은 crowd.ts가 정해요. 두세 색을 띠로 나누면 어느 나라의 국기로 읽혀요.
      for (let j = 0; j < 3; j++) for (let i = 0; i < 6; i++) {
        const point = (k: number, h: number) => local(x + k * .175, 2.216 + h * .197 - k * .037, z + .084 * Math.sin(k * 1.56));
        b.quad(point(i, j), point(i + 1, j), point(i + 1, j + 1), point(i, j + 1), (i + j) % 2 ? 0xff0000 : 0);
      }
      mark(12);
      arm = 0;
      b.box(local, black, -.132, 1.335, .148, .074, .123, .045);
      b.rod(local(-.143, 1.382, .15), local(-.16, 1.526, .15), .009, black, 4); mark(13);
    } else if (pose === 4) {
      b.rod(local(x, y - .11, z), local(x, y + .202, z), .026, wool, 6, .024, true); mark(23);
      b.rod(local(x, y + .126, z), local(x, y + .148, z + .245), .027, 0xffcb26, 7, .102, false);
      b.disc(local(x, y + .148, z + .238), local(x, y + .148, z + .26), .089, 0x6b310f, 7); mark(14);
    }
  }
  // 장화가 눌러 밀어낸 눈. 이것이 없으면 사람이 눈 위에 떠 보여요.
  arm = 0;
  loft(frost, 7, [[-.1, .52, .5, .03, .01, .9], [.055, .36, .34, .03, .01, .95], [.075, .25, .24, .03, .01, .34], [.05, .01, .01, .03, .01, .2]], 16);
  const g = b.geometry();
  const { position, color } = g.attributes;
  for (let i = 0; i < b.size; i++) {
    const y = position.getY(i), kind = parts[i * 2];
    position.setZ(i, position.getZ(i) + .064 * Math.max(0, y - .94));
    if (kind === 1 && !parts[i * 2 + 1] && position.getX(i) === 0) color.setXYZ(i, .66, .66, .66);
  }
  g.setAttribute('part', new Float32BufferAttribute(parts, 2));
  return g;
}
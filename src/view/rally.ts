import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CAR } from '../sim/car.ts';
import { clamp, lerp, noise1, noise2, smoothstep } from '../sim/random.ts';
type Point = readonly [number, number, number];
type Hue = number | ((x: number, y: number, z: number) => THREE.Color);

// 같은 면의 이웃끼리만 법선을 나눠야 모서리에서 반사광이 꺾여요.
function grid(cols: number, rows: number, point: (u: number, v: number) => Point, flip = false): THREE.BufferGeometry {
  const count = (cols + 1) * (rows + 1), xyz = new Float32Array(count * 3), uv = new Float32Array(count * 2);
  const indices = new Uint16Array(cols * rows * 6);
  let next = 0;
  for (let j = 0; j <= rows; j++) for (let i = 0; i <= cols; i++) {
    const k = j * (cols + 1) + i;
    xyz.set(point(i / cols, j / rows), k * 3);
    uv[k * 2] = i / cols;
    uv[k * 2 + 1] = j / rows;
    if (i && j) {
      const a = k - cols - 2, b = a + 1, d = k - 1;
      indices[next++] = a;
      indices[next++] = flip ? d : b;
      indices[next++] = flip ? b : d;
      indices[next++] = b;
      indices[next++] = flip ? d : k;
      indices[next++] = flip ? k : d;
    }
  }
  const g = new THREE.BufferGeometry().setIndex(new THREE.BufferAttribute(indices, 1)).setAttribute('position', new THREE.BufferAttribute(xyz, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  // 격자의 대각선 방향이 차체에 사선으로 비치지 않도록 두 축의 접선으로 법선을 구해요.
  const normals = new Float32Array(xyz.length), across = new THREE.Vector3(), up = new THREE.Vector3(), p = new THREE.Vector3();
  for (let j = 0; j <= rows; j++) for (let i = 0; i <= cols; i++) {
    const k = j * (cols + 1) + i, left = k - Number(i > 0), right = k + Number(i < cols);
    const below = j ? k - cols - 1 : k, above = j < rows ? k + cols + 1 : k;
    across.fromArray(xyz, 3 * right).sub(p.fromArray(xyz, 3 * left));
    up.fromArray(xyz, 3 * above).sub(p.fromArray(xyz, 3 * below));
    // 회전체의 꼭짓점에서는 한 줄 안쪽의 접선을 써요.
    if (!across.lengthSq()) {
      const step = j ? -cols - 1 : cols + 1;
      across.fromArray(xyz, 3 * (right + step)).sub(p.fromArray(xyz, 3 * (left + step)));
    }
    (flip ? up.cross(across) : across.cross(up)).normalize().toArray(normals, 3 * k);
  }
  return g.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
}

/** 색을 입히고, 한 덩어리로 합칠 수 있게 속성을 맞춰요. */
function tint(g : THREE.BufferGeometry, hue : Hue, gloss = hue === PAINT ? 1 : hue === STEEL ? .55 : hue === CARBON ? .36 : 0) : THREE.BufferGeometry {
  const at = g.getAttribute('position'), color = new Float32Array(at.count * 3);
  if (typeof hue === 'number') {
    const flat = new THREE.Color(hue);
    for (let i = 0; i < at.count; i++) flat.toArray(color, i * 3);
  } else {
    for (let i = 0; i < at.count; i++) hue(at.getX(i), at.getY(i), at.getZ(i)).toArray(color, i * 3);
  }
  if (!g.hasAttribute('uv')) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(at.count * 2), 2));
  g.setAttribute('uv1', new THREE.BufferAttribute(new Float32Array(at.count * 2), 2));
  for (let i = 0; i < at.count; i++) g.attributes.uv1.setXY(i, .91, .055);
  g.setAttribute('gloss', new THREE.BufferAttribute(new Float32Array(at.count).fill(gloss), 1));
  return g.setAttribute('color', new THREE.BufferAttribute(color, 3));
}

const mix = (from: number, to: number, t: number) => new THREE.Color(from).lerp(new THREE.Color(to), t);
const box = (w: number, h: number, l: number, x: number, y: number, z: number, hue: Hue) => tint(new THREE.BoxGeometry(w, h, l).translate(x, y, z), hue);
// 평평한 가운데는 한 칸으로 두고 양 끝에만 곡률을 줘요.
function rounded(w: number, h: number, l: number, x: number, y: number, z: number, hue: Hue, r: number) {
  const g = new THREE.BoxGeometry(w,h,l,3,3,3);
  const {position,normal} = g.attributes;
  const size = new THREE.Vector3(w,h,l).multiplyScalar(.5), p = new THREE.Vector3(), n = new THREE.Vector3();
  for (let i = 0; i < position.count; i++) {
    p.fromBufferAttribute(position,i);
    n.set(0,0,0);
    for (const axis of ['x','y','z'] as const) {
      const sign = Math.sign(p[axis]);
      if (Math.abs(p[axis]) > size[axis]*.9) n[axis] = sign;
      p[axis] = sign*(size[axis]-r);
    }
    n.normalize();
    p.addScaledVector(n,r);
    position.setXYZ(i,p.x,p.y,p.z);
    normal.setXYZ(i,n.x,n.y,n.z);
  }
  return tint(g.translate(x,y,z),hue);
}
const pair = (build: (side: number) => THREE.BufferGeometry[]) => [-1, 1].flatMap(build);
/** 번호판 숫자의 획. 칸은 가로 4, 세로 7이에요. */
const DIGITS: readonly number[][] = [
  [0, 1, 0, 6, 1, 7, 3, 7, 4, 6, 4, 1, 3, 0, 1, 0, 0, 1],
  [.6, 5.6, 2, 7, 2, 0],
  [0, 6, 1, 7, 3, 7, 4, 6, 4, 5, 0, .3, 4, .3],
  [0, 6.5, 1, 7, 3, 7, 4, 6, 4, 4.5, 2, 3.7, 4, 3, 4, 1, 3, 0, 1, 0, 0, .6],
  [3, 0, 3, 7, -.3, 2, 4.2, 2],
  [4, 7, .4, 7, 0, 3.8, 1, 4.3, 3, 4.3, 4, 3.3, 4, 1, 3, 0, 1, 0, 0, .7],
  [3.7, 6.6, 3, 7, 1, 7, 0, 5.5, 0, 1, 1, 0, 3, 0, 4, 1, 4, 3, 3, 4, 1, 4, 0, 3],
  [0, 7, 4, 7, 1, 0],
  [1, 3.7, 0, 4.7, 0, 6, 1, 7, 3, 7, 4, 6, 4, 4.7, 3, 3.7, 1, 3.7, 0, 2.7, 0, 1, 1, 0, 3, 0, 4, 1, 4, 2.7, 3, 3.7],
  [.3, .4, 1, 0, 3, 0, 4, 1.5, 4, 6, 3, 7, 1, 7, 0, 6, 0, 4, 1, 3, 3, 3, 4, 4],
];

export const MY_NUMBER = '27';
const PAINT = 0xffffff, ICE = 0xa9b8ca, NAVY = 0x16223a, RED = 0xa3170f, STEEL = 0x818891, CARBON = 0x171a21, BLACK = 0x080910, GLASS = 0x182231;
const F = -1.893, B = 2.008;
/** 차체 아랫단의 높이(m)와, 그보다 들린 뒤범퍼 아랫단. 랠리차는 뒤에서 흙받이와 까만 밑바닥이 다 보여요. 옆과 같은 높이로 내리면 눈 위에 배를 깔고 떠 가는 것 같아요. */
const HEM = .18, TAIL = .31;
export const HALF_TRACK = .8325;
const axles = [-CAR.front, CAR.rear];
type Geo = THREE.BufferGeometry;
type Surface = (u: number, v: number) => Point;
type Print = (x: number, y: number, z: number, u: number, v: number) => number[];
const sidePrint: Print = (_, y, z) => [500 + 235 * z, 264 - 235 * y];
const hoodPrint: Print = (x, _, z) => [236 + 220 * x, 290 + 210 * (z + 2)];
const endPrint = (s: number): Print => (x, y) => [s > 0 ? 750 + 220 * x : 236 + 220 * x, (s > 0 ? 530 : 780) - 210 * y];
const label = (x: number, y: number, w: number, h: number): Print => (_a, _b, _c, u, v) => [x + w * u, y + h * (1 - v)];

// 판 안의 좌표는 성에와 물방울에 남겨 두고, 랩은 차체에 투영해요.
function print(g: Geo, project: Print) {
  const {position: p, uv, uv1} = g.attributes;
  for (let i = 0; i < p.count; i++) {
    const [x, y] = project(p.getX(i), p.getY(i), p.getZ(i), uv.getX(i), uv.getY(i));
    uv1.setXY(i, x / 1024, 1 - y / 1024);
  }
  return g;
}

function sheet(n: number, m: number, f: Surface, flip: boolean, color: number, project?: Print, shine?: number) {
  const g = tint(grid(n, m, f, flip), color, shine);
  return project ? print(g, project) : g;
}
let wrap: THREE.CanvasTexture | undefined;
export function livery() {
  if (wrap) return wrap;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1024;
  const c = canvas.getContext('2d')!;
  const navy = '#16223a', ice = '#a9b8ca', blue = '#33588c', red = '#b8231a', ink = '#0a0d15';
  function rect(color: string, ...r: [number, number, number, number]) {
    c.fillStyle = color; c.fillRect(...r);
  }
  function cut(color: string, ...p: number[]) {
    c.fillStyle = color; c.beginPath();
    for (let i = 0; i < p.length; i += 2) c.lineTo(p[i], p[i + 1]);
    c.fill();
  }
  /** 경계를 따라가는 가는 줄. 넓은 빨강은 장난감 같고, 진짜 차에도 선으로만 있어요. */
  function line(color: string, width: number, ...p: number[]) {
    c.strokeStyle = color; c.lineWidth = width; c.lineJoin = 'miter'; c.beginPath();
    for (let i = 0; i < p.length; i += 2) c.lineTo(p[i], p[i + 1]);
    c.stroke();
  }
  function word(text: string, x: number, y: number, size: number, color = 'white') {
    c.fillStyle = color; c.font = 'italic 900 ' + size + 'px Arial'; c.fillText(text, x, y);
  }
  rect('white', 0, 0, 1024, 1024);
  rect(ice, 0, 0, 1024, 790);
  // 옆: 은청색 위로 감색이 뒤로 갈수록 차올라요.
  cut(blue, 0, 176, 318, 168, 520, 128, 640, 22, 700, 22, 1024, 22, 1024, 240, 0, 240);
  cut(navy, 0, 194, 330, 185, 546, 141, 676, 22, 1024, 22, 1024, 240, 0, 240);
  line(red, 5, 0, 172, 316, 164, 515, 125, 633, 20);
  cut(navy, 0, 0, 96, 0, 128, 74, 60, 140, 0, 150);
  for (const d of [-1, 1]) {
    // 보닛과 앞, 뒤는 좌우가 같아요.
    cut(navy, 236 + d * 92, 280, 236 + d * 230, 280, 236 + d * 230, 552, 236 + d * 176, 552);
    line(red, 4, 236 + d * 86, 280, 236 + d * 170, 552);
    cut(navy, 236 + d * 230, 552, 236 + d * 128, 552, 236 + d * 168, 676, 236 + d * 230, 676);
  }
  rect(navy, 0, 716, 474, 74); line(red, 4, 0, 713, 474, 713);
  rect(navy, 480, 416, 544, 136); cut(blue, 480, 398, 1024, 398, 1024, 416, 480, 416); line(red, 4, 480, 396, 1024, 396);
  rect('#080a0e', 758, 798, 260, 110);
  c.strokeStyle = '#424958'; c.lineWidth = 1.3;
  c.beginPath();
  for (let y = 799; y < 903; y += 4) for (let x = 760; x < 1014; x += 7) {
    const a = x + (y%8 === 3 ? 3.5 : 0);
    c.moveTo(a, y); c.lineTo(a + 3.5, y + 1); c.lineTo(a + 3.5, y + 5); c.lineTo(a, y + 6);
  }
  c.stroke();
  rect(ink, 0, 800, 742, 112);
  word('COLD START', 37, 884, 96);
  // 같은 도안을 무채색으로 남겨 다른 차는 꼭짓점 색만 곱해요.
  c.drawImage(canvas, 0, 0, 1024, 790, 493, 554, 516, 232);
  const grey = c.getImageData(493, 554, 516, 232);
  for (let i = 0; i < grey.data.length; i += 4) {
    const d = grey.data, t = 120 + .48 * d[i] + .26 * d[i + 1];
    d[i] = d[i + 1] = d[i + 2] = t;
  }
  c.putImageData(grey, 493, 554);
  c.clearRect(0, 922, 530, 102);
  // 뒤 번호판
  rect('#b9bcb6', 340, 930, 188, 44); rect('#1d4a9c', 340, 930, 20, 44);
  c.fillStyle = '#17191c'; c.font = '700 36px Arial'; c.fillText('CS 27 R1', 368, 965);
  word(MY_NUMBER, 556, 1012, 112,'#fb5616');
  word(MY_NUMBER, 9, 1008, 99,'#ff921b'); word('YOON', 149, 964, 46); word('HAN', 149, 1009, 46);
  wrap = new THREE.CanvasTexture(canvas);
  wrap.channel = 1; wrap.colorSpace = THREE.SRGBColorSpace; wrap.anisotropy = 4;
  return wrap;
}

function rod(a: Point, b: Point, r: number, hue: number, n = 6) {
  const v = new THREE.Vector3(...b).sub(new THREE.Vector3(...a));
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), v.clone().normalize());
  return tint(new THREE.CylinderGeometry(r, r, v.length(), n, 1, true).applyQuaternion(q)
    .translate(...v.multiplyScalar(.5).add(new THREE.Vector3(...a)).toArray()), hue);
}

function oval(x: number, y: number, z: number, w: number, h: number, l: number, hue: number, n = 10) {
  return tint(new THREE.SphereGeometry(1, n, 6).scale(w, h, l).translate(x, y, z), hue);
}

const waist = (z: number) => .877 + .048 * z - .127 * Math.max(0, -z - .94) ** 2 - .68 * Math.max(0, z - 1.59) ** 2;
const edge = (z: number) => .786 - .04 * (z / 2) ** 4;
const bend = (z: number, x: number) => z - (z < 0 ? .19 : .152) * (Math.max(0, Math.abs(z) - 1.5) / (z < 0 ? .393 : .508)) ** 2 * Math.sign(z) * x ** 4;
const crown = (x: number, z: number) => waist(z) + .049 * (1 - (x / edge(z)) ** 2)+
  .011 * smoothstep(-1.87, -1.62, z) * (1 - smoothstep(-1.16, -.94, z)) * Math.max(0, 1 - Math.abs(Math.abs(x) - .318) / .09);
const cheek = (z: number) => .832 + (z > 0 ? .079 : .057) * smoothstep(1.72, 1.89, Math.abs(z)) + .1005 * Math.max(...axles.map(a => 1 - smoothstep(.373, z>a ? .409 : .518, Math.abs(z - a))));
/** 옆구리의 선. 앞바퀴 위에서 문을 지나며 뒷바퀴 위로 흘러내려요. */
const ridge = (z: number) => Math.min(waist(z) - .032, lerp(.761 + .049 * (z + 1.2), .741 - .17 * smoothstep(1.593, 1.981, z), smoothstep(-.3, .62, z)));
const flank = (z: number, y: number) => cheek(z) - .028 * ((y - .5) / .35) ** 2 - (z < 0 ? .063 : .018) * smoothstep(1.62, 1.867, Math.abs(z)) * smoothstep(.395, .707, y);
const face = (end: number, x: number, y: number) => bend(end, x) + Math.sign(end) * (.024 * (1 - ((y - .43) / .38) ** 2));
/** 옆판의 단면. 옆구리의 선에서 접지 않고 창 아래까지 굽은 면으로 이어서, 빛이 한 면을 통째로 채우지 않고 선 둘레로 흘러요. */
function section(s: number, z: number, low: number, k: number): Point {
  const h = ridge(z), top = waist(z), start = h - Math.min(.07, .8 * (top - h));
  const t = [0, 0, 0, .28, .5, .74, 1][k], a = (1 - t) ** 2, b = 3.2 * t * (1 - t), c = t * t;
  const y = k < 2 ? lerp(low, start, .54 * k) : (a * start + b * h + c * top) / (a + b + c);
  const x = s * (k < 2 ? flank(z, y) : (a * flank(z, start) + b * flank(z, h) + c * edge(z)) / (a + b + c));
  return [x, y, (z === F || z === B) && k < 6 ? face(z, x, y) : bend(z, x)];
}

function body(own: boolean) {
  const parts: Geo[] = [];
  const rows = own ? [0,1,2,3,4,5,6] : [0,1,2,4,6];
  const row = (v: number) => rows[Math.round(v*(rows.length-1))];
  const inset = (k: number) => k === 6 ? 0 : .036;
  // 모서리를 돌아서도 틈의 폭과 깊이가 같게 범퍼 세 면을 같은 단면으로 접어요.
  const bumper = (n: number, surface: Surface, flip: boolean, project: Print) => {
    const m = rows.length - 1;
    if (!own) return sheet(n, m, surface, flip, PAINT, project);
    const panel = sheet(n, m + 3, (u, v) => {
      const j = Math.round(v * (m + 3));
      if (!j || j > 4) return surface(u, j ? (j - 3) / m : 0);
      const [x, y, z] = surface(u, 1 / m);
      const depth = j === 2 || j === 3 ? .005 : 0;
      const angle = Math.atan2(Math.sign(x) * Math.max(0, Math.abs(x) - .72), Math.max(0, Math.abs(z) - 1.72));
      return [x-depth*Math.sin(angle), y+[-.007,-.002,.002,.007][j-1], z-Math.sign(z)*depth*Math.cos(angle)];
    }, flip, PAINT, project);
    darken(panel, i => i >= 2*(n+1) && i < 4*(n+1));
    return panel;
  };
  for (const s of [-1, 1]) {
    const run = (zs: number[], low: (i: number) => number) => {
      parts.push(sheet(zs.length - 1, rows.length-1, (u,v) => {
        const i = Math.round(u*(zs.length-1)), k = row(v), z = zs[i];
        return section(s,z,low(i),k);
      }, s > 0, PAINT, sidePrint));
    };
    const span = (a: number, b: number, n: number) => {
      // 범퍼의 양 끝은 옆판과 앞뒤 판에 접하는 곡면으로 이어요.
      const end = a === F ? F : b === B ? B : 0, low = end === B ? TAIL : HEM;
      if (end) {
        const inner = end - Math.sign(end)*.045;
        parts.push(bumper(3,(u,v) => {
          const t = end < 0 ? u : 1-u, k = row(v);
          const [x,y,z] = section(s,end,low,k), [ix,iy,iz] = section(s,inner,low,k);
          const ex = x-s*inset(k);
          return [lerp(x,ix,t*t)+(ex-x)*(1-t)**2, lerp(y,iy,t*t),
            lerp(z,iz,t*t)+(face(end,ex,y)-z)*(k===6 ? 0 : (1-t)**2)];
        },s>0,sidePrint));
        if (end < 0) a = inner; else b = inner;
        parts.push(bumper(n, (u,v) => section(s,lerp(a,b,u),low,row(v)), s>0, sidePrint));
        return;
      }
      if (own) {
        // 같은 판 안에서 틈을 파야 비스듬히 봐도 문틈이 끊기지 않아요.
        const seams = [-.72,.332,.978];
        const columns = [a];
        for (const z of seams) {
          const last = columns[columns.length-1];
          if (last !== a) for (let j = 1; j <= 8; j++) columns.push(lerp(last,z-.01,j/9));
          columns.push(z-.01,z-.002,z+.002,z+.01);
        }
        columns.push(b);
        const isGap = (i: number) => i%12 === 2 || i%12 === 3;
        const door = sheet(columns.length-1, rows.length-1, (u,v) => {
          const i = Math.round(u*(columns.length-1)), k = row(v), z = columns[i];
          const height = section(s,z,.18,k)[1];
          const offset = i && i<columns.length-1 ? .068*(waist(z)-height)/(waist(z)-.18) : 0;
          const [x,y,t] = section(s,z-offset,.18,k);
          return [x-s*(isGap(i) ? .005 : 0),y,t];
        },s>0,PAINT,sidePrint);
        darken(door, i => isGap(i % columns.length));
        parts.push(door);
        return;
      }
      run(Array.from({length: n + 1}, (_, i) => lerp(a, b, i / n)), () => .18);
    };
    let last = F;
    for (const a of axles) {
      const n = own ? 26 : 14, r = .357;
      span(last, a - r - .009, 10);
      const zs = [a - r - .009], ys = [.18];
      for (let i = 0; i <= n; i++) {
        const t = Math.PI * i / n;
        zs.push(a - r * Math.cos(t)); ys.push(.31 + r * Math.sin(t));
      }
      zs.push(a + r + .009); ys.push(a > 0 ? TAIL : HEM);
      run(zs, i => ys[i]);
      parts.push(sheet(n + 2, 1, (u, v) => {
        const i = Math.round(u * (n + 2)), y = ys[i], z = zs[i];
        return [s * lerp(flank(z, y), .61, v), y, z];
      }, s < 0, BLACK));
      parts.push(box(.22, .322, .018, 0, 0, 0, 0x14161b).rotateX(-.147).translate(s * .821, .222, a + .353),
        box(.012, .31, .048, s * .93, .499, a + .377, BLACK));
      // 바퀴집과 문 사이로 공기가 빠져나가요.
      const top = a < 0 ? .762 : .718;
      parts.push(sheet(1, 1, (u, v) => [s * (.858 + .076 * u), .222 + (top - .222) * v, a + .412 - .025 * u], s < 0, BLACK));
      if (a > 0) {
        const flare = (u: number, v: number): Point => {
          const z = 1.347 + .556 * u;
          return [s * (.808 + .1295 * v), .75 - .043 * u + .012 * Math.sin(Math.PI * u) - .014 * v, z - .049 * v * u];
        };
        parts.push(sheet(12, 3, flare, s < 0, 0x1b2d57, undefined, 1),
          sheet(10, 2, (u, v) => {
            const [x, y, z] = flare(u, 1);
            return [x, y - v * (.027 + .093 * u * u), z - .042 * v * u];
          }, s < 0, PAINT, sidePrint),
          sheet(2, 2, (u, v) => {
            const [x, y, z] = flare(1, u);
            return [x, y - .122 * (1 - v), z - .042 * (1 - v)];
          }, s < 0, NAVY, undefined, 1));
      }
      last = a + r + .009;
    }
    span(last, B, 7);
    parts.push(box(.009, .544, 3.65, s * .607, .41, .03, BLACK),
      rounded(.176, .041, 1.836, s * .797, .166, .07, CARBON, .014));
    if (!own) for (const z of [-.72, .332, 1.01]) {
      parts.push(sheet(1, 6, (u, v) => {
        const [x, y, a] = section(s, z + .073 * (v - 1) + .005 * u, .188, Math.round(6 * v));
        return [x + s * .006, y, a];
      }, s > 0, BLACK));
    }
    for (const z of [.17, .822]) parts.push(oval(s * .837, .737 + .04 * z, z, .021, .014, .079, 0x7187aa));
    parts.push(sheet(1, 1, (u, v) => [s * .836, .213 + .067 * v, .066 - s * (u - .5) * .97], false, PAINT, label(3, 801, 715, 106), .42));
    if (own) {
      parts.push(sheet(12, 2, (u, v) => {
        const z = -.787 + 1.774 * u;
        return [s * (.874 + .009 * v - .022 * (2 * u - 1) ** 6), .145 + .032 * v, z];
      }, s > 0, CARBON));
      for (const a of axles) parts.push(sheet(26, 4, (u, v) => {
        const t = Math.PI * u, r = .371 - .022 * Math.cos(v * Math.PI / 2), z = a - r * Math.cos(t), y = .31 + r * Math.sin(t);
        return [s * (flank(z, y) + .0045 - .017 * (1 - Math.sin(v * Math.PI / 2)) ** 2), y, z];
      }, s > 0, 0x27262c, undefined, .31));
    }
    if (own) {
      // 바퀴가 던진 눈이 뒷범퍼 옆과 바퀴집 뒤쪽 턱에 뭉쳐 얼어요.
      parts.push(sheet(8, 7, (u, v) => {
        const z = 1.752 + .2 * u, y = TAIL + .008 + .22 * v, puff = Math.sin(Math.PI * u) * Math.sin(Math.PI * v);
        return [s * (flank(z, y) + .004 + .034 * puff * (.4 + .6 * noise2(z * 17, y * 15, 5))), y, bend(z, flank(z, y))];
      }, s > 0, 0xa6b3c2, undefined, -.1));
      for (const a of axles) parts.push(sheet(18, 3, (u, v) => {
        const t = Math.PI * (.66 + .33 * u), lump = noise1(u * 9 + a * 5, 3), r = .345 + .034 * v, z = a - r * Math.cos(t), y = .31 + r * Math.sin(t);
        return [s * (flank(z, y) - .012 + .026 * Math.sin(Math.PI * v) * lump), y, z];
      }, s > 0, 0xa6b3c2, undefined, -.1));
    }
    if (own) parts.push(sheet(26, 2, (u, v) => [s * (.829 + .048 * v), .187 + .013 * Math.sin(v * Math.PI) * (.6 + .43 * noise1(u * 28, 7)), u * 1.56 - .69], s < 0, 0xa6b3c2, undefined, -.1));
  }
  // 밑바닥은 뒷바퀴 축을 지나면서 뒤범퍼까지 비스듬히 들려요.
  parts.push(box(1.32, .083, 3.26, 0, .19, -.23, BLACK), box(1.32, .03, .66, 0, 0, 0, BLACK).rotateX(-.26).translate(0, .245, 1.7));
  for (const z of [F, B]) {
    const hatch = own && z > 0, n = own ? 28 : 14;
    const isGap = (i: number) => i === 4 || i === 5;
    const panel = bumper(n, (u, v) => {
      const k = row(v), [w, y] = section(1, z, z > 0 ? TAIL : HEM, k), x = (2 * u - 1) * (w-inset(k));
      if (hatch) {
        const i = Math.round(n*Math.min(u,1-u)), seam = .544+.15*y;
        const a = Math.sign(x)*(i<3 ? lerp(w-inset(k),seam+.01,i/3) :
          i<7 ? seam+[.01,.002,-.002,-.01][i-3] : (seam-.01)*(14-i)/8);
        return [a,k===6 ? crown(a,z) : y,(k===6 ? bend(z,a) : face(z,a,y))-(isGap(i) ? .005 : 0)];
      }
      return k === 6 ? [x, crown(x, z), bend(z, x)] : [x, y, face(z, x, y)];
    }, z < 0, endPrint(z));
    if (hatch) darken(panel, i => isGap(Math.min(i%(n+1), n-i%(n+1))));
    parts.push(panel);
  }
  parts.push(cover(F, -.94, own ? 'body' : 'simple'), cover(SILL, B, 'simple'));
  return parts;
}

function darken(g: Geo, isGap: (i: number) => boolean) {
  const {color, gloss} = g.attributes;
  for (let i = 0; i < color.count; i++) {
    if (isGap(i)) {
      color.setXYZ(i,.004,.005,.008);
      gloss.setX(i,0);
    }
  }
}

function cover(a: number, b: number, view: 'body' | 'cabin' | 'simple') {
  const seam = view === 'body', n = seam ? 30 : view === 'cabin' ? 24 : 12;
  const isGap = (i: number) => i === 1 || i === 2;
  const g = sheet(n, view === 'simple' ? 5 : 16, (u, v) => {
    const z = lerp(a, b, v), w = edge(z), i = Math.round(n*Math.min(u,1-u));
    const x = seam ? Math.sign(u-.5)*(i<4 ? w-[0,.007,.011,.018][i] : (w-.018)*(15-i)/12) : (u*2-1)*w;
    return [x, crown(x,z)-(seam && isGap(i) ? .004 : 0), bend(z,x)];
  }, true, a < 0 ? PAINT : CARBON, a < 0 ? hoodPrint : undefined);
  if (seam) darken(g, i => isGap(Math.min(i%(n+1), n-i%(n+1))));
  return g;
}

function vents(s: number, own: boolean) {
  const p: Geo[] = [];
  for (const [z, l, x, w] of [[-1.493, .509, .481, .132], [-1.071, .165, .598, .158], [-1.579, .132, 0, .238]]) {
    if (!x && s < 0) continue;
    const vent = (u: number, v: number): Point => {
      const a = s * (x + (u - .5) * w * (.81 + .19 * v) + .069 * (v - .5) * Number(x > 0)), b = z + l * (v - .5);
      return [a, crown(a, b) + .009, bend(b, a)];
    };
    p.push(sheet(own ? 4 : 2, own ? 5 : 3, vent, s > 0, 0x999fa8, label(765, 803, 35, 98), .19));
    if (own) {
      for (const d of [0, 1]) p.push(rod(vent(d, 0), vent(d, 1), .006, CARBON));
      for (const d of [0, 1]) p.push(rod(vent(0, d), vent(1, d), .005, CARBON));
    }
  }
  return p;
}

export function buildBonnet() {
  return mergeGeometries([cover(F, -.94, 'cabin'), ...pair(s => vents(s, true))]);
}

/** 지붕의 뒤 끝과 뒷유리의 아래 끝. 해치백이라 지붕이 뒷바퀴를 지나서 끝나고 뒷유리가 서 있어요. */
const BROW = 1.5, SILL = 1.87;
const mirror = (s: number) => [rod([s * .801, .845, -.445], [s * .919, .871, -.445], .018, CARBON),
  rod([s * .919, .867, -.445], [s * .934, 1.01, -.445], .018, CARBON),
  oval(s * .938, 1.036, -.455, .111, .045, .079, CARBON), oval(s * .938, 1.036, -.387, .094, .034, .009, STEEL)];
const roof = (z: number) => 1.381 - .044 * (z - .32) ** 2 - .024 * smoothstep(1.1, BROW, z) - .026 * (1 - smoothstep(-.063, .176, z));
const pillar = (s: number, v: number) => s < 0 ? lerp(-.94, -.063, v) - .044 * Math.sin(Math.PI * v) : lerp(SILL, BROW, v) + .034 * Math.sin(Math.PI * v);
const post = (z: number, v: number) => lerp(edge(z), .638 - .019 * (z - .4) ** 2, v) + .021 * Math.sin(Math.PI * v);
function cabin(frame: Geo[], panes: Geo[], own: boolean) {
  const n = own ? 16 : 8;
  for (const s of [-1, 1]) {
    const side = (u: number, v: number, lift = 0): Point => {
      const z = lerp(pillar(-1, v), pillar(1, v), u);
      return [s * (post(z, v) + lift), lerp(waist(z), roof(z), v), bend(z, edge(z))];
    };
    const screen = (u: number, v: number): Point => {
      const z = pillar(s, v), q = u * 2 - 1;
      return [q * post(z, v), lerp(waist(z), roof(z), v) + lerp(.049, .039, v) * (1 - q * q),
        bend(z, q * edge(z)) + s * .048 * Math.sin(v * Math.PI) * (1 - q * q)];
    };
    panes.push(sheet(n, n / 2, screen, s < 0, GLASS, undefined, 1.33));
    panes.push(sheet(n, n / 2, side, s > 0, GLASS, undefined, 1.33));
    for (const d of [0, 1]) {
      frame.push(sheet(2, n, (u, v) => side(d ? 1 - .175 * u : .054 * u, v, .004), d ? s < 0 : s > 0, NAVY, undefined, 1));
      frame.push(sheet(n, 2, (u, v) => side(u, d ? 1 - .093 * v : .039 * v, .006), d ? s < 0 : s > 0, d ? NAVY : BLACK, undefined, d ? 1 : .32));
      frame.push(sheet(1, n, (u, v) => {
        const [x, y, z] = screen(d ? 1 - .023 * u : .023 * u, v);
        return [x, y + .003, z + s * .004];
      }, d ? s > 0 : s < 0, BLACK));
    }
    const window = (z: number, v: number, lift: number) => side((z - pillar(-1, v)) / (pillar(1, v) - pillar(-1, v)), v, lift);
    for (const z of [.35, 1.066]) {
      frame.push(sheet(1, n / 2, (u, v) => window(z + .087 * v + .066 * u, v, .009), s > 0, CARBON));
    }
    if (own) frame.push(sheet(8, 4, (u, v) => window(.773 - s * (u - .5) * .573, .125 + .404 * v, .012), false, PAINT, label(0, 922, 328, 101), .05));
    if (s < 0) frame.push(sheet(n, 3, (u, v) => {
      const [x, y, z] = screen(1 - u, .755 + .233 * v);
      return [x, y + .008, z - .009];
    }, false, PAINT, label(0, 800, 730, 111), .25));
    if (own) {
      frame.push(sheet(12, 2, (u, v) => {
        const [x, y, z] = screen(u, .023 * v);
        return [x, y + .005, z + s * .004];
      }, s < 0, BLACK));
      frame.push(sheet(16, 3, (u, v) => {
        const z = lerp(-.063, BROW, u), q = 1 - .117 * v;
        return [s * q * post(z, 1), roof(z) + .039 * (1 - q * q) + .002 + .007 * Math.sin(v * Math.PI), z];
      }, s > 0, NAVY, undefined, 1));
      for (const d of [0, 1]) frame.push(sheet(n, 1, (u, v) => side(u, d ? .904 - .019 * v : .042 + .014 * v, .009), d ? s < 0 : s > 0, BLACK));
      frame.push(sheet(2, n, (u, v) => side(.05 + .011 * u, v, .009), s > 0, BLACK));
      for (const z of [.34, 1.052]) frame.push(sheet(2, 10, (u, v) => window(z + .087 * v + .012 * u, v, .012), s > 0, BLACK));
    }
    if (!own) frame.push(...mirror(s));
  }
  frame.push(sheet(n+4, n, (u, v) => {
    const z = lerp(-.063, BROW, v), i = Math.round(Math.min(u,1-u)*(n+4));
    const q = Math.sign(u-.5)*(i<2 ? 1-.008*i : .979*(1-2*(i-2)/n));
    return [q * post(z, 1), roof(z) + .039 * (1 - q * q) - (i===0 ? .009 : i===1 ? .002 : 0), z];
  }, true, ICE, undefined, 1));
  frame.push(sheet(12, 4, (u, v) => {
    const q = 2 * u - 1, z = -.086 + .428 * v;
    return [.21 * q, 1.354 + .084 * (1 - q ** 6) * (1 - v * v) + .061 * v, z];
  }, true, NAVY, undefined, 1), box(.365, .052, .016, 0, 1.407, -.085, BLACK));
}

const mesh = label(765, 803, 246, 98);
function lip() {
  const p: Geo[] = [];
  for (const [y, h, w, color] of [[.139, .078, .963, 0x101c39], [.19, .021, .962, RED], [.205, .012, .961, CARBON]]) {
    p.push(sheet(24, h > .05 ? 5 : 1, (u, v) => {
      const q = 2 * u - 1, roll = h > .05 ? Math.max(0, 1-5*Math.min(v,1-v)) : 0;
      return [q * w, y + h * (v - .5), -1.997 + .22 * q ** 8 + .018*roll];
    }, true, color, undefined, .85));
    p.push(sheet(24, 1, (u, v) => [w * (2 * u - 1), y + h / 2, -1.997 + .22 * (2 * u - 1) ** 8 + lerp(h > .05 ? .018 : 0, .28, v)], true, color));
    p.push(...pair(s => [
      sheet(5, h > .05 ? 5 : 1, (u, v) => [s * (w - .018 * u * u), y + h * (v - .5), -1.777 + .204 * u + (h > .05 ? .018 * (1-u) * Math.max(0,1-5*Math.min(v,1-v)) : 0)], s > 0, color, undefined, .84),
      sheet(1, 4, (u, v) => [s * (w - .018 * v * v - .125 * u), y + h / 2, -1.777 + .204 * v], s < 0, color),
      sheet(1, 1, (u, v) => [s * (w - .018 - .125 * u), y + h * (v - .5), -1.573], s > 0, color)
    ]));
  }
  return p;
}

function nose(own: boolean) {
  const p: Geo[] = [];
  if (!own) p.push(...lip());
  const grille = (u: number, v: number): Point => [(2 * u - 1) * (.45 + .061 * Math.min(1, v * 4) - .096 * Math.max(0, v * 5 - 4)), .218 + .407 * v, -1.951 + .021 * (2 * u - 1) ** 2];
  p.push(sheet(8, 5, (u,v) => {
    const [x,y,z] = grille(u,v);
    return [x,y,z+.015];
  }, true, 0xf0f2fc, mesh, .18));
  if (own) {
    for (const v of [0,1]) p.push(sheet(12,3,(u,t) => {
      const [x,y,z] = grille(u,v);
      return [x,y+(2*v-1)*.012*Math.sin(t*Math.PI),z+.019-.036*t];
    },v===1,CARBON));
    for (const v of [.29,.64]) p.push(sheet(12,2,(u,t) => {
      const [x,y,z] = grille(u,v);
      return [x,y+.009*t,z+.011-.009*Math.sin(t*Math.PI)];
    },true,CARBON));
  }
  p.push(sheet(16, 3, (u, v) => {
    const q = 2 * u - 1;
    return [.438 * q, .613 + .071 * v + .011 * (1 - q * q), -1.951 + .021 * q * q + .053 * v * v];
  }, true, CARBON));
  for (const s of [-1, 1]) {
    // 보닛과 범퍼에서 따로 꺾이는 반사광이 등 아래로 이어져요.
    p.push(sheet(12, 3, (u, v) => {
      const [x, y, z] = head(s, u, 0);
      return [x, y - .003 - .043 * v, z + .002 + .048 * v];
    }, s < 0, 0x192c5b, undefined, .94));
    p.push(sheet(10, 3, (u, v) => {
      const [x, y, z] = head(s, u, 1);
      return [x, y + .004 + v * (.023 + .066 * (1 - u)), z + .008 + .156 * v];
    }, s > 0, PAINT, hoodPrint));
    p.push(sheet(1, 1, (u, v) => {
      const x = .51 + .065 * u - .024 * v, y = .235 + .253 * v;
      return [s * x, y, -1.917 + .027 * u + .002 * v];
    }, s > 0, BLACK));
    if (own) {
      for (let i = 0; i < 5; i++) p.push(rod([s * .525, .257 + .044 * i, -1.923], [s * .564, .257 + .044 * i, -1.91], .004, CARBON));
      const x = s * .582, z = -1.564;
      p.push(oval(x, crown(x, z) + .006, z, .033, .009, .047, CARBON));
    }
    for (const [a, b] of [[0, .25], [.25, .8], [.8, 1]]) {
      p.push(rod(grille(s < 0 ? 0 : 1, a), grille(s < 0 ? 0 : 1, b), .021, CARBON));
    }
    p.push(...vents(s, own));
    p.push(sheet(8, 3, (u, v) => head(s, u, v, .008), s > 0, BLACK));
  }
  p.push(oval(0, .747, -1.824, .44, .144, .14, CARBON, 20),
    rounded(.73, .144, .075, 0, .767, -1.912, CARBON, .025));
  for (const [x, yaw, pitch] of pods) {
    p.push(bucket(x, yaw, pitch, own ? 20 : 11));
  }
  if (own) for (const x of [-.31, .31]) {
    const foot: Point = [x + .18, crown(x + .18, -.963) + .021, -.963];
    p.push(rod(foot, [x - .11, crown(x - .11, -1) + .028, -1], .007, BLACK),
      rod([x - .29, crown(x - .29, -1) + .024, -1], [x + .211, crown(x + .211, -1) + .024, -1], .009, CARBON));
  }
  if (own) p.push(sheet(24, 3, (u, v) => {
    const x = 1.4 * u - .7, z = -1.022 + v * .081;
    return [x, crown(x, z) + .018 * Math.sin(v * Math.PI) * (.68 + .32 * noise1(33 * u, 1)), z];
  }, true, 0xafbbcc, undefined, -.1));
  return p;
}

function head(s: number, u: number, v: number, offset = 0): Point {
  const x = .447 + .344 * u + .012 * v;
  return [s * x, .581 + .002 * u - .086 * (1 - Math.abs(u - .414) * 1.82) + v * (.038 + .084 * u + .092 * (1 - Math.abs(u - .414) * 1.82)), -1.934 + .024 * u + .05 * u ** 3 + .03 * u * v - .03 * (1 - u) ** 2 + offset];
}

/** 보조등의 [x, 좌우로 겨눈 각, 위아래로 겨눈 각, 세기, 아래에서부터 눈이 낀 높이(m)]. 바깥 둘은 넓게 퍼지는 은은한 등이라 어두워요(own.ts). */
export const pods = [[-.285, .083, -.02, .42, .066], [-.095, .036, .009, 1, .018], [.095, -.043, -.011, .7, .046], [.285, -.072, .024, .62, .026]];

function bucket(x: number, yaw: number, pitch: number, n: number) {
  const profile = [[.075,.105],[.093,.046],[.092,.005],[.085,0],[.078,.002],[.075,.019],[.051,.045],[.001,.061]];
  return tint(grid(n, 7, (u,v) => {
    const [r,z] = profile[Math.round(v*7)], a = u*2*Math.PI;
    return [r*Math.cos(a),r*Math.sin(a),z];
  }, true), (_,y,z) => mix(CARBON, STEEL, z < .003 ? .36 : z < .021 ? 0 : .21 + .14*Math.sin(81*y)), .63)
    .rotateX(pitch).rotateY(yaw).translate(x,.78,-1.995);
}

export function buildHeadlamps() {
  const p = pair(s => [
    sheet(12, 4, (u, v) => head(s, u * .96, .13 + .746 * v), s > 0, 0x10121b),
    sheet(12, 1, (u, v) => head(s, u, .868 + .13 * v, -.003), s > 0, 0xa0bdce),
    sheet(1, 2, (u, v) => head(s, .821 + .063 * u + .094 * v, .16 + .742 * v, -.004), s > 0, 0x829baf)
  ]);
  const lens = (x: number, y: number, z: number, yaw: number, pitch: number, power: number, size: number, snow = 0) => {
    const g = tint(grid(size < 1 ? 12 : 16, 5, (u,v) => {
      const a = u*2*Math.PI, r = [.014,.016,.026,.045,.059,.07][Math.round(5*v)];
      // 광원 둘레를 파서 옆에서 보면 반사판 가장자리가 광원을 가려요.
      const shift = 1 - smoothstep(.2, .8, v);
      return [r*Math.cos(a)+.008*shift, r*Math.sin(a)+.004*shift, v ? .018*v*v : .013];
    }), (a,b,d) => mix(0x0b1320, 0xd8f2ff, clamp(.48 - 19*d + .15*Math.sin(101*b+31*a) + .24*Math.cos(138*Math.hypot(a,b)), .014, 1))
      .multiplyScalar(power * (1 - .86 * smoothstep(-.008, .008, snow - .07 - b + .02 * noise1(40 * a + 9 * x, 3)))));
    const bulb = tint(new THREE.CircleGeometry(.015, 10).rotateY(Math.PI).translate(.008,.004,.013), () => new THREE.Color(2.8,2.5,2.1).multiplyScalar(power));
    p.push(mergeGeometries([g,bulb]).scale(size,size,size).rotateX(pitch).rotateY(yaw).translate(x,y,z));
  };
  for (const [x,yaw,pitch,power,snow] of pods) lens(x,.78,-1.997,yaw,pitch,power,1,snow);
  for (const s of [-1,1]) {
    lens(s*.63,.58,-1.941,-s*.11,0,1,.74);
    lens(s*.53,.567,-1.962,-s*.16,0,.46,.45);
  }
  return mergeGeometries(p);
}

function wing(own: boolean) {
  const p = [box(1.6, .011, .015, 0, 1.312, 2.03, RED)];
  for (const s of [-1, 1]) {
    const fin = (u: number, v: number): Point => {
      const corner = Math.max(0,1-10*Math.min(u,1-u))**2;
      const tip = Math.max(0,1-4*Math.min(v,1-v))**2;
      u += (.5-u)*.045*tip;
      v += (.5-v)*.14*corner;
      const z = 1.6 + .47 * u + .024 * (1 - v), y = 1.09 + .03 * u + v * (.19 + .2 * smoothstep(.05, .455, u) - .018 * u);
      return [s * (.779 + .054 * (1 - v) ** 2 + .014 * u), y, z];
    };
    for (const d of [-1, 1]) p.push(sheet(own ? 16 : 8, 4, (u, v) => {
      const [x, y, z] = fin(u, v); return [x + .006 * d, y, z];
    }, d > 0, CARBON));
    for (const v of [0, 1]) p.push(sheet(1, own ? 16 : 8, (u, t) => {
      const [x, y, z] = fin(t, v); return [x + .012 * (u - .5), y, z];
    }, v > 0, CARBON));
    for (const u of [0,1]) p.push(sheet(2,4,(t,v) => {
      const [x,y,z] = fin(u,v);
      return [x+.012*(t-.5),y,z+.006*(2*u-1)*Math.sin(Math.PI*t)];
    },u===0,CARBON));
    p.push(sheet(6, 3, (u, v) => [s * (.71 + .19 * u), 1.17 + .17 * v - .013 * u, 2.05 - .093 * u * u + .012 * v], s < 0, CARBON),
      sheet(4, 5, (u, v) => [s * (.71 + .19 * u), 1.341 - .013 * u + .011 * Math.sin(Math.PI * v), 1.754 + (.309 - .093 * u * u) * v], s > 0, CARBON),
      sheet(6, 3, (u, v) => [s * .9, 1.157 + .17 * v, 1.758 + .199 * u + .012 * v], s > 0, CARBON));
    p.push(rod([s * .59, 1.02, 1.8], [s * .66, 1.262, 1.9], .03, CARBON));
  }
  for (const [w, y, z, l] of [[1.72, 1.268, 1.86, .33], [1.62, 1.452, 1.95, .235]]) {
    const foil = (u: number, v: number, h: number): Point => [w * (u - .5), y + .041 * (v - .5) + .011 * Math.sin(Math.PI * v) + h, z + l * (v - .5)];
    for (const d of [-1, 1]) p.push(sheet(1, 5, (u, v) => foil(u, v, .023 * d), d > 0, CARBON));
    p.push(sheet(1, 1, (u, v) => [w * (u - .5), y - .049 + v * .112, z + l * .5 + .002 + .012 * v], false,
      y > 1.3 ? PAINT : CARBON, y > 1.3 ? label(0, 800, 726, 112) : undefined, .36));
    p.push(sheet(1, 5, (u, v) => {
      const [x,h,t] = foil(u,0,-.023*Math.cos(v*Math.PI));
      return [x,h,t-.023*Math.sin(v*Math.PI)];
    }, true, CARBON));
  }
  return p;
}

function rear(own: boolean) {
  const p = [rounded(1.5, .112, .115, 0, .366, 2.016, CARBON, .036),
    tint(new THREE.CylinderGeometry(.052, .054, .14, 20, 1, true).rotateX(Math.PI / 2).translate(0, .29, 2.026), STEEL),
    tint(new THREE.CircleGeometry(.051, 20).translate(0, .29, 2.084), BLACK),
    tint(new THREE.RingGeometry(.043, .053, 24).translate(0, .29, 2.097), STEEL)];
  for (const s of [-1, 1]) {
    p.push(box(.363, .072, .016, s * .534, .366, 2.076, BLACK));
    for (const y of [.35, .366, .382]) p.push(box(.355, .007, .024, s * .534, y, 2.083, 0x303640));
    if (own) for (const x of [.19, .5]) p.push(box(.014, .11, .3, s * x, .25, 1.77, BLACK));
    p.push(sheet(12, 4, (u, v) => tail(s, u, v), s < 0, 0x291828, undefined, .64));
    p.push(sheet(12, 2, (u, v) => tail(s, u, .61 + .29 * v, .004), s < 0, 0x808697, undefined, .79));
    // 후미등이 모서리를 감싸며 뒷문까지 가늘어져요.
    p.push(sheet(14, 3, (u, v) => {
      const z = 1.37 + .573 * u, y = .823 + .035 * u - (.025 + .111 * u) * (1 - v);
      const x = lerp(flank(z, ridge(z)) - .016, edge(z), clamp((y - ridge(z)) / (waist(z) - ridge(z)), 0, 1));
      return [s * (x + .015), y, bend(z, x)];
    }, s > 0, 0x361c29, undefined, .62));
  }
  if (own) {
    for (const s of [-1, 1]) {
      p.push(sheet(14, 3, (u, v) => {
        const [x, y, z] = tail(s, u, 1);
        return [x, y - .025 * v, z - .121 * v];
      }, s < 0, 0x262533, undefined, .66));
      p.push(sheet(2, 5, (u, v) => {
        const [x, y, z] = tail(s, 1, v);
        return [x + s * .013 * u, y, z - .12 * u];
      }, s < 0, 0x291624, undefined, .62));
      p.push(sheet(12, 2, (u, v) => {
        const z = 1.407 + .469 * u, y = .808 + .006 * u + .017 * v;
        const x = lerp(flank(z, ridge(z)) - .016, edge(z), clamp((y - ridge(z)) / (waist(z) - ridge(z)), 0, 1));
        return [s * (x + .031), y, bend(z, x)];
      }, s > 0, 0x8e969d, undefined, .69));
    }
    // 번호판은 뒷문의 파인 자리에 붙어 있어요.
    p.push(box(.5, .128, .006, 0, .607, 2.041, 0x11141a), box(.09, .024, .02, 0, .688, 2.04, BLACK),
      sheet(1, 1, (u, v) => [.44 * (u - .5), .555 + .103 * v, 2.046], false, PAINT, label(340, 930, 188, 44), .3));
    p.push(sheet(24, 3, (u, v) => {
      const q = 2 * u - 1;
      return [.724 * q, .428 - .03 * v + .02 * q ** 6, 2.076 - .112 * q ** 6 - .112 * v];
    }, false, CARBON));
  }
  p.push(sheet(20, 3, (u, v) => {
    const x = (2 * u - 1) * .722;
    return [x, .772 + (.128 + .026 * (1 - (x / .722) ** 2)) * v, 2.026 - .126 * x ** 4 - .016 * v];
  }, false, BLACK, undefined, .62));
  if (!own) p.push(...wing(false));
  // 해치와 범퍼 사이의 턱이 아래를 향해 그림자를 드리워요.
  p.push(sheet(24, 4, (u, v) => {
    const q = 2 * u - 1, x = q * .723;
    return [x, .427 + v * .029 + .036 * q ** 6, 2.077 - .112 * q ** 6 - .058 * v * v];
  }, false, 0x172e59, undefined, 1));
  p.push(sheet(24, 2, (u, v) => {
    const q = 2 * u - 1;
    return [.628 * q, .466 + .012 * v + .055 * q ** 6, 2.038 - .042 * q ** 6];
  }, false, 0x660e17));
  return p;
}

function tail(s: number, u: number, v: number, lift = 0): Point {
  const x = .358 + .432 * u - .028 * (1 - v);
  return [s * x, .743 - .034 * u + .022 * u * u + v * (.051 + .127 * u), 2.04 - .136 * x ** 4 + lift];
}

export function buildTails() {
  return mergeGeometries([sheet(20, 1, (u, v) => {
    const x = .866 * (u - .5);
    return [x, .749 + .016 * v, 2.05 - .136 * x ** 4];
  }, false, 0xe02818),
    ...pair(s => [sheet(10, 2, (u, v) => tail(s, u, .093 + .24 * v, .012), s < 0, 0xff2d1c),
      sheet(5, 2, (u, v) => tail(s, .627 + .241 * v + .112 * u, .201 + .659 * v, .012), s < 0, 0xea2016)])]);
}

const plates = new Map<string, Geo>();
export function buildPlates(number: string): Geo {
  const cached = plates.get(number);
  if (cached) return cached;
  const g = mergeGeometries(pair(s => {
    if (number === MY_NUMBER) {
      // 문짝이 눌리면 같이 휘어야 해서 잘게 나누고, 두 겹의 꼭짓점을 맞춰요(crush.ts).
      const layer = (x: number, h: number, w: number): Surface => (u, v) => [s * x, .588 + h * (v - .5), -.387 - s * (u - .5) * w];
      return [sheet(6, 4, layer(.8485, .268, .434), false, 0xf8f8f3), sheet(6, 4, layer(.85, .248, .405), false, PAINT, label(538, 917, 173, 106), .29)];
    }
    const p = [box(.009, .268, .434, s * .844, .588, -.387, 0xf8f8f3)];
    const scale = Math.min(.028, .39 / (number.length * 6));
    for (const [i, digit] of [...number].entries()) {
      const path = DIGITS[Number(digit)];
      for (let j = 2; j < path.length; j += 2) {
        const dx = path[j] - path[j - 2], dy = path[j + 1] - path[j - 1], r = .55 / Math.hypot(dx, dy);
        p.push(sheet(1, 1, (u, v) => {
          const t = u + r * (2 * u - 1), a = r * (2 * v - 1);
          return [s * .852, .588 + scale * (path[j - 1] + dy * t + dx * a - 3.5), -.387 - s * scale * (6 * (i - number.length / 2) + 1 + path[j - 2] + dx * t - dy * a)];
        }, false, 0xed5211));
      }
    }
    return p;
  }));
  plates.set(number, g);
  return g;
}

export function buildDriver(): Geo {
  return mergeGeometries(pair(s => {
    const x = s * .347;
    const p = [oval(x, .775, .221, .207, .322, .146, 0x1a2031),
      oval(x, 1.121, .159, .141, .157, .168, 0x5f6b7e, 18),
      oval(x, 1.121, .038, .129, .081, .073, 0x10121c),
      oval(x, 1.125, .004, .084, .034, .04, 0x7d5a49),
      oval(x, 1.151, -.019, .096, .013, .025, 0x473732),
      oval(x, 1.195, .022, .16, .017, .112, CARBON),
      oval(x, 1.038, .047, .127, .052, .092, 0x4a5464),
      rod([x + .134 * s, 1.091, .133], [x + .04 * s, 1.073, -.054], .009, BLACK),
      oval(x + .04 * s, 1.073, -.054, .025, .019, .016, BLACK),
      oval(x + .137 * s, 1.12, .152, .023, .055, .048, CARBON)];
    for (const d of [-1, 1]) {
      p.push(rod([x + .094 * d, .989, .247], [x + .082 * d, .648, .071], .032, 0xca3828),
        rod([x + .175 * d, .923, .19], [x + .223 * d, .743, -.015], .069, 0x212936),
        rod([x + .223 * d, .743, -.015], [x + .133 * d, .859, -.183], .053, 0x212936),
        oval(x + .133 * d, .859, -.183, .053, .069, .044, 0x444955),
        oval(x + .037 * d, 1.13, -.034, .019, .008, .006, BLACK));
    }
    if (s > 0) p.push(box(.23, .012, .257, x, .786, -.136, 0xdcd9cb));
    return p;
  }));
}

function interior() {
  // 메뉴에서 사람이 내렸을 때도 좌석과 핸들은 남아요.
  const p = [tint(new THREE.TorusGeometry(.164, .016, 6, 20).translate(-.347, .819, -.184), BLACK),
    box(1.43, .141, .294, 0, .805, -.613, BLACK), box(1.39, .041, 2.56, 0, .384, .395, BLACK),
    box(1.47, .117, .75, 0, .821, 1.365, BLACK)];
  for (const s of [-1, 1]) {
    const x = s * .347;
    p.push(box(.433, .742, .115, x, .802, .404, BLACK), box(.289, .122, .105, x, 1.186, .404, BLACK));
    for (const d of [-1, 1]) p.push(oval(x + d * .174, 1.107, .313, .042, .093, .121, 0x171b23));
    const top: Point = [s * .566, 1.299, -.037], back: Point = [s * .557, 1.267, 1.135];
    for (const [a, b] of [[top, back], [top, [-s * .557, 1.267, 1.135]], [top, [s * .711, .815, -.831]],
      [back, [s * .703, .55, 1.477]], [[s * .598, 1.315, .477], [s * .702, .358, .477]],
      [[s * .702, .372, -.728], [s * .698, .911, .791]], [[s * .698, .372, .791], [s * .702, .87, -.728]]] as [Point, Point][]) {
      p.push(rod(a, b, .026, 0x92979c, 8));
    }
    // 문짝이 눌려 들어와도 뚫고 나오지 않게 안쪽에 둬요(crush.ts).
    p.push(box(.056, .454, 1.86, s * .66, .616, .191, BLACK));
  }
  return p;
}

export function buildOwnShell() {
  const frame = interior(), glass: Geo[] = [];
  cabin(frame, glass, true);
  const [mirrorLeft, mirrorRight] = [-1, 1].map((s) => mergeGeometries(mirror(s)));
  return {
    body: mergeGeometries([...body(true), ...nose(true), ...rear(true)]), cabin: mergeGeometries(frame), glass: mergeGeometries(glass),
    /** 세게 부딪히면 떨어져 나가는 것들 */
    parts: { mirrorLeft, mirrorRight, lip: mergeGeometries(lip()), wing: mergeGeometries(wing(true)) },
  };
}

export function buildShell(number?: string): Geo {
  const parts = [...body(false), ...nose(false), ...rear(false)];
  cabin(parts, parts, false);
  if (number) parts.push(buildPlates(number));
  return mergeGeometries(parts);
}

function mixPaint(shell: Geo, hue: number) {
  const {color, gloss, uv1}=shell.attributes, at = shell.attributes.position, c = color.clone(), uv = uv1.clone(), fresh = new THREE.Color(hue), salt = new THREE.Color(0x767c82), mud = new THREE.Color();
  for (let i = 0; i < c.count; i++) {
    if (gloss.getX(i) !== 1) continue;
    const x = uv.getX(i) * 1024, y = (1 - uv.getY(i)) * 1024;
    // 겨울 길을 달린 차라 아래와 뒤로 갈수록 소금기가 말라붙어 있어요.
    const px = at.getX(i), py = at.getY(i), pz = at.getZ(i), spray = .5 + .5 * noise2(pz * 3.1 + px, py * 5.3, 9);
    mud.copy(fresh).lerp(salt, .85 * spray * smoothstep(.95 + .15 * smoothstep(.6, 2, pz), .3, py)).toArray(c.array, i * 3);
    if (y < 790) uv.setXY(i, (493 + 516 * x / 1024) / 1024, 1 - (554 + 232 * y / 790) / 1024);
  }
  const g = new THREE.BufferGeometry().setIndex(shell.index);
  for (const [name, attr] of Object.entries(shell.attributes)) g.setAttribute(name, attr);
  return g.setAttribute('color', c).setAttribute('uv1', uv);
}

const painted = new WeakMap<THREE.BufferGeometry, Map<number, THREE.BufferGeometry>>();
/** 칠만 다른 색으로 바꾼 차체. 모양은 함께 쓰고, 칠에 말라붙은 소금기는 그대로 남겨요. 한 번 칠한 것은 다시 써요. */
export function repaint(shell: THREE.BufferGeometry, hue: number): THREE.BufferGeometry {
  const made = painted.get(shell) ?? new Map<number, THREE.BufferGeometry>();
  painted.set(shell, made);
  if (!made.has(hue)) made.set(hue, mixPaint(shell, hue));
  return made.get(hue)!;
}

/** 차 밑 그늘. 진짜 눈 위의 차는 범퍼 바로 밑이 둘레 눈의 스무 배쯤 어둡고, 반 미터 밖에서 거의 사라져요. */
export function buildShade(): THREE.BufferGeometry {
  // 바퀴 둘레는 촘촘하고 멀수록 성긴 판이에요.
  const g = new THREE.PlaneGeometry(2, 2, 22, 28).rotateX(-Math.PI / 2).translate(0, .023, 0);
  const at = g.getAttribute('position'), colors = new Float32Array(at.count * 4);
  for (let i = 0; i < at.count; i++) {
    const u = at.getX(i), v = at.getZ(i);
    at.setX(i, 1.15 * u + 1.15 * u ** 9);
    at.setZ(i, 2.39 * v + 1.21 * v ** 9);
    const x = Math.abs(at.getX(i)), z = at.getZ(i);
    // 차체를 위에서 본 네모에서 벗어난 거리(m). 안쪽은 0보다 작아요.
    const dx = x - .69, dz = Math.abs(z) - 1.75, away = Math.hypot(Math.max(0, dx), Math.max(0, dz)) + Math.min(0, Math.max(dx, dz)) - .2;
    const under = smoothstep(.42, -.26, away), tread = Math.hypot(Math.max(0, x - .912), (z + (z < 0 ? CAR.front : -CAR.rear)) * .73);
    // 차 옆에서는 차체가 하늘을 가린 만큼 어두워요. 판의 끝에서는 0이 돼요.
    const beside = Math.max(0, away), wall = .5 * (1 - beside / Math.hypot(beside, .95)) * smoothstep(1.42, .8, away);
    colors[4 * i + 3] = Math.max(.965 * (1 - (1 - under) * (1 - wall)), .995 * smoothstep(.19, .066, tread), .94 * smoothstep(.105, -.07, away));
  }
  const uv = g.getAttribute('uv').clone();
  for (let i = 0; i < uv.count; i++) uv.setXY(i, .91, .055);
  return g.setAttribute('uv1', uv).setAttribute('color', new THREE.BufferAttribute(colors, 4));
}

/** 바퀴 하나가 눌러서 밀려 나온 눈. 타이어 옆과 앞에 낮게 쌓이고 바깥으로 갈수록 길에 녹아들어요. 가운데가 타이어가 닿은 자리이고, 색은 가려져 어두운 정도와 짙기예요. */
export function buildBerm(): THREE.BufferGeometry {
  const rings = [0, .3, .36, .42, .52, .64, .8, 1], colors: number[] = [];
  const g = grid(40, rings.length - 1, (u, v) => {
    const turn = u * Math.PI * 2, c = Math.cos(turn), s = Math.sin(turn), far = rings[Math.round(v * (rings.length - 1))];
    const lump = .5 + .5 * noise2(c * 2.6, s * 4.4, 4), fine = noise2(c * 9 + v * 3, s * 15, 6);
    // 앞은 밀려서 높고, 뒤는 밟고 지나간 자리라 낮아요.
    const rise = smoothstep(.2, .4, far) * (1 - smoothstep(.4, .7, far)) * (.018 + .034 * lump) * (1 - .35 * s) + .006 * fine * smoothstep(1, .6, far) * far;
    const dark = lerp(.3, 1, smoothstep(.3, .58, far)), reach = far * lerp(1, .8 + .4 * lump, smoothstep(.4, .8, far));
    colors.push(.62 * dark, .67 * dark, .76 * dark, smoothstep(1, .62, far));
    return [.32 * reach * c, .012 + rise, (s < 0 ? .42 : .6) * reach * s];
  });
  return g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(colors), 4));
}

/** 다져진 눈길에 바퀴가 묻히는 깊이(m). 바닥에 딱 맞춰 세우면 눈 위에 얹어 놓은 것 같아요. */
export const SUNK = 0.022;
/** 휠의 살 개수예요. */
export const SLOTS = 15;
/** 한 장에 이보다 많이 구르면(rad) 살이 다음 살 자리를 지나쳐서 거꾸로 도는 것처럼 보여요. */
export const MOST_ROLL = (0.35 * 2 * Math.PI) / SLOTS;

/** 바퀴 하나. 굴대가 x축이고 바깥쪽이 +x예요. */
export function buildWheel(simple = false): THREE.BufferGeometry {
  const r = CAR.wheelRadius;
  // 단면을 안에서 바깥으로 돌려요. 타이어와 림이 만나는 턱은 따로 꺾어요.
  const turn = (profile: number[][], color: Hue, gloss: number) => {
    const g = grid(simple ? 14 : 36, profile.length - 1, (u, v) => {
      const [x, radius] = profile[Math.round(v * (profile.length - 1))], a = u * Math.PI * 2;
      return [x, radius * Math.cos(a), radius * Math.sin(a)];
    });
    return tint(g, color, gloss);
  };
  const parts = [
    turn(simple ? [[-.094,.001],[-.094,.27],[-.073,r],[.073,r],[.098,.28],[.093,.203]] :
      [[-.094,.001],[-.094,.27],[-.085,.301],[-.067,r],[.066,r],[.082,.306],[.094,.294],[.101,.271],[.099,.233],[.093,.203]],
      (_, y, z) => mix(0x35363b, BLACK, smoothstep(.28, .309, Math.hypot(y,z))), .07),
    turn([[.093,.205],[.106,.2],[.106,.19],[.087,.183],...(simple ? [[.066,.18],[.066,.001]] : [[-.036,.18],[-.036,.001]])],
      x => mix(BLACK, 0x979ea4, smoothstep(.084,.107,x)), .48),
    turn([[.065,.062],[.109,.05],[.109,.024],[.113,.001]], 0x969fa9, .44)
  ];
  for (let i = 0; i < SLOTS; i++) {
    const a = i * 2 * Math.PI / SLOTS;
    const spoke = simple ? box(.023,.144,.014,.087,.119,0,0x8d949a) : sheet(8,1,(u,v) => {
      const angle = Math.PI*2*u;
      return [.088+.013*Math.cos(angle)+.004*v, .047+.146*v, (.007+.003*v)*Math.sin(angle)];
    },true,0x8d949a,undefined,.46);
    parts.push(spoke.rotateX(a));
    if (!simple && i % 3 === 0) parts.push(tint(new THREE.CylinderGeometry(.009, .011, .011, 6).rotateZ(-Math.PI / 2).translate(.111, .038, 0), BLACK).rotateX(a));
  }
  if (!simple) {
    parts.push(turn([[.032,.145],[.032,.083],[.04,.077],[.04,.001]],
      (_,y,z) => mix(0x25262b,0x74787c,smoothstep(.078,.092,Math.hypot(y,z))), .42),
      turn([[.094,.297],[.098,.291],[.097,.286]], 0x7d838b, .05),
      turn([[.099,.195],[.095,.182],[.083,.175]], 0x9ea7af, .08),
      tint(new THREE.BoxGeometry(.024,.106,.048).translate(.049,0,.137), 0x923e22, .17));
  }
  return mergeGeometries(parts);
}

const turn = new THREE.Matrix4();
const lean = new THREE.Matrix4();
/** i번째 바퀴(앞 왼쪽, 앞 오른쪽, 뒤 왼쪽, 뒤 오른쪽)의 자리. steer는 오른쪽으로 꺾은 각, roll은 앞으로 구른 각, bend는 축이 휘어 안으로 누운 정도(0..1)예요. */
export function poseWheel(pose: THREE.Matrix4, i: number, steer: number, roll: number, bend = 0): THREE.Matrix4 {
  const side = i % 2 ? 1 : -1, isFront = i < 2;
  // 왼쪽 바퀴는 돌려 세워서 바깥쪽이 밖을 봐요. 그래서 구르는 쪽도 뒤집혀요.
  pose.makeRotationY((side < 0 ? Math.PI : 0) - (isFront ? steer : 0) - side * 0.12 * bend).multiply(turn.makeRotationX(-side * roll));
  return (bend ? pose.premultiply(lean.makeRotationZ(side * 0.2 * bend)) : pose)
    .setPosition(side * HALF_TRACK, CAR.wheelRadius, isFront ? -CAR.front : CAR.rear);
}

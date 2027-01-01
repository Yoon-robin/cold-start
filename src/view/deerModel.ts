import * as THREE from 'three';
import { paint } from './textures.ts';
import { cast } from './shadows.ts';
import { createRng, lerp, smoothstep as ease } from '../sim/random.ts';

/** 눈의 자리와 바라보는 쪽(head의 눈금) */
export interface Eye { readonly at: THREE.Vector3; readonly way: THREE.Vector3 }
export interface DeerModel {
  readonly group: THREE.Group;
  readonly head: THREE.Object3D;
  /** 그림자를 드리우는 재질 */
  readonly shade: THREE.Material;
  readonly eyes: readonly Eye[];
  readonly legs: readonly Leg[];
  readonly neck: THREE.Object3D;
  readonly ears: readonly THREE.Object3D[];
  readonly bend: (lift: number, pitch: number, flex: number, sway: number) => void;
}
export interface Pose {
  /** 고개를 들고 차를 보는 정도 0..1. 0이면 고개를 숙여 눈을 헤쳐요. */
  alert: number;
  /** 차가 있는 쪽. 몸 앞(-z)이 0이고 오른쪽(+x)이 +예요(라디안). */
  look: number;
  /** 놀란 뒤 지난 시간(초). 안 놀랐으면 null */
  run: number | null;
  /** 놀라서 웅크리는 시간(초). 그 뒤에 speed(m/s)로 뛰어요. */
  crouch: number;
  speed: number;
  now: number;
}

type Leg = THREE.Group & { joints: THREE.Vector3[]; spread: number };
const { sin, cos, PI } = Math;
const coat = 0x695f57, pale = 0xd0c2aa, rust = 0x75523e, dark = 0x211914;

// 단면은 mm로 잡아요. 몸은 코에서 꼬리로, 다리는 위에서 아래로 이어요.
export function buildDeer(): DeerModel {
  const group = new THREE.Group(), material = new THREE.MeshLambertMaterial({ vertexColors: true });
  if (typeof document !== 'undefined') {
    const rng = createRng(73);
    const fur = paint(128, 128, g => {
      g.fillStyle = '#cacaca';
      g.fillRect(0, 0, 128, 128);
      for (let i = 0; i < 4600; i++) {
        const x = rng() * 144 - 16, y = rng() * 144 - 16;
        g.strokeStyle = rng() < .4 ? '#40393242' : '#ffffff66';
        g.beginPath();
        g.moveTo(x, y);
        g.lineTo(x + 3 + rng() * 7, y + 2 + rng() * 4);
        g.stroke();
      }
    });
    fur.wrapS = fur.wrapT = THREE.RepeatWrapping;
    material.map = fur;
    material.color.multiplyScalar(1.45);
  }
  // 가로등 없는 길에서는 새까만 그림자가 몸에 붙어 등처럼 보여요. 바둑판으로 걸러 반만 드리워요.
  const shade = new THREE.MeshDepthMaterial({ side: THREE.BackSide, map: material.map });
  shade.onBeforeCompile = (shader) => { shader.fragmentShader = shader.fragmentShader.replace('void main() {', 'void main() { if (mod(gl_FragCoord.x + gl_FragCoord.y, 2.) < 1.) discard;'); };
  const eyes: Eye[] = [], legs: Leg[] = [], ears: THREE.Object3D[] = [];
  let uv: number[] = [], xyz: number[] = [], rgb: number[] = [], index: number[] = [];
  const rows: DeerModel['bend'][] = [];
  const a = new THREE.Vector3(), b = a.clone(), base = a.clone();
  // 몸과 네 다리만 한 버퍼로 구부려요. 그 뒤에 만드는 목, 머리, 귀는 통째로 돌려요.
  let skin: THREE.BufferGeometry;
  function tube(n: number, rings: number[][], hue = coat, vertical = false, x = 0, leg?: Leg) {
    const start = xyz.length / 3;
    rings.forEach(([u, v, w, h, tint = hue, t], i) => {
      const first = xyz.length / 3, spread = leg ? leg.spread * ease(.5, 2.2, t) : 0;
      for (let j = 0; j < n; j++) {
        const angle = 2 * PI * j / n, c = cos(angle), s = sin(angle);
        const noise = sin(first * 32 + j * 77 + i * 4.1), r = 1 + noise * .022;
        xyz.push(x + spread + w * c * r, vertical ? -u : v + h * s * r, vertical ? v + h * s * r : u);
        const size = skin ? 134 : 214;
        uv.push((vertical ? leg ? v + h * s : w * c : u + w * Math.abs(c) * .36) / size,
          (vertical ? -u - (t || 0) * 132 : v + h * s) / size);
        const color = new THREE.Color(tint);
        if (tint === coat || tint === rust) {
          const light = leg ? -c * Math.sign(x) * ease(.1, 1.65, t) : -s;
          const bib = skin && hue === coat ? ease(15, -145, u) : 1;
          color.lerp(new THREE.Color(pale), ease(.38, .91, light) * (leg ? .42 : .88 * bib)).multiplyScalar(1 - .71 * ease(leg ? -.85 : -.3, -1, light));
        }
        color.multiplyScalar(1 + .21 * noise).toArray(rgb, (first + j) * 3);
        if (i) {
          const k = first + j, l = first + (j + 1) % n;
          index.push(k - n, l - n, k, k, l - n, l);
        }
      }
      if (skin) return;
      rows.push((lift, pitch, flex, sway) => {
        const p = skin.attributes.position;
        let y = v + lift - u * pitch + flex * (1 - Math.min(1.12, u * u / 65000)), z = u * (1 - flex * .002);
        let dy = 0, dz = 1;
        if (leg) {
          const k = Math.min(3, Math.floor(t)), left = leg.joints[k], right = leg.joints[k + 1];
          y = lerp(left.y, right.y, t - k) - u;
          z = lerp(left.z, right.z, t - k) + v;
          const turn = k === 3 ? leg.rotation.x : Math.atan2(right.z - left.z, left.y - right.y) *
            (k === 0 ? .32 : .96 * ease(0, .24, Math.min(t - k, k + 1 - t)));
          dy = sin(turn); dz = cos(turn);
          if (k === 3) {
            const height = y - left.y, depth = z - left.z;
            y = left.y + height * dz + depth * dy;
            z = left.z + depth * dz - height * dy;
          }
        }
        for (let j = first; j < first + n; j++) {
          const d = rest[3 * j + (leg ? 2 : 1)] - v;
          p.setXYZ(j, rest[3 * j] + sway * (leg ? ease(3, 0, t) : 1), y + d * (leg ? dy : 1), z + (leg ? d * dz : 0));
        }
      });
    });
    const end = xyz.length / 3 - n;
    for (let j = 2; j < n; j++) index.push(start, start + j, start + j - 1, end, end + j - 1, end + j);
  }
  function mesh(parent: THREE.Object3D) {
    const g = new THREE.BufferGeometry().setIndex(index);
    g.setAttribute('position', new THREE.Float32BufferAttribute(xyz, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(rgb, 3));
    g.computeVertexNormals();
    const part = new THREE.Mesh(g, material);
    cast(part, 'beam', 'moon');
    part.customDepthMaterial = shade;
    parent.add(part);
    uv = []; xyz = []; rgb = []; index = [];
    return part;
  }
  const root = new THREE.Group();
  root.scale.setScalar(.001);
  group.add(root);
  tube(28, [
    [-327,404,6,13], [-315,394,48,69], [-284,390,83,117], [-241,394,99,129], [-190,400,104,130],
    [-118,408,108,132], [-45,419,106,134], [30,435,100,130], [92,448,96,127], [149,452,107,128],
    [205,451,116,129], [240,455,116,123], [272,456,111,114], [306,459,102,98], [348,451,72,75], [373,447,40,47], [382,445,4,10],
  ]);
  tube(10, [[348,487,22,24], [378,478,25,31], [402,460,18,28], [409,443,2,5,pale]]);
  for (let i = 0; i < 4; i++) {
    const isRear = i > 1, side = i % 2 ? 1 : -1, x = side * (isRear ? 74 : 65);
    const pivot = new THREE.Group();
    // 몸 아래로 끌어온 뒷발은 앞발 바깥을 지나야 해요.
    const leg = Object.assign(pivot, { spread: side * (isRear ? 18 : -15), joints: [pivot.position, a.clone(), a.clone(), a.clone(), a.clone()] });
    legs.push(leg);
    root.add(leg);
    const rings = [
      [-66,0,5,12,coat,0], [-37,0,34,66,coat,0], [0,6,40,88,coat,0],
      [0,15,49,97,coat,.36], [0,22,48,83,coat,.7], [0,20,43,71,coat,.87], [0,15,37,57,coat,1],
      [0,4,28,38,coat,1.23], [0,0,18,22,coat,1.67], [0,0,16,19,coat,1.9],
      [0,0,17,23,coat,2], [0,0,13,15,coat,2.16], [0,0,11,13,coat,2.57],
      [0,0,12,14,coat,2.8], [0,0,15,18,coat,3], [0,-2,13,13,0x69513c,3.5], [0,0,12,12,dark,3.8],
    ];
    if (!isRear) for (let j = 0; j < 8; j++) { rings[j][2] *= .76; rings[j][3] *= .63; rings[j][1] = 0; }
    tube(12, rings, coat, true, x, leg);
    for (const toe of [-8, 8]) tube(7, [[-29,4,5,9,dark,4], [-17,0,8,16,dark,4], [-3,-5,8,22,dark,4], [0,-5,7,19,dark,4]], dark, true, x + toe, leg);
  }
  const rest = xyz;
  skin = mesh(root).geometry;
  skin.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 480, 0), 1100);
  const bend: DeerModel['bend'] = (lift, pitch, flex, sway) => {
    for (let i = 0; i < rows.length; i++) rows[i](lift, pitch, flex, sway);
    const p = skin.attributes.position, normal = skin.attributes.normal, f = skin.index!;
    // computeVertexNormals는 호출마다 임시 벡터를 만들어서 같은 세 벡터로 면적 가중 법선을 더해요.
    normal.array.fill(0);
    for (let i = 0; i < f.count; i += 3) {
      const j = f.getX(i), k = f.getX(i + 1), l = f.getX(i + 2);
      base.fromBufferAttribute(p, j);
      a.fromBufferAttribute(p, k).sub(base);
      b.fromBufferAttribute(p, l).sub(base);
      a.cross(b);
      for (let r = i; r < i + 3; r++) {
        const m = f.getX(r);
        normal.setXYZ(m, normal.getX(m) + a.x, normal.getY(m) + a.y, normal.getZ(m) + a.z);
      }
    }
    skin.normalizeNormals();
    normal.needsUpdate = p.needsUpdate = true;
  };
  tube(20, [[-311,0,8,9], [-280,0,48,53], [-228,3,52,60], [-168,5,60,72], [-99,2,73,90], [-48,0,80,96], [0,6,81,94], [42,8,65,77], [73,9,20,27]]);
  const neck = mesh(root);
  tube(20, [[-177,-34,13,10,pale], [-167,-35,29,24,pale], [-151,-35,35,31,pale], [-132,-30,36,34,0x957962],
    [-100,-18,42,46], [-71,-6,55,63], [-39,0,62,72], [-7,3,59,68,0x725441], [20,5,46,52,coat], [39,7,9,11]],rust);
  tube(12, [[-186,-28,8,6], [-182,-28,23,14], [-173,-29,26,16], [-166,-28,16,10]],dark);
  for (const side of [-1, 1]) {
    const x = side * 52;
    tube(10, [[-102,10,2,3], [-91,13,8,15], [-75,14,14,18], [-57,14,8,14]],0xa0866c,false,side*43);
    tube(12, [[-93,9,3,3], [-87,9,10,10], [-79,9,12,12], [-71,9,10,10], [-65,9,2,2]],0x100b08,false,x);
    eyes.push({ at: new THREE.Vector3(x, 9, -93), way: new THREE.Vector3(0, 0, -1) });
    tube(7, [[51,-134,4,5], [68,-132,3,4], [87,-125,2,3], [100,-115,.5,.5]],0xe7d7b1,true,side*31);
  }
  const head = mesh(root);
  for (const side of [-1, 1]) {
    tube(14, [[-117,3,3,2], [-111,2,19,7], [-98,1,31,11], [-72,0,39,15], [-42,0,34,14], [-18,0,22,13], [6,0,10,8]],0x4b392f,true);
    tube(12, [[-109,-4,5,2,pale], [-94,-8,23,6,pale], [-68,-11,31,8], [-43,-11,25,8], [-19,-10,6,5,pale]],0x946954,true);
    const ear = mesh(head);
    ear.position.set(35 * side, 44, 0);
    ears.push(ear);
  }
  const model = { group, shade, head, eyes, legs, neck, ears, bend };
  poseDeer(model, { alert: 0, look: 0, run: null, speed: 0, crouch: .2, now: 0 });
  return model;
}

// 한 보폭에서의 시점과 발끝의 z, 높이예요. 접지 구간의 기울기는 보폭과 같아야 눈 위에서 밀리지 않아요.
const front = [[0,-310,245], [.17,-494,205], [.37,-554,149], [.52,-510,104], [.61,-444,0], [.78,49,0], [.86,75,132], [1,-310,245]];
const hind = [[0,482,0], [.18,598,138], [.36,556,126], [.55,328,175], [.72,-16,115], [.83,-11,0], [1,482,0]];

export function poseDeer({ group, head, legs, neck, ears, bend }: DeerModel, { alert, look, run, crouch, speed, now }: Pose): boolean {
  const time = run ?? -1, start = ease(0, crouch, time), go = ease(.84, 1, start);
  // 첫 박자를 뒷발로 미는 도중에 맞춰 웅크리기 전후의 접지점을 같게 해요.
  const beat = Math.max(0, time - crouch) * speed / 2.9, phase = (beat + .92) % 1;
  const air = Math.max(0, 1 - ((phase - .2895) / .2895) ** 2);
  const rise = ease(.08, .76, alert) + .09 * sin(PI * ease(.44, 1, alert));
  const breath = sin(now * 4), graze = (1 - Math.min(1, rise)) * (1 - start);
  const lift = 3 * breath - 99 * start + go * (88 + 374 * air - 63 * sin(PI * ease(.64, 1, phase)));
  const pitch = go * .215 * cos(PI * (phase < .62 ? phase / .62 : 1 + (phase - .62) / .38)) - graze * .05;
  const flex = go * (38 * sin(PI * ease(.56, 1, phase)) - 17 * air);
  const weave = go * sin(beat * PI), turn = look * rise * (1 - start) + .15 * weave + .1 * graze * breath;
  const sway = 41 * weave * air + 13 * graze * sin(now * 2.2);
  const nod = graze * (.016 * sin(now * 13) + .01 * breath);
  neck.position.set(sway, 411 + lift + 245 * pitch, -245 + flex * .5);
  neck.rotation.set(lerp(-.849 + 1.95 * rise, .27 + pitch * .5, start) + nod, -turn * .54, 0, 'YXZ');
  head.position.set(0, 0, -284).applyQuaternion(neck.quaternion).add(neck.position);
  head.rotation.set(lerp(-.79 + .65 * rise, -.2 + pitch * .65, start) + nod, -turn, 0, 'YXZ');
  for (let i = 0; i < 2; i++) {
    const side = i * 2 - 1, flick = Math.max(0, sin(now * 3 + i * 4) - .94) * 10;
    ears[i].rotation.set(-.07 + start * .67 + flick + graze * side * .3, -side * (.35 + start * .32), -side * (.6 + graze * .06 + flick * .6), 'YXZ');
  }
  const scrape = now % 2.8;
  let strike = graze > .8 && scrape >= .42 && scrape < .46;
  for (let i = 0; i < 4; i++) {
    const isRear = i > 1, side = i % 2 * 2 - 1, leg = legs[i], joints = leg.joints;
    const z = (isRear ? 235 : -212) * (1 - flex * .002), y = (isRear ? 455 : 422) + lift - z * pitch;
    const paw = i === 0 ? graze : 0;
    const path = isRear ? hind : front, t = (phase + 1 - (isRear ? 0 : side * .031)) % 1;
    let k = 1;
    while (path[k][0] < t) k++;
    const l = path[k - 1], r = path[k], f = (t - l[0]) / (r[0] - l[0]);
    const planted = (isRear ? 250 : -223) + side * 43 - 115 * paw * sin(PI * ease(0, .68, scrape));
    const foot = lerp(planted, lerp(l[1], r[1], f) + side * (isRear ? 43 : -23), go);
    const floor = lerp(70 * paw * sin(PI * ease(0, .42, scrape)), lerp(l[2], r[2], f) + air * 337, go);
    // 위아래 두 뼈를 평행하게 두면 발목까지의 거리만으로 무릎과 비절을 함께 풀 수 있어요.
    const bone = isRear ? 148 : 115, shin = isRear ? 169 : 140;
    const span = Math.hypot(y - floor - 49, foot + 15 - z), d = Math.min(span, 2 * bone + shin - 2);
    const dy = (y - floor - 49) * d / span, dz = (foot + 15 - z) * d / span;
    const along = (1 + (4 * bone * bone - shin * shin) / (d * d)) * .25;
    const across = (isRear ? -1 : 1) * Math.sqrt(Math.max(0, (bone / d) ** 2 - along ** 2));
    leg.rotation.x = ease(8, 105, floor) * (isRear ? 1.16 : .42);
    leg.position.set(side * (isRear ? 74 : 65) + sway, floor + 49 + dy, foot + 15 - dz);
    const drop = dy * along - dz * across, reach = dz * along + dy * across;
    joints[1].set(0, leg.position.y - drop, leg.position.z + reach);
    joints[2].set(0, floor + 49 + drop, foot + 15 - reach);
    joints[3].set(0, floor + 49, foot + 15);
    joints[4].set(0, floor, foot);
    if (go === 1 && (isRear ? t >= .83 && t < .9 : t >= .61 && t < .65)) strike = true;
  }
  if (group.visible) bend(lift, pitch, flex, sway);
  return strike;
}


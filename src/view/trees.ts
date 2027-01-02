import * as THREE from 'three';
import { CELL, type Forest, type Tree } from '../sim/forest.ts';
import { createRng, hash, lerp, noise2, smoothstep, type Rng } from '../sim/random.ts';
import { fetchModel } from './models.ts';
import { TALL, WIDE, birch, brush, grass, paintForest, pine, powder, twigs, type Tile } from './treeTextures.ts';
import { cast } from './shadows.ts';
import list from './trees.json' with { type: 'json' };

type Point = THREE.Vector3;
/** 소나무의 거리 단계 자리에 적는 표시. 소나무 가지는 굵고 짧아서 눈을 이어도 덜 처져요. */
export const PINE = 5;
const LEVELS = ['near', 'mid', 'far'] as const;
type Level = typeof LEVELS[number];
const up = new THREE.Vector3(0, 1, 0);
const radial = (a: number, r = 1, y = 0) => new THREE.Vector3(Math.sin(a) * r, y, Math.cos(a) * r);
const offset = (p: Point, a: number, r: number, y: number) => radial(a, r, y).add(p);

export function model() {
  const positions: number[] = [], normals: number[] = [], uv: number[] = [], colors: number[] = [], indices: number[] = [];
  function vertex(p: Point, n: Point, tile: Tile, u: number, v: number, shade: number, leaf = 0, detail = 0) {
    const [x, y, w, h] = tile;
    positions.push(p.x, p.y, p.z);
    normals.push(n.x, n.y, n.z);
    uv.push((x + 4 + u * (w - 8)) / WIDE, (y + 4 + v * (h - 8)) / TALL);
    colors.push(shade, leaf, detail);
    return positions.length / 3 - 1;
  }
  function quad(a: number, b: number, c: number, d: number) {
    indices.push(a, b, c, c, b, d);
  }
  function build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    g.setIndex(indices);
    return g;
  }
  return { vertex, quad, build };
}
type Model = ReturnType<typeof model>;

/** 줄기는 땅속까지 이어서, 경사와 지형 격자 오차로 밑동이 뜨지 않게 해요. */
function wood(g: Model, path: Point[], radii: number[], sides: number, tile: Tile, isLimb = false, detail = 0) {
  const across = isLimb ? path.at(-1)!.clone().sub(path[0]).cross(up).normalize() : new THREE.Vector3(1, 0, 0);
  const stride = sides + 1;
  let length = 0;
  for (let i = 0; i < path.length; i++) {
    const p = path[i];
    const axis = path[Math.min(path.length - 1, i + 1)].clone().sub(path[Math.max(i - 1, 0)]).normalize();
    const front = across.clone().cross(axis).normalize();
    const side = axis.clone().cross(front);
    if (i) length += p.distanceTo(path[i - 1]);
    const v = isLimb ? Math.min(1, length / 4) : i < 3 && path.length > 3 ? 1 - length / 3.2 : i % 2;
    for (let j = 0; j <= sides; j++) {
      const a = (j / sides - (isLimb ? Math.floor(sides / 2) / sides : 0.5)) * 2 * Math.PI;
      const n = front.clone().multiplyScalar(Math.cos(a)).addScaledVector(side, Math.sin(a));
      const cap = isLimb && n.y > 0.58 ? Math.min(0.024, radii[i] * 0.56) : 0;
      const r = radii[i] * (1 + Math.sin(a * 3 + i * 0.8) * 0.065) + cap;
      const light = isLimb ? 0.65 + n.y * 0.35 : p.y < 0 ? 0.23 : tile === pine ? 0.47 : 0.83;
      const u = isLimb ? 0.5 + a / 8.6 : j / sides;
      const k = g.vertex(p.clone().addScaledVector(n, r), n, tile, u, v, light, isLimb ? 0.5 : 0, detail);
      if (i && j) g.quad(k - stride - 1, k - stride, k - 1, k);
    }
  }
}

export function drift(g: Model, rng: Rng, r: number, near: boolean) {
  const sides = near ? 12 : 6;
  const radii = Array.from({ length: sides }, () => r * (0.76 + rng() * 0.48));
  const rings = near ? [0, 1, 2, 3] : [1, 3];
  for (const i of rings) for (let j = 0; j <= sides; j++) {
    const a = 2 * Math.PI * j / sides;
    const s = radii[j % sides], h = [0.045, 0.19, 0.015, -0.48][i] * r;
    const p = radial(a, [0.12, 0.34, 0.59, 0.91][i] * s, h + 0.14 * (s - r));
    const n = radial(a, [-0.31, 0.1, 0.34, 0.39][i], 1);
    const shade = near ? [0.12, 0.54, 0.91, 0.94][i] : i === 1 ? 0.54 : 0.94;
    const k = g.vertex(p, n, powder, j / sides, i / 3, shade, -1);
    if (i !== rings[0] && j) g.quad(k - sides - 2, k - sides - 1, k - 1, k);
  }
}

function shoot(g: Model, p: Point, a: number, tilt: number, h: number, w: number, tile: Tile, detail = 0) {
  // 잔가지 무늬 위쪽의 빈 공간은 래스터화하지 않아요.
  const trim = tile === grass || tile === brush ? 0.16 : 0.22;
  const top = offset(p, a, h * Math.sin(tilt) * (1 - trim), h * Math.cos(tilt) * (1 - trim));
  function corner(at: Point, side: number, v: number) {
    const pos = offset(at, a + Math.PI / 2, w * side * 0.5, 0);
    return g.vertex(pos, radial(a + side * 0.8, 1, 0.46), tile, (side + 1) / 2, v, 0.88 - v * 0.32, p.y < 0 ? -2 : 1, detail);
  }
  g.quad(corner(p, -1, 1), corner(p, 1, 1), corner(top, -1, trim), corner(top, 1, trim));
}

export function litter(g: Model, seed: number, radius: number, near: boolean) {
  const rng = createRng(seed);
  for (let i = 0; i < (near ? 9 : 3); i++) {
    const a = i * 2.4 + rng(), h = 0.61 + rng() * 0.86;
    const p = radial(a, radius * (0.54 + rng() * 1.04), -0.26);
    const twig = (seed + i) % 3 === 1;
    shoot(g, p, a + rng(), rng() * 0.58, h, h * 1.12, twig ? brush : grass, i < 3 ? 2 : 1);
    if (near && twig) shoot(g, p, a - 0.88, rng() * 0.37, h * 1.18, h, twigs[i % 2], 1);
  }
}

function shrub() {
  const g = model(), rng = createRng(509);
  for (let i = 0; i < 8; i++) {
    const a = i * 2.4, h = 0.83 + rng() * 1.23;
    shoot(g, radial(a, rng() * 0.48, -0.33), a, 0.1 + rng() * 0.87, h, h * 0.8, i % 2 ? brush : twigs[i % 3 === 0 ? 0 : 1]);
  }
  for (let i = 0; i < 3; i++) {
    const a = i * 2.4 + 0.6, reach = 0.19 + rng() * 0.45;
    const base = radial(a, 0.07, -0.42), bend = radial(a - 0.3, reach * 0.53, 0.29);
    const tip = radial(a + 0.19, reach, 0.43 + rng() * 0.44);
    wood(g, [base, bend, tip], [0.031, 0.019, 0.009], 3, pine, true, 2);
    shoot(g, tip, a, 0.21 + rng() * 0.49, 1 + rng() * 0.48, 0.73, twigs[i % 2], 2);
    shoot(g, bend, a - 0.87, 0.79, 1.1, 0.76, twigs[1 - i % 2], 2);
    shoot(g, bend, a + 1.5, 0.67, 0.95, 0.68, twigs[i % 2], 2);
  }
  litter(g, 509, 0.94, true);
  return g.build();
}

function bare(variant: number, level: Level) {
  const g = model(), near = level === 'near', far = level === 'far';
  const rng = createRng(73 + variant), fine = createRng(823 + variant);
  const bark = variant ? pine : birch;
  const path = [radial(0, 0, -1.2), radial(0, 0, 0.35), radial(0.35, 0.05, 1.6)];
  for (let i = 0; i < 6; i++) {
    const r = 0.17 + i * 0.046;
    path.push(offset(path.at(-1)!, rng() * 4.4 - 1.7, r, 1.14 + rng() * 0.7));
  }
  if (far) wood(g, [path[0], path[4], path[8]], [0.19, 0.12, 0.03], 4, bark);
  else wood(g, path, [0.28, 0.21, 0.15, 0.14, 0.117, 0.096, 0.071, 0.041, 0.018], near ? 9 : 5, bark);
  if (!far) {
    drift(g, createRng(79 + variant), 1.04, near);
    litter(g, 55 + variant, 1.12, near);
  }
  for (let i = 0; i < 12; i++) {
    const k = Math.floor(i / 2) + 2;
    const p = path[k].clone().lerp(path[k + 1], rng() * 0.86);
    const a = i * 2.4 + rng() * 0.87;
    const fork = i === 2 || i === 5;
    const span = (0.86 + rng() * 1.25) * (1.14 - i / 26);
    const lift = fork ? 4.6 : 0.25 + rng() * 1.38 + i * 0.07;
    const elbow = offset(p, a, span * 0.48, lift * 0.28);
    const mid = offset(elbow, a + rng() - 0.5, span * 0.3, lift * 0.43);
    const end = offset(mid, a - 0.26, span * 0.22, lift * 0.29);
    const h = 1.72 + rng() * 1.25, tilt = 0.97 - i * 0.055 + rng() * 0.21;
    const r = fork ? 0.097 : 0.037 + rng() * 0.03;
    if (far) {
      const j = k < 4 ? 0 : 4;
      const start = path[j], stop = path[j + 4];
      const root = start.clone().lerp(stop, (p.y - start.y) / (stop.y - start.y));
      wood(g, [root, end], [r, 0.033], 3, bark, true);
      shoot(g, end, a - 0.3, tilt * 0.59, h, h * 1.25, twigs[i % 2]);
      continue;
    }
    if (near) wood(g, [p, elbow, mid, end], [r, r * 0.79, r * 0.54, 0.023], 5, bark, true);
    else {
      wood(g, [p, elbow, end], [r, r * 0.79, 0.023], 3, bark, true);
      mid.lerpVectors(elbow, end, 0.55);
    }
    shoot(g, end, a - 0.3, tilt * 0.59, h, h, twigs[i % 2]);
    shoot(g, mid, a + 0.68, tilt, h * 0.89, h, twigs[1 - i % 2], 3);
    if (near) for (let j = 0; j < (fork ? 5 : 2); j++) {
      const angle = a + (j % 2 ? 1 : -1) * (0.62 + fine() * 1.6);
      const start = elbow.clone().lerp(mid, fine());
      const bend = offset(start, angle, 0.22 + fine() * 0.68, 0.18 + fine() * 0.48);
      const tip = offset(bend, angle - 0.4, 0.24 + fine() * 0.55, 0.24 + fine() * 0.55);
      wood(g, [start, bend, tip], [r * 0.52, 0.026, 0.012], 3, pine, true, 1);
      shoot(g, tip, angle, tilt * fine(), 1.68 + fine(), 1.86, twigs[j % 2], 1);
    }
  }
  shoot(g, path[8], 1, 0.25, 2.7, 2.48, twigs[0]);
  shoot(g, path[8], 3, 0.34, 2.5, 2.2, twigs[1]);
  return g.build();
}

/** 다 자란 소나무의 맨줄기가 모양보다 더 긴 길이(m). 전나무는 그 절반쯤이에요. */
const RISE = 7;

/** 선 자리마다 나무의 모양을 다르게 해요. 그리는 것과 그림자가 같이 써서 윤곽이 어긋나지 않아요. 잎인지를 leaf로, 멀어서 점이 몇 개뿐인 모양인지를 isFar로 먼저 알려 줘요. */
const BEND = /* glsl */ `
  vec3 transformed = position;
  transformed.xz *= 1. + (instanceColor.r - 1.) * smoothstep(7., 12., position.y) * .66;
  // 모양은 넷뿐이라, 선 자리마다 가지가 뻗은 길이와 줄기의 굽이를 다르게 해요. 안 그러면 같은 윤곽이 줄지어 보여요.
  // 소나무처럼 멀리 뻗은 가지는 덜 늘여요. 그대로 늘이면 쟁반처럼 넓어져요.
  vec2 own = fract(instanceMatrix[3].xz * vec2(.1373, .1719)) * 6.283;
  float around = atan(position.x, position.z), crown = smoothstep(1., 3.5, position.y) * min(1., 1.5 / max(.1, length(position.xz)));
  transformed.xz *= 1. + crown * (.1 * sin(position.y * .83 + own.x * 3.) + .17 * sin(around + own.y + position.y * .31) + .12 * sin(position.y * 2.3 + own.y * 5. + 1.9 * sin(around * 2. + own.x)));
  // 나무마다 원뿔에 가깝기도 기둥에 가깝기도 하고, 그늘에서 자란 것은 아래 가지가 말라 떨어졌어요.
  // 높이 자란 것은 가지가 듬성듬성 빠지고 꼭대기가 뭉툭해져요. 작은 나무를 그대로 키우면 칼처럼 뾰족해 보여요.
  float shaded = fract(own.x * 1.31 + own.y * 2.17), slim = .1 + .7 * sin(own.x * 5. + own.y * 3.), old = smoothstep(.95, 1.6, length(instanceMatrix[1].xyz));
  if (leaf > .75) transformed.xz *= 1. + old * (.17 * sin(position.y * 1.37 + own.x * 9. + 1.6 * sin(around + own.y)) + .3 * smoothstep(7., 12., position.y) * fract(own.y * 1.9));
  if (leaf > .75) transformed.xz *= (1. + .5 * slim * (position.y / 12. - .42)) * mix(1., .3, step(.9, position.y) * (1. - smoothstep(0., 1.4, position.y - 5. * shaded * shaded)));
  // 눈을 많이 인 나무는 가지가 아래로 처지고, 털어 낸 나무는 위로 들려요. 가지 층의 사이도 나무마다 달라요. 줄기(뿌리에서 가까운 데)는 그대로예요.
  float stem = max(0., length(position.xz) - .25);
  transformed.y += smoothstep(.6, 3., position.y) * (stem * mix(-.34, .16, fract(own.x * 2.7 + own.y * 1.3)) * (leaf > .25 && color.b > 7.5 ? (color.b > 12.5 ? .3 : 1.) : 0.) + .34 * sin(position.y * .62 + own.y * 3.) + .2 * sin(position.y * 1.5 + own.x * 5.));
  // 열둘에 하나는 눈 무게에 꼭대기가 부러졌어요. 부러진 데는 비스듬하고, 그 아래 가지는 그대로 벌어져 있어요. 길게 좁히면 굴뚝처럼 보여요. 위는 줄기 안으로 접어 넣어요. 먼 나무는 점이 드물어서 접으면 한 단이 통째로 오므라드니, 접지 않고 그 위를 안 그려요.
  float snap = fract(own.x * 3.7 + own.y * 5.1) < .08 && color.b > 7.5 && length(instanceMatrix[1].xyz) > .5 ? 6.5 + 3. * fract(own.y * 4.3) + .7 * sin(around + own.x) + .25 * sin(around * 3. + own.y * 2.) : 99.;
  if (!isFar) transformed.xz *= 1. - .4 * smoothstep(snap - .9, snap, position.y);
  if (!isFar && position.y > snap) { transformed.y = snap + .5 * fract(position.x * 7.); transformed.xz *= .2; }
  // 꼭대기까지 곧게 좁아지면 깎은 연필 같아요. 윗가지 몇 층은 나무마다 다르게 벌어져요. 키 큰 나무는 위에서 이미 넓혀서(old) 여기서 또 넓히면 굴뚝이 돼요.
  if (leaf > .25 && color.b > 7.5) transformed.xz *= 1. + (1. - old) * smoothstep(6.5, 10., position.y) * max(0., .16 + .3 * sin(position.y * 2.9 + own.x * 4. + .8 * sin(around + own.y * 2.)));
  // 숲에서 다 자란 나무는 빛을 못 받은 아래 가지가 떨어져 맨줄기가 길어요. 키만 늘이면 수관까지 늘어나 칼처럼 보여서, 수관은 그대로 두고 밑의 줄기만 늘여요.
  if (color.b > 7.5 && color.g > -.5) transformed.y += ${RISE.toFixed(1)} * smoothstep(1.02, 1.34, length(instanceMatrix[1].xyz)) / length(instanceMatrix[1].xyz) * (color.b > 12.5 ? 1. : .55) * smoothstep(.4, 6., position.y);
  // 줄기도 저마다 굵고, 밑동이 벌어지고, 자라며 몇 번 굽었어요. 안 그러면 긴 맨줄기가 파이프를 세운 것 같아요. 전나무는 거의 곧아요.
  if (color.b > 7.5 && color.g > -.5) {
    if (leaf < .25 && length(position.xz) < .5) transformed.xz *= 1. + (1. - smoothstep(3., 6., position.y)) * (.45 * fract(own.x * 1.9 + own.y * .7) - .12 + .4 * exp(-2.2 * max(0., position.y)));
    float crook = fract(own.x * .77 + own.y * 1.63);
    transformed.xz += (color.b > 12.5 ? .06 + .3 * crook * crook : .03 + .09 * crook) * smoothstep(.3, 4.5, transformed.y) * vec2(sin(transformed.y * .41 + own.x * 3.), sin(transformed.y * .33 + own.y * 3.));
  }
  transformed.xz += (.0032 * position.y * position.y + .03 * pow(max(0., position.y - 9.), 2.) * sin(own.y * 7.)) * vec2(sin(own.x), cos(own.y));`;

/** 눈은 가지의 윗면에만 쌓여요. 아래에서 올려다본 면은 눈을 걷고 그늘지게 해요. 곧게 선 면은 그대로예요. SHEET는 카메라를 보는 쪽, WHITE는 눈의 몫이에요. 먼 나무를 굽는 쪽(tools/trees.page.js)도 같이 써요. */
export const BELOW = /* glsl */ `
  float upward = smoothstep(-.5, -.1, dot(SHEET, viewMatrix[1].xyz));
  diffuseColor.rgb *= mix(mix(.85, .42, WHITE), 1., upward);`;

/** 그림자에 그리는 나무. 밑동에 깐 눈 접시는 빼요. */
function shadeMaterial(map: THREE.Texture) {
  const material = new THREE.MeshDepthMaterial({ map, alphaTest: 0.5, side: THREE.DoubleSide });
  material.onBeforeCompile = shader => {
    shader.vertexShader = 'attribute vec3 color;\n' + shader.vertexShader.replace('#include <begin_vertex>', `
      float leaf = clamp(color.g, 0., 1.); bool isFar = false;
      ${BEND}
      if (color.g < 0.) transformed = vec3(0.);`);
    // 작게 줄어든 그림에서는 바늘잎이 빈틈과 섞여 옅어져요. 그대로 자르면 먼 나무의 그림자가 앙상해져요.
    shader.fragmentShader = shader.fragmentShader.replace('#include <alphatest_fragment>', 'diffuseColor.a *= 1.6;\n#include <alphatest_fragment>');
  };
  return material;
}

/** 그린 나무와 사진 나무가 셰이더 하나를 같이 써요. 사진 그림은 알파를 미리 곱해서 올려요. 안 그러면 사파리에서 잎의 가장자리가 까매져요. */
function forestMaterial(time: { value: number }, map: THREE.Texture) {
  const material = new THREE.MeshLambertMaterial({
    map, vertexColors: true, alphaTest: 0.3, alphaToCoverage: true, side: THREE.DoubleSide,
    // 화면의 투명도는 빙판과 보닛이 비출 것을 고르는 데 써요(post.ts). 덮은 정도가 그대로 남으면 비친 나무가 까맣게 끊겨서, 덜 덮은 만큼은 뒤의 값을 남겨요.
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.ZeroFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
  });
  material.onBeforeCompile = shader => {
    shader.uniforms.windTime = time;
    // 같은 재질로 줄기와 잎, 눈을 한 번에 그리려고 정점색에 그늘, 표면 종류, 거리 단계를 담아요.
    // 거리 단계에 8을 더한 것은 사진 나무예요. 조각 셰이더에는 눈의 양을 음수로 넘겨 알려요.
    // 인스턴스 색의 첫 값은 적설량이고 나머지 두 값은 밑동 주변의 기울기예요.
    shader.vertexShader = 'uniform float windTime;\n' + shader.vertexShader
      .replace('#include <color_vertex>', `
        float range = length(cameraPosition.xz - instanceMatrix[3].xz);
        float closeUp = 1.0 - smoothstep(17.0, 25.0, range);
        float leaf = color.g == -2. ? 1. : clamp(color.g, 0., 1.); bool isFar = range > 68.;
        float coverage = 1., photo = step(8., color.b), detail = color.b - 8. * photo;
        if (detail == 1.) coverage = closeUp;
        if (detail == 2.) coverage = 1. - smoothstep(34., 46., range);
        if (detail == 3.) coverage = 1. - smoothstep(54., 69., range);
        float tint = color.g == -1. ? 1. : instanceColor.r;
        // 바람이 털어 낸 가지와 눈을 이고 있는 가지가 섞여 있어요.
        vec3 limb = vec3(instanceMatrix[3].x * .37 + atan(position.x, position.z) * 1.9, position.y * 1.3, instanceMatrix[3].z * .41);
        float held = sin(limb.x + 2.1 * sin(limb.y + limb.z)) * sin(limb.y * 1.7 + limb.x * .8);
        // 나무가 어느 쪽으로 돌아 있어도 바람은 같은 쪽에서 불어요.
        vec3 branch = mat3(instanceMatrix) * vec3(position.x, 0., position.z);
        float lee = clamp(dot(branch.xz, vec2(.85, -.48)), -1., 1.);
        tint *= mix(1., clamp(.93 + .41 * held + .6 * lee, .24, 1.65), step(.75, leaf));
        // 눈보라를 맞은 쪽 줄기에는 눈이 들러붙어요. 줄기(표면 종류 0)의 남는 자리에 그 몫을 담아요.
        if (photo > .5 && leaf < .2 && color.g > -.5) leaf = .2 * clamp(.5 + .6 * dot(normalize(branch.xz + vec2(.0001)), vec2(-.85, .48)) - .5 * fract(instanceMatrix[3].x * 1.7 + instanceMatrix[3].z * 2.3), 0., 1.);
        vColor = vec4(color.r, leaf, mix(tint, -tint, photo), coverage);
      `)
      .replace('#include <begin_vertex>', `${BEND}
        if (isFar) vColor.a *= (snap - position.y) * 1.3;
        if (color.g < 0.) {
          vec3 local = mat3(instanceMatrix) * position;
          transformed.y += dot(local.xz, instanceColor.gb) / length(instanceMatrix[1].xyz);
          if (color.g == -2.) transformed.y += position.y * (instanceColor.r * 0.46 - 0.59);
          if (color.g == -1.) {
            transformed.y += 0.079 / length(instanceMatrix[1].xyz) - smoothstep(34., 47., range) * 0.52;
            // 바위 벽에는 눈이 쌓이지 않아요. 얇은 눈 접시가 벽을 뚫고 나오지 않게 땅속에 넣어요.
            float steep = length(instanceColor.gb);
            transformed.y -= 0.23 * smoothstep(0.52, 0.94, steep) + 1.1 * smoothstep(0.72, 1.05, steep);
          }
        }
        if (leaf > 0. && range < 30.) {
          float gust = sin(windTime * 1.54 + instanceMatrix[3].x + position.y * 0.86);
          transformed.x += (1. - smoothstep(16., 30., range)) * gust * 0.014 * color.r;
        }
      `)
      .replace('#include <defaultnormal_vertex>', `#include <defaultnormal_vertex>
        if (color.g == -1.) {
          transformedNormal = normalize(transformedNormal) - normalMatrix * vec3(instanceColor.g, 0., instanceColor.b);
        }
      `);
    // 잎은 앞뒷면이 같은 덩어리예요. 광원이 뒤에 있어도 눈과 바늘잎 사이로 조금씩 빛이 돌아요.
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <color_fragment>', `
        vec3 viewDir = normalize(vViewPosition);
        vec3 sheet = normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition)));
        float edge = smoothstep(0.05, 0.34, abs(dot(sheet, viewDir)));
        float load = abs(vColor.b);
        if (vColor.b < 0.) diffuseColor.rgb /= max(0.04, diffuseColor.a);
        // 멀어서 한 점에 잔가지가 여럿 담기면 있다 없다로 가르지 않고 담긴 만큼만 덮어요. 안 그러면 가지가 덩어리로 뭉쳐 반짝여요.
        vec2 texels = vec2(textureSize(map, 0));
        float shrunk = log2(max(length(dFdx(vMapUv) * texels), length(dFdy(vMapUv) * texels)));
        // 줄인 그림에서는 눈과 잎이 섞여 둘 다 잿빛이 돼요. 섞인 몫만큼 눈으로 치는 문턱을 낮춰야 먼 나무도 눈을 이고 서요.
        float mixed = clamp(shrunk * .3, 0., 1.);
        if (vColor.b < 0. && vColor.g > .004 && vColor.g < .21) {
          vec2 flake = vMapUv * vec2(310., 120.);
          // 멀어서 한 점에 부스러기가 여럿 담기면 무늬를 걷고 담긴 몫만큼 고르게 섞어요. 안 그러면 줄기가 반짝여요.
          float crisp = 1. - smoothstep(.25, 1., max(fwidth(flake.x), fwidth(flake.y)));
          float crust = vColor.g * 5. + crisp * (.09 * sin(flake.y * .31 + 2. * sin(flake.x * .6)) + .13 * sin(flake.y + 2.3 * sin(flake.x * 1.7)) * sin(flake.x * 1.3 + 1.9 * sin(flake.y * 2.1))) + 1.4 * (diffuseColor.g - .2);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.66, .72, .8), smoothstep(.52 - .25 * (1. - crisp), .78 + .25 * (1. - crisp), crust));
        }
        float white = smoothstep(mix(.07, .05, mixed), mix(.48, .20, mixed), diffuseColor.b);
        // 가지에 구운 그늘은 속으로 갈수록 짙은데, 틈의 그늘(nooks.ts)이 한 번 더 어둡게 해요. 사진 나무는 그만큼 덜어요.
        diffuseColor.rgb *= (vColor.b < 0. ? pow(max(vColor.r, .001), .6) : vColor.r) * mix(vec3(1.0), vec3(load, load, 1.0), 0.22);
        diffuseColor.rgb *= 1.0 + (load - 1.0 + mixed * 1.1) * white - mixed * .35 * (1. - white);
        if (vColor.b < 0. && vColor.g > .75) {${BELOW.replace('SHEET', 'sheet').replace('WHITE', 'white')}}
        float fade = clamp(vColor.a, 0., 1.) * mix(1., edge, step(0.75, vColor.g));
        fade *= mix(1., smoothstep(2., 3.2, length(vViewPosition)), step(0.25, vColor.g));
      `)
      .replace('#include <alphatest_fragment>', `
        float band = max(0.09, fwidth(diffuseColor.a) * 0.55);
        // 사진 나무는 줄인 그림에서 가는 잎이 사라지지 않게 줄어든 만큼 덮는 몫을 키워요. 그린 나무는 줄인 그림에 이미 담겨 있어요.
        if (vColor.b < 0.) diffuseColor.a = min(1., diffuseColor.a * exp2(.23 * clamp(shrunk, 0., 5.)));
        diffuseColor.a = fade * mix(smoothstep(0.46 - band, 0.46 + band, diffuseColor.a), diffuseColor.a, clamp(shrunk, 0., 1.));
        if (diffuseColor.a < 0.08) discard;
      `)
      .replace('#include <normal_fragment_begin>', `
        vec3 normal = normalize(normalize(vNormal) + vColor.g * viewDir * 0.63);
      `)
      .replace('#include <lights_lambert_pars_fragment>', THREE.ShaderChunk.lights_lambert_pars_fragment.replace(
        'saturate( dot( geometryNormal, directLight.direction ) )',
        'saturate( (dot( geometryNormal, directLight.direction ) + 0.36 * vColor.g) / (1.0 + 0.36 * vColor.g) )'));
  };
  return material;
}

/** 사진으로 만든 상록수. 그림 한 장과 모양들이에요. */
interface Evergreens { map: THREE.Texture; shapes: Map<string, THREE.BufferGeometry> }

/** 정점 묶음(public/trees.bin)을 나무마다 나눠요. 담는 차례는 tools/trees.page.js의 pack과 같아요. */
export function readShapes(bytes: ArrayBuffer): Map<string, THREE.BufferGeometry> {
  const rows = Object.entries(list.shapes), points = rows.reduce((sum, [, [n]]) => sum + n, 0), order = rows.reduce((sum, [, [, n]]) => sum + n, 0);
  if (bytes.byteLength !== points * 16 + order * 2) throw new Error(`나무 묶음이 ${bytes.byteLength}바이트예요`);
  const at = new Int16Array(bytes, 0, points * 3), uv = new Uint16Array(bytes, points * 6, points * 2), index = new Uint16Array(bytes, points * 10, order);
  const normal = new Int8Array(bytes, points * 10 + order * 2, points * 3), kind = new Int8Array(bytes, points * 13 + order * 2, points * 3);
  let p = 0, q = 0;
  return new Map(rows.map(([name, [n, m]]) => {
    const g = new THREE.BufferGeometry(), from = p;
    g.setAttribute('position', new THREE.BufferAttribute(Float32Array.from(at.subarray(from * 3, (from + n) * 3), (v) => v / 1000), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(Float32Array.from(normal.subarray(from * 3, (from + n) * 3), (v) => v / 127), 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uv.slice(from * 2, (from + n) * 2), 2, true));
    g.setAttribute('color', new THREE.BufferAttribute(Float32Array.from(kind.subarray(from * 3, (from + n) * 3), (v, i) => (i % 3 === 0 ? v / 100 : i % 3 === 1 ? v : v + 8)), 3));
    g.setIndex(new THREE.BufferAttribute(index.slice(q, q + m), 1));
    p += n; q += m;
    return [name, g];
  }));
}

/** 상록수를 받아요. 못 받으면 null이고, 그동안은 잎 진 나무가 대신 서요. */
export const fetchEvergreens = (): Promise<Evergreens | null> => fetchModel('trees', list.tag, (map, bytes) => ({ map, shapes: readShapes(bytes) }));

/** 전나무 숲에도 낙엽송과 참나무가 무리 지어 섞여 있어요. 한 가지만 서 있으면 같은 원뿔이 줄지어 보여요. */
const isLeafless = ({ species, x, z }: Tree, choice: number) => species === 'fir' && choice * 1.3 + noise2(x / 34, z / 34, 207) * .9 > 1.12;
/** 소나무는 양지바른 데 모여 자라요. 그 밖에는 전나무 사이에 드문드문 섞여 있어요. */
const isRedPine = ({ species, x, z }: Tree, variant: number) => species === 'fir' && noise2(x / 58, z / 58, 131) > [0.02, 0.16, 0.3, 0.52][variant];

/** 선 자리로 정해지는 것: 모양과 크기, 기울기, 눈의 양. shape의 dead는 잎이 진 것, sapling은 길가의 어린 전나무이고, variant(0..3)는 모양 가운데 몇 번째인지예요. */
interface Stance { tree: Tree; shape: 'shrub' | 'sapling' | 'dead' | 'fir' | 'pine'; variant: number; matrix: THREE.Matrix4; load: number }

const at = new THREE.Vector3(), size = new THREE.Vector3(), rotation = new THREE.Quaternion(), euler = new THREE.Euler();

function buildStance(tree: Tree): Stance {
  const { x, z, lean, scale, species, away } = tree;
  const choice = hash(x * 10, z * 10, 71), plump = hash(z * 9, x * 9, 23), growth = hash(x * 5, z * 5, 39);
  const variant = Math.floor(choice * 4), isDead = choice < .035 || isLeafless(tree, hash(z * 3, x * 3, 63));
  const isPine = isRedPine(tree, variant), isFir = species === 'fir' && !isPine, isTall = species === 'fir', isSapling = species === 'sapling';
  // 숲은 같은 때 자란 나무끼리 무리 지어요. 한 무리는 키가 거의 같아서 윤곽이 한 줄로 이어지고, 사이사이 어린 숲이 끼어요. 키를 그루마다 따로 정하면 한 그루씩 세워 둔 것 같아요.
  const age = smoothstep(-.55, -.1, noise2(x / 85, z / 85, 81)), ground = noise2(x / 27, z / 27, 83);
  // 그늘에 눌려 못 자란 것이 다섯에 하나예요. 길 바로 옆에는 부딪히는 줄기가 서야 해서 두지 않아요.
  const isStunted = away > 15 && growth < .2;
  let tall = 1, wide = 1;
  if (isSapling) { tall = .1 + .2 * growth * growth + .07 * plump; wide = tall * (1.05 + .5 * plump); }
  else if (isTall) {
    tall = isStunted ? .22 + growth * 1.6 : lerp(.66, 1.2, age) + .24 * (growth - .3) + .09 * ground;
    wide = tall * (isStunted ? .95 + .3 * plump : isPine ? .62 + .34 * plump : isDead ? .68 : .58 + .36 * plump);
  } else if (species === 'birch') tall = wide = scale * (.84 + choice * .29) * lerp(1, 1.3, age);
  else tall = wide = scale * (.84 + choice * .29);
  const tilt = lean * (isTall && Math.abs(lean) > .031 ? 2.26 : 1);
  return {
    tree, load: isSapling ? 1.1 + .35 * plump : 0.66 + hash(x * 7, z * 7, 17) * 0.72,
    shape: isSapling ? 'sapling' : species === 'shrub' ? 'shrub' : isPine ? 'pine' : isFir && !isDead ? 'fir' : 'dead', variant: isPine ? Math.floor(hash(z * 7, x * 7, 57) * 4) : variant,
    matrix: new THREE.Matrix4().compose(at.set(x, tree.y, z), rotation.setFromEuler(euler.set(tilt, tree.turn, isTall ? 0 : lean, isTall ? 'YXZ' : 'XYZ')), size.set(wide, tall, wide)),
  };
}

/** 땅끝의 숲은 이만큼(m) 움직일 때마다 다시 세워요. 가까운 숲과 그만큼 겹쳐 서서 사이가 비지 않아요. */
const RIM_STEP = 12;
const LEVEL_GROUND = [0, 0] as const;

export class Trees {
  readonly group = new THREE.Group();
  private readonly radius: number;
  /** 땅이 끝나는 데. 여기까지 숲이 없으면 먼 언덕이 민둥산이라 종이를 오려 세운 것 같아요. */
  private readonly edge: number;
  /** radius에서 edge까지 서는 나무. 그림자가 없고 드물게 다시 세워요. */
  private rim: THREE.InstancedMesh[] = [];
  private rimX = Infinity;
  private rimZ = Infinity;
  /** 거리 단계 셋에 넷씩. 가까운 것과 중간은 모양이 같고 그림자만 달라요. 받기 전에는 비어 있어요. */
  private firs: THREE.InstancedMesh[] = [];
  /** 거리 단계 셋에 넷씩 */
  private pines: THREE.InstancedMesh[] = [];
  private readonly bare: THREE.InstancedMesh[];
  private readonly brush: THREE.InstancedMesh;
  private readonly time = { value: 0 };
  private forest!: Forest;
  private x = Infinity;
  private z = Infinity;
  /** 칸마다 한 번만 셈해요. 2 m 갈 때마다 수천 그루를 다시 셈하면 휴대폰에서 3 ms씩 걸려요. */
  private readonly stances = new WeakMap<readonly Tree[], readonly Stance[]>();

  constructor(radius: number, edge = radius) {
    this.radius = radius;
    this.edge = edge;
    const map = paintForest(), material = forestMaterial(this.time, map), shade = shadeMaterial(map);
    this.bare = LEVELS.flatMap((level) => (level === 'far' ? [0] : [0, 1]).map((i) => this.stand(bare(i, level), material, shade, level)));
    this.brush = this.stand(shrub(), material, shade, 'mid');
  }

  private stand(geometry: THREE.BufferGeometry, material: THREE.Material, shade: THREE.Material, level: Level, hasShade = true): THREE.InstancedMesh {
    const mesh = new THREE.InstancedMesh(geometry, material, level === 'near' ? 160 : level === 'mid' ? 700 : 3200);
    mesh.frustumCulled = false;
    mesh.customDepthMaterial = shade;
    if (hasShade) cast(mesh, 'moon', ...level === 'near' ? ['beam'] as const : []);
    mesh.receiveShadow = level !== 'far';
    mesh.count = 0;
    mesh.matrixAutoUpdate = false;
    mesh.setColorAt(0, new THREE.Color());
    mesh.instanceColor!.setUsage(THREE.DynamicDrawUsage);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.group.add(mesh);
    return mesh;
  }

  /** 받은 상록수를 심어요. 다음 update에서 잎 진 나무와 자리를 바꿔요. */
  grow({ map, shapes }: Evergreens): void {
    const material = forestMaterial(this.time, map), shade = shadeMaterial(map), stand = (name: string, level: Level) => this.stand(shapes.get(name)!, material, shade, level);
    this.firs = LEVELS.flatMap((level) => ['A', 'B', 'C', 'D'].map((name) => stand((level === 'far' ? 'far' : 'fir') + name, level)));
    this.pines = LEVELS.flatMap((level) => ['A', 'B', 'C', 'D'].map((name) => stand((level === 'far' ? 'farPine' : 'pine') + name, level)));
    if (this.edge > this.radius) this.rim = [...['A', 'B', 'C', 'D'].map((name) => this.stand(shapes.get(`far${name}`)!, material, shade, 'far', false)), this.stand(this.bare[4].geometry, this.bare[4].material as THREE.Material, shade, 'far', false)];
    this.x = this.rimX = Infinity;
  }

  reset(forest: Forest): void {
    this.forest = forest;
    this.x = this.rimX = Infinity;
  }

  /** d(m) 떨어져 서는 모양. 상록수를 받기 전에는 모두 잎 진 나무예요. */
  private pick({ shape, variant }: Stance, d: number): THREE.InstancedMesh {
    if (shape === 'shrub' || (shape === 'sapling' && !this.firs.length)) return this.brush;
    if (shape === 'sapling') return this.firs[variant + (d < 20 ? 0 : d < 36 ? 4 : 8)];
    if (shape !== 'dead' && this.firs.length) return (shape === 'pine' ? this.pines : this.firs)[variant + (d < 26 ? 0 : d < 70 ? 4 : 8)];
    return this.bare[d < 26 ? variant % 2 : d < 70 ? 2 + variant % 2 : 4];
  }

  /** (x, z) 둘레에 걸친 숲의 칸. 아직 심지 않은 칸은 꺼낼 때 심어요. */
  *cellsNear(x: number, z: number, radius = this.radius): Generator<readonly Tree[]> {
    const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL), reach = Math.ceil(radius / CELL);
    for (let i = cx - reach; i <= cx + reach; i++) for (let j = cz - reach; j <= cz + reach; j++) {
      if (Math.hypot((i + 0.5) * CELL - x, (j + 0.5) * CELL - z) <= radius + CELL * 0.71) yield this.forest.cell(i, j);
    }
  }

  update(x: number, z: number): void {
    this.time.value = performance.now() * 0.001;
    if (this.rim.length && (x - this.rimX) ** 2 + (z - this.rimZ) ** 2 > RIM_STEP ** 2) {
      this.rimX = x; this.rimZ = z;
      this.raise(this.rim, this.cellsNear(x, z, this.edge), x, z, this.radius - RIM_STEP, this.edge, ({ shape, variant }) => shape === 'shrub' ? null : this.rim[shape === 'dead' ? 4 : variant]);
    }
    // 칸 너비만큼 기다리면 가까운 나무도 한꺼번에 모양이 바뀌어요.
    if ((x - this.x) ** 2 + (z - this.z) ** 2 < 4) return;
    const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL), reach = Math.ceil(this.edge / CELL);
    const hasMovedCell = cx !== Math.floor(this.x / CELL) || cz !== Math.floor(this.z / CELL);
    this.x = x; this.z = z;
    this.raise([...this.firs, ...this.pines, ...this.bare, this.brush], this.cellsNear(x, z), x, z, 0, this.radius, (stance, d) => this.pick(stance, d));
    if (hasMovedCell) this.forest.clear((i, j) => Math.abs(i - cx) <= reach + 2 && Math.abs(j - cz) <= reach + 2);
  }

  /** (x, z)에서 from~to(m)에 선 나무를 pick이 고른 모양으로 meshes에 다시 세워요. */
  private raise(meshes: readonly THREE.InstancedMesh[], cells: Iterable<readonly Tree[]>, x: number, z: number, from: number, to: number, pick: (stance: Stance, d: number) => THREE.InstancedMesh | null): void {
    for (const mesh of meshes) mesh.count = 0;
    for (const trees of cells) {
      let stances = this.stances.get(trees);
      if (!stances) this.stances.set(trees, stances = trees.map(buildStance));
      for (const stance of stances) {
        const { tree } = stance, d = Math.sqrt((tree.x - x) ** 2 + (tree.z - z) ** 2);
        if (d < from || d > to) continue;
        const mesh = pick(stance, d);
        if (!mesh) continue;
        const hasGrade = d < 50 || stance.shape === 'shrub', [east, south] = hasGrade ? this.forest.grade(tree) : LEVEL_GROUND;
        mesh.setMatrixAt(mesh.count, stance.matrix);
        mesh.instanceColor!.setXYZ(mesh.count++, stance.load, east, south);
      }
    }
    for (const mesh of meshes) {
      // 한 그루도 없는 묶음도 그리러 가면 재질부터 바꿔 끼워요. 느린 휴대폰에서는 그것만 모여도 몇 ms예요.
      mesh.visible = mesh.count > 0;
      if (!mesh.visible) continue;
      for (const buffer of [mesh.instanceMatrix, mesh.instanceColor!]) {
        buffer.clearUpdateRanges();
        buffer.addUpdateRange(0, mesh.count * buffer.itemSize);
        buffer.needsUpdate = true;
      }
    }
  }
}

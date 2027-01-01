import * as THREE from 'three';
import { clamp, hash, noise2, smoothstep } from '../sim/random.ts';

/** 하늘을 그리는 차례. 불투명한 것 가운데 맨 뒤이고, 산은 그다음이에요. */
export const BEHIND = 50;
/** 하늘과 산이 같이 쓰는 무늬 */
export const NOISE = /* glsl */ `
  float chance(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
  float drift(vec2 p) { vec2 i = floor(p), f = fract(p); f *= f * (3. - 2. * f); return mix(mix(chance(i), chance(i + vec2(1., 0.)), f.x), mix(chance(i + vec2(0., 1.)), chance(i + 1.), f.x), f.y); }
  float rough(vec2 p) { return drift(p) * .5 + drift(p * 2.1 + 7.) * .27 + drift(p * 4.3 + 19.) * .15 + drift(p * 9.1 + 31.) * .08; }`;
/** turn 쪽에 마을이 있는 정도(0~1). 구름 밑의 물듦과 골짜기의 불빛이 같은 쪽에 있어요. */
export const TOWN = 'smoothstep(.52, .78, drift(vec2(turn * 1.7 + 3.1, 2.)))';

/** 산이 시작하는 데와 끝나는 데(m). 가까운 쪽일수록 칸이 촘촘해요. */
const NEAR = 850, FAR = 7200;

/** 눈을 지고 선 산의 높이(m). 산등성이가 갈라질수록 작은 줄기가 붙고, 골짜기는 매끈하게 남아요. */
export function mountainHeight(x: number, z: number): number {
  const px = x + 340 * noise2(x / 1100, z / 1100, 611) + 90 * noise2(x / 310, z / 310, 613), pz = z + 340 * noise2(x / 1100, z / 1100, 612) + 90 * noise2(x / 310, z / 310, 614);
  let sum = 0, tall = 1, wide = 1 / 2300, weight = 1;
  for (let i = 0; i < 6; i++) {
    const n = 1 - Math.abs(noise2(px * wide, pz * wide, 620 + i)), part = n * n * weight;
    sum += part * tall;
    weight = clamp(part * 1.9, 0, 1);
    tall *= 0.5; wide *= 2.13;
  }
  const far = Math.hypot(x, z), group = 0.84 + 0.72 * noise2(x / 2700, z / 2700, 640), swell = 0.5 + 0.5 * noise2(px / 1500, pz / 1500, 641);
  // 강원도의 산은 뾰족한 바위가 아니라 숲에 덮인 둥근 등성이라서, 굽이치는 언덕에 산줄기를 반쯤만 얹어요.
  return smoothstep(NEAR * 1.05, 4300, far) * (Math.max(0, sum - 0.2) * 330 + swell * 300) * group - 50;
}

/** 골짜기 건너편의 산을 빙 두른 지형. 멀어서 방향만 맞으면 되니, 하늘 막 안쪽에 붙여 먼 고리부터 차례로 그려요. */
/** around는 한 바퀴를 나눈 칸 수예요. */
export function createMountains(uniforms: Record<string, THREE.IUniform>, around: number): THREE.Mesh {
  const rings = Math.round(around * 0.074), row = around + 1, count = row * (rings + 1);
  const at = new Float32Array(count * 3), face = new Float32Array(count * 3), spot = new Float32Array(count * 4), tall = new Float32Array(count);
  const reach = (j: number) => NEAR * (FAR / NEAR) ** (j / rings);
  for (let j = 0; j <= rings; j++) for (let i = 0; i < row; i++) {
    const a = (i % around) / around * Math.PI * 2, r = reach(j);
    tall[j * row + i] = mountainHeight(Math.sin(a) * r, -Math.cos(a) * r);
  }
  const way = new THREE.Vector3(), normal = new THREE.Vector3();
  for (let j = 0; j <= rings; j++) for (let i = 0; i < row; i++) {
    const k = j * row + i, a = i / around * Math.PI * 2, r = reach(j), sin = Math.sin(a), cos = Math.cos(a);
    const look = (di: number, dj: number) => tall[clamp(j + dj, 0, rings) * row + (i + di + around) % around];
    // 둘레와 바깥쪽으로 오르는 정도를 세계의 기울기로 돌려요.
    const turn = (look(1, 0) - look(-1, 0)) / (2 * r * Math.PI * 2 / around), out = (look(0, 1) - look(0, -1)) / (reach(Math.min(rings, j + 1)) - reach(Math.max(0, j - 1)));
    normal.set(-(turn * cos + out * sin), 1, -(turn * sin - out * cos)).normalize().toArray(face, k * 3);
    const level = (look(5, 0) + look(-5, 0) + look(0, 3) + look(0, -3)) / 4;
    spot.set([sin * r / 1000, tall[k] / 1000, -cos * r / 1000, clamp((tall[k] - level) / 60, -1, 1)], k * 4);
    // 맨 안쪽 고리는 발밑까지 내려서 산자락 아래로 하늘이 비치지 않게 해요.
    // 등성이에 선 나무 높이만큼 점마다 들쭉날쭉하게 해요. 빛을 받는 방향은 땅의 것 그대로예요.
    const fringe = 15 * hash(i % around, j, 650) ** 1.5 * smoothstep(20, 120, tall[k]);
    way.set(sin * r, j ? tall[k] + fringe : -0.8 * r, -cos * r).normalize().multiplyScalar(590).toArray(at, k * 3);
  }
  const index = new Uint32Array(around * rings * 6);
  let n = 0;
  for (let j = rings - 1; j >= 0; j--) for (let i = 0; i < around; i++) {
    const a = j * row + i, b = a + row;
    index.set([a, a + 1, b, a + 1, b + 1, b], n); n += 6;
  }
  const g = new THREE.BufferGeometry().setIndex(new THREE.BufferAttribute(index, 1));
  g.setAttribute('position', new THREE.BufferAttribute(at, 3));
  g.setAttribute('face', new THREE.BufferAttribute(face, 3));
  g.setAttribute('spot', new THREE.BufferAttribute(spot, 4));
  const material = new THREE.MeshStandardMaterial({
    color: 0, roughness: 1, side: THREE.DoubleSide, depthWrite: false,
    // 등성이의 나무 사이는 덮은 만큼만 그려요. 화면의 투명도는 다른 데에 쓰여서 그대로 남겨요(trees.ts의 forestMaterial과 같아요).
    alphaToCoverage: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.ZeroFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
  });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 face; attribute vec4 spot; varying vec3 vWay, vFace; varying vec4 vSpot;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvWay = position; vFace = face; vSpot = spot;\ngl_Position.z = gl_Position.w * .999998;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vWay, vFace; varying vec4 vSpot; uniform float uClear, uNow, uBare, uDawn; uniform vec3 uMoon;
        ${NOISE}`)
      .replace('#include <fog_fragment>', /* glsl */ `#include <fog_fragment>
        {
        vec3 way = normalize(vWay), n = normalize(vFace);
        float turn = atan(way.x, -way.z), rise = way.y, glow = uBare * (1. - uDawn), far = length(vSpot.xz);
        // 등성이는 비탈이 눈길과 나란해지는 데예요. 거기 선 나무의 키만큼 들쭉날쭉하게 비워야 칼로 자른 선이 안 돼요.
        // top은 등성이에서 내려온 높이(m)예요. 너머의 비탈도 같은 높이까지만 비워요. 통째로 비우면 겹친 산 사이로 하늘이 깨알처럼 비쳐요.
        float line = turn * far * 130., tree = chance(vec2(floor(line), 5.)) * (1. - abs(fract(line) * 2. - 1.)), crest = dot(n, -way), pixel = far * 1000. * fwidth(rise);
        float top = abs(crest) / max(fwidth(crest), 1e-5) * pixel - 13. * (1. - tree);
        gl_FragColor.a = mix(1., clamp(top / pixel + .5, 0., 1.), smoothstep(.004, .016, rise) * step(.5, uClear));
        if (gl_FragColor.a < .05) discard;
        // 한 점에 담기는 산의 폭(km)보다 가는 무늬는 고르게 펴요. 안 그러면 차가 흔들릴 때 산이 반짝여요.
        float wide = length(fwidth(vSpot.xz)) + .0001;
        float patchy = rough(vSpot.xz * 4.), detail = 1. - smoothstep(.006, .03, wide);
        // 숲의 결은 보이는 쪽에서 재요. 땅에서 재면 누운 비탈에서 줄무늬로 늘어나요.
        vec2 seen = vec2(turn * far, vSpot.y) * 62.;
        float grain = mix(.5, drift(seen) * .6 + drift(seen * 2.3 + 9.) * .4, detail), fine = mix(.5, rough(vSpot.xz * 31. + vSpot.y * 17.), detail);
        // 숲이 산을 덮고, 벌목한 자리와 가파른 골에만 눈이 드러나요. 높은 데는 나무가 성겨져요.
        float cliff = smoothstep(.30, .56, 1. - n.y + (fine - .5) * .5 + (patchy - .5) * .3 + vSpot.w * .08) * .5;
        float wood = smoothstep(.30, .46, patchy + (fine - .5) * .5 + .12 - vSpot.w * .10) * (1. - .55 * smoothstep(.26, .46, vSpot.y + (patchy - .5) * .2)) * (.62 + .76 * (grain - .2));
        // 해 뜰 쪽 하늘이나 달을 보는 비탈이 밝아요.
        float lit = dot(n, mix(uMoon, vec3(-.45, .34, -.83), uDawn));
        float shade = (.30 + 1.05 * pow(clamp(lit * .5 + .5, 0., 1.), mix(1.2, 1.6, uDawn))) * (1. + .34 * vSpot.w);
        vec3 snow = vec3(.0034, .0039, .0046) + vec3(.0640, .0930, .1400) * glow * shade + vec3(.128, .156, .212) * uDawn * shade;
        vec3 view = snow * (1. - .62 * cliff) * mix(vec3(1.), vec3(.16, .17, .18), clamp(wood, 0., 1.));
        // 멀수록 사이의 공기가 하늘빛으로 덮고, 산자락은 고인 안개에 묻혀요.
        view = mix(view, vec3(.0036, .0040, .0046) + vec3(.0170, .0270, .0450) * glow + vec3(.118, .147, .197) * uDawn + (airColor - fogColor) * 1.5, 1. - exp(-far * mix(.10, .22, uDawn)));
        view = mix(view, airColor, exp(-max(rise + .01, 0.) * 21.) * max(uDawn, glow) * .62);
        // 골짜기 건너편의 창과 가로등. 산 아래쪽에 모여 있고 저마다 조금씩 일렁여요.
        float town = ${TOWN};
        vec2 lot = vec2(turn * 210., rise * 260.), home = floor(lot);
        float homes = step(.9 - town * .16, chance(home + 91.)) * (1. - smoothstep(-.012, .012, rise)) * smoothstep(-.17, -.05, rise) * smoothstep(.1, .5, town);
        vec2 off = fract(lot) - .3 - .4 * vec2(chance(home + 3.), chance(home + 8.));
        float warm = chance(home + 47.);
        view += homes * exp(-dot(off, off) * 46.) * mix(vec3(1.5, .72, .24), vec3(.75, .85, 1.), step(.72, warm)) * (.4 + warm) * (.85 + .15 * sin(uNow * (1.5 + warm * 3.) + warm * 40.));
        gl_FragColor.rgb = mix(gl_FragColor.rgb, gl_FragColor.rgb - airColor + view, uClear);
        }`);
  };
  const mesh = new THREE.Mesh(g, material);
  mesh.renderOrder = BEHIND + 1;
  mesh.frustumCulled = false;
  return mesh;
}

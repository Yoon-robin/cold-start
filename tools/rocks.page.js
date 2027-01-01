// tools/rocks.mjs가 브라우저 안에서 돌리는 쪽이에요. 바위 모델의 가운데에서 사방을 내다보며 가장 바깥의 겉면을 찍어, 이음매 없는 그림과 바둑판 꼴 정점으로 펴요.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

/** 그림 한 칸의 너비(픽셀), 바둑판 한 변의 칸 수, 꼭대기에서 밑으로 어디까지 펼지(라디안) */
const TILE = 448, GRID = 24, REACH = 2.05;
/** 쓸 모양: 모델과 세우는 방향(도). 게임에서 +x가 산 쪽이고 z가 길을 따라가요. */
const SHAPES = [
  ['cliff7', 0, 90, 0], ['cliff7', 0, -90, 0], ['cliff7', 180, 90, 0],
  ['cliff18', 0, 0, 0], ['cliff18', 0, 180, 0], ['cliff18', 90, 90, 0],
];
/** 비탈에 이어 붙일 결: 모델과 세우는 방향, 그림에서 이어 붙이느라 겹치는 폭(픽셀) */
const FACE = ['cliff7', 0, 90, 0], SEAM = 72;
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));

const scan = { glslVersion: THREE.GLSL3, side: THREE.DoubleSide, vertexShader: `
  out vec3 vAt, vN; out vec2 vUv;
  void main() { vAt = position; vN = normal; vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`, fragmentShader: `
  in vec3 vAt, vN; in vec2 vUv; out vec4 color; uniform sampler2D map, bump; uniform int what;
  void main() {
    // 가장 먼 겉면이 남게 깊이를 뒤집어요.
    gl_FragDepth = 1. - length(vAt) / 8.;
    if (what == 0) { color = vec4(vAt, 1.); return; }
    if (what == 1) { color = vec4(texture(map, vUv).rgb, 1.); return; }
    vec3 n = normalize(vN), q0 = dFdx(vAt), q1 = dFdy(vAt); vec2 a = dFdx(vUv), b = dFdy(vUv);
    vec3 x = cross(q1, n), y = cross(n, q0), T = x * a.x + y * b.x, B = x * a.y + y * b.y;
    float det = max(dot(T, T), dot(B, B)), k = det == 0. ? 0. : inversesqrt(det) * (gl_FrontFacing ? 1. : -1.);
    vec3 m = texture(bump, vUv).xyz * 2. - 1.;
    color = vec4(normalize(T * k * m.x + B * k * m.y + n * m.z), 1.);
  }` };
/** 네모를 원으로 옮긴 뒤 꼭대기에서 사방으로 펴요. src/view/rocks.ts의 바둑판도 같은 순서예요. */
const UNFOLD = `
  vec3 unfold(vec2 uv) {
    vec2 p = uv * 2. - 1.; vec2 d = abs(p.x) > abs(p.y) ? vec2(p.x, p.y / p.x * .7853982) : vec2(p.y, 1.5707963 - p.x / p.y * .7853982);
    if (p.x == 0. && p.y == 0.) return vec3(0., 1., 0.);
    float t = abs(d.x) * ${REACH}, a = d.y + (d.x < 0. ? 3.1415927 : 0.); return vec3(sin(t) * cos(a), cos(t), sin(t) * sin(a));
  }`;

async function load(file) {
  const { scene } = await new GLTFLoader().loadAsync(file), parts = []; scene.updateMatrixWorld(true);
  scene.traverse((mesh) => { if (mesh.isMesh) { const g = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld); parts.push({ g, map: mesh.material.map, bump: mesh.material.normalMap }); } });
  return parts;
}

/** 모양 하나를 반지름 1, 꼭대기 1에 맞추고 펴서 자리와 색, 방향을 재요. */
function unroll(renderer, parts, turn) {
  const spin = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...turn.map((a) => a * Math.PI / 180), 'YXZ')), list = parts.map((part) => ({ ...part, g: part.g.clone().applyMatrix4(spin) }));
  const box = new THREE.Box3(); for (const { g } of list) box.union(new THREE.Box3().setFromBufferAttribute(g.attributes.position));
  const size = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3()); c.y = box.min.y + size.y * .42;
  let far = 0; for (const { g } of list) { const p = g.attributes.position; for (let i = 0; i < p.count; i++) far = Math.max(far, Math.hypot((p.getX(i) - c.x) / size.x * 2, (p.getZ(i) - c.z) / size.z * 2)); }
  const fit = new THREE.Matrix4().makeScale(2 / size.x / far, 1 / (box.max.y - c.y), 2 / size.z / far).multiply(new THREE.Matrix4().makeTranslation(-c.x, -c.y, -c.z));
  const scene = new THREE.Scene(), skins = list.map(({ g, map, bump }) => { g.applyMatrix4(fit); const skin = new THREE.ShaderMaterial({ ...scan, uniforms: { map: { value: map }, bump: { value: bump }, what: { value: 0 } } }); const mesh = new THREE.Mesh(g, skin); mesh.frustumCulled = false; scene.add(mesh); return skin; });
  const cube = new THREE.WebGLCubeRenderTarget(1024, { type: THREE.HalfFloatType, generateMipmaps: false, minFilter: THREE.LinearFilter }), eye = new THREE.CubeCamera(.001, 10, cube);
  const flat = new THREE.WebGLRenderTarget(TILE, TILE, { type: THREE.FloatType }), sheet = new THREE.Scene(), cam = new THREE.Camera();
  sheet.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, depthTest: false, uniforms: { sky: { value: cube.texture } }, vertexShader: 'out vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }', fragmentShader: `in vec2 vUv; out vec4 color; uniform samplerCube sky; ${UNFOLD}
    void main() { color = vec4(0.); for (int i = 0; i < 9; i++) color += texture(sky, unfold(vUv + (vec2(i % 3, i / 3) - 1.) / ${TILE}. / 3.)) / 9.; }` })));
  const shots = [0, 1, 2].map((what) => {
    for (const skin of skins) skin.uniforms.what.value = what;
    renderer.setClearColor(0, 0); eye.update(renderer, scene); renderer.setRenderTarget(flat); renderer.render(sheet, cam);
    const out = new Float32Array(TILE * TILE * 4); renderer.readRenderTargetPixels(flat, 0, 0, TILE, TILE, out); renderer.setRenderTarget(null); return out;
  });
  cube.dispose(); flat.dispose();
  return { shots, ratio: [size.x, size.y, size.z] };
}

/** 빈 데를 안쪽 이웃으로 메워요. 모델의 밑이 트여 있으면 가장자리에 빈 데가 생겨요. */
function fill([at, tint, lean]) {
  const mid = (TILE - 1) / 2, order = Array.from({ length: TILE * TILE }, (_, i) => i).sort((a, b) => Math.max(Math.abs(a % TILE - mid), Math.abs(Math.floor(a / TILE) - mid)) - Math.max(Math.abs(b % TILE - mid), Math.abs(Math.floor(b / TILE) - mid)));
  let holes = 0;
  for (const i of order) {
    const has = at[i * 4 + 3];
    if (has > .99) continue;
    if (has > .3) { for (const list of [at, tint, lean]) for (let k = 0; k < 4; k++) list[i * 4 + k] /= has; continue; }
    const x = i % TILE, y = Math.floor(i / TILE), j = Math.round(y + Math.sign(mid - y) * Math.min(1, Math.abs(mid - y) / Math.max(1, Math.abs(mid - x)))) * TILE + Math.round(x + Math.sign(mid - x) * Math.min(1, Math.abs(mid - x) / Math.max(1, Math.abs(mid - y))));
    holes++; for (const list of [at, tint, lean]) for (let k = 0; k < 4; k++) list[i * 4 + k] = list[j * 4 + k]; at[i * 4 + 1] -= 2 / TILE;
  }
  return holes / order.length;
}

/** 모델의 앞면을 정면에서 찍어 사방이 이어지는 결로 만들어요. 밝기, 옆으로 기운 정도, 위로 기운 정도를 저마다 회색 그림으로 둬요. */
function slab(renderer, parts, turn) {
  // 세 배로 찍어 줄여야 결이 모래알처럼 깨지지 않아요.
  const wide = TILE + SEAM, fine = wide * 3, spin = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...turn.map((a) => a * Math.PI / 180), 'YXZ')), scene = new THREE.Scene(), box = new THREE.Box3();
  const skins = parts.map(({ g, map, bump }) => {
    const turned = g.clone().applyMatrix4(spin); box.union(new THREE.Box3().setFromBufferAttribute(turned.attributes.position));
    const skin = new THREE.ShaderMaterial({ ...scan, fragmentShader: scan.fragmentShader.replace('gl_FragDepth = 1. - length(vAt) / 8.;', ''), uniforms: { map: { value: map }, bump: { value: bump }, what: { value: 1 } } });
    scene.add(Object.assign(new THREE.Mesh(turned, skin), { frustumCulled: false })); return skin;
  });
  const c = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3()), half = [size.z * .33, size.y * .33], cam = new THREE.OrthographicCamera(-half[0], half[0], half[1], -half[1], 0, size.x * 4), target = new THREE.WebGLRenderTarget(fine, fine, { type: THREE.FloatType });
  cam.position.set(c.x - size.x * 2, c.y, c.z); cam.lookAt(c); cam.updateMatrixWorld();
  const [tint, lean] = [1, 2].map((what) => { for (const skin of skins) skin.uniforms.what.value = what; renderer.setRenderTarget(target); renderer.clear(); renderer.render(scene, cam); const from = new Float32Array(fine * fine * 4), out = new Float32Array(wide * wide * 4); renderer.readRenderTargetPixels(target, 0, 0, fine, fine, from); renderer.setRenderTarget(null);
    for (let y = 0; y < fine; y++) for (let x = 0; x < fine; x++) for (let k = 0; k < 4; k++) out[(Math.floor(y / 3) * wide + Math.floor(x / 3)) * 4 + k] += from[(y * fine + x) * 4 + k] / 9;
    return out;
  });
  target.dispose();
  // 첫 줄이 위로 오게 뒤집어 읽어요. 카메라의 오른쪽은 세상의 z예요.
  const at = (list, x, y, k) => list[((wide - 1 - y) * wide + x) * 4 + k], gray = new Float32Array(wide * wide);
  for (let y = 0; y < wide; y++) for (let x = 0; x < wide; x++) gray[y * wide + x] = at(tint, x, y, 0) * .3 + at(tint, x, y, 1) * .59 + at(tint, x, y, 2) * .11;
  // 넓게 어두운 데가 남으면 되풀이가 눈에 띄어요. 둘레의 평균으로 나눠 고르게 해요.
  const soft = new OffscreenCanvas(wide, wide), g = soft.getContext('2d'), image = new ImageData(wide, wide); for (let i = 0; i < wide * wide; i++) image.data.set([255 * gray[i], 255 * gray[i], 255 * gray[i], 255], i * 4);
  g.putImageData(image, 0, 0); const wash = new OffscreenCanvas(wide, wide), w = wash.getContext('2d'); w.filter = 'blur(60px)'; w.drawImage(soft, 0, 0); const mean = w.getImageData(0, 0, wide, wide).data;
  const layers = [(x, y) => .5 * (gray[y * wide + x] / Math.max(.02, mean[(y * wide + x) * 4] / Math.max(1, mean[(y * wide + x) * 4 + 3]))), (x, y) => .5 + .5 * at(lean, x, y, 2), (x, y) => .5 + .5 * at(lean, x, y, 1)];
  const fade = (v, n) => clamp((v / SEAM - .5) * 2.2 + .5 + n);
  return layers.map((read) => {
    const out = new ImageData(TILE, TILE);
    for (let y = 0; y < TILE; y++) for (let x = 0; x < TILE; x++) {
      const n = .5 * Math.sin(x * .047 + 2.1 * Math.sin(y * .061)) * Math.sin(y * .053 + 1.7 * Math.sin(x * .039)), a = x < SEAM ? fade(x, n) : 1, b = y < SEAM ? fade(y, n) : 1;
      const row = (j) => (a < 1 ? read(x + TILE, j) * (1 - a) + read(x, j) * a : read(x, j)), v = b < 1 ? row(y + TILE) * (1 - b) + row(y) * b : row(y);
      out.data.set([255 * clamp(v), 255 * clamp(v), 255 * clamp(v), 255], (y * TILE + x) * 4);
    }
    return out;
  });
}

export async function bake(base) {
  const models = {}, info = []; for (const name of new Set(SHAPES.map(([name]) => name))) models[name] = await load(`${base}/${name}.glb`);
  const renderer = new THREE.WebGLRenderer(); renderer.toneMapping = THREE.NoToneMapping; renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  const wide = TILE * 3, atlas = new OffscreenCanvas(wide, TILE * 5), paint = atlas.getContext('2d'), points = [];
  for (const [n, [name, ...turn]] of SHAPES.entries()) {
    const { shots, ratio } = unroll(renderer, models[name], turn), holes = fill(shots), [at, tint, lean] = shots;
    // 사진의 밝기는 모델마다 달라서 가운데를 맞춰요. 움푹한 데는 조금 더 어두워요.
    const light = (i) => tint[i * 4] * .3 + tint[i * 4 + 1] * .59 + tint[i * 4 + 2] * .11, all = Array.from({ length: TILE * TILE }, (_, i) => light(i)).sort((a, b) => a - b), mid = all[all.length >> 1];
    const color = new ImageData(TILE, TILE), bump = new ImageData(TILE, TILE);
    for (let i = 0; i < TILE * TILE; i++) {
      const gray = light(i);
      for (let k = 0; k < 3; k++) {
        const v = clamp((gray + (tint[i * 4 + k] - gray) * .8) / mid * .18);
        color.data[i * 4 + k] = 255 * v ** (1 / 2.2); bump.data[i * 4 + k] = 127.5 + 127.5 * lean[i * 4 + k];
      }
      color.data[i * 4 + 3] = bump.data[i * 4 + 3] = 255;
    }
    paint.putImageData(color, n % 3 * TILE, Math.floor(n / 3) * TILE); paint.putImageData(bump, n % 3 * TILE, (2 + Math.floor(n / 3)) * TILE);
    // 정점은 둘레 몇 픽셀을 고른 자리예요. 잔 굴곡은 그림의 방향이 맡아요.
    for (let j = 0; j <= GRID; j++) for (let i = 0; i <= GRID; i++) {
      const sum = [0, 0, 0]; let count = 0;
      for (let b = -4; b <= 4; b += 2) for (let a = -4; a <= 4; a += 2) { const x = clamp(Math.round(i / GRID * (TILE - 1)) + a, 0, TILE - 1), y = clamp(Math.round(j / GRID * (TILE - 1)) + b, 0, TILE - 1); for (let k = 0; k < 3; k++) sum[k] += at[(y * TILE + x) * 4 + k]; count++; }
      points.push(...sum.map((v) => v / count));
    }
    info.push(`${name} ${turn}: 본래 비율 ${ratio.map((v) => (v / ratio[0]).toFixed(2))}, 메운 데 ${(holes * 100).toFixed(1)}%, 가장 먼 점 ${at.reduce((far, _, i) => (i % 4 ? far : Math.max(far, Math.hypot(at[i], at[i + 2]))), 0).toFixed(2)}`);
  }
  for (const [n, layer] of slab(renderer, models[FACE[0]], FACE.slice(1)).entries()) paint.putImageData(layer, n * TILE, 4 * TILE);
  renderer.dispose();
  return { atlas, points, info };
}

const encode = (bytes) => { let text = ''; for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192)); return btoa(text); };
/** 그림(webp): 위 두 줄은 색, 그 아래 두 줄은 방향, 맨 아래 줄은 비탈에 이어 붙일 결. 정점(bin): 모양마다 (GRID + 1)² 개의 자리를 1/8192 단위로 */
export async function pack(base) {
  const { atlas, points, info } = await bake(base), image = new Uint8Array(await (await atlas.convertToBlob({ type: 'image/webp', quality: .72 })).arrayBuffer());
  return { image: encode(image), bytes: encode(new Uint8Array(Int16Array.from(points, (v) => Math.round(v * 8192)).buffer)), grid: GRID, count: SHAPES.length, info };
}

// tools/trees.mjs가 브라우저 안에서 돌리는 쪽이에요. 나무 모델 둘에서 쓸 나무를 골라 그림 한 장과 정점 묶음으로 구워요.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createRng } from '/src/sim/random.ts';
import { drift, litter, model } from '/src/view/trees.ts';
import { WIDE as PAINT_WIDE, TALL as PAINT_TALL, brush, grass, paintForest, powder, twigs } from '/src/view/treeTextures.ts';

const WIDE = 2048, TALL = 1024, HEIGHT = 12;
const noise = (x, y, seed) => {
  const at = (i, j) => { const n = Math.sin(i * 127.1 + j * 311.7 + seed * 74.7) * 43758.5453; return n - Math.floor(n); };
  const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v);
  return (at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b;
};
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v)), smooth = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };

/** 그림 한 조각을 담아요. 두 모델 모두 그림의 아래쪽이 하늘이라 위아래를 뒤집어 둬요. from은 원본에서 쓸 자리(0~1) */
function cut(image, [l, t, r, b], w, h) {
  const canvas = new OffscreenCanvas(w, h), g = canvas.getContext('2d', { willReadFrequently: true });
  g.imageSmoothingQuality = 'high'; g.translate(0, h); g.scale(1, -1);
  g.drawImage(image, l * image.width, t * image.height, (r - l) * image.width, (b - t) * image.height, 0, 0, w, h);
  return g.getImageData(0, 0, w, h);
}

/** 둘레 r 픽셀의 합. 가로로 한 번, 세로로 한 번 훑어요. */
function blur(from, w, h, r) {
  const mid = new Float32Array(w * h), to = new Float32Array(w * h);
  for (const [a, b, rows, length, at] of [[from, mid, h, w, (k, i) => k * w + i], [mid, to, w, h, (k, i) => i * w + k]])
    for (let k = 0; k < rows; k++) { let s = 0; for (let i = -r; i < length; i++) { if (i + r < length) s += a[at(k, i + r)]; if (i > r) s -= a[at(k, i - r - 1)]; if (i >= 0) b[at(k, i)] = s; } }
  return to;
}

/** 가지마다 눈을 얹어요. 위가 트인 데와 사진에서 볕을 받던 데에 덩이로 앉고, 그림자 진 속은 그대로 남아요. load는 눈의 양, grain은 1 m가 몇 픽셀인지, dark는 잎의 밝기 */
function snow({ data, width: w, height: h }, { load, grain, dark = 1, seed }) {
  const light = new Float32Array(w * h), solid = new Float32Array(w * h), size = (m) => Math.max(1, Math.round(grain * m));
  for (let i = 0; i < w * h; i++) { solid[i] = data[i * 4 + 3] > 110 ? 1 : 0; light[i] = solid[i] * (data[i * 4] * .3 + data[i * 4 + 1] * .6 + data[i * 4 + 2] * .1) / 255; }
  const wide = blur(light, w, h, size(.2)), many = blur(solid, w, h, size(.2)), fine = blur(light, w, h, size(.022)), few = blur(solid, w, h, size(.022));
  const r = size(.045), thick = blur(solid, w, h, r), area = (2 * r + 1) ** 2, step = size(.1), on = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x; if (!few[i]) continue;
    const mean = wide[i] / Math.max(1, many[i]), lit = (fine[i] / few[i] - mean) / (mean + .05), open = (thick[i] - (y >= step ? thick[i - step * w] : 0)) / area;
    const patch = noise(x / grain * 1.1, y / grain * 1.4, seed) * .8 + noise(x / grain * 4, y / grain * 6, seed + 9) * .6 + noise(x / grain * 12, y / grain * 16, seed + 5) * .3;
    on[i] = smooth(0, .3, open * 1.05 + lit * .42 + patch - (1.72 - load));
  }
  const out = new Uint8ClampedArray(data.length);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, p = i * 4, mean = wide[i] / Math.max(1, many[i]), near = few[i] ? fine[i] / few[i] : mean;
    // 눈은 바늘 사이를 메우고 윤곽 위로 조금 솟아요. 덩이의 아래쪽은 그늘져요.
    const s = on[i], alpha = Math.max(data[p + 3], thick[i] / area > .3 ? 255 * smooth(.45, .8, s) : 0), under = y + step < h ? on[i + step * w] : 0;
    const c = clamp(.8 + .34 * (near - mean) / (mean + .1) + .1 * (noise(x * .7, y * .7, seed) - .5), .5, 1.04) * (.66 + .34 * under);
    [214, 222, 236].forEach((white, k) => { out[p + k] = (solid[i] ? data[p + k] * dark : 30) * (1 - s) + white * c * s; }); out[p + 3] = alpha;
  }
  return new ImageData(out, w, h);
}

/** 정점을 모아요. kind는 그늘, 표면 종류(0 줄기, 1 잎, 밑동의 눈과 풀은 trees.ts와 같아요), 거리 단계 */
class Shape {
  at = []; normal = []; uv = []; kind = []; index = [];
  add(p, n, u, v, shade, surface, detail = 0) { this.at.push(p.x, p.y, p.z); this.normal.push(n.x, n.y, n.z); this.uv.push(u / WIDE, v / TALL); this.kind.push(shade, surface, detail); return this.at.length / 3 - 1; }
  geometry() {
    const g = new THREE.BufferGeometry(), color = []; for (let i = 0; i < this.kind.length; i += 3) color.push(this.kind[i], this.kind[i], this.kind[i]);
    for (const [name, list, n] of [['position', this.at, 3], ['normal', this.normal, 3], ['uv', this.uv, 2], ['color', color, 3]]) g.setAttribute(name, new THREE.Float32BufferAttribute(list, n));
    return g.setIndex(this.index);
  }
}

/** 메시의 정점을 세상 좌표로 꺼내요. 앞뒷면으로 겹친 판은 하나만 남겨요. */
function read(mesh) {
  const { position, uv } = mesh.geometry.attributes, { index } = mesh.geometry, seen = new Set(), faces = [];
  const points = Array.from({ length: position.count }, (_, i) => ({ p: new THREE.Vector3().fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld), u: uv.getX(i), v: uv.getY(i) }));
  for (let i = 0; i < index.count; i += 3) {
    const face = [0, 1, 2].map((k) => points[index.getX(i + k)]), key = face.map(({ p }) => p.toArray().map((v) => v.toFixed(2)).join()).sort().join('|');
    if (!seen.has(key)) { seen.add(key); faces.push(face); }
  }
  return faces;
}

/** 줄기를 새로 둘러요. 밑동은 땅속까지 이어서 경사에서 뜨지 않게 해요. */
function trunk(shape, thick, tile, sides, shade) {
  const rows = [-1.1, .1, .5, 1.4, 4.5, 8, HEIGHT - .1];
  for (const [i, y] of rows.entries()) for (let j = 0; j <= sides; j++) {
    const a = j / sides * Math.PI * 2, n = new THREE.Vector3(Math.sin(a), 0, Math.cos(a)), t = Math.abs(((y + 1.1) / 3.6) % 2 - 1), r = thick * (1.02 - Math.max(0, y) / HEIGHT) ** .85 * (1 + .5 * Math.exp(-Math.max(0, y) * 2.4));
    const k = shape.add(new THREE.Vector3(n.x * r, y, n.z * r), n, tile.x + 3 + j / sides * (tile.w - 6), tile.y + 3 + t * (tile.h - 6), i ? shade * (.72 + .28 * Math.min(1, y / 9)) : .2, 0);
    if (i && j) shape.index.push(k - sides - 2, k - sides - 1, k - 1, k - 1, k - sides - 1, k);
  }
}

/** 잎 판을 붙여요. 줄기에 가까운 속은 어둡고 바깥은 밝아요. lit은 높이마다 가장 먼 잎까지의 거리를 알려 줘요. */
function leaves(shape, faces, tile, reach, turn = 0, dark = 1, detail = 0) {
  const [l, t, r, b] = tile.from, seen = new Map(), up = new THREE.Vector3(0, 1, 0);
  for (const face of faces) {
    // 그림 자리가 한 바퀴 넘어간 판도 있어요.
    const mid = (key) => Math.floor((face[0][key] + face[1][key] + face[2][key]) / 3), wrap = { u: mid('u'), v: mid('v') };
    const ids = face.map((point) => {
      if (seen.has(point)) return seen.get(point);
      const p = point.p.clone().applyAxisAngle(up, turn), far = Math.hypot(p.x, p.z), out = clamp(far / reach(p.y));
      const n = new THREE.Vector3(p.x / (far || 1) * (.25 + .75 * out), .42, p.z / (far || 1) * (.25 + .75 * out)).normalize();
      const u = tile.x + clamp((point.u - wrap.u - l) / (r - l), .004, .996) * tile.w, v = tile.y + (1 - clamp((point.v - wrap.v - t) / (b - t), .004, .996)) * tile.h;
      const id = shape.add(p, n, u, v, (.34 + .7 * out ** 1.3) * dark, 1, detail); seen.set(point, id); return id;
    });
    shape.index.push(...ids);
  }
}

/** 잎을 높이 low에서 12 m까지, 밑폭이 키의 wide배가 되게 옮겨요. taper만큼 위를 좁히고 아래를 넓혀요. 모델의 전나무는 기둥에 가까워서 진짜처럼 원뿔로 만들어요. */
function fit(faces, low, wide, c, taper = 0) {
  const points = [...new Set(faces.flat())].map(({ p }) => p), box = new THREE.Box3().setFromPoints(points); c ??= box.getCenter(new THREE.Vector3());
  const far = points.map((p) => Math.hypot(p.x - c.x, p.z - c.z)).sort((a, b) => a - b), side = HEIGHT * wide / 2 / far[Math.floor(far.length * .985)], tall = (HEIGHT - low) / (box.max.y - box.min.y);
  for (const p of points) { const y = low + (p.y - box.min.y) * tall, w = side * (1 + taper * (.55 - y / HEIGHT) * 1.6); p.set((p.x - c.x) * w, y, (p.z - c.z) * w); }
}
/** 높이마다 잎이 뻗은 거리 */
function envelope(faces) {
  const bins = new Float32Array(26); for (const { p } of faces.flat()) { const i = clamp(Math.floor(p.y * 2), 0, 25); bins[i] = Math.max(bins[i], Math.hypot(p.x, p.z)); }
  return (y) => { const i = clamp(Math.floor(y * 2), 0, 25); return Math.max(.25, bins[i], bins[Math.min(25, i + 1)] * .9, bins[Math.max(0, i - 1)] * .9); };
}

export async function bake(files) {
  const load = (file) => new GLTFLoader().loadAsync(file), [forest, spruce] = await Promise.all(files.map(load)), meshes = new Map();
  for (const [key, { scene }] of Object.entries({ forest, spruce })) { scene.updateMatrixWorld(true); scene.traverse((mesh) => { if (mesh.isMesh) meshes.set(`${key}/${mesh.name}`, mesh); }); }
  const find = (name) => meshes.get(name) ?? (() => { throw new Error(`${name}이 없어요: ${[...meshes.keys()].join(' ')}`); })(), picture = (name) => find(name).material.map.image;
  const atlas = new OffscreenCanvas(WIDE, TALL), paint = atlas.getContext('2d', { willReadFrequently: true }), tiles = {}, all = [0, 0, 1, 1];
  const put = (name, image, x, y, from) => { paint.putImageData(image, x, y); tiles[name] = { x, y, w: image.width, h: image.height, from }; };
  const branch = (name) => `forest/Tree_Branches_01${name}_Tree_Branches_01_0`, stem = (name) => `forest/Tree_Trunk_01${name}_Tree_Trunk_01_0`, whole = (name) => `forest/Background_Tree_Atlas${name}_Background_Tree_Atlas_0`;
  put('branches', snow(cut(picture(branch('')), all, 512, 512), { load: 1.06, grain: 95, dark: .85, seed: 3 }), 0, 0, all);
  put('bark', snow(cut(picture(stem('')), all, 128, 512), { load: -.05, grain: 130, dark: .8, seed: 5 }), 512, 0, all);
  const SPRAYS = { big_branch_1: 'Object_10', big_branch_2: 'Object_12', average_branch_1: 'Object_58', average_branch_2: 'Object_60', small_branch_1: 'Object_106', small_branch_2: 'Object_108' };
  for (const [i, [name, mesh]] of Object.entries(SPRAYS).entries()) put(name, snow(cut(picture(`spruce/${mesh}`), all, i < 4 ? 256 : 128, 256), { load: 1.06, grain: i < 4 ? 62 : 90, dark: .55, seed: 11 + i }), i < 4 ? (i % 2) * 256 : 512, 512 + (i < 4 ? i >> 1 : i - 4) * 256, all);
  const PINES = { '005': [.3815, 0, .5045, .48], '007': [.129, .497, .2505, 1] };
  for (const [i, [name, from]] of Object.entries(PINES).entries()) put(name, snow(cut(picture(whole('005')), from, 200, 832), { load: 1.02, grain: 50, dark: 1, seed: 31 + i }), 640 + i * 200, 0, from);

  const trees = {};
  // 가지 그림 몇 장을 줄기에 둘러 세운 전나무 셋. 한 벌 더 돌려 붙여 빈 데를 메워요.
  for (const [name, leaf, low, wide, turn] of [['firA', '002', .6, .38, 1.1], ['firB', '', 1.9, .3, .8], ['firD', '001', 1.1, .34, 1.3]]) {
    const faces = read(find(branch(leaf))), shape = new Shape(); fit(faces, low, wide, undefined, .36);
    const reach = envelope(faces); trunk(shape, .17, tiles.bark, 7, .62); leaves(shape, faces, tiles.branches, reach); leaves(shape, faces, tiles.branches, reach, turn, .85); trees[name] = shape;
  }
  // 처진 가지 일흔 개를 하나하나 붙인 가문비나무
  const parts = [...meshes].filter(([key, { material }]) => key.startsWith('spruce/') && material.name in tiles && !/Object_[46]$/.test(key)).map(([, mesh]) => [mesh.material.name, read(mesh)]), spread = parts.flatMap(([, faces]) => faces);
  fit(spread, .3, .4);
  const reach = envelope(spread); trees.firC = new Shape(); trunk(trees.firC, .18, tiles.bark, 7, .6); for (const [name, faces] of parts) leaves(trees.firC, faces, tiles[name], reach);
  for (const [name, [l, t, r, b]] of Object.entries(PINES)) {
    const shape = new Shape(), faces = read(find(whole(name))), wood = new THREE.Box3().setFromPoints(faces.filter((face) => face.every(({ u }) => u > .93)).flat().map(({ p }) => p)), cards = faces.filter((face) => face.every(({ u, v }) => u > l - .01 && u < r + .01 && v > t - .01 && v < b + .01));
    fit(cards, 0, name === '005' ? .3 : .27, wood.getCenter(new THREE.Vector3())); trunk(shape, .15, tiles.bark, 7, .8); leaves(shape, cards, tiles[name], () => 1.2);
    // 바로 옆에서는 판 석 장이 얇아 보여서 사이마다 한 장씩 더 세워요.
    leaves(shape, cards, tiles[name], () => 1.2, Math.PI / 6, .9, 1); trees[`pine${name}`] = shape;
  }
  // 멀리 서는 전나무는 옆에서 찍은 사진 석 장을 엇갈려 세워요. 찍은 것이 가까운 나무 그대로라 바뀌는 순간이 안 보여요.
  const SIDES = 3, W = 160, H = 512, SCALE = 4, LOW = -.7, stage = document.createElement('canvas'); stage.width = W * SCALE; stage.height = H * SCALE;
  const renderer = new THREE.WebGLRenderer({ canvas: stage, antialias: true, alpha: true, preserveDrawingBuffer: true }), map = new THREE.CanvasTexture(atlas); map.flipY = false; map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
  const skin = new THREE.MeshBasicMaterial({ map, vertexColors: true, alphaTest: .45, side: THREE.DoubleSide });
  for (const [i, name] of ['firA', 'firB', 'firC', 'firD'].entries()) {
    const near = trees[name], far = trees[name.replace('fir', 'far')] = new Shape(), scene = new THREE.Scene(), half = near.at.reduce((most, _, k) => (k % 3 ? most : Math.max(most, Math.hypot(near.at[k], near.at[k + 2]))), 0) * .96;
    scene.add(new THREE.Mesh(near.geometry(), skin));
    for (let k = 0; k < SIDES; k++) {
      const a = k / SIDES * Math.PI, x = 1056 + (i * SIDES + k) % 6 * (W + 4), y = i * SIDES + k < 6 ? 0 : H, cam = new THREE.OrthographicCamera(-half, half, HEIGHT + .05, LOW, 1, 60), right = new THREE.Vector3(Math.cos(a), 0, -Math.sin(a));
      cam.position.set(Math.sin(a) * 30, 0, Math.cos(a) * 30); cam.lookAt(0, 0, 0); renderer.render(scene, cam);
      const small = new OffscreenCanvas(W * 2, H * 2), g = small.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(stage, 0, 0, W * 2, H * 2); paint.imageSmoothingQuality = 'high'; paint.drawImage(small, x, y, W, H);
      // 줄마다 정점을 둬서, 자리마다 다른 굽이를 가까운 나무와 똑같이 받게 해요.
      for (let row = 0; row <= 6; row++) for (const side of [-1, 1]) {
        const t = row / 6, id = far.add(right.clone().multiplyScalar(side * half).setY(HEIGHT + .05 + (LOW - HEIGHT - .05) * t), right.clone().multiplyScalar(side * .9).setY(.42).normalize(), x + 1 + (side + 1) / 2 * (W - 2), y + t * (H - 1) + .5, 1, 1);
        if (row && side > 0) far.index.push(id - 3, id - 2, id - 1, id - 1, id - 2, id);
      }
    }
  }
  renderer.dispose();

  // 밑동의 눈 접시와 마른 풀은 게임이 그리는 무늬를 그대로 옮겨 담아요.
  const painted = paintForest().image.data, spots = [[powder, [640, 836, 256, 32]], [grass, [640, 872, 256, 144]], [brush, [900, 836, 140, 114]]];
  for (const [[l, t, w, h], to] of spots) { const image = new ImageData(w, h); for (let j = 0; j < h; j++) image.data.set(painted.subarray(((t + j) * PAINT_WIDE + l) * 4, ((t + j) * PAINT_WIDE + l + w) * 4), j * w * 4); const canvas = new OffscreenCanvas(w, h); canvas.getContext('2d').putImageData(image, 0, 0); paint.drawImage(canvas, ...to); }
  // 잔가지 무늬는 덤불 무늬로 대신해요.
  const places = [...spots, ...twigs.map((tile) => [tile, spots[2][1]])];
  for (const [i, shape] of ['firA', 'firB', 'firC', 'firD', 'pine005', 'pine007'].map((name) => trees[name]).entries()) {
    const foot = model(); drift(foot, createRng(789 + i), 1.1, true); litter(foot, 251 + i * 3, .9, true);
    const { position, normal, uv, color } = foot.build().attributes, index = foot.build().index.array, first = shape.at.length / 3;
    for (let k = 0; k < position.count; k++) {
      const u = uv.getX(k) * PAINT_WIDE, v = uv.getY(k) * PAINT_TALL, [[l, t, w, h], [x, y, wide, tall]] = places.find(([[l, t, w, h]]) => u > l && u < l + w && v > t && v < t + h);
      shape.add(new THREE.Vector3().fromBufferAttribute(position, k), new THREE.Vector3().fromBufferAttribute(normal, k).normalize(), x + (u - l) / w * wide, y + (v - t) / h * tall, color.getX(k), color.getY(k), color.getZ(k));
    }
    shape.index.push(...Array.from(index, (k) => k + first));
  }
  return { atlas, trees };
}

const encode = (bytes) => { let text = ''; for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192)); return btoa(text); };
/** 그림(webp)과 정점 묶음. 정점은 종류별로 이어 담아요: 자리(mm), 그림 자리, 순서, 방향, 그늘과 종류 */
export async function pack(files) {
  const { atlas, trees } = await bake(files), list = Object.entries(trees), all = (key) => list.flatMap(([, shape]) => shape[key]);
  const parts = [Int16Array.from(all('at'), (v) => Math.round(v * 1000)), Uint16Array.from(all('uv'), (v) => Math.round(clamp(v) * 65535)), Uint16Array.from(all('index')), Int8Array.from(all('normal'), (v) => Math.round(v * 127)), Int8Array.from(all('kind'), (v, i) => Math.round(i % 3 ? v : v * 100))];
  const bytes = new Uint8Array(parts.reduce((sum, { byteLength }) => sum + byteLength, 0)); let at = 0; for (const part of parts) { bytes.set(new Uint8Array(part.buffer), at); at += part.byteLength; }
  const image = new Uint8Array(await (await atlas.convertToBlob({ type: 'image/webp', quality: .8 })).arrayBuffer());
  return { image: encode(image), bytes: encode(bytes), shapes: Object.fromEntries(list.map(([name, { at, index }]) => [name, [at.length / 3, index.length]])) };
}

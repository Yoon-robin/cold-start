import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export type Point = [number, number, number];
export type Geometry = THREE.BufferGeometry;
export const TAU = 2 * Math.PI;
export const range = (n: number) => Array.from({ length: n + 1 }, (_, i) => i / n);

// 작은 부품 치수는 mm로 통일하고 차에 붙일 때 한 번만 m로 바꿔요.
export function group(parent: THREE.Object3D, x = 0, y = 0, z = 0, pitch = 0, yaw = 0) {
  const obj = new THREE.Group();
  obj.position.set(x, y, z);
  obj.rotation.set(pitch, yaw, 0);
  parent.add(obj);
  return obj;
}

export function part(parent: THREE.Object3D, material: THREE.Material, geo: Geometry, tint = 0xffffff) {
  if (material.vertexColors && !geo.hasAttribute('color')) {
    const c = new THREE.Color(tint);
    const colors = new Float32Array(geo.attributes.position.count * 3);
    for (let i = 0; i < colors.length; i += 3) c.toArray(colors, i);
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  }
  if (material.userData.base) {
    if (material.userData.kind === 0) {
      const { position, uv } = geo.attributes;
      for (let i = 0; i < position.count; i++) {
        uv.setXY(i, (position.getX(i) + .4 * position.getZ(i)) / 95, (position.getY(i) - .83 * position.getZ(i)) / 95);
      }
    }
    geo.setAttribute('finish', new THREE.Float32BufferAttribute(new Float32Array(geo.attributes.position.count).fill(material.userData.kind), 1));
  }
  const mesh = new THREE.Mesh(geo, material.userData.base ?? material);
  parent.add(mesh);
  return mesh;
}

// 회전축을 공유하는 부품만 묶어요. 부모의 축과 축척은 그대로 남겨요.
export function batch(root: THREE.Group) {
  const sets = new Map<THREE.Material, Geometry[]>();
  root.updateWorldMatrix(true, true);
  const inverse = root.matrixWorld.clone().invert();
  root.traverse(o => {
    if (!(o instanceof THREE.Mesh)) return;
    const g = o.geometry as Geometry;
    g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inverse, o.matrixWorld));
    if (!sets.has(o.material)) sets.set(o.material, []);
    sets.get(o.material)!.push(g);
  });
  root.clear();
  for (const [material, parts] of sets) root.add(new THREE.Mesh(mergeGeometries(parts), material));
}

export function bend(g: Geometry, f: (x: number, y: number, z: number) => Point) {
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) p.setXYZ(i, ...f(p.getX(i), p.getY(i), p.getZ(i)));
  g.computeVertexNormals();
  return g;
}

// 둘레가 닫히는 곳은 정점을 공유해야 반사광이 끊기지 않아요.
export function skin(rows: Point[][], loop = false, caps = false) {
  const n = rows[0].length;
  const indices: number[] = [], uv: number[] = [], pos: number[] = [];
  rows.forEach((row, i) => row.forEach(([x, y, z], j) => {
    pos.push(x, y, z);
    uv.push((x + z * 0.41) / 95, (y - z * 0.83) / 95);
    if (i && (j || loop)) {
      const b = i * n + j, a = j ? b - 1 : b + n - 1;
      indices.push(a - n, b - n, b, a - n, b, a);
    }
  }));
  if (caps) {
    const end = (rows.length - 1) * n;
    for (let j = 1; j < n - 1; j++) indices.push(0, j + 1, j, end, end + j, end + j + 1);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function outline(w: number, h: number, r: number, z: number, n: number): Point[] {
  r = Math.min(r, w / 2 - 0.01, h / 2 - 0.01);
  return [0, 1, 2, 3].flatMap(i => range(n).map((t): Point => {
    const a = (i + t) * Math.PI / 2;
    return [(i === 0 || i === 3 ? 1 : -1) * (w / 2 - r) + Math.cos(a) * r,
      (i < 2 ? 1 : -1) * (h / 2 - r) + Math.sin(a) * r, z];
  }));
}

export function shell(w: number, h: number, r: number, profile: [inset: number, z: number][], n = 4, caps = false) {
  return skin(profile.map(([d, z]) => outline(w - 2 * d, h - 2 * d, Math.max(0.1, r - d), z, n)), true, caps);
}

export function pad(w: number, h: number, d: number, r = 3, b = 1, n = 2) {
  b = Math.min(b, d * 0.45, r * 0.92);
  const z = d / 2;
  return shell(w, h, r, [[b, -z], [0, b - z], [0, z - b], [b * 0.32, z - b * 0.21], [b, z], [b + 0.12, z]], n, true);
}

export function face(w: number, h: number, r: number, u0 = 0, v0 = 0, u1 = 1, v1 = 1) {
  const points = outline(w, h, r, 0, 6);
  const geo = skin([points]);
  const index: number[] = [];
  points.forEach(([x, y], i) => {
    geo.attributes.uv.setXY(i, u0 + (u1 - u0) * (0.5 + x / w), v0 + (v1 - v0) * (0.5 + y / h));
    if (i > 1) index.push(0, i - 1, i);
  });
  geo.setIndex(index);
  geo.computeVertexNormals();
  return geo;
}

export function tube(points: Point[], radius: number, segments = 6, steps = points.length - 1) {
  const knots = points.map(p => new THREE.Vector3(...p));
  const last = knots.length - 1;
  const path = steps === last ? knots : range(steps).map(t => {
    const i = Math.min(last - 1, Math.floor(t * last)), u = t * last - i;
    const a = knots[Math.max(0, i - 1)], b = knots[i], c = knots[i + 1], d = knots[Math.min(last, i + 2)];
    return b.clone().lerp(c, u * u * (3 - 2 * u))
      .addScaledVector(c.clone().sub(a), .5 * u * (1 - u) ** 2)
      .addScaledVector(d.clone().sub(b), -.5 * u * u * (1 - u));
  });
  // 앞 단면의 축을 다음 단면에 투영해야 수직으로 꺾여도 관이 뒤집히지 않아요.
  const axis = new THREE.Vector3(1, 0, 0);
  return skin(path.map((p, i) => {
    const tangent = path[Math.min(steps, i + 1)].clone().sub(path[Math.max(0, i - 1)]).normalize();
    if (Math.abs(tangent.dot(axis)) > .999) axis.set(Math.abs(tangent.x) < .9 ? 1 : 0, Math.abs(tangent.x) < .9 ? 0 : 1, 0);
    axis.projectOnPlane(tangent).normalize();
    const other = tangent.clone().cross(axis);
    return Array.from({ length: segments }, (_, j): Point => {
      const a = TAU * j / segments;
      return p.clone().addScaledVector(axis, radius * Math.cos(a)).addScaledVector(other, radius * Math.sin(a)).toArray();
    });
  }), true);
}

export function dial(profile: [radius: number, z: number][], n = 24) {
  return skin(profile.map(([r, z]) => Array.from({ length: n }, (_, i): Point =>
    [r * Math.cos(TAU * i / n), r * Math.sin(TAU * i / n), z])), true);
}

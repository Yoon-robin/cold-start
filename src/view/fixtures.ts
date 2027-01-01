import * as THREE from 'three';
import type { Sample } from '../sim/road.ts';

export const V = THREE.Vector3;
type Point = THREE.Vector3;
export type Frame = (x: number, y: number, z?: number) => Point;

export function frame(p: Pick<Sample, 'x' | 'y' | 'z' | 'psi'>, lat = 0, height = 0, psi = p.psi): Frame {
  const x0 = p.x + Math.cos(p.psi) * lat, z0 = p.z + Math.sin(p.psi) * lat;
  const c = Math.cos(psi), s = Math.sin(psi);
  return (x, y, z = 0) => new V(x0 + c * x - s * z, p.y + height + y, z0 + s * x + c * z);
}

export const steel = 0xadb5b9, iron = 0x505456, rubber = 0x282728, frost = 0xf4f8ff;
export const sides = [-1, 1] as const;

// 작은 부품마다 임시 메시를 만들면 스트리밍 도중 쓰레기 수집이 몰려요.
export class Batch {
  private xyz = new Float32Array(3072);
  private rgb = new Float32Array(3072);
  private uv = new Float32Array(2048);
  private indices = new Uint16Array(6144);
  private count = 0;
  size = 0;
  private color = new THREE.Color();
  private tint = -1;

  clear() {
    this.count = 0;
    this.size = 0;
  }

  vertex(p: Point, color: number, u = 0, v = 0, light = 1) {
    if (this.tint !== color) {
      this.tint = color;
      this.color.setHex(color);
    }
    const i = this.size++, k = i * 3;
    if (k === this.xyz.length) {
      this.xyz = grow(this.xyz);
      this.rgb = grow(this.rgb);
      this.uv = grow(this.uv);
    }
    this.xyz[k] = p.x; this.xyz[k + 1] = p.y; this.xyz[k + 2] = p.z;
    this.rgb[k] = this.color.r * light; this.rgb[k + 1] = this.color.g * light; this.rgb[k + 2] = this.color.b * light;
    this.uv[i * 2] = u; this.uv[i * 2 + 1] = v;
  }

  triangle(a: number, b: number, c: number) {
    const i = this.count;
    if (i === this.indices.length) {
      const larger = new Uint16Array(i * 2);
      larger.set(this.indices);
      this.indices = larger;
    }
    this.indices[i] = a; this.indices[i + 1] = b; this.indices[i + 2] = c;
    this.count += 3;
  }

  join(a: number, b: number, c: number, d: number) {
    this.triangle(a, b, c);
    this.triangle(a, c, d);
  }

  quad(a: Point, b: Point, c: Point, d: Point, color: number, u = 0, v = 0, du = 1, dv = 1) {
    const i = this.size;
    this.vertex(a, color, u, v);
    this.vertex(b, color, u + du, v);
    this.vertex(c, color, u + du, v + dv);
    this.vertex(d, color, u, v + dv);
    this.join(i, i + 1, i + 2, i + 3);
  }

  box(f: Frame, color: number, x: number, y: number, z: number, w: number, h: number, depth: number) {
    const l = x - w / 2, r = x + w / 2, t = y + h / 2, b = y - h / 2, far = z - depth / 2, near = z + depth / 2;
    const a = f(l, b, near), e = f(r, b, near), c = f(r, t, near), d = f(l, t, near);
    const i = f(l, b, far), j = f(r, b, far), k = f(r, t, far), m = f(l, t, far);
    this.quad(a, e, c, d, color);
    this.quad(j, i, m, k, color);
    this.quad(i, a, d, m, color);
    this.quad(e, j, k, c, color);
    this.quad(d, c, k, m, color);
    this.quad(i, j, e, a, color);
  }

  rod(a: Point, b: Point, radius: number, color: number, n = 7, end = radius, caps = false) {
    const axis = b.clone().sub(a).normalize();
    const right = (Math.abs(axis.y) > 0.95 ? new V(0, 0, 1) : new V(0, 1, 0)).cross(axis).normalize();
    const up = axis.clone().cross(right);
    const base = this.size, v = new V(), point = new V();
    for (let j = 0; j < n; j++) {
      const angle = j * 2 * Math.PI / n;
      v.copy(right).multiplyScalar(Math.cos(angle)).addScaledVector(up, Math.sin(angle));
      this.vertex(point.copy(a).addScaledVector(v, radius), color, j / n, 0);
      this.vertex(point.copy(b).addScaledVector(v, end), color, j / n, 1);
      const i = base + j * 2, k = base + (j + 1) % n * 2;
      this.join(i, k, k + 1, i + 1);
    }
    if (caps) {
      this.disc(a, b, radius, color, n, -1);
      this.disc(b, a, end, color, n, -1);
    }
  }

  disc(center: Point, facing: Point, radius: number, color: number, n = 10, sign = 1, u = 0.5, v = 0.5, span = 0.5) {
    const axis = facing.clone().sub(center).normalize().multiplyScalar(sign);
    const right = (Math.abs(axis.y) > 0.95 ? new V(0, 0, 1) : new V(0, 1, 0)).cross(axis).normalize();
    const up = axis.clone().cross(right);
    const i = this.size;
    for (let j = 0; j < n; j++) {
      const angle = j * 2 * Math.PI / n, x = Math.cos(angle), y = Math.sin(angle);
      this.vertex(center.clone().addScaledVector(right, radius * x).addScaledVector(up, radius * y), color, u + span * x, v + span * y);
      if (j > 1) this.triangle(i, i + j - 1, i + j);
    }
  }

  geometry(worldUV = false) {
    const g = new THREE.BufferGeometry();
    const p = this.xyz.slice(0, this.size * 3), index = this.indices.slice(0, this.count);
    g.setAttribute('position', new THREE.BufferAttribute(p, 3));
    g.setAttribute('color', new THREE.BufferAttribute(this.rgb.slice(0, p.length), 3));
    const uv = this.uv.slice(0, this.size * 2);
    if (worldUV) for (let i = 0; i < this.size; i++) {
      const y = p[i * 3 + 1];
      uv[i * 2] = p[i * 3] + 0.37 * y;
      uv[i * 2 + 1] = p[i * 3 + 2] + 0.91 * y;
    }
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setIndex(new THREE.BufferAttribute(index, 1));
    g.setAttribute('normal', new THREE.BufferAttribute(normals(p, index), 3));
    return g;
  }
}

function grow(buffer: Float32Array) {
  const next = new Float32Array(buffer.length * 2);
  next.set(buffer);
  return next;
}

// 짧은 부품이 많아 법선을 모을 때 속성 접근자를 거치지 않아요.
function normals(p: Float32Array, index: Uint16Array) {
  const n = new Float32Array(p.length);
  for (let i = 0; i < index.length; i += 3) {
    const a = index[i] * 3, b = index[i + 1] * 3, c = index[i + 2] * 3;
    const x = p[b] - p[a], y = p[b + 1] - p[a + 1], z = p[b + 2] - p[a + 2];
    const u = p[c] - p[a], v = p[c + 1] - p[a + 1], w = p[c + 2] - p[a + 2];
    const nx = y * w - z * v, ny = z * u - x * w, nz = x * v - y * u;
    for (let j = i; j < i + 3; j++) {
      const k = index[j] * 3;
      n[k] += nx; n[k + 1] += ny; n[k + 2] += nz;
    }
  }
  for (let i = 0; i < n.length; i += 3) {
    const x = n[i], y = n[i + 1], z = n[i + 2];
    const s = 1 / (Math.sqrt(x * x + y * y + z * z) || 1);
    n[i] *= s; n[i + 1] *= s; n[i + 2] *= s;
  }
  return n;
}

export function batches() {
  return {
    fence: new Batch(), metal: new Batch(), soft: new Batch(), snow: new Batch(), zinc: new Batch(),
    sign: new Batch(), lamp: new Batch(), led: new Batch(), concrete: new Batch(), wall: new Batch(), tunnel: new Batch(), glass: new Batch(),
    pane: new Batch(), neon: new Batch(), shine: new Batch(),
  };
}
export type Parts = ReturnType<typeof batches>;

// 타원 단면을 잇되 아래쪽은 그늘이 져요.
export function mound(batch: Batch, f: Frame, x: number, y: number, z: number, w: number, h: number, d: number, color = frost, n = 8) {
  const i = batch.size;
  for (let j = 0; j < n; j++) {
    const t = j * Math.PI * 2 / n, dx = Math.cos(t) * w, dz = Math.sin(t) * d;
    batch.vertex(f(x + dx, y - h * 0.32, z + dz), color, 0, 0, 0.55);
    batch.vertex(f(x + dx * 0.82, y + h * 0.58, z + dz * 0.82), color, 0, 1, 0.9);
    const a = i + j * 2, b = i + (j + 1) % n * 2;
    batch.join(a, a + 1, b + 1, b);
    batch.triangle(a + 1, i + 2 * n, b + 1);
  }
  batch.vertex(f(x, y + h, z), color);
}

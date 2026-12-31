import * as THREE from 'three';
import type { Land } from '../sim/land.ts';
import { clamp, hash } from '../sim/random.ts';
import type { Road, Side } from '../sim/road.ts';
import { Batch, frame, frost, mound, sides, V, type Parts } from './fixtures.ts';
import { SHINE } from './snowfall.ts';
import { paintGlow } from './textures.ts';
import type { Weather } from './weather.ts';

/** 울타리 말뚝의 간격과, 길 가운데에서 떨어진 거리(m) */
const GAP = 2.6, FENCE = 9.1;

/** 길 가운데에서 lat만큼 떨어진 땅이 고원이고 다른 길에서 멀면 그 높이 */
function floorAt(road: Road, s: number, lat: number): { f: ReturnType<typeof frame>; y: number } | null {
  const p = road.at(s), f = frame(p, lat), at = f(0, 0), { y, gap } = road.survey(at.x, at.z);
  return p.land.kind === 'field' && p.ease > 0.55 && !p.tunnel && gap > Math.abs(lat) - 0.3 ? { f, y: y - p.y } : null;
}

/** 고원 목장의 나무 울타리와, 흰 비닐로 싼 볏짚 뭉치 */
export function pasture(parts: Parts, road: Road, from: number, to: number): void {
  const { soft, snow } = parts, wood = [0x6b5845, 0x5b4a3b, 0x776552];
  for (let n = Math.ceil(from / GAP); n * GAP < to; n++) for (const side of sides) {
    const a = floorAt(road, n * GAP, side * FENCE), b = floorAt(road, (n + 1) * GAP, side * FENCE);
    if (!a) continue;
    const lean = (hash(n, side, 4) - 0.5) * 0.16, high = 1.18 + hash(n, side, 6) * 0.14, tint = wood[Math.floor(hash(n, side, 8) * 3)];
    soft.rod(a.f(0, a.y - 0.6), a.f(lean, a.y + high), 0.062, tint, 6, 0.055);
    mound(snow, a.f, lean, a.y + high + 0.01, 0, 0.075, 0.1, 0.075, frost, 6);
    // 가로대는 군데군데 빠져 있어요.
    if (b) for (const [i, h] of [0.52, 0.98].entries()) if (hash(n, side * 3 + i, 9) > 0.1) {
      const p = a.f(0, a.y + h), q = b.f(0, b.y + h - (hash(n, i, 3) < 0.05 ? 0.4 : 0));
      soft.rod(p, q, 0.042, tint, 5);
      const lift = 0.045, wide = 0.035, c = new V().subVectors(q, p).normalize(), out = new V(-c.z, 0, c.x).multiplyScalar(wide);
      const top = (v: THREE.Vector3, sign: number) => v.clone().addScaledVector(out, sign).setY(v.y + lift);
      snow.quad(top(p, -1), top(q, -1), top(q, 1), top(p, 1), frost);
    }
  }
  for (let n = Math.ceil(from / 34); n * 34 < to; n++) {
    if (hash(n, 1, road.seed + 41) > 0.62) continue;
    const side: Side = hash(n, 2, road.seed + 41) < 0.5 ? -1 : 1, count = 2 + Math.floor(hash(n, 3, 41) * 5), lat = 14 + hash(n, 4, 41) * 14;
    for (let i = 0; i < count; i++) {
      const spot = floorAt(road, n * 34 + i * 1.75, side * (lat + (i % 2) * 0.3));
      if (!spot) continue;
      const { f, y } = spot, r = 0.68;
      snow.rod(f(-0.62, y + r - 0.12), f(0.62, y + r - 0.12), r, 0xc6cdd2, 14, r, true);
      mound(snow, f, 0, y + 2 * r - 0.16, 0, 0.6, 0.17, 0.5, frost, 10);
      mound(snow, f, 0, y + 0.02, 0, 0.9, 0.22, 0.95, frost, 10);
    }
  }
}

/** 축의 높이와 날개의 길이(m), 길에서 떨어진 거리(m), 보이기 시작하는 거리(m) */
const HUB = 62, BLADE = 33, AWAY = 165, SEEN = 520;
const COUNT = 4;
/** 날개의 단면: 길이의 몫, 앞날과 뒷날(m), 도는 쪽의 반대로 휜 만큼(m), 바람에 앞으로 휜 만큼(m), 진하기. 끝은 빨라서 옅게 번져요. */
const FOIL = [[0.02, -0.6, 0.6, 0, 0, 1], [0.09, -0.65, 0.95, 0, 0.1, 1], [0.2, -0.7, 1.75, 0.02, 0.3, 1], [0.4, -0.62, 1.1, 0.12, 0.8, 0.94], [0.65, -0.56, 0.62, 0.42, 1.8, 0.78], [0.86, -0.5, 0.36, 0.9, 3, 0.55], [1, -0.3, 0.12, 1.4, 4, 0.2]];
const MOON = new V(-0.5, 0.35, 0.8).normalize();

/** 고원에 선 풍력발전기. 멀어서 안개에 옅어진 색을 바로 칠하고, 꼭대기의 빨간 등이 천천히 깜빡여요. */
export class Turbines {
  readonly group = new THREE.Group();
  private readonly towers: { stand: THREE.Group; rotor: THREE.Mesh; lamp: THREE.Sprite; phase: number }[] = [];
  private readonly material = new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, transparent: true });
  private land: Land | null = null;
  private road: Road | null = null;

  constructor() {
    const body = new Batch(), rotor = new Batch(), glow = paintGlow();
    body.rod(new V(0, 0, 0), new V(0, HUB, 0), 1.9, 0xffffff, 12, 1.15);
    body.box((x, y, z = 0) => new V(x, y, z), 0xf0f0f0, 0, HUB + 0.7, -1.2, 2.6, 2.7, 7.4);
    for (let i = 0; i < 3; i++) {
      const a = i * Math.PI * 2 / 3, c = Math.cos(a), s = Math.sin(a), at = (along: number, across: number) => new V(s * along + c * across, c * along - s * across, 0);
      for (const [t, fore, aft, sweep, bend] of FOIL) for (const [side, tint] of [[fore, 0xffffff], [aft, 0x9a9a9a]]) rotor.vertex(at(t * BLADE, side + sweep).setZ(bend), tint, 0, 0);
      for (let k = 0; k < FOIL.length - 1; k++) { const o = (i * FOIL.length + k) * 2; rotor.join(o, o + 2, o + 3, o + 1); }
    }
    rotor.disc(new V(), new V(0, 0, 1), 1.3, 0xd8d8d8, 12);
    const parts = [body.geometry(), rotor.geometry()];
    // 밑동은 안개에 묻혀요. 꼭짓점의 투명도로 지워서 땅이 없는 먼 곳에서도 떠 보이지 않아요.
    for (const g of parts) {
      const { color, position, normal } = g.attributes, rgba = new Float32Array(color.count * 4), isBody = g === parts[0], n = new V();
      for (let i = 0; i < color.count; i++) {
        // 둥근 기둥은 하늘이 밝은 쪽만 희어요.
        const shade = isBody ? 0.45 + 0.55 * Math.max(0, n.fromBufferAttribute(normal, i).dot(MOON)) : 1;
        for (let j = 0; j < 3; j++) rgba[i * 4 + j] = color.array[i * 3 + j] * shade;
        rgba[i * 4 + 3] = isBody ? (position.getY(i) < 1 ? 0 : 1) : FOIL[i >> 1 >= FOIL.length * 3 ? 0 : (i >> 1) % FOIL.length][5];
      }
      g.setAttribute('color', new THREE.BufferAttribute(rgba, 4));
    }
    this.material.side = THREE.DoubleSide;
    for (let i = 0; i < COUNT; i++) {
      const stand = new THREE.Group(), blades = new THREE.Mesh(parts[1], this.material);
      blades.position.set(0, HUB + 0.7, 2.9);
      const lamp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, ...SHINE, depthWrite: false, fog: false }));
      lamp.position.set(0, HUB + 2.9, -2);
      stand.add(new THREE.Mesh(parts[0], this.material), blades, lamp);
      this.towers.push({ stand, rotor: blades, lamp, phase: i * 1.7 });
      this.group.add(stand);
    }
  }

  update(now: number, road: Road, s: number, weather: Weather, storm: number, dim: number): void {
    const land = [road.at(s).land, road.at(s + 300).land].find((land) => land.kind === 'field') ?? null;
    if (land && (land !== this.land || road !== this.road)) this.place(road, land);
    if (land) { this.land = land; this.road = road; }
    const near = this.land && this.road === road ? Math.max(0, this.land.from - s, s - this.land.to) : Infinity, seen = clamp((SEEN - near) / 220, 0, 1) * (1 - storm);
    this.group.visible = seen > 0.01;
    if (!this.group.visible) return;
    this.material.color.copy(weather.far).multiplyScalar(0.78);
    this.material.opacity = seen;
    for (const { rotor, lamp, phase } of this.towers) {
      rotor.rotation.z = phase + now * 1.15;
      const pulse = 0.12 + 0.88 * clamp(Math.sin(now * 2.1) * 3 + 1.4, 0, 1);
      lamp.material.color.setRGB(7, 0.5, 0.22).multiplyScalar(pulse * seen * dim);
      lamp.scale.setScalar(9);
    }
  }

  /** 땅의 양옆 먼 곳에 세우고, 날개는 바람이 오는 쪽을 봐요. */
  private place(road: Road, land: Land): void {
    road.extend(land.to + 200);
    this.towers.forEach(({ stand, rotor }, i) => {
      const s = land.from + 90 + (land.to - land.from) * i / COUNT, p = road.at(s), side = (i + Math.floor(hash(land.from, 1, road.seed) * 2)) % 2 ? 1 : -1;
      const f = frame(p, side * (AWAY + hash(i, land.from, road.seed) * 110));
      stand.position.copy(f(0, 6 + hash(i, 5, road.seed) * 16));
      stand.rotation.y = 0.5 + hash(land.from, 9, road.seed) * 0.7;
      rotor.rotation.z = 0;
    });
  }
}

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CAR } from '../sim/car.ts';
import { SPRINT, type Mode } from '../sim/drive.ts';
import { noise2, smoothstep } from '../sim/random.ts';
import { crossSection, LAMP_GAP, lampSide, POLE_LAT, POST_GAP, POST_LAT, RAIL_LAT, START, TUNNEL_LAMP_GAP, TUNNEL_WALL, type Road, type Sample, type Side } from '../sim/road.ts';
import { bakeRoad, paint, paintGlow, ROAD_SPAN } from './textures.ts';

const LENGTH = 64;
const SIGN_FONT = '800 {}px Pretendard, "Apple SD Gothic Neo", "Malgun Gothic", sans-serif';
const font = (px: number) => SIGN_FONT.replace('{}', String(px));
export const SODIUM = new THREE.Color(1, 0.5, 0.13);
const HALF_ROW = [0, 0.45, 0.85, 1.3, 2, 2.8, 3.5, 3.9, 4.2, 4.5, 4.8, 5.1, 5.4, 5.8, 6.3, 7, 8];
const ROW = [...HALF_ROW.slice(1).reverse().map((v) => -v), ...HALF_ROW];

type Surface = 'road' | 'metal' | 'white' | 'concrete' | 'tunnel' | 'lamp' | 'dark' | 'amber' | 'clear' | 'chevronLeft' | 'chevronRight' | 'bend' | 'mirror';

function place(p: Sample, lat: number, y: number): THREE.Vector3 {
  return new THREE.Vector3(p.x + Math.cos(p.psi) * lat, p.y + y, p.z + Math.sin(p.psi) * lat);
}

/** 다음에 오는 가로등과 터널등의 자리. 실제 조명 몇 개를 가까운 자리로 옮겨 써요. */
export function findLamps(road: Road, s: number, count: number): THREE.Vector3[] {
  const spots: { d: number; at: THREE.Vector3 }[] = [];
  for (let n = Math.ceil((s - 40) / LAMP_GAP); n * LAMP_GAP < s + 75; n++) {
    const p = road.at(n * LAMP_GAP);
    if (p.isLit && p.tunnel < 0.1) spots.push({ d: Math.abs(p.s - s - 8), at: place(p, lampSide(p) * 3.3, 6.7) });
  }
  for (let n = Math.ceil((s - 30) / TUNNEL_LAMP_GAP); n * TUNNEL_LAMP_GAP < s + 30; n++) {
    const p = road.at(n * TUNNEL_LAMP_GAP);
    if (p.tunnel > 0.9) spots.push({ d: Math.abs(p.s - s - 4), at: place(p, 0, 4.9) });
  }
  return spots.sort((a, b) => a.d - b.d).slice(0, count).map((l) => l.at);
}

function strip(rows: Sample[], points: [lat: number, y: number][], uv: (p: Sample, i: number) => [number, number], shape?: (p: Sample, lat: number, y: number) => number): THREE.BufferGeometry {
  const position: number[] = [], uvs: number[] = [], index: number[] = [];
  const n = points.length;
  rows.forEach((p, r) => {
    points.forEach(([lat, y], i) => {
      const v = place(p, lat, y);
      position.push(v.x, shape ? shape(p, lat, y) : v.y, v.z);
      uvs.push(...uv(p, i));
      if (r && i) {
        const d = r * n + i, c = d - 1, b = d - n, a = b - 1;
        index.push(a, b, c, b, d, c);
      }
    });
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

function chevron(side: Side): THREE.CanvasTexture {
  return paint(192, 224, (g) => {
    g.fillStyle = '#f5b800';
    g.fillRect(0, 0, 192, 224);
    g.strokeStyle = '#111';
    g.lineWidth = 46;
    g.translate(96, 112);
    g.scale(side, 1);
    g.beginPath(); g.moveTo(-34, -92); g.lineTo(34, 0); g.lineTo(-34, 92); g.stroke();
  });
}

function bendSign(): THREE.CanvasTexture {
  return paint(256, 232, (g) => {
    g.lineJoin = 'round';
    g.beginPath(); g.moveTo(128, 20); g.lineTo(238, 212); g.lineTo(18, 212); g.closePath();
    g.lineWidth = 34; g.strokeStyle = '#c8161d'; g.stroke();
    g.fillStyle = '#f7c600'; g.fill();
    g.strokeStyle = '#111'; g.lineWidth = 17; g.lineCap = 'butt';
    g.beginPath(); g.moveTo(112, 190); g.lineTo(112, 152); g.lineTo(146, 130); g.lineTo(130, 100); g.stroke();
  });
}

/** 차에 눌리면 바닥에 붙었다가, 지나가면 다시 일어서요. 길가의 봉과 표지는 부딪혀도 멈추지 않으니까요. */
function yieldTo<M extends THREE.Material>(material: M, uCar: { value: THREE.Matrix4 }): M {
  const compile = material.onBeforeCompile;
  material.customProgramCacheKey = () => `yield ${compile}`;
  material.onBeforeCompile = (shader, renderer) => {
    compile.call(material, shader, renderer);
    shader.uniforms.uCar = uCar;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform mat4 uCar;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vec3 inCar = (uCar * modelMatrix * vec4(transformed, 1.)).xyz;
        if (abs(inCar.x) < ${(CAR.halfWidth + 0.1).toFixed(2)} && abs(inCar.z) < ${CAR.halfLength.toFixed(2)} && inCar.y < 3.5) transformed.y -= max(0., inCar.y - .1);`);
  };
  return material;
}

/** 역반사 표지: 전조등이 닿는 앞쪽에서만 빛나고, 코앞에서는 눈부시지 않게 줄여요. */
function retro(options: THREE.MeshBasicMaterialParameters, gain: number): THREE.MeshBasicMaterial {
  const material = new THREE.MeshBasicMaterial(options);
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uGain = { value: gain };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vEye;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvEye = mvPosition.xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vEye; uniform float uGain;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        float reach = length(vEye);
        float beam = smoothstep(.70, .97, -vEye.z / reach);
        diffuseColor.rgb *= .015 + beam * uGain * min(1., reach / 14.) / (1. + reach * reach * .0011);`);
  };
  return material;
}

function roadMaterial(): THREE.MeshStandardMaterial {
  const { map, normalMap } = bakeRoad(1024);
  const material = new THREE.MeshStandardMaterial({ map, normalMap, roughness: 1 });
  material.normalScale.set(0.42, 0.42);
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 surface; varying vec3 vSurface;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSurface = surface;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vSurface;
        float grit(vec2 p) { return fract(sin(dot(floor(p), vec2(12.9898, 78.233))) * 43758.5453); }`)
      .replace('#include <map_fragment>', `#include <map_fragment>
        float lat = (vMapUv.x - .5) * ${ROAD_SPAN.toFixed(1)};
        float along = vSurface.z;
        float packed_ = diffuseColor.r;
        float iceEdge = smoothstep(.25, .6, vSurface.x + (packed_ - .8) * -.9 * vSurface.x) * smoothstep(4.1, 3.3, abs(lat));
        // 얼음: 푸른 바탕에 서리 낀 곳이 얼룩덜룩 섞여요
        float frost = smoothstep(.45, .95, packed_) * .6;
        diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(.022, .045, .062), vec3(.17, .25, .31), frost), iceEdge * .95);
        // 터널 안은 눈이 없는 아스팔트: 노란 중앙선 두 줄과 흰 길가선
        vec3 tar = vec3(.075, .073, .07) * (.75 + .5 * mix(grit(vec2(lat, along) * 95.), .5, smoothstep(4., 14., length(vViewPosition))));
        float mid = smoothstep(.075, .055, abs(abs(lat) - .13));
        float edge = smoothstep(.09, .065, abs(abs(lat) - 3.45));
        tar = mix(tar, vec3(.72, .42, .03), mid * .85);
        tar = mix(tar, vec3(.6), edge * .8);
        diffuseColor.rgb = mix(diffuseColor.rgb, tar, vSurface.y);`)
      .replace('#include <roughnessmap_fragment>', `float roughnessFactor = texture2D(map, vMapUv).a;
        roughnessFactor = mix(roughnessFactor, .09, iceEdge);
        roughnessFactor = mix(roughnessFactor, .62, vSurface.y);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        normal = normalize(mix(normal, nonPerturbedNormal, max(iceEdge * .93, vSurface.y * .8)));`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        float pool = .42 + .58 * pow(.5 + .5 * cos(along * ${((Math.PI * 2) / TUNNEL_LAMP_GAP).toFixed(5)}), 1.5);
        totalEmissiveRadiance += diffuseColor.rgb * vec3(1., .5, .13) * pool * 2.6 * vSurface.y;
        // 비스듬히 볼수록 밤하늘이 비쳐요
        totalEmissiveRadiance += vec3(.035, .062, .1) * pow(1. - saturate(dot(normal, normalize(vViewPosition))), 5.) * iceEdge * (1. - vSurface.y);`);
  };
  return material;
}

function tunnelMaterial(): THREE.MeshStandardMaterial {
  const map = paint(512, 512, (g) => {
    g.fillStyle = '#77736c'; g.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 5000; i++) {
      const v = noise2(i * 0.37, 1, 3) * 24;
      g.fillStyle = `rgba(${90 + v},${86 + v},${80 + v},.22)`;
      g.fillRect((i * 137) % 512, (i * 89) % 512, 20 + (i % 40), 2 + (i % 9));
    }
    // 양쪽 벽 아래의 타일 띠
    for (const y of [0, 418]) {
      g.fillStyle = '#c9c4b4'; g.fillRect(0, y, 512, 94);
      g.strokeStyle = 'rgba(70,66,58,.5)'; g.lineWidth = 1.5;
      for (let x = 0; x <= 512; x += 21.33) { g.beginPath(); g.moveTo(x, y); g.lineTo(x, y + 94); g.stroke(); }
      for (let r = 0; r <= 94; r += 18.8) { g.beginPath(); g.moveTo(0, y + r); g.lineTo(512, y + r); g.stroke(); }
    }
    g.fillStyle = '#8a5a1c'; g.fillRect(0, 98, 512, 6); g.fillRect(0, 408, 512, 6);
    g.fillStyle = 'rgba(30,28,26,.55)'; g.fillRect(0, 0, 4, 512);
  });
  const light = paint(128, 256, (g) => {
    const image = g.createImageData(128, 256);
    for (let j = 0; j < 256; j++) for (let i = 0; i < 128; i++) {
      const along = Math.min(i, 128 - i) / 64;
      const t = Math.abs(j / 128 - 1);
      const near = Math.exp(-((along / 0.55) ** 2)) * Math.exp(-(((t - 0.36) / 0.26) ** 2));
      const l = 0.2 + near * 0.8;
      image.data.set([255 * l, 137 * l ** 1.1, 48 * l ** 1.25, 255], (j * 128 + i) * 4);
    }
    g.putImageData(image, 0, 0);
  });
  for (const t of [map, light]) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return new THREE.MeshStandardMaterial({ map, emissiveMap: light, emissive: 0xffffff, emissiveIntensity: 0.46, roughness: 0.6, side: THREE.DoubleSide });
}

export class Roadside {
  readonly group = new THREE.Group();
  private readonly pieces = new Map<number, THREE.Group>();
  private readonly materials: Record<Surface, THREE.Material>;
  private readonly glow: THREE.SpriteMaterial;
  private readonly uCar = { value: new THREE.Matrix4() };
  private road!: Road;
  private mode!: Mode;
  private readonly ahead: number;

  constructor(ahead: number) {
    this.ahead = ahead;
    this.materials = {
      road: roadMaterial(),
      metal: new THREE.MeshStandardMaterial({ color: 0x8b9499, metalness: 0.55, roughness: 0.42, side: THREE.DoubleSide }),
      white: new THREE.MeshStandardMaterial({ color: 0xdfe6ec, roughness: 0.9, side: THREE.DoubleSide }),
      concrete: new THREE.MeshStandardMaterial({ color: 0x74726c, roughness: 0.95, side: THREE.DoubleSide }),
      tunnel: tunnelMaterial(),
      lamp: new THREE.MeshBasicMaterial({ color: new THREE.Color(14, 7, 2) }),
      dark: new THREE.MeshStandardMaterial({ color: 0x3a3d3f, roughness: 0.7, metalness: 0.3 }),
      amber: retro({ color: 0xff8a10 }, 9),
      clear: retro({ color: 0xeef4ff }, 7),
      chevronLeft: retro({ map: chevron(-1) }, 2.4),
      chevronRight: retro({ map: chevron(1) }, 2.4),
      bend: retro({ map: bendSign(), alphaTest: 0.5 }, 2.4),
      mirror: new THREE.MeshStandardMaterial({ color: 0xaebccb, metalness: 1, roughness: 0.08 }),
    };
    for (const key of ['white', 'dark', 'amber', 'clear', 'chevronLeft', 'chevronRight', 'bend', 'mirror'] as const) yieldTo(this.materials[key], this.uCar);
    this.glow = new THREE.SpriteMaterial({ map: paintGlow(), color: SODIUM.clone().multiplyScalar(1.25), blending: THREE.AdditiveBlending, depthWrite: false, fog: true });
  }

  reset(road: Road, mode: Mode): void {
    this.road = road;
    this.mode = mode;
    for (const i of [...this.pieces.keys()]) this.remove(i);
  }

  /** 아직 나오지 않은 재료까지 하나씩 담은 견본. 셰이더를 미리 준비하는 데 써요. */
  buildSamples(): THREE.Group {
    const group = new THREE.Group();
    const plate = new THREE.PlaneGeometry();
    for (const material of Object.values(this.materials)) group.add(new THREE.Mesh(plate, material));
    return group;
  }

  update(s: number, budget: number): void {
    const from = Math.floor((s - 90 - START) / LENGTH), to = Math.floor((s + this.ahead - START) / LENGTH);
    for (let i = Math.max(0, from); i <= to && budget > 0; i++) {
      if (this.pieces.has(i)) continue;
      const piece = this.build(START + i * LENGTH);
      this.pieces.set(i, piece);
      this.group.add(piece);
      budget--;
    }
    for (const i of [...this.pieces.keys()]) if (i < from - 1 || i > to + 1) this.remove(i);
  }

  setCar(inverse: THREE.Matrix4): void { this.uCar.value.copy(inverse); }

  private remove(i: number): void {
    const piece = this.pieces.get(i);
    piece?.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      o.geometry.dispose();
      if (o.userData.owned) { o.material.map?.dispose(); o.material.dispose(); }
    });
    piece?.removeFromParent();
    this.pieces.delete(i);
  }

  private build(from: number): THREE.Group {
    const { road } = this;
    const to = from + LENGTH;
    road.extend(to + 40);
    const group = new THREE.Group();
    const parts = new Map<Surface, THREE.BufferGeometry[]>();
    const add = (surface: Surface, g: THREE.BufferGeometry) => { const list = parts.get(surface); if (list) list.push(g); else parts.set(surface, [g]); };
    const box = (surface: Surface, at: THREE.Vector3, psi: number, w: number, h: number, d: number, tilt = 0) => {
      const g = new THREE.BoxGeometry(w, h, d);
      if (tilt) g.rotateZ(tilt);
      add(surface, g.rotateY(-psi).translate(at.x, at.y, at.z));
    };
    const plate = (surface: Surface, at: THREE.Vector3, psi: number, w: number, h: number) => add(surface, new THREE.PlaneGeometry(w, h).rotateY(-psi).translate(at.x, at.y, at.z));
    const every = (gap: number, run: (p: Sample, n: number) => void) => { for (let n = Math.ceil(from / gap); n * gap < to; n++) run(road.at(n * gap), n); };
    const rows = Array.from({ length: LENGTH + 1 }, (_, i) => road.at(from + i));

    // 길: 가장자리는 산비탈 높이에 맞춰 파묻어요.
    const surface = strip(rows, ROW.map((lat) => [lat, 0]), (p, i) => [ROW[i] / ROAD_SPAN + 0.5, p.s / ROAD_SPAN], (p, lat) => {
      const at = place(p, lat, 0);
      return road.height(at.x, at.z, { s: p.s, lat, index: 0 }) - (p.tunnel > 0.5 ? 0 : 0.3 * smoothstep(7, 8, Math.abs(lat)));
    });
    surface.setAttribute('surface', new THREE.Float32BufferAttribute(rows.flatMap((p) => ROW.flatMap(() => [p.ice, p.tunnel, p.s])), 3));
    add('road', surface);

    // 가드레일
    for (const side of [-1, 1] as const) {
      let run: Sample[] = [];
      const flush = () => {
        if (run.length > 1) {
          const at = side * (RAIL_LAT + 0.1);
          const beam: [number, number][] = [[0, 0.5], [0.07, 0.56], [0.07, 0.61], [0, 0.66], [0.07, 0.71], [0.07, 0.76], [0, 0.82]].map(([d, y]) => [at + side * d, y]);
          add('metal', strip(run, beam, (p, i) => [p.s, i]));
          add('white', strip(run, [[at - side * 0.01, 0.82], [at + side * 0.05, 0.87], [at + side * 0.12, 0.81]], (p, i) => [p.s, i]));
        }
        run = [];
      };
      for (const p of rows) { if (p.rail === side) run.push(p); else flush(); }
      flush();
    }
    every(4, (p, n) => {
      if (!p.rail) return;
      box('metal', place(p, p.rail * (RAIL_LAT + 0.24), 0.4), p.psi, 0.11, 0.9, 0.11);
      if (n % 2 === 0) plate(p.rail < 0 ? 'amber' : 'clear', place(p, p.rail * (RAIL_LAT + 0.06), 0.93), p.psi, 0.1, 0.1);
    });
    every(POST_GAP, (p) => {
      for (const side of [-1, 1] as const) {
        if (p.tunnel > 0) { plate(side < 0 ? 'amber' : 'clear', place(p, side * (TUNNEL_WALL - 0.12), 0.8), p.psi, 0.14, 0.09); continue; }
        if (p.rail === side) continue;
        const foot = place(p, side * POST_LAT, crossSection(side * POST_LAT, p));
        box('white', foot.clone().setY(foot.y + 0.4), p.psi, 0.09, 0.9, 0.05);
        plate(side < 0 ? 'amber' : 'clear', foot.clone().setY(foot.y + 0.7).add(new THREE.Vector3(-Math.sin(p.psi), 0, Math.cos(p.psi)).multiplyScalar(0.03)), p.psi, 0.075, 0.15);
      }
    });

    every(LAMP_GAP, (p) => {
      if (!p.isLit || p.tunnel > 0) return;
      const side = lampSide(p);
      const foot = place(p, side * POLE_LAT, 0);
      // 비탈 아래에 서도 뜨지 않게 기둥을 땅속까지 내려요.
      box('dark', foot.clone().setY(foot.y + 2.3), p.psi, 0.13, 9.6, 0.13);
      const arm = POLE_LAT - 3.4;
      box('dark', place(p, side * (3.4 + arm / 2), 7.05), p.psi, arm + 0.1, 0.08, 0.08, side * 0.03);
      const head = place(p, side * 3.4, 6.95);
      box('dark', head, p.psi, 0.75, 0.1, 0.27);
      box('lamp', head.clone().setY(head.y - 0.07), p.psi, 0.5, 0.04, 0.18);
      const glow = new THREE.Sprite(this.glow);
      glow.position.copy(head).setY(head.y - 0.1);
      glow.scale.setScalar(8);
      group.add(glow);
    });

    for (const note of road.notes) {
      if (note.kind === 'corner') {
        const sharp = note.grade <= 3;
        const outside = -note.side as Side;
        if (sharp) for (let s = note.s + 4; s < note.end; s += note.grade === 0 ? 7 : 10) {
          if (s < from || s >= to) continue;
          const p = road.at(s);
          if (p.tunnel > 0) continue;
          const facing = road.at(s - 14).psi;
          const at = place(p, outside * 5.95, 1.45);
          plate(note.side < 0 ? 'chevronLeft' : 'chevronRight', at, facing, 0.62, 0.72);
          box('dark', at.clone().setY(at.y - 0.75).add(new THREE.Vector3(Math.sin(facing) * 0.05, 0, -Math.cos(facing) * 0.05)), facing, 0.07, 2.2, 0.06);
        }
        const warn = note.s - 45;
        if (note.grade <= 2 && warn >= from && warn < to && warn > 20) {
          const p = road.at(warn);
          if (p.tunnel === 0) {
            const at = place(p, 5.9, 2.3);
            const g = new THREE.PlaneGeometry(1.05, 0.95);
            if (note.side < 0) g.scale(-1, 1, 1), g.index?.array.reverse();
            add('bend', g.rotateY(-p.psi).translate(at.x, at.y, at.z));
            box('dark', at.clone().setY(at.y - 1.2).add(new THREE.Vector3(Math.sin(p.psi) * 0.05, 0, -Math.cos(p.psi) * 0.05)), p.psi, 0.08, 3, 0.06);
          }
        }
        // 헤어핀 바깥의 볼록 거울
        const apex = (note.s + note.end) / 2;
        if (note.grade === 0 && apex >= from && apex < to) {
          const p = road.at(apex), facing = road.at(apex - 16).psi;
          const at = place(p, outside * 6.4, 2.5);
          add('amber', new THREE.TorusGeometry(0.46, 0.05, 6, 28).rotateY(-facing).translate(at.x, at.y, at.z));
          add('mirror', new THREE.SphereGeometry(1.1, 20, 6, 0, Math.PI * 2, 0, 0.42).translate(0, -1, 0).rotateX(Math.PI / 2).rotateY(-facing).translate(at.x, at.y, at.z));
          box('dark', at.clone().setY(at.y - 1.6), facing, 0.09, 2.4, 0.09);
        }
      } else if (note.kind === 'tunnel') {
        this.addTunnel(note.s, note.end, from, to, add, box, group);
      }
    }
    if (from <= 12 && to > 12) this.addGate(group, 12, 'Cold Start', '출발');
    if (this.mode === 'endless') for (let km = Math.max(1, Math.ceil(from / 1000)); km * 1000 < to; km++) this.addMilestone(group, km);
    if (this.mode === 'sprint' && from <= SPRINT && to > SPRINT) this.addGate(group, SPRINT, '정상', '도착');

    for (const [key, list] of parts) {
      const geometry = list.length === 1 ? list[0] : mergeGeometries(list);
      const mesh = new THREE.Mesh(geometry, this.materials[key]);
      mesh.receiveShadow = true;
      mesh.castShadow = key === 'metal' || key === 'dark' || key === 'white';
      group.add(mesh);
    }
    return group;
  }

  private addTunnel(
    start: number, end: number, from: number, to: number,
    add: (surface: Surface, g: THREE.BufferGeometry) => void,
    box: (surface: Surface, at: THREE.Vector3, psi: number, w: number, h: number, d: number) => void,
    group: THREE.Group,
  ): void {
    const a = Math.max(from, start), b = Math.min(to, end);
    const arch: [number, number][] = [[-TUNNEL_WALL, -0.3], [-TUNNEL_WALL, 1.2], [-TUNNEL_WALL, 2.7]];
    for (let i = 1; i < 14; i++) { const t = Math.PI * (1 - i / 14); arch.push([Math.cos(t) * TUNNEL_WALL, 2.7 + Math.sin(t) * 3.2]); }
    arch.push([TUNNEL_WALL, 2.7], [TUNNEL_WALL, 1.2], [TUNNEL_WALL, -0.3]);
    if (b > a) {
      const rows: Sample[] = [];
      for (let s = a; s < b; s += 1) rows.push(this.road.at(s));
      rows.push(this.road.at(b));
      const lengths = [0];
      for (let i = 1; i < arch.length; i++) lengths.push(lengths[i - 1] + Math.hypot(arch[i][0] - arch[i - 1][0], arch[i][1] - arch[i - 1][1]));
      const whole = lengths[lengths.length - 1];
      add('tunnel', strip(rows, arch, (p, i) => [p.s / TUNNEL_LAMP_GAP, lengths[i] / whole]));
      add('white', strip(rows, [[-13, 9.4], [-7, 10.4], [0, 10.8], [7, 10.4], [13, 9.4]], (p, i) => [p.s, i]));
      for (let n = Math.ceil(a / TUNNEL_LAMP_GAP); n * TUNNEL_LAMP_GAP < b; n++) {
        const p = this.road.at(n * TUNNEL_LAMP_GAP);
        for (const side of [-1, 1]) box('lamp', place(p, side * 3.3, 4.85), p.psi, 0.22, 0.07, 1.15);
      }
    }
    for (const [s, isExit] of [[start, false], [end, true]] as const) {
      if (s < from || s >= to) continue;
      const p = this.road.at(s);
      const wall = new THREE.Shape([[-15, -1], [15, -1], [15, 8.2], [9, 10.9], [-9, 10.9], [-15, 8.2]].map(([x, y]) => new THREE.Vector2(x, y)));
      wall.holes.push(new THREE.Path(arch.map(([x, y]) => new THREE.Vector2(x * 0.995, y - 0.6 * Number(y < 0)))));
      const facade = new THREE.ExtrudeGeometry(wall, { depth: 0.7, bevelEnabled: false });
      const turn = -p.psi + (isExit ? Math.PI : 0);
      add('concrete', toIndexed(facade).rotateY(turn).translate(p.x, p.y, p.z));
      const snow = new THREE.BoxGeometry(18.4, 0.35, 1).translate(0, 11, 0.35);
      add('white', snow.rotateY(turn).translate(p.x, p.y, p.z));
      const name = paint(1024, 160, (g) => {
        g.fillStyle = '#5d5b56'; g.fillRect(0, 0, 1024, 160);
        g.fillStyle = '#efe9da'; g.textBaseline = 'middle';
        g.font = font(100); g.fillText('옛길터널', 36, 86);
        g.font = font(46); g.textAlign = 'right'; g.fillText(`연장 ${Math.round(end - start)}m`, 990, 92);
      });
      const plaque = new THREE.Mesh(new THREE.PlaneGeometry(6.4, 1), yieldTo(retro({ map: name }, 0.8), this.uCar));
      plaque.userData.owned = true;
      plaque.position.set(0, 7.6, 0.74);
      const holder = new THREE.Group();
      holder.position.set(p.x, p.y, p.z);
      holder.rotation.y = turn;
      holder.add(plaque);
      group.add(holder);
    }
  }

  /** 1 km마다 서 있는 초록 거리 표지 */
  private addMilestone(group: THREE.Group, km: number): void {
    const p = this.road.at(km * 1000);
    const isInside = p.tunnel > 0;
    const lat = (p.rail || 1) * (isInside ? 4.72 : 5.7);
    const stand = new THREE.Group();
    stand.position.set(p.x + Math.cos(p.psi) * lat, p.y, p.z + Math.sin(p.psi) * lat);
    stand.rotation.y = -p.psi - Math.sign(lat) * (isInside ? 1.2 : 0.15);
    const board = paint(384, 256, (g) => {
      g.fillStyle = '#00623f'; g.fillRect(0, 0, 384, 256);
      g.strokeStyle = '#f4f7f5'; g.lineWidth = 9;
      g.beginPath(); g.roundRect(12, 12, 360, 232, 26); g.stroke();
      g.fillStyle = '#f4f7f5'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.font = font(128); g.fillText(`${km}`, 150, 136, 190);
      g.font = font(68); g.fillText('km', 296, 156);
    });
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 1), yieldTo(retro({ map: board }, 1.7), this.uCar));
    sign.userData.owned = true;
    sign.position.set(0, 2.3, 0.05);
    stand.add(sign);
    if (!isInside) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.09, 4, 0.06), this.materials.dark);
      post.position.y = 0.8;
      stand.add(post);
    }
    group.add(stand);
  }

  private addGate(group: THREE.Group, s: number, title: string, word: string): void {
    const p = this.road.at(s);
    const gate = new THREE.Group();
    gate.position.set(p.x, p.y, p.z);
    gate.rotation.y = -p.psi;
    // 터널 안이면 기둥 없이 천장에 맞게 작게 달아요.
    const isInside = p.tunnel > 0;
    const post = new THREE.BoxGeometry(0.22, 6.4, 0.22);
    if (!isInside) for (const side of [-1, 1]) {
      const mesh = new THREE.Mesh(post, this.materials.dark);
      mesh.position.set(side * 6, 3, 0);
      gate.add(mesh);
    }
    // 도로 위에 걸린 초록 안내 표지
    const board = paint(1536, 256, (g) => {
      g.fillStyle = '#00623f'; g.fillRect(0, 0, 1536, 256);
      g.strokeStyle = '#f4f7f5'; g.lineWidth = 9;
      g.beginPath(); g.roundRect(16, 16, 1504, 224, 26); g.stroke();
      g.fillStyle = '#f4f7f5'; g.textBaseline = 'middle';
      g.font = font(136); g.fillText(title, 80, 136);
      g.textAlign = 'right'; g.fillText(word, 1456, 136);
    });
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(9.6, 1.6), yieldTo(retro({ map: board }, 1.7), this.uCar));
    sign.userData.owned = true;
    const back = new THREE.Mesh(new THREE.BoxGeometry(isInside ? 9.8 : 12.2, 1.6, 0.1), this.materials.dark);
    back.position.z = -0.14;
    const panel = new THREE.Group();
    panel.add(sign, back);
    panel.position.set(0, isInside ? 4.65 : 5.6, 0.14);
    if (isInside) panel.scale.setScalar(0.52);
    gate.add(panel);
    group.add(gate);
  }
}

/** 돌출 메시는 색인이 없어서, 다른 조각과 합치려면 붙여 줘야 해요. */
function toIndexed(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const count = g.attributes.position.count;
  g.clearGroups();
  g.setIndex(Array.from({ length: count }, (_, i) => i));
  return g;
}

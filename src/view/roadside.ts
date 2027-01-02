import * as THREE from 'three';
import { Batch, batches, frame, type Parts } from './fixtures.ts';
import { banks, carve } from './banks.ts';
import { Boulders, type Rock } from './rocks.ts';
import { font, castWall, catchFence, lampWear, lining, mirrorGlass, patina, sheeting, STUCK, weathering, zinc } from './roadPaint.ts';
import { interior, nameplate, portal, wallLight } from './tunnel.ts';
import { verge } from './verge.ts';
import { rails } from './rail.ts';
import { board as backing, convexMirror, cornerSign, gantry, streetLight } from './signs.ts';
import { CAR } from '../sim/car.ts';
import type { Mode } from '../sim/drive.ts';
import { housesOf, type Land } from '../sim/land.ts';
import { hash } from '../sim/random.ts';
import { GATE, LAMP_GAP, lampSide, START, TUNNEL_LAMP_GAP, type Road, type Sample } from '../sim/road.ts';
import type { Tape } from '../sim/stage.ts';
import { layRoad, LENGTH } from './roadbed.ts';
import { pasture } from './pasture.ts';
import { house, NEON, softLight } from './village.ts';
import { createWall } from './walls.ts';
import { pane } from './windows.ts';
import type { Ruts } from './ruts.ts';
import { createSlope, createSurface } from './snow.ts';
import { SHINE } from './snowfall.ts';
import { cast } from './shadows.ts';
import { paint, paintGlow } from './textures.ts';

/** 터널등 */
export const SODIUM = new THREE.Color(1, 0.6, 0.22);
/** 가로등 불빛. 낡은 나트륨등은 진한 주황이고, 고장 나 바꿔 단 LED등은 푸르게 희어요. 오래 켠 등(worn)은 더 어둡고, 나트륨은 더 붉어요. */
const STREET = { sodium: new THREE.Color(1.27, 0.87, 0.48), wornSodium: new THREE.Color(0.86, 0.52, 0.25), led: new THREE.Color(0.79, 0.92, 1.05), wornLed: new THREE.Color(0.53, 0.63, 0.66) };
type Bulb = keyof typeof STREET;
/** 불빛의 번짐은 바닥에 떨어진 빛보다 색이 짙어요(haze.ts의 deep과 같은 셈). */
const deepen = (c: THREE.Color) => c.clone().multiply(c).multiplyScalar(1.1 / Math.max(c.r, c.g, c.b));
/** 등불 한가운데의 세기. 카메라는 등의 모양이 안 보일 만큼 하얗게 타요. */
const HOT = 5;
/** 91은 출발선에서 앞의 첫 등이 나트륨, 그다음이 LED가 되는 씨앗이에요. */
function bulbAt(p: Sample): Bulb {
  const n = Math.round(p.s / LAMP_GAP), isWorn = hash(n, 1, 91) < 0.38;
  return hash(n, 0, 91) < 0.36 ? (isWorn ? 'wornLed' : 'led') : isWorn ? 'wornSodium' : 'sodium';
}
type Surface = 'road' | 'bank' | keyof Parts;
/** 땅마다 붙이는 이름 */
const PLACES = {
  village: ['상촌리', '대곡리', '신기리', '하평리', '송정리'],
  field: ['고원목장', '큰골목장', '솔밭목장', '삼정목장'],
  lake: ['상촌저수지', '대곡저수지', '송정저수지', '용담호'],
} as const;

function place(p: Sample, lat: number, y: number): THREE.Vector3 {
  return new THREE.Vector3(p.x + Math.cos(p.psi) * lat, p.y + y, p.z + Math.sin(p.psi) * lat);
}

/** 길을 비추는 등 하나. d는 차에서 떨어진 정도(m)이고, power가 없으면 가로등이나 터널등이에요. yaw는 가로등의 갓이 보는 쪽이고, 없으면 갓 없이 사방을 비춰요. */
export interface Lamp { d: number; at: THREE.Vector3; color: THREE.Color; power?: number; yaw?: number }

/** 가까이 있는 가로등과 터널등, 그리고 extra. 실제 조명 몇 개를 가까운 자리로 옮겨 써요. */
export function findLamps(road: Road, s: number, count: number, extra: Lamp[]): Lamp[] {
  const spots = [...extra];
  for (let n = Math.ceil((s - 40) / LAMP_GAP); n * LAMP_GAP < s + 75; n++) {
    const p = road.at(n * LAMP_GAP);
    if (p.isLit && p.tunnel < 0.1) spots.push({ d: Math.abs(p.s - s - 8), at: place(p, lampSide(p) * 3.3, 6.7), color: STREET[bulbAt(p)], yaw: lampSide(p) > 0 ? p.psi + Math.PI : p.psi });
  }
  for (let n = Math.ceil((s - 30) / TUNNEL_LAMP_GAP); n * TUNNEL_LAMP_GAP < s + 30; n++) {
    const p = road.at(n * TUNNEL_LAMP_GAP);
    if (p.tunnel > 0.9) spots.push({ d: Math.abs(p.s - s - 4), at: place(p, 0, 4.1), color: SODIUM.clone().multiplyScalar((lampWear(n, 0) + lampWear(n, 1)) / 2) });
  }
  return spots.sort((a, b) => a.d - b.d).slice(0, count);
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

/**
 * 역반사 표지: 우리 전조등의 빛을 온 쪽으로만 되돌려요. 그래서 운전석에서는 빛나고, 길가 카메라와 거울에서는 어두워요.
 * 빛을 받는 재질이어야 가로등이 번진 안개도 받아요(haze.ts). 아니면 멀리서 판만 까맣게 떠 보여요.
 */
function retro(options: THREE.MeshLambertMaterialParameters, gain: number, uCar: { value: THREE.Matrix4 }, snow = 0): THREE.MeshLambertMaterial {
  const material = new THREE.MeshLambertMaterial(options);
  material.defines = { SNOW: snow.toFixed(2) };
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uGain = { value: gain };
    shader.uniforms.uCar = uCar;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform float uGain;\nuniform mat4 uCar;\n${STUCK}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        float reach = length(vViewPosition);
        vec3 eye = (uCar * vec4(cameraPosition, 1.)).xyz, lamp = vec3(0., .72, -2.02);
        vec3 at = cameraPosition - vViewPosition * mat3(viewMatrix), spot = (uCar * vec4(at, 1.)).xyz;
        vec3 ray = normalize(spot - lamp), miss = ray - normalize(spot - eye);
        float beam = smoothstep(.42, .9, -ray.z) / (1. + dot(miss, miss) * 25.);
        // 표지 그림의 아랫줄(v < .5)은 터널 안의 비상전화와 비상구라 눈이 안 붙어요.
        // 달라붙은 눈은 빛을 온 쪽으로 되돌리지 못하고, 얇게 언 물은 반사를 군데군데 죽여요. 고르게 되비추면 판이 스스로 빛나는 것 같아요.
        float caked = stuck(at, SNOW > 0. && vMapUv.y > .5 ? SNOW : -1.), film = mix(1., pow(.15 + .6 * lump(at * vec3(4., 2.4, 4.) + 7.) + .4 * lump(at * vec3(17., 6., 17.)), 1.6), min(1., SNOW * 8.));
        // 표지의 유리알은 겉에서도 빛을 되돌려서, 밝게 비칠수록 노랑이 희게 바래요.
        totalEmissiveRadiance += mix(diffuseColor.rgb, vec3(dot(diffuseColor.rgb, vec3(.3, .6, .1))), .14) * beam * uGain * film * (1. - .96 * caked) / (1. + reach * reach * .0011);
        diffuseColor.rgb = mix(diffuseColor.rgb * .42, vec3(.72, .76, .82), caked);`)
      // 안개를 코앞까지 다 받으면 터널등 옆의 초록 표지판이 허옇게 떠서 글이 안 읽혀요.
      .replace('#include <fog_fragment>', `vec3 clear = gl_FragColor.rgb;
        #include <fog_fragment>
        gl_FragColor.rgb = mix(clear, gl_FragColor.rgb, smoothstep(10., 60., reach));`);
  };
  return material;
}

/** 제설차가 튀긴 눈이 가드레일의 골과 아래쪽에 눌어붙어 있어요. 매끈한 철판만 이어지면 새로 만든 모형처럼 보여요. */
function crusted(material: THREE.MeshStandardMaterial): THREE.MeshStandardMaterial {
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vAt;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvAt = (modelMatrix * vec4(transformed, 1.)).xyz;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vAt;\n${STUCK}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float trough = 1. - smoothstep(.0, .16, abs(vMapUv.y - .5)), foot = 1. - smoothstep(.05, .3, vMapUv.y);
        float caked = stuck(vAt * vec3(.6, 1.6, .6), -.04 + .2 * max(trough, foot) + .22 * (lump(vAt * .37) - .5));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.6, .62, .65) * (.7 + .5 * lump(vAt * 60.)), caked);`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, .95, caked);')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor *= 1. - caked;')
      // 코앞의 등이 비치면 한 점이 별처럼 타요. 얼고 때가 앉은 철판에는 길고 흐린 윤만 남아요.
      .replace('#include <aomap_fragment>', '#include <aomap_fragment>\nreflectedLight.directSpecular /= 1. + 5. * reflectedLight.directSpecular;');
  };
  return material;
}

export class Roadside {
  readonly group = new THREE.Group();
  /** 만들고 있는 조각. 한 프레임에 한 걸음씩 나아가요. */
  private job?: Generator<void>;
  private readonly scratch = batches();
  private readonly bank = new Batch();
  private readonly pieces = new Map<number, THREE.Group>();
  private readonly materials: Record<Surface, THREE.Material>;
  private readonly glows: Record<Bulb, THREE.SpriteMaterial>;
  private readonly uCar = { value: new THREE.Matrix4() };
  private road!: Road;
  private mode!: Mode;
  /** 관중이 서는 자리. 바위를 두지 않아요. */
  private crowds: readonly Tape[] = [];
  /** 받은 바위 모델. 받기 전에는 조각마다 코드로 깎은 바위(userData.carved)가 서 있어요. */
  private boulders?: Boulders;
  /** 바위를 마지막으로 골라 세운 곳. 조각이 바뀌면 다시 골라요. */
  private sorted = Infinity;
  private readonly ahead: number;
  private readonly gate = new THREE.Group();

  constructor(ahead: number, ruts: Ruts) {
    this.ahead = ahead;
    this.group.matrixAutoUpdate = false;
    const shared = { vertexColors: true, side: THREE.DoubleSide };
    const wear = weathering();
    const metal = new THREE.MeshStandardMaterial({ ...shared, map: wear, metalness: 0.28, roughness: 0.51 });
    this.materials = {
      road: createSurface(ruts),
      bank: createSlope(),
      metal,
      fence: catchFence(),
      soft: yieldTo(metal.clone(), this.uCar),
      snow: new THREE.MeshStandardMaterial({ ...shared, map: wear, roughness: 0.92 }),
      zinc: crusted(new THREE.MeshStandardMaterial({ ...shared, map: zinc(), roughness: 0.56, metalness: 0.34 })),
      concrete: new THREE.MeshStandardMaterial({ ...shared, map: castWall(), roughness: 0.92 }),
      wall: createWall(wear),
      tunnel: lining(wallLight),
      lamp: new THREE.MeshBasicMaterial({ ...shared, color: new THREE.Color(13, 8, 3) }),
      led: new THREE.MeshBasicMaterial({ ...shared, color: new THREE.Color(8, 10.5, 13) }),
      sign: yieldTo(retro({ map: sheeting(), vertexColors: true }, 2.6, this.uCar, 0.14), this.uCar),
      glass: yieldTo(mirrorGlass(), this.uCar),
      pane: pane(),
      neon: new THREE.MeshBasicMaterial({ ...shared, color: NEON }),
      shine: new THREE.MeshBasicMaterial({ ...shared, map: softLight(), ...SHINE, transparent: true, depthWrite: false }),
    };
    const map = paintGlow(), glow = (bulb: Bulb) => new THREE.SpriteMaterial({ map, ...SHINE, depthWrite: false, fog: true, color: deepen(STREET[bulb]).multiplyScalar(HOT) });
    this.glows = { sodium: glow('sodium'), wornSodium: glow('wornSodium'), led: glow('led'), wornLed: glow('wornLed') };
  }

  /** 달리는 방식만 바뀌었으면 출발선 둘레는 그대로 써요. 방식마다 다른 표지는 1 km부터 나와요. */
  reset(road: Road, mode: Mode, crowds: readonly Tape[]): void {
    const isSame = this.road === road;
    // 남겨 둘 조각이 만들다 만 채로 있으면 안 되니 마저 만들어요.
    if (isSame && this.job) while (!this.job.next().done);
    this.road = road;
    this.crowds = crowds;
    this.sorted = Infinity;
    this.mode = mode;
    this.gate.visible = mode !== 'sprint';
    this.job = undefined;
    for (const i of [...this.pieces.keys()]) if (!isSame || !this.isHome(i)) this.remove(i);
  }

  /** 다시 달리면 늘 출발선으로 돌아와서 그 둘레의 조각은 버리지 않아요. */
  private isHome(i: number): boolean { return i <= Math.floor((this.ahead - START) / LENGTH) + 1; }

  /** 아직 나오지 않은 재료까지 하나씩 담은 견본. 셰이더를 미리 준비하는 데 써요. */
  buildSamples(): THREE.Group {
    const group = new THREE.Group();
    const plate = new THREE.PlaneGeometry();
    // 터널 이름표와 출발·거리 표지는 저마다 그림이 달라서 재질을 그때 만들어요.
    const board = () => retro({ map: sheeting() }, 1, this.uCar);
    for (const material of [...Object.values(this.materials), board(), yieldTo(board(), this.uCar)]) group.add(new THREE.Mesh(plate, material));
    return group;
  }

  /** 앞쪽 조각을 budget걸음까지 만들어요. 다 만들었으면 true */
  update(s: number, budget: number): boolean {
    let isFull = false;
    const from = Math.floor((s - 90 - START) / LENGTH), to = Math.floor((s + this.ahead - START) / LENGTH);
    for (; budget > 0; budget--) {
      if (!this.job) {
        let i = Math.max(0, from);
        while (this.pieces.has(i)) i++;
        if (i > to) { isFull = true; break; }
        this.job = this.build(i);
      }
      if (this.job.next().done) this.job = undefined;
    }
    for (const [i, piece] of this.pieces) {
      piece.visible = i >= from - 1 && i <= to + 1;
      if (piece.userData.bank) piece.userData.bank.visible = Math.abs(START + (i + 0.5) * LENGTH - s) < 110 + LENGTH / 2;
      if (!piece.visible && !this.isHome(i)) this.remove(i);
    }
    // 4 m마다 가까운 바위를 다시 골라요.
    if (this.boulders && Math.abs(s - this.sorted) > 4) {
      this.sorted = s;
      this.boulders.place([...this.pieces.values()].flatMap(({ userData: { bank, rocks = [] } }) => (bank?.visible ? rocks as Rock[] : [])), s);
    }
    return isFull;
  }

  /** 깎아 둔 바위를 받은 모델로 바꿔요. */
  lay(boulders: Boulders): void {
    this.boulders = boulders;
    this.sorted = Infinity;
    this.group.add(boulders.group);
    for (const { userData } of this.pieces.values()) { userData.carved?.geometry.dispose(); userData.carved?.removeFromParent(); userData.carved = undefined; }
  }

  /** 출발 표지를 세워 둘지 */
  set hasGate(has: boolean) { this.gate.visible = has && this.mode !== 'sprint'; }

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

  private *build(i: number): Generator<void> {
    const { road } = this, from = START + i * LENGTH;
    road.extend(from + LENGTH + 40);
    const mesh = new THREE.Mesh(yield* layRoad(road, from, this.crowds), this.materials.road);
    mesh.receiveShadow = true;
    const piece = new THREE.Group().add(mesh);
    this.group.add(piece);
    this.pieces.set(i, piece);
    yield;
    const rocks: Rock[] = [], edge = yield* banks(this.bank, road, from, this.crowds, rocks);
    if (edge) {
      const bank = new THREE.Mesh(edge, this.materials.bank);
      bank.receiveShadow = true;
      cast(bank, 'moon');
      Object.assign(piece.userData, { bank, rocks });
      piece.add(bank);
      this.sorted = Infinity;
      yield;
      if (!this.boulders && rocks.length) {
        this.bank.clear();
        for (const [k, rock] of rocks.entries()) { if (!rock.isIcy) carve(this.bank, rock); if (k % 24 === 23) yield; }
        const carved = new THREE.Mesh(this.bank.geometry(), this.materials.bank);
        carved.receiveShadow = true;
        cast(carved, 'moon');
        // 깎는 사이에 모델이 왔으면 세우지 않아요.
        if (this.boulders) carved.geometry.dispose(); else { piece.userData.carved = carved; bank.add(carved); }
        yield;
      }
    }
    this.dress(piece, from);
    // 한 번 놓으면 움직이지 않으니 자리를 다시 셈하지 않게 해요.
    piece.traverse((o) => { o.updateMatrix(); o.matrixAutoUpdate = false; });
  }

  private dress(group: THREE.Group, from: number) {
    const { road, scratch: parts } = this, to = from + LENGTH;
    for (const batch of Object.values(parts)) batch.clear();

    rails(parts, road, from, to);
    verge(parts, road, from, to);
    pasture(parts, road, from, to);
    for (const land of new Set([road.at(from).land, road.at(to).land])) {
      for (const home of housesOf(road, land)) if (home.s >= from && home.s < to) house(parts, road, home);
      this.addPlace(group, parts, land, from, to);
    }
    for (let s = Math.ceil(from / LAMP_GAP) * LAMP_GAP; s < to; s += LAMP_GAP) {
      const p = road.at(s);
      if (!p.isLit || p.tunnel) continue;
      const bulb = bulbAt(p);
      streetLight(parts, road, p, bulb === 'led' || bulb === 'wornLed' ? parts.led : parts.lamp, this.glows[bulb], group);
    }
    for (const note of road.notes) {
      if (note.end < from || note.s - 45 >= to) continue;
      if (note.kind === 'corner') {
        const apex = (note.s + note.end) / 2;
        const sharp = note.grade <= 3;
        if (sharp) for (let at = note.s + 4; at < note.end; at += note.grade === 0 ? 7 : 10) {
          // 헤어핀 꼭짓점에서 거울과 화살표가 포개지지 않게 비켜 세워요.
          const s = note.grade === 0 && Math.abs(at - apex) < 1.65 ? apex + (at < apex ? -1.65 : 1.65) : at;
          if (s < from || s >= to) continue;
          const p = road.at(s);
          if (p.tunnel > 0 || road.isMouth(s, -note.side)) continue;
          cornerSign(parts, p, road.at(s - 14).psi, note.side, false);
        }
        const warn = note.s - 45;
        if (note.grade <= 2 && warn >= from && warn < to && warn > 20) {
          const p = road.at(warn);
          if (!p.tunnel && !road.isMouth(warn, 1)) cornerSign(parts, p, p.psi, note.side, true);
        }
        if (note.grade === 0 && apex >= from && apex < to) {
          const p = road.at(apex);
          if (!p.tunnel && !road.isMouth(apex, -note.side)) convexMirror(parts, p, road.at(apex - 16).psi, note.side);
        }
      } else if (note.kind === 'tunnel') {
        const a = Math.max(from, note.s), b = Math.min(to, note.end);
        if (b > a) interior(parts, road, a, b, note.s);
        for (const s of [note.s, note.end]) {
          if (s < from || s >= to) continue;
          const p = road.at(s), exit = s === note.end;
          const f = portal(parts, p, exit);
          const material = retro({ map: nameplate(note.end - note.s) }, 1.25, this.uCar);
          const plaque = new THREE.Mesh(new THREE.PlaneGeometry(6.218, 1.014), material);
          plaque.userData.owned = true;
          plaque.position.copy(f(0, 7.655, 0.314));
          plaque.rotation.y = -p.psi + (exit ? Math.PI : 0);
          group.add(plaque);
        }
      }
    }
    if (this.mode !== 'sprint') for (let km = Math.max(1, Math.ceil(from / 1000)); km * 1000 < to; km++) this.addMilestone(group, parts, km);
    this.assemble(group);
    if (from > GATE || to <= GATE) return;
    for (const batch of Object.values(parts)) batch.clear();
    this.gate.clear();
    this.addGate(this.gate, parts, GATE, 'Cold Start', '출발');
    this.assemble(this.gate);
    group.add(this.gate);
  }

  /** 모아 둔 조각을 재료마다 하나로 합쳐 group에 넣어요. */
  private assemble(group: THREE.Group): void {
    const { scratch: parts } = this;
    for (const key of Object.keys(parts) as (keyof Parts)[]) {
      if (!parts[key].size) continue;
      const worldUV = key === 'metal' || key === 'soft' || key === 'snow';
      const mesh = new THREE.Mesh(parts[key].geometry(worldUV), this.materials[key]);
      mesh.receiveShadow = true;
      cast(mesh, 'moon', ...key === 'metal' || key === 'soft' || key === 'zinc' ? ['beam'] as const : []);
      group.add(mesh);
    }
  }

  /** 땅이 바뀌는 곳에 선 이름표. 마을은 초록, 목장과 저수지는 관광지처럼 밤색이에요. */
  private addPlace(group: THREE.Group, parts: Parts, land: Land, from: number, to: number): void {
    const { road } = this, s = land.from + 26, p = road.at(s);
    if (land.kind === 'forest' || s < from || s >= to || p.ease < 0.2 || p.tunnel) return;
    const names = PLACES[land.kind], name = names[Math.floor(hash(land.from, 77, road.seed) * names.length)];
    this.addBoard(group, parts, p, 1.9, land.kind === 'village' ? '#00623f' : '#5b3417', (g) => { g.textAlign = 'center'; g.font = font(104); g.fillText(name, 243, 136, 420); });
  }

  /** 1 km마다 서 있는 초록 거리 표지 */
  private addMilestone(group: THREE.Group, parts: Parts, km: number): void {
    this.addBoard(group, parts, this.road.at(km * 1000), 1.5, '#00623f', (g) => {
      g.textAlign = 'center';
      g.font = font(128); g.fillText(`${km}`, 150, 136, 190);
      g.font = font(68); g.fillText('km', 296, 156);
    });
  }

  /** 길가 기둥에 단 높이 1 m, 너비 wide(m)의 반사 표지. 그림은 1 m에 256점이에요. */
  private addBoard(group: THREE.Group, parts: Parts, p: Sample, wide: number, color: string, write: (g: CanvasRenderingContext2D) => void): void {
    const isInside = p.tunnel > 0, width = Math.round(wide * 256);
    const lat = (p.rail || 1) * (isInside ? 4.59 : 5.7);
    const stand = new THREE.Group();
    stand.position.set(p.x + Math.cos(p.psi) * lat, p.y, p.z + Math.sin(p.psi) * lat);
    stand.rotation.y = -p.psi - Math.sign(lat) * (isInside ? 1.2 : 0.15);
    const board = paint(width, 256, (g) => {
      g.fillStyle = color; g.fillRect(0, 0, width, 256);
      g.strokeStyle = '#f4f7f5'; g.lineWidth = 9;
      g.beginPath(); g.roundRect(12, 12, width - 24, 232, 26); g.stroke();
      g.fillStyle = '#f4f7f5'; g.textBaseline = 'middle';
      write(g);
      patina(g);
    });
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(wide, 1), yieldTo(retro({ map: board }, 1.7, this.uCar), this.uCar));
    sign.userData.owned = true;
    sign.position.set(0, 2.3, 0.003);
    stand.add(sign);
    const f = frame(p, lat, 2.3, -stand.rotation.y);
    backing(parts, f, wide, 1, true);
    if (!isInside) parts.soft.rod(f(0, -4, -0.14), f(0, 0.38, -0.14), 0.052, 0x949999, 8);
    group.add(stand);
  }

  private addGate(group: THREE.Group, parts: Parts, s: number, title: string, word: string): void {
    const p = this.road.at(s);
    const isInside = p.tunnel > 0;
    const panel = gantry(parts, p, isInside);
    // 도로 위에 걸린 초록 안내 표지
    const board = paint(1536, 256, (g) => {
      g.fillStyle = '#00623f'; g.fillRect(0, 0, 1536, 256);
      g.strokeStyle = '#f4f7f5'; g.lineWidth = 9;
      g.beginPath(); g.roundRect(16, 16, 1504, 224, 26); g.stroke();
      g.fillStyle = '#f4f7f5'; g.textBaseline = 'middle';
      g.font = font(136); g.fillText(title, 80, 136);
      g.textAlign = 'right'; g.fillText(word, 1456, 136);
      patina(g);
    });
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(9.6, 1.6), yieldTo(retro({ map: board }, 1.7, this.uCar), this.uCar));
    sign.userData.owned = true;
    sign.position.copy(panel(0, 0, 0.002));
    sign.rotation.y = -p.psi;
    if (isInside) sign.scale.setScalar(0.52);
    group.add(sign);
  }
}

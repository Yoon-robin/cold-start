import * as THREE from 'three';
import { EARSHOT, placeNeighbour, type Neighbour } from '../audio/other.ts';
import type { Follower } from '../net/follow.ts';
import { NUMBERS, PAINTS } from '../net/paints.ts';
import type { Drive } from '../sim/drive.ts';
import { lerp, smoothstep } from '../sim/random.ts';
import { START } from '../sim/road.ts';
import type { Burst } from './burst.ts';
import { Other, shadeAt, type Leader, type Parts } from './other.ts';

/** 같은 방에서 달리는 친구. id는 방의 자리(0..7)라 색이 겹치지 않아요. */
export interface Friend { readonly id: number; readonly name: string; readonly follower: Follower }
/** 함께 달리는 친구들과, 출발한 지 몇 초인지 */
export interface Crew { readonly friends: readonly Friend[]; clock(): number }

/** 눈안개에 묻혀 안 보이는 거리(m) */
const FAR = 240;
/** 달리는 흐림(post.ts의 Rush)에서 따로 되짚을 차의 수 */
const SHARP = 3;
/** 이름표가 보이는 거리(m) */
const READABLE = 145;

function paintName(name: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas'), g = canvas.getContext('2d')!;
  const font = '700 60px Pretendard, "Apple SD Gothic Neo", "Malgun Gothic", "Noto Sans KR", system-ui, sans-serif';
  g.font = font;
  canvas.width = Math.ceil(g.measureText(name).width) + 32;
  canvas.height = 96;
  Object.assign(g, { font, textAlign: 'center', textBaseline: 'middle', lineJoin: 'round', lineWidth: 8, strokeStyle: '#070d17ce', shadowColor: '#070d17', shadowBlur: 12, fillStyle: '#eef3f7' });
  g.strokeText(name, canvas.width / 2, 50);
  g.fillText(name, canvas.width / 2, 50);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function createTag(name: string) {
  const map = paintName(name);
  // 글자가 있는 점의 투명도를 0으로 남겨요. 그러면 달리는 흐림(post.ts의 Rush)이 이름을 번지게 하지 않아요.
  const tag = new THREE.Sprite(new THREE.SpriteMaterial({ map, sizeAttenuation: false, depthWrite: false, fog: false, blending: THREE.CustomBlending, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor }));
  tag.center.y = 0;
  return Object.assign(tag, { aspect: map.image.width / map.image.height, screen: new THREE.Vector3() });
}

/** 같이 달리는 친구들의 차와 이름표. 부딪히지 않아서, 내 차와 겹칠 때만 옅어져요. */
export class Friends {
  readonly group = new THREE.Group();
  /** 거울에는 이름이 뒤집혀 보여서 따로 숨겨요. */
  readonly tags = new THREE.Group();
  private readonly parts: Parts;
  private readonly beam: THREE.SpotLight;
  private crew: Crew | null = null;
  /** 앞에 보이는 가까운 친구들의 차. 가까운 순서예요. */
  sharp: readonly THREE.Group[] = [];
  /** 들릴 만큼 가까운 친구 가운데 가장 가까운 차 */
  neighbour: Neighbour | null = null;
  /** 바로 앞에서 달리는 친구의 자리. 없으면 null */
  leader: Leader | null = null;
  private shouldPlace = false;
  private cars: { friend: Friend; car: Other; tag: ReturnType<typeof createTag> }[] = [];

  constructor(parts: Parts, beam: THREE.SpotLight) {
    this.parts = parts;
    this.beam = beam;
    // 이름표의 셰이더를 처음에 만들어 두게 하나 넣어 둬요. 보이지는 않아요.
    const sample = createTag('');
    sample.visible = false;
    this.tags.add(sample);
  }

  follow(crew: Crew | null): void {
    if (crew === this.crew) return;
    this.crew = crew;
    for (const { car, tag } of this.cars) { car.dispose(); tag.material.map!.dispose(); tag.material.dispose(); }
    this.cars = (crew?.friends ?? []).map((friend) => ({ friend, car: new Other(this.parts, PAINTS[friend.id], NUMBERS[friend.id]), tag: createTag(friend.name) }));
    this.group.clear();
    this.tags.clear();
    for (const { car, tag } of this.cars) {
      this.group.add(car.group);
      this.tags.add(tag);
      tag.onBeforeRender = (_, __, camera) => this.placeTags(camera);
    }
  }

  // 거울을 그릴 때는 이름표가 빠져요. 본 화면의 렌즈가 정해지면 가까운 차부터 자리를 잡아요.
  private placeTags(camera: THREE.Camera): void {
    if (!this.shouldPlace) return;
    this.shouldPlace = false;
    const height = Math.min(26, 19 + innerHeight / 135), size = 2 * height / innerHeight / camera.projectionMatrix.elements[5];
    const tags = this.cars.map(({ tag }) => tag).filter((tag) => tag.visible);
    for (const tag of tags) tag.screen.copy(tag.position).project(camera);
    tags.sort((a, b) => a.screen.z - b.screen.z);
    for (const [i, tag] of tags.entries()) {
      const { x, y } = tag.screen;
      for (let j = 0; j < i; j++) {
        const near = tags[j];
        if (!near.material.opacity) continue;
        // 가까운 차가 반투명해져도 그 차의 지붕과 뒷유리에는 먼 이름이 비치지 않게 해요.
        const body = innerHeight * camera.projectionMatrix.elements[5] / camera.position.distanceTo(near.position);
        const dx = Math.abs(near.screen.x - x) * innerWidth - height * tag.aspect;
        const dy = (near.screen.y - y) * innerHeight;
        const space = Math.max(dx - height * near.aspect, Math.abs(dy) - 2 * height);
        const glass = Math.max(dx - body, -dy, dy - 1.6 * body - 2 * height);
        tag.material.opacity *= smoothstep(0, height, Math.min(space, glass));
      }
      tag.scale.set(size * tag.aspect, size, 1);
      tag.updateMatrixWorld();
    }
  }

  /** rival의 update 다음에 불러요. 등 하나를 함께 써서, 바로 앞의 친구가 가져가요. */
  update(dt: number, drive: Drive, burst: Burst, snow: number, isHidden: boolean): void {
    this.sharp = [];
    this.neighbour = this.leader = null;
    if (!this.crew) return;
    this.shouldPlace = true;
    const clock = this.crew.clock(), { road, spot } = drive;
    const seen: { car: Other; at: Leader; lit: number; gap: number }[] = [];
    let closest = EARSHOT;
    for (const { friend, car, tag } of this.cars) {
      const at = friend.follower.at(clock, dt), ahead = at ? at.s - spot.s : 0, gap = Math.abs(ahead);
      const isSeen = at !== null && !isHidden && gap < FAR && at.s < road.end && at.s > START;
      const shown = at ? Math.max(smoothstep(3.5, 8, gap), smoothstep(1.7, 2.3, Math.abs(at.lat - spot.lat))) : 0;
      // 겹쳐서 안 보이는 차도 소리는 나요.
      const away = at && !isHidden ? Math.hypot(ahead, at.lat - spot.lat) : EARSHOT;
      if (away < closest) { closest = away; this.neighbour = placeNeighbour({ s: spot.s, lat: spot.lat, speed: drive.speed }, at!); }
      tag.visible = isSeen && clock > 0 && ahead > 4 && gap < READABLE;
      if (!isSeen || !shown) { car.hide(); continue; }
      const lit = ahead > 0 ? shown : 0;
      // 옆과 뒤에 있는 차에는 내 전조등이 닿지 않아요.
      const shade = lerp(1, shadeAt(gap), smoothstep(2, 6, ahead));
      car.show(dt, { ...at, speed: at.along, isBraking: at.brake > 0 }, { shown, shade, lit }, drive, burst, snow);
      if (lit) seen.push({ car, at, lit, gap });
      tag.position.copy(car.group.position);
      tag.position.y += 1.65;
      tag.material.opacity = shown * smoothstep(4, 9, gap) * smoothstep(READABLE, 115, gap) * 0.93;
    }
    if (!seen.length) return;
    seen.sort((a, b) => a.gap - b.gap);
    seen[0].car.shine(this.beam, seen[0].lit);
    this.leader = seen[0].at;
    this.sharp = seen.slice(0, SHARP).map(({ car }) => car.group);
  }
}

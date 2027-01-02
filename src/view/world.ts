import * as THREE from 'three';
import { CAR, gearIn } from '../sim/car.ts';
import { isLampBroken, wearOf } from '../sim/damage.ts';
import { gazeAlong, turnHead, type Drive, type Impact } from '../sim/drive.ts';
import { clamp, lerp, noise1, smoothstep } from '../sim/random.ts';
import { deerInSight } from '../sim/deer.ts';
import type { Note } from '../sim/road.ts';
import type { Fans } from '../sim/stage.ts';
import { stopInSight } from '../sim/stops.ts';
import type { Reel, Tape } from '../sim/tape.ts';
import { Burst } from './burst.ts';
import type { Neighbour } from '../audio/other.ts';
import type { Ear } from '../audio/sound.ts';
import { Cabin, eyeAt, HOOD_EYE, REACH } from './cabin.ts';
import { Chase } from './chase.ts';
import { BARE_REACH, TUNNEL_REACH, shadedReach, air } from './haze.ts';
import { MOMENTS, momentAt } from './exposure.ts';
import { Orbit } from './orbit.ts';
import { Own } from './own.ts';
import { Post } from './post.ts';
import { NEAR } from './rush.ts';
import { Neck } from './neck.ts';
import { settle, type Body } from './ride.ts';
import { nextFrame } from './frame.ts';
import { Turbines } from './pasture.ts';
import { Friends, type Crew } from './friends.ts';
import { HALF_TRACK } from './rally.ts';
import { buildParts } from './other.ts';
import { Rival } from './rival.ts';
import { Flares } from './flares.ts';
import { Glare } from './glare.ts';
import { Deer } from './deer.ts';
import { Stops } from './stops.ts';
import { Stageworks } from './stageworks.ts';
import { Summit, type Portrait } from './summit.ts';
import { Surround } from './surround.ts';
import { findLamps, Roadside, SODIUM } from './roadside.ts';
import { Boulders, fetchRocks } from './rocks.ts';
import { Ruts } from './ruts.ts';
import { Sharpness } from './sharpness.ts';
import { Shore } from './shore.ts';
import { NookShade } from './nooks.ts';
import { MoonShade, takeCasters } from './shadows.ts';
import { canSee, fitLens, planShots, type Room, type Shot } from './shots.ts';
import { Sky } from './sky.ts';
import { Stand, type Pose } from './stand.ts';
import { setTravel } from './snow.ts';
import { LAMPS, Snowfall, TRAIL } from './snowfall.ts';
import { Stormfront } from './stormfront.ts';
import { Terrain } from './terrain.ts';
import { BEAM_REACH, LED, paintBeam } from './beam.ts';
import { fetchPeople } from './people.ts';
import { Trees, fetchEvergreens } from './trees.ts';
import { CURB } from './tunnel.ts';
import { weatherOf, type Weather } from './weather.ts';
import { Wreck } from './wreck.ts';

type View = 'cabin' | 'hood' | 'chase';
/** 목의 축에서 눈까지(m). 고개를 돌리면 눈도 그만큼 옆으로 가서, 앞유리 기둥 뒤가 보였다 가렸다 해요. */
const FACE = new THREE.Vector3(0, 0.1, -0.09);
/** 보닛에 단 카메라는 목보다 단단해요. */
const MOUNT = 0.5;
type Quality = 'low' | 'high';
/** 새벽에는 둘레가 밝아 카메라가 조리개를 조여서, 같은 등도 이만큼만 밝아 보여요. */
const DAYLIT = 0.4;
/** 전조등의 세기와, 길가의 카메라가 똑바로 마주 볼 때의 배수 */
const BEAM = 440, FACED = { snow: 1.5, tunnel: 0.45 } as const;
/** 전조등 둘이 다 깨졌을 때 보닛의 보조등만으로 남는 밝기 */
const SPOTS = 0.3;
/** 전조등이 닿는 거리(m) */
const THROW = { seat: 190, roadside: 300 } as const;
/** 길가의 카메라가 차보다 앞을 보는 거리(m). 나아가는 쪽을 비워 둬야 달려 나가는 것처럼 보여요. */
const LEAD = 0.8;
/** 가로등이 먼 곳에서 길가의 카메라와 차 뒤의 카메라가 조리개를 여는 배수 */
const OPEN = 3, WIDER = 1.5;
/** 전조등이 비춘 눈밭에서 되돌아와 차 둘레를 밝히는 빛. 가로등이 없는 곳에서 차 뒤를 볼 때만 보여요. */
const BOUNCE = 0.21;
/** 차 뒤를 따라갈 때 남기는 눈가루. 진짜로는 앞이 안 보여요. */
const THIN = 0.5;
/** 헛도는 바퀴가 눈을 뒤로 던지는 빠르기(m/s)와 1초에 던지는 눈가루 */
const ROOST = 11, DIG = 110;
/** 떠 있는 눈가루가 되비추는 몫 */
const SNOW_WHITE = 0.8;
/** 길가에서 찍을 때 결승 불꽃의 세기. 카메라가 불꽃 옆에 서면 온 화면이 빨개져서 차가 안 보여요. */
const FLARE_FAR = 0.3;
/** 메뉴와 사진에서는 등의 번짐을 줄여요. 차를 보려고 세워 둔 거예요. */
const POSED = 0.16;
/** 다시 보기를 되감는 가장 짧은 간격(초) */
const SHORTEST = 6;
/** 바퀴가 차 올린 눈가루가 떠 있는 시간(초) */
const ALOFT = 0.9;
/** 해 뜰 쪽의 공기가 머금는 살구빛(sky.ts의 지평선 띠와 같은 빛깔) */
const DAWN_AIR = [0.2, 0.094, 0.018];
/** 눈보라 속: 밤이라 하얗지 않고 전조등이 되비친 잿빛이에요. */
const WHITEOUT = new THREE.Color(0.05, 0.05, 0.052);

// 전조등은 등 하나가 점이 아니라 넓은 반사경이에요. 경기 영상처럼 가까운 눈벽은 하얗게 타도 되지만, 굽이 표지까지 가리지 않도록 10 m 안쪽에서는 거의 더 밝아지지 않게 해요. 길가에서 찍을 때는 조금 덜 눌러요(닿는 거리로 갈라요).
const FALLOFF = 'getDistanceAttenuation( lightDistance, spotLight.distance';
if (!THREE.ShaderChunk.lights_pars_begin.includes(FALLOFF)) throw new Error('three.js의 전조등 셰이더가 바뀌었어요');
THREE.ShaderChunk.lights_pars_begin = THREE.ShaderChunk.lights_pars_begin.replace(FALLOFF,
  'getDistanceAttenuation( spotLight.distance > 100. ? length( vec2( lightDistance, spotLight.distance > 250. ? 9. : 10. ) ) : lightDistance, spotLight.distance');

// 무늬 밖(발밑과 머리 위)에는 빛이 없어요. 그대로 두면 무늬가 끝난 곳부터 가운데만큼 밝아요.
const UNPAINTED = 'inSpotLightMap ? directLight.color * spotColor.rgb : directLight.color';
if (!THREE.ShaderChunk.lights_fragment_begin.includes(UNPAINTED)) throw new Error('three.js의 전조등 무늬 셰이더가 바뀌었어요');
THREE.ShaderChunk.lights_fragment_begin = THREE.ShaderChunk.lights_fragment_begin.replace(UNPAINTED, 'inSpotLightMap ? directLight.color * spotColor.rgb : vec3( 0. )');

const PRESET = {
  /** mist는 나무가 나타나는 거리를 안개로 가리는 가장 옅은 짙기, wood는 그림자 없는 먼 숲이 서는 데까지예요. 땅(land)은 타일이라 34 m쯤 더 나가요. */
  low: { mist: 0.0125, trees: 105, wood: 105, land: 125, peaks: 512, ahead: 200, shadow: 768, moon: 0, hasNooks: false, samples: 4, snow: 7000, burst: 500, ratio: 2, mirrorEvery: 3, surround: 64, shades: 3, hasWetRuts: false },
  high: { mist: 0.006, trees: 165, wood: 228, land: 190, peaks: 1024, ahead: 300, shadow: 1536, moon: 2048, hasNooks: true, samples: 4, snow: 16000, burst: 1200, ratio: 2, mirrorEvery: 2, surround: 256, shades: 6, hasWetRuts: true },
} as const;

/** 새 길을 채우는 데 한 장마다 쓰는 시간(ms). 60장이 나오는 화면에서 단추와 움직임이 끊기지 않을 만큼이에요. */
const SLICE = 10;

/** 함께 보일 차. trace는 함께 달릴 차의 자취이고, isGuide면 그 차가 앞에서 길을 보여 줘요. farthest(m)에는 지난번에 묻힌 내 차가 서 있어요. crew는 같은 방에서 함께 달리는 친구들이에요. */
interface Company { trace?: readonly number[]; isGuide?: boolean; farthest?: number; crew?: Crew | null }

/** 시동을 걸 때 등이 꺼져 있는 시간과, 그다음 시동 모터가 도는 시간(초) */
const DARK = 0.75, CRANK = 0.6;

/** 만드는 데 오래 걸리는 부품 */
interface Made { rearTarget: THREE.WebGLRenderTarget; snowfall: Snowfall; shore: Shore; ruts: Ruts; cabin: Cabin; beam: THREE.Texture; terrain: Terrain; roadside: Roadside; trees: Trees }

/** 주행 상태를 읽어 화면을 그려요. 주행을 바꾸지는 않아요. */
export class World {
  shake = 1;
  /** 세로 시야(도). 빠르면 여기서 조금 더 넓어져요. */
  sight = 58;
  /** 밖에서 본 차를 담을 자리. 메뉴나 결과 창이 가리지 않는 곳이에요. */
  room: Room = { x: 0, y: 0, w: 1, h: 1 };
  /** 다시 보는 장면에서 부딪힐 때마다 불러요. 되풀이할 때는 처음 한 번만이에요. */
  onReplayHit: ((impact: Impact) => void) | null = null;
  private seat: View = 'cabin';
  private readonly chase = new Chase();
  private readonly renderer: THREE.WebGLRenderer;
  private readonly preset: (typeof PRESET)[Quality];
  readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(60, 16 / 9, NEAR, 700);
  private readonly rearCamera = new THREE.PerspectiveCamera(17, 4.2, 0.5, 200);
  private readonly rearTarget: THREE.WebGLRenderTarget;
  private readonly post: Post;
  private readonly cabin: Cabin;
  private readonly body = new THREE.Group();
  private readonly headlight: THREE.SpotLight;
  /** 뒤쪽만 비춰요. 점광원이면 실내까지 빨개져요. 거울을 그릴 때만 켜고, 그동안 앞차의 전조등은 꺼요. 등의 수가 늘 같아서 더 느려지지 않아요. */
  private readonly tail = new THREE.SpotLight(0xff3812, 0, 16, 1.25, 0.8, 2);
  private readonly lamps: THREE.PointLight[] = [];
  private readonly hemi = new THREE.HemisphereLight();
  private readonly moon = new THREE.DirectionalLight();
  private readonly moonShade: MoonShade;
  private readonly nooks: NookShade | null;
  private readonly fog = new THREE.FogExp2(0, 0.0105);
  private readonly snowfall: Snowfall;
  private readonly burst: Burst;
  /** 미끄러질 때 앞바퀴가 던지는 눈. 짧고 많아서, 같이 담으면 오래 떠 있는 눈가루를 밀어내요. */
  private readonly spray: Burst;
  private readonly front: Stormfront;
  private readonly parts = buildParts();
  private readonly rival = new Rival(this.parts);
  private readonly friends = new Friends(this.parts, this.rival.beam);
  private readonly surround: Surround;
  private readonly own: Own;
  /** 기념사진에 함께 서는 다른 차들. 찍을 때만 있어요. */
  private readonly twins = new THREE.Group();
  private readonly flares = new Flares();
  private readonly glare: Glare;
  private readonly summit = new Summit();
  private readonly stops = new Stops();
  private readonly stage = new Stageworks(this.parts);
  private readonly deer = new Deer();
  private readonly wreck = new Wreck();
  private readonly sky: Sky;
  private readonly shore: Shore;
  private readonly turbines = new Turbines();
  private weather!: Weather;
  private drive!: Drive;
  private readonly terrain: Terrain;
  private readonly roadside: Roadside;
  private readonly ruts: Ruts;
  private readonly trees: Trees;
  /** 따로 받는 나무까지 심었는지. 사진을 찍는 도구가 기다려요. */
  readonly dressed: Promise<void>;
  private readonly suspension: Body = { y: 0, vy: 0, pitch: 0, vp: 0, roll: 0, vr: 0 };
  /** 둘러보는 각. 보는 쪽으로 부드럽게 따라가요. */
  glance: { readonly x: number; readonly y: number } = { x: 0, y: 0 };
  private jolt = 0;
  private readonly neck = new Neck();
  /** 전조등에 남은 전기 0..1 */
  private power = 1;
  /** 시동을 걸기 시작한 뒤 지난 시간(초). 이미 켜진 차면 Infinity */
  private ignition = Infinity;
  /** 사고가 난 뒤 지난 시간. 멀쩡하면 null */
  private wrecked: number | null = null;
  private now = 0;
  private frame = 0;
  private fade = 0;
  /** 눈보라에 덮이는 정도 0..1 */
  private buried = 0;
  private readonly sharpness = new Sharpness();
  /** 길가에서 다시 보여 주는 중인 테이프와 지금 자리(초). 달리는 동안에는 null */
  private replay: Reel & { readonly shots: readonly Shot[]; shown: number; shot: number; isAgain: boolean } | null = null;
  /** 찍고 있는 기념사진 */
  private portrait: Portrait | null = null;
  /** 멈춰 세우고 사진을 찍는 중이면 그 카메라 */
  private orbit: Orbit | null = null;
  /** 겹치고 있는 사진의 구도와 때. 달라지면 처음부터 다시 겹쳐요. */
  private exposed = '';
  /** 메뉴에서 밖에 서 있거나, 차에 타는 중. 자리에 앉으면 null */
  private stand: Stand | null = null;
  /** 등불이 차에 닿는 정도 0..1 */
  private lit = 1;
  /** 차 둘레 빛의 색(밝기 1) */
  private readonly tint = new THREE.Color();
  /** 메뉴에서 몰아칠 눈보라(0..1)와, 천천히 따라가는 지금 세기 */
  bluster = 0;
  private blow = 0;
  /** 새 길의 풍경을 채우는 남은 걸음. 메뉴에서 한꺼번에 하면 휴대폰이 반 초 넘게 멈춰요. 다 채웠으면 null */
  private filling: Generator<void> | null = null;

  /**
   * 풍경과 차를 만들어요. 휴대폰에서는 몇 초가 걸려서, 큰 것 하나마다 onStep으로 화면에 틈을 줘요.
   * onStep이 받는 값은 다음 것까지 만들면 여는 일이 얼마나 되는지(0..1)예요. 느린 휴대폰에서 잰 시간의 몫이에요.
   */
  static async open(canvas: HTMLCanvasElement, quality: Quality, onStep: (share: number) => Promise<void>): Promise<World> {
    const preset = PRESET[quality], rearTarget = new THREE.WebGLRenderTarget(420, 100, { type: THREE.HalfFloatType, samples: 4 });
    const snowfall = new Snowfall(preset.snow), shore = new Shore(), ruts = new Ruts();
    const cabin = new Cabin(rearTarget.texture, snowfall.light);
    const beam = paintBeam();
    await onStep(0.35);
    const terrain = new Terrain(preset.land, shore.lights);
    await onStep(0.58);
    const roadside = new Roadside(preset.ahead, ruts);
    await onStep(0.67);
    const trees = new Trees(preset.trees, preset.wood);
    await onStep(0.77);
    return new World(canvas, preset, { rearTarget, snowfall, shore, ruts, cabin, beam, terrain, roadside, trees });
  }

  private constructor(canvas: HTMLCanvasElement, preset: World['preset'], made: Made) {
    this.preset = preset;
    this.surround = new Surround(this.preset.surround);
    this.sky = new Sky(preset.peaks);
    this.own = new Own(this.surround, this.parts.grain);
    this.renderer = new THREE.WebGLRenderer({ canvas, powerPreference: 'high-performance', antialias: false });
    // 셰이더가 잘 만들어졌는지 묻는 동안 화면이 멈춰요. 개발할 때만 물어요.
    this.renderer.debug.checkShaderErrors = import.meta.env.DEV;
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    this.scene.background = this.fog.color;
    this.scene.fog = this.fog;
    // 자리 셈은 그리기 전에 한 번만 해요. 맡겨 두면 거울과 본 장면을 그릴 때마다 다시 해요.
    this.scene.matrixAutoUpdate = this.scene.matrixWorldAutoUpdate = false;
    ({ rearTarget: this.rearTarget, snowfall: this.snowfall, shore: this.shore, ruts: this.ruts, cabin: this.cabin, terrain: this.terrain, roadside: this.roadside, trees: this.trees } = made);
    this.dressed = Promise.all([fetchEvergreens().then((got) => { if (got) this.trees.grow(got); }), fetchPeople().then((got) => { if (got) this.stage.seat(got); }), this.layRocks()]).then(() => {});
    this.body.add(this.cabin.group);
    this.headlight = new THREE.SpotLight(LED, BEAM, THROW.seat, Math.atan(BEAM_REACH.x), 0.25, 1.45);
    this.headlight.map = made.beam;
    takeCasters(this.headlight, 'beam');
    const { shadow, angle } = this.headlight;
    shadow.mapSize.set(this.preset.shadow * 2, this.preset.shadow);
    shadow.focus = Math.atan(BEAM_REACH.y) / angle;
    shadow.aspect = BEAM_REACH.x / BEAM_REACH.y / 2;
    shadow.camera.near = 0.6;
    shadow.bias = -0.0006;
    shadow.normalBias = 0.03;
    this.headlight.position.set(0, 0.72, -2.02);
    this.headlight.target.position.set(0, 0.52, -22);
    this.tail.position.set(0, 0.79, 2.13);
    this.tail.target.position.set(0, 0.5, 8);
    this.tail.visible = false;
    // 계기판 불빛이 운전자 쪽에서 되비친 빛. 핸들과 대시보드의 형태를 드러내요.
    const dash = new THREE.PointLight(0x9fe0cc, 0.07, 0.75, 1.5);
    dash.position.set(-0.33, 0.95, -0.3);
    this.glare = new Glare(this.parts.glow);
    this.own.group.add(this.glare.group);
    this.body.add(this.headlight, this.headlight.target, this.tail, this.tail.target, dash, this.own.group);
    this.moonShade = new MoonShade(this.moon, this.preset.moon);
    this.nooks = this.preset.hasNooks ? new NookShade(this.camera) : null;
    if (this.nooks) this.scene.add(this.nooks.mesh);
    for (let i = 0; i < LAMPS; i++) {
      const lamp = new THREE.PointLight(SODIUM, 0, BARE_REACH, 1.9);
      this.lamps.push(lamp);
      this.scene.add(lamp);
    }
    this.burst = new Burst(this.preset.burst * 2.4, this.snowfall.light);
    this.spray = new Burst(this.preset.burst * 1.5, this.snowfall.light);
    this.front = new Stormfront(this.snowfall.light);
    this.scene.add(this.body, this.hemi, this.moon, this.moon.target, this.snowfall.mesh, this.burst.mesh, this.spray.mesh, this.front.mesh, this.terrain.group, this.roadside.group, this.trees.group, this.rival.group, this.friends.group, this.friends.tags, this.rival.beam, this.rival.beam.target, this.summit.group, this.stops.group, this.deer.group, this.flares.group, this.wreck.group, this.sky.mesh, this.shore.group, this.turbines.group);
    this.scene.add(this.stage.group, this.twins, this.own.litter.group);
    this.post = new Post(this.renderer, this.scene, this.camera, this.preset.samples, this.preset.shades);
    this.rearCamera.position.set(0, 1.2, 2.4);
    this.rearCamera.rotation.set(0.05, Math.PI, 0, 'YXZ');
    this.body.add(this.rearCamera);
    this.body.rotation.order = 'YXZ';
    this.resize();
  }

  /**
   * 셰이더를 모두 만들어 둬요. 끝나기 전에 그리면 화면이 멈춰요.
   * 처음 그릴 때까지 두면 하나씩 기다리지만, 한꺼번에 맡기면 그래픽 카드가 나눠서 만들어요. 그동안 메뉴가 움직이게 한 장에 한 덩이씩 맡겨요.
   */
  async warm(): Promise<void> {
    const jobs: Promise<unknown>[] = [], { fog } = this.scene;
    let rested = performance.now();
    const ready = async (part: THREE.Object3D, haze = fog) => {
      this.renderer.setRenderTarget(this.rearTarget);
      this.scene.fog = haze;
      jobs.push(this.renderer.compileAsync(part, this.camera, this.scene));
      this.scene.fog = fog;
      this.renderer.setRenderTarget(null);
      // 부품마다 쉬면 빠른 기기에서도 화면 갱신을 스무 번 기다려요.
      if (performance.now() - rested < 30) return;
      await nextFrame();
      rested = performance.now();
    };
    for (const part of [...this.scene.children, ...this.body.children]) if (part !== this.body) await ready(part);
    await ready(this.roadside.buildSamples());
    // 그림자를 그릴 때는 안개가 없어요.
    await ready(this.deer.buildSample(), null);
    await Promise.all(jobs);
  }

  /** 받은 바위를 길가에 놓아요. 셰이더를 다 만든 뒤에 바꿔야 달리는 도중에 멈칫하지 않아요. */
  private async layRocks(): Promise<void> {
    const model = await fetchRocks();
    if (!model) return;
    const boulders = new Boulders(model);
    this.renderer.setRenderTarget(this.rearTarget);
    const ready = this.renderer.compileAsync(boulders.group, this.camera, this.scene);
    this.renderer.setRenderTarget(null);
    await ready;
    this.roadside.lay(boulders);
  }

  get view(): View { return this.seat; }
  set view(view: View) {
    // 설정을 하나 바꿀 때마다 불려요. 보던 자리 그대로면 카메라를 다시 앉히지 않아요.
    if (view === this.seat) return;
    // 뒤에서 달리는 동안 목은 쉬고 있었어요. 그사이 오르고 돈 것을 한꺼번에 받으면 고개가 튀어요.
    if (this.seat === 'chase') this.neck.reset();
    this.seat = view;
    if (!this.stand && !this.replay && !this.portrait) this.isOutside = view === 'chase';
    this.chase.settle();
    // 멈춘 화면은 한 장만 다시 그려서, 눈이 옮겨 간 것이 번진 채로 남아요.
    this.post.isCut = true;
  }

  /** 차 뒤를 따라가며 달리는 중인지. 다시 보기나 메뉴처럼 밖에서 보지만, 달리는 화면이에요. */
  private get isChase(): boolean { return this.seat === 'chase' && !this.stand && !this.replay && !this.portrait && !this.orbit; }

  /** 새 주행을 보여 줘요. 길이 바뀌었을 때만 풍경을 비우고 다시 채워요. */
  show(drive: Drive, company?: Company): void {
    this.enter(drive, company);
    this.settle();
  }

  /** 새 주행으로 갈아타요. 길이 바뀌었으면 풍경을 비우고, 채우는 일은 filling에 남겨요. */
  private enter(drive: Drive, { trace = [], isGuide = false, farthest = 0, crew = null }: Company = {}): void {
    this.replay = this.stand = this.orbit = null;
    this.isOutside = this.isChase;
    this.wreck.place(drive.road, farthest);
    this.rival.follow(trace, isGuide);
    this.friends.follow(crew);
    this.stage.reset(drive, crew);
    const isSameRoad = this.drive?.course === drive.course;
    if (!isSameRoad || this.drive.mode !== drive.mode) this.roadside.reset(drive.road, drive.mode, this.stage.tapes);
    this.drive = drive;
    if (!isSameRoad) {
      this.weather = weatherOf(drive.course.code);
      this.hemi.color.setHex(this.weather.hemi.sky);
      this.hemi.groundColor.setHex(this.weather.hemi.ground);
      this.moon.color.setHex(this.weather.moon.color);
      this.terrain.reset(drive.road);
      this.trees.reset(drive.course.forest);
      this.flares.place(drive.road);
      this.filling = this.grow(drive);
    }
    if (this.sharpness.raise()) this.resize();
    // 길이 덜 이어진 채로 심으면 숲이 달라져요.
    drive.road.extend(drive.spot.s + 700, drive.car.z - 420);
  }

  /** 새 길의 풍경을 한 걸음씩 채워요. */
  private *grow({ car, spot, course }: Drive): Generator<void> {
    const { road, forest } = course;
    this.summit.place(road);
    yield;
    while (!this.terrain.update(car.x, car.z, 1)) yield;
    while (!this.roadside.update(spot.s, 1)) yield;
    for (const _ of this.trees.cellsNear(car.x, car.z, this.preset.wood)) yield;
    this.trees.update(car.x, car.z);
    yield;
    // 길가의 자리는 한 번 찾으면 외워 둬요. 첫 장에서 찾으면 그 장이 늦어요.
    stopInSight(road, forest, spot.s);
    yield;
    deerInSight(road, forest, spot.s);
  }

  /** 새 길을 채우는 중인지. 그동안 render는 그리지 않고 조금씩 채워서, 화면에는 지난 장면이 남아 있어요. */
  get isFilling(): boolean { return this.filling !== null; }
  /** 한 번이라도 그렸는지 */
  get hasPicture(): boolean { return this.frame > 0; }

  /** 길가에 세운 차를 밖에서 보여 줘요. isStill이면 카메라가 움직이지 않아요. */
  park(drive: Drive, isStill: boolean): void {
    // 처음 여는 화면은 남겨 둘 장면이 없고 셰이더도 이 풍경으로 준비해서, 나누지 않고 다 채워요.
    this.enter(drive);
    if (!this.filling || !this.hasPicture) this.settle();
    const { car } = drive, s = Math.sin(car.psi), c = Math.cos(car.psi);
    const sees = (side: number) => { const x = car.x - s * 5 + c * side * 3, z = car.z + c * 5 + s * side * 3; return canSee(drive, { x, y: drive.height(x, z) + 1.3, z }); };
    this.stand = new Stand(sees(-1) || !sees(1) ? -1 : 1, isStill);
    this.isOutside = true;
  }

  /** 길가에 세운 내 차 앞에 방의 친구들을 세워요. */
  gather(crew: Crew | null): void { this.friends.follow(crew); }
  /** 밖에서 본 내 차를 방의 자리(0..7)에 맞는 색으로 바꿔요. null이면 본래 차예요. */
  paint(seat: number | null): void { this.own.paint(seat); }

  /** 밖에서 보던 차에 타요. 새 주행을 이어서 보여 주고, 카메라가 문을 지나 운전석에 앉아요. */
  board(drive: Drive, company?: Company, hasOpening = false): void {
    const { stand } = this;
    this.show(drive, company);
    if (!stand) return;
    this.stand = stand;
    stand.board(hasOpening);
    this.isOutside = true;
    this.hasGate = this.post.isCut = true;
  }

  /** 출발선의 중계 화면을 보여 주는 중인지 */
  get isOpening(): boolean { return this.stand?.isOpening ?? false; }
  get openingLeft(): number { return this.stand?.openingLeft ?? 0; }
  skipOpening(): void { this.stand?.skip(); this.post.isCut = true; }

  /** 화면에 보이는 자리에서 들리는 관중 */
  get fans(): Fans | null { return this.stage.hear(this.seen); }

  /** 화면에 보이는 차의 빠르기(m/s). 다시 보는 동안에는 그때의 빠르기예요. */
  get speed(): number { return this.drive.speed; }
  /** 화면에 보이는 주행. 다시 보는 동안에는 그때의 모습이에요. */
  get seen(): Drive { return this.drive; }
  /** 카메라가 있는 자리에서 듣는 귀 */
  get ear(): Ear {
    if (!this.replay) return this.isChase ? 'chase' : this.isOutside ? 'parked' : 'seat';
    const { car } = this.drive, position = this.replay.shots[this.replay.shot], x = position.x - car.x, z = position.z - car.z, far = Math.hypot(x, z), s = Math.sin(car.psi), c = Math.cos(car.psi);
    return { far, closing: ((car.vx * s + car.vy * c) * x + (car.vy * s - car.vx * c) * z) / Math.max(far, 1) };
  }
  /** 들릴 만큼 가까이 있는 친구의 차 */
  get neighbour(): Neighbour | null { return this.friends.neighbour; }
  /** 화면에서 차가 있는 곳. 왼쪽 위가 (0, 0), 오른쪽 아래가 (1, 1)이에요. */
  get focus(): { x: number; y: number } {
    const { x, y, w, h } = this.room;
    return this.replay ? { x: x + w / 2, y: y + h / 2 } : { x: 0.5, y: 0.5 };
  }

  /** 테이프를 길가에서 본 모습으로 되풀이해 보여 줘요. 새 주행을 show하면 끝나요. */
  play(tape: Tape): void {
    this.replay = { tape, shots: planShots(tape), at: 0, shown: 0, shot: 0, isAgain: false };
    this.isOutside = true;
    this.rewind();
  }

  /** 되풀이해 보여 주는 테이프. 사진을 찍는 동안에는 때(at)를 바꿔 다른 순간을 세워요. */
  get reel(): Reel | null { return this.replay; }

  /** 정상석 옆에 세운 차를 찍어요. seats는 함께 설 차들의 자리(0..7)를 닿은 차례로, me는 그 가운데 내 차가 몇 번째인지예요. 보던 화면은 그대로 돌아와요. 휴게소가 없는 길이면 null이에요. */
  takePhoto(width: number, height: number, seats: readonly number[] = [], me = 0): HTMLCanvasElement | null {
    this.finish();
    const portrait = this.summit.compose(Math.max(1, seats.length)), { drive, replay, stand, isOutside, camera } = this;
    if (!portrait) return null;
    const { x, z, psi } = portrait.cars[me], still = drive.copy();
    Object.assign(still.car, { x, z, psi, vx: 0, vy: 0, r: 0, ax: 0, ay: 0, steer: 0, brake: 0 });
    still.spot = drive.road.locate(x, z, portrait.near);
    // 가로 폭은 늘 같아서, 세로 사진에는 하늘과 눈밭이 더 들어와요.
    this.portrait = { ...portrait, tan: portrait.tan * 1.6 * height / width };
    this.stand = null;
    this.drive = still;
    this.replay = null;
    this.isOutside = true;
    camera.clearViewOffset();
    this.settle();
    for (const [i, seat] of seats.entries()) if (i !== me) this.twins.add(this.own.buildTwin(seat, this.rest(portrait.cars[i], portrait.near), still));
    this.stage.hasGuests = false;
    // 눈송이와 굴뚝 김이 자리를 잡고 차 둘레의 빛이 따라올 때까지 몇 장 그려요.
    const photo = this.capture(width, height, 6, 1 / 60);
    this.twins.clear();
    this.stage.hasGuests = true;
    this.portrait = null;
    this.stand = stand;
    this.drive = drive;
    this.replay = replay;
    this.isOutside = isOutside;
    this.settle();
    this.resize();
    return photo;
  }

  /** 화면을 잠깐 이 크기로 바꿔 count장 그리고 마지막 것을 베껴요. 부른 쪽에서 resize로 되돌려요. */
  private capture(width: number, height: number, count: number, dt: number): HTMLCanvasElement {
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(width, height, false);
    this.post.resize(width, height, 1);
    this.camera.aspect = width / height;
    this.exposed = '';
    for (let i = 0; i < count; i++) { this.post.isCut ||= !this.orbit || i === 0; this.fade = 1; this.render(dt); }
    const photo = Object.assign(document.createElement('canvas'), { width, height });
    photo.getContext('2d')!.drawImage(this.renderer.domElement, 0, 0);
    return photo;
  }

  /** 멈춰 세운 차의 둘레를 도는 카메라로 봐요. closeOrbit을 부르면 보던 자리로 돌아가요. */
  openOrbit(): Orbit {
    this.finish();
    this.camera.clearViewOffset();
    this.orbit = new Orbit(this.drive);
    this.isOutside = this.post.isCut = this.post.exposure.enabled = true;
    return this.orbit;
  }

  closeOrbit(): void {
    this.orbit = null;
    this.camera.clearViewOffset();
    this.post.exposure.enabled = false;
    this.post.exposure.dispose();
    this.isOutside = this.replay !== null || (this.stand ? this.stand.isOutside : this.isChase);
    this.chase.settle();
    this.post.isCut = true;
  }

  /** 지금 보이는 그대로를 긴 쪽이 long(화소)인 그림으로 찍어요. */
  snap(long: number): HTMLCanvasElement {
    const { clientWidth: width, clientHeight: height } = this.renderer.domElement, size = long / Math.max(width, height);
    const photo = this.capture(Math.round(width * size), Math.round(height * size), MOMENTS + 1, 0);
    this.resize();
    return photo;
  }

  /** 길가에 멈춰 세운 차의 자세 */
  private rest({ x, z, psi }: Portrait['cars'][number], near: number): THREE.Matrix4 {
    const { road } = this.drive, s = Math.sin(psi), c = Math.cos(psi);
    const h = (f: number, r: number) => { const a = x + s * f + c * r, b = z - c * f + s * r; return road.height(a, b, road.locate(a, b, near)); };
    const fl = h(CAR.front, -HALF_TRACK), fr = h(CAR.front, HALF_TRACK), rl = h(-CAR.rear, -HALF_TRACK), rr = h(-CAR.rear, HALF_TRACK);
    return new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(Math.atan((fl + fr - rl - rr) / (2 * (CAR.front + CAR.rear))), -psi, Math.atan2(fr + rr - fl - rl, 4 * HALF_TRACK), 'YXZ'))
      .setPosition(x, (fl + fr + rl + rr) / 4, z);
  }

  /** 차를 밖에서 보는지. 차의 겉모습과 차 안을 바꿔 그려요. */
  private set isOutside(is: boolean) {
    this.post.shot = is && !this.isChase ? 'roadside' : 'seat';
    if (!is) this.camera.clearViewOffset();
    // 차 안에서 달리는 동안에는 겉모습을 안 고쳐요. 그사이 떨어진 것이 이제 와서 떨어지지 않게 바로 맞춰요.
    if (is && !this.isOutside) this.own.settle(this.drive.damage);
    this.own.group.visible = this.own.litter.group.visible = this.tail.visible = is;
    this.snowfall.close = !is ? 1.4 : this.isChase ? 3 : 9;
    this.cabin.group.visible = this.rival.beam.visible = !is;
    this.hasGate = !this.stand || this.stand.isOpening || !is;
  }

  /** 출발 표지와 출발 아치. 메뉴에서는 제목과 겹쳐서 걷어 둬요. */
  private set hasGate(has: boolean) { this.roadside.hasGate = this.stage.hasGate = has; }

  private get isOutside(): boolean { return this.own.group.visible; }

  private rewind(): void {
    const replay = this.replay!;
    replay.at = replay.shown = replay.shot = 0;
    this.drive = replay.tape.at(0);
    this.settle();
  }

  /** 테이프를 dt만큼 돌려요. 끝나면 어두워졌다가 처음부터 다시 보여 줘요. 테이프가 짧으면 자꾸 깜빡이지 않게 마지막 모습에 머물러요. */
  private wind(dt: number): void {
    const replay = this.replay!, from = replay.at;
    replay.at += dt;
    if (replay.at > Math.max(replay.tape.length, SHORTEST)) { this.fade = 0; replay.isAgain = true; return this.rewind(); }
    replay.shown = replay.at;
    this.drive = replay.tape.at(replay.at);
    if (replay.at > replay.shots[replay.shot].until && replay.shot + 1 < replay.shots.length) { replay.shot++; this.post.isCut = true; }
    for (const impact of replay.tape.impactsIn(from, replay.at)) { this.strike(impact); if (!replay.isAgain) this.onReplayHit?.(impact); }
  }

  /** 테이프를 고른 때에 세워요. 그때 떠 있던 눈가루가 보이게, 조금 앞에서부터 그리지 않고 흘려보내요. */
  private seek(): void {
    const replay = this.replay!, { tape, shots, at } = replay;
    if (at === replay.shown) return;
    let now = Math.max(0, at - ALOFT);
    this.drive = tape.at(now);
    this.settle();
    if (tape.impactsIn(-1, now).some(({ isFatal }) => isFatal)) this.wrecked = ALOFT;
    while (now < at) {
      const dt = Math.min(1 / 30, at - now);
      this.drive = tape.at(now + dt);
      for (const impact of tape.impactsIn(now, now + dt)) this.strike(impact);
      this.stir(dt, this.drive.speed, smoothstep(-2, 10, this.tunnelDepth()));
      for (const burst of [this.burst, this.spray]) burst.update(dt, null, 'roadside');
      now = dt < 1 / 30 ? at : now + dt;
    }
    replay.shown = at;
    replay.shot = Math.max(0, shots.findIndex(({ until }) => until >= at));
  }

  set hasWipers(isOn: boolean) { this.cabin.hasWipers = isOn; }
  get hasWipers(): boolean { return this.cabin.hasWipers; }
  set onWipe(listener: (stroke: number) => void) { this.cabin.onWipe = listener; }

  /** 보조 운전자 화면의 맨 아랫줄에 곡 이름을 띄워요. */
  setSong(title: string | null): void { this.cabin.paintRadio(title); }

  setLens(isOn: boolean): void { this.post.setLens(isOn); }
  setLight(light: number): void { this.post.setLight(light); }

  get gl(): WebGLRenderingContext | WebGL2RenderingContext { return this.renderer.getContext(); }

  /** 채우던 새 길을 마저 채워요. */
  private finish(): void {
    if (this.filling) for (const _ of this.filling);
    this.filling = null;
  }

  /** 차가 있는 자리의 풍경을 한꺼번에 채우고 흔들림을 재워요. */
  settle(): void {
    this.chase.settle();
    this.finish();
    const { drive } = this;
    const { car } = drive;
    drive.road.extend(drive.spot.s + 700, car.z - 420);
    this.terrain.update(car.x, car.z, Infinity);
    this.roadside.update(drive.spot.s, Infinity);
    this.trees.update(car.x, car.z);
    Object.assign(this.suspension, { y: drive.height(car.x, car.z), vy: 0, pitch: 0, vp: 0, roll: 0, vr: 0 });
    this.neck.reset();
    this.jolt = 0;
    this.wrecked = null;
    this.post.isCut = true;
    this.ruts.lay(car, drive.road, drive.spot.index);
    this.burst.clear();
    this.spray.clear();
    this.cabin.wear(drive.damage, true);
    this.own.settle(drive.damage);
    this.cabin.settle(car.gear);
  }

  resize(): void {
    const { clientWidth: width, clientHeight: height } = this.renderer.domElement;
    if (!width || !height) return;
    const ratio = Math.min(devicePixelRatio, this.preset.ratio) * this.sharpness.scale;
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(width, height, false);
    this.post.resize(width, height, ratio);
    this.camera.aspect = width / height;
    this.exposed = '';
  }

  render(dt: number): void {
    if (this.filling) {
      const end = performance.now() + SLICE;
      while (this.filling && performance.now() < end) if (this.filling.next().done) { this.filling = null; this.settle(); }
      return;
    }
    // 해상도를 바꾸면 캔버스가 지워지니 그리기 전에 해요.
    // 멈춘 화면은 아주 짧은 시간으로 다시 그려서, 빠른 것으로 잘못 세지 않게 빼요.
    if (dt > 0.001 && this.sharpness.watch(dt)) this.resize();
    const { orbit, replay } = this, { exposure } = this.post;
    if (orbit) {
      if (replay) this.seek();
      const look = `${orbit.look},${replay?.at}`;
      // 다 겹친 사진은 그대로 둬요. 그리지 않으면 화면에 남아 있어요.
      if (look === this.exposed && exposure.count === MOMENTS) return;
      exposure.count = look === this.exposed ? exposure.count + 1 : 0;
      this.exposed = look;
      dt = 0;
    } else if (replay) this.wind(dt);
    const { drive } = this;
    const { car, road, spot } = drive;
    this.now += dt;
    this.stage.update(dt, this.now, drive);
    this.frame++;
    this.fade = Math.min(1, this.fade + dt * 2.2);
    const speed = drive.speed;
    const tunnel = smoothstep(-2, 10, this.tunnelDepth());

    this.terrain.update(car.x, car.z, 1);
    this.roadside.update(spot.s, 1);
    this.trees.update(car.x, car.z);
    this.stir(dt, speed, tunnel);
    if (this.orbit) this.pose(this.orbit.place(drive, this.body.position.y, this.camera.aspect)); else if (this.portrait) this.pose(this.portrait); else if (this.replay) this.film(); else if (this.isChase) this.trail(dt, speed); else this.moveCamera(dt, speed);
    if (this.stand && !this.orbit) this.moveStand(this.stand, dt);
    const isStaged = this.replay !== null || this.portrait !== null;
    this.rival.update(dt, drive, this.burst, this.preset.burst / 1200, isStaged || this.isOpening);
    // 다시 보는 장면은 지난 때라서, 지금 달리는 친구들과 맞지 않아요.
    this.friends.update(dt, drive, this.burst, this.preset.burst / 1200, isStaged);
    const leader = this.friends.leader ?? this.rival.leader;
    if (leader) this.ruts.follow(leader);

    this.buried = drive.isBuried ? Math.min(1, this.buried + dt * 1.6) : 0;
    this.blow += ((this.stand && !this.stand.isBoarding && !this.stand.isOpening ? this.bluster : 0) - this.blow) * Math.min(1, dt * 2.6);
    const storm = Math.min(1, drive.storm + drive.chase * 0.4 + this.drive.gust * 0.3 + this.buried + this.blow);
    // 바로 뒤까지 온 눈보라는 앞으로도 넘어와요. 뒤만 덮으면 거울 없는 보닛 시점에서는 숫자로만 쫓겨요.
    const engulfed = drive.gust ** 2 * (1 - tunnel);
    // 눈이 짙을수록 빛이 퍼져 먼 곳과 하늘이 희뿌예져요.
    const { weather } = this;
    this.fog.color.copy(weather.fog).multiplyScalar(1 + storm * storm * 1.6).lerp(WHITEOUT, Math.max(this.buried, engulfed * 0.45));
    air.set(DAWN_AIR.map((c) => c * weather.dawn * (1 - storm) * (1 - tunnel)));
    // 드문드문 날리는 눈으로는 공기가 뿌예지지 않아요.
    air[3] = Math.min(1, smoothstep(0.3, 1, weather.flakes) + Math.max(0, storm - 0.12));
    this.fog.density = lerp(Math.max(weather.haze, this.preset.mist) + storm * 0.0105, 0.0045, tunnel) + engulfed * 0.012 + this.buried ** 2 * 0.1;
    this.sky.update(this.now, storm, weather);
    const seen = Math.max(0, 1 - storm * 1.25) * (1 - tunnel), isFilmed = this.replay !== null && !this.orbit, dim = isFilmed ? FLARE_FAR : 1;
    this.shore.update(road, spot.s, seen * dim);
    this.turbines.update(this.now, road, spot.s, weather, 1 - seen, dim);
    this.hemi.intensity = lerp(weather.hemi.power, 0.02, tunnel) + (this.isChase ? BOUNCE * (1 - this.lit) : 0);
    this.nooks?.update((this.hemi.color.r * 0.2126 + this.hemi.color.g * 0.7152 + this.hemi.color.b * 0.0722) * this.hemi.intensity * SNOW_WHITE / Math.PI, this.fog.density);
    this.moon.intensity = weather.moon.power * (1 - tunnel) * (1 - storm * 0.6);
    const spots = findLamps(road, spot.s, LAMPS, [
      ...this.summit.update(this.now, spot.s, dim),
      ...this.stops.update(this.now, drive.course, spot.s, this.shake, dim),
      ...(drive.mode === 'sprint' ? this.stage.burn(this.now, spot.s, this.shake, dim) : []),
      ...this.flares.burn(dt, this.now, drive.mode === 'sprint' ? spot.s : Infinity, this.burst, this.shake, dim),
      ...this.wreck.update(this.now, this.camera.getWorldPosition(new THREE.Vector3()), spot.s, this.shake),
    ]);
    this.lamps.forEach((lamp, i) => {
      const found = spots[i];
      lamp.intensity = found ? found.power ?? lerp(52, 15, tunnel) : 0;
      if (found) { lamp.position.copy(found.at); lamp.color.copy(found.color); lamp.distance = found.yaw !== undefined ? shadedReach(found.yaw) : found.power === undefined ? TUNNEL_REACH : BARE_REACH; }
    });
    // 진짜 브레이크등은 전조등의 백에 하나쯤이에요. 더 밝으면 옆의 언덕까지 분홍으로 물들어요.
    this.tail.intensity = 0.15 + 1.1 * car.brake;
    this.snowfall.light.uTail.value = 0.14 + 0.8 * car.brake;

    const eye = this.camera.getWorldPosition(new THREE.Vector3());
    const s = Math.sin(car.psi), c = Math.cos(car.psi);
    // 따라잡히면 앞질러 지나가며 앞을 덮어요.
    this.front.update(dt, road, spot.s - drive.lead + this.buried * 46, drive.mode === 'endless' ? smoothstep(175, 120, drive.lead) : 0, this.lamps, this.fog.density);
    const velocity = isFilmed ? null : new THREE.Vector3(car.vx * s + car.vy * c, 0, -car.vx * c + car.vy * s);
    // 사진을 겹치는 동안에는 셔터가 열린 시간을 나눠서 조금씩만 번져요. 눈의 줄도 그만큼만 길어요.
    const open = orbit && orbit.open / (exposure.count ? MOMENTS : 1), track = velocity?.clone();
    this.post.pan = open && track ? { velocity: track, open } : null;
    if (open) velocity?.multiplyScalar(open / TRAIL);
    setTravel(velocity ? velocity.length() * TRAIL : 0);
    const carInverse = this.body.matrixWorld.clone().invert();
    this.roadside.setCar(carInverse);
    const beam = this.beam(dt);
    // 우리 눈길은 빛을 온 쪽으로 되돌려서(snow.ts의 ROUGH) 마주 보면 차 앞길이 까매요. 진짜 눈은 앞으로도 흩어 보내니 그만큼 더 비춰요.
    // 터널에는 그런 눈이 없고, 카메라 옆의 벽이 코앞에서 빛을 받아 하얗게 타니 줄여요.
    const facing = this.isOutside ? smoothstep(0, 0.8, ((eye.x - car.x) * s - (eye.z - car.z) * c) / Math.hypot(eye.x - car.x, eye.z - car.z)) : 0;
    const [left, right] = this.lampsLeft(), whole = lerp(SPOTS, 1, (left + right) / 2);
    this.headlight.intensity = BEAM * lerp(1, DAYLIT, weather.dawn * (1 - tunnel)) * beam * lerp(1, lerp(FACED.snow, FACED.tunnel, tunnel), facing) * whole;
    this.headlight.position.x = (right - left) * 0.5;
    this.steam(dt);
    this.headlight.distance = THROW[this.isOutside && !this.isChase ? 'roadside' : 'seat'];
    this.stage.light(this.headlight, this.snowfall.light.uPale.value, this.fog.color);
    this.deer.update(dt, this.now, drive.course, spot.s, speed, this.isOutside && !this.isChase ? 0 : beam, eye, [this.rival.group, ...this.friends.group.children].filter((car) => car.visible), this.burst);
    this.snowfall.light.uBeam.value = beam;
    this.snowfall.light.uAir.value.copy(this.fog.color);
    this.snowfall.light.uPale.value.copy(this.hemi.color).multiplyScalar(this.hemi.intensity).add(this.moon.color.clone().multiplyScalar(this.moon.intensity * 0.6)).multiplyScalar(SNOW_WHITE / Math.PI);
    for (const burst of [this.burst, this.spray]) burst.update(dt, velocity, this.isChase ? 'chase' : this.isOutside ? 'roadside' : 'seat');
    this.snowfall.update(dt, eye, carInverse, velocity,
      this.lamps, this.fog.density, this.findDoor(), storm,
      new THREE.Vector3(s, 0, -c).multiplyScalar(this.drive.gust * 34), weather.flakes);

    const light = new THREE.Color(0.0045, 0.0048, 0.0052);
    for (const { at, color } of spots) light.add(color.clone().multiplyScalar(2.6 / (10 + at.distanceToSquared(eye))));
    // 가로등이 먼 곳에서는 전조등까지 덜어 새까매져요. 길가의 카메라는 차에 닿는 빛이 적으면 조리개를 열어요. 눈보라는 이미 환해서 덜 열어요. 뒤에 다가온 벽까지 밝히면 하늘이 잿빛 얼룩이 돼요.
    // 불꽃이 켜지거나 등이 바뀌는 순간 밝기가 튀지 않게 천천히 따라가요.
    const lit = Math.max(weather.lit * (1 - tunnel), smoothstep(0.001, 0.0095, spots.reduce((sum, { at }) => sum + 1 / (10 + at.distanceToSquared(this.body.position)), 0)));
    const ease = this.post.isCut ? 1 : Math.min(1, dt * 3), tint = weather.air.clone();
    for (const { at, color } of spots) tint.add(color.clone().multiplyScalar(1 / (10 + at.distanceToSquared(this.body.position))));
    // 터널의 빛은 벽에 여러 번 튕길수록 색이 짙어져요.
    tint.lerp(tint.clone().multiply(tint).multiplyScalar(1 / tint.r), tunnel);
    this.tint.lerp(tint.multiplyScalar(1 / (0.3 * tint.r + 0.59 * tint.g + 0.11 * tint.b)), ease);
    this.lit += (lit - this.lit) * ease;
    this.post.grain = lerp(1, 0.55, weather.dawn);
    this.post.gain = this.replay || this.orbit || this.isChase ? lerp(this.isChase ? WIDER : OPEN, 1, Math.max(this.lit, storm, drive.chase)) : 1;
    this.own.driver.visible = !this.stand && !this.portrait;
    if (this.isOutside) {
      this.own.update(drive, beam, this.lit, this.tint, dt);
      this.glare.update(eye, new THREE.Vector3(s, 0, -c), beam * whole * (this.replay && !this.orbit ? 1 : POSED), car.brake);
    }
    if (!this.replay) {
      // 달밤의 눈밭은 환해도 하늘은 어두워요. 하늘만 보는 대시보드는 그만큼 덜 밝아요.
      const day = new THREE.Color(0.086, 0.109, 0.154).multiplyScalar(weather.lit * (1 - tunnel)), sky = light.clone().add(day.clone().multiplyScalar(lerp(0.55, 1, weather.dawn)));
      light.add(day);
      this.cabin.isInside = this.view === 'cabin' && !this.isOutside;
      this.cabin.wear(drive.damage, false);
      this.cabin.update({
        steer: car.steer, pull: car.pull, gear: car.gear, next: gearIn(car, REACH), kmh: speed * 3.6, rpm: drive.rpm, now: this.now, light, sky,
        wait: drive.wait, time: drive.time, distance: drive.distance,
        gust: { x: car.ay, z: -car.ax }, wetness: (0.45 + storm * 0.4) * (1 - tunnel),
      }, dt);
    }

    this.moonShade.aim(this.body.position, new THREE.Vector3(s, 0, -c).multiplyScalar(this.isOutside && !this.isChase ? 0 : 1), weather.shade * (1 - tunnel) * (1 - storm));
    if (orbit && track) this.expose(track.multiplyScalar(orbit.open));
    this.scene.updateMatrixWorld();
    this.renderer.shadowMap.needsUpdate = true;
    if (this.post.isCut || this.frame % this.preset.mirrorEvery === 0) {
      if (this.isOutside) this.renderSurround();
      else if (this.view === 'cabin') this.renderRear();
    }
    this.post.render(dt, this.fade * (this.orbit ? 1 : this.stand?.light ?? 1), [...this.isOutside ? [this.own.group] : [], ...(!this.isOutside || this.isChase || this.orbit) && this.rival.group.visible ? [this.rival.group] : [], ...!this.isOutside || this.isChase ? this.friends.sharp : []], this.findUp(), !this.isOutside && this.view === 'hood' ? this.body.matrixWorld : null, this.fog.color);
  }

  /** 셔터가 열린 동안 차와 카메라가 함께 간 길(path) 가운데, 지금 겹칠 순간의 자리로 옮겨요. 카메라는 점 하나 안에서도 조금씩 어긋나게 둬서 가는 선이 매끈해요. */
  private expose(path: THREE.Vector3): void {
    const { camera, renderer, post: { exposure: { count } } } = this, { width, height } = renderer.domElement;
    if (!count) return camera.clearViewOffset();
    for (const { position } of [this.body, this.rival.group, camera]) position.addScaledVector(path, momentAt(count - 1));
    camera.setViewOffset(width, height, (count * 0.618) % 1 - 0.5, (count * 0.382 + count / MOMENTS) % 1 - 0.5, width, height);
  }

  /** 차가 dt만큼 지나가며 길과 눈에 남기는 것: 자국, 눈가루, 차체의 출렁임 */
  private stir(dt: number, speed: number, tunnel: number): void {
    const { drive } = this, { car, road, spot, gust } = drive;
    this.ruts.roll(car, road, spot.index);
    this.plow(dt, speed);
    this.grind(dt, speed);
    this.wake(dt, speed, tunnel);
    this.fling(dt, tunnel);
    if (gust > 0 && tunnel < 1) {
      const p = road.at(spot.s), rate = gust ** 2 * (1 - tunnel) * this.preset.burst * 0.6;
      const sx = Math.sin(p.psi), sz = -Math.cos(p.psi), y = drive.height(car.x, car.z);
      this.burst.gust(car.x, y, car.z, sx, sz, (road.at(spot.s + 12).y - p.y) / 12, speed, rate * dt);
    }
    this.moveBody(dt, speed);
  }

  /** 앞에 보이는 길이 바라보는 쪽. 빙판, 젖은 터널 바닥, 녹은 바퀴 자국이 여기에 맞춰 앞을 비춰요. 비출 것이 없으면 null */
  private findUp(): THREE.Vector3 | null {
    const { road, spot } = this.drive;
    const wet = road.notes.find((note) => note.kind !== 'corner' && note.end + 8 > spot.s && note.s - 8 < spot.s + 130);
    if (!wet && !this.preset.hasWetRuts) return null;
    // 터널은 길어서 끝까지 이으면 오르막이 달라져요. 앞 30 m만 봐요.
    const from = wet ? clamp(spot.s, wet.s, wet.end - 10) : spot.s + 4, a = road.at(from), b = road.at(Math.min(wet?.end ?? Infinity, from + 30));
    const along = new THREE.Vector3(b.x - a.x, b.y - a.y, b.z - a.z).normalize();
    return new THREE.Vector3(0, 1, 0).addScaledVector(along, -along.y).normalize();
  }

  hit(impact: Impact): void { if (!this.replay) this.strike(impact); }

  private strike(impact: Impact): void {
    const { car } = this.drive;
    const { what, x, z, nx, nz, isFatal } = impact;
    const speed = what === 'post' ? 1 : impact.speed;
    this.jolt = Math.min(1.6, this.jolt + speed * 0.12);
    const s = Math.sin(car.psi), c = Math.cos(car.psi);
    const ahead = nx * s - nz * c, right = nx * c + nz * s;
    const push = Math.min(speed, 18);
    this.neck.knock(right, ahead, speed);
    this.suspension.vp += ahead * push * 0.06 * this.shake;
    this.suspension.vr += right * push * 0.05 * this.shake;
    this.burst.hit(impact, this.drive.height(x, z));
    if (isFatal) this.wrecked = 0;
  }

  /** 켜져 있는 전조등(왼쪽, 오른쪽). 겉만 망가지는 설정이면 등이 깨져 보여도 앞길은 그대로 밝혀요. */
  private lampsLeft(): [number, number] {
    const { damage, damageMode } = this.drive, lit = (x: number) => Number(damageMode !== 'full' || !isLampBroken(damage, x, -1));
    return [lit(-0.63), lit(0.63)];
  }

  /** 앞이 깊이 눌리면 깨진 라디에이터에서 김이 새요. 달리면 바람에 흩어져 안 보여요. */
  private steam(dt: number): void {
    const { car, damage, speed } = this.drive, leak = smoothstep(0.5, 1, wearOf(damage, 'front')) * smoothstep(9, 2, speed);
    if (!leak || dt < 0.001) return;
    const s = Math.sin(car.psi), c = Math.cos(car.psi);
    this.burst.steam(car.x + s * 1.75, this.drive.height(car.x + s * 1.75, car.z - c * 1.75) + 0.72, car.z - c * 1.75, 16 * leak * dt);
  }

  /** 불 꺼진 차에 시동을 걸어요. 잠시 뒤 등이 켜져요. */
  ignite(): void { this.ignition = 0; }

  /** 전조등의 세기. 사고가 나면 깜박이다 한쪽만 남아요. 흔들림을 끈 사람에게는 깜박이지 않아요. */
  private beam(dt: number): number {
    // 시동 모터가 전기를 다 끌어가는 동안 전조등이 어두워져요.
    this.ignition += dt;
    this.power += (Number(!this.drive.isCranking && this.ignition > DARK + CRANK) - this.power) * Math.min(1, dt * 16);
    if (this.ignition < DARK) return 0;
    if (this.wrecked === null) return lerp(0.45, 1, this.power);
    const t = (this.wrecked += dt);
    return t > 0.75 || !this.shake ? 0.5 : noise1(t * 34, 11) > -0.2 ? 0.8 : 0.2;
  }

  /** 길가의 깊은 눈을 헤치면 앞바퀴에서 눈이 튀어 올라요. */
  private plow(dt: number, speed: number): void {
    const { car, road, spot } = this.drive;
    const s = Math.sin(car.psi), c = Math.cos(car.psi);
    if (speed < 5) return;
    for (const side of [-HALF_TRACK, HALF_TRACK]) {
      const x = car.x + s * 1.9 + c * side, z = car.z - c * 1.9 + s * side;
      const at = road.locate(x, z, spot.index);
      const deep = smoothstep(3.7, 5, Math.abs(at.lat)) * (1 - road.at(at.s).tunnel);
      if (deep > 0) this.burst.plow(x, this.drive.height(x, z), z, car.vx * s + car.vy * c, car.vy * s - car.vx * c, deep * speed * this.preset.burst * 0.011 * dt);
    }
    const { lean } = this.drive;
    if (!lean) return;
    // 눈둑에 기댄 뒤 모서리가 눈을 깎아 내요.
    const side = Math.sign(lean) * .91, x = car.x - s * 1.93 + c * side, z = car.z + c * 1.93 + s * side;
    this.burst.plow(x, this.drive.height(x, z), z, car.vx * s + car.vy * c, car.vy * s - car.vx * c, Math.abs(lean) * speed * this.preset.burst * 0.022 * dt);
  }

  /** 네 바퀴가 날리는 눈가루. 옆으로 흐를수록 뒷바퀴가 눈을 퍼 올려 높고 짙게 피어오르고, 힘껏 출발하면 네 바퀴가 눈을 파헤쳐 뒤로 던져요. */
  private wake(dt: number, speed: number, tunnel: number): void {
    const { car, slideAngle } = this.drive;
    const kick = smoothstep(0.12, 0.6, slideAngle), s = Math.sin(car.psi), c = Math.cos(car.psi);
    const amount = (1 - tunnel) * (this.preset.burst / 1200) * (this.isChase ? THIN : 1) * dt, roll = smoothstep(4, 18, speed);
    const suck = smoothstep(6, 18, speed);
    // 앞바퀴의 눈은 문턱 아래로만 말려 나와요.
    for (const [back, pace, count, lift, pull] of [[CAR.rear + 0.3, car.rollRear, 90 + 170 * kick, kick, suck], [0.3 - CAR.front, car.rollFront, 30, 0, 0]]) {
      // 차보다 빨리 도는 바퀴는 헛도는 만큼 눈을 파헤쳐 뒤로 던져요.
      const dig = smoothstep(1, 9, Math.abs(pace) - Math.abs(car.vx)), along = car.vx - Math.sign(pace) * ROOST * dig, vx = along * s + car.vy * c, vz = car.vy * s - along * c;
      for (const side of [-HALF_TRACK, HALF_TRACK]) {
        const x = car.x - s * back + c * side, z = car.z + c * back + s * side;
        this.burst.wake(x, this.drive.height(x, z), z, vx, vz, (roll * count + DIG * dig) * amount, lift, pull);
      }
    }
  }

  /** 앞바퀴가 미끄러지는 쪽으로 퍼 던지는 눈 */
  private fling(dt: number, tunnel: number): void {
    const { car, road, spot } = this.drive;
    const push = Math.abs(car.vy), amount = smoothstep(1, 4, push) * 3000 * (1 - tunnel) * (1 - road.at(spot.s).ice) * (this.preset.burst / 1200) * (this.isChase ? 0.5 : 1) * dt;
    if (!amount) return;
    const s = Math.sin(car.psi), c = Math.cos(car.psi), side = Math.sign(car.vy), right = side * (HALF_TRACK + 0.12);
    const x = car.x + s * CAR.front + c * right, z = car.z - c * CAR.front + s * right;
    this.spray.fling(x, this.drive.height(x, z), z, car.vx * s + car.vy * c, car.vy * s - car.vx * c, c * side, s * side, push, amount);
  }

  private grind(dt: number, speed: number): void {
    const { car, scrape: { force, fx, fy } } = this.drive;
    if (!force || speed < 3) return;
    const s = Math.sin(car.psi), c = Math.cos(car.psi), right = fy + Math.sign(fy) * 0.1;
    // 모서리만이 아니라 문짝까지 옆면이 함께 쓸려요.
    const count = 4, amount = (force * Math.min(speed, 25) * this.preset.burst * 0.026 * dt) / count;
    for (let i = 0; i < count; i++) {
      const ahead = fx * (1 - Math.random());
      this.burst.grind(car.x + s * ahead + c * right, this.suspension.y + 0.7, car.z - c * ahead + s * right, car.vx * s + car.vy * c, car.vy * s - car.vx * c, amount);
    }
  }

  private findTunnel(): Note | undefined {
    const { road, spot: { s } } = this.drive;
    return road.notes.find((n) => n.kind === 'tunnel' && n.end > s - 60 && n.s < s + 60);
  }

  private tunnelDepth(): number {
    const { s } = this.drive.spot, tunnel = this.findTunnel();
    return tunnel ? Math.min(s - tunnel.s, tunnel.end - s) : -60;
  }

  /** 가까운 터널의 두 문 가운데 더 가까운 쪽(snowfall.ts의 door) */
  private findDoor(): THREE.Vector3 {
    const { road, spot: { s } } = this.drive, tunnel = this.findTunnel();
    if (!tunnel) return new THREE.Vector3(0, 0, 1);
    const isEntry = s - tunnel.s < tunnel.end - s, { x, z, psi } = road.at(isEntry ? tunnel.s : tunnel.end), side = isEntry ? 1 : -1;
    const dx = Math.sin(psi) * side, dz = -Math.cos(psi) * side;
    return new THREE.Vector3(dx, dz, x * dx + z * dz);
  }

  private moveBody(dt: number, speed: number): void {
    const { car } = this.drive;
    const b = this.suspension;
    const s = Math.sin(car.psi), c = Math.cos(car.psi);
    const h = (f: number, r: number) => {
      const { road, spot } = this.drive, x = car.x + s * f + c * r, z = car.z - c * f + s * r, at = road.locate(x, z, spot.index), y = road.height(x, z, at), p = road.at(at.s);
      // 달리는 셈에는 터널의 연석이 없어서, 보이는 차만 올려 세워요. 안 그러면 바퀴가 묻혀요.
      return p.tunnel > 0.5 ? Math.max(y, lerp(y, p.y + CURB.top, clamp((Math.abs(at.lat) - CURB.from) / (CURB.to - CURB.from), 0, 1))) : y;
    };
    const fl = h(CAR.front, -HALF_TRACK), fr = h(CAR.front, HALF_TRACK), rl = h(-CAR.rear, -HALF_TRACK), rr = h(-CAR.rear, HALF_TRACK);
    const rough = this.shake * (clamp(speed / 26, 0, 1) * (0.35 + 1.5 * smoothstep(3.6, 5.2, Math.abs(this.drive.spot.lat)) + this.drive.gust * 1.4 + this.drive.scrape.force * 1.6) + Number(this.drive.isCranking) * 0.7);
    const bump = (seed: number) => noise1(this.now * 9 + speed * 0.01, seed) * rough;
    // 눈길의 잔 요철은 달린 거리를 따라와요. 그래서 빠를수록 잦아져요.
    const at = this.drive.spot.s, { ice, tunnel } = this.drive.road.at(at);
    const grain = this.shake * smoothstep(0.5, 22, speed) * (1 - 0.6 * Math.max(ice, tunnel));
    const grit = (length: number, seed: number) => noise1(at / length, seed) * grain;
    const rise = (fl + fr - rl - rr) / (2 * (CAR.front + CAR.rear));
    const target = {
      y: (fl + fr + rl + rr) / 4 + bump(1) * 0.012,
      pitch: Math.atan(rise) + clamp(car.ax, -8, 5) * 0.0042 + bump(2) * 0.004,
      roll: Math.atan2(fr + rr - fl - rl, 4 * HALF_TRACK) + clamp(car.ay, -8, 8) * 0.0075 + bump(3) * 0.007,
    };
    settle(b, target, rise, car.vx, dt);
    this.body.position.set(car.x, b.y + grit(1.7, 21) * 0.0021 + grit(5.3, 22) * 0.0035, car.z);
    this.body.rotation.set(b.pitch + grit(2.1, 23) * 0.0026, -car.psi, b.roll + grit(2.7, 24) * 0.0019);
    this.body.updateWorldMatrix(false, false);
  }

  private moveCamera(dt: number, speed: number): void {
    const { car, road, spot } = this.drive;
    const isCabin = this.view === 'cabin';
    const half = Math.atan(Math.tan((this.camera.fov * Math.PI) / 360) * this.camera.aspect);
    // 정상에 닿으면 길이 아니라 불 켜진 휴게소를 봐요. 급히 돌리면 어지러워서 천천히 돌려요.
    const isArrived = this.drive.outcome?.kind === 'finish' && !this.drive.practice;
    const gaze = (isArrived ? this.summit.findBearing(car) : undefined) ?? gazeAlong(road, car, spot.s, half);
    this.jolt *= Math.exp(-5 * dt);
    const { neck, body } = this, { right, ahead, up, steady } = neck, { rotation } = body;
    neck.face(gaze, this.glance, isArrived, dt);
    neck.update({ ax: car.ax, ay: car.ay, y: body.position.y, yaw: rotation.y, pitch: rotation.x, roll: rotation.z }, dt);
    const kick = this.jolt * this.shake, life = this.shake * (isCabin ? 1 : MOUNT), look = neck.gaze.at;
    this.post.aside = smoothstep(0.3, 0.9, Math.abs(neck.glance.x.at));
    // 숨 쉬는 만큼은 서 있을 때도 움직여요.
    const breath = Math.sin(this.now * 1.6) * life;
    const euler = (x: number, y: number, z: number) => new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z, 'YXZ'));
    // 쏠려서 숙이고 기우는 것은 차를 따라, 고개를 돌리는 것은 그 위에서 해요. 섞으면 옆을 볼 때 엉뚱한 쪽으로 기울어요.
    const lean = euler(noise1(this.now * 20, 7) * 0.03 * kick - neck.nod * life + breath * 0.0009, 0, noise1(this.now * 19, 8) * 0.04 * kick - this.suspension.roll * 0.4 + neck.tilt * life);
    const turn = lean.clone().multiply(euler(neck.glance.y.at, turnHead(neck.glance.x.at, look), -look * 0.05 * life));
    const local = new THREE.Vector3(noise1(this.now * 24, 5) * 0.03 * kick + right.at * life, noise1(this.now * 22, 6) * 0.03 * kick + up.at * life + breath * 0.0012, -ahead.at * life);
    if (isCabin) local.add(FACE.clone().applyQuaternion(turn)).sub(FACE);
    this.camera.position.copy(isCabin ? eyeAt(this.camera.aspect) : HOOD_EYE).add(local).applyMatrix4(body.matrixWorld);
    this.camera.quaternion.copy(body.quaternion).multiply(euler(steady.pitch, steady.yaw, steady.roll)).multiply(turn).multiply(euler(isCabin ? -0.1 : -0.06, 0, 0));
    this.sky.mesh.position.copy(this.camera.position);
    this.widen(speed, 7);
  }

  /** 차 뒤를 따라가요. */
  private trail(dt: number, speed: number): void {
    const { camera, neck, body } = this, kick = (this.jolt *= Math.exp(-5 * dt)) * this.shake, hum = clamp(speed / 40, 0, 1) * this.shake;
    neck.face(0, this.glance, false, dt);
    this.post.aside = 0;
    const { at, to } = this.chase.follow(this.drive, body.position.y, neck.glance.x.at, dt), sway = (seed: number, rate: number) => noise1(this.now * rate, seed) * (0.05 * kick + 0.012 * hum);
    camera.position.copy(at).add(new THREE.Vector3(sway(5, 24), sway(6, 22), sway(7, 20)));
    camera.up.set(0, 1, 0);
    camera.lookAt(to);
    this.sky.mesh.position.copy(camera.position);
    this.widen(speed, 13);
  }

  /** 빠를수록 조금 넓게 봐요. most는 가장 빠를 때 넓어지는 각(도)이에요. */
  private widen(speed: number, most: number): void {
    const wide = (this.sight + smoothstep(12, 36, speed) * most) * (Math.PI / 180);
    // 세로 화면에서는 옆으로 보이는 각을 먼저 정해요. 위아래로 정하면 너무 좁고, 옆으로 넓히면 앞유리가 화면의 3할도 안 돼요.
    const vertical = Math.max(wide, 2 * Math.atan(Math.tan(wide * 0.4445) / this.camera.aspect));
    this.camera.fov = (Math.min(vertical, 1.75) * 180) / Math.PI;
    this.camera.updateProjectionMatrix();
  }

  /** 메뉴에서는 차 밖에 서고, 출발하면 그 자리에서 moveCamera가 놓은 운전석까지 들어가요. */
  private moveStand(stand: Stand, dt: number): void {
    const { camera, body } = this;
    const { cut } = stand;
    stand.update(dt);
    if (stand.isOpening && stand.cut !== cut) this.post.isCut = true;
    // 차 뒤에서 달릴 사람은 차에 타지 않고 바로 뒤로 넘어가요.
    if (stand.isBoarding && this.view === 'chase') { this.stand = null; camera.clearViewOffset(); this.isOutside = this.post.isCut = true; this.chase.settle(); return this.trail(dt, 0); }
    if (stand.isOver) { this.stand = null; camera.clearViewOffset(); return; }
    if (this.isOutside !== stand.isOutside) { this.isOutside = stand.isOutside; this.post.isCut = true; }
    const inverse = body.matrixWorld.clone().invert(), away = body.quaternion.clone().invert();
    const seat: Pose = { at: camera.position.clone().applyMatrix4(inverse), turn: away.multiply(camera.quaternion), tan: Math.tan((camera.fov * Math.PI) / 360), shift: { x: 0, y: 0 } };
    const outside = stand.isOpening ? stand.show(camera.aspect) : stand.watch(this.room, camera.aspect), pose = stand.isBoarding ? stand.enter(outside, seat) : outside;
    camera.position.copy(pose.at).applyMatrix4(body.matrixWorld);
    camera.position.y = Math.max(camera.position.y, this.drive.height(camera.position.x, camera.position.z) + (stand.isOpening ? 0.35 : 0.7));
    camera.quaternion.copy(body.quaternion).multiply(pose.turn);
    this.sky.mesh.position.copy(camera.position);
    camera.fov = (Math.atan(pose.tan) * 360) / Math.PI;
    camera.setViewOffset(camera.aspect, 1, pose.shift.x * camera.aspect, pose.shift.y, camera.aspect, 1);
  }

  /** 길가의 사람이 들고 찍는 것처럼 차를 따라 고개를 돌려요. */
  private film(): void {
    const { shots, shot } = this.replay!, { camera, room } = this, { x, y, z } = shots[shot];
    const sway = (seed: number) => noise1(this.now * 0.9, seed) * 0.22 * this.shake, { psi } = this.drive.car;
    camera.position.set(x, y, z);
    camera.lookAt(this.body.position.x + Math.sin(psi) * LEAD + sway(41), this.body.position.y + 0.65 + sway(42), this.body.position.z - Math.cos(psi) * LEAD + sway(43));
    this.sky.mesh.position.copy(camera.position);
    camera.fov = (Math.atan(fitLens(camera.position.distanceTo(this.body.position), room, camera.aspect)) * 360) / Math.PI;
    // 차가 화면 한가운데가 아니라 빈자리의 한가운데에 오게 화면을 밀어요.
    camera.setViewOffset(camera.aspect, 1, (0.5 - room.x - room.w / 2) * camera.aspect, 0.5 - room.y - room.h / 2, camera.aspect, 1);
  }

  private pose({ at, to, tan }: Pick<Portrait, 'at' | 'to' | 'tan'>): void {
    const { camera } = this;
    camera.position.copy(at);
    camera.lookAt(to);
    this.sky.mesh.position.copy(at);
    camera.fov = (Math.atan(tan) * 360) / Math.PI;
    camera.updateProjectionMatrix();
  }

  /** 밖에서 본 내 차에 비칠 둘레를 찍어요. 장면이 바뀌면 여섯 쪽을 다, 그 뒤로는 한 쪽씩이에요. */
  private renderSurround(): void {
    // 비춘 그림을 칠에 쓰는 차는 그 그림을 찍을 때 함께 있으면 안 돼요.
    const hidden = [this.own.group, this.own.litter.group, this.twins, this.snowfall.mesh, this.burst.mesh, this.spray.mesh, this.friends.tags].filter(({ visible }) => visible);
    for (const each of hidden) each.visible = false;
    const { x, y, z } = this.body.position;
    this.surround.render(this.renderer, this.scene, new THREE.Vector3(x, y + 0.9, z), this.post.isCut);
    for (const each of hidden) each.visible = true;
  }

  private renderRear(): void {
    this.cabin.group.visible = this.snowfall.mesh.visible = this.rival.beam.visible = this.friends.tags.visible = false;
    this.tail.visible = true;
    this.renderer.setRenderTarget(this.rearTarget);
    this.renderer.render(this.scene, this.rearCamera);
    this.renderer.setRenderTarget(null);
    this.cabin.group.visible = this.snowfall.mesh.visible = this.rival.beam.visible = this.friends.tags.visible = true;
    this.tail.visible = false;
    this.renderer.shadowMap.needsUpdate = false;
  }
}

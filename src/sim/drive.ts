import { CAR, clutchSlip, createCar, hit, stepCar, type Assist, type Car, type Controls, type Wheels } from './car.ts';
import { addDent, addRub, crushOf, fitnessOf, INTACT, type Damage, type DamageMode, type Fitness } from './damage.ts';
import { CELL, Forest } from './forest.ts';
import { findExcess, type Corner, type Entry } from './notes.ts';
import { clamp, lerp, smoothstep } from './random.ts';
import { LAMP_GAP, lampSide, POLE_LAT, POST_GAP, POST_LAT, RAIL_LAT, railAt, Road, START, STEP, TUNNEL_WALL, YARD, type Sample, type Spot } from './road.ts';
import { STOP, STOP_POSTS, stopAt, type StopKind } from './stops.ts';
import { addMark, TRACE_STEP } from './trace.ts';

export const SPRINT = 3000;
export const SPLIT = 500;
/** free는 시간도 눈보라도 없이 달리는 모드예요. 사고가 나도 판이 끝나지 않고 recover로 이어 가요. */
export type Mode = 'sprint' | 'endless' | 'free';
export type Cause = StopKind | 'tree' | 'lamp' | 'rail' | 'wall' | 'lost' | 'storm';
type Outcome = { kind: 'finish' } | { kind: 'crash'; cause: Cause };
/** 부딪힌 자리(x, z)와 차가 밀려나는 쪽(nx, nz). post는 길가의 반사 봉이라 밟고 지나가며 소리만 나요. crush는 차체가 눌린 정도(0..1), isFatal은 이 충돌로 판이 끝났는지예요. */
export interface Impact { what: StopKind | 'rail' | 'wall' | 'tree' | 'lamp' | 'post'; speed: number; x: number; z: number; nx: number; nz: number; crush: number; isFatal: boolean }

export interface Catch { length: number; time: number }

/** 이보다 빠르게(m/s) 들이받으면 끝나요. 더 봐주면 브레이크 없이 난간에 비비며 달리는 쪽이 빨라져요. */
const CRASH_SPEED = 32 / 3.6;
/** 물리가 가는 한 걸음(초). 화면이 몇 번 그려지든 늘 같아서, 같은 때에 같은 조작을 하면 같은 길을 가요. */
export const TICK = 1 / 240;
/** 이보다 크게 벌어지면 드리프트로 쳐요(rad). */
const SLIDE_FROM = 0.17;
/**
 * "무한 주행"에서 뒤따라오는 눈보라. speed(m/s)로 와서 1 km마다 gain(m/s)씩 빨라져요.
 * 출발할 때는 lead(m) 뒤에 있고, settle(m)을 달리는 동안 다가와서 그 뒤로는 wave(m)마다 far와 near 사이를 오가요.
 * 잘 달려도 far보다 멀리 떼어 놓을 수는 없어요. 멀리 두면 몇 분 동안 쫓기는 줄도 모르고 달리다 갑자기 끝나요.
 */
const CHASE = { lead: 250, near: 90, far: 210, wave: 1000, settle: 1200, speed: 10.5, gain: 0.8 } as const;

/** 시동을 거는 데 걸리는 시간(초), 그동안의 회전수, 걸리는 순간 더 치솟는 회전수, 가라앉는 시간(초) */
const CRANK = { time: 1, rpm: 220, flare: 1300, settle: 0.45 } as const;

/** 신호를 기다리며 헛밟을 때: 치솟는 회전수와 오르내리는 빠르기(1/s). 끝까지 밟고 있으면 출발용 제한에 걸려 flutter(rpm)만큼 떨려요. */
const REV = { rpm: 3300, up: 7, down: 3.2, flutter: 260 } as const;

/** 거기까지 달렸을 때 눈보라를 가장 멀리 떼어 놓을 수 있는 거리(m) */
function longestLead(distance: number): number {
  const swell = lerp(CHASE.near, CHASE.far, 0.5 + 0.5 * Math.cos((distance / CHASE.wave) * 2 * Math.PI));
  return lerp(CHASE.lead, swell, smoothstep(0, CHASE.settle, distance));
}

/** 코드 하나가 정하는 길과 숲. 같은 길을 다시 달리면 주행과 화면이 이 객체를 함께 써요. */
export class Course {
  readonly code: number;
  readonly road: Road;
  readonly forest: Forest;
  constructor(code: number) {
    this.code = code;
    this.road = new Road(code);
    this.road.extend(500, -300);
    this.forest = new Forest(this.road);
  }
}

/** 차가 보는 쪽에서 미끄러져 가는 쪽이 벌어진 각(rad, 오른쪽이 +) */
const driftOf = (car: Car) => (car.vx > 3 ? Math.atan2(car.vy, car.vx) : 0);

/** 가는 쪽에서 볼 때, 길의 s에서 lat만큼 비킨 자리가 벌어진 각(rad, 오른쪽이 +) */
function bearing(road: Road, car: Car, s: number, lat = 0): number {
  const p = road.at(s);
  const off = Math.atan2(p.x + Math.cos(p.psi) * lat - car.x, -(p.z + Math.sin(p.psi) * lat - car.z)) - car.psi - driftOf(car);
  return Math.atan2(Math.sin(off), Math.cos(off));
}

/** 길 가운데에서 lat만큼 비켜 따라가려면 핸들을 얼마나 꺾을지 -1..1. */
export function steerAlong(road: Road, car: Car, s: number, lat = 0): number {
  const speed = Math.hypot(car.vx, car.vy);
  const aim = bearing(road, car, s + 5 + speed * 0.55, lat);
  // 진행 방향이 길과 나란해져도 차체는 더 도니 미리 맞대요.
  return clamp(aim * 3.6 + driftOf(car) * 1.2, -1, 1);
}

/**
 * 운전자가 고개를 돌리는 각(rad, 오른쪽이 +). 미끄러질 때는 차 앞이 아니라 가는 쪽을 보고, 1초 뒤에 지날 길 쪽으로 절반 넘게 더 돌려요.
 * 가는 쪽만 보면 급한 굽이에서 갈 길이 세로로 든 휴대폰의 화면 밖으로 나가요. 다 돌리면 차가 어디를 보는지 알 수 없어요.
 * 옆이 많이 보일수록 고개를 덜 돌려요. 고개가 다 따라가면 차가 도는 것이 느껴지지 않아요. half는 화면 가운데에서 옆 끝까지의 각(rad)이에요.
 */
export function gazeAlong(road: Road, car: Car, s: number, half: number): number {
  const ahead = clamp(bearing(road, car, s + 4 + car.vx), -0.6, 0.6) * smoothstep(3, 8, car.vx);
  const narrow = clamp(driftOf(car) * 0.8 + car.steer * 0.15 + ahead * 0.6, -0.6, 0.6), wide = clamp(driftOf(car) * 0.4 + ahead * 0.28, -0.36, 0.36);
  return lerp(narrow, wide, clamp((half - 0.56) / 0.22, -0.6, 1));
}

/** 둘러보는 각(glance, 왼쪽이 +)과 저절로 길을 보는 각(gaze, 오른쪽이 +)을 합쳐요. 그냥 더하면 미끄러지며 옆을 볼 때 고개가 등 뒤까지 돌아요. */
export const turnHead = (glance: number, gaze: number) => glance - gaze * (1 - Math.min(1, Math.abs(glance)));

/** 길의 s에서 제 차로에 바르게 선 차 */
function createCarOn(road: Road, s: number, lat = 1.1): Car {
  const p = road.at(s);
  return createCar(p.x + Math.cos(p.psi) * lat, p.z + Math.sin(p.psi) * lat, p.psi);
}


/**
 * 눈이 차를 붙잡는 세기(1/s). 길 가운데에서 from(m)까지는 still(m/s²)과 1 m/s마다 rush를 받아요.
 * 나무가 가까운 to(m)부터는 속도의 deep배로 붙잡되 most(m/s², 중력보다 조금 센 만큼)를 넘지 않아요. 넘으면 눈이 아니라 벽이에요.
 * 나무에 닿지 않게 하는 일은 앞을 막는 대신 옆으로 밀려나는 것을 aside(m/s²)만큼 더 받아서 해요. 28까지 받으면 벽에 기대어 박으며 가는 쪽이 이기는 길이 두 배가 돼요.
 */
const PLOUGH = { deep: 1.5, most: 12, still: 3, rush: 0.08, from: 4.8, to: 6.6, aside: 16 } as const;

/**
 * 길가 눈둑: 차 뒤가 길 가운데에서 from(m)을 넘으면 닿기 시작해 to에서 꽉 차요. 밖으로 밀리는 빠르기의 stiff배로, 많아야 most(m/s²)까지 되밀어요.
 * hold(m/s)보다 세게 박으면 눈이 무너져 받쳐 주지 못해요. 뒤가 slip(rad)보다 크게 흐를 때만 받아요. 그냥 밀려난 차까지 받으면 브레이크를 안 밟는 게 이득이에요.
 * scrape는 되미는 만큼 앞으로 가는 힘을 잃는 몫이에요. 기대는 것이 곧게 도는 것보다 싸면 벽을 타게 돼요.
 */
const BANK = { from: 3.9, to: 4.9, stiff: 4, most: 5, scrape: 1.6, slip: 0.35, hold: 2.5 } as const;

/**
 * 난간과 터널 벽에 차 옆을 대고 달릴 때. 닿아 있는 동안 빠르기의 slow(1/s)배로 느려져요. 빠를수록 많이 잃어야 기대어 도는 것이 브레이크보다 싸지 않고, 느릴 때는 놓아줘서 갇히지 않아요.
 * 철판은 튕기며 닿았다 떨어졌다 해서, 떨어진 뒤에도 fade(초)에 걸쳐 놓아줘요.
 */
const SCRAPE = { slow: 0.3, fade: 0.1 } as const;

/**
 * 운전 보조는 굽이에 너무 빨리 다가갈 때 대신 줄여요. 표지가 빨개지기 lift(m/s) 전부터 가속을 빼고, 빨개진 뒤에는 넘친 빠르기가 full(m/s)까지 느는 동안 brake까지 밟아요.
 * "보통"은 어느 굽이든 least(g)까지는 그냥 두고, 넘으면 살짝만 거들어요. 표지대로 줄이면 완만한 굽이마다 차가 안 나가고, 안 거들면 늘 밟고 달리는 사람은 300 m를 못 가요.
 * 한 번에 다 떼고 밟으면 브레이크등이 1분에 70번 깜빡여요. 이보다 일찍 줄이면 느려지기만 하고 완주는 그대로예요.
 */
const EASE = { lift: 0.5, full: 1.5, normal: { least: 0.55, brake: 0.3 }, high: { least: 0, brake: 0.6 } } as const;

/** 징 박은 타이어가 다져진 눈을 무는 마찰. 일반 징 타이어로 잰 값은 0.38~0.51이고, 징이 더 긴 랠리 타이어라 그보다 조금 높게 잡아요. */
const PACKED = 0.6;

/** 기어갈 때 빙판을 무는 힘. 달릴 때는 0.3이에요. */
const ICE_CRAWL = 0.5;

/** 눈길에서 브레이크를 끝까지 밟았을 때 줄어드는 빠르기(m/s²) */
const HARD = 6;

/** 여럿이 출발할 때 두 줄로 서는 간격(m)과 길 가운데에서 비킨 거리(m), 정상 휴게소에 닿아 줄지어 서는 간격(m) */
const GRID = { long: 8, lat: 1.7, park: 6 } as const;

/** 길 밖 눈에 파묻혀 이만큼(초) 서 있으면 혼자서는 못 나와요. 재 본 일곱 번 가운데 네 번은 앞뒤로 빼 봐도 25초 안에 못 나왔어요. */
const SUNK = 4;
/** 길 밖에서 이만큼(초) 헤매면 기어가고 있어도 길을 벗어난 거예요. 돌아올 수 있는 차는 대개 7초 안에 돌아오고, 바위에 걸려 헛도는 차는 몇 분을 있어도 못 나와요. */
const ASTRAY = 12;

/** 굽이를 연습할 때 굽이보다 이만큼(m) 앞에서 출발해, 이만큼(m) 지나서도 길 위에 있으면 돈 거예요. 앞이 짧으면 사고 난 속도까지 못 올려서 연습이 안 돼요. */
const PRACTICE = { runup: 180, after: 20 } as const;

/** "정상까지"에서 사고가 난 뒤 이어 달리면 더하는 시간(초). 더하지 않으면 브레이크를 안 밟고 박으며 달려도 서툴게나마 조심해서 달린 것과 시간이 같아요. */
export const PENALTY = 10;

/** 여럿이 출발할 때 앞에서부터 slot번째 자리 */
export const gridSpot = (slot: number) => ({ s: -GRID.long * Math.floor(slot / 2), lat: slot % 2 ? -GRID.lat : GRID.lat });

const SMOOTH = { force: 0, fx: 0, fy: 0 } as const;

/** 바퀴 넷의 자리: 차 가운데에서 앞으로, 오른쪽으로(m). stepCar가 보는 차례예요. */
const WHEELS = [[CAR.front, -CAR.track], [CAR.front, CAR.track], [-CAR.rear, -CAR.track], [-CAR.rear, CAR.track]] as const;
const eachWheel = (of: (ahead: number, right: number) => number) => WHEELS.map(([ahead, right]) => of(ahead, right)) as unknown as Wheels;

/** 한 번의 주행: 길, 숲, 차, 기록. 화면과 소리는 이걸 읽기만 해요. */
export class Drive {
  readonly mode: Mode;
  readonly course: Course;
  /** 연습하는 굽이. 그 굽이만 돌면 끝나요. */
  readonly practice: Corner | null;
  readonly car: Car;
  assist: Assist = 'normal';
  /** 발로 직접 밟은 브레이크 0..1. 차가 대신 밟은 것은 빼요. */
  pressed = 0;
  damageMode: DamageMode = 'looks';
  /** 이 판에서 망가진 정도. 이어 달려도 남아요. */
  damage: Damage = INTACT;
  spot: Spot;
  /** 처음 페달을 밟은 때부터 잰 시간(초) */
  time = 0;
  started = false;
  outcome: Outcome | null = null;
  readonly splits: number[] = [];
  /** "정상까지"를 달린 자취. 최고 기록이면 다음 판에 함께 달려요. */
  readonly trace: number[] = [];
  topSpeed = 0;
  /** "정상까지"에서 사고 뒤에 이어 달린 횟수 */
  rescues = 0;
  /** 이어 달리며 더한 시간(초) */
  fined = 0;
  /** 이어지고 있는 드리프트로 나아간 길(m). 굽이 사이에서 잠깐 펴지는 틈은 이어진 것으로 쳐요. */
  slide = 0;
  /** 부딪히거나 돌아 버리지 않고 끝까지 잡은 드리프트: 마지막 것과 그때의 시간, 가장 긴 것 */
  caught: Catch | null = null;
  /** 부딪히거나 돌아 버려 마지막으로 놓친 드리프트 */
  lost: Catch | null = null;
  longestSlide = 0;
  /** 마지막으로 들어선 굽이 */
  entry: Entry | null = null;
  /** 아직 닿지 않은 첫 노트의 차례 */
  private ahead = 0;
  private straight = 0;
  /** 이어지고 있는 드리프트가 시작된 자리(길을 따라 잰 m) */
  private slideFrom = 0;
  /** 뒤따라오는 눈보라의 자리(길을 따라 잰 m) */
  private front = -CHASE.lead;
  /** 눈둑에 뒤를 기댄 정도 0..1. 오른쪽 뒤가 닿으면 +, 왼쪽 뒤면 - */
  lean = 0;
  /** 난간이나 벽을 긁는 세기 0..1과, 닿은 모서리(앞 fx, 오른쪽 fy) */
  scrape: { readonly force: number; readonly fx: number; readonly fy: number } = SMOOTH;
  /** 간 거리(m): 가장 멀리 간 자리. 뒤로 물러나도 줄지 않고, 끝난 뒤에 미끄러져 간 것은 넣지 않아요. */
  distance = 0;
  /** 길 밖에 나와 있은 시간과, 거기서 멈춰 서 있은 시간(초) */
  private astray = 0;
  private sunk = 0;
  /** 마지막으로 밟은 봉. 지나가는 동안 한 번만 세려고요. */
  private trodden = '';
  /** 출발 신호까지 남은 시간(초). 0이면 기다리는 신호가 없고, 처음 밟을 때 출발해요. */
  wait = 0;
  /** 신호를 기다리며 헛밟은 페달과, 그래서 치솟은 정도 0..1 */
  private pedal = 0;
  private revs = 0;
  /** 시동이 걸리기까지 남은 시간(초)과, 막 걸린 엔진이 치솟은 정도 1..0 */
  private crank = 0;
  private flare = 0;
  /** 아직 한 걸음이 안 되는 남은 시간(초)과, 그만큼 앞질러 그리기 전의 진짜 자리 */
  private rest = 0;
  private real: Pick<Car, 'x' | 'z' | 'psi'> | null = null;
  /** 이번 step에서 생긴 충돌 */
  readonly impacts: Impact[] = [];

  /** 여럿이 달릴 때 앞에서부터 몇 번째로 서는지. 혼자면 0이에요. */
  readonly slot: number;

  constructor(mode: Mode, course: Course, from = 0, practice: Corner | null = null, slot = 0, lat?: number) {
    this.mode = mode;
    this.course = course;
    this.practice = practice;
    this.slot = slot;
    this.car = createCarOn(this.road, from, lat);
    this.spot = this.road.locate(this.car.x, this.car.z, (from - START) / STEP);
    this.distance = Math.max(0, this.spot.s);
  }

  /** 기록과 상관없이 그 굽이 앞에서 출발해 그 굽이만 돌아요. */
  static practise(course: Course, corner: Corner): Drive { return new Drive('free', course, Math.max(0, corner.s - PRACTICE.runup), corner); }

  /** 여럿이 두 줄로 서서 "정상까지"를 출발해요. 앞에서부터 slot번째 자리예요. */
  static lineUp(course: Course, slot: number): Drive { const { s, lat } = gridSpot(slot); return new Drive('sprint', course, s, null, slot, lat); }

  get road(): Road { return this.course.road; }
  /** 기록으로 남길 수 있는 판인지. 친구와 달리다 벌점 없이 이어 간 판은 혼자 달릴 때보다 덜 잃어서 견줄 수 없어요. */
  get isRanked(): boolean { return this.fined === this.rescues * PENALTY; }
  /** 이 판에서 달리는 길의 끝(m) */
  get end(): number { return this.mode === 'sprint' ? SPRINT : Infinity; }
  /** 추운 밤에 시동을 걸어요. 그동안에도 밟으면 바로 걸려서, 늦게 출발하지 않아요. */
  ignite(): void { this.crank = CRANK.time; }
  get isCranking(): boolean { return this.crank > 0; }
  /** 랠리처럼 신호를 기다려요. 그동안 차는 서 있고 밟으면 엔진만 돌아요. 신호가 떨어지면 밟지 않아도 시계가 가요. */
  hold(seconds: number): void { this.wait = seconds; }
  /** 계기판과 소리에 쓰는 회전수. 시동은 서 있는 차의 모습과 소리만 바꾸고, 달리는 힘은 car.rpm을 그대로 써요. */
  get rpm(): number { return this.isCranking ? CRANK.rpm : this.car.rpm + clutchSlip(this.car) + this.flare * CRANK.flare + this.revs * (REV.rpm - (this.revs > 0.9 ? REV.flutter * (0.5 + 0.5 * Math.sin(this.wait * 80)) : 0)); }
  /** 엔진에 실린 힘 0..1. 막 걸린 엔진은 밟지 않아도 한 번 "부릉" 하고 치솟아요. */
  get load(): number { return Math.max(this.car.throttle * (this.car.shift > 0 ? 0.15 : 1), this.flare, this.pedal); }
  /** 눈보라에 따라잡혀 덮였는지 */
  get isBuried(): boolean { return this.outcome?.kind === 'crash' && this.outcome.cause === 'storm'; }
  get speed(): number { return Math.hypot(this.car.vx, this.car.vy); }
  /** 가는 쪽과 차가 보는 쪽이 벌어진 각(rad). 아주 느릴 때는 0 */
  get slideAngle(): number { return this.car.vx > 4 ? Math.abs(Math.atan2(this.car.vy, this.car.vx)) : 0; }
  /** 드리프트라고 부를 만큼 벌어졌는지. 굽이 사이에서 잠깐 펴진 동안에는 slide가 남아 있어도 아니에요. */
  get isSliding(): boolean { return this.slideAngle > SLIDE_FROM; }
  /** 길 밖 눈밭에 나갔는지. 정상 휴게소의 마당은 길이에요. */
  get isOff(): boolean { const { s, lat } = this.spot; return Math.abs(lat) > RAIL_LAT && this.road.inYard(s, lat) < 0.5; }
  /** 망가져서 줄어든 달리는 힘. 겉만 망가지는 설정이면 늘 멀쩡해요. */
  get fitness(): Fitness | undefined { return this.damageMode === 'full' && this.damage.dents.length ? fitnessOf(this.damage) : undefined; }
  /** 뒤따라오는 눈보라까지 남은 거리(m) */
  get lead(): number { return this.spot.s - this.front; }
  /** 뒤따라오는 눈보라가 얼마나 다가왔는지 0..1 */
  get chase(): number { return this.mode === 'endless' ? smoothstep(160, 0, this.lead) : 0; }
  /** 바로 뒤까지 온 눈보라가 차를 앞지르며 부는 세기 0..1 */
  get gust(): number { return this.mode === 'endless' ? smoothstep(75, 5, this.lead) : 0; }
  /** 갈수록 거세지는 눈보라 0..1 */
  get storm(): number { return this.mode === 'endless' ? smoothstep(800, 6500, this.distance) : 0.12; }

  /** elapsed(초)만큼 보내요. 물리는 TICK씩만 가고, 모자란 나머지는 다음으로 넘겨요. */
  step(input: Controls, elapsed: number): void {
    this.impacts.length = 0;
    if (this.real) Object.assign(this.car, this.real);
    this.rest += elapsed;
    const count = Math.floor(this.rest / TICK + 1e-6);
    this.rest = Math.max(0, this.rest - count * TICK);
    if (!this.outcome) {
      if (!this.wait && !this.started && (input.throttle >= 0.05 || input.brake >= 0.05)) this.started = true;
      this.revs += (this.pedal - this.revs) * (1 - Math.exp(-elapsed * (this.pedal > this.revs ? REV.up : REV.down)));
      this.warm(elapsed);
    }
    this.road.extend(this.spot.s + 480, this.car.z - 300);
    for (let i = 0; i < count; i++) {
      if (this.outcome) this.wind(this.outcome);
      else this.advance(this.wait ? this.ready(input) : input);
    }
    this.topSpeed = Math.max(this.topSpeed, this.speed);
    this.foresee(this.rest);
  }

  /** 남은 시간만큼 차가 더 갔을 자리를 보여 줘요. 안 그러면 화면과 걸음의 박자가 어긋나 길이 떨려 보여요. 셈은 다음 step에서 진짜 자리부터 이어져요. */
  private foresee(rest: number): void {
    const { car } = this, s = Math.sin(car.psi), c = Math.cos(car.psi);
    this.real = rest > 1e-5 ? { x: car.x, z: car.z, psi: car.psi } : null;
    if (!this.real) return;
    car.x += (car.vx * s + car.vy * c) * rest;
    car.z += (car.vy * s - car.vx * c) * rest;
    car.psi += car.r * rest;
  }

  /** 신호를 기다리는 한 걸음. 페달은 엔진만 돌리고 차에는 닿지 않아요. */
  private ready(input: Controls): Controls {
    this.wait = Math.max(0, this.wait - TICK);
    this.pedal = this.wait && !this.isCranking ? input.throttle : 0;
    if (!this.wait) { this.started = true; return input; }
    return { ...input, throttle: 0, brake: 0, handbrake: 0 };
  }

  private warm(elapsed: number): void {
    this.flare *= Math.exp(-elapsed / CRANK.settle);
    if (!this.isCranking) return;
    this.crank = this.started ? 0 : Math.max(0, this.crank - elapsed);
    if (!this.isCranking) this.flare = 1;
  }

  /** 지금 모습만 베낀 주행. 이 차가 더 움직여도 그대로예요. 길과 셈은 함께 써요. */
  copy(): Drive {
    const { front, distance, lean, scrape, damage, time, started, outcome, crank, flare, wait, pedal, revs } = this;
    return Object.assign(Object.create(this) as Drive, { rest: 0, real: null, car: { ...this.car }, spot: { ...this.spot }, front, distance, lean, scrape, damage, time, started, outcome, crank, flare, wait, pedal, revs });
  }

  height(x: number, z: number): number {
    return this.road.height(x, z, this.road.locate(x, z, this.spot.index));
  }

  /** 끝난 뒤의 한 걸음: 도착했거나 눈보라에 덮였으면 길을 따라 세우고, 사고면 그 자리에서 시동이 꺼져요. */
  private wind(outcome: Outcome): void {
    const { car } = this;
    if (outcome.kind === 'crash' && !this.isBuried) {
      const calm = Math.exp(-9 * TICK);
      car.vx *= calm; car.vy *= calm; car.r *= calm; car.slipRear *= calm; car.slipFront *= calm;
      car.ax = car.ay = car.throttle = car.brake = car.rollFront = car.rollRear = 0;
      car.rpm *= Math.exp(-4.5 * TICK);
      return;
    }
    const { yard } = this.road;
    // 정상 휴게소가 옆으로 비스듬히 보이는 자리에 서게 밟아요. 너무 빨리 들어왔으면 힘껏 밟고 조금 지나쳐서 서요.
    const goal = outcome.kind === 'finish' && !this.practice && yard ? (yard.from + yard.to) / 2 - 9 + this.slot * GRID.park : Infinity;
    const press = goal === Infinity ? 0.45 : clamp(car.vx ** 2 / (2 * Math.max(1, goal - this.spot.s)) / HARD, 0.15, 0.8);
    // 거의 섰을 때 세게 밟고 있으면 후진 기어가 들어가요.
    const brake = car.vx > 0.6 ? press : car.vx > 0.3 ? 0.1 : 0;
    this.move({ steer: steerAlong(this.road, car, this.spot.s, 1.1), throttle: 0, brake });
    this.collide();
    this.grind();
  }

  /** 차가 그 자리에 있는 동안 시계만 seconds만큼 보내요. 자취에도 서 있던 것으로 남아요. */
  pass(seconds: number): void {
    this.time += seconds;
    while (this.time >= (this.trace.length / 3) * TRACE_STEP) addMark(this.trace, this.road, this.spot, this.car.psi);
  }

  /** 온 거리는 그대로 두고, 차를 지금 자리의 길 위에 다시 세워요. "정상까지"에서는 시간을 penalty(초)만큼 더해요. */
  recover(penalty = PENALTY): void {
    if (this.mode === 'sprint') {
      this.rescues++;
      this.fined += penalty;
      this.pass(penalty);
    }
    Object.assign(this.car, createCarOn(this.road, Math.max(0, this.spot.s)));
    this.spot = this.road.locate(this.car.x, this.car.z, this.spot.index);
    this.outcome = this.entry = this.caught = this.lost = null;
    this.slide = this.straight = this.astray = this.sunk = this.rest = 0;
    this.real = null;
    this.scrape = SMOOTH;
    this.started = false;
  }

  /** 굽이에 너무 빨리 다가가면 대신 줄인 페달. 직접 더 세게 밟은 브레이크는 그대로 둬요. */
  private calm(input: Controls): Controls {
    if (this.assist === 'off' || !this.started) return input;
    const { least, brake } = EASE[this.assist], excess = findExcess(this.road, this.spot.s, this.speed, this.end, least);
    return { ...input, throttle: input.throttle * clamp(-excess / EASE.lift, 0, 1), brake: Math.max(input.brake, brake * clamp(excess / EASE.full, 0, 1)) };
  }

  private advance(input: Controls): void {
    const { car, road } = this;
    const from = this.spot.s;
    this.pressed = input.brake;
    this.move(this.calm(input));
    if (this.started) this.time += TICK;
    if (this.started && this.mode === 'sprint' && this.time >= (this.trace.length / 3) * TRACE_STEP) addMark(this.trace, road, this.spot, car.psi);
    if (this.started && this.mode === 'endless') this.front = Math.max(this.front + (CHASE.speed + CHASE.gain * Math.max(0, this.front / 1000)) * TICK, this.spot.s - longestLead(this.distance));
    for (let note = road.notes[this.ahead]; note && note.s <= this.spot.s; note = road.notes[++this.ahead]) {
      // 연습에서는 바로 이어지는 굽이에 들어서도, 연습한 굽이에 들어간 빠르기를 남겨요.
      if (note.kind === 'corner' && (!this.practice || this.entry?.corner !== this.practice)) this.entry = { corner: note, speed: this.speed };
    }
    this.collide();
    this.grind();
    this.astray = this.started && this.isOff ? this.astray + TICK : 0;
    this.sunk = this.astray && this.speed < 0.8 ? this.sunk + TICK : 0;
    // 화면이 바뀔 때 재면 느린 휴대폰의 구간 기록이 한 장만큼 늦어요.
    this.distance = Math.max(this.distance, this.spot.s);
    this.judge(from);
    this.trackSlide();
  }

  private trackSlide(): void {
    // 출발선 뒤로 물러났다가 흐른 것은 길을 나아간 것이 아니에요.
    // 난간을 긁으며 미끄러지는 것은 드리프트가 아니라 기대어 가는 거예요.
    const isLost = this.spot.s < 0 || this.car.vx < 4 || this.scrape.force > 0.5 || Math.abs(this.spot.lat) > RAIL_LAT || this.outcome?.kind === 'crash' || this.impacts.some((impact) => impact.what !== 'post');
    if (isLost) {
      if (this.slide) this.lost = { length: this.slide, time: this.time };
      this.slide = 0;
      return;
    }
    if (this.isSliding) {
      if (!this.slide) this.slideFrom = this.spot.s;
      this.slide = Math.max(this.slide, this.spot.s - this.slideFrom, 0.01);
      this.straight = 0;
    } else if (this.slide && ((this.straight += TICK) > 0.4 || this.outcome)) {
      // 화면이 바뀔 때가 아니라 여기서 정해야 느린 휴대폰과 빠른 PC의 기록이 같아요.
      this.caught = { length: this.slide, time: this.time };
      this.longestSlide = Math.max(this.longestSlide, this.slide);
      this.slide = 0;
    }
  }

  /** 땅의 모양과 눈에 맞춰 차를 한 걸음 움직여요. */
  private move(input: Controls): void {
    const { car, road } = this, { s: at, lat } = this.spot;
    const p = road.at(at);
    const s = Math.sin(car.psi), c = Math.cos(car.psi);
    const rise = (dx: number, dz: number) =>
      (this.height(car.x + dx, car.z + dz) - this.height(car.x - dx, car.z - dz)) / (2 * Math.hypot(dx, dz));
    const grade = (at: number) => (road.at(at + 3).y - road.at(at - 3).y) / 6;
    const crest = (grade(at + 4) - grade(at - 4)) / 8;
    // "무한 주행"에서는 새로 쌓이는 눈이 길을 점점 미끄럽게 해요.
    const fresh = this.mode === 'endless' ? this.storm * 0.07 : 0;
    const packed = lerp(PACKED - fresh, 0.86, p.tunnel);
    // 징은 천천히 구를 때 얼음을 더 잘 물어요. 안 그러면 사고 뒤에 오르막 빙판에서 다시 설 때 6초를 헛돌아요. 갓길 비탈의 눈도 느릴 때는 파고들어 기어올라요.
    const crawl = 1 - smoothstep(2, 6, this.speed), icy = lerp(0.3, ICE_CRAWL, crawl);
    /** 길 가운데에서 a(m) 떨어진 자리의 눈 깊이 0..1 */
    const deepAt = (a: number) => smoothstep(3.5, 5, a) * (1 - p.tunnel);
    const edge = Math.min(PLOUGH.deep, PLOUGH.rush + PLOUGH.still / Math.max(1, this.speed)), buried = Math.min(PLOUGH.deep, PLOUGH.most / Math.max(1, this.speed));
    const angle = car.psi - p.psi, along = Math.cos(angle), across = Math.sin(angle);
    // 바퀴마다 제가 밟은 눈을 느껴요. 한쪽만 깊은 눈에 빠지면 그쪽으로 쏠려요.
    const out = (ahead: number, right: number) => Math.abs(lat + ahead * across + right * along);
    const mu = eachWheel((ahead, right) => {
      const deep = deepAt(out(ahead, right)), ice = p.ice && road.at(at + ahead * along - right * across).ice;
      return lerp(lerp(packed, icy, ice) * lerp(1, 0.72, deep), 1.1, deep * crawl);
    });
    const drag = eachWheel((ahead, right) => {
      const a = out(ahead, right), deep = deepAt(a);
      return deep * (lerp(edge, buried, smoothstep(PLOUGH.from, PLOUGH.to, a)) - crawl * 0.75);
    });
    stepCar(car, input, {
      mu, drag, riseAhead: rise(s * 1.3, -c * 1.3), riseRight: rise(c * 0.75, s * 0.75),
      load: clamp(1 + (crest * car.vx * car.vx) / 9.81, 0.55, 1.35),
    }, this.assist, TICK, this.fitness);
    const deep = deepAt(Math.abs(lat));
    if (deep && crawl < 1) {
      // 눈둑은 바깥으로 미끄러질수록 세게 받아요. 돌아올 때 미는 힘은 눈의 저항보다 작게 둬요.
      const side = Math.sign(lat), ahead = side * across, right = side * along;
      const going = car.vx * ahead + car.vy * right;
      const push = deep * (1 - crawl) * (clamp(16 * going + Math.min(14, this.speed), 0, 8) + smoothstep(PLOUGH.from, PLOUGH.to, Math.abs(lat)) * PLOUGH.aside * clamp(going, 0, 1)) * TICK;
      car.vx -= push * ahead;
      car.vy -= push * right;
    }
    this.leanOn(1 - deep);
    this.spot = road.locate(car.x, car.z, this.spot.index);
  }

  /** 미끄러지는 뒤가 눈둑에 닿으면 눈이 받아 줘요. share는 차 가운데가 아직 길에 남은 몫이에요. 가운데까지 빠지면 위의 깊은 눈이 붙잡아요. */
  private leanOn(share: number): void {
    const { car, road } = this;
    const s = Math.sin(car.psi), c = Math.cos(car.psi), fx = -CAR.halfLength;
    let deep = 0, fy = 0;
    for (const right of [CAR.halfWidth, -CAR.halfWidth]) {
      const { lat } = road.locate(car.x + s * fx + c * right, car.z - c * fx + s * right, this.spot.index);
      const depth = smoothstep(BANK.from, BANK.to, Math.abs(lat)) * Number(lat * this.spot.lat > 0);
      if (depth > deep) { deep = depth; fy = right; }
    }
    const p = road.at(this.spot.s);
    deep *= share * (1 - p.tunnel) * smoothstep(3, 8, car.vx) * smoothstep(BANK.slip, BANK.slip * 2, Math.abs(driftOf(car)));
    const angle = car.psi - p.psi, side = Math.sign(this.spot.lat);
    const ahead = side * Math.sin(angle), right = side * Math.cos(angle);
    const out = (car.vx - car.r * fy) * ahead + (car.vy + car.r * fx) * right;
    const push = deep * clamp(BANK.stiff * out, 0, BANK.most) * (1 - smoothstep(BANK.hold, BANK.hold * 2, out));
    this.lean = Math.sign(fy) * push / BANK.most;
    if (!push) return;
    car.vx -= push * (ahead + BANK.scrape) * TICK;
    car.vy -= push * right * TICK;
    car.r += push * (fy * ahead - fx * right) * (CAR.mass / CAR.inertia) * TICK;
  }

  private collide(): void {
    const { car, road } = this;
    const s = Math.sin(car.psi), c = Math.cos(car.psi);
    for (const fx of [CAR.halfLength, -CAR.halfLength]) for (const fy of [CAR.halfWidth, -CAR.halfWidth]) {
      const x = car.x + s * fx + c * fy, z = car.z - c * fx + s * fy;
      const spot = road.locate(x, z, this.spot.index);
      const p = road.samples[spot.index];
      const side = Math.sign(spot.lat);
      const isWall = p.tunnel > 0.5;
      if (!isWall) {
        if (p.rail === side) this.hitRail(fx, fy, spot, p);
        continue;
      }
      const depth = Math.abs(spot.lat) - TUNNEL_WALL;
      // 터널 바깥이면 입구 벽이나 산에 막혀요.
      if (depth > 0.5) this.hitPortal(fx, fy, spot.s);
      else if (depth > 0) this.strike('wall', fx, fy, -side * Math.cos(p.psi), -side * Math.sin(p.psi), depth);
    }
    if (Math.abs(this.spot.lat) < 4) return;
    this.tread();
    const p = road.at(Math.round(this.spot.s / LAMP_GAP) * LAMP_GAP), lat = lampSide(p) * POLE_LAT;
    this.hitRailEnd();
    if (p.isLit && !p.tunnel) this.bump('lamp', p.x + Math.cos(p.psi) * lat, p.z + Math.sin(p.psi) * lat, 0.08);
    const stop = stopAt(road, this.course.forest, Math.floor(this.spot.s / STOP.every));
    if (stop && Math.abs(stop.s - this.spot.s) < 9) for (const at of STOP_POSTS.at) {
      const q = road.at(stop.s), side = stop.side * STOP_POSTS.lat, sin = Math.sin(q.psi), cos = Math.cos(q.psi);
      this.bump(stop.kind, q.x + cos * side + sin * at, q.z + sin * side - cos * at, STOP_POSTS.radius);
    }
    const ix = Math.floor(car.x / CELL), iz = Math.floor(car.z / CELL);
    for (let i = ix - 1; i <= ix + 1; i++) for (let j = iz - 1; j <= iz + 1; j++) {
      for (const tree of this.course.forest.cell(i, j)) {
        if (tree.radius) this.bump('tree', tree.x, tree.z, tree.radius);
      }
    }
  }

  private grind(): void {
    const { car, scrape } = this;
    if (!scrape.force) return;
    const keep = Math.exp(-SCRAPE.slow * scrape.force * TICK);
    car.vx *= keep;
    car.vy *= keep;
    if (this.damageMode !== 'off') this.damage = addRub(this.damage, scrape.fy, scrape.force * this.speed * TICK);
    const force = scrape.force * Math.exp(-TICK / SCRAPE.fade);
    this.scrape = force < 0.02 ? SMOOTH : { ...scrape, force };
  }

  private tread(): void {
    const { car, spot } = this;
    const n = Math.round(spot.s / POST_GAP), side = Math.sign(spot.lat), post = `${n}/${side}`;
    const p = this.road.at(n * POST_GAP);
    if (post === this.trodden || p.tunnel > 0 || p.rail === side || this.road.isMouth(p.s, side) || this.speed < 1) return;
    const dx = p.x + Math.cos(p.psi) * side * POST_LAT - car.x, dz = p.z + Math.sin(p.psi) * side * POST_LAT - car.z;
    const s = Math.sin(car.psi), c = Math.cos(car.psi);
    if (Math.abs(dx * s - dz * c) > CAR.halfLength || Math.abs(dx * c + dz * s) > CAR.halfWidth) return;
    this.trodden = post;
    this.impacts.push({ what: 'post', speed: this.speed, x: car.x + dx, z: car.z + dz, nx: -s, nz: c, crush: 0, isFatal: false });
  }

  /** 둥근 기둥에 부딪혀요. */
  private bump(what: StopKind | 'tree' | 'lamp' | 'rail', x: number, z: number, radius: number): void {
    const { car } = this;
    const dx = x - car.x, dz = z - car.z;
    if (dx * dx + dz * dz > (radius + 2.6) ** 2) return;
    const s = Math.sin(car.psi), c = Math.cos(car.psi);
    const ahead = dx * s - dz * c, right = dx * c + dz * s;
    let fx = clamp(ahead, -CAR.halfLength, CAR.halfLength), fy = clamp(right, -CAR.halfWidth, CAR.halfWidth);
    let gx = fx - ahead, gy = fy - right;
    let gap = Math.hypot(gx, gy);
    if (gap > radius) return;
    if (gap > 0) {
      gx /= gap; gy /= gap;
    } else {
      // 한 걸음에 가는 기둥의 중심을 넘으면 가장 가까운 면으로 밀어내요.
      const front = CAR.halfLength - Math.abs(ahead), side = CAR.halfWidth - Math.abs(right);
      gap = -Math.min(front, side);
      if (front < side) { gx = -Math.sign(ahead); fx = -gx * CAR.halfLength; }
      else { gy = -Math.sign(right) || 1; fy = -gy * CAR.halfWidth; }
    }
    const nx = gx * s + gy * c, nz = -gx * c + gy * s;
    const { vx, vy, r } = car;
    this.strike(what, fx, fy, nx, nz, radius - gap);
    if (!this.outcome && gx < 0 && vx > 0 && vx > r * fy) {
      // 범퍼에 걸리면 가까운 쪽으로 흘려요. 한가운데서는 길 쪽을 택해요.
      const side = Math.abs(fy) > 0.1 ? -Math.sign(fy) : -Math.sign(this.spot.lat);
      if (gy === 0) {
        car.vx = -vx * 0.2;
        car.vy = vy * 0.6 + side * vx * 0.55;
        car.r = clamp(r * 0.5 + side * vx * 0.32, -1.6, 1.6);
      }
      // 거의 멈춰 타이어가 옆으로 구르지 못할 때도 밟으면 범퍼를 따라 빠져나가요.
      const slip = side * car.throttle * TICK * (1 - smoothstep(0, 2, vx));
      car.x += c * slip;
      car.z += s * slip;
    }
  }

  /** 난간은 양쪽에서 막혀요. 차 한가운데가 있는 쪽으로 밀어내요. */
  private hitRail(fx: number, fy: number, spot: Spot, p: Sample): void {
    const { lat, lean } = railAt(spot.s, p.railFrom), isOutside = this.spot.lat * p.rail > railAt(this.spot.s, p.railFrom).lat;
    const depth = (Math.abs(spot.lat) - lat) * (isOutside ? -1 : 1);
    if (depth <= 0) return;
    const psi = p.psi + p.rail * lean, away = isOutside ? p.rail : -p.rail;
    this.strike('rail', fx, fy, away * Math.cos(psi), away * Math.sin(psi), depth);
  }

  /** 난간이 시작되는 끝은 기둥처럼 부딪혀요. */
  private hitRailEnd(): void {
    const { rail, railFrom } = this.road.at(this.spot.s + 4);
    if (!rail || Math.abs(railFrom - this.spot.s) > 4) return;
    const p = this.road.at(railFrom), lat = rail * railAt(railFrom, railFrom).lat;
    this.bump('rail', p.x + Math.cos(p.psi) * lat, p.z + Math.sin(p.psi) * lat, 0.16);
  }

  /** 터널 입구 옆 벽: 길을 따라 들어오는 쪽을 막아요. */
  private hitPortal(fx: number, fy: number, s: number): void {
    const tunnel = this.road.notes.find((n) => n.kind === 'tunnel' && s > n.s - 2 && s < n.end + 2);
    if (!tunnel) return;
    const isEntry = s - tunnel.s < tunnel.end - s;
    const { psi } = this.road.at(isEntry ? tunnel.s : tunnel.end);
    const back = isEntry ? -1 : 1;
    const depth = Math.max(0, isEntry ? s - tunnel.s : tunnel.end - s);
    this.strike('wall', fx, fy, back * Math.sin(psi), -back * Math.cos(psi), depth);
  }

  private strike(what: Exclude<Impact['what'], 'post'>, fx: number, fy: number, nx: number, nz: number, depth: number): void {
    const { car } = this;
    // 도는 모서리가 때리는 속도는 빼고, 차가 통째로 다가간 속도로 끝낼지 정해요.
    const s = Math.sin(car.psi), c = Math.cos(car.psi);
    const into = car.vx * (nz * c - nx * s) - car.vy * (nx * c + nz * s);
    if (what === 'rail' || what === 'wall') this.scrape = { force: 1, fx, fy };
    const speed = hit(car, fx, fy, nx, nz, depth, 0.2, 0.35);
    if (speed < 0.5) return;
    const crush = this.damageMode === 'off' ? 0 : crushOf(speed);
    if (crush) this.damage = addDent(this.damage, fy, -fx, nx * c + nz * s, nz * c - nx * s, speed);
    const isFatal = !this.outcome && into > CRASH_SPEED;
    this.impacts.push({ what, speed, x: car.x + s * fx + c * fy, z: car.z - c * fx + s * fy, nx, nz, crush, isFatal });
    if (isFatal) this.outcome = { kind: 'crash', cause: what };
  }

  /** 방금 한 걸음에 길의 from(m)에서 지금 자리까지 왔어요. */
  private judge(from: number): void {
    if (this.outcome) return;
    const { s, lat } = this.spot;
    if (Math.abs(lat) > 26 || (Math.abs(lat) > YARD.wall && this.road.inYard(s, lat) > 0.5) || s < START + 15) {
      this.outcome = { kind: 'crash', cause: 'lost' };
      return;
    }
    if (this.mode === 'endless') {
      if (this.lead <= 0) this.outcome = { kind: 'crash', cause: 'storm' };
      return;
    }
    if (this.sunk > SUNK || this.astray > ASTRAY) {
      this.outcome = { kind: 'crash', cause: 'lost' };
      return;
    }
    if (this.mode === 'free') {
      if (this.practice && this.spot.s > this.practice.end + PRACTICE.after && Math.abs(this.spot.lat) < RAIL_LAT) this.outcome = { kind: 'finish' };
      return;
    }
    // 선을 넘은 순간은 두 걸음 사이예요.
    const passedAt = (line: number) => (this.started && from < line && this.spot.s > line ? this.time - (TICK * (this.spot.s - line)) / (this.spot.s - from) : this.time);
    const line = (this.splits.length + 1) * SPLIT;
    if (this.distance >= line) this.splits.push(passedAt(line));
    if (this.distance >= SPRINT) { this.time = passedAt(SPRINT); this.outcome = { kind: 'finish' }; }
  }
}

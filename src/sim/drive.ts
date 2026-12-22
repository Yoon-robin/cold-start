import { CAR, createCar, hit, stepCar, type Car, type Controls } from './car.ts';
import { CELL, Forest } from './forest.ts';
import { clamp, lerp, smoothstep } from './random.ts';
import { LAMP_GAP, lampSide, POLE_LAT, POST_GAP, POST_LAT, RAIL_LAT, Road, START, STEP, TUNNEL_WALL, type Spot } from './road.ts';
import { addMark, TRACE_STEP } from './trace.ts';

export const SPRINT = 3000;
export const SPLIT = 500;
export type Mode = 'sprint' | 'endless';
export type Cause = 'tree' | 'lamp' | 'rail' | 'wall' | 'lost' | 'storm';
export type Outcome = { kind: 'finish' } | { kind: 'crash'; cause: Cause };
/** post는 길가의 반사 봉. 밟고 지나가서 소리만 나요. */
export interface Impact { what: 'rail' | 'wall' | 'tree' | 'lamp' | 'post'; speed: number }

const CRASH_SPEED = { rail: 11.5, wall: 11, tree: 6.5, lamp: 6.5 } as const;
const SUBSTEP = 1 / 240;
/** "끝까지"에서 뒤따라오는 눈보라. 아무리 앞서도 lead(m)보다 멀어지지 않고, speed(m/s)로 와서 1 km마다 gain(m/s)씩 빨라져요. */
const CHASE = { lead: 250, speed: 11, gain: 0.95 } as const;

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

/** 한 번의 주행: 길, 숲, 차, 기록. 화면과 소리는 이걸 읽기만 해요. */
export class Drive {
  readonly mode: Mode;
  readonly course: Course;
  readonly car: Car;
  hasAssist = true;
  spot: Spot;
  /** 처음 페달을 밟은 때부터 잰 시간(초) */
  time = 0;
  started = false;
  outcome: Outcome | null = null;
  readonly splits: number[] = [];
  /** "정상"을 달린 자취. 최고 기록이면 다음 판에 함께 달려요. */
  readonly trace: number[] = [];
  topSpeed = 0;
  /** 뒤따라오는 눈보라의 자리(길을 따라 잰 m) */
  private front = -CHASE.lead;
  /** 마지막으로 밟은 봉. 지나가는 동안 한 번만 세려고요. */
  private trodden = '';
  /** 이번 step에서 생긴 충돌 */
  readonly impacts: Impact[] = [];

  constructor(mode: Mode, course: Course) {
    this.mode = mode;
    this.course = course;
    const p = this.road.at(0);
    this.car = createCar(p.x + 1.1, p.z, p.psi);
    this.spot = this.road.locate(this.car.x, this.car.z, -START / STEP);
  }

  get road(): Road { return this.course.road; }
  get distance(): number { return Math.max(0, this.spot.s); }
  get speed(): number { return Math.hypot(this.car.vx, this.car.vy); }
  /** 뒤따라오는 눈보라까지 남은 거리(m) */
  get lead(): number { return this.spot.s - this.front; }
  /** 뒤따라오는 눈보라가 얼마나 다가왔는지 0..1 */
  get chase(): number { return this.mode === 'endless' ? smoothstep(160, 0, this.lead) : 0; }
  /** 갈수록 거세지는 눈보라 0..1 */
  get storm(): number { return this.mode === 'endless' ? smoothstep(800, 6500, this.distance) : 0.12; }

  step(input: Controls, elapsed: number): void {
    this.impacts.length = 0;
    if (this.outcome) return this.coast(this.outcome, elapsed);
    if (!this.started && (input.throttle > 0.05 || input.brake > 0.05)) this.started = true;
    this.road.extend(this.spot.s + 480, this.car.z - 300);
    const count = Math.max(1, Math.ceil(elapsed / SUBSTEP));
    const dt = elapsed / count;
    for (let i = 0; i < count && !this.outcome; i++) this.advance(input, dt);
    this.topSpeed = Math.max(this.topSpeed, this.speed);
  }

  height(x: number, z: number): number {
    return this.road.height(x, z, this.road.locate(x, z, this.spot.index));
  }

  /** 끝난 뒤: 도착했거나 눈보라에 덮였으면 굴러가다 서고, 사고면 그 자리에서 시동이 꺼져요. */
  private coast(outcome: Outcome, dt: number): void {
    const { car } = this;
    const isCrash = outcome.kind === 'crash' && outcome.cause !== 'storm';
    car.vx *= Math.exp((isCrash ? -9 : -1.6) * dt);
    const calm = Math.exp((isCrash ? -9 : -4) * dt);
    car.vy *= calm; car.r *= calm; car.slipRear *= calm; car.slipFront *= calm; car.wheelspin *= calm;
    car.ax = car.ay = car.throttle = 0;
    car.rpm = Math.max(isCrash ? 0 : CAR.idle, car.rpm * Math.exp(-2.5 * dt));
    if (isCrash) return;
    const s = Math.sin(car.psi), c = Math.cos(car.psi);
    car.x += (car.vx * s + car.vy * c) * dt;
    car.z += (car.vy * s - car.vx * c) * dt;
    this.road.extend(this.spot.s + 480, car.z - 300);
    this.spot = this.road.locate(car.x, car.z, this.spot.index);
  }

  private advance(input: Controls, dt: number): void {
    const { car, road } = this;
    const p = road.at(this.spot.s);
    const a = Math.abs(this.spot.lat);
    const s = Math.sin(car.psi), c = Math.cos(car.psi);
    const rise = (dx: number, dz: number) =>
      (this.height(car.x + dx, car.z + dz) - this.height(car.x - dx, car.z - dz)) / (2 * Math.hypot(dx, dz));
    const deep = smoothstep(3.9, 5.6, a) * (1 - p.tunnel);
    // 끝까지 달릴 때는 새로 쌓이는 눈이 길을 점점 미끄럽게 해요.
    const fresh = this.mode === 'endless' ? this.storm * 0.07 : 0;
    const packed = lerp(0.64 - fresh, 0.86, p.tunnel);
    const grade = (at: number) => (road.at(at + 3).y - road.at(at - 3).y) / 6;
    const crest = (grade(this.spot.s + 4) - grade(this.spot.s - 4)) / 8;
    // 갓길 비탈에 빠져도 천천히 기어오를 수 있게, 느릴 때는 눈을 파고들어요.
    const dig = deep * (1 - smoothstep(2, 6, this.speed));
    stepCar(car, input, {
      mu: lerp(lerp(packed, 0.3, p.ice) * lerp(1, 0.72, deep), 1.1, dig),
      drag: deep * 0.62,
      riseAhead: rise(s * 1.3, -c * 1.3),
      riseRight: rise(c * 0.75, s * 0.75),
      load: clamp(1 + (crest * car.vx * car.vx) / 9.81, 0.55, 1.35),
    }, this.hasAssist, dt);
    this.spot = road.locate(car.x, car.z, this.spot.index);
    if (this.started) this.time += dt;
    if (this.started && this.mode === 'sprint' && this.time >= (this.trace.length / 3) * TRACE_STEP) addMark(this.trace, road, this.spot, car.psi);
    if (this.started && this.mode === 'endless') this.front = Math.max(this.front + (CHASE.speed + CHASE.gain * Math.max(0, this.front / 1000)) * dt, this.spot.s - CHASE.lead);
    this.collide();
    this.judge();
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
      if (!isWall && p.rail !== side) continue;
      const depth = Math.abs(spot.lat) - (isWall ? TUNNEL_WALL : RAIL_LAT);
      if (depth <= 0) continue;
      if (depth > 0.5) {
        // 난간 바깥에 있던 차는 끌어당기지 않아요. 터널 바깥이면 입구 벽이나 산에 막혀요.
        if (isWall) this.hitPortal(fx, fy, spot.s);
        continue;
      }
      const nx = -side * Math.cos(p.psi), nz = -side * Math.sin(p.psi);
      this.record(isWall ? 'wall' : 'rail', hit(car, fx, fy, nx, nz, depth, 0.22, 0.24));
    }
    if (Math.abs(this.spot.lat) < 4) return;
    this.tread();
    const p = road.at(Math.round(this.spot.s / LAMP_GAP) * LAMP_GAP), lat = lampSide(p) * POLE_LAT;
    if (p.isLit && !p.tunnel) this.bump('lamp', p.x + Math.cos(p.psi) * lat, p.z + Math.sin(p.psi) * lat, 0.08);
    const ix = Math.floor(car.x / CELL), iz = Math.floor(car.z / CELL);
    for (let i = ix - 1; i <= ix + 1; i++) for (let j = iz - 1; j <= iz + 1; j++) {
      for (const tree of this.course.forest.cell(i, j)) {
        if (tree.radius) this.bump('tree', tree.x, tree.z, tree.radius);
      }
    }
  }

  private tread(): void {
    const { car, spot } = this;
    const n = Math.round(spot.s / POST_GAP), side = Math.sign(spot.lat), post = `${n}/${side}`;
    const p = this.road.at(n * POST_GAP);
    if (post === this.trodden || p.tunnel > 0 || p.rail === side || this.speed < 1) return;
    const dx = p.x + Math.cos(p.psi) * side * POST_LAT - car.x, dz = p.z + Math.sin(p.psi) * side * POST_LAT - car.z;
    const s = Math.sin(car.psi), c = Math.cos(car.psi);
    if (Math.abs(dx * s - dz * c) > CAR.halfLength || Math.abs(dx * c + dz * s) > CAR.halfWidth) return;
    this.trodden = post;
    this.impacts.push({ what: 'post', speed: this.speed });
  }

  /** 둥근 기둥에 부딪혀요. */
  private bump(what: 'tree' | 'lamp', x: number, z: number, radius: number): void {
    const { car } = this;
    const dx = x - car.x, dz = z - car.z;
    if (dx * dx + dz * dz > 9) return;
    const s = Math.sin(car.psi), c = Math.cos(car.psi);
    const ahead = dx * s - dz * c, right = dx * c + dz * s;
    const fx = clamp(ahead, -CAR.halfLength, CAR.halfLength), fy = clamp(right, -CAR.halfWidth, CAR.halfWidth);
    const gx = fx - ahead, gy = fy - right;
    const gap = Math.hypot(gx, gy);
    if (gap > radius || gap < 1e-6) return;
    const nx = (gx * s + gy * c) / gap, nz = (-gx * c + gy * s) / gap;
    this.record(what, hit(car, fx, fy, nx, nz, radius - gap, 0.1, 0.3));
  }

  /** 터널 입구 옆 벽: 길을 따라 들어오는 쪽을 막아요. */
  private hitPortal(fx: number, fy: number, s: number): void {
    const tunnel = this.road.notes.find((n) => n.kind === 'tunnel' && s > n.s - 2 && s < n.end + 2);
    if (!tunnel) return;
    const isEntry = s - tunnel.s < tunnel.end - s;
    const { psi } = this.road.at(isEntry ? tunnel.s : tunnel.end);
    const back = isEntry ? -1 : 1;
    const depth = Math.max(0, isEntry ? s - tunnel.s : tunnel.end - s);
    this.record('wall', hit(this.car, fx, fy, back * Math.sin(psi), -back * Math.cos(psi), depth, 0.1, 0.3));
  }

  private record(what: keyof typeof CRASH_SPEED, speed: number): void {
    if (speed < 0.5) return;
    this.impacts.push({ what, speed });
    if (speed > CRASH_SPEED[what]) this.outcome = { kind: 'crash', cause: what };
  }

  private judge(): void {
    if (this.outcome) return;
    if (Math.abs(this.spot.lat) > 26 || this.spot.s < START + 15) {
      this.outcome = { kind: 'crash', cause: 'lost' };
      return;
    }
    if (this.mode === 'endless') {
      if (this.lead <= 0) this.outcome = { kind: 'crash', cause: 'storm' };
      return;
    }
    if (this.distance >= (this.splits.length + 1) * SPLIT) this.splits.push(this.time);
    if (this.distance >= SPRINT) this.outcome = { kind: 'finish' };
  }
}

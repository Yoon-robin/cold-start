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

/** 이보다 빠르게(m/s) 들이받으면 끝나요. 더 봐주면 브레이크 없이 난간에 비비며 달리는 쪽이 빨라져요. */
const CRASH_SPEED = 32 / 3.6;
const SUBSTEP = 1 / 240;
/** 이보다 크게 벌어지면 드리프트로 쳐요(rad). */
const SLIDE_FROM = 0.17;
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
  /** 이어지고 있는 드리프트의 거리(m). 굽이 사이에서 잠깐 펴지는 틈은 이어진 것으로 쳐요. */
  slide = 0;
  longestSlide = 0;
  private straight = 0;
  /** 뒤따라오는 눈보라의 자리(길을 따라 잰 m) */
  private front = -CHASE.lead;
  /** 마지막으로 밟은 봉. 지나가는 동안 한 번만 세려고요. */
  private trodden = '';
  /** 이번 step에서 생긴 충돌 */
  readonly impacts: Impact[] = [];

  constructor(mode: Mode, course: Course, from = 0) {
    this.mode = mode;
    this.course = course;
    const p = this.road.at(from);
    this.car = createCar(p.x + Math.cos(p.psi) * 1.1, p.z + Math.sin(p.psi) * 1.1, p.psi);
    this.spot = this.road.locate(this.car.x, this.car.z, (from - START) / STEP);
  }

  get road(): Road { return this.course.road; }
  get distance(): number { return Math.max(0, this.spot.s); }
  get speed(): number { return Math.hypot(this.car.vx, this.car.vy); }
  /** 가는 쪽과 차가 보는 쪽이 벌어진 각(rad). 아주 느릴 때는 0 */
  get slideAngle(): number { return this.car.vx > 4 ? Math.abs(Math.atan2(this.car.vy, this.car.vx)) : 0; }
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
    const deep = smoothstep(3.5, 5, a) * (1 - p.tunnel);
    // 끝까지 달릴 때는 새로 쌓이는 눈이 길을 점점 미끄럽게 해요.
    const fresh = this.mode === 'endless' ? this.storm * 0.07 : 0;
    const packed = lerp(0.7 - fresh, 0.86, p.tunnel);
    const grade = (at: number) => (road.at(at + 3).y - road.at(at - 3).y) / 6;
    const crest = (grade(this.spot.s + 4) - grade(this.spot.s - 4)) / 8;
    // 갓길 비탈에 빠져도 천천히 기어오를 수 있게, 느릴 때는 눈을 파고들어요.
    const dig = deep * (1 - smoothstep(2, 6, this.speed));
    stepCar(car, input, {
      mu: lerp(lerp(packed, 0.3, p.ice) * lerp(1, 0.72, deep), 1.1, dig),
      drag: deep * 1.5 - dig * 0.75,
      riseAhead: rise(s * 1.3, -c * 1.3),
      riseRight: rise(c * 0.75, s * 0.75),
      load: clamp(1 + (crest * car.vx * car.vx) / 9.81, 0.55, 1.35),
    }, this.hasAssist, dt);
    if (deep > dig) {
      // 눈둑은 바깥으로 미끄러질수록 세게 받아요. 돌아올 때 미는 힘은 눈의 저항보다 작게 둬요.
      const angle = car.psi - p.psi, side = Math.sign(this.spot.lat);
      const ahead = side * Math.sin(angle), right = side * Math.cos(angle);
      const out = car.vx * ahead + car.vy * right;
      const push = (deep - dig) * clamp(16 * out + Math.min(14, this.speed), 0, 8) * dt;
      car.vx -= push * ahead;
      car.vy -= push * right;
    }
    this.spot = road.locate(car.x, car.z, this.spot.index);
    if (this.started) this.time += dt;
    if (this.started && this.mode === 'sprint' && this.time >= (this.trace.length / 3) * TRACE_STEP) addMark(this.trace, road, this.spot, car.psi);
    if (this.started && this.mode === 'endless') this.front = Math.max(this.front + (CHASE.speed + CHASE.gain * Math.max(0, this.front / 1000)) * dt, this.spot.s - CHASE.lead);
    if (this.slideAngle > SLIDE_FROM && Math.abs(this.spot.lat) < RAIL_LAT) {
      this.slide += this.speed * dt;
      this.straight = 0;
      this.longestSlide = Math.max(this.longestSlide, this.slide);
    } else if ((this.straight += dt) > 0.4) this.slide = 0;
    this.collide(dt);
    this.judge();
  }

  private collide(dt: number): void {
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
      this.strike(isWall ? 'wall' : 'rail', fx, fy, nx, nz, depth);
    }
    if (Math.abs(this.spot.lat) < 4) return;
    this.tread();
    const p = road.at(Math.round(this.spot.s / LAMP_GAP) * LAMP_GAP), lat = lampSide(p) * POLE_LAT;
    if (p.isLit && !p.tunnel) this.bump('lamp', p.x + Math.cos(p.psi) * lat, p.z + Math.sin(p.psi) * lat, 0.08, dt);
    const ix = Math.floor(car.x / CELL), iz = Math.floor(car.z / CELL);
    for (let i = ix - 1; i <= ix + 1; i++) for (let j = iz - 1; j <= iz + 1; j++) {
      for (const tree of this.course.forest.cell(i, j)) {
        if (tree.radius) this.bump('tree', tree.x, tree.z, tree.radius, dt);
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
  private bump(what: 'tree' | 'lamp', x: number, z: number, radius: number, dt: number): void {
    const { car } = this;
    const dx = x - car.x, dz = z - car.z;
    if (dx * dx + dz * dz > 9) return;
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
      const slip = side * car.throttle * dt * (1 - smoothstep(0, 2, vx));
      car.x += c * slip;
      car.z += s * slip;
    }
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
    const speed = hit(car, fx, fy, nx, nz, depth, 0.2, 0.35);
    if (speed < 0.5) return;
    this.impacts.push({ what, speed });
    if (into > CRASH_SPEED) this.outcome = { kind: 'crash', cause: what };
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

import * as T from 'three';
import { SPRINT, type Drive } from '../sim/drive.ts';
import { START, STEP, type Road } from '../sim/road.ts';
import { buildStage, hearFans, type Board, type Fans, type Stage, type Tape } from '../sim/stage.ts';
import { LED } from './beam.ts';
import { Crowd } from './crowd.ts';
import type { People } from './people.ts';
import { Batch, frame, frost, iron, mound, rubber, sides, steel, V, type Frame } from './fixtures.ts';
import { paint } from './textures.ts';
import type { Crew } from './friends.ts';
import { createCoat, type Parts } from './other.ts';
import type { Lamp } from './roadside.ts';
import { buildPlates, poseWheel, repaint, SUNK } from './rally.ts';

const red = 0xc21f25, orange = 0xff6511, blue = 0x152945;

function decals() {
  return paint(1024, 1024, g => {
    g.textAlign = 'center'; g.textBaseline = 'middle';
    for (const [i, word] of ['START', 'FINISH', 'COLD START'].entries()) {
      g.fillStyle = i === 2 ? '#152945' : '#c21f25';
      g.fillRect(0, i * 160, 1024, 160);
      g.fillStyle = '#fff'; g.font = 'italic 1000 132px sans-serif';
      g.fillText(word, 512, i * 160 + 86, 967);
    }
    for (let i = 0; i < 4; i++) {
      g.save(); g.translate(128 + 256 * i, 640);
      g.fillStyle = i === 0 || i === 3 ? '#ffcf1e' : '#e62b10';
      g.fillRect(-128, -128, 256, 256);
      g.beginPath(); g.arc(0, 0, 118, 0, Math.PI * 2);
      g.lineWidth = 6; g.strokeStyle = '#1c1c20'; g.stroke();
      if (i < 2) {
        g.fillStyle = '#151518'; g.fillRect(-67, -66, 8, 145);
        for (let j = 0; j < 6; j++) for (let k = 0; k < 4; k++) {
          g.fillStyle = (j + k) % 2 ? 'white' : '#101018'; g.fillRect(-60 + j * 23, -66 + k * 23, 23, 23);
        }
      } else if (i === 2) {
        g.fillStyle = 'white'; g.font = '900 69px sans-serif'; g.fillText('STOP', 0, 4, 209);
      } else {
        g.beginPath(); g.arc(0, 0, 79, 0, 2 * Math.PI); g.stroke();
        g.lineWidth = 13; g.beginPath(); g.moveTo(0, -63); g.lineTo(0, 0); g.lineTo(43, 25); g.stroke();
      }
      g.restore();
    }
    g.fillStyle = '#ffd12d'; g.fillRect(0, 768, 512, 256);
    g.fillStyle = '#171617';
    for (let i = 0; i < 2; i++) {
      g.beginPath();
      for (const [x, y] of [[24, 19], [130, 19], [232, 128], [130, 237], [24, 237], [126, 128]]) g.lineTo(x + i * 256, 768 + y);
      g.fill();
    }
  });
}

function panel(b: Batch, f: Frame, y: number, z: number, w: number, h: number, row: number) {
  b.quad(f(-w / 2, y - h / 2, z), f(w / 2, y - h / 2, z), f(w / 2, y + h / 2, z), f(-w / 2, y + h / 2, z), frost, .002, 1 - (row + 1) * 160 / 1024 + .003, .996, .15);
}

function ground(road: Road, s: number, lat: number) {
  const p = road.at(s), v = frame(p, lat)(0, 0);
  v.y = road.height(v.x, v.z, { s, lat, index: Math.round((s - START) / STEP) });
  return v;
}

function tape(b: Batch, road: Road, { from, to, lat }: Tape) {
  let last: T.Vector3 | undefined;
  for (let s = from; s <= to; s += 3) {
    const v = ground(road, s, lat);
    if (road.at(s).tunnel) { last = undefined; continue; }
    b.rod(v.clone().add(new V(0, -.45, 0)), v.clone().add(new V(0, 1.42, 0)), .028, orange, 5);
    b.rod(v.clone().add(new V(0, 1.2, 0)), v.clone().add(new V(0, 1.35, 0)), .03, frost, 5);
    if (last) {
      const point = (i: number, h: number) => {
        const t = i / 10, p = last!.clone().lerp(v, t);
        p.y += 1.02 - .17 * Math.sin(Math.PI * t) + h;
        return p;
      };
      for (let i = 0; i < 10; i++) b.quad(point(i, 0), point(i + 1, 0), point(i + 1, .086), point(i, .086), i % 2 ? red : frost);
    }
    last = v;
  }
}

function board(b: Batch, ink: Batch, road: Road, { s, side, kind }: Board) {
  const p = road.at(s), lat = side * (p.tunnel ? 4.36 : kind === 'bales' ? 5.36 : 6.58);
  const f = frame(p, lat, ground(road, s, lat).y - p.y, kind === 'arrow' ? road.at(s - 12).psi : p.psi);
  if (kind === 'bales') {
    for (let i = -1; i <= 1; i++) {
      b.box(f, 0xb39756, 0, .15, i * 1.18, .82, .83, 1.15);
      for (const d of sides) b.box(f, 0x705632, 0, .19, i * 1.18 + d * .32, .833, .79, .043);
      mound(b, f, 0, .56, i * 1.18, .56, .23, .79);
    }
    return;
  }
  b.rod(f(0, -.52), f(0, 1.72), .042, steel, 6);
  if (kind === 'arrow') {
    const x = -side * .81;
    b.box(f, iron, 0, 1.54, 0, 1.64, .84, .085);
    ink.quad(f(-x, 1.14, .05), f(x, 1.14, .05), f(x, 1.94, .05), f(-x, 1.94, .05), frost, .002, .004, .495, .24);
    return;
  }
  const index = ['warning', 'finish', 'stop', 'clock'].indexOf(kind);
  b.rod(f(0, 1.6), f(0, 1.6, .07), .51, iron, 24, .51, true);
  ink.disc(f(0, 1.6, .076), f(0, 1.6, 1), .5, frost, 32, 1, (index + .5) / 4, .375, .122);
}

function arch(b: Batch, ink: Batch, road: Road, s: number, isFinish: boolean) {
  const p = road.at(s), f = frame(p), span = p.tunnel ? 4.35 : 5.72, top = p.tunnel ? 4.58 : 5.54;
  for (const side of sides) {
    const x = side * span;
    b.rod(f(x, -1.2), f(x, top - .8), .54, blue, 16, .51);
    for (let i = 0; i < 3; i++) b.rod(f(x, 1.3 + i * .31), f(x, 1.46 + i * .31), .542, i === 1 ? frost : red, 16);
    for (let i = 0; i <= 8; i++) {
      const a = i * Math.PI / 16, start = b.size;
      for (let j = 0; j < 16; j++) {
        const t = j * Math.PI / 8, r = .8 + .535 * Math.cos(t), k = start + j, l = start + (j + 1) % 16;
        b.vertex(f(side * (span - .8 + r * Math.cos(a)), top - .8 + r * Math.sin(a), .535 * Math.sin(t)), red);
        if (i) b.join(k - 16, l - 16, l, k);
      }
    }
    b.rod(f(x, -1.32), f(x, .75), .72, rubber, 12, .59, true);
    if (isFinish) for (let i = 0; i < 4; i++) for (let j = 0; j < 6; j++) {
      const a = x + (i - 2) * .224, y = top - 2.36 + j * .224;
      b.quad(f(a, y, .556), f(a + .224, y, .556), f(a + .224, y + .224, .556), f(a, y + .224, .556), (i + j) % 2 ? rubber : frost);
    }
  }
  b.rod(f(.8 - span, top), f(span - .8, top), .55, red, 16);
  for (const back of [f, frame(p, 0, 0, p.psi + Math.PI)]) panel(ink, back, top, .56, 6.1, 1.04, isFinish ? 1 : 0);
}

function tent(b: Batch, lamp: Batch, f: Frame) {
  for (const d of sides) {
    for (const l of sides) b.rod(f(1.42 * d, -2, 1.42 * l), f(1.42 * d, 2.27, 1.42 * l), .036, steel, 6);
    b.quad(f(d * 1.64, 2.29, -1.64), f(d * 1.64, 2.29, 1.64), f(0, 3.04, 1.64), f(0, 3.04, -1.64), frost);
    b.box(f, red, d * 1.61, 2.18, 0, .05, .24, 3.28);
    b.box(f, red, 0, 2.18, d * 1.61, 3.23, .24, .05);
    b.box(f, steel, d * .76, .36, 0, .056, .82, .64);
  }
  b.box(f, iron, 0, -.075, 0, 2.96, .15, 2.96);
  b.box(f, blue, 0, 1.05, -1.42, 2.84, 2.1, .03);
  b.box(f, 0xad8153, 0, .8, 0, 1.86, .084, .72);
  b.box(f, rubber, .29, .988, 0, .49, .34, .062);
  lamp.box(f, 0xffdb94, 0, 2.13, 0, 1.09, .08, .12);
  lamp.box(f, 0xdfaf73, 0, .85, .21, 1.21, .008, .24);
}

/** 출발을 준비하는 자리를 비추는 작업등: 세기, 높이(m), 이보다 멀어지면 꺼요(m) */
const FLOOD = { power: 30, height: 4.6, reach: 60 } as const;

/** 먼저 들어와 마당 끝에 나란히 세워 둔 선수들의 차: 칠, 번호, 마당 가운데에서 떨어진 거리(m) */
const GUESTS = [[0x24604d, '9', 11.2], [0x9c2f22, '21', 14.6]] as const;

export class Stageworks {
  readonly group = new T.Group();
  private readonly flood = new V();
  /** 출발 아치와 시계를 세워 둘지 */
  hasGate = true;
  private readonly crowd = new Crowd();
  private readonly shell = new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide });
  private readonly letters = new T.MeshLambertMaterial({ map: decals(), side: T.DoubleSide });
  private readonly warm = new T.MeshBasicMaterial({ vertexColors: true });
  private readonly clock = paint(512, 256, () => {});
  private readonly face = new T.Mesh(new T.PlaneGeometry(1.69, .845), new T.MeshBasicMaterial({map: this.clock}));
  private readonly sections = new T.Group();
  private current?: Road;
  private stage: Stage | null = null;
  /** 관중과 표지를 세워 둔 길 */
  private built?: Road;
  private readonly guests = new T.Group();
  /** 다른 선수들의 차를 보일지. 기념사진에는 함께 달린 차만 서요. */
  hasGuests = true;
  private crew: Crew | null = null;
  private wait = -1;

  constructor(parts: Parts) {
    const coat = createCoat(parts.grain);
    for (const [hue, number] of GUESTS) {
      const car = new T.Group().add(new T.Mesh(repaint(parts.shell, hue), coat), new T.Mesh(buildPlates(number), coat), new T.Mesh(parts.shade, coat));
      for (let i = 0; i < 4; i++) { const wheel = new T.Mesh(parts.wheel, coat); wheel.matrixAutoUpdate = false; poseWheel(wheel.matrix, i, i < 2 ? .3 : 0, i); car.add(wheel); }
      this.guests.add(car);
    }
    this.letters.emissiveMap = this.letters.map;
    this.letters.emissive.setScalar(.19);
    this.face.material.color.setScalar(2);
    this.group.add(this.crowd.group, this.sections, this.face, this.guests);
    // 첫 주행이 연습이어도 결승선 재료까지 미리 준비해요.
    const sample = new Batch();
    sample.box((x, y, z) => new V(x, y, z), frost, 0, 0, 0, 1, 1, 1);
    for (const material of [this.shell, this.letters, this.warm]) this.sections.add(new T.Mesh(sample.geometry(), material));
    this.setClock(0);
  }

  /** 출발까지 남은 초를 보여 줘요. 다섯부터 빨간불이 하나씩 켜지고, 출발이면 모두 초록이에요. */
  private setClock(wait: number) {
    if (this.wait === wait) return;
    this.wait = wait;
    const text = `00:${String(wait).padStart(2, '0')}`, lights = 6 - wait;
    const g = (this.clock.image as HTMLCanvasElement).getContext('2d', { willReadFrequently: true })!;
    g.fillStyle = '#080a0c'; g.fillRect(0, 0, 512, 256);
    g.font = 'bold 143px monospace'; g.fillStyle = lights === 6 ? '#4aff82' : '#ff4021';
    g.textAlign = 'center'; g.fillText(text, 256, 145, 491);
    for (let i = 0; i < 5; i++) {
      g.fillStyle = lights === 6 ? '#41ff66' : i < lights ? '#ff1510' : '#2e1919';
      g.beginPath(); g.arc(64 + i * 96, 205, 36, 0, Math.PI * 2); g.fill();
    }
    this.clock.needsUpdate = true;
  }

  /** 코드로 그린 관중을 받은 사람 모델로 바꿔요. */
  seat(people: People) { this.crowd.seat(people); }
  light(...lights: Parameters<Crowd['light']>) { this.crowd.light(...lights); }
  /** 둘레를 비추는 등: 출발선의 작업등과 관중이 켠 불꽃 */
  burn(now: number, s: number, shake: number, dim: number): Lamp[] {
    return [...(s < FLOOD.reach ? [{ d: Math.abs(s - 6.5), at: this.flood, color: LED, power: FLOOD.power }] : []), ...this.crowd.burn(now, s, shake, dim)];
  }

  /** 지금 자리에서 들리는 관중. 관중이 없는 주행이면 null */
  hear(drive: Drive): Fans | null { return drive.mode === 'sprint' && this.stage ? hearFans(this.stage, drive) : null; }

  /** 관중이 서는 자리. 길가의 바위가 비켜요. */
  get tapes(): readonly Tape[] { return this.stage?.tapes ?? []; }

  reset(drive: Drive, crew: Crew | null) {
    this.crew = crew;
    const { road } = drive;
    // 출발선 둘레의 길가는 달리는 방식이 바뀌어도 그대로 써서, 관중 자리는 늘 찾아 둬요.
    if (this.current !== road) {
      this.current = road;
      road.extend(SPRINT + 500);
      road.extend(0, road.at(SPRINT).z - 240);
      this.stage = buildStage(road, drive.course.forest);
    }
    if (drive.mode !== 'sprint' || this.built === road) return;
    this.built = road;
    const stage = this.stage!;
    this.crowd.reset(road, stage);
    this.park(road);
    for (const mesh of this.sections.children) (mesh as T.Mesh).geometry.dispose();
    this.sections.clear();
    const b = new Batch(), ink = new Batch(), lamp = new Batch();
    const flush = (s: number, isGate = false) => {
      for (const [part, mat] of [[b, this.shell], [ink, this.letters], [lamp, this.warm]] as const) if (part.size) {
        const mesh = new T.Mesh(part.geometry(), mat);
        Object.assign(mesh.userData, { s, isGate }); this.sections.add(mesh); part.clear();
      }
    };
    for (const [i, t] of stage.tapes.entries()) {
      tape(b, road, t);
      const { s, fire } = stage.crowds[i];
      if (fire) for (let j = 0; j < 7; j++) {
        const a = j * 2.4, v = new V(fire.x, fire.y + .08, fire.z);
        b.rod(v.clone().add(new V(.48 * Math.sin(a), 0, .48 * Math.cos(a))), v.add(new V(0, .45, 0)), .084, 0x5e3021, 6, .054, true);
      }
      if (i === 0) {
        const pole = frame(road.at(s), t.lat, ground(road, s, t.lat).y - road.at(s).y, road.at(s).psi + t.side * Math.PI / 2);
        for (const d of sides) b.rod(pole(1.55 * d, -1), pole(1.55 * d, 1.84), .036, iron, 6);
        panel(ink, pole, 1.37, .045, 3.1, .54, 2);
      }
      for (const sign of stage.boards) if (Math.abs(sign.s - s) < 15 && sign.kind === 'arrow') board(b, ink, road, sign);
      flush(s);
    }
    for (const sign of stage.boards) if (sign.kind === 'bales') { board(b, ink, road, sign); flush(sign.s); }
    for (const s of [stage.start, stage.finish]) {
      arch(b, ink, road, s, s === stage.finish);
      if (s === stage.start) {
        const f = frame(road.at(9), -4.7);
        this.face.position.copy(f(0, 1.74, .09));
        b.box(f, rubber, 0, 1.74, 0, 1.77, .94, .16);
        b.rod(f(0, -.36), f(0, 1.44), .057, steel);
        flush(s, true);
      }
      for (const sign of stage.boards) if (sign.kind !== 'arrow' && sign.kind !== 'bales' && Math.abs(sign.s - s) < 120) board(b, ink, road, sign);
      if (s === stage.start) {
        for (const at of [4, 9]) {
          const p = road.at(at), lat = (p.slope < 0 ? -1 : 1) * 6.97;
          const floor = ground(road, at, lat).y - p.y + .13;
          tent(b, lamp, frame(p, lat, floor, p.psi + Math.sign(lat) * Math.PI / 2));
        }
        // 두 천막 사이에 세운 작업등이 차와 눈을 하얗게 비춰요.
        const p = road.at(6.5), lat = (p.slope < 0 ? -1 : 1) * 5.9, f = frame(p, lat, ground(road, 6.5, lat).y - p.y, p.psi + Math.sign(lat) * Math.PI / 2), { height } = FLOOD;
        b.rod(f(0, -.5), f(0, height), .035, steel, 6);
        for (const d of sides) { b.rod(f(d * .8, -.5), f(0, 1.3), .025, steel, 6); b.box(f, iron, d * .27, height, .02, .5, .36, .12); lamp.box(f, 0xffffff, d * .27, height, .09, .44, .3, .02); }
        this.flood.copy(f(0, height, .5));
      } else {
        for (const side of sides) for (let j = 0; j < 6; j++) {
          const at = s - 4 - j * 3, p = road.at(at);
          if (p.tunnel || p.rail === side) continue;
          const lat = side * 6.1, f = frame(p, lat, ground(road, at, lat).y - p.y, p.psi + side * Math.PI / 2);
          for (let k = 0; k <= 10; k++) b.rod(f(k * .3 - 1.5, -.35), f(k * .3 - 1.5, 1.18), .022, steel, 5);
          for (const h of [.22, 1.18]) b.rod(f(-1.5, h), f(1.5, h), .033, steel, 6);
          if (j % 2 === 0) panel(ink, f, .71, .064, 2.96, .67, 2);
        }
      }
      flush(s);
    }
  }

  /** 다른 선수들의 차를 마당 끝에 비스듬히 세워요. 코는 길 쪽이에요. */
  private park(road: Road) {
    const { yard } = road;
    this.guests.userData.s = yard ? (yard.from + yard.to) / 2 + 13 : Infinity;
    if (!yard) return;
    for (const [i, car] of this.guests.children.entries()) {
      const p = road.at((yard.from + yard.to) / 2 + GUESTS[i][2]), lat = yard.side * 10.6, y = (d: number, a: number) => ground(road, p.s + d, lat + a).y;
      car.position.copy(frame(p, lat)(0, 0)).setY((y(-1.2, 0) + y(1.2, 0)) / 2 - SUNK);
      car.rotation.set(0, -p.psi + yard.side * 1.02, Math.atan((y(1.2, 0) - y(-1.2, 0)) / 2.4) * yard.side, 'YXZ');
    }
  }

  update(dt: number, now: number, drive: Drive) {
    this.group.visible = drive.mode === 'sprint';
    if (!this.group.visible) return;
    this.crowd.update(dt, now, drive);
    const s = drive.spot.s;
    for (const mesh of this.sections.children) mesh.visible = (this.hasGate || !mesh.userData.isGate) && Math.abs(mesh.userData.s - s) < (mesh.userData.s === SPRINT ? 270 : 180);
    this.guests.visible = this.hasGuests && Math.abs(this.guests.userData.s - s) < 180;
    this.face.visible = this.hasGate && s < 120;
    if (this.face.visible) {
      this.setClock(Math.max(0, Math.ceil(this.crew ? -this.crew.clock() : drive.wait)));
    }
  }
}
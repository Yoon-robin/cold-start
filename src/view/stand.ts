import * as THREE from 'three';
import { clamp, smoothstep } from '../sim/random.ts';
import type { Room } from './shots.ts';

/** 차에 타는 데 걸리는 시간(초)과, 문을 지나 차 안으로 바뀌는 때(0..1) */
export const BOARD = 0.95;
const DOORWAY = 0.52;
/** 타기 시작해서 문이 닫힐 때까지(초) */
export const SHUT = BOARD * DOORWAY;
/**
 * 타기 전에 출발선을 보여 주는 중계 화면. long(초) 동안 from에서 to로 옮겨 가며 look을 봐요. 자리는 차에서 본 좌표, tan은 세로 시야 절반의 탄젠트예요.
 * 마지막 컷은 운전석 문 앞에서 끝나야 차에 타는 길로 이어져요.
 */
const CUTS = [
  { long: 2.6, from: [1.9, 2.9, 10.5], to: [0.8, 1.9, 7.4], look: [-2.4, 1.9, -12], tan: 0.36 },
  { long: 2.1, from: [-3.5, 0.62, -5.2], to: [-2.7, 1, -1.6], look: [0, 0.78, -0.3], tan: 0.4 },
] as const;
const CUTS_LONG = CUTS.reduce((sum, { long }) => sum + long, 0);
/** 중계 화면이 시작되고 운전석에 앉을 때까지(초) */
export const OPENING = CUTS_LONG + BOARD;
/** 메뉴에서 차와 둘레가 담겨야 하는 크기의 절반(m). LENS는 세로 시야 절반의 탄젠트예요. */
const FIT = { w: 2.44, h: 1.24 } as const, LENS = 0.437;

/** 차에서 본 카메라의 자리와 방향. tan은 세로 시야 절반의 탄젠트, shift는 화면을 민 만큼이에요. */
export interface Pose { at: THREE.Vector3; turn: THREE.Quaternion; tan: number; shift: { x: number; y: number } }

const ease = (t: number) => t * t * (3 - 2 * t);
/** room 안에 차가 담기는 거리(m)와 렌즈 */
function fit(room: Room, aspect: number): { far: number; tan: number } {
  const need = Math.max(FIT.h / room.h, FIT.w / (room.w * aspect)), far = clamp(need / LENS, 6.23, 11);
  return { far, tan: need / far };
}

/** 여는 동안 보이는 불 꺼진 차의 사진(public/night.webp, night-tall.webp)을 찍은 구도. 메뉴의 구도보다 조금 넓어서, 메뉴가 열릴 때 다가가며 맞아요. tools/cover.mjs도 이 값으로 찍어요. */
export const NIGHT = {
  wide: { width: 1600, height: 900, room: { x: 0, y: 0.14, w: 1, h: 0.46 } },
  tall: { width: 412, height: 892, room: { x: 0.03, y: 0.09, w: 0.94, h: 0.55 } },
} as const;
type Picture = { width: number; height: number; room: Room };

/** 화면을 꽉 채운(object-fit: cover) 사진을 얼마나 키우고(scale) 옮기면(px) 사진 속 차가 room에 설 차와 겹치는지. 사진 밖이 보일 만큼은 줄이거나 옮기지 않아요. */
export function fitPicture(picture: Picture, room: Room, width: number, height: number): { scale: number; x: number; y: number } {
  const cover = Math.max(width / picture.width, height / picture.height), w = picture.width * cover, h = picture.height * cover;
  const scale = Math.max((height * fit(picture.room, picture.width / picture.height).tan) / (h * fit(room, width / height).tan), width / w, height / h);
  const slide = (at: number, long: number, from: number, size: number) => { const free = Math.max(0, (size * scale - long) / 2); return clamp((at - 0.5) * long - (from - 0.5) * size * scale, -free, free); };
  const middle = (r: Room) => [r.x + r.w / 2, r.y + r.h / 2] as const, [px, py] = middle(picture.room), [x, y] = middle(room);
  return { scale, x: slide(x, width, px, w), y: slide(y, height, py, h) };
}

/** 메뉴에서 차를 밖에서 보여 주다가, 출발을 누르면 문을 지나 운전석으로 들어가요. 자리는 모두 차에서 본 좌표예요. */
export class Stand {
  /** 타기 시작한 뒤 지난 시간. 아직 밖에 서 있으면 null */
  private boarding: number | null = null;
  /** 중계 화면이 시작된 뒤 지난 시간. 안 보여 주는 동안에는 null */
  private opening: number | null = null;
  private from: Pose | null = null;
  private now = 0;
  private readonly side: 1 | -1;
  private readonly isStill: boolean;

  /** side는 카메라가 서는 쪽(1이 오른쪽) */
  constructor(side: 1 | -1, isStill: boolean) { this.side = side; this.isStill = isStill; }

  get isBoarding(): boolean { return this.boarding !== null; }
  /** 차에 타요. hasOpening이면 출발선의 중계 화면부터 보여 줘요. */
  board(hasOpening = false): void { if (hasOpening) this.opening = 0; else this.boarding ??= 0; }
  get isOpening(): boolean { return this.opening !== null; }
  /** 중계 화면이 끝날 때까지 남은 시간(초) */
  get openingLeft(): number { return this.opening === null ? 0 : CUTS_LONG - this.opening; }
  /** 지금 몇 번째 컷인지. 바뀌는 장에서는 번짐을 끊어요. */
  get cut(): number { let t = this.opening ?? 0; return CUTS.findIndex(({ long }) => (t -= long) < 0); }
  /** 중계 화면을 건너뛰고 바로 타요. */
  skip(): void { this.opening = null; this.boarding ??= 0; }
  get isOver(): boolean { return this.boarding !== null && this.boarding >= BOARD; }
  /** 아직 문을 지나지 않았는지 */
  get isOutside(): boolean { return this.boarding === null || this.boarding < BOARD * DOORWAY; }
  /** 문을 지나는 순간은 어두워서, 차 밖과 안이 바뀌는 것이 보이지 않아요. */
  get light(): number { return this.boarding === null ? 1 : smoothstep(0.02, 0.17, Math.abs(this.boarding / BOARD - DOORWAY)); }

  update(dt: number): void {
    this.now += dt;
    if (this.boarding !== null) this.boarding += dt;
    if (this.opening !== null && (this.opening += dt) >= CUTS_LONG) this.skip();
  }

  /** 중계 화면의 지금 자리. 세로 화면에서는 옆이 좁아서 그만큼 넓혀 봐요. */
  show(aspect: number): Pose {
    const n = Math.max(0, this.cut), { long, from, to, look, tan } = CUTS[n], t = this.opening! - CUTS.slice(0, n).reduce((sum, each) => sum + each.long, 0);
    const at = new THREE.Vector3(...from).lerp(new THREE.Vector3(...to), ease(clamp(t / long, 0, 1)));
    const turn = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(at, new THREE.Vector3(...look), new THREE.Vector3(0, 1, 0)));
    return this.from = { at, turn, tan: tan * Math.max(1, 1.1 / aspect), shift: { x: 0, y: 0 } };
  }

  /** 뒤쪽 옆에서 차와 그 앞의 길을 함께 봐요. 아주 천천히 맴돌아요. */
  watch(room: Room, aspect: number): Pose {
    const sway = this.isStill ? 0 : 1, { far, tan } = fit(room, aspect);
    const around = 0.534 + Math.sin(this.now * 0.085) * 0.091 * sway, at = new THREE.Vector3(Math.sin(around) * far * this.side, 1.02 + far * 0.044 + Math.sin(this.now * 0.061 + 1) * 0.084 * sway, Math.cos(around) * far);
    const turn = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(at, new THREE.Vector3(0, 0.75, .316), new THREE.Vector3(0, 1, 0)));
    return { at, turn, tan, shift: { x: 0.5 - room.x - room.w / 2, y: 0.5 - room.y - room.h / 2 } };
  }

  /** 밖에서 보던 자리에서 seat(운전자의 눈)까지 가는 길의 지금 자리 */
  enter(outside: Pose, seat: Pose): Pose {
    this.from ??= outside;
    const { from } = this, t = clamp(this.boarding! / BOARD, 0, 1), k = ease(t);
    // 운전석 창 바로 바깥을 지나는 굽은 길. 차 안으로 바뀐 다음에는 문 쪽에서 자리로 옮겨 앉아요.
    const door = seat.at.clone().add(new THREE.Vector3(-0.95, 0.12, 0.75));
    const at = t < DOORWAY
      ? new THREE.QuadraticBezierCurve3(from.at, new THREE.Vector3(-1.9, 1.35, 2.6), door).getPoint(ease(t / DOORWAY) * 0.5 + (t / DOORWAY) ** 2 * 0.5)
      : seat.at.clone().add(new THREE.Vector3(-0.16, 0.03, 0.2).multiplyScalar((1 - (t - DOORWAY) / (1 - DOORWAY)) ** 3));
    return {
      at, turn: from.turn.clone().slerp(seat.turn, k), tan: from.tan + (seat.tan - from.tan) * k,
      shift: { x: from.shift.x * (1 - k), y: from.shift.y * (1 - k) },
    };
  }
}

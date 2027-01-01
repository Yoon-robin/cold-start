import { PAINTS } from '../net/paints.ts';
import type { Drive } from '../sim/drive.ts';
import { START, STEP, type Road } from '../sim/road.ts';
import { findMark, stayAhead } from '../sim/trace.ts';
import type { Friend } from '../view/friends.ts';

type Position = { x: number; z: number; psi: number };
export const tint = (grade: number) => grade < 3 ? 'lamp' : grade < 5 ? 'amber' : 'snow';

/** 지름 200인 원에서 차 앞 260 m가 위 끝에 닿아요. 길은 -z 쪽으로 나아가요. */
export function project({ x: originX, z: originZ, psi }: Position) {
  const c = Math.cos(psi) * 136 / 260, s = Math.sin(psi) * 136 / 260;
  return (p: Pick<Position, 'x' | 'z'>): [number, number] | null => {
    const dx = p.x - originX, dz = p.z - originZ;
    const x = dx * c + dz * s, y = 36 + dz * c - dx * s;
    return x * x + y * y > 10000 ? null : [100 + x, 100 + y];
  };
}

const STRIDE = 3;
/** 차가 움직여도 굽이가 흔들리지 않게 6 m 간격을 길에 고정해요. */
export function windowOf(road: Road, s: number, end: number) {
  const from = Math.max(0, Math.ceil((s - 60 - START) / (STEP * STRIDE)) * STRIDE);
  const to = Math.min(road.samples.length - 1, Math.floor((Math.min(end, s + 260) - START) / STEP));
  return [from, to] as const;
}

const paints = PAINTS.map((n) => '#' + n.toString(16).padStart(6, '0'));

export interface Field { friends: readonly Friend[]; clock: number }

export function createMap(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext('2d')!, style = getComputedStyle(canvas);
  const color = (name: string) => style.getPropertyValue('--' + name).trim();
  const snow = color('snow'), night = color('night'), lamp = color('lamp'), ice = color('ice'), amber = color('amber');
  const shades = { snow, lamp, amber };
  const fog = ctx.createLinearGradient(0, -12, 0, 45);
  fog.addColorStop(0, '#fff0');
  fog.addColorStop(1, snow);
  const edge = ctx.createRadialGradient(100, 100, 86, 100, 100, 100);
  edge.addColorStop(0, '#000');
  edge.addColorStop(1, '#0000');
  new ResizeObserver(([entry]) => {
    const size = Math.round(entry.contentRect.width * Math.min(2, devicePixelRatio));
    canvas.width = canvas.height = size;
    ctx.setTransform(size / 200, 0, 0, size / 200, 0, 0);
    ctx.lineJoin = 'round';
    ctx.strokeStyle = night;
    ctx.textAlign = 'center';
    ctx.font = '24px "Cold Start"';
  }).observe(canvas);

  const marker = (x: number, y: number, paint: string, radius = 0) => {
    ctx.beginPath();
    if (radius) ctx.arc(x, y, radius, 0, 2 * Math.PI);
    else {
      ctx.moveTo(x, y - 12);
      ctx.lineTo(x + 10, y + 10);
      if (paint === snow) ctx.lineTo(x, y + 6);
      ctx.lineTo(x - 10, y + 10);
      ctx.closePath();
    }
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.fillStyle = paint;
    ctx.fill();
  };
  let ahead = 0, marked = -1, side = 1, age = 0;
  return (drive: Drive, dt: number, field: Field | null, trace?: readonly number[], guide?: readonly number[]) => {
    const { road, car, spot: { s }, end } = drive, point = project(car);
    const corner = road.notes.find(n => n.kind === 'corner' && (n.s + n.end) / 2 >= s && n.s < end);
    const grade = corner?.kind === 'corner' ? corner.grade : 6;
    const shade = shades[tint(grade)];
    ctx.clearRect(0, 0, 200, 200);
    // 이미 만든 길만 읽고, 테두리와 안쪽 선에 같은 좌표를 써요.
    const [first, last] = windowOf(road, s, end);
    const points: ReturnType<typeof point>[] = [];
    ctx.beginPath();
    ctx.lineWidth = 15;
    for (let i = first; i <= last; i += STRIDE) {
      const xy = point(road.samples[i]);
      if (xy) {
        if (points.at(-1)) ctx.lineTo(...xy);
        else ctx.moveTo(...xy);
      }
      points.push(xy);
    }
    ctx.stroke();
    ctx.lineWidth = 9;
    ctx.beginPath();
    let ink = snow, tunnel = false;
    ctx.strokeStyle = ink;
    for (let i = 0; i < points.length; i++) {
      const xy = points[i];
      if (!xy) continue;
      const p = road.samples[first + STRIDE * i], previous = points[i - 1];
      const next = p.ice > .5 ? ice : corner && p.s >= corner.s && p.s <= corner.end ? shade : snow;
      const dashed = p.tunnel > .5;
      if (ink !== next || dashed !== tunnel) {
        ctx.stroke();
        ctx.beginPath();
        if (previous) ctx.moveTo(...previous);
        ctx.setLineDash(dashed ? [8, 5] : []);
        tunnel = dashed;
        ink = next;
        ctx.strokeStyle = ink;
      }
      if (previous) ctx.lineTo(...xy);
      else ctx.moveTo(...xy);
    }
    ctx.stroke();
    if (tunnel) ctx.setLineDash([]);
    ctx.strokeStyle = night;
    if (drive.mode === 'endless' && drive.lead < 130) {
      const p = road.at(s - drive.lead), xy = point(p);
      if (xy) {
        ctx.save();
        // 멀리서는 옅게 스며 나와요.
        ctx.globalAlpha = Math.min(1, (130 - drive.lead) / 35);
        ctx.translate(...xy);
        ctx.rotate(p.psi - car.psi);
        ctx.fillStyle = fog;
        ctx.fillRect(-200, -12, 400, 220);
        ctx.restore();
      }
    }
    if (corner && (corner.s + corner.end) / 2 <= Math.min(end, s + 260)) {
      const xy = point(road.at((corner.s + corner.end) / 2));
      if (xy) {
        const [x, y] = xy;
        // 차가 옆으로 미끄러지면 꼭짓점이 화살표 옆까지 와요.
        const sideAt = (x: number) => (x > 150 || (x > 50 && x < 100) ? -1 : 1);
        // 경계에 걸친 굽이의 숫자가 이쪽저쪽으로 건너뛰지 않게, 확실히 넘어갔을 때만 옮겨요.
        if (marked !== corner.s || (sideAt(x - 10) !== side && sideAt(x + 10) !== side)) side = sideAt(x);
        age = marked === corner.s ? age + dt : 0;
        marked = corner.s;
        ctx.fillStyle = shade;
        ctx.lineWidth = 4;
        ctx.globalAlpha = Math.min(1, age / 0.3);
        ctx.strokeText(String(grade), x + side * 23, y + 8);
        ctx.fillText(String(grade), x + side * 23, y + 8);
        ctx.globalAlpha = 1;
      }
    }
    if (end - s <= 260) {
      const xy = point(road.at(end));
      if (xy) marker(...xy, lamp);
    }
    const dot = (mark: { s: number; lat: number } | null, paint: string) => {
      if (!mark || mark.s < s - 60 || mark.s > s + 260) return;
      const p = road.at(mark.s);
      const xy = point({ x: p.x + mark.lat * Math.cos(p.psi), z: p.z + mark.lat * Math.sin(p.psi) });
      if (xy) marker(...xy, paint, 7);
    };
    ahead = guide ? stayAhead(guide, drive.time ? ahead : 0, drive.distance, dt) : 0;
    const rival = guide ?? trace;
    if (rival) dot(findMark(rival, guide ? ahead : drive.time), lamp);
    if (field) for (const { id, follower } of field.friends) dot(follower.guess(field.clock), paints[id]);
    marker(100, 136, snow);
    // 가장자리로 갈수록 옅어져요. CSS 마스크는 장마다 다시 씌워서 비싸요.
    ctx.globalCompositeOperation = 'destination-in';
    ctx.fillStyle = edge;
    ctx.fillRect(0, 0, 200, 200);
    ctx.globalCompositeOperation = 'source-over';
  };
}

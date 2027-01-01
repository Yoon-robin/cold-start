import { Drive, type Course, type Mode } from '../src/sim/drive.ts';
import { START, STEP } from '../src/sim/road.ts';

/** 길의 s(m)에서 lat(m)만큼 비켜 speed(m/s)로 달리던 차. turn(rad)만큼 길에서 돌아서 있어요. */
export function placeAt(course: Course, s: number, lat: number, speed: number, mode: Mode = 'endless', turn = 0): Drive {
  const drive = new Drive(mode, course);
  drive.road.extend(s + 300);
  const p = drive.road.at(s);
  Object.assign(drive.car, { x: p.x + Math.cos(p.psi) * lat, z: p.z + Math.sin(p.psi) * lat, psi: p.psi + turn, vx: speed, gear: 2, rollFront: speed, rollRear: speed });
  drive.spot = drive.road.locate(drive.car.x, drive.car.z, Math.round((s - START) / STEP));
  drive.started = true;
  return drive;
}

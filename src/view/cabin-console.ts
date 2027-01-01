import * as THREE from 'three';
import { smoothstep } from '../sim/random.ts';
import { dial, face, group, pad, part, range, shell, skin, type Point } from './cabin-parts.ts';
import type { Finishes } from './cabin-finish.ts';

const labels = ['LIGHT', 'WIPER', 'HEAT', 'FAN', 'IGN', 'START', 'FUEL', 'STAGE', 'ALS', 'RADIO', 'AUX', 'PUMP', 'MAP', 'RESET'];
const white = '#dfe6e2', green = '#7fc79c', amber = '#e0a44a';
const trip = (m: number) => (m/1000).toFixed(2);
function clock(s: number) {
  const tenths = Math.floor(s * 10);
  return Math.floor(tenths / 600) + ':' + ((tenths % 600) / 10).toFixed(1).padStart(4, '0');
}

export interface Readout {
  now: number; gear: number; kmh: number; rpm: number;
  wait?: number; distance?: number; time?: number;
}

/** 화면 그림 한 변의 점 수. 아래의 좌표는 768을 기준으로 적어요. */
const SIZE = 512;

export function displays(m: Finishes) {
  // 그래픽 장치에 그린 그림을 질감으로 옮기면 그때마다 20 ms씩 멈춰요. 그래서 이 그림은 메모리에 그려요.
  const layer = () => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = SIZE;
    const g = canvas.getContext('2d', { willReadFrequently: true })!;
    g.scale(SIZE / 768, SIZE / 768);
    return { canvas, g };
  };
  const { canvas, g } = layer();
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  const material = m.screen(map);
  const text = (value: string, x: number, y: number, size: number, color = white, width = 720, on = g) => {
    const g = on;
    g.fillStyle = color;
    g.textAlign = 'center';
    g.font = 'bold '+size+'px Arial, sans-serif';
    g.fillText(value, x, y, width);
  };
  // 안 바뀌는 글자와 유리에 비친 빛은 한 번만 그려 두고 얹어요.
  const under = layer(), glass = layer();
  under.g.fillStyle = '#030608';
  under.g.fillRect(0, 0, 768, 768);
  text('km/h', 145, 355, 43, green, 720, under.g);
  text('RPM', 630, 263, 35, green, 720, under.g);
  labels.forEach((label, i) => text(label, 471+82*(i%4), 553+41*Math.floor(i/4), 20, '#98a5ac', 79, under.g));
  text('E', 652, 735, 57, '#ff3a24', 720, under.g);
  // 비스듬히 보는 화면은 구석이 어둡고, 보호 유리에 앞유리의 빛이 비스듬히 비쳐요.
  const fade = glass.g.createRadialGradient(350, 260, 90, 384, 280, 470), glare = glass.g.createLinearGradient(120, 0, 620, 520);
  fade.addColorStop(0, '#0000'); fade.addColorStop(1, '#000a');
  glare.addColorStop(0, '#a9bccb2e'); glare.addColorStop(.45, '#a9bccb12'); glare.addColorStop(.5, '#a9bccb05'); glare.addColorStop(1, '#a9bccb10');
  glass.g.fillStyle = fade; glass.g.fillRect(0, 54, 768, 440);
  glass.g.fillStyle = glare; glass.g.fillRect(0, 0, 768, 768);
  let next = -Infinity, title = '', waiting = false, goUntil = -Infinity, water = 78;
  return {
    material,
    radio(value: string | null) { title = value ?? ''; },
    reset() { next = goUntil = -Infinity; waiting = false; water = 78; },
    update(state: Readout, dt: number, isShown: boolean) {
      const { now, gear, kmh, wait = 0, distance = 0, time = 0 } = state;
      const rpm = state.rpm * 1.043 + 1113;
      // 물 온도는 따로 모의하지 않아서 회전수에 따라 천천히 데워요.
      water+=(75+rpm*.0026-water)*(1-Math.exp(-dt/22));
      if (waiting && !wait) goUntil = now+.9;
      waiting = wait>0;
      if (now<next || !isShown) return;
      next = now+1/15;
      g.drawImage(under.canvas, 0, 0, 768, 768);
      for (let i = 0;i<10;i++) {
        g.fillStyle = rpm >= 4500 + 370*i ? i < 4 ? green : i < 8 ? '#ff3721' : '#438cff' : '#172029';
        g.fillRect(41+i*72, 10, 38, 26);
      }
      for (let i = 0;i<40;i++) {
        g.fillStyle = rpm > 200*i ? i < 30 ? green : amber : '#233039';
        g.fillRect(30+i*18, 70, 15, 32);
      }
      const go = !waiting && now<goUntil;
      const digit = waiting && wait <= 5 ? String(Math.ceil(wait)) : go ? 'GO' : gear < 0 ? 'R' : String(gear + 1);
      text(digit, 382, 381, go ? 139 : 314, go ? green : waiting ? amber : white, 236);
      text(String(Math.round(Math.abs(kmh))), 145, 299, 126, white, 224);
      text(String(Math.round(rpm)), 630, 218, 66);
      text(Math.round(water)+'°C', 630, 350, 58, amber);
      text(trip(distance)+' km', 166, 458, 45, green);
      text(clock(time), 602, 458, 52);
      text('TRIP   '+trip(distance)+' km', 210, 596, 54, amber, 397);
      text(title, 210, 654, 30, white, 398);
      g.drawImage(glass.canvas, 0, 0, 768, 768);
      map.needsUpdate = true;
    }
  };
}

/** 대시보드 윗판. 계기판 위는 덮개처럼 솟아 앞으로 나오고, 앞 끝은 둥글게 말려 들어가요. */
export function buildTop() {
  const across = range(40).map((t) => -800 + 1600 * t), lip = 27;
  const swell = (x: number, at: number, wide: number) => 1 / (1 + ((x - at) / wide) ** 6);
  const at = (x: number, t: number): Point => {
    const cowl = swell(x, -370, 176), tray = swell(x, 395, 290);
    const end = -580 + 98 * cowl + 14 * tray;
    return [x, 860 + 10 * (1 - (x / 800) ** 2) + 47 * cowl * smoothstep(0.05, 0.8, t) + 13 * tray * smoothstep(0.35, 0.62, t), -1004 + (end + 1004) * t];
  };
  return skin([
    ...range(13).map((t) => across.map((x) => at(x, t))),
    ...range(6).slice(1).map((t) => across.map((x): Point => { const [, y, z] = at(x, 1), a = t * 2.1; return [x, y - lip * (1 - Math.cos(a)), z + lip * Math.sin(a)]; })),
    across.map((x): Point => [x, at(x, 1)[1] - 62, -612]),
  ]);
}

export function dashboard(body: THREE.Group, m: Finishes, display: THREE.Material) {
  const screen = (parent: THREE.Group, w: number, h: number, z: number, x: number, y: number, a: number, b: number) =>
    part(parent, display, face(w, h, 2, x/768, 1-(y+b)/768, (x+a)/768, 1-y/768).translate(0, 0, z));
  const screw = (parent: THREE.Group, x: number, y: number, z: number) => {
    part(parent, m.metal, dial([[5, 0], [5, 1], [4, 2], [0, 2]], 10).translate(x, y, z), 0x5d6168);
    part(parent, m.trim, new THREE.BoxGeometry(7, 1, 1).rotateZ(x*.1).translate(x, y, z+2), 0x161820);
  };
  part(body, m.carbon, pad(1580, 277, 329, 35, 9).translate(0, 697, -766), 0x35373d);
  part(body, m.suede, buildTop(), 0x28292c);
  for (const x of [-668, -92, 470, 690]) {
    const vent = group(body, x, 762, -602);
    part(vent, m.trim, dial([[41, 0], [41, 7], [37, 10], [33, 7], [31, -14]], 16), 0x23252a);
    for (const y of [-16, 0, 16]) part(vent, m.trim, new THREE.BoxGeometry(58 - Math.abs(y) * 0.6, 3, 20).rotateX(0.5).translate(0, y, -2), 0x1a1c20);
  }
  for (const x of [-726, -580, -172, 155, 519, 726]) screw(body, x, 812, -601);
  const lcd = group(body, -370, 823, -452, -.39);
  part(lcd, m.carbon, pad(222, 153, 44, 16, 5).translate(0, 3, -22), 0x26282d);
  part(lcd, m.trim, shell(192, 119, 6, [[0, 0], [1, 4], [4, 4], [6, 0]]), 0x16181b);
  part(lcd, m.cloth, pad(220, 8, 67, 4).translate(0, 77, -6), 0x15161a);
  for (const x of [-102, 102]) for (const y of [-53, 54]) screw(lcd, x, y, 0);
  screen(lcd, 180, 110, 1, 24, 54, 720, 440);
  screen(group(lcd, 0, 63), 138, 10, 1, 24, 3, 720, 40);
  part(body, m.trim, pad(155, 96, 157, 9).translate(-370, 773, -541), 0x181b20);
  const panel = group(body, 140, 707, -488, -.47, -.24);
  part(panel, m.carbon, pad(241, 315, 54, 19, 5).translate(0, 0, -27), 0x26292e);
  for (const x of [-106, 106]) for (const y of [-141, 141]) screw(panel, x, y, 0);
  const trip = group(panel, 0, 112);
  part(trip, m.trim, pad(162, 66, 15, 6), 0x101219);
  screen(trip, 149, 55, 8, 0, 521, 420, 155);
  labels.forEach((_, i) => {
    const key = group(panel, (i%4-1.5)*51, 47-45*Math.floor(i/4));
    screen(group(key, 0, 19), 39, 12, 1, 430+82*(i%4), 526+41*Math.floor(i/4), 82, 35);
    part(key, m.metal, dial([[14, 0], [14, 4], [12, 6], [10, 6], [10, 3]], 12), 0x3b3f46);
    if (i>=10) {
      part(key, m.metal, dial([[4, 1], [3, 21], [5, 23], [4, 26], [0, 26]], 8).rotateX(i%2?.52:-.48), 0xacafb2);
    } else {
      part(key, m.trim, dial([[10, 2], [10, 9], [9, 11], [0, 11]], 12), 0x292e38);
      part(key, m.glow, dial([[9, 11], [8, 11.5]], 16), i===5?0x9c2410: i===0||i===4?0x3f9468: i===7?0xb07a26:0x14171a);
      part(key, m.glow, new THREE.BoxGeometry(8, 2, 1).translate(0, 1, 11), 0x6d6f6a);
    }
  });
  const master = group(panel, 39, -103);
  part(master, m.metal, dial([[24, 0], [23, 6], [0, 6]], 16), 0x242630);
  part(master, m.trim, pad(14, 48, 25, 6).rotateZ(-.72).translate(0, 0, 17), 0x9b1a14);
  screen(group(panel, 87, -70), 27, 27, 1, 616, 676, 72, 82);
  part(panel, m.glow, new THREE.TorusGeometry(13, 1, 4, 18).translate(87, -70, 2), 0x6e1713);
  part(panel, m.metal, dial([[6, 0], [6, 27]], 8).translate(87, -107, 0), 0x898989);
  part(panel, m.trim, new THREE.TorusGeometry(16, 4, 6, 18).translate(87, -107, 27), 0x8f1a14);
}

import * as THREE from 'three';
import { createRng } from '../sim/random.ts';
import type { Finishes } from './cabin-finish.ts';
import { dial, face, group, pad, part, shell, TAU } from './cabin-parts.ts';
import { paint } from './textures.ts';

const GREEN = '#a2ffc5';
const KEY = 0x373738;
const GAP = 0x07080a;

export function vent(parent: THREE.Group, m: Finishes, w: number, h: number, side: number) {
  part(parent, m.rubber, pad(w, h, 14, 12, 2, 4), 0x121213);
  part(parent, m.trim, shell(w, h, 12, [[0, 4], [1, 8], [3, 10], [6, 10], [8, 8], [9, 2]], 4), 0x3b3b3b);
  const width = w - 31;
  part(parent, m.rubber, face(w - 14, h - 14, 6).translate(0, 0, 7.1), GAP);
  for (let i = 1; i < 8; i++) part(parent, m.trim, new THREE.BoxGeometry(1.7, h - 17, 4).translate((i / 8 - 0.5) * width - side * 6, 0, 8), 0x202021);
  for (let i = -2; i <= 2; i++) {
    const slat = new THREE.BoxGeometry(width - Math.abs(i) * 1.2, 2.4, 9).rotateX(-0.23);
    part(parent, m.trim, slat.translate(-side * 6, i * (h - 26) / 4, 10), 0x414140);
  }
  part(parent, m.trim, pad(20, 6, 6, 2).translate(-side * 4, 0, 16), 0x5c5b57);
  part(parent, m.metal, new THREE.BoxGeometry(15, 1.4, 1).translate(-side * 4, 0, 19), 0xb1b5ae);
  const x = side * (w / 2 - 14);
  part(parent, m.rubber, new THREE.CylinderGeometry(13, 13, 9, 18).rotateZ(Math.PI / 2).translate(x, 0, 4), 0x343331);
  for (let i = -3; i <= 3; i++) part(parent, m.trim, new THREE.BoxGeometry(8, 1, 1.7).translate(x, i * 3, 17 - i * i * 0.4), i ? 0x4c4c4d : 0xbec2b9);
  for (const y of [-1, 1]) part(parent, m.glow, new THREE.BoxGeometry(5, 1.25, 1).translate(x, y * 17, 9), 0x7f9984);
}

export function displays() {
  const map = paint(512, 256, g => {
    g.fillStyle = '#03100c'; g.fillRect(0, 0, 512, 256);
  });
  const g = (map.image as HTMLCanvasElement).getContext('2d')!;
  const material = new THREE.MeshBasicMaterial({ map, color: new THREE.Color(0.7, 0.88, 0.66) });
  const radio = (title: string | null) => {
    g.save();
    g.fillStyle = '#071a18'; g.fillRect(0, 128, 512, 128);
    g.fillStyle = '#79c49b'; g.font = 'bold 26px Arial';
    g.fillText(title ? 'TAPE    ▶' : 'FM 1     ST', 19, 163);
    for (let i = 0; i < 14; i++) g.fillRect(310 + i * 13, 158, 8, -(i % 3 ? 8 : 16));
    g.fillStyle = GREEN;
    g.font = title ? 'bold 50px "Malgun Gothic", sans-serif' : 'bold 70px Consolas, monospace';
    g.beginPath(); g.rect(14, 167, 483, 83); g.clip();
    if (title) g.fillText(title, 18, 230);
    else { g.fillText('95.9', 109, 234); g.font = 'bold 30px Arial'; g.fillText('MHz', 297, 232); }
    g.restore(); map.needsUpdate = true;
  };
  const clock = (h: number, min: number) => {
    g.fillStyle = '#02120e'; g.fillRect(0, 0, 512, 128);
    const digits = String(h).padStart(2,'0') + String(min).padStart(2,'0');
    g.save(); g.translate(79, 12); g.transform(1, 0, -0.085, 1, 0, 0);
    g.fillStyle = GREEN;
    for (const y of [30, 64]) g.fillRect(175, y, 12, 12);
    for (let i = 0; i < 4; i++) {
      const n = Number(digits[i]);
      const mask = [63, 6, 91, 79, 102, 109, 125, 7, 127, 111][n];
      const x = i * 85 + (i > 1 ? 29 : 0);
      for (const [j, [dx, dy, isVertical]] of [[6, 0, 0], [56, 6, 1], [56, 54, 1], [6, 96, 0], [0, 54, 1], [0, 6, 1], [6, 48, 0]].entries()) {
        g.fillStyle = mask & (1<<j) ? GREEN : '#0e261d';
        g.fillRect(x + dx, dy, isVertical ? 11 : 54, isVertical ? 45 : 10);
      }
    }
    g.restore(); map.needsUpdate = true;
  };
  radio(null);
  return { material, radio, clock };
}

function legends() {
  const rand = createRng(57);
  const map = paint(1024, 512, g => {
    g.scale(4, 4); g.translate(128, 0);
    g.textAlign = 'center'; g.textBaseline = 'middle';
    const label = (s: string, x: number, y: number, size = 5, color = '#9cc9aa') => {
      // 삼십 년 된 버튼의 불빛은 저마다 다르게 바랬어요.
      g.globalAlpha = 0.42 + 0.58 * rand();
      g.font = '600 ' + size + 'px Arial'; g.fillStyle = color; g.fillText(s, x, y);
      g.globalAlpha = 1;
    };
    for (const [i, s] of ['AM·FM','TAPE','1','2','3','4','5','6','SCAN','SEEK'].entries()) label(s, (i - 4.5) * 23, 8);
    for (const [i, s] of ['A/C','ECON','↻','FRESH','REAR'].entries()) label(s, (i - 2) * 43, 25, 5.5);
    for (const [i, s] of ['H','M',':00'].entries()) label(s, i * 21 - 21, 41, 6);
    label('△', 60, 41, 13,'#ffa997');
    label('◀◀', -94, 41); label('▶▶', -69, 41); label('▲', 99, 41, 7);
    label('VOL   PWR', -91, 56); label('TUNE', 91, 56);
    label('AUTO REVERSE    •    HIGH BIAS', 0, 56, 4,'#b0b2a7');
    for (const s of [-1, 0, 1]) {
      const x = s * 77;
      for (let i = 0; i <= 20; i++) {
        const a = -3.74 + i * 0.217;
        g.fillStyle = s === -1 ? (i > 9 ? '#f77254' : '#6aafff') : '#87c69e';
        g.save(); g.translate(x, 99); g.rotate(a); g.fillRect(23, -0.75, i % 5 === 0 ? 4 : 2, 1.5); g.restore();
        if (i % 5 === 0 && s !== -1) label(s ? ['➜','↘','↓','↙','☷'][i / 5] : String(i / 5), x + Math.cos(a) * 31, 99 + Math.sin(a) * 31, 5.8);
      }
      label(['TEMP','FAN','MODE'][s + 1], x, 126, 4);
    }
  });
  return new THREE.MeshBasicMaterial({ map, alphaTest: 0.2, color: new THREE.Color(0.34, 0.38, 0.29) });
}

export function consolePanel(dash: THREE.Group, m: Finishes, display: THREE.Material) {
  const stack = group(dash, 26, 822, -473, -0.213, -0.11);
  const ink = legends();
  function print(w: number, h: number, x: number, y: number, z: number, u: number, v: number) {
    part(stack, ink, face(w, h, 0.2, (128 + u - w / 2) / 256, 1 - (v + h / 2) / 128, (128 + u + w / 2) / 256, 1 - (v - h / 2) / 128).translate(x, y, z));
  }
  part(stack, m.vinyl, pad(304, 435, 114, 38, 17, 6).translate(0, -138, -56), 0x323235);
  part(stack, m.rubber, pad(282, 402, 25, 24, 6, 5).translate(0, -135, -9), GAP);
  part(stack, m.trim, shell(284, 405, 26, [[0, -8], [0, 1], [2, 4], [5, 5], [8, 4], [10, 0]], 5).translate(0, -135, 0), 0x484747);
  part(stack, m.trim, pad(264, 115, 10, 16, 3).translate(0, 0, 2), 0x303133);
  for (const s of [-1, 1]) vent(group(stack, s * 64.5, -21, 4), m, 123, 63, s);
  part(stack, m.rubber, pad(94, 31, 11, 7, 2).translate(-19, 33, 5), GAP);
  part(stack, display, face(81, 21, 3, 0, 0.505, 1, 0.998).translate(-19, 33, 10.7));
  for (let i = 0; i < 3; i++) part(stack, m.trim, pad(19, 15, 9).translate(i * 21 + 42, 33, 9), KEY);
  print(62, 12, 63, 33, 13.7, 0, 41);
  part(stack, m.rubber, pad(41, 33, 9, 6).translate(-97, 33, 8), GAP);
  part(stack, m.trim, pad(36, 28, 10, 5, 2).translate(-97, 33, 10), 0x8c2824);
  print(21, 14, -97, 33, 15.3, 60, 41);

  part(stack, m.vinyl, pad(263, 105, 14, 9, 2).translate(0, -113, 2), 0x262727);
  part(stack, m.rubber, pad(146, 16, 5).translate(0, -77, 10), GAP);
  part(stack, m.trim, pad(139, 10, 4).translate(0, -77, 11), 0x171719);
  for (const x of [-108, -83, 99]) part(stack, m.trim, pad(23, 15, 8).translate(x, -77, 11), KEY);
  print(49, 11, -95.5, -77, 15.25, -81.5, 41); print(18, 11, 99, -77, 15.25, 99, 41);
  part(stack, m.rubber, pad(123, 36, 7, 5).translate(0, -113, 11), GAP);
  part(stack, display, face(111, 27, 2, 0, 0.002, 1, 0.496).translate(0, -113, 14.65));
  print(115, 8, 0, -90, 10, 0, 56);
  for (const s of [-1, 1]) print(40, 9, s * 91, -137, 10, s * 91, 56);
  function knob(x: number, y: number, r: number, a: number) {
    const knob = group(stack, x, y, 9);
    knob.rotation.z = a;
    part(knob, m.rubber, dial([[r + 3, 0], [r + 3, 2], [r + 2, 4], [r, 5], [r, 17], [r - 1, 19], [r - 3, 20], [0, 20]], 28), 0x242426);
    part(knob, m.metal, dial([[r, 16], [r + 0.2, 17], [r - 0.6, 18]], 28), 0x7b7a76);
    part(knob, m.trim, dial([[r - 3, 20], [r - 4, 21], [0, 21]], 28), 0x414040);
    part(knob, m.glow, new THREE.BoxGeometry(2, 7, 1).translate(0, r - 6, 21.3), 0xbddeb0);
    for (let i = 0; i < 20; i++) part(knob, m.trim, new THREE.BoxGeometry(1.1, 1.4, 9).translate(0, r, 10).rotateZ(i * TAU / 20), 0x383739);
  }
  knob(-92, -113, 16, 1.12); knob(92, -113, 15, -0.73);
  for (let i = 0; i < 10; i++) part(stack, m.trim, pad(21, 14, 8, 2, 1, 1).translate((i - 4.5) * 23, -151, 12), KEY);
  print(230, 12, 0, -151, 16.3, 0, 8);

  part(stack, m.vinyl, pad(263, 115, 14, 9, 2).translate(0, -225, 2), 0x2b2a2b);
  for (let i = 0; i < 5; i++) {
    const x = (i - 2) * 43;
    part(stack, m.trim, pad(40, 16, 9, 3, 1, 1).translate(x, -183, 12), KEY);
    part(stack, m.glow, new THREE.BoxGeometry(7, 1.4, 1).translate(x, -178, 16.7), i === 3 ? 0xff9a21 : 0x152820);
  }
  print(218, 12, 0, -184, 16.8, 0, 25);
  print(252, 64, 0, -236, 9.5, 0, 96);
  knob(-77, -239, 20, -1.36); knob(0, -239, 20, 0); knob(77, -239, 20, -1);
  part(stack, m.trim, pad(261, 45, 12, 8, 3).translate(0, -308, 4), 0x373638);
  part(stack, m.rubber, pad(135, 10, 10, 4, 1).translate(0, -302, 11), 0x151414);
}

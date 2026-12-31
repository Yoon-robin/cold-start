import * as THREE from 'three';
import { paint } from './textures.ts';
import { dial, face, group, part, shell, skin, TAU } from './cabin-parts.ts';
import type { Finishes } from './cabin-finish.ts';

export const SWEEP = 248 * Math.PI / 180;
const IVORY = '#edffe0', MINT = '#91e4b1', RED = '#ff5532';
const WIDTH = 394, HEIGHT = 148, OFFSET = 69;

function scales() {
  return paint(WIDTH * 4, HEIGHT * 4, g => {
    g.scale(4, 4);
    g.translate(WIDTH / 2, HEIGHT / 2);
    g.fillStyle = '#030609';
    g.fillRect(-200, -75, 400, 150);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    const label = (text: string, x: number, y: number, size: number, color = IVORY) => {
      g.fillStyle = color;
      g.font = '500 ' + size + 'px Arial, sans-serif';
      g.fillText(text, x, y);
    };
    const arc = (r: number, a: number, b: number, color: string, width: number) => {
      g.beginPath(); g.arc(0, 0, r, a, b);
      g.strokeStyle = color; g.lineWidth = width; g.stroke();
    };
    const mark = (a: number, r: number, len: number, width: number, color: string) => {
      g.save(); g.rotate(a);
      g.fillStyle = color; g.fillRect(r - len, -width / 2, len, width); g.restore();
    };
    for (const s of [-1, 1]) {
      g.save(); g.translate(s * OFFSET, 0);
      const shade = g.createRadialGradient(0, -10, 10, 0, 0, 66);
      shade.addColorStop(0,'#0b0f0f'); shade.addColorStop(0.8,'#060b0a'); shade.addColorStop(1,'#000c08');
      g.fillStyle = shade; g.beginPath(); g.arc(0, 0, 65, 0, TAU); g.fill();
      const start = -(Math.PI + SWEEP) / 2;
      const count = s < 0 ? 40 : 50;
      arc(58.6, start, start + SWEEP,'#72a790', 0.56);
      if (s < 0) arc(57, start + SWEEP * 0.8125, start + SWEEP, RED, 4.6);
      for (let i = 0; i <= count; i++) {
        const a = start + i / count * SWEEP, major = i % 5 === 0;
        const color = s < 0 && i >= 33 ? RED : major ? IVORY : MINT;
        mark(a, 59, major ? 8.7 : 4.2, major ? 1.75 : 0.91, color);
        if (major) label(String(s < 0 ? i / 5 : i * 4), 41 * Math.cos(a), 41 * Math.sin(a) + 0.4, s < 0 ? 11.9 : 10.4, color);
      }
      label(s < 0 ? '×1000 r/min' : 'km/h', 0, s < 0 ? 27 : -18, 6.8, MINT);
      if (s > 0) {
        g.fillStyle = '#010406'; g.fillRect(-23, 21, 46, 12);
        '087324'.split('').forEach((c, i) => {
          g.fillStyle = '#1d2a25'; g.fillRect(-21.5 + i * 7.3, 22, 6.6, 10);
          label(c, -18.3 + i * 7.3, 27.6, 8.2,'#c8d7b0');
        });
        label('km', 0, 37, 4.8, MINT);
      }
      g.restore();
      g.save(); g.translate(s * 163, 12); g.scale(0.9, 0.9);
      const a0 = -2.5, da = 1.86;
      arc(28, a0, a0 + da, MINT, 1.1);
      arc(27, s < 0 ? a0 + da - 0.3 : a0, s < 0 ? a0 + da : a0 + 0.3, RED, 2.7);
      for (let i = 0; i <= 4; i++) mark(a0 + da * i / 4, 28, i % 2 ? 3 : 6, 1.5, IVORY);
      label(s < 0 ? 'C' : 'E', -20, -8, 7.4); label(s < 0 ? 'H' : 'F', 20, -8, 7.4);
      mark(s < 0 ? -1.72 : -1.16, 24, 28, 1.8,'#ff8954');
      arc(2, 0, TAU,'#47483e', 4);
      if (s > 0) {
        g.fillStyle = MINT; g.fillRect(-4, 7, 7, 10); g.fillRect(-5, 17, 9, 1);
        g.fillStyle = '#06110d'; g.fillRect(-3, 8, 5, 3);
        g.strokeStyle = MINT; g.lineWidth = 1; g.beginPath(); g.moveTo(3, 11); g.bezierCurveTo(8, 11, 3, 16, 6, 16); g.lineTo(6, 10); g.lineTo(4, 8); g.stroke();
      } else {
        g.fillStyle = MINT; g.fillRect(-1, 6, 2, 8); g.fillRect(0, 7, 3, 1); g.fillRect(0, 10, 3, 1);
        g.beginPath(); g.arc(0, 14, 2.5, 0, TAU); g.fill(); label('≈≈', 0, 19, 7, MINT);
      }
      g.restore();
    }
    g.save(); g.translate(0, -47);
    // 전조등과 열선 표시등은 검은 마스크 아래에서 따로 빛나요.
    g.strokeStyle = '#72ff94'; g.lineWidth = 1.7;
    g.beginPath(); g.moveTo(0, -5); g.bezierCurveTo(10, -6, 10, 6, 0, 5); g.closePath(); g.stroke();
    for (const y of [-4, 0, 4]) { g.beginPath(); g.moveTo(-2, y); g.lineTo(-8, y + 2); g.stroke(); }
    g.translate(0, 89);
    g.strokeStyle = '#ff9f35'; g.lineWidth = 1.3; g.strokeRect(-7, -4, 14, 9);
    for (const x of [-4, 0, 4]) { g.beginPath(); g.moveTo(x, 3); g.bezierCurveTo(x + 3, 0, x - 3, -3, x, -6); g.stroke(); }
    g.restore();
    for (const s of [-1, 1]) {
      g.save(); g.translate(s * 153, -35); g.scale(s, 1);
      g.fillStyle = '#162420'; g.fillRect(-8, -2, 9, 4);
      g.beginPath(); g.moveTo(0, -5); g.lineTo(7, 0); g.lineTo(0, 5); g.fill(); g.restore();
    }
    // 전구는 눈금판 위쪽 두 곳에만 있어서 멀어질수록 눈금이 어두워요. 오른쪽 전구는 더 낡았어요.
    g.globalCompositeOperation = 'multiply';
    for (const [x, near, half, end] of [[-92, '#fffdf2', '#8d9a8f', '#27302a'], [84, '#d9d2b6', '#6f7a70', '#1c2420']] as const) {
      const bulb = g.createRadialGradient(x, -46, 6, x, -30, 122);
      bulb.addColorStop(0, near); bulb.addColorStop(0.5, half); bulb.addColorStop(1, end);
      g.fillStyle = bulb; g.fillRect(x < 0 ? -200 : 0, -75, 200, 150);
    }
    // 덮개 안팎에서 한 번 더 비쳐 눈금 아래에 옅은 그림자가 하나 더 생겨요.
    g.globalCompositeOperation = 'lighter'; g.globalAlpha = 0.13;
    g.drawImage(g.canvas, -WIDTH / 2 + 1.5, -HEIGHT / 2 + 2.3, WIDTH, HEIGHT);
    // 낡은 덮개와 먼지에 빛이 번져 눈금마다 옅은 테가 있어요. 작게 줄였다 늘리면 흐린 그림이 돼요.
    const haze = document.createElement('canvas'), h = haze.getContext('2d')!;
    haze.width = 98; haze.height = 37;
    h.imageSmoothingQuality = 'high'; h.drawImage(g.canvas, 0, 0, 98, 37);
    g.globalAlpha = 0.34; g.imageSmoothingQuality = 'high';
    g.drawImage(haze, -WIDTH / 2, -HEIGHT / 2, WIDTH, HEIGHT);
  });
}

export function instruments(dash: THREE.Group, moving: THREE.Group, m: Finishes) {
  const panel = group(dash, -370, 845, -506, -0.343);
  part(panel, m.rubber, shell(439, 173, 76, [[6, -42], [0, -16], [0, 23], [3, 34], [6, 36], [13, 36], [17, 32], [22, 15], [26, -2]], 8), 0x222427);
  part(panel, m.trim, shell(412, 162, 55, [[0, 22], [2, 25], [5, 25], [8, 21], [10, -3]], 8), 0x121416);
  const marks = new THREE.MeshBasicMaterial({ map: scales(), color: new THREE.Color(0.7, 0.79, 0.64) });
  part(panel, marks, face(WIDTH, HEIGHT, 46));
  const lens = new THREE.MeshBasicMaterial({
    map: paint(512, 192, g => {
      const shade = g.createLinearGradient(0, 0, 42, 205);
      shade.addColorStop(0,'#030509'); shade.addColorStop(0.32,'#182327'); shade.addColorStop(0.34,'#12191e'); shade.addColorStop(0.6,'#06090d'); shade.addColorStop(1,'#192027');
      g.fillStyle = shade; g.fillRect(0, 0, 512, 192);
      const glare = g.createLinearGradient(0, 0, 485, 120);
      glare.addColorStop(0,'#d99f6638'); glare.addColorStop(0.18,'#c6d9ef00'); glare.addColorStop(0.8,'#8fafc200'); glare.addColorStop(1,'#adc3e41f');
      g.fillStyle = glare; g.fillRect(0, 0, 512, 192);
    }), transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
    blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor, side: THREE.FrontSide,
  });
  part(panel, lens, face(404, 154, 51).translate(0, 0, 19));
  const pointers = group(moving, -370, 845, -506, -0.343);
  function needle(x: number) {
    part(panel, m.trim, dial([[62, 0], [63, 7], [64, 9], [65.5, 9], [67, 7], [68, 0]], 56).translate(x, 0, 0), 0x37393a);
    part(panel, m.metal, dial([[63.3, 8], [64, 9.4], [64.8, 9.3]], 56).translate(x, 0, 0), 0x85847e);
    const pivot = group(pointers, x, 0, 5);
    const blade = skin([[[-2, -12, 0], [0, -12, 1.2], [2, -12, 0]], [[-0.88, 57, 0], [0, 57, 0.9], [0.88, 57, 0]]]);
    part(pivot, m.glow, blade, 0xff5a26);
    part(pivot, m.glow, new THREE.PlaneGeometry(0.84, 65).translate(0, 21, 1.24), 0xffd093);
    part(pivot, m.glow, dial([[7, 0], [7, 2], [6, 3], [0, 3]], 18), 0x30312e);
    part(pivot, m.glow, dial([[5, 3], [4.5, 3.5], [0, 3.5]], 18), 0x121418);
    return pivot;
  }
  return { tach: needle(-OFFSET), speed: needle(OFFSET), marks };
}

import { createRng } from '../sim/random.ts';
import { font } from './roadPaint.ts';
import { paint } from './textures.ts';

export function stopPaint() {
  return paint(1024, 512, g => {
    const rand = createRng(17), green = '#135449', ink = '#203239', paper = '#fff6dc', red = '#ac3423';
    function rect(c: string | CanvasGradient, x: number, y: number, w: number, h: number) {
      g.fillStyle = c;
      g.fillRect(x, y, w, h);
    }
    function label(s: string, x: number, y: number, h: number, w: number, c = ink) {
      g.font = font(h);
      g.fillStyle = c;
      g.fillText(s, x, y, w);
    }
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    rect('#c3d1c6', 0, 0, 768, 384);
    rect('#337774', 0, 228, 768, 156);
    rect(green, 0, 222, 768, 6);
    rect(ink, 188, 82, 186, 128);
    rect(paper, 192, 86, 178, 120);
    label('버스 운행 시간표', 281, 101, 18, 164, red);
    for (let i = 0; i < 5; i++) {
      rect('#7d9384', 194, 114 + i * 18, 174, 1);
      label(['읍내행    첫차    막차', '31    06:20    19:40', '32    07:40    20:10',
        '장날    08:20    17:50', '막골    10:10    16:30'][i], 281, 124 + 18 * i, 13, 166);
    }
    for (let i = 0; i < 4; i++) {
      const x = 394 + i * 61, y = [118, 105, 134, 87][i];
      rect(i === 1 ? '#ffd795' : paper, x, y, 52, 74);
      label(['알 림', '산불조심', '구 인', '1'][i], x + 26, y + 15, i === 3 ? 30 : 12, 49, red);
      for (let j = 0; j < 6; j++) rect(ink, x + 6, y + 32 + j * 6, 20 + rand() * 21, 2);
    }
    for (let i = 0; i < 6500; i++) rect('#48342116', rand() * 768, rand() * 384, rand() * 3, rand() ** 3 * 38);
    const shade = g.createRadialGradient(380, 50, 24, 380, 50, 410);
    shade.addColorStop(0, '#d8ffff55');
    shade.addColorStop(1, '#061526ee');
    rect(shade, 0, 0, 768, 384);
    rect(green, 128, 384, 288, 128);
    label('솔 고 개', 272, 449, 91, 258, paper);
    rect('#fbf8f4', 0, 384, 128, 128);
    for (let i = 0; i < 1800; i++) {
      const y = rand() ** 1.9;
      rect(i % 6 ? '#39261926' : '#1d1e240e', rand() * 126, 511 - y * 127, rand() * 2, -rand() * (i % 6 ? 3 : 42));
    }
    rect('#ffba19', 416, 384, 352, 128);
    label('제설작업중', 592, 451, 85, 331);
    rect('#135299', 768, 0, 256, 256);
    rect(paper, 775, 113, 242, 79);
    label('솔고개', 896, 155, 62, 204);
    label('버스정류장', 896, 211, 26, 158, paper);
    rect(paper, 849, 30, 94, 66);
    rect(ink, 857, 42, 78, 32);
    for (const x of [858, 920]) {
      rect(ink, x, 80, 14, 9);
      rect(paper, x, 94, 14, 11);
    }
    rect(red, 768, 256, 128, 128);
    label('커 피', 832, 299, 47, 114, paper);
    label('300원', 832, 352, 28, 110, '#ffd57a');
    rect('#ffc321', 768, 384, 256, 128);
    for (let x = 768; x < 1024; x++) for (let y = Math.abs(x - 896) * .84 % 70 - 70; y < 128; y += 70) {
      rect('#141416', x, 384 + Math.max(0, y), 1, Math.max(0, Math.min(34, 128 - y, 34 + y)));
    }
    for (let i = 0; i < 3300; i++) rect('#311d0b1a', rand() * 1024, 384 + rand() * 128, 1.5, rand() * 11);
    const haze = g.createRadialGradient(960, 320, 0, 960, 320, 62);
    ['#fff', '#ffffff6b', '#ffffff1a', '#ffffff04', '#fff0'].forEach((c, i) => haze.addColorStop(i / 4, c));
    rect(haze, 896, 256, 128, 128);
  });
}

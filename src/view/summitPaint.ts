import * as THREE from 'three';
import { createRng } from '../sim/random.ts';
import { font } from './roadPaint.ts';
import { paint } from './textures.ts';

export function plaster() {
  const map = paint(256, 256, g => {
    const rand = createRng(88);
    g.fillStyle = '#efeeed';
    g.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 2400; i++) {
      g.fillStyle = i < 2000 ? '#39201114' : '#5442370e';
      g.fillRect(rand() * 256, rand() * 256, rand() * 4, rand() * (i < 2000 ? 5 : 48));
    }
    const p = g.getImageData(0, 0, 256, 256);
    for (let i = 0; i < p.data.length; i += 4) {
      const v = (rand() - .5) * 67;
      for (let j = i; j < i + 3; j++) p.data[j] += v;
    }
    g.putImageData(p, 0, 0);
  });
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(.56, .56);
  return map;
}

export function shopfront() {
  return paint(1024, 448, g => {
    const rand = createRng(987);
    const cream = '#fff5cb', red = '#a0180f', green = '#124637', ink = '#371f16';
    function rect(c: string | CanvasGradient, x: number, y: number, w: number, h: number) {
      g.fillStyle = c;
      g.fillRect(x, y, w, h);
    }
    function label(s: string, x: number, y: number, h: number, w: number, c = cream) {
      g.font = font(h);
      g.fillStyle = g.strokeStyle = c;
      g.lineWidth = h * .024;
      g.strokeText(s, x, y, w);
      g.fillText(s, x, y, w);
    }
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    rect(cream, 0, 0, 128, 448);
    rect(red, 5, 5, 118, 438);
    rect(cream, 8, 8, 112, 432);
    [...'휴게소'].forEach((s, i) => label(s, 64, 67 + i * 108, 103, 101, red));
    rect(green, 5, 335, 118, 108);
    label('우 동', 64, 364, 46, 99);
    label('커 피', 64, 413, 46, 99);
    rect(green, 128, 0, 768, 104);
    rect('#dfa53e', 128, 94, 768, 4);
    g.beginPath();
    g.arc(199, 36, 20, 0, 7);
    g.fillStyle = '#ec5c26'; g.fill();
    g.fillStyle = cream;
    g.beginPath();
    for (const [x, y] of [[145, 76], [188, 28], [208, 55], [222, 42], [255, 76], [220, 59], [204, 73], [186, 51]]) g.lineTo(x, y);
    g.fill();
    label('산 마 루  휴 게 소', 566, 54, 72, 600);
    for (let x = 0; x < 896; x++) {
      const dim = Math.exp(-(((x - 632) / 48) ** 2));
      rect(`rgba(40,25,10,${.09 + .075 * Math.cos(x * .16) + dim * .25})`, x, 0, 1, x < 128 ? 448 : 104);
    }
    rect(red, 128, 312, 256, 136);
    label('가락국수', 256, 350, 57, 232);
    label('어묵 · 커피', 256, 412, 48, 234, '#ffcf70');

    // 창살에서 떨어진 안쪽 벽이라 비스듬히 보면 선반과 사람이 창 너머로 움직여요.
    for (const x of [128, 512]) {
      g.save();
      g.translate(x, 112);
      const shade = g.createLinearGradient(0, 0, 0, 192);
      ['#975128', '#ffdf8d', '#ffb652', '#884122'].forEach((c, i) => shade.addColorStop(i / 3, c));
      rect(shade, 0, 0, 384, 192);
      rect('#703420', 0, 23, 384, 6);
      rect('#fffcd2', 51, 15, 152, 6);
      for (let i = 0; i < 6; i++) {
        rect(cream, 17 + i * 41, 35, 37, 48);
        label(['우동', '라면', '어묵', '국밥', '만두', '커피'][i], 35 + i * 41, 51, 15, 33, ink);
        label(i < 4 ? '3,000' : '1,500', 35 + i * 41, 71, 12, 33, red);
      }
      rect('#733c22', 277, 30, 100, 129);
      for (const y of [67, 105, 142]) {
        rect(ink, 277, y, 100, 5);
        for (let j = 0; j < 8; j++) {
          const u = 281 + j * 12, h = rand() * 16 + 11;
          rect([cream, red, green, ink][j % 4], u, y - h, 9, h);
          rect('#ffdc86', u, y - 12, 9, 6);
        }
      }
      for (let i = 0; i < 22; i++) rect(i % 2 ? '#ffedc1' : '#764226', rand() * 225, 150, 6 + rand() * 18, -rand() * 31);
      rect(ink, 0, 148, 384, 44);
      rect('#f8ac56', 0, 152, 384, 6);
      if (x === 128) {
        g.fillStyle = '#46261b';
        for (const [cx, cy, w, h] of [[159, 98, 14, 17], [163, 95, 14, 11], [172, 133, 24, 30]]) {
          g.beginPath(); g.ellipse(cx, cy, w, h, -.35, 0, 7); g.fill();
        }
        rect('#46261b', 142, 100, 10, 5);
      }
      if (x === 512) {
        rect('#7138239c', 0, 0, 384, 192);
        for (let j = 0; j < 13; j++) rect('#ffe4bc52', 0, 4 + j * 7, 384, 5);
      }
      for (let i = 0; i < 480; i++) rect('#fff4bf13', rand() * 384, 192, rand() * 5, -(rand() ** 2) * 142);
      g.restore();
    }
    for (const x of [384, 512]) {
      rect('#9eb3b0', x, 312, 128, 136);
      for (const y of [350, 391, 432]) {
        rect('#d0f0eb', x, y - 31, 128, 5);
        rect('#19313f', x, y, 128, 9);
        for (let i = 0; i < 7; i++) {
          const u = x + 7 + 17 * i;
          rect([green, red, '#f99220', '#153f96'][Math.floor(rand() * 4)], u, y - 25, 12, 24);
          rect('#fffcca', u, y - 18, 12, 6);
          rect('#ffffff96', u + 2, y - 25, 2, 21);
          rect(y < 400 ? '#82ffff' : '#ff6821', u, y + 2, 11, 4);
        }
        if (x === 512 && y === 391) rect('#21190955', x, y - 32, 128, 42);
      }
    }
    rect('#922011', 768, 312, 128, 136);
    label('영업중', 832, 380, 51, 117);
    for (let i = 0; i < 8000; i++) rect('#3d251419', rand() * 1024, rand() * 448, 1 + rand() * 2, rand() * 10);
    // 돌 표면의 쪼인 자국에 아래에서 올려 비춘 빛이 걸려요.
    const rock = g.createLinearGradient(0, 0, 0, 224);
    ['#64636a', '#988e82', '#c6b9a2', '#5b5350'].forEach((c, i) => rock.addColorStop([0, .45, .85, 1][i], c));
    rect(rock, 896, 0, 128, 224);
    for (let i = 0; i < 280; i++) rect('#2828290f', 896 + rand() * 127, rand() * 210, rand() * 9, rand() * 41);
    for (let i = 0; i < 11200; i++) rect(i % 3 ? '#241e193e' : '#fff6e152', 896 + rand() * 128, rand() * 222, rand() * 2.3, rand() * 2.1);
    g.drawImage(g.canvas, 896, 0, 128, 224, 896, 224, 128, 224);
    g.font = 'bold 54px Batang, "AppleMyungjo", serif';
    for (let i = 0; i < 2; i++) {
      const y = 60 + i * 66;
      for (const [j, c] of ['#fff0ca', '#a58565', '#341c18', '#180e0d'].entries()) {
        g.fillStyle = c;
        g.fillText('정상'[i], 959 + j * .45, y + j);
      }
    }
    label('해발 987 m', 960, 168, 16, 96, ink);
    g.clearRect(640, 312, 128, 136);
    const haze = g.createRadialGradient(704, 380, 0, 704, 380, 62);
    ['#fff', '#ffffff80', '#ffffff30', '#ffffff09', '#ffffff00'].forEach((c, i) => haze.addColorStop(i / 4, c));
    rect(haze, 640, 312, 128, 136);
  });
}

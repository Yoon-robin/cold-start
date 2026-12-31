import * as THREE from 'three';
import { createRng, hash } from '../sim/random.ts';
import { font } from './roadPaint.ts';
import { paint } from './textures.ts';

/** 창과 간판 그림의 칸: [왼쪽, 위, 너비, 높이] */
export const CELL = {
  curtain: [0, 0, 128, 128], kitchen: [128, 0, 128, 128], screen: [256, 0, 128, 128], dark: [384, 0, 128, 128],
  store: [0, 128, 256, 128], door: [256, 128, 64, 128], arch: [320, 128, 64, 128], vending: [384, 128, 64, 128], film: [448, 128, 64, 128],
  sign: [0, 256, 512, 64],
  lounge: [0, 320, 128, 128], bedside: [128, 320, 128, 128], office: [256, 320, 128, 128], blind: [384, 320, 128, 128],
} as const;
export type Cell = keyof typeof CELL;
/** 그림의 크기. 칸은 이 자로 재고, 실제로는 두 배로 촘촘히 그려요. */
export const SHEET = [512, 448] as const;
const FINE = 2;

/** 방을 비추는 전등: 자리(0..1), 밝은 데서 어두운 데로 가는 네 색 */
type Lamp = readonly [x: number, y: number, tones: readonly [string, string, string, string]];
const AMBER = ['#fff3d2', '#e6b272', '#8c6038', '#2e1e12'] as const, TUBE = ['#fbfff8', '#c9cbb8', '#83857a', '#2b2d2b'] as const;

/**
 * 밤의 창들. 저녁에 찍은 진짜 창을 재 보면 전등 자리만 하얗게 타고(250), 창 가운데는 그 셋에 하나(66~91), 구석은 다섯에 하나(46)예요.
 * 한 창 안의 이 차이가 없으면 벽에 붙인 발광판으로 보여요.
 */
const windows = () => paint(SHEET[0] * FINE, SHEET[1] * FINE, (g) => {
  g.scale(FINE, FINE);
  const rng = createRng(182);
  const rect = (c: string | CanvasGradient, x: number, y: number, w: number, h: number) => { g.fillStyle = c; g.fillRect(x, y, w, h); };
  const warm = (x: number, y: number, w: number, h: number, from: string, to: string) => {
    const lit = g.createRadialGradient(x + w * .45, y + h * .3, 4, x + w * .5, y + h * .4, h);
    lit.addColorStop(0, from); lit.addColorStop(1, to);
    rect(lit, x, y, w, h);
  };
  const frame = (x: number, y: number, w: number, h: number, bars: readonly number[], c = '#2b2a28', wide = 5) => {
    g.strokeStyle = c; g.lineWidth = wide; g.strokeRect(x + wide / 2, y + wide / 2, w - wide, h - wide);
    for (const at of bars) { rect(c, x + w * at - wide / 2, y, wide, h); rect('rgba(120,130,150,.35)', x + w * at - wide / 2, y, .8, h); }
  };
  /** 전등 하나가 비추는 방. 안쪽 벽을 두고 천장과 옆벽, 바닥이 앞으로 와요. */
  const room = (cell: Cell, [lx, ly, tones]: Lamp, furnish: (x: number, y: number) => void) => {
    const [x, y, w, h] = CELL[cell], cx = x + w * lx, cy = y + h * ly;
    g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip();
    const lit = g.createRadialGradient(cx, cy, 2, cx, cy, w * .86);
    for (const [i, at] of [0, .16, .46, 1].entries()) lit.addColorStop(at, tones[i]);
    rect(lit, x, y, w, h);
    for (const [shade, points] of [[.12, [0, 0, 1, 0, .84, .13, .16, .13]], [.3, [0, 0, .16, .13, .16, .86, 0, 1]], [.38, [1, 0, .84, .13, .84, .86, 1, 1]], [.5, [0, 1, .16, .86, .84, .86, 1, 1]]] as const) {
      g.fillStyle = `rgba(18,9,4,${shade})`; g.beginPath();
      for (let i = 0; i < points.length; i += 2) g.lineTo(x + points[i] * w, y + points[i + 1] * h);
      g.fill();
    }
    furnish(x, y);
    g.restore();
  };
  /** 전등갓과 둘레의 번짐 */
  const bulb = (x: number, y: number, r: number, c = '#fffbe8') => {
    const halo = g.createRadialGradient(x, y, 0, x, y, r * 4);
    halo.addColorStop(0, 'rgba(255,236,190,.85)'); halo.addColorStop(.3, 'rgba(255,214,140,.35)'); halo.addColorStop(1, 'rgba(255,190,110,0)');
    rect(halo, x - r * 4, y - r * 4, r * 8, r * 8);
    g.fillStyle = c; g.beginPath(); g.ellipse(x, y, r * .8, r * .62, 0, 0, 7); g.fill();
  };
  /** 가게 물건의 색. 포장지는 빨강, 노랑, 갈색이 많고 보라나 형광빛은 드물어요. */
  const goods = (a: number, b: number) => `hsl(${[6, 14, 28, 40, 46, 52, 96, 204, 216, 30][Math.floor(hash(a, b, 9) * 10)]} ${12 + hash(a, b, 3) * 40}% ${18 + hash(a, b, 5) * 44}%)`;
  /** 주름진 커튼. 뒤의 빛이 골마다 다르게 새고, 묶인 쪽은 아래로 갈수록 좁아져요. */
  const drape = (x: number, y: number, w: number, thick: number, tie = 0) => {
    for (let i = 0; i < w; i += .8) {
      const fold = .5 + .32 * Math.sin(i * .83 + 2.1 * Math.sin(i * .19 + x)) + .18 * Math.sin(i * 2.3 + x);
      for (let row = 0; row < 40; row++) {
        const t = row / 40, slim = 1 - Math.abs(tie) * .55 * Math.sin(Math.min(1, t * 1.5) * Math.PI / 2);
        rect(`rgba(${62 + 52 * fold},${44 + 38 * fold},${29 + 25 * fold},${thick * (.62 + .38 * (1 - fold))})`, tie > 0 ? x + w - (w - i) * slim : x + i * slim, y + t * 128, .86, 3.3);
      }
    }
  };
  /** 창턱에 놓인 것들의 검은 그림자와, 유리 아래쪽에 서린 김 */
  const sill = (x: number, y: number, things: readonly (readonly [at: number, wide: number, tall: number, isPlant: boolean])[]) => {
    for (const [at, wide, tall, isPlant] of things) {
      rect('rgba(20,11,6,.86)', x + at - wide / 2, y + 122 - (isPlant ? 11 : tall), wide, isPlant ? 11 : tall);
      if (!isPlant) { rect('rgba(20,11,6,.8)', x + at - wide / 5, y + 118 - tall, wide / 2.5, 6); continue; }
      g.strokeStyle = 'rgba(16,14,6,.86)'; g.lineWidth = 1.5;
      for (let i = 0; i < 17; i++) { const a = (i / 16 - .5) * 2.7, long = tall * (.6 + .5 * rng()); g.beginPath(); g.moveTo(x + at, y + 112); g.quadraticCurveTo(x + at + Math.sin(a) * long * .4, y + 112 - long * .8, x + at + Math.sin(a) * long * .72, y + 112 - Math.cos(a) * long); g.stroke(); }
    }
    const mist = g.createLinearGradient(0, y + 78, 0, y + 128);
    mist.addColorStop(0, 'rgba(190,170,140,0)'); mist.addColorStop(1, 'rgba(190,170,140,.2)');
    rect(mist, x, y + 78, 128, 50);
  };

  // 얇은 커튼을 친 방: 전등 자리만 커튼 너머로 번져 보여요.
  room('curtain', [.36, .3, ['#fff0cc', '#e2b074', '#86603c', '#2c1e13']], (x, y) => {
    drape(x, y, 73, .5); drape(x + 78, y, 50, .56);
    // 커튼 너머로 번진 전등
    const glow = g.createRadialGradient(x + 46, y + 38, 0, x + 46, y + 38, 44);
    glow.addColorStop(0, 'rgba(255,238,200,.8)'); glow.addColorStop(.35, 'rgba(255,214,150,.3)'); glow.addColorStop(1, 'rgba(255,200,130,0)');
    rect(glow, x, y, 128, 90);
    sill(x, y, [[104, 13, 27, true]]);
  });
  frame(0, 0, 128, 128, [.5]);
  // 싱크대 위에 등을 단 부엌
  room('kitchen', [.4, .26, AMBER], (x, y) => {
    rect('rgba(74,44,22,.92)', x + 70, y + 16, 42, 31); rect('rgba(24,13,7,.7)', x + 90, y + 16, 1.4, 31); rect('rgba(255,214,150,.4)', x + 70, y + 46, 42, 1.4);
    rect('rgba(214,196,160,.8)', x + 88, y + 58, 19, 52); rect('rgba(60,40,24,.7)', x + 88, y + 76, 19, 1.2);
    rect('rgba(52,30,16,.95)', x + 18, y + 86, 68, 42); rect('rgba(236,196,136,.7)', x + 18, y + 85, 68, 2);
    for (let i = 0; i < 7; i++) rect(`hsl(${[24, 38, 8, 90, 30, 200, 44][i]} 34% ${18 + 5 * (i % 3)}%)`, x + 24 + i * 8.4, y + 85 - 7 - (i * 5) % 8, 5, 7 + (i * 5) % 8);
    rect('rgba(30,18,10,.9)', x + 50.6, y, .9, 29); bulb(x + 51, y + 33, 6);
    sill(x, y, [[20, 6, 17, false], [31, 5, 12, false]]);
  });
  frame(128, 0, 128, 128, [.33, .66]);
  // 불을 끄고 텔레비전만 켠 방
  room('screen', [.62, .66, ['#a9c6e2', '#4a6788', '#1c2a3c', '#0a0e15']], (x, y) => {
    rect('#dbe9f4', x + 66, y + 74, 27, 17); rect('#5f86ae', x + 66, y + 83, 27, 8); rect('rgba(4,6,10,.9)', x + 58, y + 92, 44, 36);
    drape(x, y, 34, .9, -1); drape(x + 100, y, 28, .92, 1);
  });
  frame(256, 0, 128, 128, [.5]);
  // 불 꺼진 방: 닫은 커튼이 겨우 비쳐요.
  warm(384, 0, 128, 128, '#191d23', '#0a0c10');
  for (let i = 0; i < 128; i += 2) rect(`rgba(70,78,92,${.1 + .1 * Math.sin(i * .5 + 2 * Math.sin(i * .11))})`, 384 + i, 0, 2, i < 52 || i > 74 ? 128 : 0);
  frame(384, 0, 128, 128, [.5], '#191a1c');
  // 커튼을 걷어 묶은 거실: 천장의 둥근 등과 벽의 액자, 장식장
  room('lounge', [.54, .17, AMBER], (x, y) => {
    rect('rgba(58,33,17,.9)', x + 38, y + 72, 50, 40); for (const row of [84, 97]) rect('rgba(196,140,82,.5)', x + 38, y + row, 50, 1);
    rect('rgba(226,196,142,.75)', x + 46, y + 40, 15, 19); rect('rgba(88,60,36,.9)', x + 48, y + 42, 11, 15); rect('rgba(70,44,24,.85)', x + 70, y + 44, 11, 11);
    bulb(x + 69, y + 21, 8); rect('rgba(255,250,232,.95)', x + 61, y + 19, 16, 3.4);
    drape(x, y, 37, .8, -1); drape(x + 90, y, 38, .82, 1);
    sill(x, y, [[58, 9, 19, true], [77, 6, 11, false]]);
  });
  frame(0, 320, 128, 128, [.5]);
  // 머리맡의 등만 켠 침실
  room('bedside', [.72, .6, ['#ffe9c0', '#b87e4a', '#54361f', '#170f09']], (x, y) => {
    rect('rgba(26,14,8,.92)', x + 10, y + 86, 72, 42); rect('rgba(150,104,66,.55)', x + 10, y + 85, 72, 2.4); rect('rgba(28,15,8,.95)', x + 84, y + 94, 26, 34);
    g.fillStyle = '#fff0c8'; g.beginPath(); g.moveTo(x + 87, y + 69); g.lineTo(x + 97, y + 69); g.lineTo(x + 101, y + 84); g.lineTo(x + 83, y + 84); g.fill(); rect('rgba(30,16,8,.95)', x + 91, y + 84, 2, 10);
    drape(x, y, 46, .88);
  });
  frame(128, 320, 128, 128, [.5]);
  // 형광등을 켠 방: 하얗고, 벽에 달력과 옷이 걸려 있어요.
  room('office', [.46, .12, TUBE], (x, y) => {
    rect('#fdfff6', x + 34, y + 12, 48, 4.4); rect('rgba(240,246,232,.35)', x + 28, y + 9, 60, 11);
    rect('rgba(70,68,60,.9)', x + 84, y + 40, 21, 72); rect('rgba(196,196,180,.8)', x + 40, y + 42, 15, 21); rect('rgba(120,40,34,.85)', x + 40, y + 42, 15, 5);
    rect('rgba(38,44,58,.85)', x + 62, y + 44, 12, 34); rect('rgba(44,42,38,.92)', x + 16, y + 92, 60, 36); rect('rgba(190,190,176,.7)', x + 16, y + 91, 60, 1.6);
    sill(x, y, [[30, 8, 15, false], [98, 12, 22, true]]);
  });
  frame(256, 320, 128, 128, [.5], '#363734');
  // 반쯤 내린 블라인드 뒤의 불빛
  room('blind', [.58, .34, AMBER], (x, y) => {
    rect('rgba(60,34,18,.9)', x + 24, y + 92, 58, 36); bulb(x + 74, y + 44, 6);
    for (let row = 0; row < 86; row += 3.6) { rect(`rgba(${134 - row * .5},${106 - row * .45},${74 - row * .35},.72)`, x, y + row, 128, 2.5); rect('rgba(34,19,10,.75)', x, y + row + 2.4, 128, .7); }
    sill(x, y, [[40, 7, 14, false]]);
  });
  frame(384, 320, 128, 128, [.5]);
  // 형광등을 켠 가게: 안쪽 벽의 음료 냉장고, 양옆에서 뒤로 물러나는 선반, 가운데 낮은 매대와 계산대
  room('store', [.5, .1, ['#fbfff8', '#c4cabd', '#7f867c', '#363b37']], (x, y) => {
    rect('rgba(70,74,66,.75)', x, y + 86, 256, 42);
    for (const [at, wide, thick] of [[72, 40, 1.6], [146, 40, 1.6], [48, 58, 3], [150, 58, 3]] as const) rect('#fdfff8', x + at, y + (thick > 2 ? 7 : 14), wide, thick);
    rect('rgba(48,54,54,.9)', x + 72, y + 26, 112, 62);
    for (let door = 0; door < 5; door++) {
      const at = x + 74 + door * 22;
      rect(`rgba(214,228,232,${.7 + .25 * hash(door, 4, 2)})`, at, y + 29, 20, 55);
      for (let row = 0; row < 5; row++) { for (let i = 0; i < 7; i++) if (hash(i + door * 7, row, 6) > .12) rect(goods(i + door * 7, row), at + 1.2 + i * 2.6, y + 31.5 + row * 10.6, 2, 7.4); rect('rgba(90,104,108,.8)', at, y + 39.4 + row * 10.6, 20, .9); }
    }
    for (const side of [0, 1]) for (let i = 0; i < 24; i++) {
      // 앞쪽 물건일수록 크고, 뒤로 갈수록 소실점으로 모여요.
      const near = 1 - i / 24, size = .52 + .48 * near ** 1.5, at = 4 + 66 * (1 - near ** 1.35), wide = 4.6 * size, px = side ? x + 252 - at - wide : x + at;
      for (let row = 0; row < 6; row++) {
        const top = y + 56 + (row * 19 - 47) * size, tall = (9 + 5 * hash(i, row, 7 + side)) * size;
        rect('rgba(38,42,38,.75)', px, top, wide + .6, 17 * size); rect(goods(i + side * 40, row + 60), px + .3, top + 16 * size - tall, wide * .86, tall); rect('rgba(196,202,190,.85)', px, top + 16 * size, wide + .6, 1.5 * size);
      }
    }
    for (let row = 0; row < 3; row++) { for (let i = 0; i < 26; i++) rect(goods(i, row + 90), x + 84 + i * 3.4, y + 79 + row * 11 - 3 * hash(i, row, 4), 2.8, 9); rect('rgba(58,62,56,.95)', x + 82, y + 87.6 + row * 11, 92, 1.8); }
    rect('rgba(74,54,36,.96)', x + 184, y + 78, 62, 50); rect('rgba(214,206,186,.85)', x + 184, y + 77, 62, 2); rect('rgba(26,28,30,.95)', x + 206, y + 62, 17, 15); rect('rgba(150,190,210,.8)', x + 208, y + 64, 13, 9);
  });
  frame(0, 128, 256, 128, [.25, .5, .75], '#5d6663', 6);
  rect('#b23a24', 14, 203, 42, 21); g.fillStyle = '#e8dcc0'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = font(14); g.fillText('라면', 35, 214);
  rect('#1f5c8e', 200, 184, 38, 27); g.fillStyle = '#e6e6e2'; g.font = font(13); g.fillText('담배', 219, 198);
  rect('#d9d2bd', 82, 190, 20, 28); for (let i = 0; i < 6; i++) rect('rgba(50,46,40,.7)', 85, 195 + i * 3.6, 8 + 6 * hash(i, 8, 1), 1.3);
  rect('#3d2b1e', 256, 128, 64, 128); warm(270, 142, 36, 50, '#ffcf8a', '#96602c'); rect('#8b6b45', 306, 196, 5, 10);
  rect('#0c0d10', 320, 128, 64, 128);
  const glass = g.createLinearGradient(0, 128, 0, 256);
  glass.addColorStop(0, '#ffcf86'); glass.addColorStop(1, '#8c4f22');
  g.fillStyle = glass; g.beginPath(); g.moveTo(330, 254); g.lineTo(330, 160); g.arc(352, 160, 22, Math.PI, 0); g.lineTo(374, 254); g.fill();
  rect('#241a12', 349, 138, 5, 118); for (const y of [168, 196, 224]) rect('#241a12', 330, y, 44, 4);
  rect('#aebabd', 384, 128, 64, 128);
  for (let row = 0; row < 3; row++) for (let i = 0; i < 6; i++) rect(goods(i, row + 30), 389 + i * 9, 140 + row * 24, 7, 16);
  for (let row = 0; row < 3; row++) { rect('rgba(60,68,72,.8)', 387, 157 + row * 24, 58, 1.2); for (let i = 0; i < 6; i++) rect(i * row === 4 ? '#c8402a' : '#e2e6da', 390 + i * 9, 159.4 + row * 24, 5, 2); }
  rect('#a01c16', 384, 214, 64, 42); rect('rgba(255,255,255,.14)', 384, 214, 64, 1.4); rect('#1a1616', 392, 236, 36, 13); rect('#c9ccc6', 435, 219, 7, 12); rect('#26282a', 437, 221, 3, 1.4);
  // 비닐 안쪽: 김이 서려 뿌옇고, 아래에는 줄지어 심은 것이 비쳐요.
  const haze = g.createLinearGradient(0, 128, 0, 256);
  for (const [at, c] of [[0, '#3a352b'], [0.3, '#a08d66'], [0.52, '#d3bf93'], [0.78, '#8f8160'], [1, '#3c3a2c']] as const) haze.addColorStop(at, c);
  rect(haze, 448, 128, 64, 128);
  for (let i = 0; i < 260; i++) rect(`rgba(${i % 3 ? '40,52,26' : '236,224,190'},${0.05 + 0.13 * hash(i, 1, 4)})`, 448 + hash(i, 2, 4) * 60, (i % 3 ? 208 : 134) + hash(i, 3, 4) * (i % 3 ? 44 : 90), 2 + hash(i, 4, 4) * 5, 4 + hash(i, 5, 4) * 12);
  rect('#0f4c8a', 0, 256, 512, 64);
  g.fillStyle = '#e6e6e2'; g.font = font(46); g.fillText('마을 슈퍼', 236, 290); g.fillStyle = '#ffd84a'; g.font = font(24); g.fillText('식품 · 잡화', 432, 291); g.fillText('택배', 48, 291);
});

/** 창과 간판의 재질. 전등과 형광등은 화면이 담는 것보다 밝게 타고, 유리에는 하늘이 비쳐요. */
export function pane(): THREE.MeshBasicMaterial {
  const material = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, map: windows(), color: new THREE.Color(1.5, 1.5, 1.5) });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vAt;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvAt = mvPosition.xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vAt;')
      .replace('#include <map_fragment>', /* glsl */ `#include <map_fragment>
        diffuseColor.rgb *= 1. + 3.5 * smoothstep(.86, 1., sampledDiffuseColor.r) * smoothstep(.6, .95, sampledDiffuseColor.g);`)
      // 겹유리는 바로 봐도 여섯에 하나를 되비추고, 비스듬할수록 거울에 가까워져요.
      .replace('#include <color_fragment>', /* glsl */ `#include <color_fragment>
        float tilt = 1. - abs(dot(normalize(cross(dFdx(vAt), dFdy(vAt))), normalize(vAt)));
        diffuseColor.rgb += fogColor * (.15 + .75 * pow(tilt, 4.));`);
  };
  return material;
}

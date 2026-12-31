import * as THREE from 'three';
import { createRng } from '../sim/random.ts';
import { paint } from './textures.ts';

type Canvas = CanvasRenderingContext2D;
export const font = (px: number) => `800 ${px}px Pretendard, "Apple SD Gothic Neo", "Malgun Gothic", sans-serif`;

function tile(w: number, h: number, draw: (g: Canvas) => void) {
  const t = paint(w, h, draw);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

function grain(g: Canvas, amount: number) {
  const { width, height } = g.canvas;
  const pixels = g.getImageData(0, 0, width, height);
  const rng = createRng(512);
  for (let i = 0; i < pixels.data.length; i += 4) {
    const delta = (rng() - 0.5) * amount;
    for (let c = i; c < i + 3; c++) pixels.data[c] += delta;
  }
  g.putImageData(pixels, 0, 0);
}

export function zinc() {
  return tile(1024, 128, (g) => {
    const rng = createRng(431);
    const shade = g.createLinearGradient(0, 0, 0, 128);
    const stops = [
      [0, '#777977'], [0.14, '#c5cdd1'], [0.43, '#8e9397'], [0.51, '#65686a'],
      [0.7, '#bec5ca'], [0.96, '#807969'], [1, '#51493d'],
    ] as const;
    for (const [y, c] of stops) shade.addColorStop(y, c);
    g.fillStyle = shade; g.fillRect(0, 0, 1024, 128);
    for (let i = 0; i < 9500; i++) {
      const x = rng() * 1024, y = rng() * 128, a = rng() * 8 + 1;
      g.fillStyle = rng() < 0.5 ? '#f3fcff21' : '#1c20251d';
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + a, y + rng() * 5); g.lineTo(x + a * 0.4, y - 4); g.fill();
    }
    for (let i = 0; i < 250; i++) {
      const y = rng() * 128;
      g.fillStyle = y > 95 ? '#3e281638' : '#ffffff18';
      g.fillRect(rng() * 1024, y, rng() * 145, 0.25 + rng());
    }
    for (let i = 0; i < 84; i++) {
      const x = i < 12 ? 16 + rng() * 42 : rng() * 1024, y = i < 12 ? 28 + (i % 2) * 69 : rng() * 128;
      const l = rng() * rng() * 56 + 4;
      const drip = g.createLinearGradient(x, y, x, y + l);
      drip.addColorStop(0, i < 12 ? '#753412c7' : '#73442280'); drip.addColorStop(1, '#8a4c1d00');
      g.fillStyle = drip; g.fillRect(x, y, rng() * 3 + 1, l);
    }
    grain(g, 34);
  });
}

function concrete(g: Canvas, w: number, h: number) {
  const rng = createRng(52);
  g.fillStyle = '#898880'; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 3400; i++) {
    g.fillStyle = rng() < 0.5 ? '#302f260b' : '#e4e3db0c';
    g.fillRect(rng() * w, rng() * h, 4 + rng() * 45, 2 + rng() * 30);
  }
  for (let y = 0; y < h; y += 128) {
    g.fillStyle = '#32332d77'; g.fillRect(0, y, w, 2);
    g.fillStyle = '#c1bdad'; g.fillRect(0, y + 2, w, 1);
    for (let x = 0; x < w; x += 128) {
      g.fillStyle = '#2422213a'; g.fillRect(x, y, 2, 128);
      for (const dy of [18, 110]) {
        g.fillStyle = '#b3afa6'; g.fillRect(x + 21, y + dy, 5, 5);
        g.fillStyle = '#36342f'; g.fillRect(x + 21, y + dy, 5, 4);
      }
    }
  }
  g.fillStyle = '#302f29'; g.fillRect(0, 0, 5, h);
  g.fillStyle = '#d6cdb8'; g.fillRect(5, 0, 2, h);
}

function streaks(g: Canvas, w: number, h: number) {
  const rng = createRng(134);
  for (let i = 0; i < 85; i++) {
    const x = rng() * w, y = rng() * h, length = (rng() * 0.35 + 0.05) * h;
    const drip = g.createLinearGradient(x, y, x, y + length);
    drip.addColorStop(0, '#372e2360'); drip.addColorStop(1, '#26262200');
    g.fillStyle = drip;
    for (let j = 0; j < 8; j++) g.fillRect(x + rng() * 16, y - rng() * 3, rng() * 4 + 0.25, length * rng());
  }
}

export function castWall() {
  return tile(512, 512, g => {
    concrete(g, 512, 512);
    streaks(g, 512, 512);
    grain(g, 47);
  });
}

/**
 * 터널등은 저마다 낡은 정도가 달라요. 스물셋에 둘은 꺼졌고 셋은 침침해요. n은 몇 번째 등인지, side는 왼쪽이 0, 오른쪽이 1이에요.
 * 벽과 길에 비친 빛도 같은 등을 따라야 해서 셰이더에 같은 식이 하나 더 있어요.
 */
export const lampWear = (n: number, side: number) => { const k = (n * 7 + side * 4) % 23; return k < 2 ? 0.15 : k < 5 ? 0.45 : 0.7 + 0.025 * k; };
export const LAMP_WEAR = /* glsl */ `
  float lampWear(float n, float side) { float k = mod(n * 7. + side * 4., 23.); return k < 1.5 ? .15 : k < 4.5 ? .45 : .7 + .025 * k; }
  // u는 등 사이를 1로 센 자리, side는 0(왼쪽)에서 1(오른쪽)
  float lampPool(float u, float side) { float n = floor(u + .5); return mix(1., .3 + .7 * mix(lampWear(n, 0.), lampWear(n, 1.), side), 1. - smoothstep(.2, .5, abs(u - n))); }`;

/** 옆바람에 날린 눈이 물건에 달라붙은 몫(0..1). at은 세계 좌표(m), much는 붙은 양이에요. 군데군데 떨어져 나가서 얼룩지고 가장자리가 거칠어요. */
export const STUCK = /* glsl */ `
  float grit(vec3 p) { p = fract(p * .1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
  float lump(vec3 p) {
    vec3 i = floor(p), f = fract(p); f *= f * (3. - 2. * f); vec2 e = vec2(1., 0.);
    return mix(mix(mix(grit(i), grit(i + e.xyy), f.x), mix(grit(i + e.yxy), grit(i + e.xxy), f.x), f.y),
      mix(mix(grit(i + e.yyx), grit(i + e.xyx), f.x), mix(grit(i + e.yxx), grit(i + 1.), f.x), f.y), f.z);
  }
  float stuck(vec3 at, float much) { float n = much + lump(at * 3.1) * .5 + lump(at * 11.) * .3 + lump(at * 43.) * .2; return .4 * smoothstep(.5, .64, n) + .6 * smoothstep(.62, .7, n); }`;

/** light는 벽의 자리마다 닿는 등불의 세기(tunnel.ts의 wallLight) */
export function lining(light: (u: number, v: number) => number) {
  const map = tile(768, 1024, g => {
    concrete(g, 768, 1024);
    const rng = createRng(598);
    for (let side = 0; side < 2; side++) {
      g.save();
      if (side) { g.translate(0, 1024); g.scale(1, -1); }
      g.fillStyle = '#8b867b'; g.fillRect(0, 0, 768, 148);
      // 줄눈이 짙으면 달릴 때 가로줄만 남아 나무 널빤지처럼 보여요. 타일과 비슷한 빛깔로 두고, 타일마다 조금씩 다르게 바래요.
      g.fillStyle = '#b7b7a8'; g.fillRect(0, 20, 768, 126);
      for (let row = 0; row < 9; row++) for (let x = 0; x < 768; x += 24) {
        const isNew = rng() < 0.03, old = isNew ? 0 : rng() * 0.16;
        g.fillStyle = row === 7 ? '#75877c' : isNew ? '#d8d8cd' : '#c5c5b6';
        g.fillRect(x + 1, 20 + row * 14, 23, 13);
        g.fillStyle = `rgba(58, 46, 30, ${old * old * 5})`; g.fillRect(x + 1, 20 + row * 14, 23, 13);
      }
      // 스친 차가 남긴 긁힌 자국
      for (let i = 0; i < 26; i++) {
        const x = rng() * 768, y = 38 + rng() * 34, long = 30 + rng() ** 2 * 260, color = rng() < 0.6 ? '#1a171540' : rng() < 0.5 ? '#6d3a2050' : '#e9e6da38';
        g.fillStyle = color;
        for (let j = 0; j < 5; j++) for (const at of [x - 768, x]) g.fillRect(at + rng() * 30, y + rng() * 6, long * rng(), 0.6 + rng() * 1.3);
      }
      for (const [y, color] of [[144, '#5d5a53'], [149, '#b5afa0'], [215, '#6b685f'], [293, '#56534b']] as const) {
        g.fillStyle = color; g.fillRect(0, y, 768, 3);
      }
      const shade = g.createLinearGradient(0, 18, 0, 165);
      shade.addColorStop(0, '#1d181496'); shade.addColorStop(0.16, '#392d2158'); shade.addColorStop(0.5, '#39302200');
      shade.addColorStop(0.87, '#281d143c'); shade.addColorStop(1, '#19191408');
      g.fillStyle = shade; g.fillRect(0, 0, 768, 165);
      streaks(g, 768, 360);
      seep(g, rng);
      for (const y of [161, 176, 299]) {
        const shadow = g.createLinearGradient(0, y - 12, 0, y + 6);
        shadow.addColorStop(0, '#16100a00'); shadow.addColorStop(0.7, '#16100a58'); shadow.addColorStop(1, '#16100a00');
        g.fillStyle = shadow; g.fillRect(0, y - 12, 768, 18);
      }
      g.restore();
    }
    soot(g);
    for (const x of [0, 384]) {
      g.fillStyle = '#1c1c1bab'; g.fillRect(x, 0, 4, 1024);
      g.fillStyle = '#ffffff44'; g.fillRect(x + 4, 0, 1, 1024);
    }
    grain(g, 36);
  });
  const shone = tile(64, 256, g => {
    const pixels = g.createImageData(64, 256);
    for (let y = 0; y < 256; y++) for (let x = 0; x < 64; x++) {
      const a = Math.min(1, light(x / 64, (y + 0.5) / 256)) ** (1 / 2.2);
      pixels.data.set([255 * a, 178 * a, 66 * a, 255], (y * 64 + x) * 4);
    }
    g.putImageData(pixels, 0, 0);
  });
  // 벽 그림의 길이를 등 사이와 어긋나게 해서, 같은 얼룩이 늘 같은 등불 자리에 놓이지 않게 해요.
  map.repeat.x = 0.77;
  const material = new THREE.MeshStandardMaterial({ map, vertexColors: true, emissiveMap: shone, emissive: 0xffffff, emissiveIntensity: 1.8, roughness: 0.95, side: THREE.DoubleSide });
  // 등불이 되튄 빛에도 벽의 때가 보여야 해요. 그대로 더하면 천장이 매끈한 금속 관처럼 빛나요.
  material.onBeforeCompile = (shader) => { shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>' + LAMP_WEAR + STUCK).replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n// 거친 벽은 비스듬히 볼수록 빛을 덜 되돌려요. 진짜 터널 사진 넷 가운데 셋에서 가까운 벽이 먼 벽보다 1.3~3배 밝아요.\ntotalEmissiveRadiance *= diffuseColor.rgb * (.52 + .8 * sqrt(abs(dot(normal, normalize(vViewPosition))))) * lampPool(vEmissiveMapUv.x, smoothstep(.4, .6, vMapUv.y));')
    // 그림 한 장이 되풀이되면 벽이 도장을 찍은 것 같아요. 길을 따라 이어지는 얼룩을 덧입혀요. 물은 아래로 흘러서 위아래로 길어요.
    .replace('#include <map_fragment>', '#include <map_fragment>\nvec2 wall = vEmissiveMapUv * vec2(12., 19.);\ndiffuseColor.rgb *= .52 + .62 * lump(vec3(wall * vec2(.11, .1), 3.)) + .2 * lump(vec3(wall * vec2(.7, .2), 7.)) + .14 * lump(vec3(wall * vec2(5.1, .5), 11.));')
    // 벽 아래의 타일은 때가 덜 낀 데가 등불에 번들거려요.
    .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nfloat up = min(vMapUv.y, 1. - vMapUv.y) * 1024.; roughnessFactor = mix(roughnessFactor, .72 - .5 * sampledDiffuseColor.g, step(20., up) * step(up, 146.));')
    // 길 가운데에 둔 점광원은 벽과 길을 비추려고 둔 거예요. 천장까지 다 받으면 갓이 없는 것처럼 천장이 벽보다 밝아요.
    .replace('#include <aomap_fragment>', '#include <aomap_fragment>\nreflectedLight.directDiffuse *= mix(1., .2, smoothstep(150., 260., up));'); };
  return material;
}

/** 벽을 타고 내려온 물때. 너비가 한두 걸음은 되어야 달리며 번져도 벽이 구간마다 달라 보여요. */
function seep(g: Canvas, rng: () => number) {
  for (let i = 0; i < 7; i++) {
    const x = rng() * 768, w = 9 + rng() ** 2 * 74, top = 150 + rng() * 140, end = 22 + rng() * 70, color = rng() < 0.72 ? '34, 25, 15' : '226, 220, 200', a = 0.08 + rng() * 0.16;
    for (const at of [x - 768, x]) for (let j = 0; j < 9; j++) {
      const from = at + rng() * w * 0.6, wet = g.createLinearGradient(0, top, 0, end);
      wet.addColorStop(0, `rgba(${color}, 0)`); wet.addColorStop(0.15, `rgba(${color}, ${a * 0.3})`); wet.addColorStop(0.6, `rgba(${color}, ${a * 0.2})`); wet.addColorStop(1, `rgba(${color}, 0)`);
      g.fillStyle = wet; g.fillRect(from, end, w * (0.15 + rng() * 0.4), top - end);
    }
  }
}

/** 천장(가운데가 512)에 엉긴 매연과, 이음매에서 물이 새어 흰 가루를 남긴 자국 */
function soot(g: Canvas) {
  const rng = createRng(171);
  for (let i = 0; i < 260; i++) {
    const x = rng() * 768, y = 512 + (rng() + rng() + rng() - 1.5) * 190, w = 40 + rng() * 150, h = 8 + rng() * 34, color = rng() < 0.82 ? '#120d0838' : '#cfc8b41c';
    // 그림이 이어 붙는 자리에서 얼룩이 잘리지 않게 양쪽에 한 번씩 더 그려요.
    for (const at of [x - 768, x, x + 768]) {
      const smoke = g.createRadialGradient(0, 0, 0, 0, 0, 1);
      smoke.addColorStop(0, color); smoke.addColorStop(1, '#120d0800');
      g.save(); g.translate(at, y); g.scale(w, h); g.fillStyle = smoke; g.fillRect(-1, -1, 2, 2); g.restore();
    }
  }
  for (let i = 0; i < 26; i++) {
    const side = rng() < 0.5 ? -1 : 1, x = i < 14 ? [2, 386][i % 2] + (rng() - 0.5) * 16 : rng() * 760, from = 512 + side * rng() * 90, length = 40 + rng() * 130;
    for (let j = 0; j < 7; j++) {
      const l = length * (0.3 + 0.7 * rng()), drip = g.createLinearGradient(0, from, 0, from + side * l);
      drip.addColorStop(0, j < 5 ? '#0d0b089c' : '#d9d5c67a'); drip.addColorStop(1, '#0d0b0800');
      g.fillStyle = drip; g.fillRect(x + (rng() - 0.5) * 15, Math.min(from, from + side * l), 1 + rng() * 4, l);
    }
  }
}

// 표지와 렌즈를 한 장에 모아 길 한 조각당 한 번만 그려요.
export function sheeting() {
  return paint(1024, 512, g => {
    g.fillStyle = '#fff'; g.fillRect(0, 0, 1024, 512);
    g.save();
    g.fillStyle = '#fabb08'; g.fillRect(0, 0, 256, 256);
    g.strokeStyle = '#151716'; g.lineWidth = 5; g.strokeRect(5, 5, 246, 246);
    g.beginPath(); g.moveTo(65, 21); g.lineTo(141, 21); g.lineTo(209, 128); g.lineTo(141, 235); g.lineTo(65, 235); g.lineTo(133, 128);
    g.fillStyle = '#101213'; g.fill();
    g.translate(256, 0);
    g.beginPath(); g.rect(0, 0, 256, 256); g.clip();
    g.fillStyle = '#ecb713'; g.fillRect(0, 0, 256, 256);
    g.beginPath(); g.moveTo(128, 3); g.lineTo(253, 253); g.lineTo(3, 253); g.closePath();
    g.strokeStyle = '#ce1719'; g.lineWidth = 39; g.stroke();
    // 달리면 옆으로 번져서, 진짜 표지보다 조금 굵어야 읽혀요.
    g.strokeStyle = '#101213'; g.lineWidth = 30;
    g.beginPath(); g.moveTo(98, 216); g.lineTo(98, 176); g.quadraticCurveTo(98, 148, 124, 148); g.lineTo(140, 148); g.stroke();
    g.fillStyle = '#101213'; g.beginPath(); g.moveTo(132, 104); g.lineTo(186, 148); g.lineTo(132, 192); g.fill();
    g.restore();
    // 반사판의 렌즈. 프리즘마다 되돌리는 빛이 달라야 하얀 동그라미로 뭉개지지 않아요. 붙일 때 위아래로 두 배 늘어나요.
    const prism = createRng(64);
    g.fillStyle = '#3a3d40'; g.fillRect(512, 0, 256, 256);
    for (let row = 0; row < 10; row++) for (let i = 0; i < 7; i++) {
      const x = 531 + (i + (row % 2) / 2) * 31, y = 67 + row * 13.5, light = 115 + 140 * prism() ** 0.7;
      g.fillStyle = `rgb(${light}, ${light}, ${light})`;
      g.beginPath();
      for (let j = 0; j < 6; j++) g.lineTo(x + 16 * Math.sin(j * Math.PI / 3), y + 8 * Math.cos(j * Math.PI / 3));
      g.fill();
    }
    g.textBaseline = 'middle'; g.textAlign = 'center';
    for (const [x, label, bg] of [[0, '비상전화', '#006342'], [256, '비상구', '#007948'], [512, '제설함', '#f7bc19']] as const) {
      g.fillStyle = bg; g.fillRect(x, 256, 256, 256);
      g.fillStyle = x === 512 ? '#23201e' : '#f6f9f5';
      g.strokeStyle = g.fillStyle; g.lineWidth = 5; g.strokeRect(x + 9, 265, 238, 238);
      g.font = font(x === 512 ? 127 : 55);
      g.fillText(label, x + 128, x === 512 ? 390 : 451, 220);
      if (x !== 512) {
        g.font = font(122); g.fillText(x ? '➜' : '☎', x + 128, 351);
      }
    }
    const rng = createRng(111);
    g.fillStyle = '#43261462';
    for (let i = 0; i < 1200; i++) g.fillRect(rng() * 1024, 256 - rng() ** 3 * 90, rng() * 3, rng() * 4);
    grain(g, 22);
  });
}

// 거울 속 작은 풍경은 별도 카메라 대신 굽은 유리의 반사 방향으로 읽어요.
export function mirrorGlass() {
  const sky = paint(512, 384, g => {
    const rng = createRng(85);
    const gradient = g.createLinearGradient(0, 0, 0, 384);
    gradient.addColorStop(0, '#192231'); gradient.addColorStop(0.45, '#697888');
    gradient.addColorStop(0.55, '#989fa6'); gradient.addColorStop(1, '#303845');
    g.fillStyle = gradient; g.fillRect(0, 0, 512, 384);
    for (let i = 0; i < 140; i++) {
      const x = rng() * 512, y = 197 + 16 * Math.sin(x * 0.034);
      const height = (rng() + 0.4) * (20 + Math.abs(x - 242) * 0.51);
      g.fillStyle = i < 75 ? '#303d49' : '#101823';
      g.fillRect(x - 1, y - height, 2, height + 6);
      for (let j = 1; j <= 9; j++) {
        const w = height * 0.019 * j, t = y - height + j * height * 0.08;
        g.beginPath(); g.moveTo(x - w, t + w * 0.61); g.lineTo(x, t - w * 0.92); g.lineTo(x + w, t + w * 0.61); g.fill();
      }
    }
    for (let y = 190; y < 384; y++) {
      const d = (y - 190) / 194, x = 241 + 264 * d - 132 * Math.sin(d * 3), w = d * 243;
      g.fillStyle = rng() < 0.5 ? '#747d86' : '#7e8791';
      g.fillRect(x - w - 8, y, 2 * w + 16, 1);
      g.fillStyle = rng() < 0.5 ? '#343d4b' : '#39424f';
      g.fillRect(x - w, y, 2 * w, 1);
      for (let j = -3; j <= 3; j++) {
        g.fillStyle = '#acb4c126';
        g.fillRect(x + j * w * 0.286, y, w * 0.085 * rng(), 1);
      }
    }
    for (let j = 1; j <= 8; j++) {
      const d = j * j / 64, x = 241 + 264 * d - 132 * Math.sin(d * 3) - d * 259, y = 190 + d * 194;
      g.fillStyle = '#222932'; g.fillRect(x, y - d * 44, d * 7, d * 44);
      g.fillStyle = '#ffdea4'; g.fillRect(x, y - d * 44, d * 7, d * 8);
    }
    grain(g, 18);
  });
  const glass = new THREE.MeshStandardMaterial({
    color: 0x313943, metalness: 0.92, roughness: 0.105, emissiveMap: sky, emissive: 0xffffff, emissiveIntensity: 0.32,
  });
  glass.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>', `
      vec3 ray = reflect(-normalize(vViewPosition), normal);
      vec2 uvGlass = .5 + (vEmissiveMapUv - .5) * .41 + ray.xy * .264;
      totalEmissiveRadiance *= texture2D(emissiveMap, uvGlass).rgb;`);
  };
  return glass;
}

export function patina(g: Canvas) {
  const { width, height } = g.canvas, rng = createRng(44);
  const grime = g.createLinearGradient(0, 0, 0, height);
  grime.addColorStop(0, '#26231860'); grime.addColorStop(0.27, '#332e1608');
  grime.addColorStop(0.79, '#23231016'); grime.addColorStop(1, '#26160874');
  g.fillStyle = grime; g.fillRect(0, 0, width, height);
  for (let i = 0; i < 640; i++) {
    g.fillStyle = i % 3 ? '#e6d3ab27' : '#46342040';
    g.fillRect(rng() * width, height * (1 - rng() ** 2), rng() * 4, rng() * 2.5);
  }
}

export function catchFence() {
  const map = tile(128, 128, g => {
    g.strokeStyle = '#615f59'; g.lineWidth = 2.7;
    g.beginPath();
    for (let x = -128; x <= 256; x += 32) {
      g.moveTo(x, 0); g.lineTo(x + 128, 128);
      g.moveTo(x, 0); g.lineTo(x - 128, 128);
    }
    g.stroke();
  });
  return new THREE.MeshStandardMaterial({ map, side: THREE.DoubleSide, roughness: 0.72, alphaTest: 0.26, alphaToCoverage: true });
}

// 막대마다 다른 높이로 늘어나지 않게 소금 자국과 잔흠집은 월드 좌표로 입혀요.
export function weathering() {
  const map = tile(256, 256, g => {
    const rng = createRng(824);
    g.fillStyle = '#f3f4f5'; g.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 1000; i++) {
      g.fillStyle = i % 4 ? '#46332113' : '#2b25231c';
      g.fillRect(256 * rng(), 256 * rng(), rng() * 3 + 0.4, rng() ** 3 * 17 + 1);
    }
    grain(g, 24);
  });
  return map;
}

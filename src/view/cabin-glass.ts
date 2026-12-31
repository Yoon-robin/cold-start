import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { clamp, createRng, noise1 } from '../sim/random.ts';
import type { Finishes } from './cabin-finish.ts';
import { batch, bend, dial, group, pad, part, range, skin, tube, type Point } from './cabin-parts.ts';
import { LAMPS } from './snowfall.ts';
import { paint } from './textures.ts';

const PIVOTS = [-269, 218];
const BASE = 900, RISE = 540, RUN = 678, PIVOT_Y = 886;
const TILT = Math.atan2(RUN, RISE);
const SPAN = Math.hypot(RISE, RUN);
const OFFSET = (BASE - PIVOT_Y) / Math.cos(TILT);
const PARK = 0.041;
const ARC = 2.45;
const LENGTH = 556;

export function wipers(parent: THREE.Group, m: Finishes) {
  return PIVOTS.map(x => {
    const arm = group(parent, x, PIVOT_Y, -1032, TILT);
    const blade = group(arm);
    part(blade, m.trim, dial([[16, -28], [16, -21], [12, -18], [12, -12], [19, -10], [20, -3], [15, 2], [0, 2]], 16), 0x292c2e);
    part(blade, m.trim, pad(103, 19, 14, 8, 3).translate(45, 0, -24), 0x191a1c);
    part(blade, m.trim, new THREE.CylinderGeometry(6, 6, 22, 10).translate(89, 0, -24), 0x454749);
    part(blade, m.trim, tube([[90, 0, -24], [125, -3, -31], [271, -4, -37], [297, -1, -35], [320, 0, -29]], 4.3, 6, 7), 0x2c3033);
    part(blade, m.trim, pad(39, 12, 18, 4, 2).translate(318, 0, -23), 0x222527);
    for (const x of [158, 318, 478]) {
      const width = x === 318 ? 238 : 150;
      const h = x === 318 ? 24 : 15;
      const bridge = skin(range(8).map(t => {
        const z = -9 - (h - 9) * (1 - (t * 2 - 1) ** 2);
        return [[-3, 0], [-3, -4], [3, -4], [3, 0]].map(([y, d]): Point => [x + (t - 0.5) * width, y, z + d]);
      }), true);
      part(blade, m.trim, bridge, 0x333639);
      for (const s of [-1, 1]) part(blade, m.trim, new THREE.BoxGeometry(8, 9, 7).translate(x + s * width / 2, 0, -10), 0x232529);
    }
    part(blade, m.trim, pad(LENGTH - 80, 7, 5, 2).translate(318, 0, -7), 0x18191a);
    part(blade, m.trim, new THREE.BoxGeometry(LENGTH - 80, 2, 5).translate(318, 0, -3), 0x090a0b);
    batch(blade);
    return blade;
  });
}

/** 와이퍼가 한 번 쓸고 다음에 쓸기까지, 그리고 한쪽으로 가는 데 걸리는 시간(초). 물방울이 닦이는 때도 이 값을 봐요. */
export const CYCLE = 3, STROKE = 0.55;
/** 쓸기 시작한 지 cycle초일 때 날의 각 */
export function wiperAngle(cycle: number) {
  const sweep = cycle < STROKE ? cycle / STROKE : cycle < 2 * STROKE ? 2 - cycle / STROKE : 0;
  return PARK + sweep * ARC;
}

export function bonnet(body: THREE.Group, m: Finishes) {
  const rand = createRng(81);
  const height = (x: number, t: number) => {
    const v = Math.abs(x) / 800;
    const ridge = Math.exp(-(((v - 0.51 - t * 0.12) * 11) ** 2));
    const line = Math.exp(-(((v - 0.78) * 19) ** 2));
    return 868 - 35 * v ** 2 - 49 * v ** 6 + 13 * ridge + 6 * line - 45 * t - 101 * t ** 5;
  };
  const paintwork = skin(range(68).map(u => {
    const x = (u - 0.5) * 1620;
    return range(15).map((t): Point => [x, height(x, t), -996 - t * 1170]);
  }));
  part(body, m.lacquer, paintwork, 0x374f63);
  part(body, m.enamel, pad(1620, 72, 112, 30, 8).translate(0, 848, -989), 0x171c21);
  for (const s of [-1, 1]) {
    const ridge = range(18).map((t): Point => [s * 648, height(648, t) + 0.4, -996 - 1170 * t]);
    part(body, m.enamel, tube(ridge, 2.3, 5), 0x0b1016);
    const snow = skin(range(90).map(t => {
      const x = 640 + Math.sin(t * 9) * 26 + Math.sin(t * 23 + 2) * 11;
      const depth = 12 + 6 * Math.sin(11 * t + 1) + 3 * Math.sin(31 * t);
      return [0, 0.05, 0.13, 0.23, 0.35, 0.47, 0.58, 0.69, 0.8, 0.91, 1].map((u): Point => {
        const at = x + (800 - x) * u;
        return [s * at, height(at, t) + Math.sin(u * Math.PI) * (depth + (rand() - 0.5) * 9) - 2, -996 - 1170 * t];
      });
    }));
    part(body, m.snow, snow, 0xabbcc9);
  }
  for (const x of [-350, 350]) part(body, m.enamel, pad(29, 13, 24, 5, 3).translate(x, height(x, 0.22) + 3, -1254), 0x17181b);
  const bank = skin(range(100).map(t => {
    const x = 1580 * (t - 0.5), h = 9 + Math.sin(t * 17) * 3 + rand() * 4 + 26 * (x / 800) ** 6;
    return [[-1000, 873], [-1033, 880 + h], [-1054, 877 + h * 0.91], [-1083 - rand() * 29, 857], [-1153, 823]].map(([z, y]): Point => [x, y, z]);
  }));
  part(body, m.snow, bank, 0xaebfcb);
}

/** 앞이 밀려 들어온 보닛. 가로로 한 번 접혀 지붕처럼 솟고, 앞쪽 가운데는 부딪힌 것에 눌려 패여요. */
export function buckle(whole: THREE.BufferGeometry, amount: number): THREE.BufferGeometry {
  return bend(whole.clone(), (x, y, z) => {
    const t = clamp((-z - 996) / 1170, 0, 1), side = Math.abs(x + 90) / 800;
    // 접힌 줄은 가운데가 뒤로 밀리고, 양 끝은 경첩과 모서리에 붙들려 덜 솟아요.
    const fold = 0.34 + 0.2 * side, rise = t < fold ? t / fold : (1 - t) / (1 - fold);
    const wave = noise1(x * 0.0045 + 3, 32) * 8 * rise;
    return [x, y + amount * (rise * 230 * (1 - 0.75 * side) + wave - 60 * t ** 3), z + amount * (90 * rise + 230 * t * Math.exp(-((side * 2.2) ** 2)) + 90 * t)];
  });
}

function film() {
  const rand = createRng(371);
  return paint(1024, 512, g => {
    g.fillStyle = '#000'; g.fillRect(0, 0, 1024, 512);
    // 한 장의 적색 채널에는 닦인 자국, 녹색에는 먼지, 청색에는 비친 대시보드를 담아요.
    g.globalCompositeOperation = 'lighter';
    for (const x of PIVOTS) for (let i = 0; i < 210; i++) {
      const a = 0.04 + rand() * 1.4;
      g.beginPath();
      const r = 80 + rand() * (LENGTH - 80);
      g.ellipse((x + 800) * 0.64, 512 * (1 + OFFSET / SPAN), r * 0.64, r * 512 / SPAN, 0, -a - rand() * 1.1, -a);
      g.strokeStyle = 'rgba(255,0,0,' + (0.03 + 0.31 * rand() ** 4) + ')';
      g.lineWidth = rand() * 1.7 + 0.45;
      g.stroke();
    }
    for (let i = 0; i < 4500; i++) {
      g.fillStyle = 'rgba(0,255,0,'+(0.1 + rand() * 0.75)+')';
      g.fillRect(rand() * 1024, rand() * 512, 0.5 + rand(), 0.4 + rand());
    }
    const glow = g.createLinearGradient(0, 324, 0, 512);
    glow.addColorStop(0,'#000'); glow.addColorStop(0.55,'#000039'); glow.addColorStop(1,'#000075');
    g.fillStyle = glow;
    g.beginPath(); g.moveTo(0, 512); g.lineTo(0, 437); g.lineTo(110, 424);
    g.bezierCurveTo(177, 352, 365, 359, 425, 423);
    g.lineTo(1024, 445); g.lineTo(1024, 512); g.closePath(); g.fill();
    g.strokeStyle = '#00004f'; g.lineWidth = 4;
    g.beginPath(); g.moveTo(118, 431); g.bezierCurveTo(199, 363, 342, 368, 414, 428); g.stroke();
    for (const x of [119, 612]) for (let i = 0; i < 4; i++) g.fillRect(x, 475 + i * 3, 280, 1);
  });
}

/** 앞유리에 거미줄처럼 가는 금. 부딪힌 순간 퍼지고, 그 뒤로도 조금씩 더 자라요. */
export function cracks(parent: THREE.Group, light: THREE.Color) {
  const rand = createRng(907);
  const at: number[] = [], reach: number[] = [], glint: number[] = [];
  // 좌표는 금이 시작한 점에서 잰 유리 위의 거리(m)예요.
  const line = (points: [number, number][], width: number) => points.slice(1).forEach(([x, y], i) => {
    const [px, py] = points[i], l = Math.hypot(x - px, y - py) || 1;
    const nx = (-(y - py) / l) * width, ny = ((x - px) / l) * width, shine = 0.25 + 0.75 * rand() ** 2;
    for (const [a, b, s] of [[px, py, 1], [px, py, -1], [x, y, 1], [x, y, 1], [px, py, -1], [x, y, -1]]) {
      at.push(a + nx * s, b + ny * s, 0);
      reach.push(Math.hypot(a, b));
      glint.push(shine);
    }
  });
  const spokes = range(19).map((t) => {
    const from = t * Math.PI * 2 * (18 / 19) + rand() * 0.2, far = 0.16 + 0.75 * rand() ** 1.7;
    let angle = from;
    const points: [number, number][] = [[0, 0]];
    while (Math.hypot(...points[points.length - 1]) < far) {
      const [x, y] = points[points.length - 1], step = 0.014 + rand() * 0.035;
      angle = from + (angle - from) * 0.8 + (rand() - 0.5) * 0.34;
      points.push([x + Math.cos(angle) * step, y + Math.sin(angle) * step]);
    }
    line(points, 0.0007 + rand() * 0.0006);
    if (rand() < 0.55) {
      const [x, y] = points[Math.floor(points.length * 0.55)], turn = from + (rand() < 0.5 ? -0.7 : 0.7);
      line([[x, y], [x + Math.cos(turn) * 0.06, y + Math.sin(turn) * 0.06], [x + Math.cos(turn * 0.95 + from * 0.05) * (0.1 + rand() * 0.1), y + Math.sin(turn) * 0.15]], 0.0006);
    }
    return points;
  });
  const on = (points: [number, number][], r: number) => points.find((p) => Math.hypot(...p) >= r);
  for (const r of [0.012, 0.022, 0.036, 0.055, 0.085, 0.13]) spokes.forEach((spoke, i) => {
    const a = on(spoke, r * (0.9 + rand() * 0.25)), b = on(spokes[(i + 1) % spokes.length], r * (0.9 + rand() * 0.25));
    if (a && b && rand() < 1.05 - r * 4) line([a, [(a[0] + b[0]) * 0.51, (a[1] + b[1]) * 0.51], b], 0.0006);
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  geometry.setAttribute('reach', new THREE.Float32BufferAttribute(reach, 1));
  geometry.setAttribute('glint', new THREE.Float32BufferAttribute(glint, 1));
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    uniforms: { uReach: { value: 0 }, uLight: { value: light }, uFrom: { value: new THREE.Vector2() } },
    vertexShader: `
      attribute float reach, glint;
      uniform float uReach; uniform vec2 uFrom;
      varying float vShow, vGlint; varying vec2 vPane;
      void main() {
        vec2 q = position.xy + uFrom;
        float t = q.y / ${(SPAN / 1000).toFixed(5)};
        vShow = uReach - reach; vGlint = glint; vPane = vec2(q.x, t);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(q.x, ${BASE / 1000} + ${RISE / 1000} * t, -1. + ${RUN / 1000} * t - .001, 1.);
      }`,
    fragmentShader: `
      uniform vec3 uLight;
      varying float vShow, vGlint; varying vec2 vPane;
      void main() {
        if (vShow < 0. || vPane.y < 0. || vPane.y > 1. || abs(vPane.x) > .8 - .2 * vPane.y) discard;
        float a = .35 + .5 * vGlint;
        gl_FragColor = vec4((uLight * 2.2 + vec3(.05, .055, .06)) * vGlint * a, a * .8);
      }`,
  });
  const mesh = new THREE.Mesh(geometry, mat);
  mesh.frustumCulled = false;
  mesh.visible = false;
  mesh.renderOrder = 6;
  parent.add(mesh);
  let age = 0, limit = 0;
  return {
    mesh,
    /** x는 차 가운데에서 잰 자리, size는 금이 퍼지는 거리(m) */
    open(x: number, size: number): void {
      mat.uniforms.uFrom.value.set(x, 0.24);
      age = 0; limit = size;
      mesh.visible = true;
    },
    close(): void { mesh.visible = false; },
    update(dt: number): void {
      if (!mesh.visible) return;
      age += dt;
      mat.uniforms.uReach.value = limit * (0.7 * Math.min(1, age / 0.07) + 0.3 * (1 - Math.exp(-age * 0.9)));
    },
  };
}

/** 앞유리. 와이퍼가 닿지 않는 위쪽과 구석에는 젖은 눈이 얼룩지고, 닦인 자리에는 물막이 활처럼 남아요. 둘 다 등불을 마주 볼 때만 그 둘레에서 환하게 떠요. lamps와 tints는 길가의 등(snowfall.ts)이에요. */
export function windscreen(parent: THREE.Group, light: THREE.Color, lamps: THREE.IUniform, tints: THREE.IUniform) {
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.FrontSide,
    // 투명도는 움직임에 흐려지지 않는 몫이에요(post.ts). 짙은 얼룩일수록 풍경과 함께 번지지 않아요.
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
    uniforms: {
      uCycle: { value: 0 }, uPeriod: { value: CYCLE }, uWet: { value: 0.3 }, uLight: { value: light }, uFilm: { value: film() }, uLamps: lamps, uTints: tints,
      uSpan: { value: SPAN / 1000 }, uOffset: { value: OFFSET / 1000 },
      uPivot: { value: new THREE.Vector2(...PIVOTS.map(x => x * 0.001)) }, uPark: { value: PARK }, uArc: { value: ARC }, uRadius: { value: LENGTH / 1000 },
    },
    vertexShader: `
      uniform float uSpan, uOffset;
      varying vec2 vPane; varying vec3 vAt;
      void main() {
        vPane = vec2(position.x, uv.y * uSpan + uOffset);
        vAt = (modelMatrix * vec4(position, 1.)).xyz;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }`,
    fragmentShader: /* glsl */ `
      uniform float uCycle, uPeriod, uWet, uArc, uRadius, uPark, uSpan, uOffset;
      uniform vec3 uLight, uLamps[${LAMPS}], uTints[${LAMPS}];
      uniform vec2 uPivot;
      uniform sampler2D uFilm;
      varying vec2 vPane; varying vec3 vAt;
      vec3 hash(vec2 p) {
        vec3 q = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973));
        q += dot(q, q.yxz + 33.33);
        return fract((q.xxy + q.yzz) * q.zyx);
      }
      float soft(vec2 p) { vec2 i = floor(p), f = fract(p); f *= f * (3. - 2. * f); return mix(mix(hash(i).x, hash(i + vec2(1., 0.)).x, f.x), mix(hash(i + vec2(0., 1.)).x, hash(i + 1.).x, f.x), f.y); }
      // x는 닦인 뒤 지난 시간, y는 닦인 자리에서 밖으로 나간 거리(m)
      vec2 wiped(vec2 p) {
        float age = 14., out_ = 9.;
        for (int i = 0; i < 2; i++) {
          vec2 d = p - vec2(uPivot[i], 0.);
          float r = length(d), q = (atan(d.y, d.x) - uPark) / uArc;
          out_ = min(out_, max(max(r - uRadius, .08 - r), max(-q, q - 1.) * uArc * r));
          if (r < uRadius && r > .08 && q > 0. && q < 1.) {
            float up = q * ${STROKE.toFixed(3)}, down = (2. - q) * ${STROKE.toFixed(3)};
            float since = uCycle > down ? uCycle - down : uCycle > up ? uCycle - up : uCycle + uPeriod - down;
            age = min(age, since);
          }
        }
        return vec2(age, max(out_, 0.));
      }
      void main() {
        vec2 past = wiped(vPane), uv = vec2(vPane.x / 1.6 + .5, (vPane.y - uOffset) / uSpan);
        float drops = 0.;
        for (float k = 0.; k < 2.; k++) {
          vec2 g = vPane * (k == 0. ? 46. : 88.);
          vec3 h = hash(floor(g) + k * 57.);
          vec2 d = fract(g) - .25 - h.xy * .5;
          drops += step(h.z, uWet * past.x * .05) * (1. - smoothstep(.03, .22, length(d * vec2(1., .8 + h.x * .5)))) * (.35 + h.y * .5);
        }
        vec3 film = texture2D(uFilm, uv).rgb;
        // 겹마다 돌려 놓아야 칸을 따라 각진 얼룩이 안 생겨요.
        mat2 turn = mat2(.8, .6, -.6, .8);
        float blot = soft(vPane * 29.) * .3 + soft(turn * vPane * 71.) * .4 + soft(turn * turn * vPane * 190.) * .3;
        // 날이 닿지 않는 데에는 잔 물방울과 녹다 만 눈알갱이가 다닥다닥 붙어 있어요.
        float specks = 0.;
        for (float k = 0.; k < 3.; k++) {
          vec2 g = turn * vPane * (k == 0. ? 62. : k == 1. ? 118. : 205.) + k * 19.;
          vec3 h = hash(floor(g) + k * 31.);
          float size = .1 + .3 * h.z * h.z;
          specks += (1. - smoothstep(size * .55, size, length(fract(g) - .5 - (h.xy - .5) * .5))) * step(.45, hash(floor(g) + k * 77.).x) * (.4 + .6 * h.x);
        }
        // 날이 밀어 놓은 젖은 눈이 닦인 자리의 테두리를 따라 두둑하게 남아요.
        float off = past.y + (blot - .5) * .008, ridge = smoothstep(.0, .004, off) * (1. - smoothstep(.006, .024, off));
        float slush = smoothstep(.0, .01, off) * (.13 + .17 * smoothstep(.3, .75, blot) + .42 * min(specks, 1.)) + ridge * (.15 + .5 * blot);
        float water = film.r * .5 + film.g * .1 + .03 + .02 * min(past.x, 3.);
        float edge = min(.8 - .2 * uv.y - abs(vPane.x), min(uv.y, 1. - uv.y) * uSpan);
        float frost = 1. - smoothstep(.01, .1, edge + (blot - .5) * .09);
        float dirt = min(1., (max(slush, frost * .8) + water) * (.55 + uWet) + drops);
        // 유리에 묻은 것은 빛을 앞으로 흩어요. 등을 똑바로 볼수록 환하고, 돌아서면 까만 얼룩이에요.
        vec3 ray = normalize(vAt - cameraPosition), glare = uLight * .55 + vec3(.0022, .0020, .0018);
        for (int i = 0; i < ${LAMPS}; i++) {
          vec3 to = uLamps[i] - cameraPosition; float far = dot(to, to);
          glare += uTints[i] * 16. / (60. + far) / (1. + 45. * (1. - dot(ray, to) / sqrt(far)));
        }
        vec3 light = glare * (dirt + drops * .4);
        // 계기 덮개 위에 비친 계기판의 푸른 빛
        vec2 panel = (vPane - vec2(-.37,.064)) * vec2(3.8,16.);
        light += (vec3(.0032) + vec3(.012,.034,.024) * (1. - smoothstep(.1,1.,dot(panel,panel)))) * film.b;
        // 진짜 유리 끝의 까만 점무늬는 길을 볼 때 초점이 안 맞아 뿌옇게 옅어져요. 점을 그리면 톱니처럼 보여요.
        float mask = 1. - smoothstep(.008, .05, edge);
        gl_FragColor = vec4(mix(light, vec3(.0008), mask), max(mask, min(.82, max(slush, frost) * .4 + water * .12 + drops * .3)));
      }`,
  });
  const pane = skin([0, 1].map(t => [-1, 1].map((s): Point =>
    [s * (0.8 - 0.2 * t), (BASE + RISE * t) / 1000, -1 + RUN * t / 1000])));
  pane.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 1, 1], 2));
  part(parent, mat, pane).renderOrder = 5;
  return mat;
}

/** 옆 창. 닦이지 않아서 녹은 눈이 물방울로 맺히고, 달리면 바람에 밀려 뒤로 기어가요. */
export function sideGlass(parent: THREE.Group, light: THREE.Color) {
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    // 투명도는 바깥만 흐리게 하는 표시예요. 지워야 물방울이 풍경과 함께 번지지 않아요.
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.ZeroFactor,
    uniforms: { uWet: { value: 0.45 }, uCrawl: { value: 0 }, uLight: { value: light } },
    vertexShader: `
      varying vec2 vPane;
      void main() {
        vPane = vec2(position.z + step(0., position.x) * 9., position.y);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }`,
    fragmentShader: /* glsl */ `
      uniform float uWet, uCrawl;
      uniform vec3 uLight;
      varying vec2 vPane;
      vec3 hash(vec2 p) {
        vec3 q = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973));
        q += dot(q, q.yxz + 33.33);
        return fract((q.xxy + q.yzz) * q.zyx);
      }
      // 칸마다 물방울 하나. x는 덮은 정도, yz는 방울 안의 자리(-1..1)예요.
      vec3 bead(vec2 p, float share, float stretch) {
        vec2 cell = floor(p); vec3 h = hash(cell);
        float grown = smoothstep(0., .12, share - h.z), size = (.09 + .25 * h.x * h.x * h.x) * grown;
        vec2 d = (fract(p) - .5 - (h.xy - .5) * .45) * vec2(1. / stretch, 1.);
        float r = length(d), soften = fwidth(p.y) * 1.3;
        return vec3(step(.01, size) * (1. - smoothstep(size - soften, size + soften, r)), d / max(size, .01));
      }
      void main() {
        vec3 drop = bead(vPane * 130., uWet * .45, 1.);
        vec3 big = bead(vPane * 62. + 7., uWet * .5, 1.); if (big.x > drop.x) drop = big;
        // 바람에 밀려 가는 방울. 줄마다 빠르기가 달라요.
        float row = floor(vPane.y * 60.);
        vec3 run = bead(vec2(vPane.x * 24. - uCrawl * (.4 + hash(vec2(row, 5.)).x), vPane.y * 60.), uWet * .3, .6); if (run.x > drop.x) drop = run;
        // 방울은 풍경을 뒤집어 비춰요. 위쪽에 환한 눈밭이 초승달처럼 모이고, 나머지는 뒤가 살짝 어둡게 비쳐요.
        // 더 밝히면 까만 숲 앞에서 구슬을 붙인 것처럼 떠요.
        vec3 color = (uLight * 1.8 + vec3(.009, .011, .014)) * smoothstep(-.1, .75, drop.z) * drop.x;
        if (drop.x < .2) discard;
        gl_FragColor = vec4(color, drop.x * .3);
      }`,
  });
  // 앞쪽 끝과 기울기는 앞기둥(cabin-trim.ts의 posts)의 가운데 선이에요. 더 안쪽이면 방울이 기둥 위에 떠요.
  const panes = [-1, 1].map((s) => skin([[0.87, 0.821, -0.977], [1.45, 0.614, -0.273]].map(([y, x, front]) => [front, 1.4].map((z): Point => [s * x, y, z]))));
  part(parent, mat, mergeGeometries(panes)).renderOrder = 5;
  return mat;
}

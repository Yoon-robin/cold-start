import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { clamp, createRng, noise1 } from '../sim/random.ts';
import type { Finishes } from './cabin-finish.ts';
import { PANE } from './cabin-light.ts';
import { batch, bend, dial, pad, part, range, skin, tube, type Point } from './cabin-parts.ts';
import { LAMPS } from './snowfall.ts';
import { buildBonnet } from './rally.ts';
import { paint } from './textures.ts';

const PIVOTS = [-269, 218];
const BASE = PANE.low * 1000, RISE = PANE.rise * 1000, RUN = PANE.run * 1000, PIVOT_Y = 886;
const TILT = Math.atan2(RUN, RISE);
const SPAN = Math.hypot(RISE, RUN);
const OFFSET = (BASE - PIVOT_Y) / Math.cos(TILT);
const PARK = 0.041;
const ARC = 2.45;
const LENGTH = 556;

export function wipers(parent: THREE.Group, m: Finishes) {
  const blade = new THREE.Group();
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
  const { geometry, material } = blade.children[0] as THREE.Mesh;
  const mesh = new THREE.InstancedMesh(geometry, material, PIVOTS.length);
  mesh.frustumCulled = false;
  parent.add(mesh);
  const pose = new THREE.Object3D();
  return (angle: number) => {
    pose.rotation.set(TILT, 0, angle);
    PIVOTS.forEach((x, i) => {
      pose.position.set(x, PIVOT_Y, -1032);
      pose.updateMatrix();
      mesh.setMatrixAt(i, pose.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
  };
}

/** 와이퍼가 한 번 쓸고 다음에 쓸기까지, 그리고 한쪽으로 가는 데 걸리는 시간(초). 물방울이 닦이는 때도 이 값을 봐요. */
export const CYCLE = 3, STROKE = 0.55;
/** 쓸기 시작한 지 cycle초일 때 날의 각 */
export function wiperAngle(cycle: number) {
  const sweep = cycle < STROKE ? cycle / STROKE : cycle < 2 * STROKE ? 2 - cycle / STROKE : 0;
  return PARK + sweep * ARC;
}

export function bonnet(body: THREE.Group, m: Finishes) {
  const panel = buildBonnet().scale(1000, 1000, 1000);
  // 차체와 같은 판을 뒤쪽 경첩에서 조금 세워 배기구가 카울 위로 보여요.
  panel.translate(0,-880,940).rotateX(.036).translate(0,880,-940);
  panel.deleteAttribute('gloss');
  part(body, m.lacquer, panel);
  const pod = (geo: THREE.BufferGeometry, color: number) => {
    const uv = geo.attributes.uv.clone();
    for (let i = 0; i < uv.count; i++) uv.setXY(i, .91, .055);
    part(body, m.lacquer, geo.setAttribute('uv1', uv), color);
  };
  pod(pad(768, 91, 132, 40, 12).translate(0, 701, -1912), 0x151921);
  for (const x of [-285, -95, 95, 285]) {
    pod(dial([[94,-70],[94,-56],[88,-51],[83,1],[68,33],[46,50],[28,54],[0,54]],24).translate(x,687,-1933), 0x272c34);
    pod(dial([[94,-71],[96,-69],[96,-64],[94,-62]],24).translate(x,687,-1933), 0x85929f);
  }
}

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
    /** x는 차 가운데에서 잰 자리, size는 금이 퍼지는 거리(m). isOld면 벌써 다 퍼져 있어요. */
    open(x: number, size: number, isOld: boolean): void {
      mat.uniforms.uFrom.value.set(x, 0.24);
      age = isOld ? 60 : 0; limit = size;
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
export function windscreen(parent: THREE.Group, light: THREE.Color, lamps: THREE.IUniform, tints: THREE.IUniform, beam: THREE.IUniform) {
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.FrontSide,
    // 투명도는 움직임에 흐려지지 않는 몫이에요(post.ts). 짙은 얼룩일수록 풍경과 함께 번지지 않아요.
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
    uniforms: {
      uCycle: { value: 0 }, uPeriod: { value: CYCLE }, uWet: { value: 0.3 }, uLight: { value: light }, uFilm: { value: film() }, uLamps: lamps, uTints: tints, uBeam: beam,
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
      uniform float uBeam, uCycle, uPeriod, uWet, uArc, uRadius, uPark, uSpan, uOffset;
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
        // 눈은 먼 길을 보고 있어서 코앞의 유리에 묻은 것은 초점이 나가요. 방울은 군데군데 모이고 크기가 저마다 달라요. 고르게 뿌리면 눈발이 아니라 물방울무늬 천처럼 보여요.
        float fresh = min(past.x, 3.) / 3., huddle = soft(vPane * 5.3 + 3.); huddle *= huddle;
        float drops = 0.;
        for (float k = 0.; k < 2.; k++) {
          vec2 g = mat2(.8, .6, -.6, .8) * vPane * (k == 0. ? 21. : 44.) + k * 19.;
          vec3 h = hash(floor(g) + k * 57.);
          float size = .06 + .3 * h.z * h.z * h.z, r = length(fract(g) - .5 - (h.xy - .5) * .45);
          drops += step(1. - (.06 + .5 * uWet) * huddle * fresh, hash(floor(g) + k * 77.).x) * (1. - smoothstep(size * .3, size, r)) * (.2 + .8 * h.x * h.x);
        }
        vec3 film = texture2D(uFilm, uv).rgb;
        // 겹마다 돌려 놓아야 칸을 따라 각진 얼룩이 안 생겨요.
        mat2 turn = mat2(.8, .6, -.6, .8);
        float blot = soft(vPane * 8.) * .3 + soft(turn * vPane * 29.) * .3 + soft(turn * turn * vPane * 83.) * .4;
        // 날이 닿지 않는 데에는 녹다 만 눈알갱이가 붙어요. 바람이 몬 데에는 다닥다닥하고 그 옆은 거의 비고, 굵은 것은 어쩌다 하나예요. 고르게 깔면 점무늬 천 같고, 다 지우면 유리가 없는 것 같아요(188차례에 둘 다 재 봤어요).
        float swarm = soft(turn * vPane * 4.3 + 11.) * .62 + soft(vPane * 13. + 5.) * .38; swarm = mix(.34, 1., smoothstep(.26, .74, swarm));
        float specks = 0.;
        for (float k = 0.; k < 3.; k++) {
          vec2 g = turn * vPane * (k == 0. ? 52. : k == 1. ? 104. : 200.) + k * 19.;
          vec3 h = hash(floor(g) + k * 31.);
          float size = .09 + .34 * h.z * h.z * h.z, r = length((fract(g) - .5 - (h.xy - .5) * .5) * vec2(1., .7 + .5 * h.y));
          specks += (1. - smoothstep(size * .4, size, r)) * step(1. - (k == 0. ? .6 : .74) * swarm, hash(floor(g) + k * 77.).x) * (.25 + .75 * h.x);
        }
        // 날이 밀어 놓은 젖은 눈이 닦인 자리의 테두리를 따라 두둑하게 남아요.
        float off = past.y + (blot - .5) * .014, ridge = smoothstep(.0, .006, off) * (1. - smoothstep(.008, .034, off));
        float slush = smoothstep(.0, .014, off) * (.07 + .2 * smoothstep(.35, .8, blot) * (.4 + swarm) + .7 * min(specks, 1.)) + ridge * (.06 + .5 * blot * blot);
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
        // 보조등 바로 앞에 뜬 눈이 빛을 되돌려요.
        vec2 cone = (vPane - vec2(-.16,.074)) * vec2(3.4,22.);
        glare += uBeam * vec3(.042,.036,.029) / (1. + dot(cone,cone));
        vec3 light = glare * (dirt + drops * .4);
        // 계기 덮개 위에 비친 계기판의 푸른 빛
        vec2 panel = (vPane - vec2(-.37,.064)) * vec2(3.8,16.);
        light += (vec3(.0032) + vec3(.012,.034,.024) * (1. - smoothstep(.1,1.,dot(panel,panel)))) * film.b;
        // 진짜 유리 끝의 까만 점무늬는 길을 볼 때 초점이 안 맞아 뿌옇게 옅어져요. 점을 그리면 톱니처럼 보여요.
        float mask = 1. - smoothstep(.008, .05, edge);
        light += vec3(.00012) * pow(abs(sin(vPane.x * 470. + 1.3 * sin(vPane.y * 86.))), 16.);
        gl_FragColor = vec4(mix(light, vec3(.0008), mask), max(mask, min(.82, max(slush, frost) * .4 + water * .12 + drops * .3)));
      }`,
  });
  const pane = skin([0, 1].map(t => [-1, 1].map((s): Point =>
    [s * (PANE.wide + (PANE.narrow - PANE.wide) * t), (BASE + RISE * t) / 1000, -1 + RUN * t / 1000])));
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
      varying vec2 vPane; varying float vFront;
      void main() {
        vPane = vec2(position.z + step(0., position.x) * 9., position.y);
        vFront = position.z - mix(-.977, -.273, (position.y - .87) / .58);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }`,
    fragmentShader: /* glsl */ `
      uniform float uWet, uCrawl;
      uniform vec3 uLight;
      varying vec2 vPane; varying float vFront;
      vec3 hash(vec2 p) {
        vec3 q = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973));
        q += dot(q, q.yxz + 33.33);
        return fract((q.xxy + q.yzz) * q.zyx);
      }
      float soft(vec2 p) { vec2 i = floor(p), f = fract(p); f *= f * (3. - 2. * f); return mix(mix(hash(i).x, hash(i + vec2(1., 0.)).x, f.x), mix(hash(i + vec2(0., 1.)).x, hash(i + 1.).x, f.x), f.y); }
      // 칸마다 물방울 하나. x는 덮은 정도, yz는 방울 안의 자리(-1..1)예요.
      vec3 bead(vec2 p, float share, float stretch) {
        vec2 cell = floor(p); vec3 h = hash(cell);
        float grown = smoothstep(0., .12, share - h.z), size = (.09 + .25 * h.x * h.x * h.x) * grown;
        vec2 d = (fract(p) - .5 - (h.xy - .5) * .45) * vec2(1. / stretch, 1.);
        float r = length(d), soften = fwidth(p.y) * 1.3;
        return vec3(step(.01, size) * (1. - smoothstep(size - soften, size + soften, r)), d / max(size, .01));
      }
      void main() {
        // 방울은 바람이 몬 데에 모여요. 고르게 흩으면 유리에 구슬을 붙인 것처럼 보여요. 앞쪽 끝은 기둥에 가려 바람이 안 닿으니 비워요.
        float huddle = soft(vPane * vec2(4.1, 6.3)) * .7 + soft(vPane * 17.) * .3; huddle = (.45 + 1.1 * smoothstep(.25, .8, huddle)) * smoothstep(.0, .12, vFront);
        vec3 drop = bead(vPane * 130., uWet * .45 * huddle, 1.);
        vec3 big = bead(vPane * 62. + 7., uWet * .5 * huddle, 1.); if (big.x > drop.x) drop = big;
        // 바람에 밀려 가는 방울. 줄마다 빠르기가 달라요.
        float row = floor(vPane.y * 60.);
        vec3 run = bead(vec2(vPane.x * 24. - uCrawl * (.4 + hash(vec2(row, 5.)).x), vPane.y * 60.), uWet * .3 * huddle, .6); if (run.x > drop.x) drop = run;
        // 방울은 풍경을 뒤집어 비춰요. 위쪽에 환한 눈밭이 초승달처럼 모이고, 나머지는 뒤가 살짝 어둡게 비쳐요.
        // 더 밝히면 까만 숲 앞에서 구슬을 붙인 것처럼 떠요.
        vec3 color = (uLight * 1.8 + vec3(.009, .011, .014)) * smoothstep(-.1, .75, drop.z) * drop.x;
        if (drop.x < .2) discard;
        gl_FragColor = vec4(color, drop.x * .3);
      }`,
  });
  // 앞쪽 끝과 기울기는 앞기둥의 가운데 선이에요. 더 안쪽이면 방울이 기둥 위에 떠요.
  const panes = [-1, 1].map((s) => skin([[0.87, 0.821, -0.977], [1.45, 0.614, -0.273]].map(([y, x, front]) => [front, 1.4].map((z): Point => [s * x, y, z]))));
  part(parent, mat, mergeGeometries(panes)).renderOrder = 5;
  return mat;
}

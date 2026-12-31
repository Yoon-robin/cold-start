import * as THREE from 'three';
import { createRng } from '../sim/random.ts';
import { TUNNEL_REACH } from './haze.ts';

function grain(woven: boolean) {
  const size = 256, rng = createRng(213);
  const h = new Float32Array(size * size), data = new Uint8ClampedArray(h.length * 4);
  const at = (x: number, y: number) => ((y & 255) << 8) + (x & 255);
  // 불규칙한 가죽 무늬의 경계만 눌러요. 격자 양 끝도 같은 이웃을 찾아야 이음매가 사라져요.
  const cells = Float32Array.from({ length: 64 * 64 * 2 }, rng);
  const pebble = (x: number, y: number) => {
    let first = Infinity, second = Infinity;
    const col = x >> 2, row = y >> 2;
    for (let j = row - 1; j <= row + 1; j++) for (let i = col - 1; i <= col + 1; i++) {
      const index = ((j & 63) * 64 + (i & 63)) * 2;
      const dx = i + cells[index] - x * 0.25, dy = j + cells[index + 1] - y * 0.25;
      const d = dx * dx + dy * dy;
      if (d < first) { second = first; first = d; }
      else if (d < second) second = d;
    }
    return Math.min(1, (second - first) * 3.2);
  };
  for (let i = 0; i < h.length; i++) {
    const x = i % size, y = i >> 8;
    h[i] = woven ? 0.4 * Math.sin(x * Math.PI / 2 + Math.sin(y * Math.PI / 4)) + rng() * 0.45
      : rng() * 0.45 + pebble(x, y) * 0.55;
  }
  for (let i = 0; i < h.length; i++) {
    const x = i % size, y = i >> 8;
    data[i * 4] = 128 + 72 * (h[at(x - 1, y)] - h[at(x + 1, y)]);
    data[i * 4 + 1] = 128 + 72 * (h[at(x, y - 1)] - h[at(x, y + 1)]);
    data[i * 4 + 2] = 250;
    // 가죽의 골과 먼지가 붙은 자리를 같은 표본의 남는 채널에 구워요.
    data[i * 4 + 3] = 12 + 216 * h[i] + 32 * rng() + (rng() > .992 ? 94 : 0);
  }
  const map = new THREE.DataTexture(new Uint8Array(data.buffer), size, size);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.generateMipmaps = true;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.magFilter = THREE.LinearFilter;
  map.anisotropy = 4;
  map.needsUpdate = true;
  return map;
}

// 구름 낀 하늘의 달은 어디라 할 것 없이 넓게 비춰요. 한 점으로 두면 까만 보닛에 까닭 없는 푸른 얼룩이 맺혀요.
const MOONLIGHT = '#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )';
if (!THREE.ShaderChunk.lights_fragment_begin.includes(MOONLIGHT)) throw new Error('three.js의 달빛 셰이더가 바뀌었어요');

/** 보닛. 엔진 위 가운데는 눈이 녹아 물방울이 맺히고 가장자리는 얼어 있어요. 앞 풍경은 post.ts의 Mirror가 비춰요. */
function lacquer(car: THREE.Group, light: THREE.Color) {
  const mat = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, vertexColors: true, roughness: 0.24, metalness: 0.35 });
  // cabin.ts가 모든 재질의 onBeforeCompile을 같은 함수로 감싸서, 표식이 없으면 three.js가 실내 재질의 셰이더를 나눠 써요.
  Object.assign(mat.defines!, { INDOORS: '', LACQUER: '' });
  // 투명도가 0보다 작은 만큼이 매끈한 정도예요.
  mat.userData.alpha = '-gloss';
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.carWorld = { value: car.matrixWorld };
    shader.uniforms.outside = { value: light };
    shader.vertexShader = 'uniform mat4 carWorld; varying vec3 carPos;\n' + shader.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
      carPos = ((modelMatrix * vec4(transformed, 1.)).xyz - carWorld[3].xyz) * mat3(carWorld);`);
    shader.fragmentShader = `uniform mat4 carWorld; uniform vec3 outside; varying vec3 carPos;
      float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
      float soft(vec2 p) { vec2 i = floor(p), f = fract(p); f *= f * (3. - 2. * f); return mix(mix(hash(i), hash(i + vec2(1., 0.)), f.x), mix(hash(i + vec2(0., 1.)), hash(i + 1.), f.x), f.y); }
      // 물방울: 칸마다 하나씩, 크기와 자리가 달라요. xy는 기울기, z는 덮은 정도예요.
      vec3 beads(vec2 p, float share) {
        vec2 cell = floor(p), at = fract(p) - .5 - (vec2(hash(cell + 3.), hash(cell + 17.)) - .5) * .5;
        float size = hash(cell) < share ? .12 + .22 * hash(cell + 9.) : 0., r = length(at);
        return vec3(at / max(size, .01), 1.) * (1. - smoothstep(size * .82, size, r)) * step(.01, size);
      }
    ` + shader.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
      vec2 spot = carPos.xz;
      // 달리는 바람이 앞쪽 끝의 눈을 쓸어 가고, 눈은 양옆과 유리 밑에 남아요.
      float cold = smoothstep(.36, .74, abs(spot.x) + (soft(spot * 5.) - .5) * .34 + (soft(spot * 19.) - .5) * .12) * (1. - .45 * (1. - smoothstep(-2.1, -1.75, spot.y)));
      float grain = soft(spot * 260.) * .6 + soft(spot * 610.) * .4, crust = soft(spot * vec2(14., 6.) + 5.) * .5 + soft(spot * 47.) * .25 + grain * .25;
      float frost = smoothstep(.42, .8, crust * .62 + cold * .52);
      // 물방울은 바람이 몰아 놓은 데에 모이고, 서로 붙어서 둥글지 않아요.
      float gather = smoothstep(.32, .7, soft(spot * vec2(13., 5.) + 40.)); vec2 bent = spot + (vec2(soft(spot * 70.), soft(spot * 70. + 31.)) - .5) * .011;
      vec3 drop = beads(bent * 95., .05 + .4 * gather) + beads(bent * 41. + 7., .22 * gather * (1. - cold));
      drop *= 1. - frost;
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.46, .5, .54) * (.55 + .8 * grain), frost * .85);
      float gloss = (1. - frost) * (1. - .6 * min(drop.z, 1.));`)
    .replace('#include <lights_fragment_begin>', THREE.ShaderChunk.lights_fragment_begin.replace(MOONLIGHT, '#if 0'))
    .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(roughness, .92, frost);')
    .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = metalness * (1. - frost);')
    .replace('#include <normal_fragment_maps>', `normal = normalize(normal + (viewMatrix * vec4(mat3(carWorld) * vec3(drop.x, 0., drop.y), 0.)).xyz * .5);`)
    .replace('#include <opaque_fragment>', `vec3 n = normal * mat3(viewMatrix) * mat3(carWorld);
      outgoingLight += diffuseColor.rgb * (outside * .42 + vec3(.0022, .003, .0038)) * (.68 + n.y * .38);
      #include <opaque_fragment>`);
  };
  return mat;
}

// 앞유리와 두 옆유리가 정점에서 얼마나 크게, 어느 쪽으로 보이는지(벡터 하나씩). 앞유리는 대시보드와 계기판 덮개에 가린 만큼 아래를 잘라요.
const panes = /* glsl */ `
  uniform mat4 carWorld;
  varying vec3 cabinPos, ahead, left, right;
  vec3 arc(vec3 a, vec3 b) { float t = acos(clamp(dot(a, b), -.999, .999)); return cross(a, b) * t / sin(t); }
  vec3 pane(vec3 p, vec3 a, vec3 b, vec3 c, vec3 d) {
    a = normalize(a - p); b = normalize(b - p); c = normalize(c - p); d = normalize(d - p);
    vec3 f = (arc(a, b) + arc(b, c) + arc(c, d) + arc(d, a)) * .159155;
    return f * sign(dot(f, a + b + c + d));
  }
  vec3 door(vec3 p, float s) { return pane(p, vec3(s * .81, .89, -.92), vec3(s * .81, .89, .39), vec3(s * .637, 1.37, .39), vec3(s * .637, 1.37, -.32)); }
`;
/** 대시보드 앞 모서리(높이, 앞뒤). 계기판 덮개가 있는 데는 둥글게 더 높고 가까워요. */
const BROW = 'vec2(max(.905, .82 + .151 * pow(max(0., 1. - pow((p.x + .37) / .24, 2.)), .285)), mix(-.41, -.56, smoothstep(.2, .26, abs(p.x + .37))))';

// 차 안의 한 점에서 등으로 향하는 선이 앞유리와 옆유리를 지나는 자리를 구해요.
// cabin-glass의 유리 기울기와 같은 평면에 투영하고, 창틀을 지날 때는 반그림자를 남겨요.
const lighting = /* glsl */ `
  uniform vec3 outside;
  uniform mat4 carWorld;
  varying vec3 cabinPos, ahead, left, right;

  /** 창 쪽으로 기운 만큼 받는 빛 */
  float gather(vec3 n, vec3 f) { float l = length(f); return max(0., (l * l + dot(n, f)) / (l + 1.)); }

  float hash(vec3 p) { p = fract(p * .1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
  float soft(vec3 p) {
    vec3 i = floor(p), f = fract(p); f *= f * (3. - 2. * f); vec2 e = vec2(1., 0.);
    return mix(mix(mix(hash(i), hash(i + e.xyy), f.x), mix(hash(i + e.yxy), hash(i + e.xxy), f.x), f.y),
      mix(mix(hash(i + e.yyx), hash(i + e.xyx), f.x), mix(hash(i + e.yxx), hash(i + 1.), f.x), f.y), f.z);
  }

  /** l로 뻗은 선이 유리를 지나는지. 거친 면은 blur만큼 넓게 봐요. */
  float glimpse(vec3 p, vec3 l, float blur) {
    vec3 f = p + l * (max(0., p.z + 2.13 - 1.256 * p.y) / max(.02, 1.256 * l.y - l.z));
    float wind = min(f.y - .9, min(1.392 - f.y, 1.104 - abs(f.x) - .36 * f.y));
    vec2 brow = ${BROW};
    wind = min(min(wind, (1.256 * l.y - l.z) * .5), p.y < brow.x ? p.z < brow.y ? (.06 - brow.x + p.y) * 4. : p.y + l.y * (p.z - brow.y) / max(.05, -l.z) - brow.x : 1.);
    vec3 s = p + l * (max(0., 1.13 - sign(l.x) * p.x - .36 * p.y) / max(.02, abs(l.x) + .36 * l.y));
    float door = min(min(s.y - .89, 1.37 - s.y), min(.39 - s.z, s.z + 2.04 - 1.256 * s.y));
    return smoothstep(-blur, blur, max(wind, door));
  }

  float opening(vec3 p, vec3 l) {
    float front = 1.256 * l.y - l.z;
    vec3 f = p + l * (max(0., p.z + 2.13 - 1.256 * p.y) / max(.02, front));
    float wind = min(f.y - .9, min(1.392 - f.y, 1.104 - abs(f.x) - .36 * f.y));
    // 등 바로 밑에서도 차의 경사진 옆창 양쪽에 빛이 들어와요. 지붕 높이에서 어느 쪽인지 가려요.
    float toward = sign(p.x * max(0.,l.y) + l.x * (1.37 - p.y));
    float side = toward * l.x + .36 * l.y;
    vec3 s = p + l * (max(0., 1.13 - toward * p.x - .36 * p.y) / max(.02, side));
    float door = min(min(s.y - .89, 1.37 - s.y), min(.39 - s.z, s.z + 2.04 - 1.256 * s.y));
    float pane = max(min(front, wind), min(side, door));
    float band = smoothstep(.99,1.23,f.y) * (1. - smoothstep(1.23,1.38,f.y));
    return smoothstep(-.062, .076, pane) * (.66 + .78 * band * smoothstep(-.04,.04,wind));
  }

  vec3 shine(vec3 p, vec3 n, vec3 ray, vec3 dye, vec3 lamp, vec3 l, float gloss) {
    float through = opening(p, l);
    float diffuse = max(0., dot(n, l) * .84 + .16);
    float spec = 1. / (1. + (1. - min(1., dot(ray, l))) * gloss);
    return lamp * (.033 + through) * diffuse *
      (dye * .56 + spec * spec * (.14 + metalness * .21));
  }
`;

const shade = /* glsl */ `
  // 삼십 년 탄 차예요. 위를 보는 면에는 먼지가 앉고 손과 걸레가 닿은 데만 벗겨져요. 옆면에는 긁힌 자국이 남아요.
  mat3 toCar = mat3(viewMatrix) * mat3(carWorld);
  vec3 p = cabinPos, n = normal * toCar, eye = normalize(vViewPosition) * toCar;
  vec3 ray = reflect(-eye, n);
  vec3 dye = diffuseColor.rgb;
  float worn = soft(p * 5.) * .55 + soft(p * 17.) * .3 + soft(p * 61.) * .15;
  float dust = smoothstep(.3, .95, n.y) * smoothstep(.25, .75, worn) * (1. - .5 * smoothstep(.0, .5, metalness));
  float scuff = smoothstep(.62, .8, soft(p * vec3(23., 150., 31.)) * .6 + soft(p * 7. + 3.) * .4);
  dye = mix(dye * (.62 + .76 * worn), vec3(.105, .098, .088), dust * .34) + scuff * .006;
  float value = max(max(dye.r, dye.g), dye.b);
  float finish = smoothstep(.002, .036, value) * (1. - .7 * dust) * (.55 + .9 * worn);
  float gloss = 2.3 / (roughness * roughness);
  // 밖이 어두우면 차 안도 어두워요. 창을 마주 보는 면만 밝고, 운전자를 보는 앞면은 옆창에서 비스듬히 드는 빛뿐이에요.
  vec3 sky = hemisphereLights[0].skyColor * .36 + outside * .9 + .003;
  vec3 road = sky * .7 + spotLights[0].color * vec3(.0001,.00013,.00018);
  vec3 lit = dye * (mix(road, sky, smoothstep(-.35, .25, normalize(ahead + 1e-5).y)) * gather(n, ahead) + sky * (gather(n, left) + gather(n, right) + .05));
  float lining = smoothstep(.88,1.,p.y);
  float reveal = saturate(.47 + .55 * abs(n.x) - .44 * n.z - .47 * n.y);
  // 비스듬히 볼수록 유리창이 비쳐요. 창이 안 비치는 가장자리는 빛나지 않아요.
  float graze = pow(1. - saturate(dot(n, eye)), 5.);
  lit += mix(road, sky, smoothstep(-.15, .2, ray.y)) * glimpse(p, ray, .04 + roughness * .3) * finish * (.07 + (1. - roughness) * 4.5 * graze + metalness * .45);
  vec3 mint = vec3(.49,1.,.8);
  vec3 cluster = vec3(-.37,.855,-.43) - p;
  float spill = 1. / (1. + dot(cluster, cluster) * 32.);
  vec3 dial = normalize(cluster + vec3(0.,.025,.035));
  lit += mint * spill * (.21 + .79 * saturate(.15 + dot(dial,n))) *
    (dye * .29 + finish * (.007 + .039 * pow(saturate(dot(ray,dial)), 6.)));
  vec3 clock = (p - vec3(.004,.854,-.469)) * vec3(12.,25.,20.);
  vec3 radio = (p - vec3(.025,.715,-.436)) * vec3(9.,21.,18.);
  float keys = 1. / (1. + dot(clock,clock)) + 1. / (1. + dot(radio,radio));
  lit += mint * keys * (dye * .26 + finish * (.005 + .017 * abs(n.y)));
  // 달은 높아서 지붕에 가려요. 앞유리로 비스듬히 드는 만큼만 남겨요.
  lit += shine(p, n, ray, dye, min(directionalLights[0].color * .84, vec3(.42, .5, .62)), directionalLights[0].direction * toCar, gloss);
  for (int i = 0; i < NUM_POINT_LIGHTS; i++) {
    vec3 d = (pointLights[i].position + vViewPosition) * toCar;
    float r2 = dot(d,d);
    if (r2 > 540.) continue;
    vec3 l = d * inversesqrt(max(.0001,r2));
    vec3 lamp = pointLights[i].color;
    if (pointLights[i].distance < 1.) {
      float peak = pow(saturate(dot(ray,l)), 4.);
      lit += lamp * saturate(.22 + dot(l,n)) * (dye * .31 + finish * (.011 + .085 * peak)) / (.046 + r2 * 2.);
    } else {
      float power = max(lamp.r, max(lamp.g, lamp.b));
      lamp *= mix(vec3(1.),lamp / max(.01,power),.5);
      // 까만 비닐은 가로등 바로 밑에서도 전조등이 비춘 눈길의 몇십 분의 일만 밝아요. 더 밝으면 갈색 플라스틱처럼 보여요.
      // 터널에서는 등과 밝은 벽이 앞유리를 통째로 채워서 대시보드 윗면까지 누렇게 물들어요.
      lamp *= (1. - smoothstep(190.,540.,r2)) * (pointLights[i].distance > ${(TUNNEL_REACH - 0.5).toFixed(1)} ? 4.5 : .62) / (8. + r2);
      lit += shine(p, n, ray, dye, lamp, l, gloss);
      // 눈과 대시보드에 맞고 튀는 빛은 창 아래에서 올라와 지붕 안쪽까지 훑어요.
      float sweep = p.z + .42 - .78 * l.z - l.x * p.x;
      lit += lamp * dye * lining * reveal * .15 / (1. + 9. * sweep * sweep);
    }
  }
  for (int i = 0; i < NUM_SPOT_LIGHTS; i++) {
    IncidentLight lamp;
    getSpotLightInfo(spotLights[i], -vViewPosition, lamp);
    if (lamp.visible) lit += shine(p, n, ray, dye, min(lamp.color, vec3(.48)), lamp.direction * toCar, gloss);
  }
  #ifdef USE_NORMALMAP
    lit *= .52 + .99 * texture2D(normalMap, vNormalMapUv).a;
  #endif
  lit *= 1. - smoothstep(1.31,1.395,p.y) * smoothstep(-.31,.07,p.z) * .82;
  // 등 바로 아래의 크롬이나 종이에 눈이 부시지 않도록 밝은 쪽만 눌러요.
  lit /= 1. + 3. * max(0., max(lit.r, max(lit.g,lit.b)) - .095);
  reflectedLight.directDiffuse = lit * (.29 + .71 * smoothstep(.35, .81, p.y));
`;

export function finishes(car: THREE.Group, light: THREE.Color) {
  const leather = grain(false), weave = grain(true);
  const base = (roughness: number, normalMap: THREE.Texture | null, relief: number, metalness = 0) => {
    const mat = new THREE.MeshStandardMaterial({
      side: THREE.DoubleSide, vertexColors: true, roughness, metalness,
      normalMap, normalScale: new THREE.Vector2(relief, relief),
    });
    mat.defines!.INDOORS = '';
    return mat;
  };
  // 차 밖의 눈과 거울 껍데기는 창틀 그림자와 계기판 반사를 받지 않아요.
  const inside = (...args: Parameters<typeof base>) => {
    const mat = base(...args);
    // 실내에는 길 위 눈안개가 없어서 광원마다 산란을 적분할 필요가 없어요.
    mat.fog = false;
    mat.defines!.CABIN = '';
    mat.onBeforeCompile = shader => {
      shader.uniforms.carWorld = { value: car.matrixWorld };
      shader.uniforms.outside = { value: light };
      shader.vertexShader = panes + shader.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
        vec3 p = ((modelMatrix * vec4(transformed, 1.)).xyz - carWorld[3].xyz) * mat3(carWorld);
        vec2 brow = ${BROW};
        float sill = .9;
        if (p.z < brow.y) sill = mix(.9, 1.39, smoothstep(.02, .11, brow.x - p.y)); else if (p.y < brow.x) sill = clamp(p.y + (1.256 * p.y - 2.13 - p.z) / (brow.y - p.z - 1.256 * (brow.x - p.y)) * (brow.x - p.y), .9, 1.39);
        vec3 low = vec3(1.104 - .36 * sill, sill, 1.256 * sill - 2.13);
        cabinPos = p;
        ahead = pane(p, low * vec3(-1., 1., 1.), low, vec3(.603, 1.392, -.382), vec3(-.603, 1.392, -.382));
        left = door(p, -1.); right = door(p, 1.);`);
      // 조명 누적만 갈아 끼워서 three.js의 광원 목록과 법선 지도, cabin.ts의 알파 처리를 그대로 써요.
      shader.fragmentShader = shader.fragmentShader
        .replace('void main()', lighting + 'void main()')
        .replace(/#include <lights_physical_fragment>[\s\S]*?#include <aomap_fragment>/, shade);
    };
    return mat;
  };
  return {
    vinyl: inside(0.57, leather, 0.58),
    rubber: inside(0.68, leather, 0.32),
    hide: inside(0.44, leather, 0.72),
    cloth: inside(0.86, weave, 0.56),
    nylon: inside(0.65, weave, 0.38),
    trim: inside(0.39, null, 0),
    metal: inside(0.31, null, 0, 0.62),
    enamel: base(0.26, null, 0, 0.4),
    lacquer: lacquer(car, light),
    snow: base(0.9, leather, 0.85),
    glow: new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }),
  };
}
export type Finishes = ReturnType<typeof finishes>;

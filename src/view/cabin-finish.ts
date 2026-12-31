import * as THREE from 'three';
import { createRng } from '../sim/random.ts';
import { TUNNEL_REACH } from './haze.ts';
import { paint } from './textures.ts';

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

// 창틀과 기둥 사이로 보이는 하늘, 눈밭과 가로등만 작은 반사 지도에 담아요.
function windows() {
  const map = paint(256, 128, g => {
    g.fillStyle = '#08080a';
    g.fillRect(0, 0, 256, 128);
    for (const [x, w, y] of [[0, 28, 48], [33, 46, 35], [84, 88, 38], [177, 46, 35], [228, 28, 48]]) {
      const sky = g.createLinearGradient(0, y, 0, 89);
      sky.addColorStop(0, '#a5bed3');
      sky.addColorStop(0.54, '#475564');
      sky.addColorStop(0.65, '#cad9ed');
      sky.addColorStop(1, '#657790');
      g.fillStyle = sky;
      g.fillRect(x, y, w, 82 - y);
      g.fillStyle = '#fff9eb';
      g.fillRect(x, y, w, 2);
      g.fillRect(x + w * 0.27, y + 2, w * 0.08, 13);
    }
  });
  map.wrapS = THREE.RepeatWrapping;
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

// 차 안의 한 점에서 등으로 향하는 선이 앞유리와 옆유리를 지나는 자리를 구해요.
// cabin-glass의 유리 기울기와 같은 평면에 투영하고, 창틀을 지날 때는 반그림자를 남겨요.
const lighting = /* glsl */ `
  uniform sampler2D windows;
  uniform vec3 outside;
  uniform mat4 carWorld;
  varying vec3 cabinPos;

  float hash(vec3 p) { p = fract(p * .1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
  float soft(vec3 p) {
    vec3 i = floor(p), f = fract(p); f *= f * (3. - 2. * f); vec2 e = vec2(1., 0.);
    return mix(mix(mix(hash(i), hash(i + e.xyy), f.x), mix(hash(i + e.yxy), hash(i + e.xxy), f.x), f.y),
      mix(mix(hash(i + e.yyx), hash(i + e.xyx), f.x), mix(hash(i + e.yxx), hash(i + 1.), f.x), f.y), f.z);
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
  float rim = 1. - saturate(dot(n, eye));
  float edge = rim * rim;
  vec3 dye = diffuseColor.rgb;
  float worn = soft(p * 5.) * .55 + soft(p * 17.) * .3 + soft(p * 61.) * .15;
  float dust = smoothstep(.3, .95, n.y) * smoothstep(.25, .75, worn) * (1. - .5 * smoothstep(.0, .5, metalness));
  float scuff = smoothstep(.62, .8, soft(p * vec3(23., 150., 31.)) * .6 + soft(p * 7. + 3.) * .4);
  dye = mix(dye * (.62 + .76 * worn), vec3(.105, .098, .088), dust * .34) + scuff * .006;
  float value = max(max(dye.r, dye.g), dye.b);
  float finish = smoothstep(.002, .036, value) * (1. - .7 * dust) * (.55 + .9 * worn);
  float gloss = 2.3 / (roughness * roughness);
  vec2 st = vec2(.5 + atan(ray.x, -ray.z) * .159155, .5 + ray.y * .5);
  vec3 env = textureLod(windows, st, roughness * 4.5).rgb;
  float high = smoothstep(.68, .94, p.y);
  float sill = smoothstep(.46,.76,abs(p.x));
  float sky = .22 + .78 * saturate(.65 * n.y - .35 * n.z + .38);
  float snow = (.18 + .82 * saturate(.42 - .45 * n.y - .63 * n.z)) *
    (high + sill * .54);
  vec3 skylight = vec3(.0052) + hemisphereLights[0].skyColor * .6;
  vec3 bounce = skylight * sky + spotLights[0].color * vec3(.0001,.00013,.00018) * snow + outside * (.4 + .35 * sky);
  vec3 lit = dye * bounce;
  float lining = smoothstep(.88,1.,p.y);
  float reveal = saturate(.47 + .55 * abs(n.x) - .44 * n.z - .47 * n.y);
  lit += dye * lining * (skylight * .69 * reveal + outside * .2);
  lit += env * (skylight * 1.17 + outside * .68) * (.14 + 1.18 * edge + metalness * 1.29) *
    (1.25 - roughness) * finish;
  // 조수석 창 아래쪽은 눈벽이 비쳐 서랍 모서리와 손잡이만 살아나요.
  float sideLight = smoothstep(.1,.39,p.x) * (1. - high);
  lit += skylight * sideLight *
    (dye * (.77 + saturate(n.x)) + finish * (pow(saturate(ray.x), 4.) * .93 + .27 * saturate(n.y)));
  vec3 mint = vec3(.49,1.,.8);
  vec3 cluster = vec3(-.37,.855,-.43) - p;
  float spill = 1. / (1. + dot(cluster, cluster) * 32.);
  vec3 dial = normalize(cluster + vec3(0.,.025,.035));
  lit += mint * spill * (.21 + .79 * saturate(.15 + dot(dial,n))) *
    (dye * .29 + finish * (.007 + edge * .035 + .039 * pow(saturate(dot(ray,dial)), 6.)));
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
  // 얇은 광택은 가죽과 플라스틱의 굽은 면을 따라 길게 번져요.
  float polish = finish * max(.6 - roughness, 0.);
  lit += skylight * polish * (1. + 3. * edge) * saturate(n.y + .14) * (1. - high);
  lit *= 1. - smoothstep(1.31,1.395,p.y) * smoothstep(-.31,.07,p.z) * .82;
  // 등 바로 아래의 크롬이나 종이에 눈이 부시지 않도록 밝은 쪽만 눌러요.
  lit /= 1. + 3. * max(0., max(lit.r, max(lit.g,lit.b)) - .095);
  reflectedLight.directDiffuse = lit * (.29 + .71 * smoothstep(.35, .81, p.y));
`;

export function finishes(car: THREE.Group, light: THREE.Color) {
  const env = windows(), leather = grain(false), weave = grain(true);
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
      shader.uniforms.windows = { value: env };
      shader.uniforms.outside = { value: light };
      shader.vertexShader = 'uniform mat4 carWorld; varying vec3 cabinPos;\n' + shader.vertexShader.replace(
        '#include <project_vertex>', `#include <project_vertex>
        cabinPos = ((modelMatrix * vec4(transformed, 1.)).xyz - carWorld[3].xyz) * mat3(carWorld);`);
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

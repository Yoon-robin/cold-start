import * as THREE from 'three';
import { TUNNEL_LAMP_GAP } from '../sim/road.ts';
import { bakeClumps, bakeRoad, bakeSnow, ROAD_SPAN } from './textures.ts';

// 물체 공간 쪽에도 같은 줄이 있어서, 앞의 선언까지 넣어야 실제로 쓰는 쪽이 바뀌어요.
const NORMAL_READ = 'vec3 mapN = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;';
if (!THREE.ShaderChunk.normal_fragment_maps.includes(NORMAL_READ)) throw new Error('three.js의 법선 셰이더가 바뀌었어요');

let clumps: { value: THREE.Texture } | undefined;

// 눈 한 톨의 결정은 저마다 다른 쪽을 봐요. 빛과 눈이 맞는 결정만 반짝여요.
const COMMON = /* glsl */ `
  varying vec3 vGround; uniform sampler2D uClumps;
  vec3 hash3(vec2 p) { vec3 q = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973)); q += dot(q, q.yxz + 33.33); return fract((q.xxy + q.yzz) * q.zyx); }
  float soft(vec2 p) { vec2 i = floor(p), f = fract(p); f *= f * (3. - 2. * f); return mix(mix(hash3(i).x, hash3(i + vec2(1., 0.)).x, f.x), mix(hash3(i + vec2(0., 1.)).x, hash3(i + vec2(1.)).x, f.x), f.y); }
  float glint(vec2 at, vec3 toEye, float far) {
    float sum = 0.;
    for (float k = 0.; k < 2.; k++) {
      vec2 g = at * (k == 0. ? 120. : 46.);
      vec3 h = hash3(floor(g) + k * 71.);
      float size = max(.28, length(fwidth(g)) * .7);
      float spark = pow(.5 + .5 * sin(dot(toEye, h * 90. - 45.) + h.x * 6.28), 24.);
      // 결정마다 크기가 달라서 몇 개만 세게 반짝여요. 다 같은 밝기면 뿌려 놓은 종잇조각 같아요.
      sum += h.y * h.y * h.y * 2.4 * step(k == 0. ? .975 : .991, h.z) * smoothstep(size, size * .4, length(fract(g) - .5)) * spark * smoothstep(k == 0. ? 9. : 26., 1.5, far);
    }
    return sum;
  }`;
const GLINT = /* glsl */ `
  outgoingLight += reflectedLight.directDiffuse * glint(vGround.xz, normalize(vViewPosition), length(vViewPosition)) * 11. * snowy;
  #include <opaque_fragment>`;

/** 높이의 화면 기울기로 법선을 꺾어요(three.js는 bumpMap을 쓸 때만 넣어 줘요). */
const BUMP = /* glsl */ `
  vec3 perturbNormalArb(vec3 at, vec3 n, vec2 dh, float face) {
    vec3 sx = dFdx(at), sy = dFdy(at), r1 = cross(sy, n), r2 = cross(n, sx);
    float det = dot(sx, r1) * face;
    return normalize(abs(det) * n - sign(det) * (dh.x * r1 + dh.y * r2));
  }`;

/**
 * 거친 눈은 비스듬히 온 빛도 온 쪽으로 되돌려요. 운전자는 전조등 바로 위에서 길을 봐서, 이 셈이 없으면 길은 어둡고 먼 나무만 밝아요.
 */
const ROUGH: THREE.MeshPhysicalMaterialParameters = { diffuseRoughness: 1 };

function addSnow(material: THREE.MeshStandardMaterial, change: (shader: THREE.WebGLProgramParametersWithUniforms) => void): THREE.MeshStandardMaterial {
  clumps ??= { value: bakeClumps(512) };
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uClumps = clumps!;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vGround;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGround = (modelMatrix * vec4(transformed, 1.)).xyz;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>\n${COMMON}`).replace('#include <opaque_fragment>', GLINT);
    change(shader);
  };
  return material;
}

/** 산비탈의 눈. 같은 무늬가 되풀이돼 보이지 않게 크기를 달리해 겹쳐요. */
export function createSlope(): THREE.MeshStandardMaterial {
  const { map, normalMap } = bakeSnow(512);
  return addSnow(new THREE.MeshPhysicalMaterial({ ...ROUGH, map, normalMap, vertexColors: true, roughness: 0.92 }), (shader) => {
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <map_fragment>', `
        vec2 wide = mat2(.8, .6, -.6, .8) * vMapUv * .31;
        diffuseColor.rgb *= mix(texture2D(map, vMapUv).rgb, texture2D(map, wide).rgb, .5);`)
      .replace('#include <color_fragment>', `
        // 가파른 곳은 눈이 못 붙어 흙과 바위가 드러나요. 눈은 턱마다 남아요.
        float steep = 1. - vColor.r;
        vec2 face = vec2(vGround.x + vGround.z, vGround.y * 1.5);
        float crack = abs(soft(face * vec2(.9, 1.4)) - .5) + abs(soft(face * vec2(2.3, 4.1) + 7.) - .5) * .5 + (soft(face * vec2(9., 17.)) - .5) * .22;
        float rock = smoothstep(.44, .54, steep * 1.1 + soft(vGround.xz * .17) * .5 - .2 + (crack - .3) * .75);
        float snowy = 1. - rock;
        vec3 stone = mix(vec3(.03, .027, .025), vec3(.17, .155, .138), smoothstep(.05, .55, crack) * (.55 + .45 * soft(face * 14.)));
        // 바람에 다져진 눈은 덩이 사이가 패여 그늘져요. 바로 위에서 비추는 등 아래에서도 결이 보여요.
        vec4 clod = texture2D(uClumps, vGround.xz * .55);
        float hollow = clod.a * .5 + texture2D(uClumps, mat2(.6, .8, -.8, .6) * vGround.xz * .12).a * .5;
        diffuseColor.rgb *= mix(vec3(.5, .54, .62), vec3(1.), smoothstep(.3, .62, hollow));
        diffuseColor.rgb = mix(diffuseColor.rgb, stone, rock);`)
      .replace('#include <normal_fragment_maps>', THREE.ShaderChunk.normal_fragment_maps.replace(NORMAL_READ, `vec3 mapN = vec3(0., 0., 1.);
        vec2 big = texture2D(normalMap, wide).xy * 2. - 1., mid = texture2D(normalMap, vNormalMapUv).xy * 2. - 1., fine = clod.xy * 2. - 1.;
        float drift = soft(vGround.xz * .23);
        mapN.xy = big * .9 + mid * .55 + fine * mix(.14, .5, drift * drift) * snowy;`)
        + '\n        normal = perturbNormalArb(-vViewPosition, normal, vec2(dFdx(crack), dFdy(crack)) * .22 * rock, 1.);');
    shader.fragmentShader = shader.fragmentShader.replace('#include <normalmap_pars_fragment>', `#include <normalmap_pars_fragment>\n${BUMP}`);
  });
}

/** 다져진 눈길. surface 속성은 (얼음, 터널 어귀에서 들어온 거리, 길이 방향 거리)예요. */
export function createSurface(): THREE.MeshStandardMaterial {
  const { map, normalMap } = bakeRoad(1024);
  return addSnow(new THREE.MeshPhysicalMaterial({ ...ROUGH, map, normalMap, roughness: 1 }), (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 surface; varying vec3 vSurface;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSurface = surface;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vSurface;
        // 앞서 지나간 차 한 대의 바퀴 자국: x는 눌린 정도, y는 홈의 높이
        vec2 track(float lat, float along, float centre, float seed) {
          float off = lat - centre - .16 * sin(along * .071 + seed) - .07 * sin(along * .19 + seed * 2.3);
          float x = off / .1, inside = smoothstep(1.08, .88, abs(x));
          float block = sin(along * 88. + abs(x) * 5. + seed) * .5 + .5;
          float sharp = smoothstep(1.1, .25, fwidth(along * 88.));
          return vec2(inside, inside * (mix(.5, smoothstep(.25, .6, block), sharp) * smoothstep(.04, .14, abs(abs(x) - .42)) - 1.));
        }`)
      .replace('#include <map_fragment>', `
        float lat = (vMapUv.x - .5) * ${ROAD_SPAN.toFixed(1)};
        float along = vSurface.z, deep = vSurface.y, indoor = smoothstep(0., .3, deep);
        float path = max(exp(-pow((abs(lat) - .85) / .3, 2.)), exp(-pow((abs(lat) - 2.28) / .28, 2.)));
        // 터널 어귀에는 바퀴가 끌고 온 눈이 얼룩져 있고, 더 들어가면 녹은 물만 남아요.
        float drag = soft(vec2(lat * 1.9, along * .24)) * .6 + soft(vec2(lat * 5., along * 1.1) + 9.) * .25 + path * .16;
        float strewn = smoothstep(-.03, .13, drag + .5 * exp(-deep / 2.) - .4 - deep * .018);
        float damp = soft(vec2(lat * .8 + 30., along * .13)) * .7 + path * .5;
        float wet = indoor * (1. - strewn) * smoothstep(-.1, .16, damp - .42 - deep * .0012);
        float open = 1. - indoor * (1. - strewn * .55);
        vec4 worn = mix(texture2D(map, vMapUv), texture2D(map, vec2(vMapUv.x, vMapUv.y * .37 + .4)), .45);
        diffuseColor.rgb *= worn.rgb;
        float packed_ = worn.r;
        float shoulder = smoothstep(3.3, 4.3, abs(lat));
        vec2 press = vec2(0.);
        for (float k = 0.; k < 4.; k++) {
          float centre = k < 2. ? 1.55 : -1.55, seed = k * 2.7;
          vec2 a = track(lat, along, centre - .72, seed), b = track(lat, along, centre + .72, seed);
          press = vec2(max(press.x, max(a.x, b.x)), min(press.y, min(a.y, b.y)));
        }
        press *= open * (1. - shoulder);
        vec4 crumb = texture2D(uClumps, vGround.xz * .8), chunk = texture2D(uClumps, vGround.xz * .33);
        // 바퀴가 자주 지난 자리는 눈이 닳아 젖은 아스팔트가 드러나요.
        float bare = smoothstep(.62, .8, path * .62 + soft(vec2(lat * 1.7, along * .16)) * .5 + (crumb.a - .5) * .5) * open;
        diffuseColor.rgb *= 1. - press.x * .13;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.105, .1, .096) * (.6 + crumb.a * .9), bare * .72);
        // 빙판은 바퀴가 다져 녹인 자리부터 혀처럼 길게 얼고, 사이사이에 다져진 눈이 섬처럼 남아요.
        float melt = path * .34 + soft(vec2(lat * .85 + 9., along * .2)) * .62 + (soft(vec2(lat * 2.8, along * .75)) - .5) * .3 + (crumb.a - .5) * .22;
        float iceEdge = smoothstep(-.05, .05, vSurface.x * 1.42 - 1.16 + melt * min(1., vSurface.x * 6.)) * smoothstep(-.04, .04, 3.75 - abs(lat) + (soft(vec2(along * .5, sign(lat) * 5.)) - .5) * 1.3);
        // 밤의 얼음은 까매요. 전조등 빛이 앞으로 튕겨 나가서, 뿌옇게 언 곳과 금, 바람에 쓸린 눈가루만 희게 보여요.
        float milk = smoothstep(.42, .8, soft(vec2(lat * .7, along * .33) + 50.) * .7 + soft(vec2(lat * 3.1, along * 1.7)) * .3) * .6;
        float split = smoothstep(.022, .0, abs(soft(vec2(lat, along) * .8 + soft(vec2(lat, along) * 2.4) * .5) - .5)) * smoothstep(26., 8., length(vViewPosition));
        float dust = smoothstep(.6, .85, soft(vec2(along * .55 + lat * .35, lat * 2.2 - along * .5)) * .75 + crumb.a * .28) * .75;
        diffuseColor.rgb = mix(diffuseColor.rgb, mix(mix(vec3(.013, .017, .019), vec3(.15, .18, .195), max(milk, split * .8)), vec3(.62, .66, .7), dust), iceEdge);
        float gloss = max(iceEdge * (1. - dust) * (1. - milk * .55), wet * .95);
        // 터널 안은 눈이 없는 아스팔트: 노란 중앙선 두 줄과 흰 길가선
        vec3 tar = vec3(.07, .068, .066) * (.55 + .8 * texture2D(uClumps, vec2(lat, along) * 1.9).a) * (1. - .28 * path);
        float chipped = smoothstep(.2, .45, crumb.a);
        float mid = smoothstep(.075, .055, abs(abs(lat) - .13)) * chipped;
        float edge = smoothstep(.09, .065, abs(abs(lat) - 3.45)) * chipped;
        tar = mix(tar, vec3(.6, .35, .03), mid * .8);
        tar = mix(tar, vec3(.5), edge * .75);
        tar *= 1. - .75 * wet;
        diffuseColor.rgb = mix(diffuseColor.rgb, tar, 1. - open);
        float snowy = open * (1. - iceEdge) * (1. - bare);`)
      .replace('#include <roughnessmap_fragment>', `float roughnessFactor = mix(worn.a, .94, shoulder);
        roughnessFactor = mix(roughnessFactor, .34, bare * .8);
        roughnessFactor = mix(roughnessFactor, mix(.8, .09, gloss), iceEdge);
        roughnessFactor = mix(roughnessFactor, mix(.5, .16, wet), 1. - open);`)
      .replace('#include <normal_fragment_maps>', `${THREE.ShaderChunk.normal_fragment_maps.replace(NORMAL_READ, `vec3 mapN = vec3(0., 0., 1.);
        vec2 rough_ = (texture2D(normalMap, vNormalMapUv).xy * 2. - 1.) * .42;
        mapN.xy = rough_ * open * (1. - bare * .6) + (crumb.xy * 2. - 1.) * mix(.2, .3, shoulder) * mix(.5, 1., open) + (chunk.xy * 2. - 1.) * shoulder * .4 * open;`)}
        normal = perturbNormalArb(-vViewPosition, normal, vec2(dFdx(press.y), dFdy(press.y)) * .012 * smoothstep(16., 6., length(vViewPosition)), 1.);
        normal = normalize(mix(normal, nonPerturbedNormal, iceEdge * .93));`)
      .replace('#include <normalmap_pars_fragment>', `#include <normalmap_pars_fragment>\n${BUMP}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        float pool = .42 + .58 * pow(.5 + .5 * cos(along * ${((Math.PI * 2) / TUNNEL_LAMP_GAP).toFixed(5)}), 1.5);
        totalEmissiveRadiance += diffuseColor.rgb * vec3(1., .5, .13) * pool * 2.6 * indoor * smoothstep(-2., 6., deep);
        // 비스듬히 볼수록 밤하늘이 비쳐요
        totalEmissiveRadiance += vec3(.035, .062, .1) * pow(1. - saturate(dot(normal, normalize(vViewPosition))), 5.) * bare * .5 * open * (1. - iceEdge);`)
      .replace('#include <dithering_fragment>', '#include <dithering_fragment>\ngl_FragColor.a = 1. + gloss;');
  });
}

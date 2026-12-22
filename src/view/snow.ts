import * as THREE from 'three';
import { TUNNEL_LAMP_GAP } from '../sim/road.ts';
import { bakeClumps, bakeRoad, bakeSnow, ROAD_SPAN } from './textures.ts';

const NORMAL_READ = 'texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;';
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
      sum += step(k == 0. ? .975 : .991, h.z) * smoothstep(size, size * .4, length(fract(g) - .5)) * spark * smoothstep(k == 0. ? 9. : 26., 1.5, far);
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
  return addSnow(new THREE.MeshStandardMaterial({ map, normalMap, vertexColors: true, roughness: 0.92 }), (shader) => {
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
        diffuseColor.rgb = mix(diffuseColor.rgb, stone, rock);`)
      .replace('#include <normal_fragment_maps>', THREE.ShaderChunk.normal_fragment_maps.replace(NORMAL_READ, `vec3(0., 0., 1.);
        vec2 big = texture2D(normalMap, wide).xy * 2. - 1., mid = texture2D(normalMap, vNormalMapUv).xy * 2. - 1., fine = texture2D(uClumps, vGround.xz * .55).xy * 2. - 1.;
        float drift = soft(vGround.xz * .23);
        mapN.xy = big * .9 + mid * .55 + fine * mix(.18, .75, drift * drift) * snowy;`)
        + '\n        normal = perturbNormalArb(-vViewPosition, normal, vec2(dFdx(crack), dFdy(crack)) * .22 * rock, 1.);');
    shader.fragmentShader = shader.fragmentShader.replace('#include <normalmap_pars_fragment>', `#include <normalmap_pars_fragment>\n${BUMP}`);
  });
}

/** 다져진 눈길. surface 속성은 (얼음, 터널, 길이 방향 거리)예요. */
export function createSurface(): THREE.MeshStandardMaterial {
  const { map, normalMap } = bakeRoad(1024);
  return addSnow(new THREE.MeshStandardMaterial({ map, normalMap, roughness: 1 }), (shader) => {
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
        float along = vSurface.z, open = 1. - vSurface.y;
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
        float path = max(exp(-pow((abs(lat) - .85) / .3, 2.)), exp(-pow((abs(lat) - 2.28) / .28, 2.)));
        float bare = smoothstep(.62, .8, path * .62 + soft(vec2(lat * 1.7, along * .16)) * .5 + (crumb.a - .5) * .5) * open;
        diffuseColor.rgb *= 1. - press.x * .13;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.105, .1, .096) * (.6 + crumb.a * .9), bare * .72);
        float iceEdge = smoothstep(.25, .6, vSurface.x + (packed_ - .8) * -.9 * vSurface.x) * smoothstep(4.1, 3.3, abs(lat));
        // 얼음: 푸른 바탕에 서리 낀 곳이 얼룩덜룩 섞여요
        float frost = smoothstep(.45, .95, packed_) * .6;
        diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(.022, .045, .062), vec3(.17, .25, .31), frost), iceEdge * .95);
        // 터널 안은 눈이 없는 아스팔트: 노란 중앙선 두 줄과 흰 길가선
        vec3 tar = vec3(.07, .068, .066) * (.55 + .8 * texture2D(uClumps, vec2(lat, along) * 1.9).a) * (1. - .28 * path);
        float chipped = smoothstep(.2, .45, crumb.a);
        float mid = smoothstep(.075, .055, abs(abs(lat) - .13)) * chipped;
        float edge = smoothstep(.09, .065, abs(abs(lat) - 3.45)) * chipped;
        tar = mix(tar, vec3(.6, .35, .03), mid * .8);
        tar = mix(tar, vec3(.5), edge * .75);
        diffuseColor.rgb = mix(diffuseColor.rgb, tar, vSurface.y);
        float snowy = open * (1. - iceEdge) * (1. - bare);`)
      .replace('#include <roughnessmap_fragment>', `float roughnessFactor = mix(worn.a, .94, shoulder);
        roughnessFactor = mix(roughnessFactor, .34, bare * .8);
        roughnessFactor = mix(roughnessFactor, .09, iceEdge);
        roughnessFactor = mix(roughnessFactor, .5, vSurface.y);`)
      .replace('#include <normal_fragment_maps>', `${THREE.ShaderChunk.normal_fragment_maps.replace(NORMAL_READ, `vec3(0., 0., 1.);
        vec2 rough_ = (texture2D(normalMap, vNormalMapUv).xy * 2. - 1.) * .42;
        mapN.xy = rough_ * open * (1. - bare * .6) + (crumb.xy * 2. - 1.) * mix(.2, .5, shoulder) * mix(.5, 1., open) + (chunk.xy * 2. - 1.) * shoulder * 1.05 * open;`)}
        normal = perturbNormalArb(-vViewPosition, normal, vec2(dFdx(press.y), dFdy(press.y)) * .012 * smoothstep(16., 6., length(vViewPosition)), 1.);
        normal = normalize(mix(normal, nonPerturbedNormal, iceEdge * .93));`)
      .replace('#include <normalmap_pars_fragment>', `#include <normalmap_pars_fragment>\n${BUMP}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        float pool = .42 + .58 * pow(.5 + .5 * cos(along * ${((Math.PI * 2) / TUNNEL_LAMP_GAP).toFixed(5)}), 1.5);
        totalEmissiveRadiance += diffuseColor.rgb * vec3(1., .5, .13) * pool * 2.6 * vSurface.y;
        // 비스듬히 볼수록 밤하늘이 비쳐요
        totalEmissiveRadiance += vec3(.035, .062, .1) * pow(1. - saturate(dot(normal, normalize(vViewPosition))), 5.) * max(iceEdge, bare * .5) * open;`);
  });
}

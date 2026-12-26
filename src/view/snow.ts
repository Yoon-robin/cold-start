import * as THREE from 'three';
import { TUNNEL_LAMP_GAP } from '../sim/road.ts';
import { bakeClumps, bakeRoad, bakeSnow, ROAD_SPAN } from './textures.ts';

// 물체 공간 쪽에도 같은 줄이 있어서, 앞의 선언까지 넣어야 실제로 쓰는 쪽이 바뀌어요.
const NORMAL_READ = 'vec3 mapN = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;';
if (!THREE.ShaderChunk.normal_fragment_maps.includes(NORMAL_READ)) throw new Error('three.js의 법선 셰이더가 바뀌었어요');

let crustTexture: THREE.Texture | undefined;
const crustMap = () => crustTexture ??= bakeSnow(512);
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
    shader.uniforms.uCrust = { value: crustMap() };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vGround;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGround = (modelMatrix * vec4(transformed, 1.)).xyz;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>\n${COMMON}\n${CRUST}\n${BUMP}`).replace('#include <opaque_fragment>', GLINT);
    change(shader);
  };
  return material;
}

/** 비탈과 길 끝에서 같은 좌표로 눈과 바위를 이어야 이음매가 안 보여요. */
const CRUST = /* glsl */ `
  uniform sampler2D uCrust;
  vec3 crust(vec3 p, float up, vec2 mask, out float relief, out float snowy) {
    vec2 q = p.xz;
    vec4 drift = texture2D(uCrust, q * .058);
    vec4 packedSnow = texture2D(uCrust, mat2(.8,.6,-.6,.8) * q * .21 + drift.rg * .08);
    vec2 bed = vec2(dot(q, vec2(.77,.63)), p.y + dot(q, vec2(.12,-.18)));
    vec4 seam = texture2D(uCrust, bed * vec2(.16,.47) + packedSnow.rg * .052);
    vec4 grit = texture2D(uCrust, (q + p.y * vec2(.41,-.59)) * .76);
    float bare = .38 - up + (drift.r-.5)*.82 + (packedSnow.r-.5)*.53 + (seam.r-.5)*.4 + (seam.g-.5)*.42 + (grit.g-.5)*.46;
    float rock = mask.x * smoothstep(-.03,.09,bare + mask.y);
    snowy = 1. - rock;
    float ledge = seam.b * .64 + grit.b * .36;
    float cut = (packedSnow.r-.5)*.156 + (packedSnow.g-.5)*.043 + (grit.g-.5)*.013;
    relief = cut + rock * (.018 * (ledge-.65) + .033 * (seam.g-.5)) + (grit.a-.26) * .005 + (packedSnow.a-.26)*.021;
    float shade = .73 + .25*(packedSnow.r-.5) + .2*(grit.g-.5) + .27*(packedSnow.a-.26) - .08*(1.-seam.b)*mask.x;
    vec3 snow = vec3(.97,1.,1.055) * shade * (1. - .37 * mask.x * smoothstep(-.1,.05,bare));
    vec3 soil = vec3(.144,.122,.103) * (.37 + 1.24*seam.r) * (.17 + ledge) * (.44 + grit.g + grit.a*.26);
    return mix(snow, soil, rock);
  }`;

export function createSlope(): THREE.MeshStandardMaterial {
  return addSnow(new THREE.MeshPhysicalMaterial({ ...ROUGH, map: crustMap(), vertexColors: true, roughness: 0.92, side: THREE.DoubleSide }), (shader) => {
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <map_fragment>', `
        float snowy, relief;
        diffuseColor.rgb *= crust(vGround, dot(normalize(vNormal), viewMatrix[1].xyz), vMapUv, relief, snowy);`)
      .replace('#include <normal_fragment_maps>', `
        normal = perturbNormalArb(-vViewPosition, normal, vec2(dFdx(relief), dFdy(relief)), 1.);`);
  });
}

/** 다져진 눈길. surface.xy는 차도에서 빙판과 터널 깊이, 눈둑에서 부서진 정도와 그늘이에요. z는 길이 방향 거리예요. */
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
        float along = vSurface.z, deep = max(vSurface.y,0.), indoor = smoothstep(0., .3, deep);
        float wet = 0., open = 1., bare = 0., iceEdge = 0., gloss = 0.;
        vec4 worn = vec4(1.);
        float shoulder = smoothstep(3.3, 4.3, abs(lat));
        vec2 press = vec2(0.);
        vec4 crumb = texture2D(uClumps, vGround.xz * .8), chunk = texture2D(uClumps, vGround.xz * .33);
        if (abs(lat) < 4.4 || indoor > 0.) {
          float path = max(exp(-pow((abs(lat) - .85) / .3, 2.)), exp(-pow((abs(lat) - 2.28) / .28, 2.)));
          // 터널 어귀에는 바퀴가 끌고 온 눈이 얼룩져 있고, 더 들어가면 녹은 물만 남아요.
          float drag = soft(vec2(lat * 1.9, along * .24)) * .6 + soft(vec2(lat * 5., along * 1.1) + 9.) * .25 + path * .16;
          float strewn = smoothstep(-.03, .13, drag + .5 * exp(-deep / 2.) - .4 - deep * .018);
          float damp = soft(vec2(lat * .8 + 30., along * .13)) * .7 + path * .5;
          wet = indoor * (1. - strewn) * smoothstep(-.1, .16, damp - .42 - deep * .0012);
          open = 1. - indoor * (1. - strewn * .55);
          worn = mix(texture2D(map, vMapUv), texture2D(map, vec2(vMapUv.x, vMapUv.y * .37 + .4)), .45);
          diffuseColor.rgb *= worn.rgb;
          for (float k = 0.; k < 4.; k++) {
            float centre = k < 2. ? 1.55 : -1.55, seed = k * 2.7;
            vec2 a = track(lat, along, centre - .72, seed), b = track(lat, along, centre + .72, seed);
            press = vec2(max(press.x, max(a.x, b.x)), min(press.y, min(a.y, b.y)));
          }
          press *= open * (1. - shoulder);
          // 바퀴가 자주 지난 자리는 눈이 닳아 젖은 아스팔트가 드러나요.
          bare = smoothstep(.62, .8, path * .62 + soft(vec2(lat * 1.7, along * .16)) * .5 + (crumb.a - .5) * .5) * open;
          diffuseColor.rgb *= 1. - press.x * .13;
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.105, .1, .096) * (.6 + crumb.a * .9), bare * .72);
          // 빙판은 바퀴가 다져 녹인 자리부터 혀처럼 길게 얼고, 사이사이에 다져진 눈이 섬처럼 남아요.
          float melt = path * .34 + soft(vec2(lat * .85 + 9., along * .2)) * .62 + (soft(vec2(lat * 2.8, along * .75)) - .5) * .3 + (crumb.a - .5) * .22;
          iceEdge = smoothstep(-.05, .05, vSurface.x * 1.42 - 1.16 + melt * min(1., vSurface.x * 6.)) * smoothstep(-.04, .04, 3.75 - abs(lat) + (soft(vec2(along * .5, sign(lat) * 5.)) - .5) * 1.3);
          // 밤의 얼음은 까매요. 전조등 빛이 앞으로 튕겨 나가서, 뿌옇게 언 곳과 금, 바람에 쓸린 눈가루만 희게 보여요.
          float milk = smoothstep(.42, .8, soft(vec2(lat * .7, along * .33) + 50.) * .7 + soft(vec2(lat * 3.1, along * 1.7)) * .3) * .6;
          float split = smoothstep(.022, .0, abs(soft(vec2(lat, along) * .8 + soft(vec2(lat, along) * 2.4) * .5) - .5)) * smoothstep(26., 8., length(vViewPosition));
          float dust = smoothstep(.6, .85, soft(vec2(along * .55 + lat * .35, lat * 2.2 - along * .5)) * .75 + crumb.a * .28) * .75;
          diffuseColor.rgb = mix(diffuseColor.rgb, mix(mix(vec3(.013, .017, .019), vec3(.15, .18, .195), max(milk, split * .8)), vec3(.62, .66, .7), dust), iceEdge);
          gloss = max(iceEdge * (1. - dust) * (1. - milk * .55), wet * .95);
          // 터널 안은 눈이 없는 아스팔트: 노란 중앙선 두 줄과 흰 길가선
          vec3 tar = vec3(.07, .068, .066) * (.55 + .8 * texture2D(uClumps, vec2(lat, along) * 1.9).a) * (1. - .28 * path);
          float chipped = smoothstep(.2, .45, crumb.a);
          float mid = smoothstep(.075, .055, abs(abs(lat) - .13)) * chipped;
          float edge = smoothstep(.09, .065, abs(abs(lat) - 3.45)) * chipped;
          tar = mix(tar, vec3(.6, .35, .03), mid * .8);
          tar = mix(tar, vec3(.5), edge * .75);
          tar *= 1. - .75 * wet;
          diffuseColor.rgb = mix(diffuseColor.rgb, tar, 1. - open);
        }
        float snowy = open * (1. - iceEdge) * (1. - bare);
        float verge = smoothstep(3.62, 4.38, abs(lat)) * (1.-indoor);
        float relief = 0.;
        if (verge > 0.) {
          float powder;
          float hill = smoothstep(6.25, 7.6, abs(lat));
          vec3 outside = crust(vGround, dot(normalize(vNormal), viewMatrix[1].xyz), vec2(hill,0.), relief, powder);
          vec4 soil = texture2D(uCrust, vec2(lat*.61,along*.16));
          vec2 at = vec2(along,abs(lat)) + sign(lat)*12.;
          vec4 chip = texture2D(uCrust, at*.28 + soil.rg*.07);
          vec4 breakage = texture2D(uCrust, vec2(along*.126, vGround.y*.14)+soil.rg*.026);
          float dirty = (1.-smoothstep(4.32,5.63,abs(lat)+soil.r*.52-.25)) * (.43 + .65*soil.g);
          float fresh = mix(.66, vSurface.x, smoothstep(4.45,4.65,abs(lat)));
          float blade = abs(lat) + soil.r*.15 + chip.g*.046;
          float layer = (1.-smoothstep(.01,.05,abs(blade-4.64))) + .59*(1.-smoothstep(.01,.034,abs(blade-4.79)));
          dirty *= .64 + .45*fresh + .5*smoothstep(.58,.76,chip.g);
          outside *= mix(vec3(1.),vec3(.63,.57,.5),dirty);
          float crushed = (1. - smoothstep(5.27,5.98,abs(lat))) * (.32 + fresh*.68);
          float toe = smoothstep(5.6,6.27,abs(lat)) * (1. - smoothstep(7.6,8.7,abs(lat)));
          float slide = smoothstep(.4,.68,soil.r*.53+breakage.r*.47) * toe;
          float shelf = smoothstep(.21,.57,breakage.a + chip.g*.26);
          float crumbs = (chip.a-.3) * (.95*crushed + slide) + (breakage.a-.28)*toe;
          outside *= 1. + crumbs*.69 - .24*slide*(1.-shelf);
          outside *= (1.+min(0.,vSurface.y)) * (1.-(1.-hill)*(.12*(1.-soil.b) + .33*layer*fresh));
          diffuseColor.rgb = mix(diffuseColor.rgb,outside,verge);
          relief = verge * (relief * mix(.44,1.,hill) + (1.-hill)*(.006*soil.b + .012*soil.g) +
            crumbs*.023 - layer*fresh*.007 + slide*(shelf*.018 + (breakage.g-.5)*.074));
          snowy = mix(snowy,powder,verge);
        }`)
      .replace('#include <roughnessmap_fragment>', `float roughnessFactor = mix(worn.a, .94, shoulder);
        roughnessFactor = mix(roughnessFactor, .34, bare * .8);
        roughnessFactor = mix(roughnessFactor, mix(.8, .09, gloss), iceEdge);
        roughnessFactor = mix(roughnessFactor, mix(.5, .16, wet), 1. - open);`)
      .replace('#include <normal_fragment_maps>', `${THREE.ShaderChunk.normal_fragment_maps.replace(NORMAL_READ, `vec3 mapN = vec3(0., 0., 1.);
        vec2 rough_ = (texture2D(normalMap, vNormalMapUv).xy * 2. - 1.) * .42;
        mapN.xy = rough_ * open * (1. - bare * .6) + (crumb.xy * 2. - 1.) * mix(.2, .3, shoulder) * mix(.5, 1., open) + (chunk.xy * 2. - 1.) * shoulder * .4 * open;
        mapN.xy *= 1. - verge * (.48+.52*smoothstep(4.8,6.7,abs(lat)));`)}
        normal = perturbNormalArb(-vViewPosition, normal, vec2(dFdx(press.y), dFdy(press.y)) * .012 * smoothstep(16., 6., length(vViewPosition)) + vec2(dFdx(relief),dFdy(relief)), 1.);
        normal = normalize(mix(normal, nonPerturbedNormal, iceEdge * .93));`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        float pool = .42 + .58 * pow(.5 + .5 * cos(along * ${((Math.PI * 2) / TUNNEL_LAMP_GAP).toFixed(5)}), 1.5);
        totalEmissiveRadiance += diffuseColor.rgb * vec3(1., .5, .13) * pool * 2.6 * indoor * smoothstep(-2., 6., deep);
        // 비스듬히 볼수록 밤하늘이 비쳐요
        totalEmissiveRadiance += vec3(.035, .062, .1) * pow(1. - saturate(dot(normal, normalize(vViewPosition))), 5.) * bare * .5 * open * (1. - iceEdge);`)
      .replace('#include <dithering_fragment>', '#include <dithering_fragment>\ngl_FragColor.a = 1. + gloss;');
  });
}

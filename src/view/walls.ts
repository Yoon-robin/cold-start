import * as THREE from 'three';
import { STUCK } from './roadPaint.ts';

/** 집의 겉벽: 바른 벽, 가로로 겹친 널, 벽돌, 세로 골 강판. 한 재질이 넷을 다 그려서, 몇 번째 겉인지는 u를 SPAN(m)씩 띄워 적어요. */
export const SKINS = { stucco: 0, siding: 1, brick: 2, panel: 3 } as const;
export type Skin = keyof typeof SKINS;
export const SPAN = 64;

/**
 * 마을 집의 벽. uv는 미터예요(v는 마루에서 잰 높이). 길가의 콘크리트 옹벽 무늬를 쓰면 크림색 벽도 눈의 7분의 1만큼 어두워져요.
 * 저녁에 찍은 집을 재면 빛 안 받은 벽이 눈의 0.3~0.8배예요. 가까이에서만 무늬를 그리고, 멀면 그 평균 밝기로 넘어가서 어른거리지 않아요.
 */
export function createWall(map: THREE.Texture): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, map, roughness: 0.93 });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vAt;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvAt = (modelMatrix * vec4(transformed, 1.)).xyz;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vAt;\n${STUCK}\n${PATTERN}`)
      .replace('#include <map_fragment>', '').replace('#include <color_fragment>', `#include <color_fragment>\n${WEATHER}`)
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize(normal + cross(normal, (viewMatrix * vec4(0., 1., 0., 0.)).xyz) * slant);');
  };
  return material;
}

/** 무늬의 밝기(1이 바탕)와, 세로 골의 기울기 */
const PATTERN = /* glsl */ `
  // at의 w(m) 너비 줄이 화면에서 얼마나 덮는지. 한 화소보다 가늘면 그만큼 옅어져요.
  float line(float d, float w, float px) { return clamp((w - d) / px + .5, 0., 1.) * min(1., 2. * w / px); }
  float course(vec2 at, float skin, out float slant) {
    vec2 px = max(fwidth(at), vec2(1e-4)); slant = 0.;
    if (skin > 2.5) {
      // 20 cm마다 솟은 세로 골
      float f = fract(at.x / .2), near = 1. - smoothstep(.04, .16, px.x);
      slant = near * .55 * (smoothstep(.06, .12, f) * (1. - smoothstep(.16, .22, f)) - smoothstep(.38, .44, f) * (1. - smoothstep(.48, .54, f)));
      return 1. - .2 * line(min(f, 1. - f) * .2, .008, px.x);
    }
    if (skin > 1.5) {
      // 벽돌과 줄눈. 벽돌은 저마다 구운 빛이 달라요.
      vec2 size = vec2(.2, .067), b = vec2(at.x / size.x + .5 * mod(floor(at.y / size.y), 2.), at.y / size.y), f = fract(b);
      vec2 gap = min(f, 1. - f) * size;
      float mortar = max(line(gap.x, .005, px.x), line(gap.y, .005, px.y)), near = 1. - smoothstep(.02, .09, px.y);
      return mix(1., mix(.74 + .5 * grit(vec3(floor(b), 3.)), 1.5, mortar), near) * mix(1.06, 1., near);
    }
    if (skin > .5) {
      // 18 cm마다 겹친 널. 겹친 밑이 그늘져요.
      float f = fract(at.y / .18), board = grit(vec3(floor(at.y / .18), floor(at.x / 3.6 + .37 * floor(at.y / .18)), 5.));
      return (.93 + .1 * f + .07 * (board - .5)) * (1. - .55 * line(min(f, 1. - f) * .18, .011, px.y));
    }
    return .97 + .06 * lump(vec3(at * 38., 1.)) * (1. - smoothstep(.01, .05, px.x));
  }`;
const WEATHER = /* glsl */ `
  float skin = floor(vMapUv.x / ${SPAN}.), slant;
  vec2 at = vec2(vMapUv.x - skin * ${SPAN}., vMapUv.y);
  float pattern = course(at, skin, slant);
  // 처마와 창턱에서 흘러내린 물때, 땅에서 튄 흙, 큰 얼룩
  float drip = smoothstep(.52, .86, lump(vec3(at.x * 5.3, at.y * .42, skin)) * .7 + lump(vec3(at.x * 17., at.y * .8, skin + 4.)) * .3);
  float splash = (1. - smoothstep(.15, .9, at.y)) * (.45 + .55 * lump(vec3(at * 4.2, 9.)));
  // 한 벽에서도 다시 칠한 데와 비바람 맞은 데의 빛깔이 달라요.
  float worn = lump(vAt * .55) * .65 + lump(vAt * 1.9 + 7.) * .35;
  diffuseColor.rgb *= pattern * mix(vec3(.7, .68, .65), vec3(1.28, 1.26, 1.22), smoothstep(.2, .8, worn)) * (1. - .42 * drip) * mix(vec3(1.), vec3(.56, .49, .42), splash) * texture2D(map, at * .5).rgb;
  // 바람맞이 벽과 벽 밑에 들러붙은 눈
  float caked = stuck(vAt, -.16 + .44 * (1. - smoothstep(.1, 1.3, at.y)) + .2 * (lump(vAt * .31) - .5));
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.74, .78, .84), caked * .85);`;

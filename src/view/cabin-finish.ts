import * as THREE from 'three';
import { seat } from './cabin-light.ts';
import { livery } from './rally.ts';

// 구름 낀 하늘의 달은 어디라 할 것 없이 넓게 비춰요. 한 점으로 두면 까만 보닛에 까닭 없는 푸른 얼룩이 맺혀요.
const MOONLIGHT = '#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )';
if (!THREE.ShaderChunk.lights_fragment_begin.includes(MOONLIGHT)) throw new Error('three.js의 달빛 셰이더가 바뀌었어요');

/** 보닛. 엔진 위 가운데는 눈이 녹아 물방울이 맺히고 가장자리는 얼어 있어요. 앞 풍경은 post.ts의 Mirror가 비춰요. */
function lacquer(car: THREE.Group, light: THREE.Color) {
  const mat = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, vertexColors: true, roughness: 0.24, metalness: 0.35, map: livery() });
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
      frost *= step(.15, vColor.r);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.46, .5, .54) * (.55 + .8 * grain), frost * .85);
      float gloss = step(.15, vColor.r) * (1. - frost) * (1. - .6 * min(drop.z, 1.));`)
    .replace('#include <lights_fragment_begin>', THREE.ShaderChunk.lights_fragment_begin.replace(MOONLIGHT, '#if 0'))
    .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(roughness, .92, frost);')
    .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = metalness * (1. - frost);')
    .replace('#include <normal_fragment_maps>', `normal = normalize(normal + (viewMatrix * vec4(mat3(carWorld) * vec3(drop.x, 0., drop.y), 0.)).xyz * .5);`)
    // 찌그러져 둥글게 들린 판에는 등 하나가 길게 늘어나 비쳐요. 그대로 두면 하얀 막대가 앞을 가려서, 등의 빛깔만 남기고 눌러요.
    .replace('#include <aomap_fragment>', `#include <aomap_fragment>
      reflectedLight.directSpecular /= 1. + 5. * max(reflectedLight.directSpecular.r, max(reflectedLight.directSpecular.g, reflectedLight.directSpecular.b));`)
    .replace('#include <opaque_fragment>', `vec3 n = normal * mat3(viewMatrix) * mat3(carWorld);
      outgoingLight += diffuseColor.rgb * (outside * .42 + vec3(.0022, .003, .0038)) * (.68 + n.y * .38);
      #include <opaque_fragment>`);
  };
  return mat;
}

/** 겉의 종류. 셰이더가 이 번호로 결을 골라요. */
const KIND = { carbon: 0, cloth: 1, metal: 2, trim: 3, glow: 4, suede: 5 } as const;

/** 차 안의 겉들. beam은 전조등이 켜진 정도예요. */
export function finishes(car: THREE.Group, light: THREE.Color, sky: THREE.Color, beam: THREE.IUniform<number>) {
  const base = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, vertexColors: true, fog: false });
  base.onBeforeCompile = shader => {
    seat(shader, car, light, sky, beam);
    shader.vertexShader = 'attribute float finish; varying vec2 cabUV; varying float kind;\n'
      + shader.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\ncabUV = uv; kind = finish;');
    shader.fragmentShader = shader.fragmentShader.replace('void main() {', `
      varying vec2 cabUV; varying float kind;
      // 높이 h(m)만큼 솟은 결을 따라 면을 기울여요.
      vec3 dent(vec3 n, float h) {
        vec3 x = dFdx(cabP), y = dFdy(cabP), a = cross(y, n), b = cross(n, x); float det = dot(x, a);
        return normalize(abs(det) * n - sign(det) * (dFdx(h) * a + dFdy(h) * b));
      }
      void main() {`).replace('#include <opaque_fragment>', `
      vec3 n = normalize(cabN), v = normalize(cabV);
      if (dot(n, v) < 0.) n = -n;
      float blur = length(fwidth(cabUV)), gloss = .16, rough = .3, nap = 0.;
      if (kind < .5) {
        // 2올씩 건너고 다음 줄에서 한 올 밀려요. 한 화소보다 작아지면 평균으로 녹여요.
        vec2 st = cabUV * 24.;
        bool isWarp = mod(floor(st.x) + floor(st.y), 4.) < 2.;
        float fiber = mix(sin(fract(isWarp ? st.x : st.y) * 3.14159) * .55 + .6, 1., smoothstep(.32, 1., blur * 24.));
        outgoingLight *= fiber;
        // 올의 방향이 엇갈려서 한쪽 올만 번들거려요.
        gloss = .5 * mix(isWarp ? 1.2 : .7, .95, smoothstep(.32, 1., blur * 24.)); rough = .16;
      } else if (kind < 1.5) {
        // 옷은 접히고 장갑은 눌려서 한 가지 색으로 보이지 않아요.
        // 접힌 줄은 가늘고 어두워요. 팔과 손목을 가로질러 나요.
        vec2 bent = cabUV * vec2(1.7, 5.2) + 1.3 * soft(cabUV * 1.6);
        float crease = smoothstep(.0, .3, abs(2. * soft(bent) - 1.)) * (.5 + .5 * smoothstep(.0, .22, abs(2. * soft(bent * 1.9 + 9.) - 1.)));
        float fold = .62 * soft(cabUV * vec2(4.2, 7.5)) + .38 * soft(cabUV * 19.), knit = sin(cabUV.x * 380.) * sin(cabUV.y * 300.) * (1. - smoothstep(.002, .007, blur));
        outgoingLight *= (.5 + .8 * fold) * (.4 + .72 * crease) * (1. + .22 * knit);
        n = dent(n, .0014 * fold + .0024 * crease + .00006 * knit);
        gloss = 0.; nap = .35;
      } else if (kind < 2.5) { gloss = .9; rough = .2; }
      else if (kind > 4.5) {
        // 짧은 털. 쓸린 쪽으로 누워서 얼룩덜룩하고, 비스듬히 보면 털끝이 뿌옇게 떠요.
        float brushed = soft(cabUV * vec2(1.3, 2.3)) * .3 + soft(cabUV * vec2(9., 14.)) * .3 + soft(cabUV * 60.) * .4;
        float lint = step(.9965, hash(floor(cabUV * 46.))) * (1. - smoothstep(.1, .45, length(fract(cabUV * 46.) - .5))) * (1. - smoothstep(.01, .03, blur));
        outgoingLight = outgoingLight * (.55 + .9 * brushed) + lint * .05;
        gloss = 0.; nap = .3 + .5 * brushed;
      }
      // 손때와 먼지
      if (kind < .5 || kind > 1.5 && kind < 4.5) { float wear = .55 * soft(cabUV * 2.3) + .45 * soft(cabUV * 13.); outgoingLight *= .84 + .32 * wear; gloss *= .6 + .8 * wear; }
      vec3 dash = cabP - vec3(-.37, .84, -.45), lamp = cabP - vec3(.36, .72, -.08), keys = cabP - vec3(.11, .72, -.47);
      float pool = 1. / (1. + 23. * dot(lamp, lamp));
      // 화면과 길잡이의 등에서 오는 빛
      vec3 glow = vec3(.04, .052, .055) / (1. + 24. * dot(dash, dash)) * (.35 + .65 * max(0., -dot(n, normalize(dash))))
        + vec3(.27, .16, .073) * pool * pool + vec3(.03, .027, .022) / (1. + 25. * dot(keys, keys));
      // 창으로 든 빛은 차 안을 한 번 더 돌아서, 창을 등진 면도 아주 까맣지는 않아요.
      float deep = mix(.3, 1., smoothstep(.25, .85, cabP.y));
      vec3 day = deep * (daylight(n) + outside * .035 * smoothstep(.1, .9, cabP.y)) * vec3(1.06, 1., .94) * 17. / (1. + outside * 6.);
      float graze = 1. - abs(dot(v, n));
      vec3 back = (deep * mirrored(reflect(-v, n), rough) * 3. + glow * .3) * gloss * (.05 + .95 * graze * graze * graze * graze * graze + (kind > 1.5 && kind < 2.5 ? .3 : 0.));
      outgoingLight = outgoingLight * (day + glow) + .021 * nap * graze * graze * (day + glow) + back;
      if (kind > 3.5 && kind < 4.5) outgoingLight = diffuseColor.rgb * .24;
      #include <opaque_fragment>`);
  };
  // 표면 종류만 정점에 남겨 움직임이 같은 부품은 한 번에 그려요.
  const finish = (kind: number) => {
    const tag = new THREE.MeshBasicMaterial({ vertexColors: true });
    tag.userData = { base, kind };
    return tag;
  };
  /** 보호 유리 뒤의 화면. 글자 둘레로 빛이 번지고, 유리에 창밖과 손자국이 비쳐요. */
  const screen = (map: THREE.Texture) => {
    const mat = new THREE.MeshBasicMaterial({ map, fog: false, color: new THREE.Color(.36, .36, .36) });
    // 거울의 재질과 셰이더를 나눠 쓰지 않게 해요(위의 lacquer처럼).
    mat.defines = { SCREEN: '' };
    mat.onBeforeCompile = shader => {
      seat(shader, car, light, sky, beam);
      shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', `
        vec3 lit = texture2D(map, vMapUv, .5).rgb * .8 + texture2D(map, vMapUv, 2.6).rgb * .16 + texture2D(map, vMapUv, 4.).rgb * .2;
        // 둘레가 어두우면 화면도 스스로 어두워져요.
        diffuseColor.rgb *= (lit + vec3(.0045, .0055, .0075)) * mix(.55, 1., smoothstep(.01, .09, outside.g));`)
      .replace('#include <opaque_fragment>', `
        vec3 n = normalize(cabN), v = normalize(cabV);
        float smear = soft(vMapUv * vec2(9., 23.)) * .6 + soft(vMapUv * vec2(61., 47.)) * .4;
        float dust = step(.985, hash(floor(vMapUv * 330.)));
        outgoingLight += mirrored(reflect(-v, n), .05) * .05 + (daylight(n) + outside * .05) * (.004 + .05 * smear * smear + .12 * dust);
        #include <opaque_fragment>`);
    };
    return mat;
  };
  return {
    carbon: finish(KIND.carbon), cloth: finish(KIND.cloth), metal: finish(KIND.metal), trim: finish(KIND.trim), glow: finish(KIND.glow), suede: finish(KIND.suede),
    lacquer: lacquer(car, light), screen,
  };
}
export type Finishes = ReturnType<typeof finishes>;

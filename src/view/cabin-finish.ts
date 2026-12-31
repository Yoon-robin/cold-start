import * as THREE from 'three';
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
    .replace('#include <opaque_fragment>', `vec3 n = normal * mat3(viewMatrix) * mat3(carWorld);
      outgoingLight += diffuseColor.rgb * (outside * .42 + vec3(.0022, .003, .0038)) * (.68 + n.y * .38);
      #include <opaque_fragment>`);
  };
  return mat;
}

export function finishes(car: THREE.Group, light: THREE.Color) {
  const base = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, vertexColors: true, fog: false });
  base.onBeforeCompile = shader => {
    shader.uniforms.carWorld = { value: car.matrixWorld };
    shader.uniforms.outside = { value: light };
    const common = `uniform mat4 carWorld;
      varying vec3 cabP, cabN, cabV;
      varying vec2 cabUV;
      varying float kind;
    `;
    shader.vertexShader = common + 'attribute float finish;\n' + shader.vertexShader.replace('#include <project_vertex>', `
      #include <project_vertex>
      mat3 basis = mat3(viewMatrix * carWorld);
      cabP = (mvPosition.xyz - (viewMatrix * carWorld)[3].xyz) * basis;
      vec3 axis = normal;
      #ifdef USE_INSTANCING
        axis = mat3(instanceMatrix) * axis;
      #endif
      cabN = normalize(normalMatrix * axis) * basis;
      cabV = -mvPosition.xyz * basis;
      cabUV = uv;
      kind = finish;
    `);
    shader.fragmentShader = common + `uniform vec3 outside;
      float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
      float soft(vec2 p) { vec2 i = floor(p), f = fract(p); f *= f * (3. - 2. * f); return mix(mix(hash(i), hash(i + vec2(1., 0.)), f.x), mix(hash(i + vec2(0., 1.)), hash(i + 1.), f.x), f.y); }
    ` + shader.fragmentShader.replace('#include <opaque_fragment>', `
      vec3 n = normalize(cabN), v = normalize(cabV);
      float up = .5 + .5 * n.y, edge = pow(max(0.,1. - abs(dot(v,n))), 3.);
      vec3 dash = cabP - vec3(-.37,.84,-.45);
      float lcd = 1. / (1. + 24. * dot(dash,dash));
      vec3 lamp = cabP - vec3(.36,.72,-.08);
      float pool = 1. / (1. + 23. * dot(lamp,lamp));
      // 빛은 앞유리와 옆 창에서만 들어요. 운전자를 보는 면은 창밖의 1할쯤이고, 발치로 갈수록 더 어두워요.
      float open = smoothstep(-.55, .95, n.y * .75 - n.z * .62 + .22 * abs(n.x)) * mix(.3, 1., smoothstep(.25, .85, cabP.y));
      vec3 ambient = outside * vec3(.88,.98,1.14) * (.55 + 8.4 * open) / (1. + outside * 6.);
      vec3 keys = cabP - vec3(.11,.72,-.47);
      vec3 bounce = vec3(.117,.154,.161) * lcd + vec3(.27,.16,.073) * pool * pool
        + vec3(.085,.077,.063) / (1. + 25. * dot(keys,keys));
      float dust = fract(52.982 * fract(dot(gl_FragCoord.xy, vec2(.06711,.00584))));
      float spec = .16;
      float side = .3 + .7 * abs(dot(n,normalize(vec3(-.5,.83,-.27))));
      vec3 spill = ambient + bounce;
      vec3 nap = vec3(0.);
      if (kind < .5) {
        // 2올씩 건너고 다음 줄에서 한 올 밀려요. 한 화소보다 작아지면 평균으로 녹여요.
        vec2 st = cabUV * 24.;
        float a = mod(floor(st.x) + floor(st.y),4.) < 2. ? st.x : st.y;
        float fiber = sin(fract(a)*3.14159) * .55 + .6;
        outgoingLight *= mix(fiber,1.,smoothstep(.32,1.,length(fwidth(st))));
        spec = .43;
      } else if (kind < 1.5) {
        float flock = step(.83,cabP.y) * step(cabP.z,-.56) * step(.84,n.y);
        // 옷은 접히고 장갑은 눌려서 한 가지 색으로 보이지 않아요.
        float fold = .62 * soft(cabUV * vec2(4.2, 7.5)) + .38 * soft(cabUV * 19.);
        nap = (1. - flock) * spill * (.012 + .13 * edge) * side * fold;
        outgoingLight *= (.83 + dust * .48) * (1. - flock * .64) * (.42 + 1.1 * fold);
        spec = 0.;
      } else if (kind < 2.5) spec = .9;
      // 손때와 먼지
      if (kind < .5 || kind > 1.5) { float wear = .6 * soft(cabUV * 2.3) + .4 * soft(cabUV * 13.); outgoingLight *= .6 + .8 * wear; spec *= .45 + wear; }
      vec3 sky = reflect(-v,n);
      float strip = pow(max(0.,1.-abs(sky.y-.38)),12.);
      outgoingLight = outgoingLight * spill * (.45 + side) + nap
        + spec * (ambient*.6 + bounce*.42) * (.16 + 1.2*edge + strip);
      if (kind > 3.5) outgoingLight = diffuseColor.rgb * .24;
      #include <opaque_fragment>`);
  };
  // 표면 종류만 정점에 남겨 움직임이 같은 부품은 한 번에 그려요.
  const finish = (kind: number) => {
    const tag = new THREE.MeshBasicMaterial({ vertexColors: true });
    tag.userData = { base, kind };
    return tag;
  };
  return { carbon: finish(0), cloth: finish(1), metal: finish(2), trim: finish(3), glow: finish(4), lacquer: lacquer(car, light) };
}
export type Finishes = ReturnType<typeof finishes>;

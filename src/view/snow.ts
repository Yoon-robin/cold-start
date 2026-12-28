import * as THREE from 'three';
import { TUNNEL_LAMP_GAP } from '../sim/road.ts';
import { bakeClumps, bakeRock, bakeRoad, bakeSnow, ROAD_SPAN } from './textures.ts';

// 물체 공간 쪽에도 같은 줄이 있어서, 앞의 선언까지 넣어야 실제로 쓰는 쪽이 바뀌어요.
const NORMAL_READ = 'vec3 mapN = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;';
if (!THREE.ShaderChunk.normal_fragment_maps.includes(NORMAL_READ)) throw new Error('three.js의 법선 셰이더가 바뀌었어요');

let rockTexture: THREE.Texture | undefined;
let crustTexture: THREE.Texture | undefined;
const crustMap = () => crustTexture ??= bakeSnow(512);
let clumps: { value: THREE.Texture } | undefined;

// 눈 한 톨의 결정은 저마다 다른 쪽을 봐요. 빛과 눈이 맞는 결정만 반짝여요.
const COMMON = /* glsl */ `
  varying vec3 vGround; uniform sampler2D uClumps;
  vec3 hash3(vec2 p) { vec3 q = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973)); q += dot(q, q.yxz + 33.33); return fract((q.xxy + q.yzz) * q.zyx); }
  float soft(vec2 p) { vec2 i = floor(p), f = fract(p); f *= f * (3. - 2. * f); return mix(mix(hash3(i).x, hash3(i + vec2(1., 0.)).x, f.x), mix(hash3(i + vec2(0., 1.)).x, hash3(i + vec2(1.)).x, f.x), f.y); }
  float crystal(vec2 g, vec3 eye, float k, float limit, float fade) {
    vec3 h = hash3(floor(g) + k);
    float size = max(.28, length(fwidth(g)) * .7);
    float spark = pow(.5 + .5 * sin(dot(eye, h * 90. - 45.) + h.x * 6.28), 24.);
    return h.y*h.y*h.y*2.4*step(limit,h.z)*smoothstep(size,size*.4,length(fract(g)-.5))*spark*fade;
  }
  float glint(vec2 at, vec3 eye, float far) {
    return crystal(at*120.,eye,0.,.975,(1. - smoothstep(1.5, 9.,far))) + crystal(at*46.,eye,71.,.991,(1. - smoothstep(1.5, 26.,far)));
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
  }
  // 전조등은 눈 바로 밑에 있어서, 내게 보이는 면은 빛도 받아요. 비스듬한 눈길에서 등 돌린 결은 앞의 결에 가려 안 보이니 이쪽으로 젖혀요.
  // 안 그러면 눈길에 까만 머리카락 같은 줄이 자글거려요.
  vec3 facing(vec3 n, vec3 flat_, vec3 at) {
    vec3 eye = normalize(at);
    return normalize(n + eye * max(0., .6 * dot(flat_, eye) - dot(n, eye)));
  }
  // 눈과 바위의 경계가 한 점 안에서 꺾이면 눈 가장자리가 톱니처럼 깨져요. 멀어서 한 점이 넓을수록 덜 꺾어요.
  vec2 slopeOf(float relief) {
    vec2 dh = vec2(dFdx(relief), dFdy(relief));
    float wide = length(fwidth(vGround));
    return dh * min(1., mix(.7, .1, smoothstep(.008, .05, wide)) * wide / max(length(dh), 1e-6));
  }`;

/**
 * 거친 눈은 비스듬히 온 빛도 온 쪽으로 되돌려요. 운전자는 전조등 바로 위에서 길을 봐서, 이 셈이 없으면 길은 어둡고 먼 나무만 밝아요.
 */
const ROUGH: THREE.MeshPhysicalMaterialParameters = { diffuseRoughness: 1 };

function addSnow(material: THREE.MeshStandardMaterial, change: (shader: THREE.WebGLProgramParametersWithUniforms) => void): THREE.MeshStandardMaterial {
  clumps ??= { value: bakeClumps(512) };
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uClumps = clumps!;
    shader.uniforms.uRock = { value: rockTexture ??= bakeRock(512) };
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
  uniform sampler2D uCrust, uRock;
  // 두 메시가 겹치는 곳은 mask.x가 1이에요. y는 양수면 노출된 암반, 음수면 흙이나 얼음이에요.
  vec3 crust(vec3 p, float up, vec2 mask, out float relief, out float snowy, out float glaze) {
    vec2 q = p.xz;
    vec4 drift = texture2D(uCrust, q * .011);
    vec4 swell = texture2D(uCrust, mat2(.8,.6,-.6,.8)*q*.043);
    vec2 bed = vec2(q.y-.13*q.x, p.y+dot(q,vec2(.12,-.18)));
    vec4 slab = texture2D(uRock, bed*vec2(.056,.105) + swell.rg*.029);
    vec4 chip = texture2D(uRock, vec2(q.x-.64*q.y,bed.y+.27*q.y)*vec2(.16,.31)+swell.gr*.033);
    vec4 grit = texture2D(uCrust, (q+p.y*vec2(.41,-.59))*.65);
    vec4 run = texture2D(uCrust, vec2(dot(q,vec2(.39,.82))*.32,p.y*.043) + swell.rg*.047);
    float shelf = slab.g*(.61+swell.g)+chip.g*.39;
    float joint = (1.-slab.b)*(.62+.38*chip.b);
    float powder = smoothstep(.33,.7,chip.a+.4*(grit.g-.5)+.4*(slab.r-.5));
    float bare = .84-up+(drift.r-.5)*1.84+(swell.r-.5)*1.13+(slab.r-.5)*.42+(chip.a-.5)*.16+(grit.g-.5)*.13;
    float edge = bare+max(mask.y,0.)-.78*shelf-1.42*(1.-mask.x);
    float width = .067+.5*min(.32,fwidth(edge));
    float rock = smoothstep(-width,width,edge)*smoothstep(.1,.4,mask.x);
    snowy = 1.-rock;
    float flow = smoothstep(.56,.755,drift.g+.17*(swell.r-.5)+.27*(run.r-.5));
    float ice = smoothstep(.18,.68,flow)*smoothstep(.35,.61,run.r+.51*(run.g-.5)+.26*(chip.a-.5));
    glaze = rock*flow;
    float fine = 1.-smoothstep(.025,.095,length(fwidth(p)));
    glaze *= .48+.52*fine;
    float stone = (slab.r-.5)*.23+(chip.r-.5)*.076+(grit.g-.5)*.025*fine;
    float lip = smoothstep(-.24,.015,edge)*(1.-smoothstep(.015,.18,edge));
    relief = (swell.r-.5)*.19 + (swell.g-.5)*.032 + (grit.r-.5)*.006 + mix(.0023*(grit.g-.5)*fine,mix(stone,.055*(run.r-.5),ice),rock) - .014*lip;
    vec3 snow = vec3(.845,.89,.96)*(.97+.14*swell.r+.055*(grit.g-.5))*(1.-.19*lip);
    vec3 granite = vec3(.093,.091,.088)*(.56+slab.r+.64*(chip.a-.5)+.64*(grit.g-.5))*(1.-.84*joint)*(.43+.57*chip.b);
    granite *= 1.-.51*flow;
    granite += vec3(.145,.167,.198)*powder*(.42+slab.g+.6*(1.-smoothstep(0.,.42,edge)));
    granite = mix(granite,vec3(.165,.086,.044)*(.63+chip.a),smoothstep(.15,.78,-mask.y));
    granite = mix(granite,vec3(.47,.65,.765)*(.46+.94*run.g+.37*grit.g),ice);
    return mix(snow,granite,rock);
  }
  vec3 bounce(vec3 n, float frost, float water) {
    float sky = saturate(.38+.62*dot(n,viewMatrix[1].xyz));
    return vec3(.005,.0065,.009)*(sky*(1.-frost)+water*.58);
  }`;

export function createSlope(): THREE.MeshStandardMaterial {
  return addSnow(new THREE.MeshPhysicalMaterial({ ...ROUGH, map: crustMap(), vertexColors: true, roughness: 0.92, side: THREE.DoubleSide }), (shader) => {
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <map_fragment>', `
        float snowy, relief, glaze;
        diffuseColor.rgb *= crust(vGround, dot(normalize(vNormal), viewMatrix[1].xyz), vMapUv, relief, snowy, glaze);
        glaze = max(glaze,step(1.5,-vMapUv.y));`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += bounce(normal,snowy,glaze);`)
      .replace('#include <roughnessmap_fragment>', `float roughnessFactor = mix(.76+.18*snowy,.31,glaze);`)
      .replace('#include <normal_fragment_maps>', `
        normal = perturbNormalArb(-vViewPosition, normal, slopeOf(relief), 1.);`);
  });
}

/** 다져진 눈길. surface.xy는 차도에서 빙판과 터널 깊이, 눈둑에서 부서진 정도와 그늘, 비탈에서는 눈이 쌓인 경계와 그늘이에요. 경계가 -2보다 작으면 바위 없이 눈만 덮여요. z는 길이 방향 거리예요. */
export function createSurface(): THREE.MeshStandardMaterial {
  const { map, normalMap } = bakeRoad(1024);
  return addSnow(new THREE.MeshPhysicalMaterial({ ...ROUGH, map, normalMap, roughness: 1 }), (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 surface; varying vec3 vSurface;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSurface = surface;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vSurface;
        float steep(float a, float b, float v) { float t = clamp((v - a) / (b - a), 0., 1.); return 6. * t * (1. - t) / (b - a); }
        // 앞서 지나간 차 한 대의 바퀴 자국: x는 눌린 정도, y는 홈의 높이, zw는 그 높이가 옆과 길이 방향으로 바뀌는 빠르기(1/m).
        // 기울기를 화면의 이웃한 점에서 구하면 점 넷씩 묶여 점선으로 보여서 식에서 바로 구해요. 한 점보다 가는 무늬는 고르게 펴요.
        vec4 track(float lat, float along, float centre, float seed, vec2 wide) {
          float off = lat - centre - .16 * sin(along * .071 + seed) - .07 * sin(along * .19 + seed * 2.3);
          float x = off / .1, a = abs(x), side = sign(x), inside = 1. - smoothstep(.88, 1.08, a);
          if (a > 1.1) return vec4(0.);
          float turn = along * 88. + a * 5. + seed, block = sin(turn) * .5 + .5, rib = abs(a - .42);
          float sharp = 1. - smoothstep(.4, 1.4, wide.y * 88.), fine = 1. - smoothstep(.08, .24, wide.x / .1);
          float lug = mix(.5, smoothstep(.25, .6, block), sharp), groove = mix(.82, smoothstep(.04, .14, rib), fine);
          float rise = steep(.25, .6, block) * .5 * cos(turn) * sharp;
          float across = (rise * 5. * groove + lug * steep(.04, .14, rib) * sign(a - .42) * fine) * inside - steep(.88, 1.08, a) * (lug * groove - 1.) * fine;
          return vec4(inside, inside * (lug * groove - 1.), across * side / .1, inside * rise * 88. * groove);
        }
        vec4 deeper(vec4 a, vec4 b) { return vec4(max(a.x, b.x), a.y < b.y ? a.yzw : b.yzw); }
        vec4 wheels(float lat, float s, float center, float seed, vec2 wide) {
          return deeper(track(lat,s,center-.72,seed,wide), track(lat,s,center+.72,seed,wide));
        }`)
      .replace('#include <map_fragment>', `
        float lat = (vMapUv.x - .5) * ${ROAD_SPAN.toFixed(1)};
        float along = vSurface.z, deep = max(vSurface.y,0.), indoor = smoothstep(0., .3, deep);
        float wet = 0., open = 1., bare = 0., iceEdge = 0., gloss = 0.;
        vec4 worn = vec4(1.);
        float shoulder = smoothstep(3.3, 4.3, abs(lat));
        vec4 press = vec4(0.);
        // 한 점에 담기는 길의 폭과 길이(m)
        vec2 wide = vec2(fwidth(lat), fwidth(along));
        vec4 crumb = texture2D(uClumps, vGround.xz * .8), chunk = texture2D(uClumps, vGround.xz * .33);
        if (abs(lat) < 4.4 || indoor > 0.) {
          float path = max(exp(-pow2((abs(lat) - .85) / .3)), exp(-pow2((abs(lat) - 2.28) / .28)));
          // 터널 어귀에는 바퀴가 끌고 온 눈이 얼룩져 있고, 더 들어가면 녹은 물만 남아요.
          float drag = soft(vec2(lat * 1.9, along * .24)) * .6 + soft(vec2(lat * 5., along * 1.1) + 9.) * .25 + path * .16;
          float strewn = smoothstep(-.03, .13, drag + .5 * exp(-deep / 2.) - .4 - deep * .018);
          float damp = soft(vec2(lat * .8 + 30., along * .13)) * .7 + path * .5;
          wet = indoor * (1. - strewn) * smoothstep(-.1, .16, damp - .42 - deep * .0012);
          open = 1. - indoor * (1. - strewn * .55);
          worn = mix(texture2D(map, vMapUv), texture2D(map, vec2(vMapUv.x, vMapUv.y * .37 + .4)), .45);
          diffuseColor.rgb *= worn.rgb;
          press = deeper(deeper(wheels(lat,along,1.55,0.,wide), wheels(lat,along,1.55,2.7,wide)), deeper(wheels(lat,along,-1.55,5.4,wide), wheels(lat,along,-1.55,3.*2.7,wide)));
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
          float split = (1. - smoothstep(.0, .022, abs(soft(vec2(lat, along) * .8 + soft(vec2(lat, along) * 2.4) * .5) - .5))) * (1. - smoothstep(8., 26., length(vViewPosition)));
          float dust = smoothstep(.6, .85, soft(vec2(along * .55 + lat * .35, lat * 2.2 - along * .5)) * .75 + crumb.a * .28) * .75;
          diffuseColor.rgb = mix(diffuseColor.rgb, mix(mix(vec3(.013, .017, .019), vec3(.15, .18, .195), max(milk, split * .8)), vec3(.62, .66, .7), dust), iceEdge);
          gloss = max(iceEdge * (1. - dust) * (1. - milk * .55), wet * .95);
          // 터널 안은 눈이 없는 아스팔트: 노란 중앙선 두 줄과 흰 길가선
          vec3 tar = vec3(.07, .068, .066) * (.55 + .8 * texture2D(uClumps, vec2(lat, along) * 1.9).a) * (1. - .28 * path);
          float chipped = smoothstep(.2, .45, crumb.a);
          float mid = (1. - smoothstep(.055, .075, abs(abs(lat) - .13))) * chipped;
          float edge = (1. - smoothstep(.065, .09, abs(abs(lat) - 3.45))) * chipped;
          tar = mix(tar, vec3(.6, .35, .03), mid * .8);
          tar = mix(tar, vec3(.5), edge * .75);
          tar *= 1. - .75 * wet;
          diffuseColor.rgb = mix(diffuseColor.rgb, tar, 1. - open);
        }
        float snowy = open * (1. - iceEdge) * (1. - bare);
        float verge = smoothstep(3.62, 4.38, abs(lat)) * (1.-indoor);
        float relief = 0., glaze = 0.;
        if (verge > 0.) {
          float powder;
          float hill = smoothstep(5.45,7.03,abs(lat)+vSurface.x*.96*(1.-smoothstep(6.7,7.95,abs(lat)))+min(0.,vSurface.x+2.));
          vec3 outside = crust(vGround, dot(normalize(vNormal), viewMatrix[1].xyz), vec2(hill,0.), relief, powder, glaze);
          vec4 soil = texture2D(uCrust, vec2(lat*.61,along*.16));
          vec2 at = vec2(along,abs(lat)) + sign(lat)*12.;
          vec4 chip = texture2D(uCrust, at*.28 + soil.rg*.07);
          vec4 breakage = texture2D(uCrust, vec2(along*.126, vGround.y*.14)+soil.rg*.026);
          float a = abs(lat);
          outside = mix(outside, vec3(.65,.725,.81), (1.-smoothstep(6.28,7.16,a))*(1.-powder)*(.12+.26*breakage.g));
          float fresh = mix(.66,vSurface.x,smoothstep(4.45,4.65,a));
          float blade = a + .095*(soil.r-.5) + .045*(chip.g-.5);
          float dirt = smoothstep(3.85,4.47,blade)*(1.-smoothstep(4.48,4.92,blade));
          float line = 1.-smoothstep(.012,.041,abs(blade-4.61));
          line += .57*(1.-smoothstep(.008,.031,abs(blade-4.73)));
          float chips = (chip.a-.23)*smoothstep(4.55,4.88,a)*(1.-smoothstep(5.4,6.,a))*fresh;
          float foot = smoothstep(5.37,6.13,a)*(1.-smoothstep(7.,7.84,a));
          float drift = breakage.r*.79+soil.r*.21;
          float flute = smoothstep(.39,.69,drift+breakage.g*.18-.09);
          float scuff = smoothstep(.36,.56,chip.r+soil.g*.41-.21);
          outside *= mix(vec3(1.),vec3(.5,.49,.48),dirt*(.5+.54*soil.g+.3*chip.g));
          outside *= (1.+min(0.,vSurface.y)*(1.-hill))*(1.+chips*.74-.26*line-foot*(.015+.17*flute+.05*scuff)+.13*(chip.g-.5)*(1.-hill));
          diffuseColor.rgb = mix(diffuseColor.rgb,outside,verge);
          relief = verge*(relief*mix(.32,1.,hill) + (1.-hill)*(.009*soil.g+.028*chips-.004*line+.009*chip.a) + foot*(.052*(flute-.5)+.011*(breakage.g-.5)+.013*(scuff-.5)+.007*(chip.a-.23)));
          snowy = mix(snowy,powder,verge);
        }`)
      .replace('#include <roughnessmap_fragment>', `float roughnessFactor = mix(worn.a, .94, shoulder);
        roughnessFactor = mix(roughnessFactor,.76+.18*snowy,verge);
        roughnessFactor = mix(roughnessFactor,.31,glaze);
        roughnessFactor = mix(roughnessFactor, .34, bare * .8);
        roughnessFactor = mix(roughnessFactor, mix(.8, .09, gloss), iceEdge);
        roughnessFactor = mix(roughnessFactor, mix(.5, .16, wet), 1. - open);`)
      .replace('#include <normal_fragment_maps>', `${THREE.ShaderChunk.normal_fragment_maps.replace(NORMAL_READ, `vec3 mapN = vec3(0., 0., 1.);
        vec2 rough_ = (texture2D(normalMap, vNormalMapUv).xy * 2. - 1.) * .42;
        mapN.xy = rough_ * open * (1. - bare * .6) + (crumb.xy * 2. - 1.) * mix(.2, .3, shoulder) * mix(.5, 1., open) + (chunk.xy * 2. - 1.) * shoulder * .4 * open;
        mapN.xy *= 1. - verge * (.48+.52*smoothstep(4.8,6.7,abs(lat)));
        mapN.xy -= press.zw * .012;`)}
        normal = perturbNormalArb(-vViewPosition, normal, slopeOf(relief), 1.);
        normal = facing(normalize(mix(normal, nonPerturbedNormal, iceEdge * .93)), nonPerturbedNormal, vViewPosition);`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += bounce(normal,snowy,glaze)*verge;
        float pool = .42 + .58 * pow(.5 + .5 * cos(along * ${((Math.PI * 2) / TUNNEL_LAMP_GAP).toFixed(5)}), 1.5);
        totalEmissiveRadiance += diffuseColor.rgb * vec3(1., .5, .13) * pool * 2.6 * indoor * smoothstep(-2., 6., deep);
        // 비스듬히 볼수록 밤하늘이 비쳐요
        totalEmissiveRadiance += vec3(.035, .062, .1) * pow(1. - saturate(dot(normal, normalize(vViewPosition))), 5.) * bare * .5 * open * (1. - iceEdge);`)
      // 매끈한 얼음에 비친 달은 한 점에 빛이 다 몰려 하얀 네모로 타요. 은은한 윤만 남겨요.
      .replace('#include <aomap_fragment>', '#include <aomap_fragment>\nreflectedLight.directSpecular /= 1. + 6. * reflectedLight.directSpecular;')
      .replace('#include <dithering_fragment>', '#include <dithering_fragment>\ngl_FragColor.a = 1. + gloss;');
  });
}

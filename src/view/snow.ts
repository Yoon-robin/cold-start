import * as THREE from 'three';
import { TUNNEL_LAMP_GAP } from '../sim/road.ts';
import { LAMP_WEAR } from './roadPaint.ts';
import { FAR_LIGHTS, type Shore } from './shore.ts';
import { RUT_REACH, RUT_ROWS, type Ruts } from './ruts.ts';
import { bakeClumps, bakeRock, bakeRoad, bakeRubble, bakeSnow, ROAD_SPAN } from './textures.ts';

// 물체 공간 쪽에도 같은 줄이 있어서, 앞의 선언까지 넣어야 실제로 쓰는 쪽이 바뀌어요.
const NORMAL_READ = 'vec3 mapN = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;';
if (!THREE.ShaderChunk.normal_fragment_maps.includes(NORMAL_READ)) throw new Error('three.js의 법선 셰이더가 바뀌었어요');

// 거친 눈의 셈(ROUGH)은 빛을 온 쪽으로만 되돌려서, 맞은편에서 보면 결마다 까매져 길이 물고기 비늘처럼 보여요. 진짜 눈은 알갱이 사이로 빛을 앞으로도 흘려보내요.
const SHINY = 'reflectedLight.directSpecular += irradiance * specularBRDF';
if (!THREE.ShaderChunk.lights_physical_pars_fragment.includes(SHINY)) throw new Error('three.js의 빛 셰이더가 바뀌었어요');
const SOAK = THREE.ShaderChunk.lights_physical_pars_fragment.replace(SHINY, /* glsl */ `
  float faced = dot(geometryNormal, directLight.direction), ahead = smoothstep(.1, .85, -dot(geometryViewDir, directLight.direction));
  reflectedLight.directDiffuse += directLight.color * material.diffuseColor * (RECIPROCAL_PI * .8 * ahead * (faced + sqrt(faced * faced + .09)) * .5);
  ${SHINY}`);

let rockTexture: THREE.Texture | undefined;
/** 받은 바위의 결과, 그것을 쓸지. 모든 눈 재질이 같이 봐서, 결을 받으면 셰이더를 다시 만들지 않고도 비탈의 바위가 한꺼번에 바뀌어요. */
const stone = { map: { value: new THREE.DataTexture(new Uint8Array(4).fill(128), 1, 1) as THREE.Texture }, has: { value: 0 } };
stone.map.value.needsUpdate = true;
export function layStone(map: THREE.Texture): void { stone.map.value = map; stone.has.value = 1; }
/** 셔터가 열린 동안 카메라가 나아간 거리(m) */
const travel = { value: 0 };
export function setTravel(distance: number): void { travel.value = distance; }
let crustTexture: THREE.Texture | undefined;
export const crustMap = () => crustTexture ??= bakeSnow(512);
/** 김과 눈보라와 연기의 결(0..1). 무늬를 무늬로 비틀면 덩이가 깃털처럼 갈라져요. 쓰는 셰이더는 uCrust에 crustMap()을 넣어요. lod는 그 자리 무늬의 굵기예요. */
export const WISP = /* glsl */ `
  uniform sampler2D uCrust;
  vec2 bendOf(vec2 q, float lod) { return (textureLod(uCrust, q, lod - 1.2).rg - .5) * .22; }
  float wisp(vec2 q, vec2 bend, vec2 off, float lod) { return textureLod(uCrust, q + bend + off, lod).r * .7 + textureLod(uCrust, q * 2.3 - bend + off, lod + 1.2).r * .3; }`;
let clumps: { value: THREE.Texture } | undefined, rubble: { value: THREE.Texture } | undefined;

// 눈 한 톨의 결정은 저마다 다른 쪽을 봐요. 빛과 눈이 맞는 결정만 반짝여요.
const COMMON = /* glsl */ `
  varying vec3 vGround; uniform sampler2D uClumps, uRubble; uniform float uTravel;
  vec3 hash3(vec2 p) { vec3 q = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973)); q += dot(q, q.yxz + 33.33); return fract((q.xxy + q.yzz) * q.zyx); }
  float soft(vec2 p) { vec2 i = floor(p), f = fract(p); f *= f * (3. - 2. * f); return mix(mix(hash3(i).x, hash3(i + vec2(1., 0.)).x, f.x), mix(hash3(i + vec2(0., 1.)).x, hash3(i + vec2(1.)).x, f.x), f.y); }
  float crystal(vec2 g, vec3 eye, float k, float limit, float fade) {
    vec3 h = hash3(floor(g) + k);
    float size = max(.28, length(fwidth(g)) * .7);
    float spark = pow(.5 + .5 * sin(dot(eye, h * 90. - 45.) + h.x * 6.28), 24.);
    return h.y*h.y*h.y*2.4*step(limit,h.z)*(1.-smoothstep(size*.4,size,length(fract(g)-.5)))*spark*fade;
  }
  float glint(vec2 at, vec3 eye, float far) {
    // 결정 하나는 눈과 .015 rad쯤 어긋나면 꺼져요. 그보다 멀리 나아가는 동안 셔터가 열려 있으면 그만큼 어두워져요. 안 그러면 달릴 때 하얀 줄이 길을 덮어요.
    return (crystal(at*120.,eye,0.,.975,(1. - smoothstep(1.5, 9.,far))) + crystal(at*46.,eye,71.,.991,(1. - smoothstep(1.5, 26.,far)))) / (1. + uTravel / (far * .015));
  }`;
const GLINT = /* glsl */ `
  // 전조등이 쏟아지는 눈은 화면에 담을 수 있는 것보다 수십 배 밝아요. 밝을수록 더 누르되 끝까지 밝아지게 둬야, 등이 만든 얼룩과 먼 길의 어스름이 남아요.
  vec3 flood = reflectedLight.directDiffuse;
  float held = pow(min(1., .25 * max(diffuseColor.g, .04) / max(flood.r, max(flood.g, 1e-5))), .42);
  #if NUM_SPOT_LIGHTS > 0
    // 빛만 누르고 결은 남겨요. 결까지 같이 눌리면 눈벽이 밋밋한 흰 종이가 돼요.
    vec3 toLamp = normalize(spotLights[0].position + vViewPosition);
    held *= mix(clamp(max(0., dot(normal, toLamp)) / max(.2, dot(nonPerturbedNormal, toLamp)), .3, 1.1), 1., held);
  #endif
  outgoingLight -= flood * (1. - held);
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
  // 눈은 속으로 빛이 번져서, 등을 살짝 돌린 마루도 까매지지 않아요. 안 그러면 눈둑과 눈덩이에 펜으로 그은 듯한 테두리가 생겨요.
  vec3 glow(vec3 n, float snow, vec3 at) {
    vec3 eye = normalize(at);
    return normalize(n + eye * max(0., .2 * snow - dot(n, eye)));
  }
  // 눈과 바위의 경계가 한 점 안에서 꺾이면 눈 가장자리가 톱니처럼 깨져요. 멀어서 한 점이 넓을수록 덜 꺾어요.
  vec2 slopeOf(float relief) {
    vec2 dh = vec2(dFdx(relief), dFdy(relief));
    float wide = length(fwidth(vGround));
    // 비스듬한 면에서는 화면의 가로세로가 땅에서 같은 쪽으로 겹쳐요. 그만큼 눕히지 않으면 작은 오차가 커져 방충망처럼 깨져요.
    float apart = length(cross(normalize(dFdx(vGround)), normalize(dFdy(vGround))));
    return dh * smoothstep(0., .9, apart) * min(1., mix(.7, .1, smoothstep(.008, .05, wide)) * wide / max(length(dh), 1e-6));
  }`;

/**
 * 거친 눈은 비스듬히 온 빛도 온 쪽으로 되돌려요. 운전자는 전조등 바로 위에서 길을 봐서, 이 셈이 없으면 길은 어둡고 먼 나무만 밝아요.
 */
const ROUGH: THREE.MeshPhysicalMaterialParameters = { diffuseRoughness: 1 };

function addSnow(material: THREE.MeshStandardMaterial, change: (shader: THREE.WebGLProgramParametersWithUniforms) => void): THREE.MeshStandardMaterial {
  clumps ??= { value: bakeClumps(512) };
  rubble ??= { value: bakeRubble(512) };
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uClumps = clumps!;
    shader.uniforms.uRubble = rubble!;
    shader.uniforms.uRock = { value: rockTexture ??= bakeRock(512) };
    shader.uniforms.uCrust = { value: crustMap() };
    shader.uniforms.uStone = stone.map;
    shader.uniforms.uHasStone = stone.has;
    shader.uniforms.uTravel = travel;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vGround;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGround = (modelMatrix * vec4(transformed, 1.)).xyz;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>\n${COMMON}\n${CRUST}\n${BUMP}`).replace('#include <opaque_fragment>', GLINT).replace('#include <lights_physical_pars_fragment>', SOAK);
    change(shader);
  };
  return material;
}

/** 비탈과 길 끝에서 같은 좌표로 눈과 바위를 이어야 이음매가 안 보여요. */
const CRUST = /* glsl */ `
  uniform sampler2D uCrust, uRock, uStone; uniform float uHasStone;
  // 두 메시가 겹치는 곳은 mask.x가 1이에요. y는 양수면 노출된 암반, -2면 얼음이에요. -9보다 작으면 사람이 밟아 다진 눈 계단이고, 두 수는 그 겉을 따라 잰 거리(m)예요.
  vec3 facet = vec3(0.);
  // 사람들이 겹쳐 밟은 신발 자국 0..1. 저마다 길 쪽으로 비스듬히 놓여요.
  float boots(vec2 at) {
    float deep = 0.;
    for (float i = 0.; i < 2.; i++) {
      vec2 g = at/vec2(.31,.37)+i*vec2(.5,.43), cell = floor(g);
      vec3 h = hash3(cell+i*57.);
      float a = (h.x-.5)*1.9, c = cos(a), s = sin(a);
      vec2 d = (g-cell-.5)*vec2(.31,.37); d = vec2(c*d.x-s*d.y,s*d.x+c*d.y)/vec2(.058,.14);
      deep = max(deep,(1.-smoothstep(.55,1.15,length(d)))*step(.22,h.y)*(.5+.5*h.z));
    }
    return deep;
  }
  vec3 crust(vec3 p, vec3 n, vec2 mask, out float relief, out float snowy, out float glaze) {
    vec2 q = p.xz, lay = mask, layX = dFdx(lay), layY = dFdy(lay);
    float trod = step(mask.y,-9.);
    mask *= 1.-trod;
    vec4 drift = texture2D(uCrust, q * .011);
    vec4 swell = texture2D(uCrust, mat2(.8,.6,-.6,.8)*q*.043);
    vec2 bed = vec2(q.x-.86*q.y, p.y-.12*q.x+.21*q.y);
    vec4 slab = texture2D(uRock, bed*vec2(.043,.079)+swell.rg*.036);
    vec2 crossBed = vec2(q.y+.82*q.x,p.y+.17*q.x+.08*q.y);
    vec4 chip = texture2D(uRock,crossBed*vec2(.083,.197)+swell.gr*.05);
    vec4 grit = texture2D(uCrust, (q+p.y*vec2(.41,-.59))*.65);
    vec4 run = texture2D(uCrust, vec2(q.x-.67*q.y,p.y*.084)*.62);
    vec4 grain = texture2D(uCrust, vec2(q.x-.57*q.y,p.y+.08*q.x)*1.63);
    vec4 fracture = texture2D(uRock, vec2(q.x+.43*q.y,p.y-.27*q.y)*vec2(.47,.81)+grit.rg*.018);
    // 투영 방향과 나란한 면에서는 절리가 줄무늬처럼 늘어나요.
    float up = n.y;
    float across = smoothstep(.12,.54,abs(dot(n,vec3(.86,-.107,1.))));
    float alongFace = smoothstep(.11,.57,abs(dot(n,vec3(-1.,.104,.82))));
    slab = mix(chip,slab,across);
    chip = mix(vec4(.5,.5,1.,.5),chip,across*alongFace);
    float footprint = length(fwidth(p));
    float span = max(footprint,length(vViewPosition)*.00125);
    float fine = (1.-smoothstep(.007,.034,span))*smoothstep(.09,.46,abs(dot(n,vec3(-.43,.27,1.))));
    float detail = 1.-smoothstep(.02,.056,span);
    vec2 tilt = (slab.rg-.5)*1.54+(chip.rg-.5)*.88*detail+(fracture.rg-.5)*.51*fine;
    float stoneGrain = (grain.g-.5)*across*(1.-smoothstep(.006,.028,span));
    // 틈은 군데군데 닫혀 있어요. 다 이어지면 판석을 붙인 벽처럼 보여요.
    float closed = smoothstep(.33,.5,grit.r*.35+swell.g*.65);
    float joint = mix(mix(.11,1.,closed),1.,slab.b)*(1.-.72*(1.-chip.b)*detail)*(1.-.34*(1.-fracture.b)*fine);
    float bare = .82-up+(drift.r-.5)*.83+(swell.r-.5)*.85
      -tilt.y*.46+(grit.g-.5)*.29+stoneGrain*.32;
    float shelf = smoothstep(.79,.985,slab.g)*detail;
    // 갈라진 틈에는 군데군데 눈이 끼어요. 다 끼면 그물을 씌운 것처럼 보여요.
    float edge = bare-.38*shelf*smoothstep(.22,.65,chip.a+.48*(grit.g-.5))-.42*(1.-joint)*(1.-smoothstep(.1,.5,bare))*smoothstep(.45,.59,grit.r*.6+swell.g*.4)+max(mask.y,0.)*2.-1.42*(1.-mask.x);
    float width = .069+.5*min(.32,fwidth(edge));
    float rock = smoothstep(-width,width,edge)*smoothstep(.15,.52,mask.x);
    snowy = 1.-rock;
    glaze = step(1.5,-mask.y);
    float lip = smoothstep(-.19,.0,edge)*(1.-smoothstep(.0,.11,edge))*smoothstep(.1,.53,mask.x);
    relief = (swell.r-.5)*.19 + (swell.g-.5)*.032 + (grit.r-.5)*.006 + mix(.0023*(grit.g-.5)*(1.-smoothstep(.025,.095,footprint)),.008*grit.g*detail,rock) - .014*lip;
    // 밟고 허문 눈은 앞면이 주먹만 한 덩어리로 부서졌고, 디딘 자리는 신발 자국으로 눌렸어요.
    float worn = 0.;
    if (trod > 0.) {
      float heap = mix(textureGrad(uClumps,lay*.37,layX*.37,layY*.37).a-.4,soft(lay*4.7)*.6-.3,.45), bit = textureGrad(uClumps,lay*1.3+.4,layX*1.3,layY*1.3).a-.4;
      float broken = smoothstep(.36,.66,soft(lay*1.15)*.55+soft(lay*.43+7.)*.45), flat_ = smoothstep(.55,.85,up);
      float boot = boots(lay+.05*vec2(soft(lay*7.),soft(lay*7.+31.)))*flat_*detail;
      relief += (.03+.12*broken*(1.-.6*flat_))*heap+.05*bit*(.3+.7*broken)*detail-.045*boot;
      worn = .34*boot+.24*flat_*(1.-broken)-.75*min(heap,.1)*broken-.4*min(bit,.1)*detail;
    }
    facet = mat3(viewMatrix)*vec3(mix(.64,.75,across)*tilt.x,tilt.y,mix(.77,-.66,across)*tilt.x)*rock*(.29+.71*detail);
    vec3 snow = vec3(.845,.89,.96)*(.97+.14*swell.r+.055*(grit.g-.5))*(1.-.28*lip)*(1.-worn);
    float stain = across*smoothstep(.55,.82,run.r+.43*(run.g-.5)+.26*(drift.g-.5));
    // 받은 바위의 결. 벽이 보는 쪽에서 입히고, 크기가 다른 두 겹을 섞어 되풀이를 감춰요.
    vec3 pick = vec3(.5); vec2 wall = abs(n.x)>abs(n.z) ? vec2(p.z,-p.y) : vec2(p.x,-p.y);
    vec2 wallX = abs(n.x)>abs(n.z) ? vec2(dFdx(p.z),-dFdx(p.y)) : vec2(dFdx(p.x),-dFdx(p.y)), wallY = abs(n.x)>abs(n.z) ? vec2(dFdy(p.z),-dFdy(p.y)) : vec2(dFdy(p.x),-dFdy(p.y));
    if (uHasStone*rock>0.) {
      // 켜가 비스듬히 눕게 돌려요.
      mat2 lie = mat2(.36,.93,-.93,.36);
      vec2 a = lie*wall, ax = lie*wallX, ay = lie*wallY, warp = swell.rg*.35;
      vec3 near_ = textureGrad(uStone,a*.37+warp,ax*.37,ay*.37).rgb, wide_ = textureGrad(uStone,a.yx*.093+.3,ax.yx*.093,ay.yx*.093).rgb;
      pick = vec3(near_.r*.66+wide_.r*.34, (near_.gb-.5)+.8*(wide_.bg-.5)*vec2(1.,1.));
      vec2 lean = pick.gb*lie;
      vec3 along = abs(n.x)>abs(n.z) ? vec3(0.,0.,1.) : vec3(1.,0.,0.);
      facet = mix(facet,mat3(viewMatrix)*(along*lean.x+vec3(0.,1.,0.)*lean.y)*1.7*rock,uHasStone);
      joint = mix(joint,1.,.75*uHasStone);
    }
    vec3 granite = mix(vec3(.174,.167,.158),vec3(.085,.054,.033),stain);
    float tone = .28+1.2*slab.a+.7*(drift.g-.5)+.62*(chip.a-.5)*detail+.91*(grit.g-.5)+1.16*(fracture.a-.5)*fine+2.42*stoneGrain;
    tone = mix(tone,.06+2.*pick.r+.5*(drift.g-.5)+.4*(grit.g-.5),uHasStone);
    granite *= clamp(tone,.16,1.91)*(.03+.97*joint)*(.4+1.17*mix(slab.g,.52,uHasStone))*(1.-.55*lip);
    // 눈은 바위에서 칼로 자른 듯 끝나지 않고, 얇은 가루눈으로 옅어져요.
    granite = mix(granite, vec3(.5,.545,.62), (.24+.6*smoothstep(.48,.62,grit.r*.5+grain.g*.5))*(1.-smoothstep(.0,.2,edge)));
    granite += vec3(.16,.145,.086)*smoothstep(.19,.37,stoneGrain+.22*(grit.g-.5))*fine;
    return mix(snow,granite,rock);
  }
  // 제설차가 비탈까지 던진 눈과 굴러 내린 덩어리가 부서져 쌓인 자리 0..1. 매끈한 비탈은 크림을 바른 것 같고, 전조등을 받으면 흰 종이가 돼요.
  float thrown(vec3 p, vec3 n) {
    vec2 q = p.xz + p.y * vec2(.37, .29);
    return (1. - smoothstep(.9, .985, n.y)) * smoothstep(.36, .66, soft(q * .31) * .6 + soft(q * 1.3 + 9.) * .4);
  }
  vec3 bounce(vec3 n, float frost, float water) {
    float sky = saturate(.38+.62*dot(n,viewMatrix[1].xyz));
    return vec3(.0044,.0048,.0053)*(sky*(1.-frost)+water*.58);
  }`;

export function createSlope(): THREE.MeshStandardMaterial {
  return addSnow(new THREE.MeshPhysicalMaterial({ ...ROUGH, map: crustMap(), vertexColors: true, roughness: 0.92, side: THREE.DoubleSide }), (shader) => {
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <map_fragment>', `
        float snowy, relief, glaze;
        diffuseColor.rgb *= crust(vGround, normalize(vNormal)*mat3(viewMatrix), vMapUv, relief, snowy, glaze);
        // 눈둑에서 떨어져 나온 덩어리는 uv의 x가 -1이에요. 겉이 눈둑과 똑같이 부서져 있어요.
        vec4 bits = texture2D(uRubble, (vGround.xz + vGround.y * vec2(.74, -.58)) * .83);
        float clod = smoothstep(.5, .9, -vMapUv.x);
        clod = max(clod, .6 * thrown(vGround, normalize(vNormal) * mat3(viewMatrix)) * snowy);
        relief += clod * .07 * bits.a;
        diffuseColor.rgb *= mix(1., .28 + 1.2 * bits.b, clod);`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += bounce(normal,snowy,glaze);`)
      .replace('#include <roughnessmap_fragment>', `float roughnessFactor = mix(.76+.18*snowy,.31,glaze);`)
      .replace('#include <normal_fragment_maps>', `
        normal = glow(perturbNormalArb(-vViewPosition, normalize(normal+facet), slopeOf(relief), 1.), snowy, vViewPosition);`);
  });
}

/** 받은 바위 모델(rocks.ts). 위를 보는 턱에는 눈이 두껍게 앉고, 가파른 면의 금과 켜에는 가루눈만 묻어요. */
export function createBoulder(photo: THREE.Texture, shapes: THREE.DataTexture, row: number): THREE.MeshStandardMaterial {
  const material = addSnow(new THREE.MeshPhysicalMaterial({ ...ROUGH, side: THREE.DoubleSide }), (shader) => {
    Object.assign(shader.uniforms, { uPhoto: { value: photo }, uShapes: { value: shapes } });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        uniform highp sampler2D uShapes; attribute float shape; varying vec2 vRock; flat varying mat3 vTurn;`)
      .replace('#include <beginnormal_vertex>', `
        int spot = int(position.y) * ${row} + int(position.x), line = int(shape) * 2;
        vec3 objectNormal = texelFetch(uShapes, ivec2(spot, line + 1), 0).xyz;
        vRock = (vec2(mod(shape, 3.), floor(shape / 3.)) + clamp(position.xy / ${(row - 1).toFixed(1)}, .002, .998)) / vec2(3., 5.);
        vTurn = transpose(inverse(mat3(instanceMatrix)));`)
      .replace('#include <defaultnormal_vertex>', 'vec3 upright = normalize(vTurn * objectNormal), transformedNormal = normalMatrix * upright;')
      // 쌓인 눈의 두께만큼 윗면을 밀어 올려요.
      .replace('#include <begin_vertex>', `vec3 transformed = texelFetch(uShapes, ivec2(spot, line), 0).xyz;
        transformed.y += .12 * smoothstep(.3, .8, upright.y) / length(instanceMatrix[1].xyz);`)
      .replace('modelMatrix * vec4(transformed, 1.)', 'modelMatrix * instanceMatrix * vec4(transformed, 1.)');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D uPhoto; varying vec2 vRock; flat varying mat3 vTurn;')
      .replace('#include <map_fragment>', `
        vec3 stone = texture2D(uPhoto, vRock).rgb, cut = normalize(vTurn * (texture2D(uPhoto, vRock + vec2(0., .4)).rgb * 2. - 1.));
        vec3 calm = normalize(vNormal) * mat3(viewMatrix);
        vec2 q = vGround.xz;
        vec4 swell = texture2D(uCrust, (q + vGround.y * vec2(.31, -.43)) * .19), grit = texture2D(uCrust, (q + vGround.y * vec2(.41, -.59)) * .83);
        float detail = 1. - smoothstep(.02, .06, length(fwidth(vGround)));
        float edge = mix(calm.y, cut.y, .5) - .56 + (swell.r - .5) * .7 + (grit.g - .5) * .3;
        float width = .05 + .5 * min(.3, fwidth(edge));
        float snowy = smoothstep(-width, width, edge), lip = smoothstep(-.02, .05, edge) * (1. - smoothstep(.05, .17, edge));
        float dust = smoothstep(.05, .75, cut.y + (grit.r - .5) * .9 + (swell.g - .5) * .5) * .55;
        stone = mix(pow(stone, vec3(2.2)) * (.78 + .5 * (swell.g - .5)), vec3(.5, .545, .62), dust * dust);
        vec3 snow = vec3(.845, .89, .96) * (.97 + .14 * swell.r + .055 * (grit.g - .5)) * (1. - .22 * lip);
        float relief = (swell.r - .5) * .1 + (grit.r - .5) * .02 * detail - .012 * lip;
        diffuseColor.rgb *= mix(stone, snow, snowy);`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += bounce(normal, snowy, 0.);')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = .76 + .18 * snowy;')
      .replace('#include <normal_fragment_maps>', `
        vec3 drifted = glow(perturbNormalArb(-vViewPosition, normalize(vNormal), slopeOf(relief), 1.), 1., vViewPosition);
        normal = normalize(mix(glow(mat3(viewMatrix) * cut, .35, vViewPosition), drifted, snowy));`);
  });
  // 눈 재질은 모두 addSnow를 거쳐서, 이름을 주지 않으면 설정이 같은 다른 재질의 셰이더를 물려받아요.
  material.customProgramCacheKey = () => 'boulder';
  return material;
}

/** 언 호수. 바람이 쓸고 간 검은 얼음 사이에 눈이 얇게 깔렸고, 얼음에는 건너편 불빛이 길게 비쳐요. */
export function createIce(lights: Shore['lights']): THREE.MeshStandardMaterial {
  return addSnow(new THREE.MeshPhysicalMaterial({ ...ROUGH, roughness: 0.9, specularIntensity: 0.22 }), (shader) => {
    Object.assign(shader.uniforms, lights);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform vec3 uFar[${FAR_LIGHTS}], uFarTint[${FAR_LIGHTS}];`)
      .replace('#include <map_fragment>', `
        vec2 q = vGround.xz;
        vec4 wide = texture2D(uCrust, q * .0071), strip = texture2D(uCrust, mat2(.94, .34, -.34, .94) * q * vec2(.017, .052)), fine = texture2D(uCrust, q * .21);
        float snowy = smoothstep(.46, .59, wide.r * .46 + strip.r * .4 + fine.g * .14);
        // 얼음이 갈라진 금. 멀리서는 화소보다 가늘어서 지워요.
        vec4 slab = texture2D(uRock, q * .023);
        float crack = (1. - smoothstep(.0, .5, slab.b)) * (1. - smoothstep(.02, .3, length(fwidth(q))));
        diffuseColor.rgb = mix(mix(vec3(.016, .024, .032) * (.6 + .9 * fine.r), vec3(.34, .39, .44), crack * .6), vec3(.80, .85, .93) * (.88 + .22 * strip.g), snowy);
        float relief = snowy * (.05 + .03 * fine.g);`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(.2, .92, snowy);')
      .replace('#include <normal_fragment_maps>', 'normal = glow(perturbNormalArb(-vViewPosition, normalize(normal), slopeOf(relief), 1.), snowy, vViewPosition);')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        vec3 ray = normalize(-vViewPosition) * mat3(viewMatrix), up = vec3(ray.x, abs(ray.y), ray.z);
        float graze = pow(1. - up.y, 4.) * (1. - .82 * snowy);
        // 매끈한 얼음은 비스듬히 볼수록 지평선의 하늘을 비춰요.
        totalEmissiveRadiance += fogColor * graze * .85;
        for (int i = 0; i < ${FAR_LIGHTS}; i++) {
          vec3 to = uFar[i] - vGround; float gap = length(to.xz);
          float aside = (up.x * to.z - up.z * to.x) / gap, rise = up.y - to.y / gap;
          totalEmissiveRadiance += uFarTint[i] * graze * step(0., dot(up.xz, to.xz)) * (exp(-aside * aside * 9000.) * exp(-abs(rise) * 13.) * (2.4 + 2. * fine.r) + .2 * exp(-aside * aside * 500.) * exp(-abs(rise) * 9.));
        }`);
  });
}

/** 다져진 눈길. surface.xy는 차도에서 빙판과 터널 깊이, 눈둑에서 부서진 정도와 그늘, 비탈에서는 눈이 쌓인 경계와 그늘이에요. 경계가 -2보다 작으면 바위 없이 눈만 덮여요. z는 길이 방향 거리예요. */
export function createSurface(ruts: Ruts): THREE.MeshStandardMaterial {
  const { map, normalMap } = bakeRoad(1024);
  return addSnow(new THREE.MeshPhysicalMaterial({ ...ROUGH, map, normalMap, roughness: 1 }), (shader) => {
    shader.uniforms.uRuts = { value: ruts.texture };
    shader.uniforms.uRutEnds = ruts.ends;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 surface; varying vec3 vSurface;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSurface = surface;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vSurface;
        ${LAMP_WEAR}
        float steep(float a, float b, float v) { float t = clamp((v - a) / (b - a), 0., 1.); return 6. * t * (1. - t) / (b - a); }
        // 앞서 지나간 차 한 대의 바퀴 자국: x는 눌린 정도, y는 홈의 높이, zw는 그 높이가 옆과 길이 방향으로 바뀌는 빠르기(1/m).
        // 기울기를 화면의 이웃한 점에서 구하면 점 넷씩 묶여 점선으로 보여서 식에서 바로 구해요. 한 점보다 가는 무늬는 고르게 펴요.
        vec4 track(float off, float along, vec2 wide) {
          float x = off / .1, a = abs(x), side = sign(x);
          float inside = (1. - smoothstep(.88, 1.08, a)) * (1. - smoothstep(.009,.032,wide.x));
          if (a > 1.1) return vec4(0.);
          float turn = along * 88. + a * 5., block = sin(turn) * .5 + .5, rib = abs(a - .42);
          float sharp = 1. - smoothstep(.4, 1.4, wide.y * 88. + wide.x * 50.), fine = 1. - smoothstep(.08, .24, wide.x / .1);
          float lug = mix(.5, smoothstep(.25, .6, block), sharp), groove = mix(.82, smoothstep(.04, .14, rib), fine);
          float rise = steep(.25, .6, block) * .5 * cos(turn) * sharp;
          float across = (rise * 5. * groove + lug * steep(.04, .14, rib) * sign(a - .42) * fine) * inside - steep(.88, 1.08, a) * (lug * groove - 1.) * fine;
          return vec4(inside, inside * (lug * groove - 1.), across * side / .1, inside * rise * 88. * groove);
        }
        // 방금 지나간 바퀴 하나의 자국을 보태요. x는 눌린 정도, y는 옆에 밀려 쌓인 눈, z는 높이가 옆으로 바뀌는 빠르기(1/m).
        uniform sampler2D uRuts; uniform vec2 uRutEnds;
        void stamp(float row, float lat, float along, float rough, float crumble, float blur, inout vec3 print) {
          vec4 rut = texture2D(uRuts, vec2(along / ${RUT_REACH.toFixed(1)}, (row + .5) / ${RUT_ROWS.toFixed(1)}));
          float off = lat - rut.x, side = off < 0. ? -1. : 1., a = abs(off) - rut.y + rough;
          float push = clamp(side * rut.w, 0., 1.), wide = .05 + .09 * crumble + .16 * push, high = (.002 + .016 * crumble) * (1. + 2. * push);
          float inside = (1. - smoothstep(-blur, blur, a)) * rut.z;
          float heap = smoothstep(-blur, .35 * wide, a) * (1. - smoothstep(.35 * wide, wide + blur, a)) * rut.z;
          float slope = side * rut.z * ((.009 + .012 * crumble) * steep(-.05 - blur, .02 + blur, a) + high * (steep(-blur, .35 * wide, a) - steep(.35 * wide, wide + blur, a)));
          print = vec3(max(print.x, inside), max(print.y, heap * crumble * (.4 + .6 * push)), abs(slope) > abs(print.z) ? slope : print.z);
        }
        vec3 hash3(vec2 p);
        vec3 traffic(float s, float lane) {
          vec2 p = vec2(floor(s),lane);
          return mix(hash3(p),hash3(p+vec2(1.,0.)),smoothstep(0.,1.,fract(s)));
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
          if (indoor > 0.) {
            // 터널 어귀에는 바퀴가 끌고 온 눈이 얼룩져 있고, 더 들어가면 녹은 물만 남아요.
            float drag = soft(vec2(lat * 1.9, along * .24)) * .6 + soft(vec2(lat * 5., along * 1.1) + 9.) * .25 + path * .16;
            float strewn = smoothstep(-.12, .24, drag + .5 * exp(-deep / 2.) - .4 - deep * .018);
            // 물기는 어귀에서 몇십 미터 안에 말라요. 가장자리는 또렷하지 않고 서서히 말라요.
            float damp = soft(vec2(lat * .8 + 30., along * .13)) * .55 + path * .55 + (chunk.a - .4) * .1;
            wet = indoor * (1. - strewn) * smoothstep(-.2, .4, damp - .46 - deep * .011);
            open = 1. - indoor * (1. - strewn * .55);
          }
          // 한 차의 양쪽 바퀴는 함께 움직이되 닳은 폭과 바닥이 드러나는 시점은 달라요.
          float lane = lat < 0. ? -1. : 1.;
          vec3 flow = traffic(along*.057, lane*19.);
          vec3 pass = traffic(along*.093, lane*37.);
          float center = lane*1.56 + (flow.x-.5)*.63 + (pass.y-.5)*.23;
          float wheel = lat < center ? -1. : 1.;
          vec3 tire = traffic(along*.069+flow.y,lane*13.+wheel);
          float off = lat-center-wheel*.72;
          float fine = 1.-smoothstep(.06,.5,length(wide));
          float detail = 1.-smoothstep(17.,40.,length(vViewPosition));
          vec4 pile = texture2D(uClumps,vec2(lat*.31,along*.24));
          vec3 grit = texture2D(map,vec2(lat*.37,along*.041)).rgb-.49;
          vec3 streak = texture2D(map,vec2((lat-center)*.63,along*.025)).rgb-.49;
          streak *= smoothstep(0.,.22,abs(lat));
          vec4 wind = texture2D(uCrust,vec2(lat*.054,along*.19-lat*.105+grit.r*.04));
          float drift = smoothstep(.53,.77,wind.r+.38*(wind.g-.5)+.11*(chunk.a-.4))*(.34+.66*detail);
          float dirt = .24*grit.r+.19*streak.r+detail*(dot(grit.gb,vec2(.14,.06))+dot(streak.gb,vec2(.11,.07))+.17*(chunk.a-.4)+.12*(crumb.a-.4));
          float wear = flow.z*.54+tire.x*.46;
          // 다져진 눈은 바퀴를 따라 매끈하게 닳지 않고 한 뼘씩 덩어리로 뜯겨 나가요. 길 쪽으로만 늘어난 결로는 붓으로 그은 띠처럼 보여요.
          float torn = (soft(vec2(lat*2.4+7.,along*1.7))-.5)*.8+((soft(vec2(lat*6.3,along*4.7)+3.)-.5)*.6+(crumb.a-.4)*.55)*detail;
          // 자국은 어디서나 이어지지 않아요. 바퀴마다 몇 미터씩 새 눈에 덮이고, 몇십 미터에 한 번은 통째로 묻혀요. 끊기지 않으면 길을 자로 그은 것 같아요.
          float bury = smoothstep(.42,.66,soft(vec2(along*.045,lane*9.+40.))*.5+soft(vec2(along*.31,wheel*5.+lane*11.))*(.2+.16*detail)+wind.r*.22);
          // 하룻밤에 지나간 여러 대는 저마다 조금씩 다른 데를 밟아요. 옅은 줄이 겹쳐서 길을 따라 뻗은 결이 돼요.
          float trail = min(.2,wide.x+wide.y*.05), passed = 0.;
          if (indoor < 1.) for (float i = 0.; i < 4.; i++) {
            vec3 went = traffic(along*(.021+.006*i)+i*7.3,lane*(5.+i*3.)+i);
            passed += (1.-smoothstep(.03,.12+.1*went.z+trail,abs(abs(lat-lane*1.56-(went.x-.5)*1.7)-.72)+dirt*.2+torn*.16))*went.y*(.3+went.y);
          }
          passed *= smoothstep(0.,.3,abs(lat));
          // 바퀴가 끌고 간 가는 결은 차를 따라 옆으로 흐르고 바퀴가 지난 데에만 또렷해요. 길을 다 덮으면 부챗살처럼 한 점으로 모여 보여요.
          float swept = lat+(soft(vec2(along*.021,60.))-.5)*1.5+(soft(vec2(along*.09,80.))-.5)*.4;
          float comb = texture2D(map,vec2(swept*.41,along*.019)).g+texture2D(map,vec2(swept*1.13+.3,along*.043)).b*.6-1.152;
          comb *= (.16+1.3*min(1.,passed))*(.4+1.2*soft(vec2(swept*.7,along*.09)));
          float trod = 1.-smoothstep(2.2,3.3,abs(lat)+dirt*.8);
          float bound = (1.-smoothstep(.51,.71,abs(off)))*smoothstep(0.,.18,abs(lat));
          float rim = abs(off)-.135-.23*tire.y-.16*wear+dirt*.5+torn*.34+drift*.22;
          float blur = .03+min(.25,wide.x+wide.y*.06);
          float rut = bound*(1.-smoothstep(-blur,.05+blur,rim));
          float ridge = bound*smoothstep(-.05-blur,.05,rim)*(1.-smoothstep(.05,.24+blur,rim));
          float slip = center+lane*(pass.x-.6)*1.18;
          float trace = abs(lat-slip)-.72;
          float fade = smoothstep(0.,.17,abs(lat))*detail;
          press = track(trace,along,vec2(fwidth(trace),wide.y))*open*fade;
          press.z *= sign(lat-slip);
          float cut = (1.-smoothstep(.074,.136+blur,abs(trace)+dirt*.24))*(.16+.8*pass.z)*(1.-bury*.8)*fade;
          vec3 brake = traffic(along*.074,51.);
          float crossRut = abs(lat-(brake.x-.5)*1.71);
          cut = max(cut,detail*smoothstep(.52,.87,brake.z)*(1.-smoothstep(.07,.15+blur,crossRut+grit.r*.11))*.83);
          float pack = max(rut*(1.-bury*.75),cut)*(1.-drift*.75)*(1.-.75*smoothstep(.1,.34,torn-.35*wear));
          // 아스팔트는 많이 닳은 데의 가운데만 드러나고, 끝이 결을 따라 갉아먹힌 듯 끊겨요.
          bare = (1.-smoothstep(-blur,blur*1.6,rim+.55-.64*wear+dirt*.5-comb*.7+drift*.41))*rut*open*.8*(1.-bury);
          vec3 snow = vec3(.79,.84,.91)*(.95+dirt*.42+.19*(wind.g-.5)*detail);
          snow *= 1.-trod*(1.-drift*.8)*clamp(.08+.17*passed-comb*.75,0.,.5);
          // 차선마다 고른 밝기가 가운데에서 맞닿으면, 길을 건너는 자국이 반으로 잘려 보여요.
          vec3 slush = (vec3(.47,.475,.48)+comb*.35)*(.63+.72*mix(mix(brake.y,flow.y,smoothstep(0.,.18,abs(lat))),tire.z,bound)+dirt*1.24);
          vec3 asphalt = vec3(.1,.098,.096)*(.8+crumb.a*.6)+vec3(.2)*smoothstep(-.04,.2,dirt+streak.g*.18+comb*.5);
          worn = vec4(mix(snow,slush,pack),.93-.39*pack);
          float crown = (1.-smoothstep(.05,.43,abs(lat)+grit.r*.21))*(1.-pack)*smoothstep(.19,.64,wind.r+grit.r*.6);
          float heap = max(ridge*(1.-cut),crown*.92)*detail;
          float chips = smoothstep(.37,.68,pile.a+.45*(crumb.a-.4));
          worn.rgb *= 1.-heap*(.39-.68*chips-dirt*.92+.24*(.5-wind.g))-press.x*.21+press.y*.18;
          worn.rgb = mix(worn.rgb,snow,heap*chips*.8);
          diffuseColor.rgb *= mix(worn.rgb,asphalt,bare);
          // 3.5 cm 깊이의 홈과 그 옆에 밀린 눈의 기울기를 같은 경계에서 구해요.
          float slope = .028*steep(-blur,.05+blur,rim)+.022*(steep(-.05-blur,.05,rim)-steep(.05,.24+blur,rim));
          press.zw *= .002*fine;
          press.zw += open*fine*detail*(1.-shoulder)*(vec2(sign(off)*slope*bound,0.)-(pile.xy*2.-1.)*(.08*(1.-bare)+heap*.78)-.24*(chunk.xy*2.-1.)*heap);
          if (vSurface.x > 0.) {
            // 빙판은 바퀴가 다져 녹인 자리부터 혀처럼 길게 얼고, 사이사이에 다져진 눈이 섬처럼 남아요.
            float melt = path * .34 + soft(vec2(lat * .85 + 9., along * .2)) * .62 + (soft(vec2(lat * 2.8, along * .75)) - .5) * .34 + (crumb.a - .4) * .2 + (chunk.a - .4) * .26 + (wind.g - .5) * .3;
            iceEdge = smoothstep(-.13, .15, vSurface.x * 1.42 - 1.16 + melt * min(1., vSurface.x * 6.)) * smoothstep(-.1, .2, 3.75 - abs(lat) + (soft(vec2(along * .5, sign(lat) * 5.)) - .5) * 1.3);
            // 밤의 얼음은 까매요. 전조등 빛이 앞으로 튕겨 나가서, 뿌옇게 언 곳과 금, 바람에 쓸린 눈가루만 희게 보여요.
            float milk = smoothstep(.42, .8, soft(vec2(lat * .7, along * .33) + 50.) * .7 + soft(vec2(lat * 3.1, along * 1.7)) * .3) * .6;
            float split = (1. - smoothstep(.0, .022, abs(soft(vec2(lat, along) * .8 + soft(vec2(lat, along) * 2.4) * .5) - .5))) * (1. - smoothstep(8., 26., length(vViewPosition)));
            float dust = smoothstep(.41, .84, soft(vec2(along * .31 + lat * .35, lat * 2.9 - along * .42)) * .42 + wind.r * .34 + crumb.a * .2 + chunk.a * .12) * .62;
            diffuseColor.rgb = mix(diffuseColor.rgb, mix(mix(vec3(.013, .017, .019), vec3(.15, .18, .195), max(milk, split * .8)), vec3(.62, .66, .7), dust), iceEdge);
            gloss = iceEdge * (1. - dust) * (1. - milk * .55);
          }
          gloss = max(gloss,wet*wet*.7);
          // 드러난 아스팔트에는 녹은 물이 군데군데 고여 가로등과 앞차의 등이 길게 비쳐요.
          gloss = max(gloss, bare * open * smoothstep(.34, .6, wind.g * .5 + pile.a * .5 + grit.g * .5) * .62);
          // 터널 안은 눈이 없는 아스팔트: 노란 중앙선 두 줄과 흰 길가선
          // 골재는 1 cm도 안 돼서, 요철 대신 가는 얼룩으로만 보여요. 눈덩이의 요철을 그대로 두면 조약돌 길이 돼요.
          vec3 tar = vec3(.07, .068, .066) * (.62 + .4 * texture2D(uClumps, vec2(lat, along) * 6.1).a + .5 * texture2D(uClumps, vec2(lat, along) * .47).a) * (1. - .1 * path);
          // 바퀴에 묻어 온 소금기가 마르면 바퀴가 덜 지나는 데부터 허옇게 남아요.
          tar = mix(tar, vec3(.16, .155, .145), smoothstep(.3, .8, soft(vec2(lat * 1.3, along * .05)) + (crumb.a - .4) * .2) * (1. - .55 * path) * .6);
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
        float relief = 0., glaze = 0., heaped = 0.;
        vec2 tumble = vec2(0.);
        if (verge > 0.) {
          float powder;
          float hill = smoothstep(5.45,7.03,abs(lat)+vSurface.x*.96*(1.-smoothstep(6.7,7.95,abs(lat)))+min(0.,vSurface.x+2.));
          vec3 lie = normalize(vNormal)*mat3(viewMatrix), outside = crust(vGround, lie, vec2(hill*smoothstep(5.5,5.91,abs(lat)),0.), relief, powder, glaze);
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
          // 제설 날이 그은 줄은 무너지고 덮여서 군데군데만 남아요.
          line *= smoothstep(.4,.62,breakage.r*.7+chip.g*.3);
          float chips = (chip.a-.23)*smoothstep(4.55,4.88,a)*(1.-smoothstep(5.4,6.,a))*fresh;
          float foot = smoothstep(5.37,6.13,a)*(1.-smoothstep(7.,7.84,a));
          float drift = breakage.r*.79+soil.r*.21;
          float flute = smoothstep(.39,.69,drift+breakage.g*.18-.09);
          float scuff = smoothstep(.36,.56,chip.r+soil.g*.41-.21);
          outside *= mix(vec3(1.),vec3(.5,.49,.48),dirt*(.5+.54*soil.g+.3*chip.g));
          outside *= (1.+min(0.,vSurface.y)*(1.-hill))*(1.+chips*.74-.26*line-foot*(.015+.17*flute+.05*scuff)+.13*(chip.g-.5)*(1.-hill));
          // 밀어 쌓은 눈은 주먹만 한 것부터 머리만 한 것까지 모난 덩어리로 부서져 있고, 군데군데만 새 눈이 덮어 매끈해요.
          heaped = smoothstep(4.28,4.72,a+.5*(chip.g-.5))*(1.-smoothstep(5.75,6.75,a+1.1*(breakage.g-.5)+.5*(soil.r-.5)))*(.45+.55*smoothstep(.2,.7,fresh+.9*(breakage.r-.5)));
          // 비탈에서 굴러 내려온 부스러기는 발치에 군데군데 모여요.
          heaped = max(heaped,.55*smoothstep(.5,.68,breakage.r*.7+soil.g*.3)*smoothstep(5.6,6.2,a)*(1.-smoothstep(7.2,9.2,a)));
          heaped = max(heaped,.6*thrown(vGround,lie)*hill*powder);
          // 비탈에서는 위로 오른 만큼도 더해요. 옆으로 잰 거리만 쓰면 덩어리가 물결처럼 늘어나요.
          vec2 on = vec2(a*1.16+vGround.y*.8,along);
          vec4 blocks = texture2D(uRubble,on*.19+soil.rg*.02), bits = texture2D(uRubble,on.yx*.61+.37);
          tumble = ((blocks.xy*2.-1.)*.8+(bits.yx*2.-1.)*.6)*heaped;
          outside *= mix(1.,(.2+1.02*blocks.b)*(.36+.83*bits.b)*(.88+.34*blocks.a),heaped);
          diffuseColor.rgb = mix(diffuseColor.rgb,outside,verge);
          relief = verge*(relief*mix(.32,1.,hill) + (1.-hill)*(.009*soil.g+.028*chips-.004*line+.009*chip.a) + foot*(.052*(flute-.5)+.011*(breakage.g-.5)+.013*(scuff-.5)+.007*(chip.a-.23)));
          snowy = mix(snowy,powder,verge);
        }
        vec3 print = vec3(0.);
        // 바퀴가 밀어 올린 턱은 군데군데 부서져요. 끊김 없이 이어지면 밧줄을 깐 것처럼 보여요.
        float rough = (crumb.a - .4) * .05 + (chunk.a - .4) * .03, crumble = smoothstep(.38, .8, soft(vec2(along * 1.9, lat * 2.6)) * .7 + chunk.a * .5), blur_ = .018 + wide.x * .7 + wide.y * .03;
        if (along < uRutEnds.x && along > uRutEnds.x - ${RUT_REACH.toFixed(1)}) {
          for (int i = 0; i < 4; i++) stamp(float(i), lat, along, rough, crumble, blur_, print);
          print *= smoothstep(uRutEnds.x - ${RUT_REACH.toFixed(1)}, uRutEnds.x - ${(RUT_REACH - 30).toFixed(1)}, along);
        }
        if (along < uRutEnds.y && along > uRutEnds.y - ${RUT_REACH.toFixed(1)}) {
          vec3 other = vec3(0.);
          for (int i = 4; i < 6; i++) stamp(float(i), lat, along, rough, crumble, blur_, other);
          print = mix(print, other, step(print.x + print.y, other.x + other.y) * smoothstep(uRutEnds.y - ${RUT_REACH.toFixed(1)}, uRutEnds.y - ${(RUT_REACH - 30).toFixed(1)}, along));
        }
        print *= open * (1. - .85 * iceEdge) * (1. - .7 * bare);
        // 바퀴의 블록이 찍힌 무늬. 한 점보다 가늘어지면 고르게 펴요.
        float lug = along * 88. + abs(fract(lat * 5.) - .5) * 9., lugs = print.x * (1. - smoothstep(.4, 1.4, wide.y * 88. + wide.x * 50.));
        diffuseColor.rgb *= 1. - print.x * .3 + lugs * .12 * sin(lug);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.74, .79, .86) * (.76 + .5 * chunk.a), print.y * (.45 + .55 * smoothstep(.3, .6, chunk.a + (crumb.a - .4) * .5)));
        snowy = max(snowy, print.y * open);
        press.zw += vec2(print.z, 0.) - (chunk.xy * 2. - 1.) * print.y * .3 + vec2(0., lugs * .22 * cos(lug));`)
      .replace('#include <roughnessmap_fragment>', `float roughnessFactor = mix(worn.a, .94, shoulder);
        roughnessFactor = mix(roughnessFactor,.76+.18*snowy,verge);
        roughnessFactor = mix(roughnessFactor,.31,glaze);
        roughnessFactor = mix(roughnessFactor, .34, bare * .8);
        roughnessFactor = mix(roughnessFactor, mix(.8, .09, gloss), iceEdge);
        roughnessFactor = mix(roughnessFactor, mix(.5, .16, wet), 1. - open);`)
      .replace('#include <normal_fragment_maps>', `${THREE.ShaderChunk.normal_fragment_maps.replace(NORMAL_READ, `vec3 mapN = vec3(0., 0., 1.);
        vec2 rough_ = (texture2D(normalMap, vNormalMapUv).xy * 2. - 1.) * mix(.28,.42,shoulder);
        mapN.xy = rough_ * open * (1. - bare * .6) + (crumb.xy * 2. - 1.) * mix(.2, .3, shoulder) * mix(.07, 1., open) + (chunk.xy * 2. - 1.) * shoulder * .4 * open;
        mapN.xy *= 1. - verge * (.48+.52*smoothstep(4.8,6.7,abs(lat)));
        mapN.xy += tumble * verge - press.zw;`)}
        if (abs(lat) > 5.5) normal = normalize(normal+facet);
        normal = perturbNormalArb(-vViewPosition, normal, slopeOf(relief), 1.);
        normal = facing(normalize(mix(normal, nonPerturbedNormal, iceEdge * .93)), nonPerturbedNormal, vViewPosition);
        normal = glow(normal, smoothstep(4., 4.5, abs(lat)) * snowy, vViewPosition);`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += bounce(normal,snowy,glaze)*verge;
        float pool = (.42 + .58 * pow(.5 + .5 * cos(along * ${((Math.PI * 2) / TUNNEL_LAMP_GAP).toFixed(5)}), 1.5)) * lampPool(along / ${TUNNEL_LAMP_GAP.toFixed(1)}, smoothstep(-3., 3., lat));
        totalEmissiveRadiance += diffuseColor.rgb * vec3(1., .45, .08) * pool * 3.2 * indoor * smoothstep(-2., 6., deep);
        // 비스듬히 볼수록 밤하늘이 비쳐요
        totalEmissiveRadiance += vec3(.024, .027, .031) * pow(1. - saturate(dot(normal, normalize(vViewPosition))), 5.) * bare * .26 * open * (1. - iceEdge);`)
      // 매끈한 얼음에 비친 달은 한 점에 빛이 다 몰려 하얀 네모로 타요. 은은한 윤만 남겨요.
      .replace('#include <aomap_fragment>', '#include <aomap_fragment>\nreflectedLight.directSpecular /= 1. + 6. * reflectedLight.directSpecular;')
      .replace('#include <dithering_fragment>', '#include <dithering_fragment>\ngl_FragColor.a = 1. + gloss;');
  });
}

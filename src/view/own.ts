import * as THREE from 'three';
import { CAR } from '../sim/car.ts';
import { PAINTS } from '../net/paints.ts';
import { bendOf, crackOf, INTACT, isLost, type Damage, type Part } from '../sim/damage.ts';
import type { Drive } from '../sim/drive.ts';
import { clamp, hash, lerp, smoothstep } from '../sim/random.ts';
import { crush, darken } from './crush.ts';
import { Litter } from './litter.ts';
import type { Surround } from './surround.ts';
import { livery, buildBerm, buildDriver, buildHeadlamps, buildShade, buildOwnShell, buildPlates, buildTails, buildWheel, HALF_TRACK, MOST_ROLL, MY_NUMBER, poseWheel, repaint, SUNK } from './rally.ts';
import { cast } from './shadows.ts';

/** 가로등이 먼 곳에서 둘레의 빛이 남는 정도 */
const DUSK = 0.22;
const TAIL = new THREE.Color(1.9, 0.05, 0.03), HEADLAMP = new THREE.Color(5, 4.4, 3.4);

// 반사되는 나뭇가지를 매 화소마다 계산하지 않도록 잡음의 옆 채널에 그려 둬요.
function createGrain(): THREE.DataTexture {
  const data = new Uint8Array(256 * 256 * 2).fill(255);
  for (let i = 0; i < data.length; i += 2) data[i] = hash(i, 7, 19) * 256;
  for (let i = 0; i < 29; i++) {
    const x = Math.floor(hash(i, 1, 7) * 256), h = Math.floor(45 + 151 * hash(i, 2, 9));
    for (let y = 0; y < h; y++) {
      const d = h - y, w = .48 + d * .089 * (.29 + .57 * (d % 19) / 19 + .55 * hash(i, y, 3));
      for (let j = -Math.floor(w); j <= w; j++) data[(y * 256 + ((x + j) & 255)) * 2 + 1] = 28;
    }
  }
  const texture = new THREE.DataTexture(data, 256, 256, THREE.RGFormat);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

// 반사 방향은 세계 기준으로 두고, 길가의 실제 전등만 카메라 좌표에서 더해요.
const REFLECTION = /* glsl */ `
  vec2 border = min(vPanel, 1. - vPanel);
  float margin = min(border.x, border.y);
  outgoingLight += air * diffuseColor.rgb * (.06 + .045 * dot(normal, viewMatrix[1].xyz));
  if (vGloss < 0.) {
    // 선 면에도 붙어요. 높이를 빼고 읽으면 위아래로 늘어난 줄이 돼요.
    vec2 at = vec2(vBody.x + vBody.z, vBody.y * 1.3 + vBody.x * .4);
    float grainy = texture2D(grain, at * .8).r;
    float clump = mix(texture2D(grain, at * .047).r, texture2D(grain, at * .13).r, .5);
    float melt = smoothstep(.063, .15, margin + .24 * (clump - .53) + .16 * (grainy - .5));
    if (melt < .06) discard;
    outgoingLight *= (.49 + .51 * melt) * (.65 + .47 * grainy + .23 * clump) * mix(.3, 1., smoothstep(.16, .6, vBody.y));
  }
  // 눌린 자리는 칠이 일어나고, 난간에 쓸린 옆면에는 앞뒤로 긴 줄이 남아요. 드러난 바탕은 어두운 잿빛이라 덜 비쳐요.
  float bare = 0.;
  if (vGloss > .3 && vGloss < 1.2) {
    float flake = mix(texture2D(grain, vBody.zy * vec2(.9, 1.7) + vBody.x * .6).r, texture2D(grain, vBody.zy * .23 + vBody.x * .2).r, .45);
    bare = smoothstep(.56, .64, flake * .5 + vWorn * .42) * step(.03, vWorn);
    float side = vBody.x < 0. ? rub.x : rub.y;
    if (side > 0. && abs(vBody.x) > .7) {
      float band = smoothstep(.3, .44, vBody.y) * (1. - smoothstep(.7, .8, vBody.y));
      float scrape = mix(texture2D(grain, vec2(vBody.z * .008, vBody.y * .38)).r, texture2D(grain, vec2(vBody.z * .021, vBody.y * .9)).r, .4);
      bare = max(bare, band * smoothstep(.78 - .4 * side, .86 - .4 * side, scrape));
    }
    outgoingLight = mix(outgoingLight, outgoingLight / max(diffuseColor.rgb, vec3(.04)) * vec3(.13, .135, .145), bare * .85);
  }
  if (vGloss > 0.) {
    vec3 upAxis = viewMatrix[1].xyz;
    bool paint = abs(vGloss-1.) < .001;
    if (paint) {
      // 프레스 판의 얕은 울렁임은 긴 반사에만 보여요.
      vec2 wave = sin(vec2(8.,13.)*vBody.z + vec2(14.,6.)*vBody.y + vBody.x*5.);
      normal = normalize(normal + .009*(wave.x*upAxis + wave.y*viewMatrix[2].xyz));
    }
    vec3 ray = reflect(-geometryViewDir, normal);
    vec3 r = ray * mat3(viewMatrix);
    float edge = 1. - saturate(dot(normal, geometryViewDir));
    bool isPane = vGloss > 1.25 && vGloss < 1.4;
    // 유리는 앞뒤 두 면이 비춰요.
    float fresnel = (isPane ? .085 : .075) + (isPane ? .9 : .8) * edge * edge * edge * edge * edge;
    // 겨울 길을 달린 칠은 뿌예서 비친 것이 유리에서보다 흐려요. 등불은 아래에서 따로 비추니 여기서는 눌러요.
    vec3 night = min(textureLod(surround, r, isPane ? blur - .6 : blur + .6).rgb, 1.);
    // 칠 속의 은가루는 넓게 흩어진 둘레 빛을 칠의 색으로 되돌려요.
    if (!isPane) outgoingLight += mix(diffuseColor.rgb, vec3(dot(diffuseColor.rgb, vec3(.3, .4, .3))), .45) * min(textureLod(surround, normalize(r + normal * mat3(viewMatrix)), blur + 3.5).rgb, 1.) * 1.6 * smoothstep(.5, .95, vGloss);
    if (paint) {
      float sky = smoothstep(-.16,.76,dot(normal,upAxis));
      outgoingLight *= .58+.48*sky;
      // 길가 눈더미가 옆판에 길게 비쳐요. 비스듬히 볼수록 칠보다 반사가 앞서요.
      float bank = 1.-smoothstep(.025,.23,abs(r.y+.13));
      night += air*vec3(.32,.39,.51)*bank*(1.-sky);
      fresnel += .17*edge*edge;
    }
    vec3 glint = vec3(0.), lamps = vec3(0.);
    #if NUM_POINT_LIGHTS > 0
      for (int i = 0; i < NUM_POINT_LIGHTS; i++) {
        if (pointLights[i].distance < 2.) continue;
        vec3 d = pointLights[i].position + vViewPosition;
        float d2 = dot(d, d);
        vec3 light = pointLights[i].color / (9. + d2);
        vec3 direction = d * inversesqrt(max(d2, .01));
        vec3 delta = ray - direction;
        float miss = dot(delta, delta);
        float spot = 1. / (1. + miss * 300.);
        float rise = dot(delta, viewMatrix[1].xyz);
        float streak = 1. / (1. + (vGloss > 1.25 ? 77. : 19.) * miss + 1500. * rise * rise);
        glint += light * (spot * spot * 67. + 2.9 * streak + .135 / (1. + 18. * miss));
        if (vGloss > 1.25) glint += light * (3.5 / ((1. + 48. * miss) * (1. + 14. * miss)));
        lamps += light * max(0., dot(normal, direction));
      }
    #endif
    float coat = vGloss;
    if (abs(vGloss - .36) < .001) {
      vec2 tow = vec2(vBody.x + vBody.z, vBody.y - .43 * vBody.z) * 690.;
      float weave = sin(tow.x + tow.y) * sin(tow.x - tow.y);
      coat *= 1. + .13 * weave / (1. + length(fwidth(tow)));
    }
    if (vGloss > .98 && vGloss < 1.2 && vBody.y > .81 && dot(normal, viewMatrix[1].xyz) > .58) {
      float melt = texture2D(grain, vBody.xz * .78).r;
      float bead = smoothstep(.73, .98, melt);
      glint *= .96 + bead * 1.7;
      outgoingLight += bead * (.009 * air + .041 * lamps);
    }
    if (abs(vGloss - .29) < .001) {
      outgoingLight += diffuseColor.rgb * (.036 * air + .071 * lamps);
    }
    if (isPane) {
      outgoingLight = vec3(.0005, .001, .0013);
      diffuseColor.a = .55 * (1. - fresnel);
      float high = smoothstep(.25, .99, vPanel.y);
      if (vBody.z < -.06 && abs(vBody.x) < .625) night *= .76;
      vec2 uv = vPanel * vec2(1.44, .73);
      float dust = texture2D(grain, uv * .15).r;
      float ice = texture2D(grain, uv * .85).r;
      float drops = smoothstep(.83, .97, texture2D(grain, uv * vec2(1.27, .82)).r);
      night *= 1. + .49 * drops * (1. - smoothstep(.2, .82, vPanel.y));
      float rim = min(border.x * 1.8, border.y) * 1.65;
      if (vBody.z < -.07 && abs(vBody.x) < .635) {
        rim = min(rim, .761 - length(vec2(abs(uv.x - .72) - .34, uv.y + .07)));
      }
      // 테두리를 따라 고르게 끼면 만화의 외곽선처럼 보여요. 두 변이 만나는 구석과 아래에만 얼룩덜룩하게 남겨요.
      float nook = 1. - smoothstep(.12, .62, length(vec2(border.x * 1.3, vPanel.y)));
      float frost = (1. - smoothstep(.0, .11, rim + .12 * dust + .081 * ice - .092)) * smoothstep(.1, .8, nook + .5 * dust - .15);
      outgoingLight += (air * vec3(.024, .031, .04) + .27 * night) * frost * (.34 + ice);
      coat = 1.12 * (1. - .77 * frost) * smoothstep(0., .024, margin);
      diffuseColor.a *= (1. - frost) * smoothstep(.002, .022, margin);
      if (crack.y > 0. && vBody.z < -.05 && abs(vBody.x) < .66 && abs(normal.x) < .9) {
        vec2 d = vec2(vBody.x - crack.x, (vBody.y - 1.1) * 1.35);
        float far = length(d), turn = atan(d.y, d.x) * 2.7057 + .55 * (texture2D(grain, d * .018).r - .5);
        float thin = .0011 + fwidth(far) * .6, spoke = abs(fract(turn) - .5) * far * .37, ring = abs(fract(far * 15. + .22 * sin(turn * 6.283)) - .5) * .067;
        float web = max(1. - smoothstep(thin * .5, thin * 1.6, spoke), (1. - smoothstep(thin * .5, thin * 1.6, ring)) * step(far, .2) * .7);
        web = max(web, .55 * exp(-far * far * 420.)) * (1. - smoothstep(crack.y * .35, crack.y, far));
        outgoingLight += web * (air * .05 + .8 * night + lamps * .2);
        diffuseColor.a *= 1. - .6 * web;
      }
      if (vBody.z > 1.45 && abs(vBody.x) < .63) {
        float line = abs(fract(vPanel.y * 12.) - .5);
        float heat = (1. - smoothstep(.01, .094, line)) * smoothstep(.021, .07, margin);
        night += vec3(.007, .009, .013) * high;
        coat *= 1. - .31 * heat;
        diffuseColor.a *= 1. - .32 * heat;
      }
    }
    if (vGloss > .84 && vGloss < .86 && vBody.z < -1.5) {
      float fold = 1. - smoothstep(.001, .021, abs(vPanel.y - .91));
      outgoingLight *= .67 + 1.4 * fold;
      outgoingLight += fold * (.007 * air + .15 * night + lamps * .34 / (1. + 1.2 * vBody.z * vBody.z));
      outgoingLight += vec3(.0035, .004, .005) * (.25 + lamps.r) * smoothstep(.09, .21, vBody.y);
    }
    if ((vGloss > .69 && vGloss < 1.2 || abs(vGloss - .36) < .001) && vBody.y < .98 && (abs(vBody.x) > .62 || abs(vBody.z) > 1.81)) {
      // 옆면에서 앞뒤로 돌아가는 길이를 그대로 따라가요. 도중에 접히면 모서리에 거울처럼 비친 물결이 생겨요.
      vec2 uv = vec2(vBody.z + (.91 - abs(vBody.x)) * smoothstep(0., 1.2, abs(vBody.z)) * sign(vBody.z), vBody.y);
      // 앞뒤 면의 왼쪽과 오른쪽이 같은 얼룩으로 마주 보지 않게 어긋내요.
      float apart = vBody.x * .14;
      float trail = uv.x - (uv.x < 1.36 ? -.87 : 1.71);
      float wake = smoothstep(-.13, .035, trail) * (1. - smoothstep(.06, 1.22, trail));
      vec2 swept = vec2(uv.x, uv.y - .19 * trail + apart * .12);
      float dust = mix(texture2D(grain, swept * vec2(.031, .067)).r, texture2D(grain, swept * vec2(.11, .19)).r, .4);
      float speck = texture2D(grain, swept * vec2(.62, 1.2)).r;
      float drip = texture2D(grain, vec2(uv.x * .37 + uv.y * .009, uv.y * .027 + apart)).r;
      // 뒤로 갈수록 말려 든 눈안개가 높이까지 말라붙어요. 꽁무니는 뒷유리 아래까지 뿌예요.
      float tail_ = smoothstep(.62, 2.01, uv.x);
      float salt = smoothstep(.0, .3, .27 + wake * .31 + tail_ * .22 - uv.y + dust * .2 + speck * .133 + drip * .038);
      float film = (.38 + .34 * tail_ + .5 * wake) * (1. - smoothstep(.42 + .2 * tail_, .92 + .3 * tail_, uv.y)) * (.3 + .7 * smoothstep(.2, .85, dust + .3 * (speck - .5)) + .2 * drip);
      float crust = min(1., max(salt * (.34 + .36 * speck + .4 * dust), film * (.7 + .3 * speck)));
      // 바퀴가 던진 눈이 얼어붙은 덩어리. 바퀴 뒤의 옆구리, 꽁무니 아래쪽, 위를 보는 턱에 남아요.
      float caught = max(max(wake * (1. - smoothstep(.27, .74, uv.y)), tail_ * (1. - smoothstep(.42, 1.06, uv.y))), .9 * smoothstep(.5, .9, dot(normal, viewMatrix[1].xyz)) * smoothstep(1.3, 1.8, abs(vBody.z)) * step(uv.y, .8));
      float hold = mix(.9, .31, caught), cake = smoothstep(hold, hold + .09, .5 * dust + .5 * speck);
      outgoingLight = mix(outgoingLight, (reflectedLight.directDiffuse + reflectedLight.indirectDiffuse) / max(diffuseColor.rgb, vec3(.002)) * vec3(.55, .59, .66) + air * .03, cake);
      crust *= 1. - cake;
      coat *= 1. - cake;
      // 차 밑에서 올라오는 어둠. 맨 아래는 눈에 가려 하늘도 등불도 못 받아요. 때까지 어두워져야 차가 눈에서 떨어져 보이지 않아요.
      float up = smoothstep(.45, .85, dot(normal, viewMatrix[1].xyz));
      float low = mix(mix(.2, 1., smoothstep(.13, .36, vBody.y)) * mix(.62, 1., smoothstep(.3, .82, vBody.y)), .8, up);
      // 밑 날개처럼 위를 보는 턱에는 눈이 얹혀요.
      if (vBody.y < .3) crust = max(crust, up * smoothstep(.3, .6, dust + .3 * speck));
      outgoingLight *= (1. - .62 * crust) * low;
      outgoingLight += (air * vec3(.036, .038, .041) + lamps * .16) * crust * low;
      coat *= low * (1. - .96 * min(1., max(crust, max(salt, film))));
    }
    outgoingLight += coat * (1. - .85 * vSpokes) * (1. - .75 * bare) * fresnel * (night + glint);
  }
  #ifdef FLIP_SIDED
    outgoingLight = vec3(.0006, .0011, .0013);
    diffuseColor.a = .315;
  #endif
  #ifdef DOUBLE_SIDED
    if (!gl_FrontFacing) outgoingLight = vec3(.001);
  #endif
  if (vBody.z > 1.76 && vBody.y < .99) {
    vec2 d = (vec2(abs(vBody.x), vBody.y) - vec2(.651, .79)) * vec2(6.8, 12.);
    float bar = max(0., 1. - abs(vBody.y - .757) * 17.) * (1. - smoothstep(.35, .54, abs(vBody.x)));
    outgoingLight += tail * (.127 / (1. + dot(d, d) * 2.3) + .034 * bar) * smoothstep(1.77, 2.035, vBody.z);
  }
  if (abs(vBody.x) < .12 && abs(vBody.z) < .32 && vBody.y < .32) {
    // 바퀴는 굴러도 바퀴집이 드리우는 그늘은 위에 남아요. 휠에는 길에서 튄 때가 앉아 있어요.
    outgoingLight *= mix(.94, 1., smoothstep(.19, .206, length(vBody.yz))) * (.26 + .74 * smoothstep(-.31, -.19, vAxleHeight)) * (1. - .83 * smoothstep(.08, .29, vAxleHeight));
    float radius = length(vBody.yz), dried = texture2D(grain, vBody.yz * 1.7).r;
    if (radius < .205) {
      outgoingLight += air * diffuseColor.rgb * .12;
      // 살은 바깥으로 갈수록 성겨서, 번진 접시도 가운데가 밝고 테 가까이가 어두워요. 살 뒤의 디스크가 고리로 비쳐요.
      float cover = min(1., .05 / max(radius, .03)), behind = .5 * smoothstep(.078, .088, radius) * (1. - smoothstep(.138, .15, radius)) + .12;
      float streak = 1. + .1 * cos(atan(vBody.y, vBody.z) * 15.) * smoothstep(.06, .1, radius);
      // 테의 턱은 살이 없어 번져도 또렷한 고리로 남아요. 이 고리와 안쪽 어둠이 없으면 회색 원판으로 보여요.
      float lip = smoothstep(.168, .176, radius) * (1. - smoothstep(.186, .194, radius));
      outgoingLight *= mix(1., mix(behind, 1.25, cover) * streak + 1.3 * lip, vSpokes);
    }
    if (radius > .205) {
      float sidewall = smoothstep(.205, .224, radius) * (1. - smoothstep(.26, .288, radius));
      outgoingLight += vec3(.003, .0035, .004) * sidewall * (1. + .18 * cos(radius * 508.));
      // 타이어 옆면에 말라붙은 눈 녹은 물
      outgoingLight += air * .02 * dried * (1. - smoothstep(.22, .29, radius));
    }
  }
`;

/** 빨리 구르는 휠은 셔터가 열린 동안 살이 여러 번 지나가요. 살과 그 사이의 어둠이 한 바퀴로 번져 매끈한 접시가 되고, 돌지 않는 캘리퍼만 옅게 비쳐요. */
const SMEAR = /* glsl */ `
  float hub = length(position.yz);
  bool wheel = abs(position.x)<.12 && hub<.32;
  // 바퀴가 돌아도 캘리퍼와 접지면은 굴대에서 본 위쪽에 맞춰 남아요.
  vec2 up = vec2(modelMatrix[1].y,modelMatrix[2].y);
  bool brake = wheel && abs(gloss-.17)<.001;
  mat2 fixedHub = mat2(up, -up.y, up.x);
  float height = dot(up,position.yz);
  // 살 뒤의 바닥도 앞으로 끌어와 틈을 메워요. 틈이 남으면 달려도 살이 멈춘 듯 또렷해요.
  bool floorOf = wheel && position.x<0. && hub<.181 && abs(gloss-.48)<.001;
  float smear = wheel && !brake && hub<.194 && (floorOf || position.x>.07 && hub>.023) ? spin : 0.;
  vSpokes = smear;
  #if defined(USE_COLOR) || defined(USE_COLOR_ALPHA)
    vColor.rgb = brake ? mix(vColor.rgb, vec3(.085, .078, .078), spin*.9) : mix(vColor.rgb, vec3(.112, .119, .13), vSpokes);
    if (wheel && abs(gloss-.08)<.001) vColor.rgb *= .09+.91*(1.-smoothstep(-.18,-.09,height));
  #endif`;

/** 카메라가 차를 따라 돌 때 차까지 흐려지지 않게, 차 안처럼 투명도를 0으로 남겨요(post.ts). */
function keepSharp<T extends THREE.Material>(material: T, kind: 'coat' | 'glass' | 'shade' | 'lamp' = 'lamp', uniforms: Record<string, THREE.IUniform> = {}): T {
  material.onBeforeCompile = (shader) => {
    if (uniforms.grain) {
      const varying = 'varying vec3 vBody; varying vec2 vPanel; varying float vGloss, vAxleHeight, vSpokes, vWorn;\n';
      Object.assign(shader.uniforms, uniforms);
      shader.vertexShader = varying + 'attribute float gloss, worn; uniform float spin;\n' + shader.vertexShader
        .replace('#include <color_vertex>', '#include <color_vertex>\n' + SMEAR)
        .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\n objectNormal = normalize(mix(objectNormal, vec3(1., position.yz * 1.6), smear)); if(brake) objectNormal.yz=fixedHub*objectNormal.yz;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          transformed.x = mix(position.x, .098 - .006 * smoothstep(.06, .19, hub), smear * (floorOf ? .99 : 1.));
          if (brake) { transformed.yz = fixedHub * position.yz; transformed.x = mix(position.x, .094 + position.x * .06, spin); }
          else if (wheel) {
            transformed.yz += up * max(0., -${CAR.wheelRadius - SUNK + .004} - height);
            // 테두리에 낀 눈은 번진 접시 뒤로 숨겨요.
            if (abs(gloss-.08)<.001) transformed.x -= .03 * spin;
            transformed.x += .006 * sign(position.x) * (1. - smoothstep(-.29, -.235, height));
          }`)
        .replace('#include <project_vertex>',
          '#include <project_vertex>\n vPanel = uv; vBody = position; vWorn = worn; vAxleHeight = (mat3(modelMatrix) * transformed).y; vGloss = mix(gloss, .46, vSpokes);');
      shader.fragmentShader = varying + 'uniform sampler2D grain; uniform samplerCube surround; uniform float blur; uniform vec3 tail; uniform vec3 air; uniform vec2 rub, crack;\n' + shader.fragmentShader
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
          // 눌린 철판은 잔주름이 져서 비친 빛이 조각나요. 모양만으로는 주름이 안 나와요.
          if (vWorn > .01) {
            vec2 at = vBody.zy + vBody.x * vec2(.37, .61);
            vec3 fold = vec3(texture2D(grain, at * .021).r, texture2D(grain, at * .033 + .31).r, texture2D(grain, at * .027 + .67).r) - .5;
            normal = normalize(normal + min(vWorn * 1.6, 1.) * 1.1 * fold);
          }`)
        .replace('#include <opaque_fragment>', REFLECTION + '\n#include <opaque_fragment>');
    }
    if (kind === 'lamp') shader.vertexShader = shader.vertexShader.replace('#include <color_vertex>', `#include <color_vertex>
      if(position.z<0.) {
        float facing=max(0.,dot(normalize(normalMatrix*normal),normalize(-(modelViewMatrix*vec4(position,1.)).xyz)));
        // 보닛 위 안쪽 둘은 멀리 쏘는 좁은 등, 바깥 둘은 길가를 비추는 넓은 등이라, 비켜서 보면 안쪽부터 어두워져요.
        float side=abs(position.x), narrow=side<.19?5.:side<.4?2.5:2.;
        // 렌즈 가장자리로 새는 빛은 광축에서 멀어져도 가늘게 남아요.
        vColor.rgb*=.07+.35*step(1.,vColor.r)+1.7*pow(facing,narrow);
      }`);
    const shadow = kind === 'shade' ? 'if (gl_FragColor.a < .01) discard; gl_FragColor.rgb = vec3(gl_FragColor.a);' : '';
    if (kind !== 'glass') shader.fragmentShader = shader.fragmentShader.replace('#include <dithering_fragment>',
      `#include <dithering_fragment>\n${shadow} gl_FragColor.a = 0.;`);
  };
  material.customProgramCacheKey = () => `own-${kind}`;
  return material;
}

/** 길, 그늘, 차의 차례로 그려요. 그늘 판은 길의 눈 위로 들려 있어서, 차보다 늦게 그리면 타이어 아래를 까맣게 덮어 바닥이 평평하게 잘린 바퀴로 보여요. */
const ORDER = { shade: 1, car: 2 };

// 농도는 색으로 넘겨 바닥에 곱해요. 알파(깊이)는 바닥 것을 남겨야, 달릴 때 그늘진 자리만 또렷하게 멈춰 보이지 않아요.
function createShade(): THREE.Mesh {
  const material = keepSharp(new THREE.MeshBasicMaterial({
    vertexColors: true, depthWrite: false, fog: false,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    blending: THREE.CustomBlending, blendSrc: THREE.ZeroFactor, blendDst: THREE.OneMinusSrcColorFactor,
    blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
  }), 'shade');
  const shade = new THREE.Mesh(buildShade(), material);
  shade.renderOrder = ORDER.shade;
  return shade;
}

/** 바퀴 둘레에 밀려 쌓인 눈. 번짐을 정하는 알파는 바닥 것을 남겨서, 달리면 길과 함께 흘러요. */
function createBerms(): THREE.InstancedMesh {
  const berms = new THREE.InstancedMesh(buildBerm(), new THREE.MeshLambertMaterial({
    vertexColors: true, transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  }), 4);
  berms.renderOrder = 1;
  berms.frustumCulled = false;
  return berms;
}

// 차체가 기울거나 튀어도 그늘은 노면을 따라가야 눈 속으로 잘리지 않아요.
function placeShade(car: THREE.Object3D, shade: THREE.Mesh, drive: Drive): void {
  car.updateWorldMatrix(false, false);
  const m = car.matrixWorld.elements;
  const offset = (x: number, z: number) => drive.height(m[12] + m[0] * x + m[8] * z, m[14] + m[2] * x + m[10] * z)
    - (m[13] + m[1] * x + m[9] * z);
  const left = offset(-.8, 0), right = offset(.8, 0);
  const front = offset(0, -1.6), rear = offset(0, 1.6);
  const middle = (left + right + front + rear) * .25, roll = (right - left) / 1.6, pitch = (rear - front) / 3.2;
  // 바퀴 자국 사이로 솟은 눈이 그늘 위로 나오면 차 밑이 환하게 비어 보여요. 솟은 만큼 들어 올려요.
  let lift = 0;
  for (const x of [-.4, 0, .4]) for (const z of [-1, 0, 1]) lift = Math.max(lift, offset(x, z) - middle - roll * x - pitch * z);
  shade.matrix.set(1, 0, 0, 0,
    roll, 1, pitch, middle + lift,
    0, 0, 1, 0, 0, 0, 0, 1);
}

/** 눌린 눈은 바퀴마다 그 자리 길의 높이에 놓아요. 차의 기울기를 따르면 바퀴 자국 위로 떠요. */
const berm = new THREE.Matrix4(), spot = new THREE.Vector3();
function placeBerms(car: THREE.Object3D, berms: THREE.InstancedMesh, drive: Drive): void {
  // 달리면 밀린 눈은 쌓이지 않고 날려요. 그대로 두면 번진 채로 바퀴 밑에 밝은 밑줄이 돼요.
  const size = 1 - smoothstep(6, 15, drive.speed);
  for (let i = 0; i < 4; i++) {
    spot.set(i % 2 ? HALF_TRACK : -HALF_TRACK, 0, i < 2 ? -CAR.front : CAR.rear);
    const under = spot.clone().applyMatrix4(car.matrixWorld), down = drive.height(under.x, under.z) - under.y, now = down > -.05 ? size : 0;
    // 바퀴가 길에서 뜨면 눌린 눈도 없어요.
    berms.setMatrixAt(i, berm.makeScale(now, now, now).setPosition(spot.x, down, spot.z));
  }
  berms.instanceMatrix.needsUpdate = true;
}

interface Panel { readonly mesh: THREE.Mesh; whole: THREE.BufferGeometry; readonly bare: THREE.BufferGeometry; readonly lamp?: number; readonly part?: Part }

/** 다시 보여 줄 때 밖에서 본 내 차. 흔들리는 차체에 그대로 붙여 써요. */
export class Own {
  readonly group = new THREE.Group();
  private readonly red = keepSharp(new THREE.MeshBasicMaterial({ vertexColors: true }));
  private readonly white = keepSharp(new THREE.MeshBasicMaterial({ vertexColors: true }));
  private readonly shade = createShade();
  private readonly berms = createBerms();
  private readonly wheels: readonly THREE.Mesh[];
  /** 부딪히면 구겨지는 것과 멀쩡할 때의 모양. lamp는 등이 달린 쪽(-1 앞, 1 뒤), part는 떨어져 나가는 것의 이름이에요. */
  private readonly panels: readonly Panel[];
  /** 지금 보여 주는 파손과, 떨어져 나가 길에 구르는 것들 */
  private damage = INTACT;
  readonly litter = new Litter();
  /** 옆면이 쓸린 정도(왼쪽, 오른쪽)와 앞유리 금의 자리·크기 */
  private readonly rub = { value: new THREE.Vector2() };
  private readonly crack = { value: new THREE.Vector2() };
  private seat: number | null = null;
  /** 앞바퀴와 뒷바퀴가 돌아간 각(rad) */
  private readonly turned = { front: 0, rear: 0 };
  /** 휠의 살이 구르며 번져 보이는 정도 0..1 */
  private readonly spin = { value: 0 };
  readonly driver: THREE.Mesh;
  /** 둘레에서 차에 고르게 닿는 빛 */
  private readonly air = { value: new THREE.Color() };

  /** surround는 차 둘레를 찍은 그림이에요. */
  constructor(surround: Surround) {
    const { body, cabin, glass, parts } = buildOwnShell(), wheel = buildWheel();
    const uniforms = { tail: { value: this.red.color }, air: this.air, spin: this.spin, rub: this.rub, crack: this.crack, grain: { value: createGrain() }, surround: { value: surround.texture }, blur: { value: Math.log2(surround.size / 64) } };
    const shell = keepSharp(new THREE.MeshLambertMaterial({ vertexColors: true, map: livery() }), 'coat', uniforms);
    const frame = keepSharp(new THREE.MeshLambertMaterial({ vertexColors: true, map: livery(), alphaTest: .36, side: THREE.DoubleSide }), 'coat', uniforms);
    // 반대편 창부터 깊이를 써요. 투과율은 배경색에만 곱하고 후처리가 읽는 알파는 두 번 모두 0으로 남겨요.
    const pane = keepSharp(new THREE.MeshLambertMaterial({
      transparent: true, side: THREE.DoubleSide, blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor, blendDst: THREE.SrcAlphaFactor,
      blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.ZeroFactor,
    }), 'glass', uniforms);
    const windows = new THREE.Mesh(glass, pane);
    windows.renderOrder = -1;
    this.wheels = Array.from({ length: 4 }, () => new THREE.Mesh(wheel, shell));
    for (const each of this.wheels) each.matrixAutoUpdate = false;
    this.shade.matrixAutoUpdate = false;
    const panel = (mesh: THREE.Mesh, more: Partial<Panel> = {}): Panel => ({ mesh, whole: mesh.geometry, bare: mesh.geometry, ...more });
    // 칠하는 차체와 창틀이 맨 앞이에요(dress).
    this.panels = [panel(new THREE.Mesh(body, shell)), panel(new THREE.Mesh(cabin, frame)), panel(windows), panel(new THREE.Mesh(buildPlates(MY_NUMBER), shell)),
      panel(new THREE.Mesh(buildHeadlamps(), this.white), { lamp: -1 }), panel(new THREE.Mesh(buildTails(), this.red), { lamp: 1 }),
      ...Object.entries(parts).map(([part, geometry]) => panel(new THREE.Mesh(geometry, shell), { part: part as Part }))];
    this.driver = new THREE.Mesh(buildDriver(), frame);
    for (const mesh of [this.driver, ...this.wheels, ...this.panels.map(({ mesh }) => mesh)]) if (mesh !== windows) mesh.renderOrder = ORDER.car;
    for (const { mesh } of this.panels) if (mesh.material === shell || mesh.material === frame) cast(mesh, 'moon');
    for (const wheel of this.wheels) cast(wheel, 'moon');
    this.group.add(this.driver, ...this.panels.map(({ mesh }) => mesh), this.shade, this.berms, ...this.wheels);
    this.group.visible = false;
    this.group.position.y = -SUNK;
  }

  /** 방의 자리(0..7)에 맞는 칠로 바꿔요. null이면 본래 차예요. */
  paint(seat: number | null): void {
    if (seat === this.seat) return;
    this.seat = seat;
    this.settle(INTACT);
    for (const [i, panel] of this.panels.entries()) panel.mesh.geometry = panel.whole = this.dress(i, seat);
  }

  // 칠은 차체와 창틀에만 있어요.
  private dress(i: number, seat: number | null): THREE.BufferGeometry {
    const { bare } = this.panels[i];
    if (seat === null) return bare;
    return i < 2 ? repaint(bare, PAINTS[seat]) : bare;
  }

  /** 나란히 세울 다른 자리의 차. 재질과 모양을 내 차와 함께 써서 따로 버릴 것이 없어요. pose는 세울 자리예요. */
  buildTwin(seat: number, pose: THREE.Matrix4, drive: Drive): THREE.Group {
    const twin = new THREE.Group(), shade = new THREE.Mesh(this.shade.geometry, this.shade.material);
    shade.renderOrder = ORDER.shade;
    twin.applyMatrix4(pose);
    twin.position.y -= SUNK;
    for (const [i, { mesh }] of this.panels.entries()) {
      const panel = new THREE.Mesh(this.dress(i, seat), mesh.material);
      panel.renderOrder = mesh.renderOrder;
      twin.add(panel);
    }
    for (const [i, { geometry, material }] of this.wheels.entries()) {
      const wheel = new THREE.Mesh(geometry, material);
      wheel.matrixAutoUpdate = false;
      wheel.renderOrder = ORDER.car;
      poseWheel(wheel.matrix, i, 0, i);
      twin.add(wheel);
    }
    shade.matrixAutoUpdate = false;
    twin.add(shade);
    placeShade(twin, shade, drive);
    return twin;
  }

  /** 그때까지 망가진 모습으로 바로 바꿔요. 길에 떨어진 것은 치워요. */
  settle(damage: Damage): void {
    this.litter.clear();
    this.wear(damage);
  }

  /** 망가진 만큼 구기고, 깨진 등을 끄고, 떨어진 것을 떼요. 새로 떨어진 것을 돌려줘요. */
  private wear(damage: Damage): THREE.Mesh[] {
    const fallen: THREE.Mesh[] = [];
    if (damage.dents !== this.damage.dents) for (const { mesh, whole, lamp, part } of this.panels) {
      if (mesh.geometry !== whole) mesh.geometry.dispose();
      const isHurt = damage.dents.length > 0;
      mesh.geometry = isHurt ? crush(whole, damage) : whole;
      if (isHurt && lamp) darken(mesh.geometry, damage, lamp);
      const isHere = !part || !isLost(damage, part);
      if (mesh.visible && !isHere) fallen.push(mesh);
      mesh.visible = isHere;
    }
    this.damage = damage;
    this.rub.value.set(...damage.rubs);
    const crack = crackOf(damage);
    this.crack.value.set(crack?.x ?? 0, crack?.size ?? 0);
    return fallen;
  }

  /** beam은 전조등의 세기, lit은 등불이 차에 닿는 정도 0..1, tint는 둘레 빛의 색(밝기 1)이에요. */
  update(drive: Drive, beam: number, lit: number, tint: THREE.Color, dt: number): void {
    const { car } = drive;
    if (drive.damage !== this.damage) for (const mesh of this.wear(drive.damage)) this.litter.toss(mesh, drive);
    this.litter.update(drive, dt);
    // 등불이 먼데 그대로면 창과 옆선만 스스로 빛나는 것처럼 떠요.
    this.air.value.copy(tint).multiplyScalar(lerp(DUSK, 1, lit));
    placeShade(this.group, this.shade, drive);
    placeBerms(this.group, this.berms, drive);
    // 헛돌거나 잠긴 바퀴는 차의 빠르기가 아니라 제 빠르기로 돌아요.
    const turn = (angle: number, pace: number) => (angle + clamp((pace * dt) / CAR.wheelRadius, -MOST_ROLL, MOST_ROLL)) % (2 * Math.PI), fast = Math.min(Math.abs(car.rollFront), Math.abs(car.rollRear));
    this.turned.front = turn(this.turned.front, car.rollFront);
    this.turned.rear = turn(this.turned.rear, car.rollRear);
    // 화면이 느리면 덜 빨라도 바퀴가 다 돌지 못해요(MOST_ROLL). 그만큼 번져 보이게 해요.
    // 화면이 고르지 않아도 깜박이지 않게 또렷해질 때는 서서히 해요.
    this.spin.value = Math.max(this.spin.value - dt * 10, smoothstep(6, 15, fast), smoothstep(0.8, 1.5, (fast * dt) / (CAR.wheelRadius * MOST_ROLL)));
    for (const [i, each] of this.wheels.entries()) poseWheel(each.matrix, i, car.steer, i < 2 ? this.turned.front : this.turned.rear, bendOf(this.damage, i));
    this.red.color.copy(TAIL).multiplyScalar(lerp(0.3, 3, car.brake) * Math.min(1, beam * 2.3));
    this.white.color.copy(HEADLAMP).multiplyScalar(beam);
  }
}

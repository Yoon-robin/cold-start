import * as THREE from 'three';

/** 이보다 멀리 비추는 점광원만 가로등으로 봐요. 계기판 불빛은 안개를 밝히지 않아요. */
const LAMP_REACH = 46;
/** 갓 없이 사방을 비추는 불(터널등과 결승의 불꽃 신호)은 이만큼 닿게 둬서 가로등과 갈라요. */
export const BARE_REACH = 48;
/** 터널등은 벽에 되튀어 차 안까지 환하게 비춰요(cabin-finish.ts). 양옆의 두 등을 길 가운데의 빛 하나로 대신해서, 안개까지 그 자리에서 밝히면 아무것도 없는 허공이 빛나요. */
export const TUNNEL_REACH = 49;

/** 갓이 yaw(x축에서 z축 쪽으로 잰 각) 쪽의 길을 보는 가로등. three.js의 점광원에는 방향을 담을 칸이 없어서 닿는 거리의 소수 자리에 실어요. */
export const shadedReach = (yaw: number) => LAMP_REACH + (((yaw / (Math.PI * 2)) % 1) + 1) % 1 * 0.99;

// 가로등의 갓은 위로 새는 빛과 기둥 뒤로 가는 빛을 막아요. 갓이 없으면 등과 가까운 눈 비탈이 길보다 밝고 밋밋해져요.
const LAMP_FADE = 'light.color *= getDistanceAttenuation( lightDistance, pointLight.distance, pointLight.decay );';
if (!THREE.ShaderChunk.lights_pars_begin.includes(LAMP_FADE)) throw new Error('three.js의 점광원 셰이더가 바뀌었어요');
THREE.ShaderChunk.lights_pars_begin = THREE.ShaderChunk.lights_pars_begin.replace(LAMP_FADE, /* glsl */ `${LAMP_FADE}
    #ifndef INDOORS
    float aim = pointLight.distance - ${LAMP_REACH.toFixed(1)};
    if (aim >= 0. && aim < 1.) {
      aim *= ${((Math.PI * 2) / 0.99).toFixed(5)};
      float under = dot(light.direction, (viewMatrix * vec4(0., 1., 0., 0.)).xyz);
      light.color *= mix(.05, 1., smoothstep(-.02, .5, under)) * (1. - .2 * smoothstep(.6, .95, under));
      float ahead = dot(-light.direction, (viewMatrix * vec4(cos(aim), 0., sin(aim), 0.)).xyz);
      light.color *= mix(.32, 1., smoothstep(-.75, -.12, ahead));
    }
    #endif
`);

/** 온 세상의 공기. 앞의 셋은 해 뜰 쪽에서 더해지는 빛, 넷째는 눈이 날리는 정도(0..1)예요. three는 셰이더마다 값을 베껴 두지만 맨 배열은 그대로 나눠 써서, 여기 한 번 적으면 모든 재질에 닿아요. */
export const air = new Float32Array(4);
/** 눈이 그친 밤에도 남는 등의 번짐. 맑은 공기에는 빛을 흩을 것이 거의 없고, 얼었다 녹은 앞유리와 렌즈가 조금 흩어요. */
const CLEAR = 0.4;
/** 등이 번지는 정도(0..1). 눈 오는 밤이 1이에요. 안개의 짙기로 정하면, 먼 데를 가리려고 안개를 깐 "낮음"에서 맑은 밤의 등까지 커져요. */
export const airGlow = (): number => CLEAR + (1 - CLEAR) * air[3];

/** 가로등 빛이 눈안개에 번지는 모습: 눈에서 far(m)까지 가는 동안 안개가 되비추는 빛(점광원의 산란 적분). at은 눈에서 본 등의 자리, up은 위쪽이에요. 갓이 없는 등은 up을 0으로 둬요. 안개의 짙기는 따로 곱해요. */
export const LAMP_HAZE = /* glsl */ `
  vec3 lampHaze(vec3 at, vec3 ray, float far, vec3 lamp, vec3 up) {
    float along = dot(at, ray), aside = max(dot(at, at) - along * along, 0.), off = sqrt(aside + .6);
    float seen = (atan((far - along) / off) + atan(along / off)) / off;
    // 머리 위의 등까지 다 더하면 하늘이 통째로 누레져요. 앞에 보이는 등 둘레에서만 짙게 번져요.
    float gap = length(at), core = 1. / (1. + aside * .08);
    // 갓이 위를 막아서 안개는 등 아래로만 원뿔처럼 밝아요. 위로는 눈밭에 되튄 빛만 옅게 남아요.
    float cone = mix(.12, 1.35, smoothstep(-.55, .75, dot(at - ray * along, up) / off));
    // 안개를 여러 번 거친 빛은 등의 색이 더 짙어요. 눈밭에 떨어진 빛까지 그만큼 짙으면 모래처럼 보여요.
    vec3 deep = lamp * lamp / max(max(lamp.r, max(lamp.g, lamp.b)), 1e-4);
    // 멀리서 새로 켜지는 등은 눈에 띄지 않게 서서히 밝아져요.
    return deep * seen * mix(.027, .19, core) * cone * (1. - smoothstep(30., 58., gap)) * smoothstep(3., 20., gap) * step(0., along);
  }`;
/** 세계에서 잰 방향이 해 뜰 쪽(북에서 서로 29도)을 보는 정도 */
const EASTWARD = (x: string, z: string) => `exp(2.6 * (dot(vec2(${x}, ${z}), vec2(-.479, -.878)) - 1.))`;
for (const { uniforms } of [THREE.ShaderLib.physical, THREE.ShaderLib.lambert]) uniforms.openAir = { value: air };
THREE.ShaderChunk.fog_pars_fragment += `\nuniform vec4 openAir;${LAMP_HAZE}`;

// 나무는 LAMBERT, 나머지는 STANDARD 재질이에요. 한쪽만 안개를 받으면 나무가 까만 종이를 오려 붙인 것처럼 떠요.
const FOG_END = 'gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );';
if (!THREE.ShaderChunk.fog_fragment.includes(FOG_END)) throw new Error('three.js의 안개 셰이더가 바뀌었어요');
THREE.ShaderChunk.fog_fragment = THREE.ShaderChunk.fog_fragment.replace(FOG_END, /* glsl */ `
  // 공기는 그 너머 하늘의 빛을 머금어요. 새벽에 사방이 같은 잿빛이면 먼 나무가 살구빛 하늘 앞에 오려 붙인 종이처럼 떠요.
  vec3 airColor = fogColor;
  #if defined( STANDARD ) || defined( LAMBERT )
    vec2 facing = normalize((-vViewPosition * mat3(viewMatrix)).xz + 1e-5);
    airColor += openAir.rgb * ${EASTWARD('facing.x', 'facing.y')};
  #endif
  gl_FragColor.rgb = mix(gl_FragColor.rgb, airColor, fogFactor);
  #if ( defined( STANDARD ) || defined( LAMBERT ) ) && NUM_POINT_LIGHTS > 0
    float hazeFar = length(vViewPosition);
    vec3 hazeRay = -vViewPosition / hazeFar;
    for (int i = 0; i < NUM_POINT_LIGHTS; i++) {
      if (pointLights[i].distance < ${LAMP_REACH.toFixed(1)}) continue;
      gl_FragColor.rgb += lampHaze(pointLights[i].position, hazeRay, hazeFar, pointLights[i].color, pointLights[i].distance < ${(LAMP_REACH + 1).toFixed(1)} ? viewMatrix[1].xyz : vec3(0.)) * fogDensity * (pointLights[i].distance > ${(TUNNEL_REACH - 0.5).toFixed(1)} ? .3 : mix(${CLEAR}, 1., openAir.a));
    }
  #endif
  #if ( defined( STANDARD ) || defined( LAMBERT ) ) && NUM_SPOT_LIGHTS > 0 && !defined( INDOORS )
    // 전조등이 눈안개에 되비쳐 앞이 뿌옇게 떠요. 등 바로 뒤에서 볼 때만 이렇게 보이니, 밖에서 찍을 때는 빼요.
    vec3 beamRay = normalize(-vViewPosition), beamWay = -spotLights[0].direction;
    float inBeam = smoothstep(.78, 1., dot(beamRay, beamWay)), lift = dot(beamRay, (viewMatrix * vec4(0., 1., 0., 0.)).xyz);
    gl_FragColor.rgb += spotLights[0].color * inBeam * inBeam * (1. - smoothstep(-.02, .34, lift)) * (1. - exp(-length(vViewPosition) * .035)) * fogDensity * .0042 * (1. - smoothstep(3.5, 6., length(spotLights[0].position)));
  #endif
`);

// 눈밭은 빛을 거의 다 되비춰요. 전조등과 가로등이 비춘 눈이 둘레를 아래에서 은은하게 밝혀요.
const LIGHTS = '#if defined( RE_IndirectDiffuse )';
if (!THREE.ShaderChunk.lights_fragment_maps.includes(LIGHTS)) throw new Error('three.js의 조명 셰이더가 바뀌었어요');
THREE.ShaderChunk.lights_fragment_maps = THREE.ShaderChunk.lights_fragment_maps.replace(LIGHTS, /* glsl */ `${LIGHTS}
  #if defined( STANDARD ) || defined( LAMBERT )
    float under = .5 - .5 * dot(geometryNormal, (viewMatrix * vec4(0., 1., 0., 0.)).xyz);
    #ifdef INDOORS
      under *= .1;
    #endif
    #if NUM_SPOT_LIGHTS > 0
      vec3 lit = spotLights[0].position - spotLights[0].direction * 13. - geometryPosition;
      irradiance += spotLights[0].color * under * .0011 / (1. + dot(lit, lit) * .012);
    #endif
    #if NUM_POINT_LIGHTS > 0
      for (int i = 0; i < NUM_POINT_LIGHTS; i++) {
        if (pointLights[i].distance < ${LAMP_REACH.toFixed(1)}) continue;
        vec3 foot = pointLights[i].position - (viewMatrix * vec4(0., 6.7, 0., 0.)).xyz - geometryPosition;
        irradiance += pointLights[i].color * under * .009 / (1. + dot(foot, foot) * .03);
      }
    #endif
  #endif
`);

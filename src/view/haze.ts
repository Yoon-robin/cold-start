import * as THREE from 'three';

/** 이보다 멀리 비추는 점광원만 가로등으로 봐요. 계기판 불빛은 안개를 밝히지 않아요. */
export const LAMP_REACH = 46;

// 가로등 빛이 눈안개에 번지는 모습: 눈에서 물체까지 가는 동안 안개가 되비추는 빛을 더해요(점광원의 산란 적분).
// 멀리서 새로 켜지는 등은 눈에 띄지 않게 서서히 밝아져요.
const FOG_END = 'gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );';
if (!THREE.ShaderChunk.fog_fragment.includes(FOG_END)) throw new Error('three.js의 안개 셰이더가 바뀌었어요');
THREE.ShaderChunk.fog_fragment = THREE.ShaderChunk.fog_fragment.replace(FOG_END, /* glsl */ `${FOG_END}
  #if defined( STANDARD ) && NUM_POINT_LIGHTS > 0
    float hazeFar = length(vViewPosition);
    vec3 hazeRay = -vViewPosition / hazeFar;
    for (int i = 0; i < NUM_POINT_LIGHTS; i++) {
      if (pointLights[i].distance < ${LAMP_REACH.toFixed(1)}) continue;
      vec3 at = pointLights[i].position;
      float along = dot(at, hazeRay);
      float off = sqrt(max(dot(at, at) - along * along, 0.) + .6);
      float seen = (atan((hazeFar - along) / off) + atan(along / off)) / off;
      gl_FragColor.rgb += pointLights[i].color * seen * fogDensity * .085 * smoothstep(58., 26., length(at));
    }
  #endif`);

// 눈밭은 빛을 거의 다 되비춰요. 전조등과 가로등이 비춘 눈이 둘레를 아래에서 은은하게 밝혀요.
const LIGHTS = '#if defined( RE_IndirectDiffuse )';
if (!THREE.ShaderChunk.lights_fragment_maps.includes(LIGHTS)) throw new Error('three.js의 조명 셰이더가 바뀌었어요');
THREE.ShaderChunk.lights_fragment_maps = THREE.ShaderChunk.lights_fragment_maps.replace(LIGHTS, /* glsl */ `${LIGHTS}
  #if defined( STANDARD )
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
        irradiance += pointLights[i].color * under * .016 / (1. + dot(foot, foot) * .02);
      }
    #endif
  #endif`);

/** 안개 번짐이 하늘에도 보이도록 하늘 자리에 세우는 검은 막 */
export function createSky(): THREE.Mesh {
  const sky = new THREE.Mesh(new THREE.SphereGeometry(600, 24, 12), new THREE.MeshStandardMaterial({ color: 0, roughness: 1, side: THREE.BackSide, depthWrite: false }));
  sky.renderOrder = -1;
  sky.frustumCulled = false;
  return sky;
}

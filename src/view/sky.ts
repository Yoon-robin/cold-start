import * as THREE from 'three';
import { BEHIND, NOISE, TOWN, createMountains } from './mountains.ts';
import type { Weather } from './weather.ts';

/** 달이 뜬 쪽. 길이 나아가는 -z 쪽 낮은 하늘이라 앞유리로 보이고, 눈밭이 이쪽을 보고 빛나요. */
export const MOON = new THREE.Vector3(0.34, 0.33, -1).normalize();

/** 밤하늘과 그 앞의 먼 산(mountains.ts). 안개 번짐이 하늘에도 보이도록 안개를 받는 재질에 그려요. */
export class Sky {
  readonly mesh: THREE.Mesh;
  private readonly uniforms = { uClear: { value: 1 }, uNow: { value: 0 }, uMoon: { value: MOON }, uBare: { value: 0 }, uDawn: { value: 0 } };

  /** peaks는 먼 산을 나누는 칸 수(한 바퀴) */
  constructor(peaks: number) {
    const material = new THREE.MeshStandardMaterial({ color: 0, roughness: 1, side: THREE.BackSide, depthWrite: false });
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, this.uniforms);
      shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWay;').replace('#include <project_vertex>', '#include <project_vertex>\nvWay = position;\n// 거울과 반사에 쓰는 카메라는 하늘보다 가까이까지만 봐서, 하늘을 맨 뒤에 붙여요.\ngl_Position.z = gl_Position.w * .999999;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', /* glsl */ `#include <common>
          varying vec3 vWay; uniform float uClear, uNow, uBare, uDawn; uniform vec3 uMoon;
          ${NOISE}`)
        .replace('#include <fog_fragment>', /* glsl */ `#include <fog_fragment>
          {
          vec3 way = normalize(vWay);
          float turn = atan(way.x, -way.z), rise = way.y;
          float moon = max(dot(way, uMoon), 0.);
          // 구름은 달 가까이에서 밝고, 결을 따라 두께가 달라요.
          vec2 cloud = way.xz / (rise + .22);
          float thick = rough(cloud * 1.3 + vec2(uNow * .004, 0.)) * .7 + rough(cloud * 3.7 + 11.) * .3;
          // 갠 밤에는 두꺼운 구름만 몇 조각 남아요.
          thick = mix(thick, smoothstep(.42, .8, thick) * .8, uBare);
          vec3 night = vec3(.0036, .0040, .0046) * (.6 + thick) + vec3(.0062, .0070, .0082) * pow(moon, 7.) * (.25 + 1.5 * thick * thick);
          night += vec3(.012, .013, .015) * pow(moon, 60.) * (1.15 - thick);
          float open = uBare * (1. - thick) * (1. - uDawn);
          night += (vec3(.0145, .0260, .0500) * (.75 + .5 * (1. - max(rise, 0.)))) * open;
          // 눈길에 맞춘 카메라에 달은 무늬 없이 하얗게 타고, 얇은 구름과 렌즈에 번져 가장자리가 안 보여요.
          float off = 1. - moon;
          night += (vec3(7., 6.7, 6.) * (1. - smoothstep(.000014, .000034, off)) + vec3(.34, .36, .38) * exp(-off * 12000.) + vec3(.022, .025, .030) * exp(-off * 900.) * (.2 + 2. * thick)) * uBare * (1. - .8 * thick) * (1. - uDawn);
          vec3 way3 = way * 210., cell = floor(way3), spot = fract(way3) - .5;
          float star = chance(cell.xy + cell.z * 17.3);
          night += vec3(.8, .9, 1.) * step(.992, star) * exp(-dot(spot, spot) * 38.) * (.02 + .5 * pow(fract(star * 731.), 7.)) * open * smoothstep(.04, .3, rise);
          // 해 뜨기 전: 머리 위는 짙은 파랑, 지평선은 옅은 잿빛 파랑이고, 해가 뜰 쪽의 산 바로 위만 살구빛 띠예요. 띠와 파랑 사이는 보라가 아니라 빛바랜 흰빛을 지나요.
          float east = exp(-(turn + .5) * (turn + .5) * 1.3);
          vec3 blue = mix(mix(vec3(.172, .224, .305), vec3(.700, .410, .220), east), mix(vec3(.096, .152, .252), vec3(.255, .270, .302), east), smoothstep(.06, .27, rise));
          blue = mix(blue, vec3(.019, .046, .126), smoothstep(.2, .84, rise));
          blue += vec3(.120, .038, .010) * east * smoothstep(.42, .68, thick) * smoothstep(.1, .2, rise) * (1. - smoothstep(.24, .5, rise));
          night = mix(night, blue * (1. - .42 * thick * smoothstep(.02, .3, rise)), uDawn);
          // 달밤의 공기는 지평선 쪽이 가장 두꺼워 밝아요. 하늘이 먼 숲보다 어두우면 나무 사이의 하늘이 거꾸로 선 나무처럼 보여요.
          night = mix(night, fogColor * 1.06, uBare * (1. - uDawn) * .95 * exp(-max(rise, 0.) * 3.8));
          // 마을이 있는 쪽 구름은 아래에서 누렇게 물들어요.
          float town = ${TOWN};
          night += vec3(.019, .012, .006) * town * exp(-max(rise, 0.) * 9.);
          gl_FragColor.rgb = mix(gl_FragColor.rgb, gl_FragColor.rgb - airColor + night, uClear);
          }`);
    };
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(600, 48, 24), material);
    // 불투명한 것을 다 그린 뒤 빈 데만 채워요. 먼저 그리면 숲과 차에 가려질 점까지 셈해서 한 장이 0.6 ms 길어져요.
    this.mesh.renderOrder = BEHIND;
    this.mesh.frustumCulled = false;
    this.mesh.add(createMountains(this.uniforms, peaks));
  }

  /** storm이 1에 가까우면 눈에 가려 아무것도 안 보여요. */
  update(now: number, storm: number, { bare, dawn }: Weather): void {
    this.uniforms.uNow.value = now;
    this.uniforms.uBare.value = bare;
    this.uniforms.uDawn.value = dawn;
    this.uniforms.uClear.value = Math.max(0, 1 - storm * 1.25);
  }
}

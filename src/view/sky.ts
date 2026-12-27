import * as THREE from 'three';

/** 달이 뜬 쪽. 길이 나아가는 -z 쪽 낮은 하늘이라 앞유리로 보이고, 눈밭이 이쪽을 보고 빛나요. */
export const MOON = new THREE.Vector3(0.34, 0.33, -1).normalize();

/** 먼 풍경: 구름에 번진 달, 겹겹의 산마루, 골짜기 건너 마을의 불빛. 안개 번짐이 하늘에도 보이도록 막 하나에 같이 그려요. */
export class Sky {
  readonly mesh: THREE.Mesh;
  private readonly uniforms = { uClear: { value: 1 }, uNow: { value: 0 }, uMoon: { value: MOON } };

  constructor() {
    const material = new THREE.MeshStandardMaterial({ color: 0, roughness: 1, side: THREE.BackSide, depthWrite: false });
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, this.uniforms);
      shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWay;').replace('#include <project_vertex>', '#include <project_vertex>\nvWay = position;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', /* glsl */ `#include <common>
          varying vec3 vWay; uniform float uClear, uNow; uniform vec3 uMoon;
          float chance(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
          float drift(vec2 p) { vec2 i = floor(p), f = fract(p); f *= f * (3. - 2. * f); return mix(mix(chance(i), chance(i + vec2(1., 0.)), f.x), mix(chance(i + vec2(0., 1.)), chance(i + 1.), f.x), f.y); }
          float rough(vec2 p) { return drift(p) * .5 + drift(p * 2.1 + 7.) * .27 + drift(p * 4.3 + 19.) * .15 + drift(p * 9.1 + 31.) * .08; }
          float ridge(float turn, float base, float tall, float wide, float seed) { return base + tall * (rough(vec2(turn * wide, seed)) - .32); }`)
        .replace('#include <fog_fragment>', /* glsl */ `#include <fog_fragment>
          {
          vec3 way = normalize(vWay);
          float turn = atan(way.x, -way.z), rise = way.y;
          float moon = max(dot(way, uMoon), 0.);
          // 구름은 달 가까이에서 밝고, 결을 따라 두께가 달라요.
          vec2 cloud = way.xz / (rise + .22);
          float thick = rough(cloud * 1.3 + vec2(uNow * .004, 0.)) * .7 + rough(cloud * 3.7 + 11.) * .3;
          vec3 night = vec3(.0048, .0068, .0098) * (.6 + thick) + vec3(.017, .022, .029) * pow(moon, 7.) * (.25 + 1.5 * thick * thick);
          night += vec3(.15, .175, .21) * (pow(moon, 320.) * .6 + pow(moon, 3600.) * 1.8) * (1.15 - thick);
          // 마을이 있는 쪽 구름은 아래에서 누렇게 물들어요.
          float town = smoothstep(.52, .78, drift(vec2(turn * 1.7 + 3.1, 2.)));
          night += vec3(.019, .012, .006) * town * exp(-max(rise, 0.) * 9.);
          // 먼 산일수록 하늘빛에 가까워요.
          float edge = fwidth(rise) * 1.5 + .0008;
          float far = ridge(turn, .105, .15, 3.1, 5.), near = ridge(turn, .035, .13, 5.3, 23.);
          vec3 view = mix(vec3(.0046, .0062, .0088), night, smoothstep(far - edge, far + edge, rise));
          view = mix(vec3(.0026, .0036, .0052), view, smoothstep(near - edge, near + edge, rise));
          // 골짜기 건너편의 창과 가로등. 산 아래쪽에 모여 있고 저마다 조금씩 일렁여요.
          vec2 lot = vec2(turn * 210., rise * 260.), home = floor(lot);
          float homes = step(.9 - town * .16, chance(home + 91.)) * (1. - smoothstep(-.012, .012, rise)) * smoothstep(-.17, -.05, rise) * smoothstep(.1, .5, town);
          vec2 off = fract(lot) - .3 - .4 * vec2(chance(home + 3.), chance(home + 8.));
          float warm = chance(home + 47.);
          view += homes * exp(-dot(off, off) * 46.) * mix(vec3(1.5, .72, .24), vec3(.75, .85, 1.), step(.72, warm)) * (.4 + warm) * (.85 + .15 * sin(uNow * (1.5 + warm * 3.) + warm * 40.));
          gl_FragColor.rgb = mix(gl_FragColor.rgb, gl_FragColor.rgb - fogColor + view, uClear);
          }`);
    };
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(600, 48, 24), material);
    this.mesh.renderOrder = -1;
    this.mesh.frustumCulled = false;
  }

  /** storm이 1에 가까우면 눈에 가려 아무것도 안 보여요. */
  update(now: number, storm: number): void {
    this.uniforms.uNow.value = now;
    this.uniforms.uClear.value = Math.max(0, 1 - storm * 1.25);
  }
}

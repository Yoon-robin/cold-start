import * as THREE from 'three';

/** 앞유리(m, 차 좌표). 아래 끝은 높이 low에서 앞으로 1, rise만큼 오르는 동안 run만큼 뒤로 와요. wide와 narrow는 아래와 위 끝의 반폭이에요. */
export const PANE = { low: 0.9, rise: 0.54, run: 0.678, wide: 0.8, narrow: 0.6 } as const;
const f = (x: number) => x.toFixed(4);
const top = `vec3(%, ${f(PANE.low + PANE.rise)}, ${f(-1 + PANE.run)})`, foot = `vec3(%, ${f(PANE.low)}, -1.)`;
const corner = (at: string, x: number) => at.replace('%', f(x));

/**
 * 차 안에 드는 빛. 앞유리와 두 옆 창을 네모난 등으로 보고, 그 자리에서 창이 얼마나 크게 보이는지를 셈해요.
 * 면의 방향만 보면 창 바로 밑과 발치가 같은 밝기가 돼요. cabP는 차에서 본 자리(m), cabV는 눈 쪽이에요.
 */
export const WINDOWS = /* glsl */ `
  uniform vec3 outside, sky; uniform float beam;
  varying vec3 cabP, cabN, cabV;
  vec3 rim(vec3 a, vec3 b) {
    float x = dot(a, b), y = abs(x);
    float v = (.8543985 + (.4965155 + .0145206 * y) * y) / (3.417594 + (4.1616724 + y) * y);
    return cross(b, a) * (x > 0. ? v : .5 * inversesqrt(max(1. - x * x, 1e-5)) - v);
  }
  vec3 pane(vec3 a, vec3 b, vec3 c, vec3 d) {
    a = normalize(a - cabP); b = normalize(b - cabP); c = normalize(c - cabP); d = normalize(d - cabP);
    return rim(a, b) + rim(b, c) + rim(c, d) + rim(d, a);
  }
  // 면 뒤로 넘어간 창은 안 비춰요. 걸친 창은 걸친 만큼만 비춰요.
  float catches(vec3 f, vec3 n) { float l = length(f); return max((l * l + dot(f, n)) / (l + 1.), 0.); }
  vec3 snow() { return outside * 1.5 + beam * vec3(.021, .0185, .0155); }
  /** 그 자리의 면 n이 받는 빛 */
  vec3 daylight(vec3 n) {
    // 와이퍼와 옆 거울은 차 밖에 있어서 하늘을 다 봐요.
    if (abs(cabP.x) > .83 || cabP.z < -1. + (cabP.y - ${f(PANE.low)}) * ${f(PANE.run / PANE.rise)}) return sky * (.5 + .5 * n.y);
    float front = catches(pane(${corner(foot, -PANE.wide)}, ${corner(foot, PANE.wide)}, ${corner(top, PANE.narrow)}, ${corner(top, -PANE.narrow)}), n);
    float sides = catches(pane(vec3(-.8, .87, 1.), vec3(-.8, .87, -.9), vec3(-.63, 1.42, -.3), vec3(-.63, 1.42, 1.)), n)
      + catches(pane(vec3(.8, .87, -.9), vec3(.8, .87, 1.), vec3(.63, 1.42, 1.), vec3(.63, 1.42, -.3)), n);
    // 대시보드 밑에는 앞유리의 빛이 안 닿아요.
    front *= mix(1., smoothstep(.5, .84, cabP.y), 1. - smoothstep(-.56, -.3, cabP.z));
    // 위를 보는 면에는 하늘이, 아래와 옆을 보는 면에는 눈밭이 비쳐요.
    float up = .5 + .5 * n.y;
    return mix(snow(), sky, up) * front + mix(outside, sky, up) * sides * 1.3;
  }
  /** 그 자리에서 ray 쪽에 비치는 창밖. rough는 비친 그림이 번지는 정도예요. */
  vec3 mirrored(vec3 ray, float rough) {
    vec3 up = vec3(0., ${f(PANE.run / Math.hypot(PANE.rise, PANE.run))}, ${f(-PANE.rise / Math.hypot(PANE.rise, PANE.run))});
    float t = dot(up, ${corner(foot, 0)} - cabP) / dot(up, ray), got = 0.;
    if (t > 0.) {
      vec3 at = cabP + ray * t; float high = (at.y - ${f(PANE.low)}) / ${f(PANE.rise)}, soft = .012 + rough * t;
      got = smoothstep(-soft, soft, high * .867) * smoothstep(-soft, soft, (1. - high) * .867) * smoothstep(-soft, soft, ${f(PANE.wide)} - ${f(PANE.wide - PANE.narrow)} * high - abs(at.x));
    }
    t = (sign(ray.x) * .74 - cabP.x) / ray.x;
    if (t > 0.) {
      vec2 at = (cabP + ray * t).yz; float soft = .012 + rough * t;
      got = max(got, .8 * smoothstep(-soft, soft, at.x - .87) * smoothstep(-soft, soft, 1.42 - at.x) * smoothstep(-soft, soft, at.y + .85) * smoothstep(-soft, soft, 1. - at.y));
    }
    return mix(snow() * 1.3, sky * 1.5, smoothstep(-.12, .1, ray.y)) * got;
  }
  float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
  float soft(vec2 p) { vec2 i = floor(p), f = fract(p); f *= f * (3. - 2. * f); return mix(mix(hash(i), hash(i + vec2(1., 0.)), f.x), mix(hash(i + vec2(0., 1.)), hash(i + 1.), f.x), f.y); }
`;

/** 차에서 본 자리와 방향을 그림 셰이더에 넘기고, 위의 빛을 쓸 수 있게 해요. */
export function seat(shader: THREE.WebGLProgramParametersWithUniforms, car: THREE.Group, outside: THREE.Color, sky: THREE.Color, beam: THREE.IUniform<number>): void {
  Object.assign(shader.uniforms, { carWorld: { value: car.matrixWorld }, outside: { value: outside }, sky: { value: sky }, beam });
  shader.vertexShader = 'uniform mat4 carWorld; varying vec3 cabP, cabN, cabV;\n' + shader.vertexShader.replace('#include <project_vertex>', `
    #include <project_vertex>
    mat3 basis = mat3(viewMatrix * carWorld);
    cabP = (mvPosition.xyz - (viewMatrix * carWorld)[3].xyz) * basis;
    vec3 axis = normal;
    #ifdef USE_INSTANCING
      axis = mat3(instanceMatrix) * axis;
    #endif
    cabN = normalize(normalMatrix * axis) * basis;
    cabV = -mvPosition.xyz * basis;`);
  shader.fragmentShader = WINDOWS + shader.fragmentShader;
}

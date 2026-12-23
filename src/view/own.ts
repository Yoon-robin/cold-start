import * as THREE from 'three';
import { CAR } from '../sim/car.ts';
import type { Drive } from '../sim/drive.ts';
import { hash, lerp } from '../sim/random.ts';
import { buildHeadlamps, buildShade, buildShell, buildTails, buildWheel, MOST_ROLL, poseWheel } from './sedan.ts';

const TAIL = new THREE.Color(1.9, 0.05, 0.03), HEADLAMP = new THREE.Color(5, 4.4, 3.4);

// 같은 작은 잡음 무늬를 멀리서는 나무 실루엣에, 가까이서는 소금과 눈 알갱이에 써요.
function createGrain(): THREE.DataTexture {
  const data = new Uint8Array(128 * 128);
  for (let i = 0; i < data.length; i++) data[i] = hash(i, 7, 19) * 256;
  const texture = new THREE.DataTexture(data, 128, 128, THREE.RedFormat);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

// 반사 방향은 세계 기준으로 두고, 길가의 실제 전등만 카메라 좌표에서 더해요.
const REFLECTION = /* glsl */ `
  vec3 ray = reflect(-geometryViewDir, normal);
  vec3 r = ray * mat3(viewMatrix);
  float edge = 1. - saturate(dot(normal, geometryViewDir));
  float fresnel = .12 + .72 * edge * edge * edge * edge;
  float bearing = atan(r.z, r.x) / 6.283185 + vBody.z * .027 + vBody.x * .044;
  float trees = texture2D(grain, vec2(bearing, .6)).r;
  float tips = texture2D(grain, vec2(bearing * 5., .3 + r.y * .46)).r;
  float ridge = .144 + .29 * trees + .18 * tips;
  float sky = smoothstep(ridge - .065, ridge + .05, r.y);
  #if NUM_DIR_LIGHTS > 0
    // 터널에서는 달빛이 사라지는 만큼 나무 대신 천장과 벽 띠가 비쳐요.
    float moon = saturate(directionalLights[0].color.b * 10.);
    sky = mix(.32 + .42 * smoothstep(.23, .26, r.y), sky, moon);
  #endif
  float bank = 1. - smoothstep(-.14, -.035, r.y);
  float rail = 1. - smoothstep(.009, .041, abs(r.y + .19));
  vec3 night = vec3(.009, .014, .021) + vec3(.145, .219, .33) * sky * (1. - .91 * max(r.y, 0.));
  night += vec3(.11, .141, .18) * bank * (1. + r.y * .87 - rail * .57);
  vec3 glint = vec3(0.);
  #if NUM_POINT_LIGHTS > 0
    for (int i = 0; i < NUM_POINT_LIGHTS; i++) {
      if (pointLights[i].distance < 2.) continue;
      vec3 d = pointLights[i].position + vViewPosition;
      float d2 = dot(d, d);
      vec3 light = pointLights[i].color / (9. + d2);
      vec3 delta = ray - d * inversesqrt(max(d2, .01));
      float miss = dot(delta, delta);
      float spot = 1. / (1. + miss * 90.);
      float rise = dot(delta, viewMatrix[1].xyz);
      float streak = 1. / (1. + 13. * miss + 760. * rise * rise);
      glint += light * (spot * spot * 6. + 1.15 * streak + .38 / (1. + 10. * miss));
      night += light * (.014 + .17 * bank + .098 * sky * (1. - r.y)) * (1. + .6 * r.y);
    }
  #endif
  vec3 up = normal * mat3(viewMatrix);
  outgoingLight += diffuseColor.rgb * (.182 + .13 * up.y);
  float coat = vGloss;
  if (vGloss > 1.25 && abs(vBody.x) < .8) {
    // 투명한 면을 겹쳐 그리지 않고 시선이 뒷창과 머리받침을 지나는 자리를 찾아요.
    vec3 view = normalize(vSight);
    vec3 farSide = vBody - view * 1.24;
    float window = 1. - smoothstep(.135, .21, abs(farSide.y - 1.11));
    float seat = 0.;
    for (int j = 0; j < 2; j++) {
      vec3 q = vBody - vec3(float(j) * .72 - .36, 1.088, .075);
      q -= view * max(dot(q, view), 0.);
      vec3 pad = abs(q) - vec3(.097, .052, .039);
      vec3 back = abs(q + vec3(0., .21, .03)) - vec3(.163, .092, .049);
      float gap = min(length(max(pad, 0.)), length(max(back, 0.)));
      seat = max(seat, 1. - smoothstep(.023, .062, gap));
    }
    outgoingLight = outgoingLight * .45 + (1. - .83 * seat) * window * (vec3(.004, .006, .01) + .073 * night);
    coat = .91;
  }
  if (vGloss > .69 && vGloss < 1.1 && vBody.y < .8 && (abs(vBody.x) > .56 || abs(vBody.z) > 1.9)) {
    vec2 uv = vec2(vBody.z - abs(vBody.x) * smoothstep(1.45, 1.95, abs(vBody.z)) * sign(vBody.z), vBody.y);
    float behind = min(abs(vBody.z + .76), abs(vBody.z - 1.82));
    float spray = max(0., 1. - 2.15 * behind);
    float dust = texture2D(grain, vec2(uv.x * .36 - uv.y * .32, uv.y * .77)).r;
    float speck = texture2D(grain, uv * vec2(1.63, 2.1)).r;
    float salt = smoothstep(.26, .59, .47 + .175 * spray - vBody.y + dust * .32 + speck * .22);
    outgoingLight += salt * vec3(.037, .039, .044) * (.13 + .68 * speck + .24 * spray);
    coat *= 1. - .84 * salt;
  }
  if (vGloss < .01 && vBody.y > .88 && diffuseColor.r > .12) {
    outgoingLight *= .74 + .43 * texture2D(grain, vBody.xz * 1.35).r;
  }
  outgoingLight += coat * fresnel * (night + glint);
  if (abs(vBody.x) < .12 && abs(vBody.z) < .32 && vBody.y < .32) {
    // 바퀴는 굴러도 바퀴집이 드리우는 그늘은 위에 남아요.
    outgoingLight *= 1. - .69 * smoothstep(.09, .29, vAxleHeight);
  }
`;

/** 카메라가 차를 따라 돌 때 차까지 흐려지지 않게, 차 안처럼 투명도를 0으로 남겨요(post.ts). */
function keepSharp<T extends THREE.Material>(material: T, kind: 'coat' | 'shade' | 'lamp' = 'lamp'): T {
  const grain = kind === 'coat' ? createGrain() : null;
  material.onBeforeCompile = (shader) => {
    if (grain) {
      const varying = 'varying vec3 vBody, vSight; varying float vGloss, vAxleHeight;\n';
      shader.uniforms.grain = { value: grain };
      shader.vertexShader = varying + 'attribute float gloss;\n' + shader.vertexShader.replace('#include <project_vertex>',
        '#include <project_vertex>\n vBody = position; vAxleHeight = (mat3(modelMatrix) * position).y; vGloss = gloss; vSight = -mvPosition.xyz * mat3(modelViewMatrix);');
      shader.fragmentShader = varying + 'uniform sampler2D grain;\n' + shader.fragmentShader.replace('#include <opaque_fragment>', REFLECTION + '\n#include <opaque_fragment>');
    }
    const shadow = kind === 'shade' ? 'if (gl_FragColor.a < .01) discard; gl_FragColor.rgb = vec3(gl_FragColor.a);' : '';
    shader.fragmentShader = shader.fragmentShader.replace('#include <dithering_fragment>',
      `#include <dithering_fragment>\n${shadow} gl_FragColor.a = 0.;`);
  };
  material.customProgramCacheKey = () => `own-${kind}`;
  return material;
}

// 농도는 색으로 넘겨 바닥에 곱해요. 알파(깊이)는 바닥 것을 남겨야, 달릴 때 그늘진 자리만 또렷하게 멈춰 보이지 않아요.
function createShade(): THREE.Mesh {
  const material = keepSharp(new THREE.MeshBasicMaterial({
    vertexColors: true, transparent: true, depthWrite: false, fog: false,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    blending: THREE.CustomBlending, blendSrc: THREE.ZeroFactor, blendDst: THREE.OneMinusSrcColorFactor,
    blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
  }), 'shade');
  return new THREE.Mesh(buildShade(), material);
}

/** 다시 보여 줄 때 밖에서 본 내 차. 흔들리는 차체에 그대로 붙여 써요. */
export class Own {
  readonly group = new THREE.Group();
  private readonly red = keepSharp(new THREE.MeshBasicMaterial({ vertexColors: true }));
  private readonly white = keepSharp(new THREE.MeshBasicMaterial({ vertexColors: true }));
  private readonly shade = createShade();
  private readonly wheels: readonly THREE.Mesh[];
  private roll = 0;

  constructor() {
    const shell = keepSharp(new THREE.MeshLambertMaterial({ vertexColors: true }), 'coat'), wheel = buildWheel();
    this.wheels = Array.from({ length: 4 }, () => new THREE.Mesh(wheel, shell));
    for (const each of this.wheels) each.matrixAutoUpdate = false;
    this.shade.matrixAutoUpdate = false;
    this.group.add(new THREE.Mesh(buildShell(), shell), new THREE.Mesh(buildTails(), this.red),
      new THREE.Mesh(buildHeadlamps(), this.white), this.shade, ...this.wheels);
    this.group.visible = false;
  }

  // 차체가 기울거나 튀어도 그늘은 노면을 따라가야 눈 속으로 잘리지 않아요.
  private placeShade(drive: Drive): void {
    this.group.updateWorldMatrix(false, false);
    const m = this.group.matrixWorld.elements;
    const offset = (x: number, z: number) => drive.height(m[12] + m[0] * x + m[8] * z, m[14] + m[2] * x + m[10] * z)
      - (m[13] + m[1] * x + m[9] * z);
    const left = offset(-.8, 0), right = offset(.8, 0);
    const front = offset(0, -1.6), rear = offset(0, 1.6);
    this.shade.matrix.set(1, 0, 0, 0,
      (right - left) / 1.6, 1, (rear - front) / 3.2, (left + right + front + rear) * .25,
      0, 0, 1, 0, 0, 0, 0, 1);
  }

  /** beam은 전조등의 세기 0..1 */
  update(drive: Drive, beam: number, dt: number): void {
    const { car } = drive;
    this.placeShade(drive);
    this.roll = (this.roll + Math.min(MOST_ROLL, (car.vx * dt) / CAR.wheelRadius)) % (2 * Math.PI);
    for (const [i, each] of this.wheels.entries()) poseWheel(each.matrix, i, car.steer, this.roll);
    this.red.color.copy(TAIL).multiplyScalar(lerp(0.3, 3, car.brake));
    this.white.color.copy(HEADLAMP).multiplyScalar(beam);
  }
}

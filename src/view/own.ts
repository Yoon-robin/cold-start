import * as THREE from 'three';
import { CAR } from '../sim/car.ts';
import type { Drive } from '../sim/drive.ts';
import { hash, lerp } from '../sim/random.ts';
import { buildHeadlamps, buildShade, buildShell, buildTails, buildWheel, dent, MOST_ROLL, poseWheel } from './sedan.ts';

/** 가로등이 먼 곳에서 둘레의 빛이 남는 정도 */
const DUSK = 0.3;
const TAIL = new THREE.Color(1.9, 0.05, 0.03), HEADLAMP = new THREE.Color(5, 4.4, 3.4);

// 반사되는 나뭇가지를 매 화소마다 계산하지 않도록 잡음의 옆 채널에 그려 둬요.
function createGrain(): THREE.DataTexture {
  const data = new Uint8Array(256 * 256 * 2).fill(255);
  for (let i = 0; i < data.length; i += 2) data[i] = hash(i, 7, 19) * 256;
  for (let i = 0; i < 29; i++) {
    const x = Math.floor(hash(i, 1, 7) * 256), h = Math.floor(67 + 148 * hash(i, 2, 9));
    for (let y = 0; y < h; y++) {
      const d = h - y, w = .6 + d * .105 * (.38 + .62 * (d % 13) / 13 + .36 * hash(i, y, 3));
      for (let j = -Math.floor(w); j <= w; j++) data[(y * 256 + ((x + j) & 255)) * 2 + 1] = 14;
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
    float grainy = texture2D(grain, vBody.xz * .8).r;
    float melt = smoothstep(.025, .145, margin + .11 * (grainy - .5));
    outgoingLight *= (.53 + .47 * melt) * (.7 + .56 * grainy);
  }
  if (vGloss > 0.) {
  vec3 ray = reflect(-geometryViewDir, normal);
  vec3 r = ray * mat3(viewMatrix);
  float edge = 1. - saturate(dot(normal, geometryViewDir));
  float fresnel = .083 + .72 * edge * edge * edge * edge;
  float bearing = atan(r.z, r.x) * .477465 + vBody.z * .018 + vBody.x * .022;
  // 겨울 길을 달린 칠은 뿌예서 비친 가지가 또렷하지 않아요.
  float sky = texture2D(grain, vec2(bearing, clamp(r.y, .02, .97)), 2.6).g * smoothstep(.04, .23, r.y);
  #if NUM_DIR_LIGHTS > 0
    // 터널에서는 달빛이 사라지는 만큼 나무 대신 천장과 벽 띠가 비쳐요.
    float moon = saturate(directionalLights[0].color.b * 10.);
    sky = mix(.32 + .42 * smoothstep(.23, .26, r.y), sky, moon);
  #endif
  float bank = 1. - smoothstep(-.14, -.035, r.y);
  float rail = 1. - smoothstep(.009, .041, abs(r.y + .19));
  vec3 night = vec3(.002, .003, .0045) + vec3(.036, .052, .074) * sky * (1. - .74 * max(r.y, 0.));
  night += vec3(.03, .035, .041) * bank * (1. + r.y * .87 - rail * .78);
  // 눈밭과 뿌연 하늘도 가로등 색으로 물들어서, 비친 모습이 푸르게 남으면 차만 오려 붙인 것 같아요.
  night *= mix(vec3(1.), air / dot(air, vec3(.3, .59, .11)), .7);
  vec3 glint = vec3(0.);
  #if NUM_POINT_LIGHTS > 0
    for (int i = 0; i < NUM_POINT_LIGHTS; i++) {
      if (pointLights[i].distance < 2.) continue;
      vec3 d = pointLights[i].position + vViewPosition;
      float d2 = dot(d, d);
      vec3 light = pointLights[i].color / (9. + d2);
      vec3 delta = ray - d * inversesqrt(max(d2, .01));
      float miss = dot(delta, delta);
      float spot = 1. / (1. + miss * 210.);
      float rise = dot(delta, viewMatrix[1].xyz);
      float streak = 1. / (1. + 19. * miss + 1500. * rise * rise);
      glint += light * (spot * spot * 14. + 1.6 * streak + .21 / (1. + 12. * miss));
      night += light * (.004 + .19 * bank + .073 * sky * (1. - r.y)) * (1. + .6 * r.y);
    }
  #endif
  float coat = vGloss;
  if (vGloss > 1.25 && vGloss < 1.4) {
    // 유리를 겹쳐 그리지 않고 시선이 반대편 창과 두 줄의 머리받침을 지나는 자리를 찾아요.
    vec3 view = normalize(vSight);
    vec2 exitAt = (vBody.xz * sign(view.xz) + vec2(.7, 1.) + vec2(0., -.22 * sign(view.z))) / max(abs(view.xz), .001);
    vec3 farSide = vBody - view * min(exitAt.x, exitAt.y);
    float window = (1. - smoothstep(.125, .18, abs(farSide.y - 1.105))) * smoothstep(.035, .055, abs(farSide.z - .22));
    float seat = 0.;
    for (int j = 0; j < 4; j++) {
      vec3 q = vBody - vec3(j < 2 ? -.36 : .36, 1.129, j % 2 == 0 ? .045 : .87);
      q -= view * max(dot(q, view), 0.);
      vec3 pad = abs(q) - vec3(.092, .049, .044);
      vec3 back = abs(q + vec3(0., .217, .03)) - vec3(.172, .105, .065);
      float gap = min(length(max(pad, 0.)), length(max(back, 0.)));
      seat = max(seat, 1. - smoothstep(.023, .039, gap));
    }
    outgoingLight = (1. - .93 * seat) * (.004 + air * window * vec3(.041, .039, .036));
    float wire = abs(abs(r.y - 1.14 * r.x) - .036);
    night *= .38 + .62 * smoothstep(.002, .012, wire);
    vec2 uv = vPanel * vec2(1.3, .66);
    float dust = texture2D(grain, uv * .15).r;
    float ice = texture2D(grain, uv * .85).r;
    float rim = min(border.x * 1.8, border.y);
    if (vBody.z < -.3 && abs(vBody.x) < .69) {
      rim = min(rim, .795 - length(vec2(abs(uv.x - .65) - .31, uv.y + .088)));
    }
    // 테두리를 따라 고르게 끼면 만화의 외곽선처럼 보여요. 두 변이 만나는 구석과 아래에만 얼룩덜룩하게 남겨요.
    float nook = smoothstep(.62, .12, length(vec2(border.x * 1.3, vPanel.y)));
    float frost = (1. - smoothstep(.0, .11, rim + .2 * dust + .13 * ice - .14)) * smoothstep(.1, .8, nook + .5 * dust - .15);
    outgoingLight += (air * vec3(.03, .037, .044) + .9 * night) * frost * (.34 + ice);
    coat = (1. - .77 * frost) * smoothstep(0., .024, margin);
    if (vBody.z > .9) {
      float line = abs(fract(vPanel.y * 12.) - .5);
      coat *= .69 + .31 * smoothstep(.01, .11, line);
    }
  }
  if (vGloss > 1.1 && vGloss < 1.2) {
    float fold = 1. - smoothstep(.004, .053, abs(vPanel.y - .694));
    outgoingLight *= .79 + 1.4 * fold;
    outgoingLight += fold * (.044 * air + .21 * night);
  }
  if (vGloss > .69 && vGloss < 1.2 && vBody.y < .8 && (abs(vBody.x) > .56 || abs(vBody.z) > 1.9)) {
    // 옆면에서 앞뒤로 돌아가는 길이를 그대로 따라가요. 도중에 접히면 모서리에 거울처럼 비친 물결이 생겨요.
    vec2 uv = vec2(vBody.z + (.82 - abs(vBody.x)) * smoothstep(0., 1.2, abs(vBody.z)) * sign(vBody.z), vBody.y);
    // 앞뒤 면의 왼쪽과 오른쪽이 같은 얼룩으로 마주 보지 않게 어긋내요.
    float apart = vBody.x * .14;
    float behind = min(abs(vBody.z + .76), abs(vBody.z - 1.82));
    float spray = max(0., 1. - 2.15 * behind);
    float dust = texture2D(grain, vec2(uv.x * .052 - uv.y * .14, uv.y * .14 + apart * .2)).r;
    float speck = texture2D(grain, (uv + vec2(0., apart)) * vec2(.72, .91)).r;
    float drip = texture2D(grain, vec2(uv.x * .38 + uv.y * .014, uv.y * .024 + apart)).r;
    float salt = smoothstep(.05, .34, .264 + .17 * spray - uv.y + dust * .24 + speck * .19 + drip * .15);
    outgoingLight *= .77 + .23 * dust + .2 * drip;
    outgoingLight += air * salt * vec3(.051, .052, .054) * (.13 + .67 * speck + .29 * dust);
    coat *= 1. - .88 * salt;
  }
  outgoingLight += coat * fresnel * (night + glint);
  }
  if (vBody.z > 1.8 && vBody.y < .64) {
    vec2 d = (vec2(abs(vBody.x), vBody.y) - vec2(.67, .589)) * vec2(6.3, 11.);
    // 등은 뒤를 봐서 옆면으로 돌아가며 옅어져요.
    outgoingLight += tail * (.155 / (1. + dot(d, d) * 2.3)) * smoothstep(1.85, 2.16, vBody.z) * smoothstep(.64, .59, vBody.y);
  }
  if (abs(vBody.x) < .12 && abs(vBody.z) < .32 && vBody.y < .32) {
    // 바퀴는 굴러도 바퀴집이 드리우는 그늘은 위에 남아요.
    outgoingLight *= (.22 + .78 * smoothstep(-.31, -.19, vAxleHeight)) * (1. - .85 * smoothstep(.06, .28, vAxleHeight));
  }
`;

/** 카메라가 차를 따라 돌 때 차까지 흐려지지 않게, 차 안처럼 투명도를 0으로 남겨요(post.ts). */
function keepSharp<T extends THREE.Material>(material: T, kind: 'coat' | 'shade' | 'lamp' = 'lamp', uniforms: Record<string, THREE.IUniform> = {}): T {
  const grain = kind === 'coat' ? createGrain() : null;
  material.onBeforeCompile = (shader) => {
    if (grain) {
      const varying = 'varying vec3 vBody, vSight; varying vec2 vPanel; varying float vGloss, vAxleHeight;\n';
      Object.assign(shader.uniforms, uniforms, { grain: { value: grain } });
      shader.vertexShader = varying + 'attribute float gloss;\n' + shader.vertexShader.replace('#include <project_vertex>',
        '#include <project_vertex>\n vPanel = uv; vBody = position; vAxleHeight = (mat3(modelMatrix) * position).y; vGloss = gloss; vSight = -mvPosition.xyz * mat3(modelViewMatrix);');
      shader.fragmentShader = varying + 'uniform sampler2D grain; uniform vec3 tail; uniform vec3 air;\n' + shader.fragmentShader.replace('#include <opaque_fragment>', REFLECTION + '\n#include <opaque_fragment>');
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
  /** 부딪히면 찌그러지는 것과 멀쩡할 때의 모양 */
  private readonly front: { mesh: THREE.Mesh; whole: THREE.BufferGeometry }[];
  private roll = 0;
  /** 둘레에서 차에 고르게 닿는 빛 */
  private readonly air = { value: new THREE.Color() };

  constructor() {
    const shell = keepSharp(new THREE.MeshLambertMaterial({ vertexColors: true }), 'coat', { tail: { value: this.red.color }, air: this.air }), wheel = buildWheel();
    this.wheels = Array.from({ length: 4 }, () => new THREE.Mesh(wheel, shell));
    for (const each of this.wheels) each.matrixAutoUpdate = false;
    this.shade.matrixAutoUpdate = false;
    this.front = [new THREE.Mesh(buildShell(), shell), new THREE.Mesh(buildHeadlamps(), this.white)].map((mesh) => ({ mesh, whole: mesh.geometry }));
    this.group.add(...this.front.map(({ mesh }) => mesh), new THREE.Mesh(buildTails(), this.red), this.shade, ...this.wheels);
    this.group.visible = false;
  }

  /** 정면으로 박은 자리(at, m)와 세기(0..1)만큼 앞을 찌그러뜨려요. 0이면 멀쩡한 차로 되돌려요. */
  crumple(at: number, amount: number): void {
    for (const { mesh, whole } of this.front) {
      if (mesh.geometry !== whole) mesh.geometry.dispose();
      mesh.geometry = amount ? dent(whole, at, amount) : whole;
    }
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

  /** beam은 전조등의 세기, lit은 등불이 차에 닿는 정도 0..1, tint는 둘레 빛의 색(밝기 1)이에요. */
  update(drive: Drive, beam: number, lit: number, tint: THREE.Color, dt: number): void {
    const { car } = drive;
    // 등불이 먼데 그대로면 창과 옆선만 스스로 빛나는 것처럼 떠요.
    this.air.value.copy(tint).multiplyScalar(lerp(DUSK, 1, lit));
    this.placeShade(drive);
    this.roll = (this.roll + Math.min(MOST_ROLL, (car.vx * dt) / CAR.wheelRadius)) % (2 * Math.PI);
    for (const [i, each] of this.wheels.entries()) poseWheel(each.matrix, i, car.steer, this.roll);
    this.red.color.copy(TAIL).multiplyScalar(lerp(0.3, 3, car.brake));
    this.white.color.copy(HEADLAMP).multiplyScalar(beam);
  }
}

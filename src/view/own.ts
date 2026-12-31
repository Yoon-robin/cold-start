import * as THREE from 'three';
import { CAR } from '../sim/car.ts';
import { NUMBERS, PAINTS } from '../net/paints.ts';
import type { Drive } from '../sim/drive.ts';
import { hash, lerp, smoothstep } from '../sim/random.ts';
import { buildDriver, buildHeadlamps, buildShade, buildOwnShell, buildPlates, buildTails, buildWheel, dent, MOST_ROLL, MY_NUMBER, poseWheel, repaint, SUNK } from './sedan.ts';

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
    float grainy = texture2D(grain, vBody.xz * .8).r;
    float clump = texture2D(grain, vBody.xz * .047).r;
    float melt = smoothstep(.063, .15, margin + .24 * (clump - .53) + .16 * (grainy - .5));
    if (melt < .06) discard;
    outgoingLight *= (.49 + .51 * melt) * (.65 + .47 * grainy + .23 * clump);
  }
  if (vGloss > 0.) {
    vec3 ray = reflect(-geometryViewDir, normal);
    vec3 r = ray * mat3(viewMatrix);
    float edge = 1. - saturate(dot(normal, geometryViewDir));
    float fresnel = .053 + .8 * edge * edge * edge * edge * edge;
    float bearing = atan(r.z, r.x) * .477465 + vBody.z * .018 + vBody.x * .022;
    // 겨울 길을 달린 칠은 뿌예서 비친 가지가 또렷하지 않아요.
    float sky = texture2D(grain, vec2(bearing, clamp(.85 * r.y, .02, .97)), 1.).g * smoothstep(.04, .23, r.y);
    #if NUM_DIR_LIGHTS > 0
      // 터널에서는 달빛이 사라지는 만큼 나무 대신 천장과 벽 띠가 비쳐요.
      float moon = saturate(directionalLights[0].color.b * 40.);
      sky = mix(.32 + .42 * smoothstep(.23, .26, r.y), sky, moon);
    #endif
    // bearing은 한 바퀴에 3만큼 돌아요. 물결 수가 정수가 아니면 이음매에서 비친 땅이 칼로 자른 듯 끊겨요.
    float horizon = r.y + .031 * sin(14.66077 * bearing) + .018 * vBody.y;
    float bank = 1. - smoothstep(-.127, -.062, horizon);
    float rail = 1. - smoothstep(.01, .048, abs(horizon + .206));
    vec3 night = vec3(.002, .0023, .0027) + vec3(.034, .038, .045) * sky * (1. - .74 * max(r.y, 0.));
    night += vec3(.038, .041, .046) * bank * (1. + r.y * .87 - rail * .78);
    // 눈밭과 뿌연 하늘도 가로등 색으로 물들어서, 비친 모습이 푸르게 남으면 차만 오려 붙인 것 같아요.
    night *= mix(vec3(1.), air / dot(air, vec3(.3, .59, .11)), .37);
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
        night += light * (.001 + .21 * bank * (1. - .82 * rail) + .071 * sky * (1. - r.y)) * (1. + .6 * r.y);
      }
    #endif
    float coat = vGloss;
    if (vGloss > .98 && vGloss < 1.2 && vBody.y > .81 && dot(normal, viewMatrix[1].xyz) > .58) {
      float melt = texture2D(grain, vBody.xz * .78).r;
      float bead = smoothstep(.73, .98, melt);
      glint *= .96 + bead * 1.7;
      outgoingLight += bead * (.009 * air + .041 * lamps);
    }
    if (vGloss > 1.2 && vGloss < 1.25) {
      outgoingLight += (.004 * air + .054 * lamps) * (1. - smoothstep(.05, .43, abs(vPanel.y - .55)));
    }
    if (vGloss > 1.45) {
      night += air * (.013 + .21 * (1. - smoothstep(-.14, -.04, r.y + .22 * (vPanel.y - .5))));
      coat = 2.6;
    }
    if (vGloss > 1.25 && vGloss < 1.4) {
      outgoingLight = vec3(.0005, .001, .0013);
      diffuseColor.a = .55 * (1. - fresnel);
      float wire = abs(abs(r.y - 1.14 * r.x) - .036);
      night *= .24 + .56 * smoothstep(.002, .012, wire);
      float high = smoothstep(.25, .99, vPanel.y);
      night += vec3(.018, .021, .026) * high * (.15 + sky);
      if (vBody.z < -.34 && abs(vBody.x) < .665) night *= .76;
      vec2 uv = vPanel * vec2(1.3, .66);
      float dust = texture2D(grain, uv * .15).r;
      float ice = texture2D(grain, uv * .85).r;
      float rim = min(border.x * 1.8, border.y) * 1.65;
      if (vBody.z < -.3 && abs(vBody.x) < .69) {
        rim = min(rim, .795 - length(vec2(abs(uv.x - .65) - .31, uv.y + .088)));
      }
      // 테두리를 따라 고르게 끼면 만화의 외곽선처럼 보여요. 두 변이 만나는 구석과 아래에만 얼룩덜룩하게 남겨요.
      float nook = 1. - smoothstep(.12, .62, length(vec2(border.x * 1.3, vPanel.y)));
      float frost = (1. - smoothstep(.0, .11, rim + .12 * dust + .081 * ice - .092)) * smoothstep(.1, .8, nook + .5 * dust - .15);
      outgoingLight += (air * vec3(.024, .031, .04) + .27 * night) * frost * (.34 + ice);
      coat = 1.12 * (1. - .77 * frost) * smoothstep(0., .024, margin);
      diffuseColor.a *= (1. - frost) * smoothstep(.002, .022, margin);
      if (vBody.z > .9 && abs(vBody.x) < .675) {
        float line = abs(fract(vPanel.y * 12.) - .5);
        float heat = (1. - smoothstep(.01, .094, line)) * smoothstep(.021, .07, margin);
        night += vec3(.007, .009, .013) * high;
        coat *= 1. - .31 * heat;
        diffuseColor.a *= 1. - .32 * heat;
      }
    }
    if (vGloss > 1.1 && vGloss < 1.2) {
      float fold = 1. - smoothstep(.001, .021, abs(vPanel.y - .713));
      outgoingLight *= .67 + 1.4 * fold;
      outgoingLight += fold * (.007 * air + .15 * night + lamps * .34 / (1. + 1.2 * vBody.z * vBody.z));
      outgoingLight += vec3(.0035, .004, .005) * (.25 + lamps.r) * smoothstep(.32, .81, vBody.y);
    }
    if (vGloss > .69 && vGloss < 1.2 && vBody.y < .8 && (abs(vBody.x) > .56 || abs(vBody.z) > 1.9)) {
      // 옆면에서 앞뒤로 돌아가는 길이를 그대로 따라가요. 도중에 접히면 모서리에 거울처럼 비친 물결이 생겨요.
      vec2 uv = vec2(vBody.z + (.82 - abs(vBody.x)) * smoothstep(0., 1.2, abs(vBody.z)) * sign(vBody.z), vBody.y);
      // 앞뒤 면의 왼쪽과 오른쪽이 같은 얼룩으로 마주 보지 않게 어긋내요.
      float apart = vBody.x * .14;
      float trail = uv.x - (uv.x < 1.33 ? -.86 : 1.72);
      float wake = smoothstep(-.13, .035, trail) * (1. - smoothstep(.06, 1.22, trail));
      vec2 swept = vec2(uv.x, uv.y - .19 * trail + apart * .12);
      float dust = texture2D(grain, swept * vec2(.022, .18)).r;
      float speck = texture2D(grain, swept * vec2(.62, 1.2)).r;
      float drip = texture2D(grain, vec2(uv.x * .37 + uv.y * .009, uv.y * .027 + apart)).r;
      // 뒤로 갈수록 말려 든 눈안개가 높이까지 말라붙어요. 꽁무니는 트렁크 턱까지 뿌예요.
      float tail_ = smoothstep(.4, 2.1, uv.x);
      float salt = smoothstep(.0, .3, .27 + wake * .25 + tail_ * .13 - uv.y + dust * .2 + speck * .133 + drip * .038);
      float film = (.34 + .24 * tail_ + .5 * wake) * (1. - smoothstep(.4, .86, uv.y)) * (.45 + .6 * dust + .3 * drip);
      float crust = min(1., max(salt * (.34 + .36 * speck + .4 * dust), film * (.7 + .3 * speck)));
      outgoingLight *= 1. - .55 * crust;
      outgoingLight += (air * vec3(.05, .053, .057) + lamps * .3) * crust;
      coat *= 1. - .9 * max(salt, film);
    }
    outgoingLight += coat * (1. - .85 * vSpokes) * fresnel * (night + glint);
  }
  #ifdef FLIP_SIDED
    outgoingLight = vec3(.0006, .0011, .0013);
    diffuseColor.a = .315;
  #endif
  #ifdef DOUBLE_SIDED
    if (!gl_FrontFacing) outgoingLight = vec3(.001);
  #endif
  if (vBody.z > 2.131 && abs(vBody.x) < .185 && vBody.y > .6 && vBody.y < .772) {
    vec2 d = vec2(abs(vBody.x) - .105, .775 - vBody.y);
    float bulb = 1. / (1. + 180. * dot(d, d));
    outgoingLight += vec3(1., .79, .51) * bulb * (diffuseColor.rgb * .81 + .015);
  }
  if (vBody.z > 1.8 && vBody.y < .64) {
    vec2 d = (vec2(abs(vBody.x), vBody.y) - vec2(.67, .589)) * vec2(6.3, 11.);
    // 등은 뒤를 봐서 옆면으로 돌아가며 옅어져요.
    outgoingLight += tail * (.18 / (1. + dot(d, d) * 2.3)) * smoothstep(1.85, 2.16, vBody.z) * (1. - smoothstep(.59, .64, vBody.y));
  }
  if (abs(vBody.x) < .12 && abs(vBody.z) < .32 && vBody.y < .32) {
    // 바퀴는 굴러도 바퀴집이 드리우는 그늘은 위에 남아요.
    outgoingLight *= (.26 + .74 * smoothstep(-.31, -.19, vAxleHeight)) * (1. - .83 * smoothstep(.08, .29, vAxleHeight));
    float radius = length(vBody.yz), dried = texture2D(grain, vBody.yz * 1.7).r;
    if (radius > .204) {
      float sidewall = smoothstep(.204, .221, radius) * (1. - smoothstep(.26, .288, radius));
      outgoingLight += vec3(.003, .0035, .004) * sidewall * (1. + .18 * cos(radius * 508.));
      // 타이어 옆면에 말라붙은 눈 녹은 물
      outgoingLight += air * .02 * dried * (1. - smoothstep(.22, .29, radius));
    }
  }
`;

/** 빨리 구르는 휠은 셔터가 열린 동안 홈이 여러 번 지나가요. 홈의 색과 그늘과 깊이가 한 바퀴로 번져서 매끈한 접시처럼 보여요. */
const SMEAR = /* glsl */ `
  float hub = length(position.yz), smear = position.x > .06 && position.x < .12 && hub > .02 && hub < .1835 ? spin : 0.;
  vSpokes = smear * smoothstep(.09, .112, hub) * (1. - smoothstep(.165, .18, hub));
  #if defined(USE_COLOR) || defined(USE_COLOR_ALPHA)
    vColor.rgb = mix(vColor.rgb, vec3(.11, .126, .137), vSpokes);
  #endif`;

/** 카메라가 차를 따라 돌 때 차까지 흐려지지 않게, 차 안처럼 투명도를 0으로 남겨요(post.ts). */
function keepSharp<T extends THREE.Material>(material: T, kind: 'coat' | 'glass' | 'shade' | 'lamp' = 'lamp', uniforms: Record<string, THREE.IUniform> = {}): T {
  material.onBeforeCompile = (shader) => {
    if (uniforms.grain) {
      const varying = 'varying vec3 vBody; varying vec2 vPanel; varying float vGloss, vAxleHeight, vSpokes;\n';
      Object.assign(shader.uniforms, uniforms);
      shader.vertexShader = varying + 'attribute float gloss; uniform float spin;\n' + shader.vertexShader
        .replace('#include <color_vertex>', '#include <color_vertex>\n' + SMEAR)
        .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\n objectNormal = normalize(mix(objectNormal, vec3(1., position.yz * 1.6), smear));')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\n transformed.x = mix(position.x, .113 - .01 * smoothstep(.1, .18, hub), smear * .85);')
        .replace('#include <project_vertex>',
          '#include <project_vertex>\n vPanel = uv; vBody = position; vAxleHeight = (mat3(modelMatrix) * position).y; vGloss = gloss;');
      shader.fragmentShader = varying + 'uniform sampler2D grain; uniform vec3 tail; uniform vec3 air;\n' + shader.fragmentShader.replace('#include <opaque_fragment>', REFLECTION + '\n#include <opaque_fragment>');
    }
    const shadow = kind === 'shade' ? 'if (gl_FragColor.a < .01) discard; gl_FragColor.rgb = vec3(gl_FragColor.a);' : '';
    if (kind !== 'glass') shader.fragmentShader = shader.fragmentShader.replace('#include <dithering_fragment>',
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

// 차체가 기울거나 튀어도 그늘은 노면을 따라가야 눈 속으로 잘리지 않아요.
function placeShade(car: THREE.Object3D, shade: THREE.Mesh, drive: Drive): void {
  car.updateWorldMatrix(false, false);
  const m = car.matrixWorld.elements;
  const offset = (x: number, z: number) => drive.height(m[12] + m[0] * x + m[8] * z, m[14] + m[2] * x + m[10] * z)
    - (m[13] + m[1] * x + m[9] * z);
  const left = offset(-.8, 0), right = offset(.8, 0);
  const front = offset(0, -1.6), rear = offset(0, 1.6);
  shade.matrix.set(1, 0, 0, 0,
    (right - left) / 1.6, 1, (rear - front) / 3.2, (left + right + front + rear) * .25,
    0, 0, 1, 0, 0, 0, 0, 1);
}

/** 앞을 찌그러뜨리는 것 가운데 번호판의 차례 */
const PLATES = 4;

/** 다시 보여 줄 때 밖에서 본 내 차. 흔들리는 차체에 그대로 붙여 써요. */
export class Own {
  readonly group = new THREE.Group();
  private readonly red = keepSharp(new THREE.MeshBasicMaterial({ vertexColors: true }));
  private readonly white = keepSharp(new THREE.MeshBasicMaterial({ vertexColors: true }));
  private readonly shade = createShade();
  private readonly tails = new THREE.Mesh(buildTails(), this.red);
  private readonly wheels: readonly THREE.Mesh[];
  /** 부딪히면 찌그러지는 것과 멀쩡할 때의 모양 */
  private readonly front: { mesh: THREE.Mesh; whole: THREE.BufferGeometry; readonly bare: THREE.BufferGeometry }[];
  private seat: number | null = null;
  private roll = 0;
  /** 휠의 홈이 구르며 번져 보이는 정도 0..1 */
  private readonly spin = { value: 0 };
  readonly driver: THREE.Mesh;
  /** 둘레에서 차에 고르게 닿는 빛 */
  private readonly air = { value: new THREE.Color() };

  constructor() {
    const { body, cabin, glass } = buildOwnShell(), wheel = buildWheel();
    const uniforms = { tail: { value: this.red.color }, air: this.air, spin: this.spin, grain: { value: createGrain() } };
    const shell = keepSharp(new THREE.MeshLambertMaterial({ vertexColors: true }), 'coat', uniforms);
    const frame = keepSharp(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), 'coat', uniforms);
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
    this.front = [new THREE.Mesh(body, shell), new THREE.Mesh(cabin, frame), windows, new THREE.Mesh(buildHeadlamps(), this.white), new THREE.Mesh(buildPlates(MY_NUMBER), shell)].map((mesh) => ({ mesh, whole: mesh.geometry, bare: mesh.geometry }));
    this.driver = new THREE.Mesh(buildDriver(), frame);
    this.group.add(this.driver, ...this.front.map(({ mesh }) => mesh), this.tails, this.shade, ...this.wheels);
    this.group.visible = false;
    this.group.position.y = -SUNK;
  }

  /** 방의 자리(0..7)에 맞는 칠과 번호로 바꿔요. null이면 본래 차예요. */
  paint(seat: number | null): void {
    if (seat === this.seat) return;
    this.seat = seat;
    this.crumple(0, 0);
    for (const [i, part] of this.front.entries()) part.mesh.geometry = part.whole = this.dress(i, seat);
  }

  // 칠은 차체와 창틀에만 있어요.
  private dress(i: number, seat: number | null): THREE.BufferGeometry {
    const { bare } = this.front[i];
    if (seat === null) return bare;
    return i < 2 ? repaint(bare, PAINTS[seat]) : i === PLATES ? buildPlates(NUMBERS[seat]) : bare;
  }

  /** 나란히 세울 다른 자리의 차. 재질과 모양을 내 차와 함께 써서 따로 버릴 것이 없어요. pose는 세울 자리예요. */
  buildTwin(seat: number, pose: THREE.Matrix4, drive: Drive): THREE.Group {
    const twin = new THREE.Group(), shade = new THREE.Mesh(this.shade.geometry, this.shade.material);
    twin.applyMatrix4(pose);
    twin.position.y -= SUNK;
    for (const [i, { mesh }] of this.front.entries()) {
      const part = new THREE.Mesh(this.dress(i, seat), mesh.material);
      part.renderOrder = mesh.renderOrder;
      twin.add(part);
    }
    for (const [i, { geometry, material }] of this.wheels.entries()) {
      const wheel = new THREE.Mesh(geometry, material);
      wheel.matrixAutoUpdate = false;
      poseWheel(wheel.matrix, i, 0, i);
      twin.add(wheel);
    }
    shade.matrixAutoUpdate = false;
    twin.add(new THREE.Mesh(this.tails.geometry, this.red), shade);
    placeShade(twin, shade, drive);
    return twin;
  }

  /** 정면으로 박은 자리(at, m)와 세기(0..1)만큼 앞을 찌그러뜨려요. 0이면 멀쩡한 차로 되돌려요. */
  crumple(at: number, amount: number): void {
    for (const { mesh, whole } of this.front) {
      if (mesh.geometry !== whole) mesh.geometry.dispose();
      mesh.geometry = amount ? dent(whole, at, amount) : whole;
    }
  }

  /** beam은 전조등의 세기, lit은 등불이 차에 닿는 정도 0..1, tint는 둘레 빛의 색(밝기 1)이에요. */
  update(drive: Drive, beam: number, lit: number, tint: THREE.Color, dt: number): void {
    const { car } = drive;
    // 등불이 먼데 그대로면 창과 옆선만 스스로 빛나는 것처럼 떠요.
    this.air.value.copy(tint).multiplyScalar(lerp(DUSK, 1, lit));
    placeShade(this.group, this.shade, drive);
    this.roll = (this.roll + Math.min(MOST_ROLL, (car.vx * dt) / CAR.wheelRadius)) % (2 * Math.PI);
    // 화면이 느리면 덜 빨라도 바퀴가 다 돌지 못해요(MOST_ROLL). 그만큼 번져 보이게 해요.
    // 화면이 고르지 않아도 깜박이지 않게 또렷해질 때는 서서히 해요.
    this.spin.value = Math.max(this.spin.value - dt * 10, smoothstep(6, 15, Math.abs(car.vx)), smoothstep(0.8, 1.5, (Math.abs(car.vx) * dt) / (CAR.wheelRadius * MOST_ROLL)));
    for (const [i, each] of this.wheels.entries()) poseWheel(each.matrix, i, car.steer, this.roll);
    this.red.color.copy(TAIL).multiplyScalar(lerp(0.3, 3, car.brake));
    this.white.color.copy(HEADLAMP).multiplyScalar(beam);
  }
}

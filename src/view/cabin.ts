import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CAR } from '../sim/car.ts';
import { clamp } from '../sim/random.ts';
import { Hands } from './hands.ts';
import { paint } from './textures.ts';

export const EYE = new THREE.Vector3(-0.37, 1.15, 0.3);
const GREEN = '#a8ffd0';

/** 옆모습(z, y)을 x 방향으로 이어 붙인 덩어리 */
function loft(xs: number[], profile: (x: number) => [z: number, y: number][]): THREE.BufferGeometry {
  const position: number[] = [], index: number[] = [];
  const rows = xs.map(profile), n = rows[0].length;
  xs.forEach((x, r) => rows[r].forEach(([z, y], i) => {
    position.push(x, y, z);
    if (r && i) { const d = r * n + i, c = d - 1, b = d - n, a = b - 1; index.push(a, c, b, b, c, d); }
  }));
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

const range = (from: number, to: number, n: number) => Array.from({ length: n + 1 }, (_, i) => from + ((to - from) * i) / n);

function beam(from: THREE.Vector3, to: THREE.Vector3, w: number, d: number): THREE.BufferGeometry {
  const length = from.distanceTo(to);
  const g = new THREE.CylinderGeometry(0.5, 0.5, length, 14);
  g.scale(w, 1, d);
  const turn = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.clone().sub(from).normalize());
  g.applyQuaternion(turn);
  const mid = from.clone().add(to).multiplyScalar(0.5);
  return g.translate(mid.x, mid.y, mid.z);
}

const SWEEP = (265 * Math.PI) / 180;
const needleTurn = (t: number) => SWEEP / 2 - clamp(t, 0, 1.03) * SWEEP;

function paintDials(): THREE.CanvasTexture {
  return paint(1024, 440, (g) => {
    g.fillStyle = '#020403'; g.fillRect(0, 0, 1024, 440);
    const dial = (cx: number, r: number, most: number, major: number, minor: number, label: (v: number) => string, unit: string, red = Infinity) => {
      for (let v = 0; v <= most + 1e-6; v += minor) {
        const a = -Math.PI / 2 - SWEEP / 2 + (v / most) * SWEEP;
        const isMajor = Math.abs(v / major - Math.round(v / major)) < 1e-6;
        g.strokeStyle = v >= red ? '#ff5a3c' : GREEN;
        g.lineWidth = isMajor ? 6 : 3;
        g.beginPath(); g.moveTo(cx + Math.cos(a) * r, 220 + Math.sin(a) * r); g.lineTo(cx + Math.cos(a) * (r - (isMajor ? 24 : 13)), 220 + Math.sin(a) * (r - (isMajor ? 24 : 13))); g.stroke();
        if (isMajor) {
          g.fillStyle = v >= red ? '#ff5a3c' : GREEN;
          g.font = '600 33px "Helvetica Neue", Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
          g.fillText(label(v), cx + Math.cos(a) * (r - 52), 220 + Math.sin(a) * (r - 48));
        }
      }
      g.font = '500 24px Arial, sans-serif'; g.fillStyle = '#6fcf9c';
      g.fillText(unit, cx, 326);
    };
    dial(285, 196, 8, 1, 0.5, (v) => String(v), 'x1000 r/min', 6.5);
    dial(739, 196, 200, 40, 10, (v) => String(v), 'km/h');
    const small = (cx: number, a: string, b: string) => {
      g.strokeStyle = GREEN; g.lineWidth = 5;
      g.beginPath(); g.arc(cx, 300, 48, Math.PI * 1.15, Math.PI * 1.85); g.stroke();
      g.font = '700 26px Arial'; g.fillStyle = GREEN; g.fillText(a, cx - 38, 322); g.fillText(b, cx + 38, 322);
    };
    small(512, 'E', 'F');
  });
}

export interface CabinState { hand: number; kmh: number; rpm: number; gust: { x: number; z: number }; wetness: number; light: THREE.Color; now: number }

/** 이름 없는 90년대 세단의 운전석 */
export class Cabin {
  readonly group = new THREE.Group();
  /** 보닛 시점에서는 숨겨요. */
  private readonly inside = new THREE.Group();
  private readonly wheel = new THREE.Group();
  private readonly hands: Hands;
  private readonly tach: THREE.Object3D;
  private readonly speed: THREE.Object3D;
  private readonly charm = new THREE.Group();
  private readonly swing = { x: 0, z: 0, vx: 0, vz: 0 };
  private readonly wipers: THREE.Object3D[] = [];
  private readonly glass: THREE.ShaderMaterial;
  private readonly clock: THREE.CanvasTexture;
  private readonly radio: THREE.CanvasTexture;
  private minute = -1;
  /** 끄면 앞유리에 눈이 쌓여요. */
  hasWipers = true;
  private cycle = 0;

  constructor(rear: THREE.Texture) {
    const vinyl = new THREE.MeshStandardMaterial({ color: 0x2a2b2f, emissive: 0x05070a, emissiveIntensity: 0.35, roughness: 0.64, side: THREE.DoubleSide });
    const plastic = new THREE.MeshStandardMaterial({ color: 0x1a1b1e, emissive: 0x05070a, emissiveIntensity: 0.25, roughness: 0.5, side: THREE.DoubleSide });
    const cloth = new THREE.MeshStandardMaterial({ color: 0x35343a, emissive: 0x05070a, emissiveIntensity: 0.3, roughness: 1, side: THREE.DoubleSide });
    const paintwork = new THREE.MeshStandardMaterial({ color: 0x2c3b46, roughness: 0.5, metalness: 0.4, side: THREE.DoubleSide });
    const snow = new THREE.MeshStandardMaterial({ color: 0xdce5ee, roughness: 0.95 });
    const add = (g: THREE.BufferGeometry, m: THREE.Material, parent: THREE.Object3D = this.inside) => { const mesh = new THREE.Mesh(g, m); parent.add(mesh); return mesh; };

    // 대시보드: 앞유리 밑에서 운전자 쪽으로 둥글게 말려요.
    add(loft(range(-0.78, 0.78, 26), (x) => {
      const b = x * x * 0.1;
      return [[-1.06 + b, 0.89], [-0.86 + b, 0.915], [-0.62 + b * 0.5, 0.905], [-0.53 + b * 0.4, 0.885], [-0.5 + b * 0.4, 0.85], [-0.52 + b * 0.4, 0.72], [-0.5, 0.58], [-0.6, 0.45]];
    }), vinyl);
    // 계기판 덮개
    add(loft(range(-0.61, -0.13, 18), (x) => {
      const t = clamp(1 - ((x + 0.37) / 0.242) ** 2, 0, 1) ** 0.42;
      return [[-0.8, 0.87], [-0.66, 0.875 + 0.05 * t], [-0.5, 0.87 + 0.085 * t], [-0.44, 0.86 + 0.085 * t], [-0.432, 0.854 + 0.084 * t], [-0.44, 0.848 + 0.084 * t], [-0.52, 0.845 + 0.08 * t]];
    }), vinyl);
    const cluster = new THREE.Group();
    cluster.position.set(-0.37, 0.834, -0.468);
    cluster.rotation.x = -0.3;
    const dials = paintDials();
    add(new THREE.PlaneGeometry(0.315, 0.135), new THREE.MeshBasicMaterial({ map: dials, color: new THREE.Color(0.55, 0.6, 0.56) }), cluster);
    const needleMaterial = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.7, 0.36, 0.1) });
    const needle = (x: number) => {
      const pivot = new THREE.Group();
      pivot.position.set(x, 0, 0.004);
      add(new THREE.PlaneGeometry(0.0024, 0.052).translate(0, 0.02, 0), needleMaterial, pivot);
      add(new THREE.CircleGeometry(0.0075, 16).translate(0, 0, 0.001), plastic, pivot);
      cluster.add(pivot);
      return pivot;
    };
    this.tach = needle(-0.0698);
    this.speed = needle(0.0698);
    this.inside.add(cluster);

    // 핸들
    this.wheel.position.set(-0.37, 0.712, -0.25);
    const column = new THREE.Group();
    column.rotation.x = -0.42;
    this.wheel.add(column);
    this.spin = new THREE.Group();
    column.add(this.spin);
    add(new THREE.TorusGeometry(0.183, 0.0145, 12, 56), plastic, this.spin);
    add(new THREE.SphereGeometry(0.066, 20, 10).scale(1.1, 0.95, 0.42), plastic, this.spin);
    for (const a of [0, Math.PI, -Math.PI / 2]) {
      add(new THREE.CapsuleGeometry(0.014, 0.115, 4, 10).rotateZ(Math.PI / 2).scale(1, 1.15, 0.6).translate(0.115, 0, -0.004).rotateZ(a), plastic, this.spin);
    }
    this.hands = new Hands(this.wheel.position, column.rotation.x, 0.183);
    this.inside.add(this.wheel, this.hands.group);

    // 가운데: 송풍구, 초록 시계, 라디오
    const stack = new THREE.Group();
    stack.position.set(0.05, 0.825, -0.485);
    stack.rotation.x = -0.12;
    add(new THREE.BoxGeometry(0.3, 0.3, 0.06).translate(0, -0.1, -0.012), plastic, stack);
    for (const x of [-0.072, 0.072]) for (let i = 0; i < 5; i++) add(new THREE.BoxGeometry(0.125, 0.004, 0.012).translate(x, -0.085 - i * 0.012, 0.022), cloth, stack);
    this.clock = paint(256, 80, () => {});
    add(new THREE.PlaneGeometry(0.085, 0.0265).translate(0, 0.03, 0.0195), new THREE.MeshBasicMaterial({ map: this.clock, color: new THREE.Color(1.1, 1.1, 1.1) }), stack);
    this.radio = paint(512, 150, () => {});
    this.paintRadio(null);
    add(new THREE.PlaneGeometry(0.2, 0.0586).translate(0, -0.028, 0.0195), new THREE.MeshBasicMaterial({ map: this.radio, color: new THREE.Color(0.62, 0.62, 0.62) }), stack);
    this.inside.add(stack);

    // 기둥, 지붕, 문
    const left = (v: THREE.Vector3) => new THREE.Vector3(-v.x, v.y, v.z);
    const foot = new THREE.Vector3(0.8, 0.86, -0.92), head = new THREE.Vector3(0.6, 1.42, -0.3);
    const pillars = [beam(foot, head, 0.055, 0.075), beam(left(foot), left(head), 0.055, 0.075)];
    for (const s of [-1, 1]) {
      pillars.push(beam(new THREE.Vector3(s * 0.6, 1.42, -0.3), new THREE.Vector3(s * 0.62, 1.42, 1), 0.08, 0.08));
      pillars.push(beam(new THREE.Vector3(s * 0.74, 0.86, 0.42), new THREE.Vector3(s * 0.62, 1.42, 0.46), 0.1, 0.13));
    }
    add(mergeGeometries(pillars), cloth);
    add(loft(range(-0.62, 0.62, 10), (x) => { const d = 0.03 * (x / 0.62) ** 2; return [[-0.36, 1.405 - d], [-0.3, 1.385 - d], [0, 1.42 - d], [1.2, 1.42 - d]]; }), cloth);
    for (const s of [-1, 1]) {
      add(loft(s < 0 ? [-0.86, -0.8, -0.73, -0.7, -0.7] : [0.7, 0.7, 0.73, 0.8, 0.86], (x) => {
        const y = Math.abs(x) > 0.71 ? 0.885 : 0.86;
        return [[-1, y], [0.2, y], [1.2, y]];
      }), vinyl);
      add(new THREE.PlaneGeometry(2.2, 0.6).rotateY((-s * Math.PI) / 2).translate(s * 0.7, 0.57, 0.1), vinyl);
    }

    // 바닥: 세로로 긴 화면에서는 여기까지 보여요.
    add(loft([-0.7, 0.7], () => [[-0.6, 0.46], [-0.64, 0.3], [1.2, 0.3]]), cloth);

    // 뒷거울과 옆거울: 같은 뒤쪽 화면을 나눠 써요.
    const glassFace = (u0: number, u1: number, v0: number, v1: number, w: number, h: number) => {
      const g = new THREE.PlaneGeometry(w, h);
      const uv = g.attributes.uv as THREE.BufferAttribute;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, u0 + (u1 - u0) * uv.getX(i), v0 + (v1 - v0) * uv.getY(i));
      return g;
    };
    const reflection = new THREE.MeshBasicMaterial({ map: rear, color: new THREE.Color(1.7, 1.75, 1.85) });
    const mirror = new THREE.Group();
    mirror.position.set(-0.03, 1.282, -0.42);
    mirror.rotation.set(0.1, -0.36, 0);
    add(new THREE.CapsuleGeometry(0.036, 0.2, 6, 14).rotateZ(Math.PI / 2).scale(1, 1, 0.45).translate(0, 0, -0.012), plastic, mirror);
    add(glassFace(1, 0, 0, 1, 0.236, 0.056).translate(0, 0, 0.0075), reflection, mirror);
    this.inside.add(mirror);
    add(beam(new THREE.Vector3(-0.03, 1.29, -0.445), new THREE.Vector3(-0.03, 1.4, -0.4), 0.016, 0.016), plastic);
    for (const s of [-1, 1]) {
      const wing = new THREE.Group();
      wing.position.set(s * 0.95, 0.955, -0.62);
      wing.rotation.y = -s * 0.42;
      add(new THREE.CapsuleGeometry(0.058, 0.09, 6, 14).rotateZ(Math.PI / 2).scale(1, 1, 0.6), paintwork, wing);
      add(s < 0 ? glassFace(0.42, 0, 0.1, 0.9, 0.165, 0.09).translate(0, 0, 0.036) : glassFace(1, 0.58, 0.1, 0.9, 0.165, 0.09).translate(0, 0, 0.036), reflection, wing);
      add(new THREE.CapsuleGeometry(0.02, 0.11, 4, 8).rotateZ(Math.PI / 2).translate(0, 0.055, -0.004), snow, wing);
      this.group.add(wing);
    }

    // 거울에 걸린 나무 염주
    this.charm.position.set(-0.03, 1.246, -0.43);
    this.charm.scale.setScalar(0.78);
    const wood = new THREE.MeshStandardMaterial({ color: 0x7a4526, roughness: 0.45 });
    const beads: THREE.BufferGeometry[] = [];
    for (let i = 0; i < 20; i++) {
      const a = (i / 20) * Math.PI * 2;
      beads.push(new THREE.SphereGeometry(0.0062, 10, 8).translate(Math.sin(a) * 0.022, -0.062 - Math.cos(a) * -0.052, 0));
    }
    beads.push(new THREE.SphereGeometry(0.0092, 12, 10).translate(0, -0.123, 0));
    add(mergeGeometries(beads), wood, this.charm);
    add(new THREE.ConeGeometry(0.0085, 0.05, 10, 1, true).translate(0, -0.156, 0), new THREE.MeshStandardMaterial({ color: 0x8c1f22, roughness: 1, side: THREE.DoubleSide }), this.charm);
    this.inside.add(this.charm);

    // 보닛과 와이퍼
    add(loft(range(-0.8, 0.8, 24), (x) => {
      const crown = -0.05 * (x / 0.8) ** 4 - 0.035 * (x / 0.8) ** 2;
      const rib = 0.012 * Math.exp(-(((Math.abs(x) - 0.42) / 0.05) ** 2));
      return range(0, 1, 8).map((t) => [-1.02 - t * 1.12, 0.872 + crown + rib - 0.055 * t - 0.09 * t ** 5] as [number, number]);
    }), paintwork, this.group);
    for (const x of [-0.6, 0.02]) {
      const arm = new THREE.Group();
      arm.position.set(x, 0.905, -1.03);
      arm.rotation.x = 0.86;
      const blade = new THREE.Group();
      add(new THREE.BoxGeometry(0.54, 0.011, 0.012).translate(0.31, 0, 0), plastic, blade);
      add(new THREE.BoxGeometry(0.4, 0.007, 0.02).translate(0.2, 0, 0.012), plastic, blade);
      arm.add(blade);
      this.group.add(arm);
      this.wipers.push(blade);
    }

    this.glass = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
      uniforms: { uTime: { value: 0 }, uCycle: { value: 0 }, uWet: { value: 0.3 }, uLight: { value: new THREE.Color() } },
      vertexShader: 'varying vec2 vPane; void main() { vPane = uv * vec2(1.6, .86); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      fragmentShader: /* glsl */ `
        uniform float uTime, uCycle, uWet; uniform vec3 uLight; varying vec2 vPane;
        vec3 hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973)); q += dot(q, q.yxz + 33.33); return fract((q.xxy + q.yzz) * q.zyx); }
        // 이 자리를 와이퍼가 마지막으로 지나간 뒤 흐른 시간
        float dryFor(vec2 p) {
          float age = 14.;
          for (int i = 0; i < 2; i++) {
            vec2 d = p - vec2(i == 0 ? .2 : .82, .03);
            float r = length(d), q = atan(d.y, d.x) / 2.55;
            if (r < .57 && r > .08 && q > 0. && q < 1.) {
              float up = q * .55, down = .55 + (1. - q) * .55;
              float since = uCycle > down ? uCycle - down : uCycle > up ? uCycle - up : uCycle + 3. - down;
              age = min(age, since);
            }
          }
          return age;
        }
        void main() {
          float age = dryFor(vPane), a = 0.;
          for (float k = 0.; k < 2.; k++) {
            vec2 g = vPane * (k == 0. ? 46. : 88.);
            vec2 id = floor(g);
            vec3 h = hash(id + k * 57. + floor(uTime / 15.));
            float isOn = step(h.z, uWet * age * .055);
            vec2 d = fract(g) - .25 - h.xy * .5;
            a += isOn * smoothstep(.2, .05, length(d * vec2(1., .8 + h.x * .5))) * (.35 + h.y * .5);
          }
          vec2 e = min(vPane, vec2(1.6, .86) - vPane);
          float frost = smoothstep(.1, 0., min(e.x, e.y) + (hash(floor(vPane * 700.)).x - .5) * .03);
          a = max(a, frost * .42);
          gl_FragColor = vec4(uLight, clamp(a, 0., .85));
        }`,
    });
    const pane = new THREE.BufferGeometry();
    pane.setAttribute('position', new THREE.Float32BufferAttribute([-0.8, 0.9, -1.0, 0.8, 0.9, -1.0, 0.61, 1.41, -0.36, -0.61, 1.41, -0.36], 3));
    pane.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
    pane.setIndex([0, 1, 2, 0, 2, 3]);
    add(pane, this.glass).renderOrder = 5;
    this.group.add(this.inside);
    // 차 안은 투명도를 0으로 남겨서, 빠를 때 바깥만 흐려지게 해요.
    this.group.traverse((o) => {
      if (!(o instanceof THREE.Mesh) || o.material === this.glass) return;
      o.material.onBeforeCompile = (shader: THREE.WebGLProgramParametersWithUniforms) => {
        shader.fragmentShader = shader.fragmentShader.replace('#include <dithering_fragment>', '#include <dithering_fragment>\ngl_FragColor.a = 0.;');
      };
    });
  }
  private readonly spin: THREE.Group;

  set isInside(value: boolean) { this.inside.visible = value; }

  paintRadio(title: string | null): void {
    const g = (this.radio.image as HTMLCanvasElement).getContext('2d')!;
    g.fillStyle = '#08090a'; g.fillRect(0, 0, 512, 150);
    g.strokeStyle = '#26292b'; g.lineWidth = 4; g.strokeRect(6, 6, 500, 138);
    g.fillStyle = '#0d2a1f'; g.fillRect(150, 26, 212, 56);
    g.fillStyle = '#7dffc0'; g.font = '700 40px ui-monospace, Consolas, monospace'; g.save(); g.beginPath(); g.rect(158, 26, 196, 56); g.clip(); g.font = title ? '700 30px Pretendard, "Malgun Gothic", sans-serif' : g.font; g.fillText(title ?? 'FM 95.9', title ? 160 : 168, title ? 65 : 68); g.restore();
    for (let i = 0; i < 6; i++) { g.fillStyle = '#1e2624'; g.fillRect(150 + i * 36, 98, 30, 26); g.fillStyle = '#5fbf92'; g.font = '700 17px Arial'; g.fillText(String(i + 1), 160 + i * 36, 117); }
    for (const x of [78, 434]) { g.beginPath(); g.arc(x, 75, 38, 0, 7); g.fillStyle = '#141618'; g.fill(); g.strokeStyle = '#3b7f60'; g.lineWidth = 3; g.stroke(); }
    this.radio.needsUpdate = true;
  }

  update(state: CabinState, dt: number): void {
    this.spin.rotation.z = -state.hand * 2.5;
    this.hands.update(this.spin.rotation.z);
    this.tach.rotation.z = needleTurn(state.rpm / 8000);
    this.speed.rotation.z = needleTurn(state.kmh / 200);
    const s = this.swing;
    for (const [axis, v] of [['x', 'vx'], ['z', 'vz']] as const) {
      s[v] += (-state.gust[axis] * 5.5 - s[axis] * 62 - s[v] * 1.6) * dt;
      s[axis] = clamp(s[axis] + s[v] * dt, -0.9, 0.9);
    }
    this.charm.rotation.set(-s.z, 0, s.x);
    this.cycle += dt;
    if (this.hasWipers && this.cycle >= 3) this.cycle %= 3;
    const { cycle } = this;
    const sweep = cycle < 0.55 ? cycle / 0.55 : cycle < 1.1 ? 2 - cycle / 0.55 : 0;
    for (const blade of this.wipers) blade.rotation.z = 0.05 + sweep * 2.45;
    this.glass.uniforms.uTime.value = state.now;
    this.glass.uniforms.uCycle.value = cycle;
    this.glass.uniforms.uWet.value = state.wetness;
    this.glass.uniforms.uLight.value.copy(state.light);
    const date = new Date();
    if (date.getMinutes() !== this.minute) {
      this.minute = date.getMinutes();
      const g = (this.clock.image as HTMLCanvasElement).getContext('2d')!;
      g.fillStyle = '#03110b'; g.fillRect(0, 0, 256, 80);
      g.fillStyle = '#6dffb4'; g.font = '700 66px ui-monospace, Consolas, monospace'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(`${String(date.getHours()).padStart(2, '0')}:${String(this.minute).padStart(2, '0')}`, 128, 43);
      this.clock.needsUpdate = true;
    }
  }
}

export const HOOD_EYE = new THREE.Vector3(0, CAR.height + 0.68, -0.98);

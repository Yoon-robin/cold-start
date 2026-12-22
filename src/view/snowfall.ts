import * as THREE from 'three';

const BOX = new THREE.Vector3(44, 18, 60);
export const LAMPS = 3;

/** 카메라 둘레를 돌며 다시 쓰이는 눈송이. 빠를수록 바람과 속도 방향으로 늘어나요. */
export class Snowfall {
  readonly mesh: THREE.Mesh;
  private readonly uniforms = {
    uTime: { value: 0 },
    uEye: { value: new THREE.Vector3() },
    uBox: { value: BOX },
    uDrift: { value: new THREE.Vector3() },
    uFlow: { value: new THREE.Vector3() },
    uCar: { value: new THREE.Matrix4() },
    uLamps: { value: Array.from({ length: LAMPS }, () => new THREE.Vector4()) },
    uStorm: { value: 0 },
    uCover: { value: 0 },
  };
  private readonly geometry: THREE.InstancedBufferGeometry;
  private readonly most: number;

  constructor(count: number) {
    this.most = count;
    const g = (this.geometry = new THREE.InstancedBufferGeometry());
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    g.setAttribute('seed', new THREE.InstancedBufferAttribute(Float32Array.from({ length: count * 4 }, Math.random), 4));
    const material = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, uniforms: this.uniforms,
      vertexShader: /* glsl */ `
        attribute vec4 seed;
        uniform vec3 uEye, uBox, uDrift, uFlow; uniform float uTime, uStorm, uCover; uniform mat4 uCar; uniform vec4 uLamps[${LAMPS}];
        varying vec2 vShape; varying vec3 vLight;
        void main() {
          vec3 p = seed.xyz * uBox + uDrift * (.8 + seed.w * .5);
          p += vec3(sin(uTime * 1.3 + seed.w * 40.), 0., cos(uTime * 1.1 + seed.x * 40.)) * .3;
          p = mod(p - uEye, uBox) - uBox * .5 + uEye;
          vec3 car = (uCar * vec4(p, 1.)).xyz;
          bool inside = abs(car.x) < 1.05 && car.y < 1.6 && car.z > -2.3 && car.z < 2.4;
          vec3 tail = p + uFlow * .011;
          vec4 a = viewMatrix * vec4(p, 1.), b = viewMatrix * vec4(tail, 1.);
          float size = .004 + seed.w * seed.w * (.008 + uStorm * .006);
          vec2 dir = (b.xy / max(.1, -b.z)) - (a.xy / max(.1, -a.z));
          dir = length(dir) > 1e-5 ? normalize(dir) : vec2(0., 1.);
          vec4 at = mix(a, b, position.y);
          at.xy += vec2(-dir.y, dir.x) * position.x * size + dir * (position.y * 2. - 1.) * size;
          gl_Position = projectionMatrix * at;
          vShape = vec2(position.x, position.y * 2. - 1.);
          float ahead = -car.z - 2.;
          float cone = smoothstep(.55, .12, abs(car.x) / max(ahead, .1)) * smoothstep(.34, .02, (car.y - .7) / max(ahead, .1)) * step(0., ahead);
          vLight = vec3(1., .85, .66) * cone * (5.5 + uStorm * 9.) / (1. + ahead * ahead * .016) + vec3(.008, .0105, .015);
          for (int i = 0; i < ${LAMPS}; i++) { vec3 d = uLamps[i].xyz - p; vLight += vec3(1., .5, .14) * uLamps[i].w * 5. / (3. + dot(d, d)); }
          // 길게 늘어난 만큼 옅어져요.
          vLight *= size / (size + length(tail - p) * .16) * 1.5;
          float near = length(p - uEye);
          vLight *= smoothstep(.9, 2.6, near) * smoothstep(uBox.z * .5, uBox.z * .3, near) * (1. - uCover);
          if (inside) gl_Position = vec4(2., 2., 2., 1.);
        }`,
      fragmentShader: /* glsl */ `
        varying vec2 vShape; varying vec3 vLight;
        void main() {
          float a = smoothstep(1., .2, abs(vShape.x)) * smoothstep(1., .55, abs(vShape.y));
          gl_FragColor = vec4(vLight * a, 1.);
        }`,
    });
    this.mesh = new THREE.Mesh(g, material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
  }

  update(dt: number, eye: THREE.Vector3, carInverse: THREE.Matrix4, velocity: THREE.Vector3, lamps: THREE.Vector4[], cover: number, storm: number): void {
    const u = this.uniforms;
    const wind = new THREE.Vector3(1.4 + storm * 6, -1.7 - storm * 1.6, 0.8 + storm * 2);
    u.uTime.value += dt;
    u.uDrift.value.addScaledVector(wind, dt);
    u.uEye.value.copy(eye);
    // 눈이 카메라에 대해 어디서 왔는지: 차 속도 빼기 바람
    u.uFlow.value.copy(velocity).sub(wind);
    u.uCar.value.copy(carInverse);
    lamps.forEach((l, i) => u.uLamps.value[i].copy(l));
    u.uCover.value = cover;
    u.uStorm.value = storm;
    this.geometry.instanceCount = Math.floor(this.most * (0.16 + storm * 0.84));
  }
}

import * as THREE from 'three';
import { MOON } from './sky.ts';

/** 그림자는 등마다 따로 그려요. 전조등은 코앞만, 달은 멀리까지 던지게 물건마다 나눠 적어요. 0번 칸은 카메라가 봐요. */
const CAST = { beam: 1, moon: 2 } as const;
type Caster = keyof typeof CAST;
/** object가 by의 빛을 가려 그림자를 던지게 해요. */
export function cast(object: THREE.Object3D, ...by: readonly Caster[]): void {
  object.castShadow = by.length > 0;
  for (const each of by) object.layers.enable(CAST[each]);
}
/** light가 제 몫의 물건만 그리게 해요. */
export function takeCasters(light: THREE.SpotLight | THREE.DirectionalLight, by: Caster): void {
  light.castShadow = true;
  light.shadow.camera.layers.set(CAST[by]);
}

/** 달 그림자를 그리는 상자(m): 차에서 앞으로 ahead만큼 나간 데가 가운데이고, 옆으로 wide, 달에서 본 위아래로 tall, 달 쪽으로 deep만큼 뻗어요. 달이 낮아서 위아래 1 m가 땅에서는 3 m예요. */
const FIELD = { ahead: 42, wide: 74, tall: 37, deep: 170 } as const;
/** 상자의 가장자리에서 그림자 대신 남기는 달빛. 숲과 들을 섞은 만큼이에요. */
const BEYOND = 0.72;

// 상자 끝에서 그림자가 뚝 끊기지 않게, 가장자리로 갈수록 한 밝기로 모아요.
const SHADED = 'directLight.color *= ( directLight.visible && receiveShadow ) ? getShadow( directionalShadowMap[ i ], directionalLightShadow.shadowMapSize, directionalLightShadow.shadowIntensity, directionalLightShadow.shadowBias, directionalLightShadow.shadowRadius, vDirectionalShadowCoord[ i ] ) : 1.0;';
if (!THREE.ShaderChunk.lights_fragment_begin.includes(SHADED)) throw new Error('three.js의 달 그림자 셰이더가 바뀌었어요');
THREE.ShaderChunk.lights_fragment_begin = THREE.ShaderChunk.lights_fragment_begin.replace(SHADED, /* glsl */ `if (receiveShadow) {
      vec2 rim = abs(vDirectionalShadowCoord[ i ].xy / vDirectionalShadowCoord[ i ].w * 2. - 1.);
      directLight.color *= mix(getShadow( directionalShadowMap[ i ], directionalLightShadow.shadowMapSize, directionalLightShadow.shadowIntensity, directionalLightShadow.shadowBias, directionalLightShadow.shadowRadius, vDirectionalShadowCoord[ i ] ), mix(1., ${BEYOND}, directionalLightShadow.shadowIntensity), smoothstep(.82, .98, max(rim.x, rim.y)));
    }`);

const side = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), MOON).normalize(), up = new THREE.Vector3().crossVectors(MOON, side);

/** 달 그림자. 상자가 차를 따라가요. size는 그림자 그림의 한 변(점)이고, 0이면 그림자를 만들지 않아요. */
export class MoonShade {
  private readonly light: THREE.DirectionalLight;
  private readonly size: number;

  constructor(light: THREE.DirectionalLight, size: number) {
    this.light = light;
    this.size = size;
    light.position.copy(MOON);
    if (!size) return;
    takeCasters(light, 'moon');
    const { shadow } = light;
    shadow.mapSize.set(size, size);
    shadow.autoUpdate = false;
    shadow.radius = 1.6;
    shadow.bias = -0.0012;
    shadow.normalBias = 0.05;
    Object.assign(shadow.camera, { left: -FIELD.wide, right: FIELD.wide, top: FIELD.tall, bottom: -FIELD.tall, near: 1, far: FIELD.deep * 2 });
    shadow.camera.updateProjectionMatrix();
  }

  /** power(0..1)는 그림자의 짙기예요. 0이면 그리지 않아요. */
  aim(at: THREE.Vector3, ahead: THREE.Vector3, power: number): void {
    const { light: { shadow, position, target }, size } = this;
    if (!size) return;
    shadow.intensity = power;
    shadow.needsUpdate = power > 0;
    // 그림의 칸에 딱 맞춰 옮겨야 그림자의 가장자리가 기어 다니지 않아요.
    const middle = at.clone().addScaledVector(ahead, FIELD.ahead);
    for (const [axis, half] of [[side, FIELD.wide], [up, FIELD.tall]] as const) {
      const step = (2 * half) / size, along = middle.dot(axis);
      middle.addScaledVector(axis, Math.round(along / step) * step - along);
    }
    target.position.copy(middle);
    position.copy(middle).addScaledVector(MOON, FIELD.deep);
  }
}

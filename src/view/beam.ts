import * as THREE from 'three';
import { clamp, noise2, smoothstep } from '../sim/random.ts';
import { paint } from './textures.ts';

/** 랠리차의 LED가 내는 빛깔. 카메라가 눈을 하얗게 맞추고 찍어서, 비친 눈은 빛깔이 거의 없어요(docs/REALISM.md의 "진짜 경기 영상"). */
export const LED = new THREE.Color(0.97, 0.985, 1);
/** 셰이더에 적어 넣는 같은 빛깔 */
export const LED_GLSL = `vec3(${LED.toArray().map((c) => c.toFixed(3)).join(', ')})`;

/** 전조등이 닿는 데까지: 가운데에서 옆과 위아래로 벌어진 각의 탄젠트 */
export const BEAM_REACH = { x: 1.96, y: 0.842 } as const;

/** 차 앞에 단 등 하나하나: 겨눈 쪽(옆, 위), 퍼진 폭(옆, 위아래), 세기. 사람이 손으로 겨눠서 저마다 조금씩 어긋나 있고, 그래서 눈벽에 지는 밝은 자리가 여럿이에요. */
const PODS = [
  // 곧은 길 끝까지 가는 가는 빛 둘
  [-0.06, 0.006, 0.1, 0.042, 0.72], [0.1, 0.018, 0.12, 0.046, 0.68],
  // 가운데를 넓게 채우는 둘
  [-0.3, 0, 0.17, 0.075, 0.55], [0.37, 0.015, 0.2, 0.085, 0.72],
  // 굽이 안쪽을 비추려고 바깥으로 벌려 단 둘
  [-0.85, 0.02, 0.48, 0.14, 0.34], [0.92, 0.03, 0.5, 0.15, 0.42],
] as const;

/**
 * 랠리차의 등이 그쪽으로 내는 세기 0..1. across와 up은 가운데에서 옆(오른쪽이 +)과 위로 벌어진 각의 탄젠트예요.
 * 마주 오는 차가 없는 길이라 승용차의 하향등처럼 위를 자르지 않아요. 눈벽과 나무 밑동까지 환하고, 빛 밖은 바로 까매요.
 */
export function beamAt(across: number, up: number): number {
  // 반사경 밖으로 새는 빛. 없으면 뒤에서 볼 때 길에 무대 조명 같은 동그라미가 떨어져요.
  let light = 0.07 * Math.exp(-((across / 1.35) ** 2) - ((up + 0.12) / 0.32) ** 2);
  // 가운데를 벗어나도 칼같이 끊기지 않고 길게 스러져요. 끊기면 옆에서 볼 때 눈벽에 흰 네모가 붙은 것 같아요.
  for (const [x, y, wide, tall, power] of PODS) light += power * (1 + (((across - x) / wide) ** 2 + ((up - y) / tall) ** 2) / 2) ** -2.6;
  // 보닛이 발밑을 가려요.
  return Math.min(1, light) * smoothstep(1.94, 0.6, Math.hypot(across, up * 1.6)) * smoothstep(-0.84, -0.12, up);
}

export function paintBeam(): THREE.CanvasTexture {
  const w = 1024, h = 512;
  return paint(w, h, (g) => {
    const image = g.createImageData(w, h);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const across = ((i / w) * 2 - 1) * BEAM_REACH.x, up = (1 - (j / h) * 2) * BEAM_REACH.y;
      const light = beamAt(across, up) * (1 + 0.12 * noise2(across * 34, up * 6, 3));
      const v = clamp(light, 0, 1) ** (1 / 2.2) * 255;
      const o = (j * w + i) * 4;
      image.data[o] = image.data[o + 1] = image.data[o + 2] = v;
      image.data[o + 3] = 255;
    }
    g.putImageData(image, 0, 0);
  });
}

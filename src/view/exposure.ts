import * as THREE from 'three';
import { FullScreenQuad, Pass } from 'three/addons/postprocessing/Pass.js';

/** 사진 한 장을 나눠 그리는 순간의 수. 순간마다 이만큼 짧게 번져서, 겹치면 사이가 이어져요. */
export const MOMENTS = 24;

/** part번째(0부터) 순간이 셔터가 열려 있는 동안의 어디인지(-.5..0.5). 겹치는 도중에도 한쪽으로 쏠려 보이지 않게 앞뒤로 흩어요. */
export const momentAt = (part: number): number => ((part * 7) % MOMENTS + 0.5) / MOMENTS - 0.5;

const sheet = () => new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false });

/**
 * 멈춘 장면을 셔터가 열린 동안의 여러 순간으로 나눠 그리고 겹쳐요. 달릴 때처럼 한 장을 번지게 하면, 차 앞을 스치는 사람들이 겹칠 때 윤곽이 끊겨요.
 * 첫 장은 한 장을 번진 그림이고, 겹칠수록 나눠 그린 것으로 서서히 바뀌어요.
 */
export class ExposurePass extends Pass {
  /** 지금까지 겹친 순간의 수. 0이면 처음부터 다시 겹쳐요. */
  count = 0;
  private readonly first = sheet();
  private readonly sum = sheet();
  private readonly mix = new THREE.ShaderMaterial({
    uniforms: { tDiffuse: { value: null as THREE.Texture | null }, tSum: { value: this.sum.texture }, uFirst: { value: 1 }, uSum: { value: 0 } },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }',
    fragmentShader: 'uniform sampler2D tDiffuse, tSum; uniform float uFirst, uSum; varying vec2 vUv; void main() { gl_FragColor = texture2D(tDiffuse, vUv) * uFirst + texture2D(tSum, vUv) * uSum; }',
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.ZeroFactor, depthTest: false, depthWrite: false,
  });
  private readonly quad = new FullScreenQuad(this.mix);

  constructor() { super(); this.enabled = false; }

  override render(renderer: THREE.WebGLRenderer, out: THREE.WebGLRenderTarget, seen: THREE.WebGLRenderTarget): void {
    const { first, sum, mix, count } = this, { uniforms } = mix;
    const draw = (to: THREE.WebGLRenderTarget, from: THREE.WebGLRenderTarget, own: number, other: number, isOver = false) => {
      uniforms.tDiffuse.value = from.texture; uniforms.uFirst.value = own; uniforms.uSum.value = other;
      mix.blendDst = isOver ? THREE.OneFactor : THREE.ZeroFactor;
      const { autoClear } = renderer;
      renderer.autoClear = !isOver;
      renderer.setRenderTarget(to); this.quad.render(renderer);
      renderer.autoClear = autoClear;
    };
    if (!count) {
      for (const each of [first, sum]) each.setSize(seen.width, seen.height);
      draw(first, seen, 1, 0);
      return draw(out, seen, 1, 0);
    }
    // 더하는 동안에는 더해지는 것을 읽을 수 없어요.
    uniforms.tSum.value = null; draw(sum, seen, 1 / MOMENTS, 0, count > 1);
    uniforms.tSum.value = sum.texture; draw(out, first, 1 - count / MOMENTS, 1);
  }

  /** 겹치던 그림의 자리를 비워요. 다시 찍으면 새로 만들어요. */
  override dispose(): void { this.first.dispose(); this.sum.dispose(); }
}

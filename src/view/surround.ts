import * as THREE from 'three';

/** 차 둘레를 여섯 쪽으로 작게 찍어 둔 그림. 칠과 유리가 이것을 비춰요. */
export class Surround {
  /** 한 쪽의 너비(점) */
  readonly size: number;
  private readonly target: THREE.WebGLCubeRenderTarget;
  private readonly eyes: readonly THREE.PerspectiveCamera[];
  private next = 0;

  constructor(size: number) {
    this.size = size;
    this.target = new THREE.WebGLCubeRenderTarget(size, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
    const cube = new THREE.CubeCamera(0.4, 260, this.target);
    cube.coordinateSystem = THREE.WebGLCoordinateSystem;
    cube.updateCoordinateSystem();
    this.eyes = [...cube.children] as THREE.PerspectiveCamera[];
    cube.clear();
  }

  get texture(): THREE.Texture { return this.target.texture; }

  /** at에서 둘러본 모습을 한 쪽만 새로 찍어요. isWhole이면 여섯 쪽을 다 찍어요. 차는 숨겨 두고 불러요. */
  render(renderer: THREE.WebGLRenderer, scene: THREE.Scene, at: THREE.Vector3, isWhole: boolean): void {
    for (let n = isWhole ? 6 : 1; n > 0; n--) {
      const eye = this.eyes[this.next];
      eye.position.copy(at);
      eye.updateMatrixWorld();
      renderer.setRenderTarget(this.target, this.next);
      renderer.render(scene, eye);
      this.next = (this.next + 1) % 6;
    }
    renderer.setRenderTarget(null);
  }
}

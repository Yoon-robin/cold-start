import * as THREE from 'three';
import { CAR } from '../sim/car.ts';
import type { Drive } from '../sim/drive.ts';
import { lerp } from '../sim/random.ts';
import { buildHeadlamps, buildShade, buildShell, buildTails, buildWheel, MOST_ROLL, poseWheel } from './sedan.ts';

const TAIL = new THREE.Color(1.9, 0.05, 0.03), HEADLAMP = new THREE.Color(5, 4.4, 3.4);

/** 전조등을 받은 눈이 차체에 되비추는 빛. 없으면 가로등이 없는 곳에서 새까만 그림자만 보여요. */
const BOUNCE = 'gl_FragColor.rgb += diffuseColor.rgb * vec3(.3, .285, .27) * (.7 + .7 * max(normal.y, 0.));';
/** 카메라가 차를 따라 돌 때 차까지 흐려지지 않게, 차 안처럼 투명도를 0으로 남겨요(post.ts). */
function keepSharp<T extends THREE.Material>(material: T, extra = ''): T {
  material.onBeforeCompile = (shader) => { shader.fragmentShader = shader.fragmentShader.replace('#include <dithering_fragment>', `#include <dithering_fragment>\n${extra}gl_FragColor.a = 0.;`); };
  material.customProgramCacheKey = () => `own${extra}`;
  return material;
}

/** 다시 보여 줄 때 밖에서 본 내 차. 흔들리는 차체에 그대로 붙여 써요. */
export class Own {
  readonly group = new THREE.Group();
  private readonly red = keepSharp(new THREE.MeshBasicMaterial({ vertexColors: true }));
  private readonly white = keepSharp(new THREE.MeshBasicMaterial());
  private readonly wheels: readonly THREE.Mesh[];
  private roll = 0;

  constructor() {
    const shell = keepSharp(new THREE.MeshLambertMaterial({ vertexColors: true }), BOUNCE), wheel = buildWheel();
    this.wheels = Array.from({ length: 4 }, () => new THREE.Mesh(wheel, shell));
    for (const each of this.wheels) each.matrixAutoUpdate = false;
    this.group.add(new THREE.Mesh(buildShell(), shell), new THREE.Mesh(buildTails(), this.red), new THREE.Mesh(buildHeadlamps(), this.white), new THREE.Mesh(buildShade(), shell), ...this.wheels);
    this.group.visible = false;
  }

  /** beam은 전조등의 세기 0..1 */
  update({ car }: Drive, beam: number, dt: number): void {
    this.roll = (this.roll + Math.min(MOST_ROLL, (car.vx * dt) / CAR.wheelRadius)) % (2 * Math.PI);
    for (const [i, each] of this.wheels.entries()) poseWheel(each.matrix, i, car.steer, this.roll);
    this.red.color.copy(TAIL).multiplyScalar(lerp(0.3, 3, car.brake));
    this.white.color.copy(HEADLAMP).multiplyScalar(beam);
  }
}

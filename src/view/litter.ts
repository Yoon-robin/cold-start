import * as THREE from 'three';
import type { Drive } from '../sim/drive.ts';

/** 떨어진 것이 튀는 정도와, 구르다 멈추는 빠르기(m/s) */
const BOUNCE = 0.28, REST = 0.6;
/** 차에서 이만큼(m) 멀어지면 치워요. */
const GONE = 120;

interface Piece { mesh: THREE.Mesh; at: THREE.Vector3; speed: THREE.Vector3; turn: THREE.Quaternion; axis: THREE.Vector3; spin: number; middle: THREE.Matrix4; isStill: boolean }

/** 차에서 떨어져 나가 눈 위를 구르는 거울과 날개 */
export class Litter {
  readonly group = new THREE.Group();
  private pieces: Piece[] = [];

  /** 차에 붙어 있던 자리에서 차의 빠르기로 떨어져 나가요. 모양은 여기서 베껴 둬요. */
  toss(from: THREE.Mesh, { car }: Drive): void {
    from.updateWorldMatrix(true, false);
    const geometry = from.geometry.clone(), mesh = new THREE.Mesh(geometry, from.material), middle = new THREE.Vector3(), turn = new THREE.Quaternion();
    geometry.computeBoundingBox();
    geometry.boundingBox!.getCenter(middle);
    const at = middle.clone().applyMatrix4(from.matrixWorld), s = Math.sin(car.psi), c = Math.cos(car.psi), side = Math.sign(middle.x) || 1;
    from.matrixWorld.decompose(new THREE.Vector3(), turn, new THREE.Vector3());
    mesh.matrixAutoUpdate = false;
    mesh.frustumCulled = false;
    const keep = 0.75 + 0.2 * Math.random(), out = side * (0.6 + Math.random());
    this.pieces.push({
      mesh, at, turn, isStill: false, middle: new THREE.Matrix4().makeTranslation(-middle.x, -middle.y, -middle.z),
      speed: new THREE.Vector3((car.vx * s + car.vy * c) * keep + c * out, 1.6 + 1.6 * Math.random(), (car.vy * s - car.vx * c) * keep + s * out),
      axis: new THREE.Vector3(Math.random() - 0.5, 0.4, Math.random() - 0.5).normalize(), spin: (5 + 6 * Math.random()) * side,
    });
    this.group.add(mesh);
  }

  update(drive: Drive, dt: number): void {
    for (const piece of this.pieces) {
      const { mesh, at, speed, turn, axis, middle } = piece;
      if (!piece.isStill) {
        speed.y -= 9.81 * dt;
        at.addScaledVector(speed, dt);
        const ground = drive.height(at.x, at.z) + 0.05;
        if (at.y < ground) {
          at.y = ground;
          // 눈은 튀는 것도 미끄러지는 것도 금세 붙잡아요.
          speed.set(speed.x * 0.72, Math.abs(speed.y) * BOUNCE, speed.z * 0.72);
          piece.spin *= 0.6;
          piece.isStill = speed.length() < REST;
        }
        turn.premultiply(new THREE.Quaternion().setFromAxisAngle(axis, piece.spin * dt));
      }
      mesh.matrix.compose(at, turn, new THREE.Vector3(1, 1, 1)).multiply(middle);
    }
    const isGone = ({ at }: Piece) => Math.hypot(at.x - drive.car.x, at.z - drive.car.z) > GONE;
    for (const piece of this.pieces.filter(isGone)) this.drop(piece);
    this.pieces = this.pieces.filter((piece) => !isGone(piece));
  }

  clear(): void {
    for (const piece of this.pieces) this.drop(piece);
    this.pieces = [];
  }

  private drop({ mesh }: Piece): void {
    mesh.removeFromParent();
    mesh.geometry.dispose();
  }
}

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CELL, type Forest, type Species } from '../sim/forest.ts';
import { createRng } from '../sim/random.ts';
import { paintBark, paintBough, paintTwigs } from './textures.ts';

/** 가운데가 처진 가지 카드 한 장. 법선은 바깥 위쪽을 봐서 덩어리처럼 빛을 받아요. */
function card(angle: number, y: number, length: number, width: number, droop: number, roll: number): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(width, length, 2, 1);
  const p = g.attributes.position as THREE.BufferAttribute;
  const n = g.attributes.normal as THREE.BufferAttribute;
  const s = Math.sin(angle), c = Math.cos(angle);
  for (let i = 0; i < p.count; i++) {
    const across = p.getX(i), out = p.getY(i) + length / 2;
    const t = out / length;
    const h = y - droop * length * t * t - Math.abs(across) * 0.38 + across * roll;
    p.setXYZ(i, s * out + c * across, h, c * out - s * across);
    n.setXYZ(i, s * 0.72 + c * (across / width) * 0.8, 0.45, c * 0.72 - s * (across / width) * 0.8);
  }
  return g;
}

function trunk(height: number, bottom: number, top: number): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(top, bottom, height, 7, 3, true);
  g.translate(0, height / 2, 0);
  const uv = g.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setY(i, uv.getY(i) * height * 0.28);
  return g;
}

/** isFar면 가지를 줄이고 넓혀서 멀리서 같은 덩어리로 보이게 해요. */
function firBoughs(seed: number, isFar: boolean): THREE.BufferGeometry {
  const rng = createRng(seed);
  const cards: THREE.BufferGeometry[] = [];
  const height = 12;
  const layers = isFar ? 7 : 11;
  for (let i = 0; i < layers; i++) {
    const t = i / (layers - 1);
    const y = 1.7 + (height - 2.1) * t ** 0.92;
    const length = 2.75 * (1 - t) ** 0.82 + 0.42;
    const count = isFar ? 3 : i > layers - 3 ? 4 : 5;
    for (let j = 0; j < count; j++) {
      const a = (j / count) * Math.PI * 2 + i * 2.4 + rng() * 0.5;
      cards.push(card(a, y + rng() * 0.35, length * (0.82 + rng() * 0.36), length * (isFar ? 1.5 : 0.95), 0.2 + rng() * 0.22 + (1 - t) * 0.12, (rng() - 0.5) * 0.3));
    }
  }
  const tip = new THREE.PlaneGeometry(0.7, 1.6);
  tip.translate(0, height - 0.1, 0);
  cards.push(tip);
  return mergeGeometries(cards);
}

function birchTwigs(seed: number): THREE.BufferGeometry {
  const rng = createRng(seed);
  const cards: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 15; i++) {
    const t = i / 14;
    const g = new THREE.PlaneGeometry(2.1, 2.7 - t * 0.9);
    g.translate(0, 1.2, 0);
    g.rotateZ(0.75 - t * 0.45 + rng() * 0.25);
    g.rotateY(i * 2.4 + rng());
    g.translate(0, 4.6 + t * 6.2, 0);
    cards.push(g);
  }
  return mergeGeometries(cards);
}

function shrubTwigs(): THREE.BufferGeometry {
  return mergeGeometries([0, 1, 2, 3].map((i) => {
    const g = new THREE.PlaneGeometry(1.7, 1.5);
    g.translate(0, 0.7, 0);
    g.rotateX(0.25);
    g.rotateY(i * 1.6);
    return g;
  }));
}

const NEAR = 70;
interface Kind { species: Species; pick: (turn: number, d: number) => boolean; meshes: THREE.InstancedMesh[] }

export class Trees {
  readonly group = new THREE.Group();
  private readonly kinds: Kind[];
  private forest!: Forest;
  private centre = '';
  private readonly capacity: number;
  private readonly radius: number;

  constructor(radius: number) {
    this.radius = radius;
    this.capacity = 3200;
    const bough = new THREE.MeshStandardMaterial({ map: paintBough(), alphaTest: 0.42, side: THREE.DoubleSide, roughness: 0.95 });
    const twig = new THREE.MeshStandardMaterial({ map: paintTwigs(), alphaTest: 0.3, side: THREE.DoubleSide, roughness: 0.95 });
    const bark = new THREE.MeshStandardMaterial({ map: paintBark(false), roughness: 1 });
    const white = new THREE.MeshStandardMaterial({ map: paintBark(true), roughness: 0.9 });
    const firTrunk = trunk(11.6, 0.25, 0.04), birchTrunk = trunk(11.5, 0.15, 0.035);
    for (const m of [bough, twig]) m.onBeforeCompile = (shader) => {
      // 뒷면이라고 법선을 뒤집지 않아요. 카드가 아니라 덩어리의 법선이라서요.
      // 눈앞의 가지는 성기게 걷어 내요. 나무를 들이받아도 운전석 안으로 뚫고 들어오지 않아요.
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <normal_fragment_begin>', THREE.ShaderChunk.normal_fragment_begin.replace('float faceDirection = gl_FrontFacing ? 1.0 : - 1.0;', 'float faceDirection = 1.0;'))
        .replace('#include <alphatest_fragment>', 'diffuseColor.a *= smoothstep(2., 3.2, length(vViewPosition));\n#include <alphatest_fragment>');
    };
    const make = (geometry: THREE.BufferGeometry, material: THREE.Material) => {
      const mesh = new THREE.InstancedMesh(geometry, material, this.capacity);
      mesh.frustumCulled = false;
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.count = 0;
      this.group.add(mesh);
      return mesh;
    };
    this.kinds = [
      { species: 'fir', pick: (turn, d) => d < NEAR && turn < Math.PI, meshes: [make(firBoughs(1, false), bough), make(firTrunk, bark)] },
      { species: 'fir', pick: (turn, d) => d < NEAR && turn >= Math.PI, meshes: [make(firBoughs(2, false), bough), make(firTrunk, bark)] },
      { species: 'fir', pick: (_turn, d) => d >= NEAR, meshes: [make(firBoughs(3, true), bough), make(firTrunk, bark)] },
      { species: 'birch', pick: () => true, meshes: [make(birchTwigs(3), twig), make(birchTrunk, white)] },
      { species: 'shrub', pick: () => true, meshes: [make(shrubTwigs(), twig)] },
    ];
  }

  reset(forest: Forest): void {
    this.forest = forest;
    this.centre = '';
  }

  /** 차가 다른 칸으로 넘어갔을 때만 다시 채워요. */
  update(x: number, z: number): void {
    const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
    const key = `${cx},${cz}`;
    if (key === this.centre) return;
    this.centre = key;
    const reach = Math.ceil(this.radius / CELL);
    const matrix = new THREE.Matrix4(), turn = new THREE.Quaternion(), euler = new THREE.Euler(), at = new THREE.Vector3(), size = new THREE.Vector3();
    const counts = this.kinds.map(() => 0);
    for (let i = cx - reach; i <= cx + reach; i++) for (let j = cz - reach; j <= cz + reach; j++) {
      if (Math.hypot(i - cx, j - cz) * CELL > this.radius) continue;
      for (const tree of this.forest.cell(i, j)) {
        const k = this.kinds.findIndex((kind) => kind.species === tree.species && kind.pick(tree.turn, Math.hypot(tree.x - x, tree.z - z)));
        if (counts[k] >= this.capacity) continue;
        matrix.compose(at.set(tree.x, tree.y, tree.z), turn.setFromEuler(euler.set(tree.lean, tree.turn, tree.lean)), size.setScalar(tree.scale));
        for (const mesh of this.kinds[k].meshes) mesh.setMatrixAt(counts[k], matrix);
        counts[k]++;
      }
    }
    this.kinds.forEach((kind, k) => {
      for (const mesh of kind.meshes) { mesh.count = counts[k]; mesh.instanceMatrix.needsUpdate = true; }
    });
    this.forest.clear((i, j) => Math.abs(i - cx) <= reach + 2 && Math.abs(j - cz) <= reach + 2);
  }
}

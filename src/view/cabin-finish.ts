import * as THREE from 'three';
import { createRng } from '../sim/random.ts';
import { paint } from './textures.ts';

function grain(woven: boolean) {
  const size = 256, rng = createRng(213);
  const h = new Float32Array(size * size), data = new Uint8ClampedArray(h.length * 4);
  const at = (x: number, y: number) => ((y & 255) << 8) + (x & 255);
  // 불규칙한 가죽 무늬의 경계만 눌러요. 격자 양 끝도 같은 이웃을 찾아야 이음매가 사라져요.
  const cells = Float32Array.from({ length: 64 * 64 * 2 }, rng);
  const pebble = (x: number, y: number) => {
    let first = Infinity, second = Infinity;
    const col = x >> 2, row = y >> 2;
    for (let j = row - 1; j <= row + 1; j++) for (let i = col - 1; i <= col + 1; i++) {
      const index = ((j & 63) * 64 + (i & 63)) * 2;
      const dx = i + cells[index] - x * 0.25, dy = j + cells[index + 1] - y * 0.25;
      const d = dx * dx + dy * dy;
      if (d < first) { second = first; first = d; }
      else if (d < second) second = d;
    }
    return Math.min(1, (second - first) * 3.2);
  };
  for (let i = 0; i < h.length; i++) {
    const x = i % size, y = i >> 8;
    h[i] = woven ? 0.4 * Math.sin(x * Math.PI / 2 + Math.sin(y * Math.PI / 4)) + rng() * 0.45
      : rng() * 0.45 + pebble(x, y) * 0.55;
  }
  for (let i = 0; i < h.length; i++) {
    const x = i % size, y = i >> 8;
    data[i * 4] = 128 + 72 * (h[at(x - 1, y)] - h[at(x + 1, y)]);
    data[i * 4 + 1] = 128 + 72 * (h[at(x, y - 1)] - h[at(x, y + 1)]);
    data[i * 4 + 2] = 250;
    data[i * 4 + 3] = 255;
  }
  const map = new THREE.DataTexture(new Uint8Array(data.buffer), size, size);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.generateMipmaps = true;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.magFilter = THREE.LinearFilter;
  map.anisotropy = 4;
  map.needsUpdate = true;
  return map;
}

// 창틀과 기둥 사이로 보이는 하늘, 눈밭과 가로등만 작은 반사 지도에 담아요.
function windows() {
  const map = paint(256, 128, g => {
    g.fillStyle = '#08080a';
    g.fillRect(0, 0, 256, 128);
    for (const [x, w, y] of [[0, 28, 48], [33, 46, 35], [84, 88, 38], [177, 46, 35], [228, 28, 48]]) {
      const sky = g.createLinearGradient(0, y, 0, 89);
      sky.addColorStop(0, '#a5bed3');
      sky.addColorStop(0.54, '#475564');
      sky.addColorStop(0.65, '#cad9ed');
      sky.addColorStop(1, '#657790');
      g.fillStyle = sky;
      g.fillRect(x, y, w, 82 - y);
      g.fillStyle = '#fff9eb';
      g.fillRect(x, y, w, 2);
      g.fillRect(x + w * 0.27, y + 2, w * 0.08, 13);
    }
  });
  map.wrapS = THREE.RepeatWrapping;
  return map;
}

export function finishes(car: THREE.Group, light: THREE.Color) {
  const env = windows(), leather = grain(false), weave = grain(true);
  const surface = (roughness: number, normalMap: THREE.Texture | null, relief: number, metalness = 0) => {
    const mat = new THREE.MeshStandardMaterial({
      side: THREE.DoubleSide, vertexColors: true, roughness, metalness,
      normalMap, normalScale: new THREE.Vector2(relief, relief),
    });
    // 길에서 튀어 오른 빛은 지붕과 문에 막혀 조금만 들어와요.
    mat.defines!.INDOORS = '';
    mat.onBeforeCompile = shader => {
      shader.uniforms.carWorld = { value: car.matrixWorld };
      shader.uniforms.windows = { value: env };
      shader.uniforms.outside = { value: light };
      shader.vertexShader = 'uniform mat4 carWorld; varying vec3 cabinPos;\n' + shader.vertexShader.replace(
        '#include <project_vertex>', `#include <project_vertex>
        cabinPos = ((modelMatrix * vec4(transformed, 1.)).xyz - carWorld[3].xyz) * mat3(carWorld);`);
      shader.fragmentShader = `
        uniform sampler2D windows;
        uniform vec3 outside;
        uniform mat4 carWorld;
        varying vec3 cabinPos;
      ` + shader.fragmentShader.replace('#include <opaque_fragment>', `
        vec3 dir = reflect(-geometryViewDir, normal) * mat3(viewMatrix) * mat3(carWorld);
        vec2 st = vec2(.5 + atan(dir.x, -dir.z) * .159155, .5 + dir.y * .5);
        vec3 env = textureLod(windows, st, roughnessFactor * 5.5).rgb;
        float rim = pow(1. - saturate(dot(normal, geometryViewDir)), 3.);
        vec3 n = normal * mat3(viewMatrix) * mat3(carWorld);
        float ao = .19 + .81 * smoothstep(.34, .87, cabinPos.y);
        float value = max(max(diffuseColor.r, diffuseColor.g), diffuseColor.b);
        vec3 bounce = outside * .42 + vec3(.024, .04, .052);
        outgoingLight += diffuseColor.rgb * bounce * (.68 + n.y * .38);
        vec3 cluster = cabinPos - vec3(-.37,.82,-.32);
        float spill = 1. - smoothstep(.018,.19,dot(cluster, cluster));
        outgoingLight += vec3(.038,.108,.095) * spill * diffuseColor.rgb * (1. - n.z * .64);
        float edge = smoothstep(.5,.72,abs(cabinPos.x)) * smoothstep(.5,.92,cabinPos.y);
        outgoingLight += bounce * diffuseColor.rgb * edge * (1.2 - .7 * n.y);
        outgoingLight += env * bounce * (.19 + rim * .72 + metalnessFactor * .58)
          * (1.25 - roughnessFactor) * smoothstep(.001, .042, value);
        outgoingLight *= ao;
        #include <opaque_fragment>
      `);
    };
    return mat;
  };
  return {
    vinyl: surface(0.59, leather, 0.38),
    rubber: surface(0.68, leather, 0.32),
    hide: surface(0.5, leather, 0.53),
    cloth: surface(0.86, weave, 0.56),
    nylon: surface(0.65, weave, 0.38),
    trim: surface(0.39, null, 0),
    metal: surface(0.31, null, 0, 0.62),
    enamel: surface(0.26, null, 0, 0.4),
    snow: surface(0.9, leather, 0.85),
    glow: new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }),
  };
}
export type Finishes = ReturnType<typeof finishes>;

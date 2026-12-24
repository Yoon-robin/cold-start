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

/** 보닛. 엔진 위 가운데는 눈이 녹아 물방울이 맺히고 가장자리는 얼어 있어요. 앞 풍경은 post.ts의 Mirror가 비춰요. */
function lacquer(car: THREE.Group, light: THREE.Color) {
  const mat = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, vertexColors: true, roughness: 0.24, metalness: 0.35 });
  // cabin.ts가 모든 재질의 onBeforeCompile을 같은 함수로 감싸서, 표식이 없으면 three.js가 실내 재질의 셰이더를 나눠 써요.
  Object.assign(mat.defines!, { INDOORS: '', LACQUER: '' });
  // 투명도가 0보다 작은 만큼이 매끈한 정도예요.
  mat.userData.alpha = '-gloss';
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.carWorld = { value: car.matrixWorld };
    shader.uniforms.outside = { value: light };
    shader.vertexShader = 'uniform mat4 carWorld; varying vec3 carPos;\n' + shader.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
      carPos = ((modelMatrix * vec4(transformed, 1.)).xyz - carWorld[3].xyz) * mat3(carWorld);`);
    shader.fragmentShader = `uniform mat4 carWorld; uniform vec3 outside; varying vec3 carPos;
      float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
      float soft(vec2 p) { vec2 i = floor(p), f = fract(p); f *= f * (3. - 2. * f); return mix(mix(hash(i), hash(i + vec2(1., 0.)), f.x), mix(hash(i + vec2(0., 1.)), hash(i + 1.), f.x), f.y); }
      // 물방울: 칸마다 하나씩, 크기와 자리가 달라요. xy는 기울기, z는 덮은 정도예요.
      vec3 beads(vec2 p, float share) {
        vec2 cell = floor(p), at = fract(p) - .5 - (vec2(hash(cell + 3.), hash(cell + 17.)) - .5) * .5;
        float size = hash(cell) < share ? .12 + .22 * hash(cell + 9.) : 0., r = length(at);
        return vec3(at / max(size, .01), 1.) * (1. - smoothstep(size * .82, size, r)) * step(.01, size);
      }
    ` + shader.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
      vec2 spot = carPos.xz;
      // 달리는 바람이 앞쪽 끝의 눈을 쓸어 가고, 눈은 양옆과 유리 밑에 남아요.
      float cold = smoothstep(.36, .74, abs(spot.x) + (soft(spot * 5.) - .5) * .34 + (soft(spot * 19.) - .5) * .12) * (1. - .45 * smoothstep(-1.75, -2.1, spot.y));
      float grain = soft(spot * 260.) * .6 + soft(spot * 610.) * .4, crust = soft(spot * vec2(14., 6.) + 5.) * .5 + soft(spot * 47.) * .25 + grain * .25;
      float frost = smoothstep(.42, .8, crust * .62 + cold * .52);
      vec3 drop = beads(spot * 95., .5) + beads(spot * 41. + 7., .25 * (1. - cold));
      drop *= 1. - frost;
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.46, .5, .54) * (.55 + .8 * grain), frost * .85);
      float gloss = (1. - frost) * (1. - .6 * min(drop.z, 1.));`)
    .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(roughness, .92, frost);')
    .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = metalness * (1. - frost);')
    .replace('#include <normal_fragment_maps>', `normal = normalize(normal + (viewMatrix * vec4(mat3(carWorld) * vec3(drop.x, 0., drop.y), 0.)).xyz * .5);`)
    .replace('#include <opaque_fragment>', `vec3 n = normal * mat3(viewMatrix) * mat3(carWorld);
      outgoingLight += diffuseColor.rgb * (outside * .42 + vec3(.0022, .003, .0038)) * (.68 + n.y * .38);
      #include <opaque_fragment>`);
  };
  return mat;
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
        vec3 bounce = outside * .42 + vec3(.0022, .003, .0038);
        outgoingLight += diffuseColor.rgb * bounce * (.68 + n.y * .38);
        vec3 cluster = cabinPos - vec3(-.37,.82,-.32);
        float spill = 1. - smoothstep(.018,.19,dot(cluster, cluster));
        outgoingLight += vec3(.007,.02,.0175) * spill * diffuseColor.rgb * (1. - n.z * .64);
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
    lacquer: lacquer(car, light),
    snow: surface(0.9, leather, 0.85),
    glow: new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }),
  };
}
export type Finishes = ReturnType<typeof finishes>;

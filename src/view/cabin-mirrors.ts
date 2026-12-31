import * as THREE from 'three';
import type { Finishes } from './cabin-finish.ts';
import { face, group, pad, part, tube } from './cabin-parts.ts';

export function mirrors(body: THREE.Group, m: Finishes, rear: THREE.Texture) {
  const reflection = new THREE.MeshBasicMaterial({ map: rear, color: new THREE.Color(.74, .73, .7) });
  const mirror = group(body, -30, 1317, -420, .102, -.355);
  part(mirror, m.carbon, pad(203, 56, 24, 10, 4).translate(0, 0, -12), 0x353742);
  part(mirror, reflection, face(190, 44, 6, 1, 0, 0, 1).translate(0, 0, 1));
  part(body, m.trim, tube([[-32, 1317, -452], [-32, 1413, -308]], 9), 0x282a2f);
  for (const s of [-1, 1]) {
    const wing = group(body, s*935, 969, -627, .05, -s*.46);
    part(body, m.carbon, tube([[s*789, 867, -667], [s*826, 897, -674], [s*914, 948, -653]], 12, 8, 5), 0x474b55);
    part(wing, m.carbon, pad(171, 91, 69, 30, 21, 5).translate(0, 0, -34), 0x343842);
    const u = s<0?1:.42;
    part(wing, reflection, face(145, 68, 20, u, .12, u-.42, .88).translate(0, 0, 2));
  }
}

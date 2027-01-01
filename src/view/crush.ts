import * as THREE from 'three';
import { isLampBroken, type Damage, type Dent } from '../sim/damage.ts';
import { clamp, noise1, smoothstep } from '../sim/random.ts';

/** 앞과 뒤에서 찌그러지는 곳이 시작되는 자리와 길이(m). 사람이 타는 가운데는 그대로예요. */
const FRONT = { from: 0.94, long: 1.05 } as const, REAR = { from: 1.02, long: 1.02 } as const;
/** 옆면이 들어가는 깊이(m). 더 깊으면 롤케이지가 문을 뚫고 나와요. */
const PIT = 0.1;
/** 눌린 자리 하나가 옆으로 번지는 폭(m) */
const WIDE = 0.42;

/** 그쪽에서 눌린 자리만 세기(0..1)와 함께 골라요. 모서리를 비스듬히 박으면 앞과 옆이 나눠 받아요. */
const facing = (dents: readonly Dent[], toward: (d: Dent) => number) =>
  dents.map((d) => ({ ...d, amount: (d.deep / WIDE) * smoothstep(0.3, 0.75, toward(d)) })).filter((d) => d.amount > 0);

/**
 * 눌린 자리마다 차체를 구겨요. 앞은 보닛이 접혀 솟고 범퍼가 한쪽으로 처지고, 뒤는 짧게 밀리고, 옆은 문짝이 움푹 들어가요.
 * worn은 칠이 벗겨진 정도(0..1)라 셰이더가 읽어요.
 */
export function crush(whole: THREE.BufferGeometry, { dents }: Damage): THREE.BufferGeometry {
  const g = whole.clone(), p = g.getAttribute('position'), old = whole.getAttribute('normal');
  const front = facing(dents, (d) => d.nz), rear = facing(dents, (d) => -d.nz), sides = facing(dents, (d) => Math.abs(d.nx));
  const all = (list: typeof front) => Math.min(1, Math.hypot(...list.map((d) => d.amount)));
  const near = (list: typeof front, x: number) => Math.min(1, list.reduce((sum, d) => sum + d.amount * Math.exp(-(((x - d.x) / WIDE) ** 2)), 0));
  const ahead = all(front), behind = all(rear), lean = Math.sign(front.reduce((sum, d) => sum + d.x * d.amount, 0));
  const moved = new Float32Array(p.count), worn = new Float32Array(p.count);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    let dx = 0, dy = 0, dz = 0;
    const t = ahead ? clamp((-z - FRONT.from) / FRONT.long, 0, 1) : 0;
    if (t) {
      const hard = near(front, x), rise = t < 0.45 ? t / 0.45 : (1 - t) / 0.55, crease = ahead * noise1(x * 5 + y * 3, 51) * smoothstep(0.35, 0.9, t);
      dx += x * 0.05 * t * ahead;
      dy += smoothstep(0.6, 0.74, y) * rise * 0.2 * (0.35 * ahead + 0.65 * hard) + crease * 0.025 - 0.05 * t ** 3 * ahead;
      dz += 0.42 * t ** 2.2 * (0.3 * ahead + 0.7 * hard) + crease * 0.05;
      // 잡아 주던 곳이 떨어진 쪽으로 범퍼가 처져요.
      dy -= 0.085 * ahead * smoothstep(0.5, 0.22, y) * smoothstep(0.6, 0.95, t) * smoothstep(-0.7, 0.9, x * lean);
      worn[i] = hard * smoothstep(0.5, 1, t);
    }
    const u = behind ? clamp((z - REAR.from) / REAR.long, 0, 1) : 0;
    if (u) {
      const hard = near(rear, x), crease = behind * noise1(x * 6 + y * 4, 77) * smoothstep(0.4, 1, u);
      dy += crease * 0.02 + 0.035 * hard * smoothstep(0.7, 0.9, y) * Math.sin(Math.PI * u);
      dz -= 0.3 * u ** 2.4 * (0.25 * behind + 0.75 * hard) + crease * 0.04;
      worn[i] = Math.max(worn[i], hard * smoothstep(0.6, 1, u));
    }
    for (const d of sides) {
      const side = -Math.sign(d.nx), far = ((z - d.z) / 0.46) ** 2 + ((y - 0.56) / 0.4) ** 2;
      const pit = d.amount * Math.exp(-far) * smoothstep(0.35, 0.8, x * side);
      if (pit < 0.002) continue;
      dx -= side * PIT * pit ** 0.8 * (1 + 0.18 * noise1(z * 7 + y * 5, 23));
      worn[i] = Math.max(worn[i], Math.min(1, 1.3 * pit));
    }
    moved[i] = Math.hypot(dx, dy, dz);
    if (moved[i]) p.setXYZ(i, x + dx, y + dy, z + dz);
  }
  g.computeVertexNormals();
  // 눌리지 않은 곳은 빛을 받는 결까지 그대로 두고, 그 사이는 이어요.
  const fresh = g.getAttribute('normal'), a = new THREE.Vector3(), b = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    a.fromBufferAttribute(old, i);
    b.fromBufferAttribute(fresh, i).lerp(a, 1 - smoothstep(0.004, 0.03, moved[i])).normalize();
    fresh.setXYZ(i, b.x, b.y, b.z);
  }
  return g.setAttribute('worn', new THREE.BufferAttribute(worn, 1));
}

/** 깨진 등의 빛을 꺼요. end는 -1이면 앞, 1이면 뒤예요. */
export function darken(lamps: THREE.BufferGeometry, damage: Damage, end: number): THREE.BufferGeometry {
  const p = lamps.getAttribute('position'), color = lamps.getAttribute('color').clone();
  for (let i = 0; i < p.count; i++) if (isLampBroken(damage, p.getX(i), end)) color.setXYZ(i, color.getX(i) * 0.02, color.getY(i) * 0.02, color.getZ(i) * 0.02);
  return lamps.setAttribute('color', color);
}

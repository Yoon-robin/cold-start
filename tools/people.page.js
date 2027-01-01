// tools/people.mjs가 브라우저 안에서 돌리는 쪽이에요. 여름옷을 입고 춤추는 사람 일곱을 겨울 관중으로 바꿔 그림 한 장과 정점 묶음으로 구워요.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { spectator } from '/src/view/spectator.ts';

const TILE = 512, WIDE = TILE * 4, TALL = TILE * 2, V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v)), smooth = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const SIDES = [['L', 1], ['R', -1]];
/** 부위. spectator.ts의 종류와 번호가 같고, 17부터는 여기에만 있어요: 외투 자락, 얼굴과 머리카락, 손, 장화, 뒤집어쓴 후드, 후드의 털, 등에 늘어진 후드 */
const COAT = 1, LEGS = 2, SCARF = 4, HAT = 5, POM = 6, PACK = 7, LAMP = 8, RADIO = 13, SNOW = 16, HEM = 17, FACE = 18, HAND = 19, BOOT = 20, COWL = 21, FUR = 22, HOOD = 24;

/** 사람마다 다른 몸가짐과 옷. feet는 [밖으로, 앞으로, 발끝을 벌린 각], lean은 [앞으로 숙임, 옆으로 기움], head는 [숙임, 돌림], hem은 외투 끝의 높이(m) */
const PEOPLE = {
  BuMan10: { tall: 1.69, coat: 'quilt', hat: 'beanie', hem: .83, puff: 1, feet: [[.11, .03, .2], [.12, -.05, .35]], lean: [.05, .02], head: [.06, .1], hip: .02 },
  Man10: { tall: 1.7, coat: 'field', hat: 'cap', hem: .74, puff: .55, feet: [[.16, .02, .3], [.15, 0, .25]], lean: [.02, 0], head: [.02, -.06], hip: 0 },
  Man11: { tall: 1.72, coat: 'plain', hat: 'beanie', hem: .68, puff: .8, feet: [[.09, .07, .1], [.13, -.05, .4]], lean: [.08, -.03], head: [.1, .15], hip: -.03 },
  Man12: { tall: 1.7, coat: 'quilt', hat: 'trapper', hem: .8, puff: 1.15, feet: [[.18, -.02, .35], [.14, .04, .2]], lean: [.06, .03], head: [.04, -.12], hip: .03 },
  Woman10: { tall: 1.62, coat: 'plain', hat: 'pom', hem: .6, puff: .8, feet: [[.07, .02, .15], [.08, -.02, .1]], lean: [.05, 0], head: [.05, .08], hip: -.01 },
  BuWoman13_800: { tall: 1.64, coat: 'quilt', hat: 'band', hem: .52, puff: .9, feet: [[.1, -.04, .2], [.07, .07, .05]], lean: [.03, -.03], head: [.03, -.1], hip: .035 },
  Woman14: { tall: 1.63, coat: 'field', hat: 'beanie', hem: .72, puff: .7, feet: [[.12, 0, .25], [.12, .03, .25]], lean: [.07, .02], head: [.08, .05], hip: -.025 },
};

/** 팔의 자세. 좌표는 [몸 밖으로, 위로, 앞으로]이고 hand는 손바닥의 가운데(m), dir은 손끝, palm은 손바닥이 보는 쪽, pole은 팔꿈치가 나가는 쪽, curl은 주먹을 쥔 정도예요.
    crowd.ts가 이 차례를 그대로 써요: 주머니, 팔짱, 내린 팔, 손뼉, 머리 옆, 높이 든 팔, 찍기, 깃대 쥐기 */
const pocket = { hand: [.118, .9, .09], dir: [-.3, -.87, .38], palm: [-.7, .1, -.7], pole: [.42, 0, -.9], curl: .3, shrug: .05 };
const folded = (y, z) => ({ hand: [-.14, y, z], dir: [-.95, .12, -.25], palm: [-.2, 0, -1], pole: [.75, -.65, .05], curl: .35, shrug: .03 });
const up = (y) => ({ hand: [.418, y, .217], dir: [.02, .97, .22], palm: [-.35, -.1, .93], pole: [.85, -.35, -.35], curl: .25, shrug: .22 });
/** 깃대와 나팔, 조명탄을 쥔 손. 막대(crowd.ts의 held)는 x .418, z .272에 서고, 손바닥에서 3.5 cm 떨어진 데를 지나요. 키 작은 사람도 팔이 닿는 높이예요. */
const grip = { hand: [.452, 1.7, .279], dir: [-.25, .3, .9], palm: [-.97, 0, -.2], pole: [.85, -.35, -.35], curl: 1.15, shrug: .12 };
const POSES = [
  [pocket, pocket], [folded(1.2, .245), folded(1.13, .275)],
  ...[
    { hand: [.27, .79, .05], dir: [-.06, -1, .16], palm: [-1, 0, -.15], pole: [.5, 0, -.85], curl: .55, shrug: 0 },
    { hand: [.035, 1.25, .37], dir: [-.2, .72, .66], palm: [-1, -.15, 0], pole: [.72, -.68, -.1], curl: .05, shrug: .04 },
    { hand: [.35, 1.5, .28], dir: [-.1, .93, .3], palm: [-.6, 0, .8], pole: [.6, -.78, -.15], curl: .15, shrug: .1 },
  ].map((arm) => [arm, arm]),
  [up(1.898), up(1.834)],
  [{ hand: [.088, 1.47, .325], dir: [-.3, .88, .3], palm: [-.9, 0, .3], pole: [.5, -.85, .05], curl: .5, shrug: .08 }, { hand: [.088, 1.48, .325], dir: [-.3, .88, .3], palm: [-.9, 0, .3], pole: [.5, -.85, .05], curl: .5, shrug: .08 }],
  [grip, pocket],
];
/** 내린 팔로 선 자세에서 옷을 지어요. */
const PLAIN = 2;
/** 머리뼈에서 정수리까지(m) */
const SKULL = .208;

const frame = (a, b) => { const x = a.clone().normalize(), z = x.clone().cross(b).normalize(); return new THREE.Matrix4().makeBasis(x, z.clone().cross(x), z); };
/** 뼈의 제 축 a, b가 세상의 to, by를 보게 돌려요. */
const aim = (a, b, to, by) => frame(to, by).multiply(frame(a, b).transpose());

/** 뼈대: 이름마다 묶일 때의 자리와 방향. 모델을 만든 쪽의 규칙이라 뼈마다 제 y축이 뼈를 따라가요. */
function readRig(mesh) {
  const names = mesh.skeleton.bones.map(({ name }) => name.replace(/^CC_Base_|_0?\d+$/g, '')), rig = {};
  names.forEach((name, i) => { const inverse = mesh.skeleton.boneInverses[i], rest = inverse.clone().invert(); rig[name] = { inverse, at: V().setFromMatrixPosition(rest), turn: new THREE.Matrix4().extractRotation(rest) }; });
  return { names, rig };
}
const PARENT = { Waist: 'Hip', Spine01: 'Waist', Spine02: 'Spine01', NeckTwist01: 'Spine02', Head: 'NeckTwist01' };
const Y = V(0, 1, 0), Z = V(0, 0, 1);

/** 뼈마다 묶인 자리에서 이 자세의 자리로 옮기는 행렬 */
function stand({ rig }, spec, arms, scale, sole) {
  const turn = {}, at = {}, moves = {};
  const offset = (child, parent) => rig[child].at.clone().sub(rig[parent].at).applyMatrix4(rig[parent].turn.clone().transpose()).multiplyScalar(scale);
  const hang = (child, parent) => { at[child] = offset(child, parent).applyMatrix4(turn[parent]).add(at[parent]); };
  const spine = (k, pitch, yaw) => aim(Y, Z, V(Math.sin(spec.lean[1]) * k, 1, Math.sin(pitch)), V(Math.sin(yaw), 0, Math.cos(yaw)));
  // 엉덩이 높이는 먼저 펴지는 다리에 맞춰요.
  turn.Hip = spine(-1.5, 0, 0);
  const feet = SIDES.map(([side, sign], i) => { const [out, ahead, toe] = spec.feet[i], length = rig[`${side}_Calf`].at.distanceTo(rig[`${side}_Thigh`].at) + rig[`${side}_Foot`].at.distanceTo(rig[`${side}_Calf`].at);
    return { side, sign, toe, ankle: V(sign * out, sole * scale, ahead), hip: offset(`${side}_Thigh`, 'Hip').applyMatrix4(turn.Hip), reach: length * scale * .992 }; });
  at.Hip = V(spec.hip, Math.min(...feet.map(({ ankle, hip, reach }) => ankle.y - hip.y + Math.sqrt(reach ** 2 - (spec.hip + hip.x - ankle.x) ** 2 - (hip.z - ankle.z) ** 2))), 0);
  const [lean] = spec.lean, [nod, look] = spec.head;
  for (const [name, k, pitch, yaw] of [['Waist', .4, lean * .5, 0], ['Spine01', .8, lean, 0], ['Spine02', 1, lean * 1.3, look * .2], ['NeckTwist01', .6, lean + .2, look * .5], ['Head', .2, nod, look]]) { hang(name, PARENT[name]); turn[name] = spine(k, pitch, yaw); }
  /** 두 뼈로 from에서 to까지 뻗고 관절은 pole 쪽으로 내밀어요. */
  const bend = (one, two, end, to, pole, axes, span) => {
    const a = rig[two].at.distanceTo(rig[one].at) * scale, b = rig[end].at.distanceTo(rig[two].at) * scale, way = to.clone().sub(at[one]), far = Math.min(way.length(), (a + b) * span), along = way.clone().normalize();
    const x = (a * a - b * b + far * far) / (2 * far), h = Math.sqrt(Math.max(1e-6, a * a - x * x)), side = pole.clone().addScaledVector(along, -pole.dot(along)).normalize();
    at[two] = at[one].clone().addScaledVector(along, x).addScaledVector(side, h); at[end] = at[one].clone().addScaledVector(along, far);
    const first = at[two].clone().sub(at[one]), next = at[end].clone().sub(at[two]), hinge = first.clone().cross(next).normalize();
    turn[one] = aim(Y, axes[0], first, hinge); turn[two] = aim(Y, axes[1], next, hinge);
  };
  for (const { side, sign, toe, ankle } of feet) {
    hang(`${side}_Thigh`, 'Hip'); bend(`${side}_Thigh`, `${side}_Calf`, `${side}_Foot`, ankle, V(Math.sin(toe) * sign, 0, 1), [V(-1, 0, 0), V(-1, 0, 0)], 1);
    turn[`${side}_Foot`] = aim(V(0, .87, .48), V(0, -.48, .87), V(Math.sin(toe) * sign, 0, Math.cos(toe)), Y);
  }
  for (const [i, [side, sign]] of SIDES.entries()) {
    const { hand, dir, palm, pole, shrug } = arms[i], own = ([x, y, z]) => V(x * sign, y, z), tip = own(dir).normalize();
    hang(`${side}_Clavicle`, 'Spine02'); turn[`${side}_Clavicle`] = aim(Y, V(-.35 * sign, -.3, .87), V(sign * .96, .16 + shrug, -.14), Z);
    hang(`${side}_Upperarm`, `${side}_Clavicle`);
    bend(`${side}_Upperarm`, `${side}_Forearm`, `${side}_Hand`, own(hand).addScaledVector(tip, -.085), own(pole), [V(.87, 0, .49 * sign), V(.96, 0, .28 * sign)], .995);
    turn[`${side}_Hand`] = aim(Y, V(sign, 0, 0), tip, own(palm));
  }
  for (const name in turn) moves[name] = turn[name].clone().setPosition(at[name]).multiply(new THREE.Matrix4().makeScale(scale, scale, scale)).multiply(rig[name].turn.clone().transpose().multiply(new THREE.Matrix4().makeTranslation(-rig[name].at.x, -rig[name].at.y, -rig[name].at.z)));
  return { moves, at };
}

/** 손가락을 손바닥 쪽으로 말아요. 손목에서 8 cm부터가 손가락이에요(모델의 cm). */
function curl(rig, side, sign, point, amount) {
  const { at, turn } = rig[`${side}_Hand`], p = point.clone().sub(at).applyMatrix4(turn.clone().transpose()), t = p.y - 8; if (t <= 0) return point;
  const k = amount * 1.5 / 9, a = k * t, x = p.x * sign; if (a < .01) return point;
  p.set(((1 - Math.cos(a)) / k + x * Math.cos(a)) * sign, 8 + Math.sin(a) / k - x * Math.sin(a), p.z);
  return p.applyMatrix4(turn).add(at);
}

/** 정점. at과 normal은 묶인 자세의 자리와 방향, skin은 [뼈, 무게]들 */
class Body {
  points = []; index = [];
  add(point) { this.points.push({ shade: 1, ...point }); return this.points.length - 1; }
}
const ruled = (skin, at, moves) => { const p = V(); for (const [bone, w] of skin) p.addScaledVector(at.clone().applyMatrix4(moves[bone]), w); return p; };
const turned = (skin, normal, moves) => { const n = V(); for (const [bone, w] of skin) n.addScaledVector(normal.clone().transformDirection(moves[bone]), w); return n.normalize(); };

/** 몸을 부위로 나누고 외투와 바지를 부풀려요. 부위의 경계에서는 정점을 나눠서 소매 끝과 바짓단이 살에서 떨어져요. */
function dress(mesh, { names, rig }, spec) {
  const { position, uv, skinIndex, skinWeight } = mesh.geometry.attributes, { index } = mesh.geometry, body = new Body(), raw = [];
  for (let i = 0; i < position.count; i++) {
    const skin = new Map(); for (let k = 0; k < 4; k++) { const w = skinWeight.getComponent(i, k); if (w > .02) skin.set(names[skinIndex.getComponent(i, k)], w); }
    const sum = [...skin.values()].reduce((a, b) => a + b, 0);
    raw.push({ at: V().fromBufferAttribute(position, i), skin: [...skin].map(([bone, w]) => [bone, w / sum]), u: uv.getX(i), v: uv.getY(i) });
  }
  // 그림이 갈라진 데서도 같은 자리의 정점은 같은 쪽으로 부풀어야 틈이 안 벌어져요.
  const key = ({ x, y, z }) => `${x.toFixed(2)},${y.toFixed(2)},${z.toFixed(2)}`, normals = new Map(), faces = [];
  for (let i = 0; i < index.count; i += 3) {
    const ids = [0, 1, 2].map((k) => index.getX(i + k)), [a, b, c] = ids.map((id) => raw[id].at), n = b.clone().sub(a).cross(c.clone().sub(a)); faces.push(ids);
    for (const p of [a, b, c]) normals.set(key(p), (normals.get(key(p)) ?? V()).add(n));
  }
  for (const n of normals.values()) n.normalize();
  const hip = rig.Hip.turn.clone().transpose(), tall = (p) => p.clone().sub(rig.Hip.at).applyMatrix4(hip).y;
  const REGION = { Head: FACE, NeckTwist01: FACE, L_Hand: HAND, R_Hand: HAND, L_Thigh: LEGS, R_Thigh: LEGS, L_Calf: LEGS, R_Calf: LEGS, L_Foot: BOOT, R_Foot: BOOT }, made = new Map();
  for (const ids of faces) {
    const votes = new Map(); for (const id of ids) for (const [bone, w] of raw[id].skin) { const kind = REGION[bone] ?? COAT; votes.set(kind, (votes.get(kind) ?? 0) + w); }
    let [[kind]] = [...votes].sort((a, b) => b[1] - a[1]);
    // 엉덩이 아래는 바지예요. 외투에 두면 자락 밑으로 삐져나와요.
    if (kind === COAT && ids.every((id) => raw[id].skin.some(([bone, w]) => /Hip|Thigh/.test(bone) && w > .3)) && ids.reduce((sum, id) => sum + tall(raw[id].at), 0) < -12) kind = LEGS;
    body.index.push(...ids.map((id) => {
      const name = `${id}/${kind}`; if (made.has(name)) return made.get(name);
      const p = raw[id], n = normals.get(key(p.at)), on = Object.fromEntries(p.skin), arm = ['L', 'R'].map((s) => (on[`${s}_Upperarm`] ?? 0) + (on[`${s}_Forearm`] ?? 0) + (on[`${s}_Hand`] ?? 0)), sleeve = Math.max(...arm);
      const thick = kind === COAT ? (1.3 + 1.9 * spec.puff) * (1 - .32 * sleeve) : kind === LEGS ? 1.3 : kind === BOOT ? 1.1 : kind === HAND ? .35 : 0;
      const k = body.add({ at: p.at.clone().addScaledVector(n, thick), normal: n.clone(), skin: p.skin, u: p.u, v: p.v, kind }); made.set(name, k); return k;
    }));
  }
  return body;
}

/** 둘레 n 방향마다 몸이 가장 멀리 나온 거리 */
const girth = (points, center, n) => Array.from({ length: n }, (_, i) => { const a = i / n * Math.PI * 2, x = Math.sin(a), z = Math.cos(a); return points.reduce((most, p) => Math.max(most, (p.x - center.x) * x + (p.z - center.z) * z), .03); });

/** 모자, 목도리, 후드, 외투 자락, 배낭을 지어 뼈에 달아요. 자리는 모두 내린 팔로 선 자세에서 재요. */
function outfit(body, spec, moves, joint) {
  const spots = body.points.map((p) => ({ ...p, now: ruled(p.skin, p.at, moves) })), of = (test) => spots.filter(test).map(({ now }) => now), back = {};
  for (const bone in moves) back[bone] = moves[bone].clone().invert();
  const pin = (bone, p, kind, u, v, shade) => body.add({ at: p.clone().applyMatrix4(back[bone]), normal: V(), skin: [[bone, 1]], kind, u, v, shade, loose: true });
  /** 고리를 이어 통을 만들어요. rows: [가운데, 방향마다의 반지름, 밝기, 뼈]. patch는 그림 자리 */
  const tube = (kind, patch, rows, n, { tip = false, from = 0, to = n } = {}) => {
    const [l, t, w, h] = patch, ids = rows.map(([c, r, shade, bone], j) => Array.from({ length: n + 1 }, (_, i) => { const a = i / n * Math.PI * 2, far = typeof r === 'number' ? r : r[i % n]; return pin(bone, V(c.x + Math.sin(a) * far, c.y + (c.tilt ?? 0) * Math.cos(a), c.z + Math.cos(a) * far), kind, l + w * i / n, t + h * (1 - j / (rows.length - 1)), shade); }));
    for (let j = 1; j < ids.length; j++) for (let i = from; i < to; i++) body.index.push(ids[j - 1][i], ids[j - 1][i + 1], ids[j][i + 1], ids[j - 1][i], ids[j][i + 1], ids[j][i]);
    if (tip) { const last = ids.at(-1); for (let i = 1; i < n - 1; i++) body.index.push(last[0], last[i], last[i + 1]); }
    return ids;
  };
  const more = (r, by) => r.map((x) => x + by), at = (x, y, z, tilt) => Object.assign(V(x, y, z), { tilt });

  // 외투 자락
  const trunk = (y, wide = .06) => of((p) => (p.kind === COAT || p.kind === LEGS) && Math.abs(p.now.y - y) < wide && !p.skin.some(([bone, w]) => /arm|Hand/.test(bone) && w > .3));
  const mid = (list) => { const box = new THREE.Box3().setFromPoints(list); return box.getCenter(V()); }, waist = trunk(.98), c = mid(waist), low = mid(trunk(.85));
  const loose = (y, by) => { const list = trunk(y, .09); return more(girth(list, c, 12), by); }, hem = spec.hem, hang = loose(.86, .022), cloth = spec.coat === 'quilt' ? QUILT : NYLON, foot = spec.coat === 'quilt' ? -.012 : .012;
  tube(HEM, cloth, [[at(c.x, hem + .02, low.z), more(hang, -.03 + foot), .25, 'Hip'], [at(c.x, hem, low.z), more(hang, foot), .8, 'Hip'], [at(c.x, hem + .05, low.z), more(hang, .006), .95, 'Hip'], [at(c.x, (hem + 1.02) / 2, (c.z + low.z) / 2), more(hang, .002), 1, 'Hip'], [at(c.x, .98, c.z), loose(.98, .012), .98, 'Hip'], [at(c.x, 1.06, c.z), loose(1.06, -.012), .9, 'Waist']], 12);

  // 목과 머리
  const base = joint.Head, top = base.y + SKULL, brow = base.y + .118, hat = spec.hat !== 'band', on = (p) => p.kind === FACE && p.skin.some(([bone, w]) => bone === 'Head' && w > .5);
  const h = V(base.x, 0, base.z + .018), r = girth(of((p) => on(p) && p.now.y > brow - .06 && p.now.y < brow + .03), h, 10).map((x) => Math.min(x, .112));
  // 부푼 머리는 모자 안으로 눌러 넣어요.
  if (hat) for (const p of body.points) if (on(p)) { const q = ruled(p.skin, p.at, moves); if (q.y < brow - .015) continue; const far = Math.hypot(q.x - h.x, q.z - h.z), most = .088 * Math.sqrt(Math.max(.05, 1 - ((q.y - brow) / (SKULL - .1)) ** 2)); if (far > most) { q.x = h.x + (q.x - h.x) * most / far; q.z = h.z + (q.z - h.z) * most / far; } q.y = Math.min(q.y, top - .012); p.at = q.applyMatrix4(back.Head); p.skin = [['Head', 1]]; }
  const collar = base.y - .1, neck = of((p) => p.kind === FACE && p.now.y < base.y + .005 && p.now.y > collar - .01 && Math.hypot(p.now.x - base.x, p.now.z - base.z) < .1), n = mid(neck), wrap = girth(neck, n, 10);
  tube(COAT, NYLON, [[at(n.x, collar - .05, n.z - .005), more(wrap, .075), .9, 'Spine02'], [at(n.x, collar + .035, n.z), more(wrap, .045), .95, 'Spine02'], [at(n.x, collar + .09, n.z + .005, -.012), more(wrap, .036), 1, 'Spine02'], [at(n.x, collar + .085, n.z + .005, -.012), more(wrap, .018), .3, 'Spine02']], 10);
  tube(SCARF, KNIT, [[at(n.x, collar - .005, n.z), more(wrap, .03), .5, 'NeckTwist01'], [at(n.x, collar + .025, n.z + .006), more(wrap, .058), .85, 'NeckTwist01'], [at(n.x, collar + .07, n.z + .008, -.01), more(wrap, .054), 1, 'NeckTwist01'], [at(n.x, collar + .097, n.z + .006, -.014), more(wrap, .026), .5, 'NeckTwist01']], 10);
  const cover = (rows, patch, tip = true, tilt = .012) => tube(HAT, patch, rows.map(([y, by, shade, z = 0]) => [at(h.x, y, h.z + z, tilt), r.map((x) => x * by[0] + by[1]), shade, 'Head']), 10, { tip });
  if (spec.hat === 'band') cover([[brow - .035, [1, .004], .5], [brow - .03, [1, .016], .95], [brow + .035, [1, .016], 1], [brow + .04, [1, .002], .6]], KNIT, false, .01);
  else if (spec.hat === 'cap') {
    cover([[brow + .002, [1, .004], .6], [brow + .012, [1, .012], .9], [brow + .06, [.97, .01], 1], [top - .005, [.8, 0], 1], [top + .018, [.42, 0], .95]], NYLON);
    const edge = [-2, -1, 0, 1, 2].map((i) => { const a = i * .36; return [r[0] * Math.sin(a) * .92, r[0] * Math.cos(a) * .98, a]; }), ids = edge.map(([x, z, a], i) => [pin('Head', V(h.x + x, brow + .014, h.z + z), HAT, ...spot(NYLON, i / 4, .9), .7), pin('Head', V(h.x + x * 1.02, brow - .012 - .012 * Math.abs(a), h.z + z + .075 * Math.cos(a * 1.1)), HAT, ...spot(NYLON, i / 4, .5), .9)]);
    for (let i = 1; i < 5; i++) body.index.push(ids[i - 1][0], ids[i - 1][1], ids[i][1], ids[i - 1][0], ids[i][1], ids[i][0]);
  } else {
    const fur = spec.hat === 'trapper', slouch = spec.hat === 'pom' ? .012 : 0;
    cover([[brow - .018, [1, .002], .45], [brow - .016, [1, .02], .85], [brow + .022, [1, .025], 1], [brow + .034, [1, .014], .62], [brow + .07, [.98, .016], .95], [top + .002, [.8, .01], 1], [top + .03 + slouch, [.45, 0], 1], [top + .037 + slouch, [.12, 0], .95]], fur ? FLEECE : KNIT);
    // 귀를 덮는 털모자
    if (fur) for (const sign of [1, -1]) {
      const ids = [[.045, .02], [.05, -.045], [.03, -.1]].map(([z, y], j) => [-1, 1].map((k) => pin('Head', V(h.x + sign * (r[3] + .022 - .008 * j), brow + y, h.z - .012 + k * z), HAT, ...spot(FLEECE, (k + 1) / 2, j / 2), 1 - .15 * j)));
      for (let j = 1; j < 3; j++) body.index.push(ids[j - 1][0], ids[j - 1][1], ids[j][1], ids[j - 1][0], ids[j][1], ids[j][0]);
    }
    tube(POM, FLEECE, [[at(h.x, top + .03, h.z), .018, .6, 'Head'], [at(h.x, top + .062, h.z), .04, .95, 'Head'], [at(h.x, top + .09, h.z), .018, 1, 'Head']], 6, { tip: true });
  }
  // 등에 늘어진 후드
  const nape = { x: n.x, y: collar, z: Math.min(...of((p) => p.kind === COAT && Math.abs(p.now.x - n.x) < .15 && p.now.z < n.z && p.now.y > collar - .24 && p.now.y < collar + .02).map((p) => p.z)) - .012 }, sag = (by, wide) => Array.from({ length: 8 }, (_, i) => { const a = i / 8 * Math.PI * 2; return Math.hypot(Math.sin(a) * wide, Math.cos(a) * by); });
  tube(HOOD, NYLON, [[at(nape.x, nape.y - .15, nape.z - .005), sag(.03, .05), .6, 'Spine02'], [at(nape.x, nape.y - .09, nape.z - .012), sag(.055, .125), .95, 'Spine02'], [at(nape.x, nape.y + .005, nape.z), sag(.07, .145), 1, 'Spine02'], [at(nape.x, nape.y + .035, nape.z + .01), sag(.04, .12), .45, 'Spine02']], 8, { tip: true });
  // 뒤집어쓴 후드. 얼굴 쪽은 터 놓고 둘레에 털을 둘러요.
  const N = 10, over = [[collar - .03, .07, .8], [collar + .07, .065, .95], [brow - .08, .05, 1], [brow + .03, .046, 1], [top - .01, .03, 1], [top + .045, -.045, .95]], open = 1, cowl = tube(COWL, NYLON, over.map(([y, by, shade]) => [at(h.x * .7 + n.x * .3, y, h.z - .02), more(r, by), shade, y < brow - .1 ? 'NeckTwist01' : 'Head']), N, { from: open, to: N - open, tip: true });
  for (const i of [open, N - open]) for (let j = 1; j < cowl.length - 1; j++) {
    const a = body.points[cowl[j - 1][i]], b = body.points[cowl[j][i]], edge = (p, out, ahead) => { const q = ruled(p.skin, p.at, moves); return pin(p.skin[0][0], V(q.x + Math.sign(q.x - h.x) * out, q.y, q.z + ahead), FUR, ...spot(FLEECE, out * 9 + .3, q.y * 5 % 1), 1); };
    const ids = [edge(a, .012, -.015), edge(a, -.012, .03), edge(b, .012, -.015), edge(b, -.012, .03)]; body.index.push(ids[0], ids[1], ids[3], ids[0], ids[3], ids[2]);
  }

  // 배낭, 헤드램프, 무전기, 발밑의 눈은 코드로 그린 것을 몸에 맞춰 옮겨요.
  const behind = -Math.min(...of((p) => p.kind === COAT && p.now.y > 1.05 && p.now.y < 1.35 && Math.abs(p.now.x) < .12).map((p) => p.z)), ahead = Math.max(...of((p) => p.kind === COAT && p.now.y > 1.22 && p.now.y < 1.4 && Math.abs(p.now.x) < .16).map((p) => p.z));
  const borrow = (pose, kind, bone, move, test = () => true) => {
    const g = spectator(pose), { position, part, color } = g.attributes, seen = new Map();
    for (let i = 0; i < g.index.count; i += 3) { const ids = [0, 1, 2].map((k) => g.index.getX(i + k)); if (part.getX(ids[0]) !== kind || !ids.every((id) => test(position.getZ(id)))) continue;
      body.index.push(...ids.map((id) => { if (!seen.has(id)) { const p = move(V().fromBufferAttribute(position, id)); seen.set(id, pin(bone, p, kind, ...spot(NYLON, .5 + p.x * 2 % .4, .5 + p.y * 2 % .4), kind === SNOW ? .6 + .4 * color.getX(id) : .9)); } return seen.get(id); })); }
  };
  borrow(0, PACK, 'Spine02', (p) => p.setZ(p.z + .1 - behind), (z) => z < -.03);
  borrow(0, LAMP, 'Head', (p) => p.set(p.x + h.x, p.y - 1.652 + brow + .03, p.z - .175 - .045 + h.z + r[0] + .035));
  borrow(3, RADIO, 'Spine02', (p) => p.setZ(p.z - .19 + ahead + .02));
  borrow(0, SNOW, 'ground', (p) => p.set(p.x * .6, p.y + .05, p.z * .56));
}

/** 옷감 그림의 자리: 뜨개, 털, 매끈한 천, 누빈 천(0~1, 온 그림에서) */
const patch = (x, y) => [(TILE * 3 + x + 6) / WIDE, (TILE + y + 6) / TALL, 244 / WIDE, 244 / TALL], KNIT = patch(0, 0), FLEECE = patch(256, 0), NYLON = patch(0, 256), QUILT = patch(256, 256);
const spot = ([l, t, w, h], u, v) => [l + w * clamp(u), t + h * clamp(v)];

/** 옷 그림을 새로 그려요. 펼친 그림 위에 몸을 그대로 그리니, 몸의 자리를 보고 누빔과 지퍼와 주머니를 넣을 수 있어요. */
function paint(renderer, mesh, body, spec, moves, rig) {
  /** 손목에서 손끝 쪽으로 얼마나 갔는지(cm) */
  const palm = (skin, p) => { const [bone] = skin.filter(([name]) => name.endsWith('Hand')).sort((a, b) => b[1] - a[1])[0] ?? ['R_Hand']; return p.clone().sub(rig[bone].at).applyMatrix4(rig[bone].turn.clone().transpose()).y; };
  const at = [], uv = [], where = [], face = [], kind = [];
  for (const { at: p, normal, skin, u, v, kind: k } of body.points) {
    const now = ruled(skin, p, moves), n = turned(skin, normal, moves), wrist = k === HAND ? palm(skin, p) : 0, sleeve = skin.reduce((sum, [bone, w]) => sum + (/arm|Hand/.test(bone) ? w : 0), 0);
    at.push(u * 2 - 1, 1 - v * 2, 0); uv.push(u, v); where.push(now.x, now.y, now.z, k === HAND ? wrist : sleeve > .5 ? 1 : 0); face.push(n.x, n.y, n.z); kind.push(k);
  }
  const g = new THREE.BufferGeometry(); for (const [name, list, n] of [['position', at, 3], ['uv', uv, 2], ['where_', where, 4], ['face_', face, 3], ['kind', kind, 1]]) g.setAttribute(name, new THREE.Float32BufferAttribute(list, n));
  g.setIndex(body.index);
  const { map, normalMap } = mesh.material, scene = new THREE.Scene(), camera = new THREE.Camera(), draw = (fragmentShader) => new THREE.ShaderMaterial({
    uniforms: { map: { value: map }, bump: { value: normalMap }, quilt: { value: spec.coat === 'quilt' ? 1 : 0 }, field: { value: spec.coat === 'field' ? 1 : 0 } }, side: THREE.DoubleSide, depthTest: false,
    vertexShader: 'attribute vec4 where_; attribute vec3 face_; attribute float kind; varying vec2 spot; varying vec4 where; varying vec3 face; varying float part; void main(){ spot=uv; where=where_; face=face_; part=kind; gl_Position=vec4(position,1.); }', fragmentShader });
  const skin = draw(/* glsl */ `
    uniform sampler2D map, bump; uniform float quilt, field; varying vec2 spot; varying vec4 where; varying vec3 face; varying float part;
    float line(float d, float w) { return exp(-d*d/(w*w)); }
    float noise(vec2 p) { vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); vec4 h=fract(sin(vec4(dot(i,vec2(127.1,311.7)),dot(i+vec2(1,0),vec2(127.1,311.7)),dot(i+vec2(0,1),vec2(127.1,311.7)),dot(i+1.,vec2(127.1,311.7))))*43758.5453); return mix(mix(h.x,h.y,f.x),mix(h.z,h.w,f.x),f.y); }
    void main() {
      vec3 c=texture2D(map,spot).rgb; vec3 n=texture2D(bump,spot).rgb*2.-1.;
      float k=floor(part+.5), fold=clamp(.5+.5*dot(normalize(n),normalize(vec3(.35,.45,.8))),0.,1.); fold=clamp(.6+(fold-.907)*3.,.0,1.);
      float light=dot(c,vec3(.3,.59,.11));
      if(k==1.) {
        float y=where.y, a=where.w, v=.93*mix(.6,1.07,fold);
        float front=smoothstep(.25,.6,face.z)*(1.-a);
        // 누빔은 몸통에서는 가로줄, 소매에서는 팔을 감는 줄이에요.
        float wave=noise(where.xz*23.+y*7.)*.014, row=(y+wave)/(a>.5?.068:.092), near=abs(fract(row)-.5)*(a>.5?.068:.092);
        v*=mix(1., .66+.42*smoothstep(0.,.03,.046-near+.001*a), quilt);
        v*=1.-.3*quilt*line(.046-near,.006);
        // 지퍼와 앞섶, 가슴과 허리의 주머니
        v*=1.-.5*front*line(where.x,.007); v*=1.-.16*front*line(where.x-.028,.006);
        float px=abs(abs(where.x)-.105);
        v*=1.-front*field*.42*step(px,.058)*(line(y-1.3,.006)+line(y-1.265,.004)+line(y-1.17,.005));
        v*=1.-front*.34*step(px,.055)*line(y-(.99-.35*(abs(where.x)-.105)),.006);
        // 겨드랑이와 허리 아래는 그늘져요.
        v*=1.-.3*smoothstep(.5,1.,abs(face.x))*(1.-a)*smoothstep(1.0,1.3,y)*(1.-smoothstep(1.3,1.42,y));
        v*=.9+.16*noise(where.xy*vec2(9.,6.)+where.z*5.);
        c=vec3(clamp(v,.16,1.));
      } else if(k==2.) { float knee=line(where.y-.47,.07); c=vec3(clamp(.84*mix(.52,1.12,fold)*(.86+.2*noise(where.xy*vec2(11.,7.)))*(1.-.2*knee*noise(where.xy*40.)),.14,1.)); }
      else if(k==20.) c=vec3(clamp(.75*mix(.5,1.2,fold),.1,1.));
      else if(k==19.) c=where.w<4.4 ? vec3(.17) : c;
      else if(k==18.) c=mix(vec3(light),c,.82)*1.04;
      gl_FragColor=vec4(c,1.);
    }`);
  const base = draw('uniform sampler2D map; varying vec2 spot; void main(){ gl_FragColor=vec4(texture2D(map,spot).rgb,0.); }');
  const m = new THREE.Mesh(g, skin); m.frustumCulled = false; scene.add(m);
  renderer.setSize(TILE * 2, TILE * 2, false); renderer.setClearColor(0, 0); renderer.clear(); renderer.render(scene, camera); base.dispose();
  const canvas = new OffscreenCanvas(TILE, TILE), pen = canvas.getContext('2d', { willReadFrequently: true });
  pen.imageSmoothingQuality = 'high'; pen.drawImage(renderer.domElement, 0, 0, TILE, TILE);
  // 조각 둘레로 색을 번지게 해서, 멀리서 작게 볼 때 바탕색이 새지 않게 해요.
  const image = pen.getImageData(0, 0, TILE, TILE), { data } = image;
  for (let i = 0; i < data.length; i += 4) if (data[i + 3] < 250) data[i + 3] = 0;
  for (let pass = 0; pass < 24; pass++) { const from = data.slice(); let left = 0;
    for (let y = 0; y < TILE; y++) for (let x = 0; x < TILE; x++) { const i = (y * TILE + x) * 4; if (from[i + 3]) continue; let n = 0, s = [0, 0, 0];
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= TILE || Y >= TILE) continue; const j = (Y * TILE + X) * 4; if (from[j + 3]) { n++; for (let k = 0; k < 3; k++) s[k] += from[j + k]; } }
      if (n) { for (let k = 0; k < 3; k++) data[i + k] = s[k] / n; data[i + 3] = 255; } else left++; }
    if (!left) break; }
  for (let i = 3; i < data.length; i += 4) { if (!data[i]) data[i - 1] = data[i - 2] = data[i - 3] = 120; data[i] = 255; }
  return image;
}

/** 모자와 목도리의 뜨개, 털, 매끈한 천, 누빈 천 */
function fabrics() {
  const image = new ImageData(TILE, TILE), { data } = image, hash = (x, y) => { const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return n - Math.floor(n); };
  const noise = (x, y) => { const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j; return (hash(i, j) * (1 - u) + hash(i + 1, j) * u) * (1 - v) + (hash(i, j + 1) * (1 - u) + hash(i + 1, j + 1) * u) * v; };
  for (let y = 0; y < TILE; y++) for (let x = 0; x < TILE; x++) {
    const right = x >= 256, down = y >= 256; let v;
    if (!right && !down) { const rib = Math.sin(x * Math.PI * 2 / 10.2), purl = Math.sin(y * Math.PI * 2 / 6 + Math.abs(x % 10.2 - 5.1)); v = .72 + .17 * rib + .07 * purl + .08 * (noise(x / 5, y / 5) - .5); }
    else if (right && !down) v = .5 + .42 * noise(x / 3.2, y / 5) * (.6 + .6 * noise(x / 13, y / 13)) + .12 * hash(x, y);
    else if (!right) v = .82 + .14 * (noise(x / 37, y / 52) - .5) + .1 * (noise(x / 9, y / 23) - .5);
    else { const row = (y - 256) / 256 * 3 + .05 * (noise(x / 21, 3) - .5), near = Math.abs(row % 1 - .5); v = (.82 + .12 * (noise(x / 15, y / 30) - .5)) * (.66 + .42 * clamp((.5 - near) / .3)) * (1 - .32 * Math.exp(-(((.5 - near) / .06) ** 2))); }
    const i = (y * TILE + x) * 4; data[i] = data[i + 1] = data[i + 2] = clamp(v) * 255; data[i + 3] = 255;
  }
  return image;
}

export async function bake(file) {
  const { scene } = await new GLTFLoader().loadAsync(file), meshes = []; scene.traverse((mesh) => { if (mesh.isSkinnedMesh) meshes.push(mesh); });
  const atlas = new OffscreenCanvas(WIDE, TALL), pen = atlas.getContext('2d'), people = [], renderer = new THREE.WebGLRenderer({ alpha: true, premultipliedAlpha: false, preserveDrawingBuffer: true, antialias: false }); renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  for (const [i, [name, spec]] of Object.entries(PEOPLE).entries()) {
    const mesh = meshes.find(({ material }) => material.name === `${name}_Bake`); if (!mesh) throw new Error(`${name}이 없어요`);
    for (const map of [mesh.material.map, mesh.material.normalMap]) { map.colorSpace = THREE.NoColorSpace; map.needsUpdate = true; }
    const rig = readRig(mesh), body = dress(mesh, rig, spec), ground = new THREE.Matrix4();
    // 발목에서 발바닥까지와 온 키를 재서, 정수리가 tall에 오게 줄여요. 머리카락은 키로 안 쳐요.
    const probe = (scale, sole) => { const { moves, at } = stand(rig, spec, POSES[PLAIN], scale, sole); return [Math.min(...body.points.map((p) => ruled(p.skin, p.at, moves).y)), at.Head.y]; };
    const [deep] = probe(.01, 0), sole = -deep / .01, [, high] = probe(.01, sole), scale = .01 * (spec.tall - SKULL) / high;
    const stands = POSES.map((arms) => stand(rig, spec, arms, scale, sole)), poses = stands.map(({ moves }) => ({ ...moves, ground })), curls = POSES.map((arms) => arms.map((arm) => arm.curl));
    pen.putImageData(paint(renderer, mesh, body, spec, poses[PLAIN], rig.rig), (i % 4) * TILE, i >= 4 ? TILE : 0);
    for (const p of body.points) { p.u = ((i % 4) + clamp(p.u, .001, .999)) * TILE / WIDE; p.v = ((i >= 4 ? 1 : 0) + clamp(p.v, .001, .999)) * TILE / TALL; }
    outfit(body, spec, poses[PLAIN], stands[PLAIN].at); people.push({ name, ...settle(body, rig.rig, poses, curls) });
  }
  pen.putImageData(fabrics(), TILE * 3, TILE); renderer.dispose();
  return { atlas, people };
}

/** 자세마다 정점의 자리와 방향을 셈하고, 팔이 움직여도 그대로인 정점은 한 번만 담아요. */
function settle({ points, index }, rig, poses, curls) {
  const rows = poses.map((moves, row) => {
    const at = points.map(({ at, skin }) => { let p = at; for (const [i, [side, sign]] of SIDES.entries()) if (skin.some(([bone, w]) => bone === `${side}_Hand` && w > .6)) p = curl(rig, side, sign, at, curls[row][i]); return ruled(skin, p, moves); });
    // 같은 자리에 모인 정점은 방향도 같아야 그림이 갈라진 데에 금이 안 보여요.
    const key = (i) => `${points[i].kind}/${at[i].x.toFixed(4)},${at[i].y.toFixed(4)},${at[i].z.toFixed(4)}`, sum = new Map();
    for (let k = 0; k < index.length; k += 3) { const ids = [index[k], index[k + 1], index[k + 2]], [a, b, c] = ids.map((i) => at[i]), n = b.clone().sub(a).cross(c.clone().sub(a)); for (const i of ids) sum.set(key(i), (sum.get(key(i)) ?? V()).add(n)); }
    return { at, normal: at.map((_, i) => (sum.get(key(i)) ?? V(0, 1, 0)).clone().normalize()) };
  });
  const moving = points.map((_, i) => rows.some(({ at }) => at[i].distanceTo(rows[0].at[i]) > .002));
  const order = [...points.keys()].sort((a, b) => moving[b] - moving[a]), place = []; order.forEach((from, to) => { place[from] = to; });
  const arm = points.map(({ skin }) => { let most = 0; for (const [side, sign] of SIDES) { const w = skin.reduce((s, [bone, w]) => s + (new RegExp(`^${side}_(Upperarm|Forearm|Hand)`).test(bone) ? w : 0), 0), on = skin.some(([bone]) => bone.startsWith(`${side}_C`) && bone.endsWith('cle')); if (w > Math.abs(most)) most = w * sign; else if (on && !most) most = .002 * sign; } return most; });
  return { rows: rows.map(({ at, normal }) => ({ at: order.map((i) => at[i]), normal: order.map((i) => normal[i]) })), index: index.map((i) => place[i]), moving: moving.filter(Boolean).length,
    uv: order.flatMap((i) => [points[i].u, points[i].v]), kind: order.map((i) => points[i].kind), arm: order.map((i) => arm[i]), shade: order.map((i) => points[i].shade) };
}

const encode = (bytes) => { let text = ''; for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192)); return btoa(text); };
/** 그림(webp)과 정점 묶음. 사람 차례로 이어 담아요: 첫 자세의 자리(mm), 움직이는 정점의 나머지 자세, 그림 자리, 순서, 그리고 방향, 부위, 팔의 무게, 그늘 */
export async function pack(file) {
  const { atlas, people } = await bake(file), flat = (list, scale) => list.flatMap(({ x, y, z }) => [x, y, z].map((v) => Math.round(v * scale))), all = (read) => people.flatMap(read);
  const rest = (read, scale) => all(({ rows, moving }) => rows.slice(1).flatMap((row) => flat(row[read].slice(0, moving), scale)));
  const parts = [Int16Array.from(all(({ rows }) => flat(rows[0].at, 1000))), Int16Array.from(rest('at', 1000)), Uint16Array.from(all(({ uv }) => uv), (v) => Math.round(v * 65535)), Uint16Array.from(all(({ index }) => index)),
    Int8Array.from(all(({ rows }) => flat(rows[0].normal, 127))), Int8Array.from(rest('normal', 127)), Int8Array.from(all(({ kind, arm, shade }) => kind.flatMap((k, i) => [k, Math.sign(arm[i]) * Math.ceil(Math.abs(arm[i]) * 100), Math.round(shade[i] * 100)])))];
  const bytes = new Uint8Array(parts.reduce((sum, { byteLength }) => sum + byteLength, 0)); let at = 0; for (const part of parts) { bytes.set(new Uint8Array(part.buffer), at); at += part.byteLength; }
  const image = new Uint8Array(await (await atlas.convertToBlob({ type: 'image/webp', quality: .82 })).arrayBuffer());
  return { image: encode(image), bytes: encode(bytes), rows: POSES.length, people: people.map(({ rows, index, moving }) => [rows[0].at.length, index.length, moving]) };
}

/** 구운 사람을 자세마다 줄지어 그려 봐요. */
export async function sheet(file, turn = 0, only = POSES.map((_, i) => i), hidden = [COWL, FUR, PACK, RADIO, LAMP], w = 240, h = 330) {
  const { atlas, people } = await bake(file), map = new THREE.CanvasTexture(atlas); Object.assign(map, { flipY: false, colorSpace: THREE.SRGBColorSpace, anisotropy: 4 });
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true }), W = w * people.length, H = h * only.length; renderer.setSize(W, H);
  const scene = new THREE.Scene(); scene.background = new THREE.Color(0x8a949e); scene.add(new THREE.HemisphereLight(0xffffff, 0x667080, 2)); const sun = new THREE.DirectionalLight(0xffffff, 2.2); sun.position.set(2, 3, 4); scene.add(sun);
  const TINT = { [COAT]: [0x4b6a9a, 0x7d2637, 0x4b5144, 0xc08a2a, 0x8698ad, 0x2c2f37, 0x337072], [LEGS]: [0x3d424e], [SCARF]: [0x9a4b32], [HAT]: [0x44485a], [POM]: [0xe7dec6], [PACK]: [0x343336], [BOOT]: [0x2a2b33], [FUR]: [0xb8a48c] }; TINT[HEM] = TINT[COWL] = TINT[HOOD] = TINT[COAT];
  const camera = new THREE.PerspectiveCamera(20, w / h, .1, 50); renderer.setScissorTest(true); renderer.autoClear = false;
  const info = [];
  for (const [i, { rows, index, uv, kind, shade, name, moving }] of people.entries()) for (const [j, row] of only.entries()) {
    const g = new THREE.BufferGeometry(), c = kind.flatMap((k, at) => { const list = TINT[k]; return new THREE.Color(list ? list[i % list.length] : 0xffffff).multiplyScalar(shade[at]).toArray(); }), list = []; for (let k = 0; k < index.length; k += 3) if (!hidden.includes(kind[index[k]])) list.push(index[k], index[k + 1], index[k + 2]);
    for (const [key, data, n] of [['position', rows[row].at.flatMap((p) => p.toArray()), 3], ['normal', rows[row].normal.flatMap((p) => p.toArray()), 3], ['uv', uv, 2], ['color', c, 3]]) g.setAttribute(key, new THREE.Float32BufferAttribute(data, n)); g.setIndex(list);
    const mesh = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ map, vertexColors: true, side: THREE.DoubleSide })); scene.add(mesh);
    camera.position.set(Math.sin(turn) * 6.6, 1.25, Math.cos(turn) * 6.6); camera.lookAt(0, .98, 0); renderer.setViewport(i * w, H - (j + 1) * h, w, h); renderer.setScissor(i * w, H - (j + 1) * h, w, h); renderer.clear(); renderer.render(scene, camera); scene.remove(mesh); g.dispose();
    if (!j) info.push(`${name} 정점 ${kind.length} 삼각형 ${index.length / 3} 움직이는 정점 ${moving}`);
  }
  const look = new OffscreenCanvas(WIDE, TALL); look.getContext('2d').drawImage(atlas, 0, 0);
  return { info, png: renderer.domElement.toDataURL('image/jpeg', .9).split(',')[1], atlas: encode(new Uint8Array(await (await look.convertToBlob({ type: 'image/jpeg', quality: .85 })).arrayBuffer())) };
}

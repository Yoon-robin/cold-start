import * as T from 'three';
import type { Drive } from '../sim/drive.ts';
import { START, STEP, type Road } from '../sim/road.ts';
import { SHINE } from './snowfall.ts';
import type { Person, Site, Stage, Tape } from '../sim/stage.ts';
import { stepAt } from './ledge.ts';
import { coats, spectator } from './spectator.ts';

const capacity = 480;
const motion = /* glsl */ `
uniform float seconds;
uniform vec2 driver;
attribute vec4 outfit, action;
mat2 turnBy(float a) { float c=cos(a), s=sin(a); return mat2(c,s,-s,c); }
float pulse() { return 1.+.15*sin(seconds*39.)+.12*sin(seconds*61.); }
vec3 moveFan(vec3 p, float arm, float kind) {
  vec2 delta=driver-instanceMatrix[3].xz;
  float d=length(delta), seed=outfit.a, t=seconds+seed*71.;
  float nearCar=1.-smoothstep(17.+seed*11.,47.+seed*18.,d);
  float pose=action.x;
  // 사람마다 선 모양이 달라요: 한 발을 내딛고, 한쪽 다리에 기대고, 어깨가 넓거나 좁아요.
  float one=fract(seed*7.31), two=fract(seed*23.17), three=fract(seed*47.73), low=1.-smoothstep(.1,.93,p.y);
  if(arm==0.) {
    p.z+=sign(p.x)*low*(one-.5)*.42;
    p.x+=sign(p.x)*low*two*.1;
    p.x*=.9+.26*three;
  }
  float high=smoothstep(.25,.95,p.y);
  p.x+=high*(two-.5)*.17*(1.-.75*smoothstep(1.05,1.6,p.y));
  p.z+=smoothstep(.8,1.65,p.y)*(three-.62)*.16;
  if(arm!=0. && (pose==1. || (pose>=3. && arm>0.))) {
    float wave=sin(t*(4.6+seed*2.7)+arm);
    float lift=pose==1.?1.52:pose==3.?.42:.12, which=fract(seed*91.7);
    // 신난 사람 셋 가운데 하나만 두 팔을 들어요. 나머지는 한 팔만 흔들고 다른 팔은 내려 둬요.
    float raised=nearCar*(pose==1. && which>.34 && (arm>0.)==(which>.67) ? .16 : 1.);
    if(action.y==3.) {
      p.yz=turnBy(.54)*(p.yz-vec2(1.35,.018))+vec2(1.35,.018);
      p.x-=.16*smoothstep(1.36,1.65,p.y);
    }
    p.yz=turnBy(lift*(1.-raised)+.12*raised*wave)*(p.yz-vec2(1.35,.018))+vec2(1.35,.018);
    p.xy=turnBy(arm*.13*wave*raised)*(p.xy-vec2(.2*arm,1.35))+vec2(.2*arm,1.35);
    if(kind==12.) p.z+=max(0.,p.x-.5)*.145*sin(7.*p.x-t*4.);
  }
  float body=smoothstep(.68,1.37,p.y);
  float aim=atan(dot(delta,instanceMatrix[0].xz),dot(delta,instanceMatrix[2].xz));
  float follow=clamp(aim,-1.12,1.12)*nearCar;
  p.xz=turnBy(-follow*(arm!=0.?.57:body*mix(.57,.93,smoothstep(1.45,1.58,p.y))))*p.xz;
  p.z+=body*(nearCar*.092+.015*sin(t*2.3));
  p.x+=body*.037*sin(t*1.64);
  p.y+=body*(.011*sin(t*2.8)+nearCar*(pose==1.?.066:.014)*abs(sin(t*5.)));
  // 차가 밀려오면 옆으로 비켜서요. 걸음은 발 쪽이 먼저, 몸이 나중이에요.
  float leap=2.6*(1.-smoothstep(1.2,4.6+seed,d));
  if(leap>0.) { vec2 away=-delta/max(d,.3); p.xz+=leap*vec2(dot(away,instanceMatrix[0].xz),dot(away,instanceMatrix[2].xz)); p.y+=.16*leap*abs(sin(t*9.)); }
  return p;
}
`;

const clothes = /* glsl */ `
float kind=part.x, seed=outfit.a;
bool official=action.y==1., camera=action.y==2.;
bool hidden=(kind==6. && seed<.57) || (kind==7. && seed>.42) ||
  (kind==8. && fract(seed*17.)>.13) || ((kind==9. || kind==10.) && camera) ||
  (kind==11. && !camera) || (kind==13. && !official) || (kind==14. && action.y!=3.) || (kind==15. && seed<.74);
// 발밑의 눌린 눈은 사람이 비켜서도 그 자리에 있어요.
vec3 transformed=hidden ? vec3(0.) : kind==16. ? position : moveFan(position,part.y,kind);
if(kind==1.) {
  vColor.rgb*=outfit.rgb;
  // 겨울 외투의 어깨는 넷에 하나쯤 다른 천이에요.
  float yoke=fract(seed*61.3);
  if(!official && yoke<.27 && position.y>1.2) vColor.rgb*=yoke<.17 ? .38 : 2.1;
  if(official && (abs(position.y-1.13)<.032 || abs(position.y-1.24)<.03)) vColor.rgb=vec3(1.7,1.8,1.45);
}
if(kind==2.) vColor.rgb*=.35+1.4*fract(seed*3.);
if(kind==3. || kind==5.) vColor.rgb+=outfit.rgb*.38;
if(kind==4. && seed<.66) vColor.rgb=vec3(.025,.029,.043)+outfit.rgb*.17;
if(kind==12. && official) vColor.rgb=vec3(1.,.36,.016);
glow=vec3(1.,action.w,.016)*action.z*pulse()*(.16+vColor.rgb)*(.18+.63*position.y);
if(kind==10.) glow+=vec3(.45,.76,1.);
if(kind==9.) glow+=vec3(.018,.032,.05);
if(official && kind==1.) glow+=vColor.rgb*.086;
if(kind==8.) glow+=vec3(3.,4.,5.);
`;

// 불꽃과 손의 좌표를 같은 식으로 움직여요. 눈 위 빛만 비탈에 눕혀요.
const sparks = /* glsl */ `
attribute vec4 puff;
varying vec3 tint;
varying vec2 coord;
void main(){
  coord=uv*2.-1.;
  float k=puff.x, i=puff.y, t=seconds+outfit.a*89.;
  bool fire=action.x<0.;
  vec3 hot=fire?vec3(1.,.27,.023):vec3(1.,.016,.005);
  vec3 at=fire?vec3(0.,.34,0.):moveFan(vec3(.418,2.1,.291),1.,0.);
  float size=1.;
  tint=hot*pulse();
  vec3 drift=vec3(0.);
  if(k==1.) {
    float u=fract(t*.31+i);
    drift=vec3(4.62*u+.23*sin(i*41.+t*2.),3.25*u,2.26*u+.28*cos(i*35.+t));
    size=.52+2.45*u;
    tint*=.22*(1.-u)*(1.-u)*smoothstep(0.,.12,u);
  } else if(k==2.) {
    float u=fract(t*(.46+i*.32)+i);
    at+=vec3(.53*u+.27*sin(i*81.+u*3.),1.95*u,.28*sin(51.*i));
    tint*=5.*(1.-u);
    size=.052;
  } else if(k==3.) {
    at=moveFan(vec3(0.,1.74,.365),1.,0.);
    tint=vec3(10.,12.,15.)*i;
    size=2.6;
  } else if(k==4.) {
    vec2 offset=coord*2.7;
    vec3 world=instanceMatrix[3].xyz+vec3(offset.x,dot(offset,puff.zw)+.13,offset.y);
    tint*=.38;
    gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
    return;
  } else if(k==5.) {
    float u=fract(t*2.+i);
    at+=vec3(.17*sin(i*64.+u),.68*u,.18*cos(i*26.));
    tint=vec3(2.,.62,.06)*(1.-u);
    size=.49-.36*u;
  } else {
    size=i==0.?1.85:.22;
    tint=i==0.?tint*1.65:vec3(26.,10.,5.);
  }
  vec4 view=viewMatrix*(instanceMatrix*vec4(at,1.)+vec4(drift,0.));
  tint*=1.-smoothstep(95.,170.,distance(driver,instanceMatrix[3].xz));
  view.xy+=position.xy*size;
  gl_Position=projectionMatrix*view;
}`;

interface Figure {
  site: Site; matrix: T.Matrix4; outfit: T.Vector4; action: T.Vector4;
  dx: number; dz: number; flash: number; ahead: boolean;
}
function batch(geometry: T.BufferGeometry, material: T.Material) {
  for (const key of ['outfit', 'action', 'puff']) geometry.setAttribute(key, new T.InstancedBufferAttribute(new Float32Array(capacity * 4), 4));
  const mesh = new T.InstancedMesh(geometry, material, capacity);
  mesh.frustumCulled = false;
  mesh.count = 0;
  return mesh;
}

function add(mesh: T.InstancedMesh, f: Figure, kind = 0, phase = 0) {
  const i = mesh.count++, a = mesh.geometry.attributes;
  mesh.setMatrixAt(i, f.matrix);
  f.outfit.toArray(a.outfit.array, 4 * i);
  f.action.toArray(a.action.array, 4 * i);
  a.puff.setXYZW(i, kind, phase, f.dx, f.dz);
}

export class Crowd {
  readonly group = new T.Group();
  private readonly uniforms = { seconds: { value: 0 }, driver: { value: new T.Vector2() } };
  private readonly figures: Figure[] = [];
  private readonly meshes: T.InstancedMesh[] = [];

  constructor() {
    const cloth = new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide });
    cloth.onBeforeCompile = shader => {
      Object.assign(shader.uniforms, this.uniforms);
      shader.vertexShader = motion + 'attribute vec2 part; varying vec3 glow;\n' +
        shader.vertexShader.replace('#include <begin_vertex>', clothes);
      shader.fragmentShader = 'varying vec3 glow;\n' + shader.fragmentShader.replace('totalEmissiveRadiance = emissive;', 'totalEmissiveRadiance = emissive + glow;');
    };
    for (let i = 0; i < 5; i++) this.meshes.push(batch(spectator(i), cloth));
    this.meshes.push(batch(new T.PlaneGeometry(), new T.ShaderMaterial({
      uniforms: this.uniforms, vertexShader: motion + sparks,
      fragmentShader: `varying vec3 tint; varying vec2 coord;
        void main(){ float r=max(0.,1.-dot(coord,coord)); gl_FragColor=vec4(tint,r*r*r); }`,
      side: T.DoubleSide, transparent: true, forceSinglePass: true, ...SHINE, depthWrite: false,
    })));
    this.group.add(...this.meshes);
  }

  reset(road: Road, stage: Stage) {
    this.figures.length = 0;
    const sources: Site[] = [];
    for (const c of stage.crowds) {
      if (c.fire) sources.push(c.fire);
      for (const p of c.people) if (p.mood === 'flare') sources.push(p);
    }
    const place = (q: Site, p?: Person, tape?: Tape) => {
      const pose = p ? ['still', 'cheer', 'film', 'flag', 'flare', 'horn'].indexOf(p.mood) : -1;
      const role = p?.role === 'marshal' ? 1 : p?.role === 'photographer' ? 2 : pose === 5 ? 3 : 0;
      const v = p?.variant ?? 0, scale = p ? p.height / 1.77 : 1;
      const matrix = new T.Matrix4().makeRotationY(p?.facing ?? 0).scale(new T.Vector3(scale * (.94 + .015 * (v%9)), scale, scale));
      // 비탈에서는 눈 계단을 딛고, 눈밭에서는 다져지지 않은 눈에 발목까지 빠져요.
      const step = tape && stepAt(road, tape, q.s, q.lat), { psi } = road.at(q.s), shift = step ? step.lat - q.lat : 0;
      matrix.setPosition(q.x + Math.cos(psi) * shift, step ? step.y - .04 : q.y - .16, q.z + Math.sin(psi) * shift);
      const color = new T.Color(role === 1 ? 0xff6006 : coats[v%coats.length]);
      // 같은 외투라도 바랜 정도가 달라요.
      if (!role) color.multiplyScalar(.7 + .6 * ((v * 7) % 32) / 32);
      const outfit = new T.Vector4(color.r, color.g, color.b, v / 65536);
      const action = new T.Vector4(Math.min(4, pose), role, 0, 0);
      for (const a of sources) {
        const power = 1.25 / (1 + .37 * ((a.x - q.x) ** 2 + (a.z - q.z) ** 2));
        if (power > action.z && power > .025) { action.z = power; action.w = 'mood' in a ? .022 : .28; }
      }
      const hot = !p || p.mood === 'flare';
      const index = Math.round((q.s - START) / STEP);
      const ground = (x: number, z: number) => road.height(x, z, road.locate(x, z, index));
      const dx = hot ? (ground(q.x + 1, q.z) - ground(q.x - 1, q.z)) * .5 : 0;
      const dz = hot ? (ground(q.x, q.z + 1) - ground(q.x, q.z - 1)) * .5 : 0;
      this.figures.push({ site: q, matrix, outfit, action, dx, dz, flash: 0, ahead: true });
    };
    for (const [i, c] of stage.crowds.entries()) {
      for (const p of c.people) place(p, p, stage.tapes[i]);
      if (c.fire) place(c.fire);
    }
    for (const m of stage.marshals) place(m, m);
  }

  update(dt: number, now: number, drive: Drive) {
    this.group.visible = drive.mode === 'sprint';
    if (!this.group.visible) return;
    const { x, z } = drive.car, fx = this.meshes[5];
    this.uniforms.seconds.value = now;
    this.uniforms.driver.value.set(x, z);
    for (const mesh of this.meshes) mesh.count = 0;
    for (const f of this.figures) {
      if ((f.site.x - x) ** 2 + (f.site.z - z) ** 2 > 170 ** 2) continue;
      const pose = f.action.x;
      if (pose >= 0) add(this.meshes[pose], f);
      if (f.action.y === 2) {
        const distance = f.site.s - drive.spot.s;
        if (distance > 45) f.ahead = true;
        f.flash = Math.max(0, f.flash - dt);
        if (f.ahead && distance < 12 + f.outfit.w * 11) {
          f.ahead = false;
          if (distance > 0) f.flash = .076;
        }
        if (f.flash) add(fx, f, 3, Math.min(1, f.flash * 22));
      }
      if (pose === -1 || pose === 4 && !f.action.y) {
        add(fx, f); add(fx, f, 0, 1); add(fx, f, 4);
        for (let j = 0; j < 14; j++) add(fx, f, 1, j / 14);
        if (pose < 0) for (let j = 0; j < 16; j++) add(fx, f, j < 10 ? 2: 5, j / 16);
      }
    }
    for (const mesh of this.meshes) {
      mesh.visible = !!mesh.count;
      if (!mesh.count) continue;
      // 480명 자리를 다 보내면 장마다 0.27 MB예요. 지금 보이는 사람만 보내요.
      const { outfit, action, puff } = mesh.geometry.attributes as Record<string, T.InstancedBufferAttribute>;
      for (const each of [mesh.instanceMatrix, outfit, action, puff]) {
        each.clearUpdateRanges();
        each.addUpdateRange(0, mesh.count * each.itemSize);
        each.needsUpdate = true;
      }
    }
  }
}
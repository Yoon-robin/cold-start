import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Drive } from '../sim/drive.ts';
import { noise1 } from '../sim/random.ts';
import type { Road } from '../sim/road.ts';
import { RED } from './flares.ts';
import type { Lamp } from './roadside.ts';
import { crustMap, WISP } from './snow.ts';
import { SHINE } from './snowfall.ts';
import type { Person, Site, Stage, Tape } from '../sim/stage.ts';
import { stepAt } from './ledge.ts';
import { SPREAD, type People } from './people.ts';
import { coats, spectator } from './spectator.ts';

const capacity = 480;
/** 불꽃 하나의 세기. 가로등이 52예요. */
const GLOW = 55;
/** 받은 사람이 팔이 닿는 높이에서 쥐게 나팔과 조명탄을 내리는 만큼(m). 손의 자리는 tools/people.page.js의 grip이에요. */
const DROP = .17, LOW = new Set([14, 15, 23]);
/** 받은 사람은 발이 눈에 잠기게 이만큼 내려 서요. */
const SINK = .05;
const motion = /* glsl */ `
uniform float seconds, drop;
uniform vec2 driver;
attribute vec4 outfit, action, puff;
mat2 turnBy(float a) { float c=cos(a), s=sin(a); return mat2(c,s,-s,c); }
float pulse() { return 1.+.15*sin(seconds*39.)+.12*sin(seconds*61.); }
/** 받은 사람인지, 이번 정점이 몸과 함께 얼마나 돌았는지 */
bool real=false;
float twist=0.;
/** 종을 든 사람 */
bool rings() { return action.x==1. && outfit.a>=.74; }
/** 신난 사람 셋 가운데 하나만 두 팔을 들어요. 나머지는 한 팔만 흔들고 다른 팔은 내려 둬요. */
float raise(float arm) {
  float which=fract(outfit.a*91.7);
  if(action.x!=1.) return 1.;
  return rings() ? (arm>0. ? 1. : .16) : which>.34 && (arm>0.)==(which>.67) ? .16 : 1.;
}
/** 쪼그려 앉은 몸. rest는 선 자세에서의 높이예요. 무릎은 앞으로 나오고 엉덩이는 발꿈치 위로 내려가고, 외투 자락은 허벅지 위에 접혀요. */
vec3 squat(vec3 p, float rest, bool isLeg) {
  if(isLeg) {
    float shin=rest/.48, thigh=clamp((rest-.48)/.42,0.,1.), bend=smoothstep(.4,.56,rest);
    return vec3(p.x*(1.+.5*smoothstep(.15,.48,rest)*(1.-thigh)),mix(p.y,mix(.46,.4,thigh)+.8*p.z,bend),mix(p.z+.32*shin*shin,mix(.34,-.1,thigh),bend));
  }
  float fold=rest<.95 ? .62*(.95-rest) : 0.;
  return vec3(p.x,p.y-.49+fold,p.z-.12+.24*max(0.,rest-.9));
}
float nearness(float d) { return 1.-smoothstep(17.+outfit.a*11.,47.+outfit.a*18.,d); }
vec3 moveFan(vec3 p, float arm, float kind) {
  float rest=p.y;
  vec2 delta=driver-instanceMatrix[3].xz;
  float d=length(delta), seed=outfit.a, t=seconds+seed*71.;
  float nearCar=nearness(d);
  float pose=action.x, side=sign(arm), held=abs(arm);
  // 사람마다 선 모양이 달라요: 한 발을 내딛고, 한쪽 다리에 기대고, 어깨가 넓거나 좁아요.
  float one=fract(seed*7.31), two=fract(seed*23.17), three=fract(seed*47.73), low=1.-smoothstep(.1,.93,p.y), leg=clamp(p.x*9.,-1.,1.);
  if(arm==0. || real) {
    p.z+=leg*low*(one-.5)*(real?.16:.3);
    p.x+=leg*low*two*.035;
    p.x*=real ? .95+.12*three : .9+.26*three;
    // 한쪽 무릎은 조금 굽혀요. 두 다리가 곧으면 막대로 보여요.
    if(real && arm==0.) { p.x*=1.-.3*one*low; p.z+=.09*two*max(0.,one>.5 ? leg : -leg)*(1.-smoothstep(0.,.36,abs(p.y-.5))); }
  }
  float high=smoothstep(.25,.95,p.y);
  p.x+=high*(two-.5)*.17*(1.-.75*smoothstep(1.05,1.6,p.y));
  p.z+=smoothstep(.8,1.65,p.y)*(three-.62)*.16;
  // 받은 사람의 팔은 자세를 담은 그림을 따라 오르내려요. 그래서 손에 쥔 것이 있는 팔만 어깨에서 통째로 돌려요.
  bool grips=pose>=3. || rings();
  if(held>0. && (pose==1. || pose>=3.) && (side>0. || pose==1.) && !(real && !grips && fract(seed*91.7)>.67)) {
    vec3 q=p;
    float wave=sin(t*(4.6+seed*2.7)+side), chosen=raise(side);
    float lift=real && !(grips && side>0.) ? 0. : pose==1.?1.52:pose==3.?.42:.12;
    float raised=nearCar*(real && chosen<1. ? 0. : chosen);
    if(action.y==3.) {
      q.yz=turnBy(.54)*(q.yz-vec2(1.37,.01))+vec2(1.37,.01);
      q.x-=.16*smoothstep(1.36,1.65,q.y);
    }
    q.yz=turnBy(lift*(1.-raised)+.12*raised*wave)*(q.yz-vec2(1.37,.01))+vec2(1.37,.01);
    q.xy=turnBy(side*.13*wave*raised)*(q.xy-vec2(.2*side,1.37))+vec2(.2*side,1.37);
    if(kind==12.) q.z+=max(0.,q.x-.5)*.145*sin(7.*q.x-t*4.);
    p=mix(p,q,held);
  }
  float body=smoothstep(.68,1.37,p.y);
  float aim=atan(dot(delta,instanceMatrix[0].xz),dot(delta,instanceMatrix[2].xz));
  float follow=clamp(aim,-1.12,1.12)*nearCar;
  // 팔은 가슴을, 머리는 눈을 따라 돌아요.
  twist=-follow*body*mix(mix(.57,.93,smoothstep(1.45,1.58,p.y)),.57,held);
  p.xz=turnBy(twist)*p.xz;
  p.z+=body*(nearCar*.092+.015*sin(t*2.3));
  p.x+=body*.037*sin(t*1.64);
  p.y+=body*(.011*sin(t*2.8)+nearCar*(pose==1.?.066:.014)*abs(sin(t*5.)));
  // 앞줄의 몇은 쪼그려 앉아 봐요. 차가 밀려오면 일어서요.
  float sits=pose<0. || pose==4. ? 0. : puff.z*smoothstep(3.4,5.4,d);
  if(sits>0.) p=mix(p,squat(p,rest,arm==0. && (kind==2. || kind==20.)),sits);
  // 차가 밀려오면 옆으로 비켜서요. 걸음은 발 쪽이 먼저, 몸이 나중이에요.
  float leap=2.6*(1.-smoothstep(1.2,4.6+seed,d));
  if(leap>0.) { vec2 away=-delta/max(d,.3); p.xz+=leap*vec2(dot(away,instanceMatrix[0].xz),dot(away,instanceMatrix[2].xz)); p.y+=.16*leap*abs(sin(t*9.)); }
  return p;
}
`;

/** 팔의 자세를 읽어요. 줄의 차례는 tools/people.page.js의 POSES예요: 주머니, 팔짱, 내린 팔, 손뼉, 머리 옆, 높이 든 팔, 찍기, 깃대 쥐기 */
const arms = /* glsl */ `
uniform sampler2D poses;
uniform int movers;
attribute vec3 part;
varying vec3 glow;
varying vec2 strip;
vec4 posed(float row) { int i=int(row)*movers+int(part.z); return texelFetch(poses,ivec2(i%${SPREAD},i/${SPREAD}),0); }
vec3 unfold(float w) {
  vec2 e=vec2(floor(w/1024.),mod(w,1024.))/511.5-1.;
  vec3 n=vec3(e,1.-abs(e.x)-abs(e.y));
  if(n.z<0.) n.xy=(1.-abs(n.yx))*vec2(n.x<0.?-1.:1.,n.y<0.?-1.:1.);
  return normalize(n);
}
float armRow(float side) {
  float pose=action.x, seed=outfit.a, which=fract(seed*91.7), pick=fract(seed*13.7), t=seconds+seed*71.;
  if(pose==0. && puff.z>0.) return 1.;
  if(pose==0.) return pick<.52 ? 0. : pick<.72 ? 1. : 2.;
  if(pose==2.) return 6.;
  if(pose>2.) return 7.;
  if(rings()) return side>0. ? 7. : 0.;
  float near=nearness(length(driver-instanceMatrix[3].xz));
  if(which>.67) return mix(2.,3.+.5*abs(sin(t*6.5)),near);
  return raise(side)<1. ? (pick<.5 ? 0. : 2.) : mix(2.,4.9-.3*sin(t*5.+side),near);
}
`;

/**
 * 전조등이 비춘 눈이 관중을 밑에서 되비추는 빛. 전조등은 위가 잘려 있어서, 이 빛이 없으면 비탈에 선 사람이 환한 눈 위의 새까만 덩어리로 뭉쳐요.
 * 앞에 펼쳐진 7 m의 눈이 그 높이에서 얼마나 넓게 보이는지로 셈해요. 빛이 옆으로 퍼지는 모양과 잘린 선은 textures.ts의 beamAt, 멀어질수록 주는 정도는 world.ts의 전조등과 같아요.
 */
const bounce = /* glsl */ `
uniform vec3 lamp, aim, power;
vec3 bounced(float up, vec3 n) {
  vec3 foot=instanceMatrix[3].xyz, way=foot-lamp;
  float along=dot(way.xz,aim.xz), far=length(way.xz), right=(way.z*aim.x-way.x*aim.z)/max(along,1.);
  float spread=.8*exp(-right*right/.384)+.2*exp(-right*right/1.32);
  float cut=lamp.y+along*(aim.y+.018+.24*clamp(right,0.,.22)), edge=min(foot.y,cut);
  float high=foot.y+up-edge+.15, near=2.*(foot.y-edge), seen=.5*high*(inversesqrt(high*high+near*near)-inversesqrt(high*high+(near+7.)*(near+7.)));
  float facing=max(0.,.35+.65*dot(n,normalize(vec3(-way.x/far,-.7,-way.z/far))));
  return power*(.016*spread*seen*facing*smoothstep(0.,4.,along)*pow(far*far+324.,-.725));
}
`;

const clothes = /* glsl */ `
float kind=part.x, seed=outfit.a, hue=fract(seed*67.7);
bool official=action.y==1., camera=action.y==2.;
real=part.z>-1.5;
vec3 worn=position, objectNormal=normal;
if(part.z>=0.) {
  float row=armRow(sign(part.y)), from=floor(row);
  vec4 a=posed(from);
  worn=a.xyz; objectNormal=unfold(a.w);
  if(row>from) { vec4 b=posed(from+1.); worn=mix(worn,b.xyz,row-from); objectNormal=normalize(mix(objectNormal,unfold(b.w),row-from)); }
}
// 셋에 하나는 모자를 뒤집어써요.
bool cowl=!official && fract(seed*53.1)<.36;
bool hidden=(kind==6. && (seed<.57 || cowl && real)) || (kind==7. && seed>.42) ||
  (kind==8. && (fract(seed*17.)>.13 || cowl && real)) || ((kind==9. || kind==10.) && camera) ||
  (kind==11. && !camera) || (kind==13. && !official) || (kind==14. && action.y!=3.) || (kind==15. && seed<.74) ||
  (real && cowl ? kind==5. || kind==24. : kind==21. || kind==22.) || (real && kind==4. && fract(seed*43.3)<.38) ||
  // 손에 쥔 것은 그 자세일 때만 있어요.
  (kind>8.5 && kind<11.5 && action.x!=2.) || (kind==12. && action.x!=3.) || (kind==23. && action.x!=4.) || (kind==15. && action.x!=1.);
// 절반은 허벅지까지 덮는 긴 외투를 입어요.
if(!real && kind==1. && part.y==0. && worn.y<.9 && fract(seed*37.9)<.55) worn.y-=.16+.17*fract(seed*71.3);
if(kind==17.) worn.y-=.13*fract(seed*71.3)*(1.-smoothstep(.76,.98,worn.y));
if(kind==3. && cowl) worn=vec3(worn.x*.88,1.4+(worn.y-1.32)*1.67,worn.z+.07);
// 발밑의 눌린 눈은 사람이 비켜서도 그 자리에 있어요.
vec3 stood=hidden ? vec3(0.) : kind==16. ? position : moveFan(worn,part.y,kind);
if(real) stood.y-=${SINK};
if(kind!=16.) objectNormal.xz=turnBy(twist)*objectNormal.xz;
strip=vec2(0.);
if(kind==1. || kind==17. || kind==21. || kind==24.) {
  vColor.rgb*=outfit.rgb;
  // 겨울 외투의 어깨는 넷에 하나쯤 다른 천이에요.
  float yoke=fract(seed*61.3);
  if(!official && yoke<.27 && position.y>1.2) vColor.rgb*=yoke<.17 ? .38 : 2.1;
  // 작업복과 등산복의 반사띠. 전조등이 닿으면 이것부터 보여요.
  bool shines=official || fract(seed*83.7)<.13;
  if(real) strip=vec2(position.y,!shines || kind!=1. ? 0. : official ? 2. : 1.);
  else if(shines && (abs(position.y-1.24)<.03 || official && abs(position.y-1.13)<.032)) vColor.rgb=official ? vec3(1.7,1.8,1.45) : vec3(.8,.86,.8);
}
if(kind==2.) { vColor.rgb*=.35+1.4*fract(seed*3.); if(real && hue<.3) vColor.rgb*=vec3(.75,1.05,1.7); else if(real && hue>.85) vColor.rgb*=vec3(1.9,1.5,1.05); }
if(kind==3. || kind==5.) vColor.rgb+=outfit.rgb*.38;
if(real && kind==5. && hue>.5) vColor.rgb=hue<.66 ? vec3(.62,.58,.5) : hue<.76 ? vec3(.42,.045,.035) : hue<.88 ? vec3(.05,.13,.3) : vec3(.5,.31,.04);
if(kind==4.) { float dye=fract(seed*29.3); if(dye<.62) vColor.rgb=vec3(.03,.034,.046)+outfit.rgb*.3; else if(dye<.74) vColor.rgb=vec3(.42,.4,.35); else if(dye<.86) vColor.rgb=vec3(.05,.12,.22); }
// 셋에 둘은 장갑을 껴요.
if(kind==19. && fract(seed*31.9)<.68) vColor.rgb=vec3(.07,.07,.08)+outfit.rgb*.22;
if(kind==20.) vColor.rgb*=hue<.35 ? vec3(3.4,2.2,1.3) : vec3(1.);
// 진행 요원은 주황 깃발, 관중은 흑백이거나 27번 차의 남색과 은청색인 체커기예요.
if(kind==12.) vColor.rgb=official ? vec3(1.,.36,.016) : fract(seed*19.7)<.5 ? mix(vec3(.014),vec3(.74),vColor.r) : mix(vec3(.018,.045,.14),vec3(.42,.56,.76),vColor.r);
// 오래 서 있던 사람은 모자와 어깨에 눈이 앉아 있어요.
if(real && (kind==1. || kind==5. || kind==6. || kind==21. || kind==24.)) vColor.rgb=mix(vColor.rgb,vec3(1.05,1.1,1.2),.62*fract(seed*19.1)*smoothstep(.5,.95,objectNormal.y));
// 불꽃을 마주한 쪽과 어깨만 물들어요. 사방이 고르게 붉으면 사람이 아니라 붉은 모형으로 보여요.
vec3 out_=mat3(instanceMatrix)*objectNormal;
float faced=max(0.,.16+.34*out_.y+.8*dot(out_.xz,puff.xy));
glow=vec3(1.,action.w,action.w*.55)*action.z*pulse()*(.07+vColor.rgb)*faced*(.18+.63*position.y);
glow+=vColor.rgb*bounced(stood.y,normalize(out_));
if(kind==10.) glow+=vec3(.45,.76,1.);
if(kind==9.) glow+=vec3(.018,.032,.05);
if(official && kind==1.) glow+=vColor.rgb*.086;
if(kind==8.) glow+=vec3(3.,4.,5.);
`;
/** 옷 그림 위에 반사띠를 두르고 불꽃 빛을 더해요. */
const weave = /* glsl */ `
#include <color_fragment>
// 가장 까만 겨울옷도 빛의 4%는 되비춰요. 더 어두우면 무리가 까만 종이처럼 한 덩어리가 돼요.
diffuseColor.rgb+=.06*sampledDiffuseColor.rgb;
float edge=abs(strip.x-1.24);
if(strip.y>1.5) edge=min(edge,abs(strip.x-1.12));
if(strip.y>.5) diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.66,.7,.62),1.-smoothstep(.014,.021,edge));
totalEmissiveRadiance+=glow*sampledDiffuseColor.rgb;
`;

// 불꽃과 손의 좌표를 같은 식으로 움직여요.
const sparks = /* glsl */ `
uniform vec3 pale;
varying vec3 tint;
varying vec2 coord;
varying vec3 puffs;
void main(){
  coord=uv*2.-1.;
  float k=puff.x, i=puff.y, t=seconds+outfit.a*89.;
  puffs=vec3(0.);
  bool fire=action.x<0.;
  vec3 hot=fire?vec3(1.,.31,.05):vec3(1.,.085,.06);
  vec3 at=fire?vec3(0.,.34,0.):moveFan(vec3(.418,2.1-drop,.291),1.,0.);
  vec2 size=vec2(1.);
  tint=hot*pulse();
  vec3 drift=vec3(0.);
  if(k==1.) {
    // 처음에는 뜨거워서 곧게 오르고, 식으면 바람에 누우며 벌어져요. 붉은빛은 불꽃에서 0.7 m쯤까지만 받고, 그 위로는 둘레의 밤빛만 남은 잿빛이에요(docs/REALISM.md).
    float u=fract(t*.15+i), born=i*43.;
    drift=vec3(6.6,0.,3.2)*pow(u,1.7)+vec3(0.,3.5*(1.-exp(-2.2*u)),0.)+u*vec3(1.1*sin(born+t*.7),.55*sin(born*1.7+t*.9),1.1*cos(born*1.3+t*.6));
    size*=.24+3.*sqrt(u)*(.7+.6*fract(born*.37));
    float d=length(drift);
    tint=tint*(2.6*.05/(.05+d*d*d)+.16/(1.+.22*d*d))+pale*.75+.01;
    puffs=vec3(1.+fract(born*.71),u,.66*pow(1.-u,1.5)*smoothstep(0.,.05,u));
  } else if(k==2.) {
    float u=fract(t*(.46+i*.32)+i);
    at+=vec3(.53*u+.27*sin(i*81.+u*3.),1.95*u,.28*sin(51.*i));
    tint*=5.*(1.-u);
    size*=.052;
  } else if(k==3.) {
    at=moveFan(vec3(0.,1.74,.365),1.,0.);
    tint=vec3(10.,12.,15.)*i;
    size*=2.6;
  } else if(k==4.) {
    at=vec3(0.,-.1,0.);
    size=vec2(3.6,1.1);
    tint*=.38;
  } else if(k==5.) {
    float u=fract(t*2.+i);
    at+=vec3(.17*sin(i*64.+u),.68*u,.18*cos(i*26.));
    tint=vec3(2.,.62,.06)*(1.-u);
    size*=.49-.36*u;
  } else {
    // 불은 둥근 점이 아니라 위로 혀를 내민 30~46 cm짜리예요.
    size=i==0.?vec2(1.):vec2(.15,.38+.05*sin(t*23.)+.04*sin(t*37.));
    if(i>0.) { at.y+=size.y*.36; puffs.y=-1.; }
    tint=i==0.?tint*1.2:vec3(26.,11.,5.);
  }
  vec4 view=viewMatrix*(instanceMatrix*vec4(at,1.)+vec4(drift,0.));
  float near=1.-smoothstep(95.,170.,distance(driver,instanceMatrix[3].xz));
  tint*=near; puffs.z*=near;
  view.xy+=position.xy*size;
  gl_Position=projectionMatrix*view;
  // 발치의 빛은 울퉁불퉁한 눈 턱에 잘리지 않게 깊이만 1.2 m 당겨요.
  if(k==4. && view.z<-2.) gl_Position.z=(projectionMatrix[2][2]*(view.z+1.2)+projectionMatrix[3][2])/-(view.z+1.2)*gl_Position.w;
}`;

interface Figure {
  site: Site; body: number; matrix: T.Matrix4; outfit: T.Vector4; action: T.Vector4;
  isLow: boolean; lx: number; lz: number; flash: number; ahead: boolean;
}
/** 코드로 그린 관중. 손에 쥔 것만 고르면 받은 관중이 나눠 들어요. */
function drawn(pose: number, isProp = false): T.BufferGeometry {
  const g = spectator(pose), part = g.getAttribute('part') as T.BufferAttribute, index = g.getIndex()!;
  const wide = new Float32Array(part.count * 3).fill(isProp ? -1 : -2), { position } = g.attributes;
  for (let i = 0; i < part.count; i++) {
    wide[i * 3] = part.getX(i); wide[i * 3 + 1] = part.getY(i);
    if (isProp && LOW.has(part.getX(i))) position.setY(i, position.getY(i) - DROP);
  }
  g.setAttribute('part', new T.BufferAttribute(wide, 3));
  if (isProp) g.setIndex(Array.from(index.array).filter((_, i) => HELD.has(part.getX(index.getX(i - i % 3)))));
  return g;
}
const HELD = new Set([9, 10, 11, 12, 14, 15, 23]);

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
  a.puff.setXYZW(i, kind, phase, f.isLow ? 1 : 0, 0);
}

export class Crowd {
  readonly group = new T.Group();
  private readonly uniforms = { seconds: { value: 0 }, drop: { value: 0 }, driver: { value: new T.Vector2() }, lamp: { value: new T.Vector3() }, aim: { value: new T.Vector3(0, 0, -1) }, power: { value: new T.Color(0) }, pale: { value: new T.Color(0) }, poses: { value: new T.DataTexture(new Float32Array(4), 1, 1, T.RGBAFormat, T.FloatType) }, movers: { value: 1 } };
  private readonly figures: Figure[] = [];
  /** 무리마다 모은 불꽃의 빛: 길에서의 자리, 가운데, 불꽃의 수 */
  private readonly glows: { s: number; at: T.Vector3; count: number }[] = [];
  /** 자세마다 하나씩인 코드 관중. 사람 모델을 받으면 비어요. */
  private drawn: T.InstancedMesh[];
  /** 받은 사람마다 하나씩, 그리고 손에 쥔 것 */
  private bodies: T.InstancedMesh[] = [];
  private held: T.InstancedMesh | null = null;
  private readonly fire: T.InstancedMesh;

  constructor() {
    const blank = new T.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    Object.assign(blank, { colorSpace: T.SRGBColorSpace, needsUpdate: true });
    this.uniforms.poses.value.needsUpdate = true;
    const cloth = this.cloth(blank);
    this.drawn = [0, 1, 2, 3, 4].map((pose) => batch(drawn(pose), cloth));
    this.fire = batch(new T.PlaneGeometry(), new T.ShaderMaterial({
      uniforms: { ...this.uniforms, uCrust: { value: crustMap() } }, vertexShader: motion + sparks,
      // puffs: 연기 한 덩이의 씨앗, 나이(불은 -1), 짙기
      fragmentShader: `varying vec3 tint; varying vec2 coord; varying vec3 puffs;
        ${WISP}
        void main(){
          float lod=log2(length(dFdx(coord))*46.+1e-4);
          vec2 at=coord;
          if(puffs.y<0.) at.x/=mix(.95,.2,smoothstep(-.6,1.,at.y));
          float r=max(0.,1.-dot(at,at)), a=r*r*r;
          if(puffs.x==0.) { gl_FragColor=vec4(tint*a,0.); return; }
          // 바퀴 뒤의 눈가루와 같은 결이에요. 연기는 뒤를 가리기도 해요.
          vec2 q=coord*(.06+.08*sqrt(puffs.y))+puffs.x*vec2(7.7,3.3), bend=bendOf(q*.45+puffs.y*.03,lod);
          float thick=wisp(q,bend,vec2(0.),lod), billow=thick-wisp(q,bend,vec2(0.,.018),lod);
          a=puffs.z*smoothstep(0.,.62,r+(thick-.5)*2.6-.25-.3*puffs.y);
          gl_FragColor=vec4(tint*mix(.5,1.3,smoothstep(-.9,.9,billow*13.))*a,a);
        }`,
      side: T.DoubleSide, transparent: true, forceSinglePass: true, ...SHINE, blendSrc: T.OneFactor, blendDst: T.OneMinusSrcAlphaFactor, depthWrite: false,
    }));
    this.group.add(...this.drawn, this.fire);
  }

  /** 코드로 그린 사람과 받은 사람이 셰이더 하나를 같이 써요. 그래서 늦게 받아도 새로 만들 셰이더가 없어요. */
  private cloth(map: T.Texture) {
    const cloth = new T.MeshLambertMaterial({ map, vertexColors: true, side: T.DoubleSide });
    cloth.onBeforeCompile = shader => {
      Object.assign(shader.uniforms, this.uniforms);
      shader.vertexShader = motion + arms + bounce + shader.vertexShader.replace('#include <beginnormal_vertex>', clothes).replace('#include <begin_vertex>', 'vec3 transformed=stood;');
      shader.fragmentShader = 'varying vec3 glow; varying vec2 strip;\n' + shader.fragmentShader.replace('#include <color_fragment>', weave);
    };
    return cloth;
  }

  /** 코드로 그린 사람을 받은 사람으로 바꿔요. 손에 쥔 것은 코드로 그린 것을 그대로 들어요. */
  seat({ map, poses, movers, bodies }: People) {
    const held = mergeGeometries([1, 2, 3, 4].map((pose) => drawn(pose, true))), { material } = this.drawn[0];
    this.uniforms.poses.value.dispose();
    this.uniforms.poses.value = poses; this.uniforms.movers.value = movers; this.uniforms.drop.value = DROP + SINK;
    for (const mesh of this.drawn) { this.group.remove(mesh); mesh.geometry.dispose(); mesh.dispose(); }
    this.drawn = [];
    const cloth = this.cloth(map);
    this.bodies = bodies.map((body) => batch(body, cloth));
    this.held = batch(held, material as T.Material);
    this.group.add(...this.bodies, this.held);
  }

  reset(road: Road, stage: Stage) {
    this.figures.length = this.glows.length = 0;
    const sources: Site[] = [];
    for (const c of stage.crowds) {
      const held = c.people.filter((p) => p.mood === 'flare');
      // 빛은 머리 위 연기 속에 둬요. 손에 두면 바로 아래의 눈만 하얗게 타요.
      if (held.length) this.glows.push({ s: c.s, at: held.reduce((sum, p) => sum.add(new T.Vector3(p.x, p.y + 3, p.z)), new T.Vector3()).divideScalar(held.length), count: held.length });
      if (c.fire) sources.push(c.fire);
      for (const p of c.people) if (p.mood === 'flare') sources.push(p);
    }
    const place = (q: Site, p?: Person, tape?: Tape, isLow = false) => {
      const pose = p ? ['still', 'cheer', 'film', 'flag', 'flare', 'horn'].indexOf(p.mood) : -1;
      const role = p?.role === 'marshal' ? 1 : p?.role === 'photographer' ? 2 : pose === 5 ? 3 : 0;
      const v = p?.variant ?? 0, scale = p ? p.height / 1.77 : 1;
      const matrix = new T.Matrix4().makeRotationY(p?.facing ?? 0).scale(new T.Vector3(scale * (.94 + .015 * (v%9)), scale, scale));
      // 비탈에서는 눈 계단을 딛고, 눈밭에서는 다져지지 않은 눈에 발목까지 빠져요.
      const step = tape && stepAt(road, tape, q.s, q.lat), { psi } = road.at(q.s), shift = step ? step.lat - q.lat : 0;
      matrix.setPosition(q.x + Math.cos(psi) * shift, step ? step.y : q.y - .16, q.z + Math.sin(psi) * shift);
      const color = new T.Color(role === 1 ? 0xff6006 : coats[v%coats.length]);
      // 같은 외투라도 바랜 정도가 달라요.
      if (!role) color.multiplyScalar(.7 + .6 * ((v * 7) % 32) / 32);
      const outfit = new T.Vector4(color.r, color.g, color.b, v / 65536);
      const action = new T.Vector4(Math.min(4, pose), role, 0, 0);
      // 가장 세게 비추는 불꽃 쪽(lx, lz). 불꽃을 든 사람은 머리 위에서 받으니 0이에요.
      let lx = 0, lz = 0;
      for (const a of sources) {
        const x = a.x - q.x, z = a.z - q.z, away = Math.hypot(x, z), power = 1.5 / (1 + .5 * away * away);
        if (power > action.z && power > .025) { action.z = power; action.w = 'mood' in a ? .13 : .36; lx = x / (away || 1); lz = z / (away || 1); }
      }
      const hot = !p || p.mood === 'flare';
      // 받은 사람은 일곱이라, 나란히 선 사람끼리 겹치지 않게 차례로 돌아가며 골라요.
      this.figures.push({ site: q, body: this.figures.length, matrix, outfit, action, isLow: isLow && !hot, lx, lz, flash: 0, ahead: true });
    };
    for (const [i, c] of stage.crowds.entries()) {
      for (const p of c.people) {
        const isFront = !c.people.some((o) => Math.abs(o.s - p.s) < .6 && Math.abs(o.lat) < Math.abs(p.lat) - .3);
        // 난간 뒤에서 앉으면 길이 안 보여요.
        place(p, p, stage.tapes[i], isFront && (p.mood === 'still' || p.mood === 'film') && p.variant % 5 < 2 && road.at(p.s).rail !== Math.sign(p.lat));
      }
      if (c.fire) place(c.fire);
    }
    for (const m of stage.marshals) place(m, m);
  }

  /** 관중의 불꽃이 둘레의 눈과 길, 날리는 눈에 던지는 붉은빛. 경기 영상에서는 불꽃보다 이 빛이 화면을 더 채워요(docs/REALISM.md). */
  burn(now: number, s: number, shake: number, dim: number): Lamp[] {
    return this.glows.filter((g) => g.s > s - 30 && g.s < s + 90).map((g) => ({
      d: Math.abs(g.s - s - 12), at: g.at, color: RED, power: GLOW * g.count * dim * (1 + (noise1(now * 11, g.s) * .16 + noise1(now * 29, g.s + 7) * .1) * shake),
    }));
  }

  /** 내 차의 전조등이 비춘 눈이 관중을 되비추게 해요. 불꽃의 연기는 하늘과 달이 비춘 눈의 밝기와 공기의 밝기(air) 가운데 밝은 쪽을 받아요. */
  light(headlight: T.SpotLight, { r, g, b }: T.Color, air: T.Color) {
    const { lamp, aim, power, pale } = this.uniforms;
    pale.value.setRGB(Math.max(r, air.r), Math.max(g, air.g), Math.max(b, air.b));
    lamp.value.setFromMatrixPosition(headlight.matrixWorld);
    aim.value.setFromMatrixPosition(headlight.target.matrixWorld).sub(lamp.value);
    aim.value.divideScalar(Math.hypot(aim.value.x, aim.value.z) || 1);
    power.value.copy(headlight.color).multiplyScalar(headlight.intensity);
  }

  update(dt: number, now: number, drive: Drive) {
    this.group.visible = drive.mode === 'sprint';
    if (!this.group.visible) return;
    const { x, z } = drive.car, fx = this.fire, meshes = [...this.drawn, ...this.bodies, ...(this.held ? [this.held] : []), fx];
    this.uniforms.seconds.value = now;
    this.uniforms.driver.value.set(x, z);
    for (const mesh of meshes) mesh.count = 0;
    for (const f of this.figures) {
      if ((f.site.x - x) ** 2 + (f.site.z - z) ** 2 > 170 ** 2) continue;
      const pose = f.action.x;
      if (pose >= 0) {
        add(this.held ? this.bodies[f.body % this.bodies.length] : this.drawn[pose], f, f.lx, f.lz);
        if (this.held && (pose > 1 || pose === 1 && f.outfit.w >= .74)) add(this.held, f, f.lx, f.lz);
      }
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
    for (const mesh of meshes) {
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
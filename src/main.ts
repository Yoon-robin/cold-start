import { Music } from './audio/music.ts';
import { Samples } from './audio/samples.ts';
import { CUES, type Cue } from './audio/cues.ts';
import { Sound } from './audio/sound.ts';
import { buildField, rankIn, trimRows, type Row } from './sim/field.ts';
import { fetchTakes } from './audio/takes.ts';
import { Voice } from './audio/voice.ts';
import type { Controls } from './sim/car.ts';
import { INTACT } from './sim/damage.ts';
import { Course, Drive, PENALTY, SPLIT, SPRINT, type Cause, type Mode } from './sim/drive.ts';
import { clamp } from './sim/random.ts';
import { Road } from './sim/road.ts';
import { buildGoals, buildMatch, buildSteps, chooseTarget, findGoal, gapTo, GUIDE, type Goal, type Target } from './sim/goal.ts';
import { callCorner, Caller, isCornerOf, paceOf, wasTooFast, type Corner } from './sim/notes.ts';
import { Tape } from './sim/tape.ts';
import { compareBends, type Bend } from './sim/trace.ts';
import { describeDamage, describeGap, describeFarthest, describeReach, formatDistance, formatGoal, findScore, formatTime, Hud, land, move, nameTarget } from './ui/hud.ts';
import { Finder } from './ui/finder.ts';
import { Lobby } from './ui/lobby.ts';
import { bindTaps, holdGas, Input, type Action } from './ui/input.ts';
import { KEYS, nameKey, rebind, type Bind, type Keys } from './ui/keys.ts';
import { buildLink, parseLink, parseRoomLink, type Link } from './ui/link.ts';
import { describeRoad, drawMap } from './ui/map.ts';
import { signPhoto, type Driver } from './ui/photo.ts';
import { Recorder } from './ui/recorder.ts';
import { Rumble, STILL } from './ui/rumble.ts';
import { hasUnsavedRecords, isNewcomer, loadBest, loadPast, loadSettings, saveReach, saveResult, saveSettings, saveSlide } from './ui/store.ts';
import { dayCode, listDays } from './ui/week.ts';
import type { Room } from './view/shots.ts';
import type { Crew } from './view/friends.ts';
import { BOARD, NIGHT, OPENING, SHUT, fitPicture } from './view/stand.ts';
import { nextFrame } from './view/frame.ts';
import { weatherOf } from './view/weather.ts';
import { World } from './view/world.ts';

const get = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const COAST: Controls = { steer: 0, throttle: 0, brake: 0 };
const CAUSE: Record<Cause, string> = { tree: '나무를 들이받았어요', lamp: '가로등을 들이받았어요', rail: '가드레일을 들이받았어요', wall: '터널 벽을 들이받았어요', bus: '버스 정류장을 들이받았어요', plough: '제설차를 들이받았어요', lost: '길을 벗어났어요', storm: '눈보라에 따라잡혔어요' };

const readLink = (): Link => parseLink(location.hash) ?? { code: dayCode(new Date()) };

/** party는 친구와 모이는 방, finder는 멈춰 세우고 사진을 찍는 화면이에요. */
type Screen = 'menu' | 'driving' | 'paused' | 'finder' | 'result' | 'party';

const settings = loadSettings();
const voice = new Voice();
const hud = new Hud();
const input = new Input(get('touch'), get('stage'));
const rumble = new Rumble();
const music = new Music();
const samples = new Samples();
const recorder = new Recorder();
const pauseBox = get<HTMLDialogElement>('pause');
// 달리다가도 조작을 다시 볼 수 있게 메뉴의 안내를 멈춤 화면에도 둬요.
pauseBox.querySelector('.more')!.before(document.querySelector('#menu .forPad')!.cloneNode(true));
const album = get<HTMLDialogElement>('album');
const finder = new Finder(get('finder'));
const tabs = [...pauseBox.querySelectorAll<HTMLElement>('[role=tab]')];
let audio: AudioContext | null = null;
let sound: Sound | null = null;
let audioReady: Promise<void> | null = null;
let world: World;
let { code, time: friendTime } = readLink();
let best = loadBest(code);
/** 이번 판에 함께 달리며 견주는 상대 */
let target: Target | undefined;
let course = new Course(code);
let goals = buildGoals(course.road);
/** 링크로 받은 친구 기록 */
let friend: Goal | null = null;
let drive = new Drive('sprint', course);
let tape = new Tape();
let caller = new Caller();
let screen: Screen = 'menu';
let resultDelay = 0;
/** 결과가 뜬 때(ms) */
let resultAt = 0;
let isBest = false;
/** 멈춘 동안에는 바뀐 것이 있을 때만 다시 그려요. */
let isStale = true;
let isResized = true;
/** 멈춤을 푼 때(ms) */
let resumedAt = -Infinity;

function show(next: Screen): void {
  screen = next;
  get('menu').hidden = next !== 'menu';
  for (const panel of ['result', 'party', 'finder'] as const) get(panel).hidden = next !== panel;
  if (next === 'result' || next === 'party') resultAt = performance.now();
  hud.isVisible = next === 'driving' || next === 'paused';
  document.documentElement.classList.toggle('driving', next === 'driving');
  document.querySelector('.flying')?.remove();
  if (next !== 'paused' && pauseBox.open) pauseBox.close();
  if (album.open) album.close();
  // 초점이 단추에 남으면 달리다 누른 Space나 Enter가 그 단추를 다시 눌러요. 창이 닫히며 초점을 되돌리니 그다음에 풀어요.
  if (next === 'driving' && document.activeElement instanceof HTMLElement) document.activeElement.blur();
  voice.stop();
}

/** 지금 최고 기록으로 아직 못 넘은 목표 */
const nextGoal = () => findGoal(goals, best.sprint?.at(-1));

function paintMenu(): void {
  for (const img of document.querySelectorAll<HTMLImageElement>('.way img:not([src])')) {
    img.onerror = () => { img.hidden = true; };
    img.src = img.dataset.src!;
  }
  // 길을 바꾸면 카드의 길 이름과 그림도 배경과 함께 스며 바뀌어요.
  if (get('code').textContent && get('code').textContent !== String(code)) for (const each of [...document.querySelector('.road')!.children, get('bestSprint'), get('bestEndless')]) move(each as HTMLElement, { opacity: 0 }, 420);
  const goal = nextGoal(), rival = chooseTarget(best, goals, friend);
  const past = loadPast(code);
  const next = rival?.name === '친구' ? `친구 기록 ${formatTime(rival.time)}` : '';
  get('code').textContent = String(code);
  get('sky').textContent = weatherOf(code).name;
  get('facts').textContent = `${describeRoad(course.road)[0]} km`;
  get('map').innerHTML = drawMap(course.road);
  get('bestSprint').textContent = best.sprint ? `최고 기록 ${formatTime(best.sprint.at(-1)!)}, ${next || (goal ? `다음 목표 ${formatGoal(goal)}` : '목표 모두 달성')}` : `${past.sprint ? `예전 차 기록 ${formatTime(past.sprint.at(-1)!)}, ` : ''}${next || `목표 ${formatGoal(goals[0])}`}`;
  get('pips').hidden = !best.sprint;
  if (best.sprint) get('pips').replaceChildren(...buildPips(goals, best.sprint.at(-1)!));
  get('bestEndless').textContent = best.endless ? `최고 기록 ${formatDistance(best.endless)}` : past.endless ? `예전 차 기록 ${formatDistance(past.endless)}` : '눈보라에 잡힐 때까지';
  paintWeek();
}

const buildPips = (goals: readonly Goal[], time: number) => buildSteps(goals, time).map((step) => Object.assign(document.createElement('i'), { className: step }));

/** 다른 날 길의 목표. 길을 한 번 만들어야 알 수 있어서 기억해 둬요. */
const dayGoals = new Map<number, Goal[]>();
function goalsOf(code: number): Goal[] {
  const known = code === course.code ? goals : dayGoals.get(code) ?? buildGoals(new Road(code));
  dayGoals.set(code, known);
  return known;
}

/** 지난 7일의 길에서 넘은 목표. 아직 달린 적 없는 사람에게는 빈칸뿐이라 "오늘의 길" 단추만 보여 줘요. */
function paintWeek(): void {
  const isNew = isNewcomer(), week = get('week'), days = listDays(new Date()), hasDay = days.some((day) => day.code === code);
  week.hidden = isNew;
  get('today').hidden = !isNew;
  if (isNew) return;
  week.replaceChildren(...days.map((day) => {
    const button = document.createElement('button'), isChosen = day.code === code;
    const time = loadBest(day.code).sprint?.at(-1), pips = time ? buildPips(goalsOf(day.code), time) : [], count = pips.filter((pip) => pip.className === 'had').length;
    button.dataset.cue = isChosen ? 'press' : 'road';
    button.ariaCurrent = String(isChosen);
    button.ariaLabel = `${day.name === '오늘' ? day.name : `${day.name}요일`} 길, 목표 ${goals.length}개 중 ${count}개 달성`;
    button.tabIndex = isChosen || (!hasDay && day.name === '오늘') ? 0 : -1;
    button.append(day.name);
    // 완주한 날에만 "정상까지" 타일과 같은 목표 칸이 붙어요. 빈 줄만 있으면 무엇을 세는지 알 수 없어요.
    if (pips.length) {
      const row = Object.assign(document.createElement('span'), { className: 'pips' });
      row.append(...pips);
      button.append(row);
    }
    button.onclick = () => {
      // 메뉴를 켜 둔 채 자정을 넘기면 "오늘"은 새 날의 길이에요.
      const chosen = day.name === '오늘' ? dayCode(new Date()) : day.code;
      if (chosen !== code) setCode(chosen);
      // 길을 골랐으면 다음은 출발이에요. 바로 Enter를 눌러도 돼요.
      document.querySelector<HTMLElement>('.way')!.focus();
    };
    button.onkeydown = (e) => { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') turnDay(e.key === 'ArrowRight' ? 1 : -1); };
    return button;
  }));
}

/** 날을 고르고 있을 때만 옆 날로 넘어가요. */
function turnDay(step: 1 | -1): boolean {
  const week = get('week'), days = listDays(new Date()), at = [...week.children].indexOf(document.activeElement!);
  if (at < 0) return false;
  const next = Math.min(days.length - 1, Math.max(0, at + step));
  if (days[next].code !== code) { sound?.cue('road'); setCode(days[next].code); }
  (week.children[next] as HTMLElement).focus({ focusVisible: true } as FocusOptions);
  return true;
}

const form = get<HTMLFormElement>('settings');
/** 둘 가운데 고르는 것은 단추 묶음(RadioNodeList)이지만 value는 똑같이 읽고 써요. */
const field = (name: string) => form.elements.namedItem(name) as HTMLInputElement;
/** 막대가 어디까지 찼는지 그림에 알려 줘요. */
function paintSliders(): void {
  for (const slider of form.querySelectorAll<HTMLInputElement>('[type=range]')) slider.style.setProperty('--at', String((slider.valueAsNumber - +slider.min) / (+slider.max - +slider.min)));
}

/** 화면에 적힌 키를 모두 지금 키로 바꿔요. */
function showKeys(): void {
  for (const kbd of document.querySelectorAll<HTMLElement>('[data-key]')) kbd.textContent = nameKey(settings.keys[kbd.dataset.key as Bind]);
  get<HTMLButtonElement>('resetKeys').disabled = (Object.keys(KEYS) as Bind[]).every((bind) => settings.keys[bind] === KEYS[bind]);
}

function setKeys(keys: Keys): void {
  settings.keys = keys;
  saveSettings(settings);
  applySettings();
}

/** 단추를 누르고 다음에 누른 키로 바꿔요. */
function askKey(button: HTMLElement): void {
  input.catchKey((code) => {
    button.classList.remove('waiting');
    const keys = code && rebind(settings.keys, button.dataset.bind as Bind, code);
    if (keys) setKeys(keys); else showKeys();
    if (code && !keys) toast('그 키로는 못 바꿔요');
  });
  button.classList.add('waiting');
  button.querySelector('kbd')!.textContent = '새 키';
}

function applySettings(): void {
  for (const name of ['quality', 'view', 'assist', 'damage', 'light', 'sight', 'touch', 'volume', 'engine', 'road', 'music'] as const) field(name).value = String(settings[name]);
  for (const name of ['hasCalls', 'hasAutoGas', 'hasShake', 'hasLens'] as const) field(name).checked = settings[name];
  paintSliders();
  showKeys();
  input.keys = settings.keys;
  isStale = true;
  world.view = settings.view;
  world.sight = settings.sight;
  world.setLight(settings.light);
  world.shake = settings.hasShake ? 1 : 0;
  world.setLens(settings.hasLens);
  drive.assist = settings.assist;
  get('helpNote').textContent = { off: 'ABS, TC 꺼짐', normal: 'ABS, TC, 약한 코너 감속', high: 'ABS, TC, 강한 코너 감속' }[settings.assist];
  drive.damageMode = settings.damage;
  if (settings.damage === 'off') drive.damage = INTACT;
  document.documentElement.classList.toggle('autoGas', settings.hasAutoGas);
  document.documentElement.style.setProperty('--thumb', String(settings.touch));
  voice.isOn = settings.hasCalls;
  voice.volume = settings.volume;
  if (!voice.isOn || !voice.volume) voice.stop();
  tuneSound();
}

function tuneSound(): void {
  if (!sound) return;
  sound.volume = settings.volume;
  Object.assign(sound.levels, { engine: settings.engine, road: settings.road, music: settings.music });
}

/** 소리 장치를 멈춘 채로 열어 두어요. 휴대폰에서는 0.15초쯤 걸려서, 출발을 누를 때 하면 화면이 멈칫해요. */
function openAudio(): Promise<void> {
  if (audioReady) return audioReady;
  audio = new AudioContext({ latencyHint: 'interactive' });
  void audio.suspend();
  sound = new Sound(audio, samples);
  tuneSound();
  wearTakes();
  return audioReady = sound.load();
}

let wearing: Promise<void> | null = null;
/** 진짜 녹음으로 바꿔 껴요. 인터넷이 잠깐 끊겨 못 받았으면 다음에 출발할 때 다시 받아 봐요. */
function wearTakes(): void {
  const mine = sound!;
  wearing ??= fetchTakes().then((takes) => { if (takes) return mine.useTakes(takes); wearing = null; })
    .catch((error: unknown) => console.warn('녹음한 소리를 풀지 못해서 계산한 엔진 소리를 써요', error));
}

/** 브라우저는 누른 바로 그때만 소리를 켜 줘서, 기다리지 않고 깨워요. */
async function startAudio(): Promise<void> {
  const ready = openAudio();
  wearTakes();
  void audio!.resume();
  try { await ready; } catch (error) {
    audioReady = Promise.resolve();
    console.error('엔진 소리를 준비하지 못했어요', error);
    toast('이 브라우저에서는 엔진 소리가 나지 않아요');
  }
}

/** 달리다 그만둬도 온 만큼은 기록이에요. */
function keepDistance(): void {
  if (!drive.started || drive.outcome) return;
  saveSlide(course.code, drive.longestSlide);
  if (drive.mode === 'endless') saveResult(course.code, 'endless', [], drive.distance);
  else if (drive.mode === 'sprint') saveReach(course.code, drive.distance);
  warnUnsaved();
}

let hasWarnedUnsaved = false;
function warnUnsaved(): void {
  if (!hasUnsavedRecords() || hasWarnedUnsaved) return;
  hasWarnedUnsaved = true;
  toast('저장 공간이 없어요. 창을 닫으면 기록이 사라져요');
}

/** 겹쳐 둔 지난 장면을 걷는 움직임 */
let veil: Animation | null = null;

/** 지금 장면을 한 장 겹쳐 두고 서서히 걷어요. 차 안은 그대로 있고 창밖만 바뀌어 보여요. */
function dissolve(): void {
  if (!world.hasPicture) return;
  const stage = get<HTMLCanvasElement>('stage'), last = get<HTMLCanvasElement>('last');
  // 새 길을 채우는 중이면 겹쳐 둔 장면이 아직 그대로예요.
  if (!world.isFilling) {
    // 그린 그림은 화면에 나간 뒤 지워지니, 다시 그린 바로 그때 옮겨요.
    world.render(0.0005);
    last.width = stage.width;
    last.height = stage.height;
    last.getContext('2d')!.drawImage(stage, 0, 0);
    last.hidden = false;
  }
  veil?.cancel();
  veil = last.animate({ opacity: [1, 0] }, { duration: 420, easing: 'ease-in-out', fill: 'forwards' });
  veil.onfinish = () => {
    last.hidden = true;
    last.width = last.height = 0;
  };
}

/** 새 길을 채우는 동안에는 겹쳐 둔 장면을 걷지 않아요. */
function holdVeil(): void {
  if (world.isFilling) veil?.pause();
  else if (veil?.playState === 'paused') veil.play();
}

/** 메뉴에서 "무한 주행"을 고르는 동안의 눈보라 세기 */
const STORM = 0.7;
const isStill = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** 메뉴나 결과 창 둘레에서 가장 넓은 빈자리 */
function findRoom(): Room {
  if (screen === 'menu') {
    const title = document.querySelector('h1')!.getBoundingClientRect(), list = document.querySelector('.choose')!.getBoundingClientRect(), x = list.right / innerWidth, y = title.bottom / innerHeight;
    return x < 0.75 ? { x, y: 0, w: 1 - x, h: 1 } : { x: 0, y, w: 1, h: Math.max(0.12, list.top / innerHeight - y) };
  }
  const panel = get(screen === 'party' ? 'party' : 'result'), { left, right, top } = panel.getBoundingClientRect(), x = right / innerWidth;
  const rooms = [{ x: 0, y: 0, w: left / innerWidth, h: 1 }, { x, y: 0, w: 1 - x, h: 1 }, { x: 0, y: 0, w: 1, h: top / innerHeight }];
  if (screen === 'result') {
    // 눕힌 휴대폰의 완주 결과는 순위표가 왼쪽, 수치와 단추가 아래라 오른쪽 위가 비어요.
    const [list, ...rest] = [...panel.children].map((e) => e.getBoundingClientRect()).filter((r) => r.height), side = list.right / innerWidth;
    rooms.push({ x: side, y: 0, w: 1 - side, h: Math.min(...rest.map((r) => r.top)) / innerHeight });
  }
  const widest = rooms.reduce((a, b) => (b.w * b.h > a.w * a.h ? b : a));
  // 창이 화면을 거의 다 덮었으면 빈자리가 없어요. 거기에 맞추면 차가 화면 밖에 서거나, 눕힌 휴대폰에서는 개미만 해져요.
  return Math.min(widest.w, widest.h) > (innerWidth > innerHeight ? 0.2 : 0.08) ? widest : { x: 0, y: 0, w: 1, h: 1 };
}

/** 결과 창을 띄우고, 그 뒤에서 마지막 몇 초를 길가에서 본 모습으로 다시 보여 줘요. */
function showResult(): void {
  dissolve();
  show('result');
  world.room = findRoom();
  if (!isStill()) world.play(tape);
}

/** 출발 신호를 세는 시간(초). 메뉴에서 출발하면 운전석에 앉으며 다섯부터, 다시 달리면 셋부터 세요. */
const COUNT = 5, RECOUNT = 3;

/** 연습하러 가기 전에 사고가 난 판. 연습을 마치면 여기로 돌아와요. */
let crashed: Drive | null = null;

function start(mode: Mode, corner?: Corner): void {
  void startAudio();
  // 차 뒤에서 달릴 사람은 차에 타지 않아요. 중계 화면이 없으면 메뉴에서 바로 차 뒤로 스며들어요.
  const isBoarding = screen === 'menu' && !isStill() && (mode === 'sprint' || settings.view !== 'chase');
  if (!isBoarding) dissolve();
  keepDistance();
  drive = corner ? Drive.practise(course, corner) : new Drive(mode, course);
  // 다시 달릴 때는 기다릴 것 없이 엔진이 돌고 있어요.
  if (screen === 'menu') drive.ignite();
  caller = new Caller();
  best = loadBest(code);
  resultDelay = 0;
  if (mode === 'sprint') drive.hold(isBoarding ? OPENING - (settings.view === 'chase' ? BOARD : 0) + COUNT : RECOUNT);
  // 지난 판에서 세다 만 수가 남아 있으면 첫 수를 빼먹거나, 셀 것이 없는데 "출발"이라고 해요.
  countdown = drive.wait ? Math.ceil(drive.wait) + 1 : 0;
  hud.reset();
  applySettings();
  pickTarget();
  showDrive(isBoarding);
  document.documentElement.classList.toggle('boarding', isBoarding);
  show('driving');
}

/** 사고가 나거나 숲에 박힌 자리의 길 위에서 이어 달려요. "자유 주행"은 저절로, "정상까지"는 결과 창에서 고르면 시간을 더하고요. */
function recover(): void {
  dissolve();
  // 다시 세운 차는 출발하기 전이라, 여기서 메뉴로 나가면 keepDistance가 남기지 않아요.
  saveSlide(course.code, drive.longestSlide);
  drive.recover();
  caller = new Caller();
  resultDelay = 0;
  showDrive();
  show('driving');
}

const pickTarget = () => { target = drive.mode === 'sprint' && drive.isRanked ? chooseTarget(best, goals, friend) : undefined; };

/** 성능까지 망가지는 설정에서, 엔진이 얼마나 남았는지 */
const describePower = () => { const power = Math.round((drive.fitness?.power ?? 1) * 100); return power < 100 ? `, 엔진 출력 ${power}%` : ''; };

function carryOn(): void {
  if (drive.practice) {
    drive = crashed!;
    hud.reset(drive.splits.length);
    applySettings();
    pickTarget();
  }
  recover();
  toast(`벌점 ${PENALTY}초${describePower()}`);
}

/** 함께 달리는 차나 지난번에 멈춘 차와 같이 보여 줘요. */
function showDrive(isBoarding = false): void {
  sound?.cut();
  tape = new Tape();
  const { mode } = drive, isGuide = mode === 'sprint' && isNewcomer() && target?.name !== '친구';
  const company = mode === 'sprint' ? { trace: isGuide ? goals[GUIDE].trace : target?.trace ?? [], isGuide } : { farthest: mode === 'endless' ? best.endless : 0 };
  if (!isBoarding) return world.show(drive, company);
  const hasOpening = drive.wait > 0;
  world.board(drive, company, hasOpening);
  if (hasOpening) openSlate();
  board(hasOpening ? OPENING - BOARD : 0);
}

/** wait초 뒤에 차에 타는 소리. 차 뒤에서 달리면 타지 않으니 문소리도 없어요. */
const board = (wait = 0) => { if (settings.view !== 'chase') sound?.board(SHUT, wait); };

/** 출발선을 보여 주는 동안 어느 스테이지인지 알려 줘요. */
function openSlate(): void {
  const slate = get('slate'), facts = describeRoad(course.road);
  slate.querySelector('span')!.textContent = `길 ${course.code}, ${weatherOf(course.code).name}`;
  slate.querySelector('svg')!.innerHTML = drawMap(course.road);
  slate.querySelectorAll('strong').forEach((value, i) => { value.textContent = String(facts[i]); });
}

/** 연습하다 또 부딪히면 얼마나 빨랐는지 알려 주고 바로 다시 세워요. */
function practiseAgain(): void {
  const { entry, practice } = drive;
  practise();
  if (entry) toast(`진입 ${Math.round(entry.speed * 3.6)} km/h, 권장 ${paceOf(practice!)} km/h`);
}

/** 사고 난 굽이만 다시 돌아 봐요. 연습을 마친 뒤에 누르면 한 번 더 돌아요. */
function practise(): void {
  const corner = drive.practice ?? failedCorner();
  if (!corner) return;
  if (!drive.practice) crashed = drive;
  start('free', corner);
}

/** 같이 달리다 부딪히면 이만큼(초) 뒤에 길 위에서 이어 가요. 먼저 닿은 사람이 이기게, 시간을 더하는 대신 정말로 서 있어요. */
const STUCK = 5;
/** 시계가 이만큼(초) 어긋나면 맞춰요. 화면이 느리거나 다른 앱을 보고 온 동안에도 판은 흘러가요. */
const LATE = 0.1;

/** 방에 모여 내 차 앞에 선 친구들 */
let crowd: Crew | null = null;
const lobby = new Lobby({
  onRoad(next) {
    const isHere = screen === 'party';
    if (isHere && next === course.code) return;
    setRoad(next);
    if (!isHere) return;
    dissolve();
    parkBehind('party');
  },
  onGather(crew, you) {
    const more = crowd ? crew.friends.length - crowd.friends.length : 0;
    if (more && screen === 'party') sound?.cue(more > 0 ? 'join' : 'leave');
    crowd = crew;
    world.paint(you);
    if (screen === 'party') world.gather(crew);
  },
  onGo: startRace,
  onOver() { toast('제한 시간이 끝났어요'); showParty(); },
  hasSummit: () => Boolean(course.road.yard),
  onLeave() { setCode(code); },
  onCut() {
    if (screen === 'driving' || screen === 'paused') { setAddress(code); toast('방 연결이 끊겨 혼자 달려요'); return; }
    setCode(code);
    toast('방 연결이 끊겼어요');
  },
  toast: (text) => toast(text),
});

/** 친구와 모이는 방을 열어요. room은 링크로 받은 방이에요. */
function openParty(room: string | null): void {
  parkBehind('party');
  lobby.open(room, code);
  world.room = findRoom();
}

/** 달린 다음 다시 방으로 가요. 뒤에서는 마지막 몇 초를 다시 보여 줘요. */
function showParty(): void {
  dissolve();
  show('party');
  world.room = findRoom();
  if (!isStill()) world.play(tape);
}

function startRace(slot: number, crew: Crew): void {
  void startAudio();
  const isBoarding = screen === 'party' && !isStill() && settings.view !== 'chase';
  if (!isBoarding) dissolve();
  drive = Drive.lineUp(course, slot);
  countdown = Infinity;
  drive.ignite();
  caller = new Caller();
  best = loadBest(code);
  resultDelay = 0;
  hud.reset();
  applySettings();
  target = undefined;
  tape = new Tape();
  sound?.cut();
  if (isBoarding) { world.board(drive, { crew }); board(); } else world.show(drive, { crew });
  document.documentElement.classList.toggle('boarding', isBoarding);
  show('driving');
}

/** 친구와 달리다 부딪힌 때(경기 시계, 초). 화면이 느리거나 다른 창을 보고 와도 벌은 늘 같은 시간이에요. */
let stuckAt = 0;

/** 같이 달리는 한 순간. 창을 열어 둬도 판은 멈추지 않고 내 차만 힘없이 굴러가요. */
function advanceRace(controls: Controls, dt: number): void {
  const { clock } = lobby, isOver = drive.outcome?.kind === 'finish';
  if (clock >= 0) {
    drive.started = true;
    if (!drive.outcome && clock - drive.time > LATE) drive.pass(clock - drive.time);
  }
  drive.step(clock < 0 || screen === 'paused' ? COAST : settings.hasAutoGas ? holdGas(controls, true) : controls, dt);
  // 먼저 닿아 방에서 다시 보는 동안에는 그 장면에 더 담지 않아요.
  if (screen !== 'party') tape.record(drive, dt);
  for (const impact of drive.impacts) { world.hit(impact); sound?.hit(impact, drive.car); }
  lobby.report(drive);
  if (!drive.outcome) {
    const line = clock >= 0 && screen === 'driving' ? caller.next(drive.road, drive.spot.s, drive.speed, drive.end) : null;
    if (line) voice.say(line);
    return;
  }
  if (resultDelay === 0) {
    voice.stop();
    if (drive.outcome.kind === 'finish') { lobby.arrive(drive.time); sound?.cue('finish'); }
    saveOutcome();
    if (isBest) toast('이 길 최고 기록 갱신');
    stuckAt = clock;
  }
  resultDelay += dt;
  if (isOver) { if (resultDelay > 2.6 && screen !== 'party') showParty(); }
  else if (clock - stuckAt > STUCK) {
    dissolve();
    drive.recover(0);
    caller = new Caller();
    resultDelay = 0;
    world.settle();
  }
}

function restart(): void {
  if (drive.practice) return drive.outcome?.kind === 'finish' ? start(crashed!.mode) : practise();
  // 저절로 다시 세울 때와 달리, 직접 고르면 차도 고쳐요.
  if (drive.mode === 'free' && drive.distance > 0) { drive.damage = INTACT; recover(); }
  else start(drive.mode);
}

function openMenu(): void {
  dissolve();
  sound?.cut();
  keepDistance();
  if (recorder.isOn) void stopRecording();
  setRoad(code);
  if (!lobby.isIn) { crowd = null; world.paint(null); }
  friend = friendTime === undefined ? null : buildMatch(course.road, friendTime);
  parkBehind('menu');
  paintMenu();
  world.room = findRoom();
}

function setRoad(next: number): void {
  code = next;
  best = loadBest(code);
  if (course.code === code) return;
  course = new Course(code);
  goals = buildGoals(course.road);
}

/** 화면 뒤에 이 길의 길가에 세운 차를 보여 줘요. */
function parkBehind(next: 'menu' | 'party'): void {
  drive = new Drive(drive.mode, course);
  applySettings();
  world.park(drive, isStill());
  if (next === 'party') world.gather(crowd);
  show(next);
  world.room = findRoom();
}

const setAddress = (next: number) => history.replaceState(null, '', next === dayCode(new Date()) ? location.pathname + location.search : `#${next}`);

function setCode(next: number): void {
  code = next;
  friendTime = undefined;
  setAddress(next);
  openMenu();
}

function openPause(): void {
  // 친구와 달리는 판은 창을 열어도 멈추지 않아요.
  get('pauseTitle').textContent = screen === 'menu' || lobby.isRacing ? '설정' : '일시정지';
  get('pauseRow').hidden = screen === 'menu';
  get('restart').lastChild!.textContent = drive.mode === 'free' ? '길로 돌아가기' : '다시 시작';
  get('restart').hidden = lobby.isIn;
  get('openFinder').hidden = lobby.isRacing;
  get('quit').lastChild!.textContent = lobby.isIn ? '방 나가기' : '메뉴로';
  get('closeSettings').hidden = screen !== 'menu';
  const here = get('here'), map = here.querySelector('svg')!;
  here.hidden = screen === 'menu' || drive.mode !== 'sprint' || lobby.isRacing;
  if (!here.hidden) {
    const distance = clamp(drive.spot.s, 0, SPRINT);
    map.innerHTML = drawMap(course.road, { distance, isHere: true });
    here.querySelector('figcaption')!.textContent = `정상까지 ${formatDistance(SPRINT - distance)} 남음`;
  }
  if (screen === 'driving' || screen === 'finder') show('paused');
  pauseBox.classList.toggle('racing', lobby.isRacing);
  get('voiceNote').textContent = voice.isAvailable ? '기기에 있는 음성으로 코너를 미리 알려 줘요' : '이 기기에는 한국어 음성이 없어요';
  pauseBox.showModal();
  // 길마다 모양이 달라서, 그린 데에 꼭 맞춰야 오른쪽 끝이 글과 맞아요.
  const { x, y, width, height } = map.getBBox();
  if (!here.hidden) map.setAttribute('viewBox', `${x - 3} ${y - 3} ${width + 6} ${height + 6}`);
}

function closePause(): void {
  if (pauseBox.open) sound?.cue(screen === 'paused' ? 'resume' : 'back');
  input.catchKey(null);
  pauseBox.close();
  void audio?.resume();
  if (screen === 'paused') { show('driving'); resumedAt = performance.now(); }
}

/** 사진을 찍으려고 떠나온 화면 */
let shotFrom: Screen = 'paused';

/** 멈춘 순간이나, 결과 창 뒤에서 되풀이하던 장면을 차 둘레에서 돌아보며 찍어요. */
function openFinder(): void {
  shotFrom = screen;
  finder.hold(world.openOrbit(), world.reel);
  show('finder');
  get('shoot').focus();
}

function closeFinder(): void {
  finder.hold(null);
  world.closeOrbit();
  isStale = true;
  if (shotFrom === 'result') { show('result'); world.room = findRoom(); } else openPause();
  get(shotFrom === 'result' ? 'openFilm' : 'openFinder').focus();
}

function openTab(tab: HTMLElement): void {
  for (const each of tabs) {
    each.ariaSelected = String(each === tab);
    each.tabIndex = each === tab ? 0 : -1;
    get(each.getAttribute('aria-controls')!).classList.toggle('open', each === tab);
  }
  tab.parentElement!.style.setProperty('--tab', String(tabs.indexOf(tab)));
}

/** 탭을 고르고 있을 때만 옆 탭으로 넘어가요. */
function turnTab(step: 1 | -1): boolean {
  const at = tabs.indexOf(document.activeElement as HTMLElement);
  if (at < 0) return false;
  const shown = tabs.filter((tab) => tab.getClientRects().length), tab = shown[(shown.indexOf(tabs[at]) + step + shown.length) % shown.length];
  sound?.cue('tab');
  openTab(tab);
  tab.focus({ focusVisible: true } as FocusOptions);
  return true;
}

async function startRecording(): Promise<void> {
  if (!Recorder.type) return toast('이 브라우저에서는 녹화할 수 없어요');
  // 소리가 열리는 동안 한 번 더 눌러도 두 번 녹화하지 않아요.
  const button = get<HTMLButtonElement>('record');
  if (button.disabled) return;
  button.disabled = true;
  await startAudio();
  button.disabled = false;
  recorder.start(sound!.tap(), () => void stopRecording());
  paintRecording();
}

async function stopRecording(): Promise<void> {
  const saved = recorder.stop();
  paintRecording();
  const file = await saved;
  download(file);
  toast(`영상을 저장했어요: ${file.name}`);
}

function download(file: File): void {
  const url = URL.createObjectURL(file);
  Object.assign(document.createElement('a'), { href: url, download: file.name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** 막 찍은 사진 */
let photo: File | null = null;

/** 찍은 사진을 저장하기 전에 보여 줘요. */
async function showPhoto(shot: HTMLCanvasElement, title: string, alt: string): Promise<void> {
  const from = screen;
  sound?.cue('photo');
  const blob = await new Promise<Blob | null>((done) => shot.toBlob(done, 'image/jpeg', 0.92));
  // 그새 다시 달리기 시작했으면 띄우지 않아요.
  if (screen !== from) return;
  if (!blob) return toast('사진을 만들지 못했어요');
  photo = new File([blob], `cold-start-${code}-${new Date().toLocaleString('sv').replace(/\D/g, '').slice(2)}.jpg`, { type: 'image/jpeg' });
  const picture = album.querySelector('img')!;
  URL.revokeObjectURL(picture.src);
  picture.src = URL.createObjectURL(photo);
  picture.alt = alt;
  album.ariaLabel = title;
  album.style.setProperty('--shape', String(shot.width / shot.height));
  album.showModal();
}

/** 완주한 차를 정상석 옆에 세우고 찍어 보여 줘요. 친구와 달렸으면 모두의 차가 함께 서요. */
function openPhoto(): void {
  const { drivers, you } = screen === 'party' ? lobby.lineup : { drivers: [{ id: 0, name: '', time: drive.time }] as readonly Driver[], you: 0 };
  // 세로로 든 휴대폰에서는 사진도 세로예요.
  const isTall = innerHeight > innerWidth;
  const shot = drivers.length > 1 ? world.takePhoto(1600, 1000, drivers.map(({ id }) => id), you) : world.takePhoto(isTall ? 1200 : 1600, isTall ? 1500 : 1000);
  if (!shot) return toast('사진을 만들지 못했어요');
  signPhoto(shot, { code, day: new Date(), drivers });
  void showPhoto(shot, '기념사진', drivers.length > 1 ? '정상석 양옆에 나란히 세운 차들' : '정상석 옆에 세운 내 차');
}

/** 휴대폰에서는 사진첩에 넣거나 친구에게 보낼 앱을 고르는 창이 떠요. */
async function keepPhoto(): Promise<void> {
  if (!photo) return;
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [photo] })) {
    try { return await navigator.share({ files: [photo] }); } catch (error) {
      if ((error as Error).name === 'AbortError') return;
    }
  }
  download(photo);
  sound?.cue('save');
  toast('사진을 저장했어요');
}

function paintRecording(): void {
  get('recording').hidden = !recorder.isOn;
  get('record').textContent = recorder.isOn ? '녹화 종료' : '녹화 시작';
}

const toggleRecording = () => recorder.isOn ? stopRecording() : startRecording();

/** F로 나온 것과 Esc로 나온 것을 가려요. 전체 화면에서 Esc는 브라우저가 먼저 써서 게임에 오지 않아요. */
let isLeavingFull = false;
async function toggleFull(): Promise<void> {
  isLeavingFull = Boolean(document.fullscreenElement);
  try {
    if (isLeavingFull) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
  } catch (error) {
    console.error('전체 화면을 바꾸지 못했어요', error);
    toast('이 브라우저에서는 전체 화면을 쓸 수 없어요');
  }
}

async function openSongs(files: Iterable<File>): Promise<void> {
  await startAudio();
  music.open(files, sound!);
}

/** 화면이 안 보이거나 키가 듣지 않게 되면 차가 혼자 달리지 않게 멈춰요. */
function interrupt(): void {
  if (screen === 'driving' && (drive.started || drive.wait > 0) && !lobby.isRacing) openPause();
}

/** 결과 창이 뜨기 전에 다시 시작하거나 닫아도 남도록, 끝난 순간 저장해요. */
function saveOutcome(): void {
  const { mode } = drive;
  isBest = false;
  saveSlide(course.code, drive.longestSlide);
  if (mode === 'free') return;
  const isCounted = mode === 'endless' || drive.outcome?.kind === 'finish';
  isBest = isCounted && drive.isRanked && saveResult(course.code, mode, drive.splits, drive.distance, drive.trace);
  if (!isCounted) saveReach(course.code, drive.distance);
}

/** 사고가 난 굽이 */
function failedCorner(): Corner | null {
  const { entry, outcome, spot } = drive;
  return entry && outcome?.kind === 'crash' && outcome.cause !== 'storm' && isCornerOf(entry, spot.s) ? entry.corner : null;
}

/** 굽이에 너무 빨리 들어가 난 사고면, 다음 판에 무엇을 바꿀지 알 수 있게 속도로 알려요. */
function paintWhy(): void {
  const { entry } = drive, box = get('resultWhy');
  const isWhy = entry !== null && failedCorner() !== null && wasTooFast(entry, drive.spot.s);
  box.hidden = !isWhy;
  if (!isWhy) return;
  const told = [`${callCorner(entry.corner)}에 ${Math.round(entry.speed * 3.6)} km/h로 진입했어요.`, `권장 속도는 ${paceOf(entry.corner)} km/h예요.`];
  box.replaceChildren(...told.flatMap((text) => [Object.assign(document.createElement('span'), { textContent: text }), ' ']));
}

/** 순위표에 보일 줄의 수. 내 둘레만 보여도 누구를 따라잡을지 알 수 있어요. */
const LINES = 5;
/** 먼저 달린 선수들 사이에서 몇 위인지. 줄은 아래에서부터 하나씩 떠서 내 자리에 닿아요. */
function paintBoard(rows: readonly Row[]): void {
  const mine = rows.find((row) => row.isMe)!;
  const lines = trimRows(rows, LINES);
  get('board').replaceChildren(...lines.map((row, i) => {
    const line = document.createElement('li'), gap = row.time - rows[0].time;
    line.classList.toggle('me', row.isMe);
    line.append(...[String(row.place), `#${row.number}`, row.name, row.place === 1 ? formatTime(row.time) : `+${gap.toFixed(2)}`].map((text) => Object.assign(document.createElement('span'), { textContent: text })));
    line.style.setProperty('--turn', String(lines.length - 1 - i));
    return line;
  }));
  // 내 줄이 자리를 잡는 때에 맞춰요(style.css의 #board li). 최고 기록이면 그 소리가 대신 나요.
  if (!isBest) sound?.cue(mine.place <= PODIUM ? 'podium' : 'move', { after: 0.5 + 0.065 * (lines.length - 1 - lines.indexOf(mine)) });
}
const PODIUM = 3;

/** 내 최고 기록이나 목표보다 어느 굽이에서 벌고 잃었는지. 사고 난 까닭을 말했으면 멈춘 자리만 보여 줘요. */
function paintBends(): void {
  const isStopped = drive.mode === 'sprint' && drive.outcome?.kind === 'crash', isWhy = !get('resultWhy').hidden;
  const box = get('bends'), bends = isWhy ? [] : compareBends(course.road, drive.trace, target?.trace ?? []), order = [...bends].sort((a, b) => a.gap - b.gap);
  const finest = order.find((b) => b.gap < -0.1), worst = order.findLast((b) => b.gap > 0.1);
  const isCompared = Boolean(finest || worst);
  box.hidden = !isStopped && !isCompared;
  if (box.hidden) return;
  box.querySelector('small')!.textContent = !isCompared ? '' : target!.name === '기록' ? '내 최고 기록 대비' : `${nameTarget(target!)} 대비`;
  box.querySelector('svg')!.innerHTML = drawMap(course.road, { distance: Math.max(0, drive.spot.s), bends, worst, finest, isStopped });
  const tell = (name: string, title: string, bend?: Bend) => {
    if (!bend) return [];
    const item = document.createElement('p');
    item.className = name;
    item.append(Object.assign(document.createElement('small'), { innerHTML: `<span>시간을 </span>${title}` }), `${callCorner(bend.note)} ${bend.gap < 0 ? '−' : '+'}${Math.abs(bend.gap).toFixed(2)}초`);
    return [item];
  };
  box.querySelector('figcaption')!.replaceChildren(...tell('lost', '가장 잃은 곳', worst), ...tell('won', '가장 번 곳', finest));
}

function paintMore(rows: [string, string][]): void {
  get('resultMore').replaceChildren(...rows.map(([name, value]) => {
    const row = document.createElement('div');
    row.append(Object.assign(document.createElement('dt'), { textContent: name }), Object.assign(document.createElement('dd'), { textContent: value }));
    return row;
  }));
}

/** 눈보라에 덮인 것을 뺀, 이어서 난 사고의 수. 완주하면 다시 0부터 세고, 이만큼 이어지면 결과 창에서 운전 보조를 권해요. */
let spills = 0;
const STRUGGLE = 2;

/** 결과의 수치 뒤, 단추 가까이에서 운전 보조를 권해요. 누르면 그 자리가 고른 값으로 바뀌어요. */
function offerAssist(): void {
  const { outcome } = drive;
  if (spills < STRUGGLE || settings.assist !== 'normal' || best.sprint || outcome?.kind !== 'crash' || outcome.cause === 'storm') return;
  const row = document.createElement('div'), value = document.createElement('dd'), raise = document.createElement('button');
  raise.textContent = '높이기';
  raise.setAttribute('aria-label', '운전 보조 높이기');
  raise.onclick = () => {
    settings.assist = 'high';
    saveSettings(settings);
    applySettings();
    value.textContent = '높음';
    get('result').querySelector<HTMLElement>('.go')!.focus();
  };
  value.append(raise);
  row.append(Object.assign(document.createElement('dt'), { textContent: '운전 보조' }), value);
  get('resultMore').append(row);
}

function paintButtons(again: string, repeat: string): void {
  get('again').querySelector('span')!.textContent = again;
  get('practise').textContent = repeat;
  get('practise').hidden = !repeat;
  // 아직 완주한 적 없는 길에서는 정상까지 가 보는 것이 먼저라, 이어 달리기를 앞에 크게 놓아요.
  const { mode, outcome } = drive.practice ? crashed! : drive;
  const canCarryOn = mode === 'sprint' && outcome?.kind === 'crash', carry = get('carryOn'), first = canCarryOn && !best.sprint ? carry : get('again');
  // 연습은 잘 마쳤는데 벌점이 붙는 것으로 읽혀서, 부딪힌 경기로 돌아가는 단추라고 적어요.
  carry.innerHTML = `${drive.practice ? '경기로 돌아가기' : '이어서 달리기'}<span> · </span><span>벌점\u00a0${PENALTY}초</span>`;
  carry.hidden = !canCarryOn;
  for (const button of [carry, get('again')]) button.classList.toggle('go', button === first);
  first.parentElement!.prepend(first);
}

function finishPractice(corner: Corner): void {
  get('resultTitle').textContent = `${callCorner(corner)} 통과`;
  get('resultMain').replaceChildren(String(Math.round(drive.entry!.speed * 3.6)), Object.assign(document.createElement('small'), { textContent: 'km/h로 진입' }));
  const longest = Math.round(drive.longestSlide);
  paintMore([['권장 속도', `${paceOf(corner)} km/h`], ...(longest > 10 ? [['가장 긴 드리프트', `${longest}\u00a0m`] as [string, string]] : [])]);
  for (const id of ['resultWhy', 'board', 'bends', 'send', 'photo']) get(id).hidden = true;
  paintButtons('처음부터', '다시 연습');
  showResult();
}

function finish(): void {
  const { outcome } = drive;
  if (!outcome) return;
  // 달리는 동안 띄운 말이 남아 있으면 결과의 단추를 덮어요.
  get('toast').hidePopover();
  if (drive.practice) return finishPractice(drive.practice);
  warnUnsaved();
  const isFinish = outcome.kind === 'finish', { isRanked } = drive;
  const before = best;
  const record = before.sprint?.at(-1) ?? Infinity;
  const isFriend = isFinish && target?.name === '친구', isWin = isFriend && gapTo(target!, drive.time) <= 0;
  const rows = isFinish ? rankIn(buildField(goals, course.code), drive.time) : [], place = rows.find((row) => row.isMe)?.place;
  get('resultTitle').textContent = outcome.kind === 'finish' ? (isWin ? '친구 기록을 이겼어요' : place === 1 ? '스테이지 우승' : `${place}위로 결승 통과`) : CAUSE[outcome.cause];
  // 단위를 작게 써야 10 km를 넘어도 좁은 화면에서 한 줄에 들어가요.
  const [ran, unit] = formatDistance(drive.distance).split('\u00a0');
  get('resultMain').textContent = isFinish ? formatTime(drive.time) : ran;
  if (!isFinish) get('resultMain').append(Object.assign(document.createElement('small'), { textContent: `${unit} 주행` }));
  // 완주하면 목표와 견준 것이 먼저라, 견줄 데 없는 최고 속도는 빼요. 차가 망가졌으면 그 자리에 대신 적어요. 줄이 늘면 눕힌 휴대폰에서 단추가 잘려요.
  const more: [string, string][] = isFinish ? [] : [drive.fitness ? ['차 파손', describeDamage(drive.damage)] : ['최고 속도', `${Math.round(drive.topSpeed * 3.6)} km/h`]];
  const longest = Math.round(drive.longestSlide), slideRecord = Math.round(before.slide);
  if (longest > 10) more.push(['가장 긴 드리프트', `${longest}\u00a0m${longest > slideRecord ? (slideRecord ? ', 새 기록' : '') : longest === slideRecord ? ', 최고 기록과 같음' : `, 최고 ${slideRecord}\u00a0m`}`]);
  if (drive.mode === 'endless') more.unshift(describeReach(drive.distance, before.endless));
  // 친구를 이긴 판은 내 기록도 당연히 넘은 것이라 두 번 말하지 않아요.
  else if (before.sprint && drive.splits.length && !isWin) {
    const at = drive.splits.length - 1, { side, number } = describeGap(drive.splits[at] - before.sprint[at], '기록');
    more.unshift([`${isFinish ? '' : `${((at + 1) * SPLIT) / 1000} km까지 `}이전 기록 대비`, side ? `${number.slice(1)}초 ${side < 0 ? '빠름' : '느림'}` : '같음']);
  }
  if (isFinish && drive.rescues) more.unshift([`사고 ${drive.rescues}번`, isRanked ? `벌점 ${drive.fined}초` : '기록에 남지 않음']);
  if (isFinish) {
    const time = isRanked ? Math.min(record, drive.time) : record, goal = findGoal(goals, time);
    if (goal && time < Infinity && (!isFriend || isWin)) more.unshift([`다음 목표 ${formatGoal(goal)}`, `${gapTo(goal, time).toFixed(2)}초 남음`]);
    if (isFriend) {
      const { side, number } = describeGap(gapTo(target!, drive.time), '친구');
      more.unshift([`친구 기록 ${formatTime(target!.time)} 대비`, side ? `${number.slice(1)}초 ${side < 0 ? '빠름' : '느림'}` : '같음']);
    }
  } else if (drive.mode === 'sprint' && !before.sprint) {
    more.unshift(['정상까지', `${formatDistance(SPRINT - drive.distance)} 남음`]);
    const farthest = describeFarthest(drive.distance, before.reach);
    if (farthest) more.unshift(farthest);
  }
  paintMore(more);
  get('board').hidden = !isFinish;
  if (isFinish) paintBoard(rows);
  paintWhy();
  spills = isFinish ? 0 : spills + Number(outcome.cause !== 'storm');
  offerAssist();
  paintBends();
  paintButtons('다시 달리기', failedCorner() ? '이 코너 연습' : '');
  get('send').hidden = !isFinish || !loadBest(code).sprint;
  // 산마루 휴게소가 들어설 자리가 없는 길도 있어요.
  get('photo').hidden = !isFinish || !course.road.yard;
  const from = findScore(isFinish ? formatTime(drive.time) : formatDistance(drive.distance));
  showResult();
  if (isBest) sound?.cue('best', { after: 0.5 });
  if (from) land(from, get('resultMain'));
}

/** 내려받은 파일로 열었으면 주소가 이 컴퓨터의 폴더(사용자 이름까지)라서 남에게 보내지 않고 길 번호만 보내요. */
const isFile = location.protocol === 'file:';

async function copyLink(time?: number): Promise<void> {
  const tail = buildLink({ code, time });
  try {
    await navigator.clipboard.writeText(isFile ? `Cold Start 게임 주소 끝에 붙이면 같은 길이 열려요: ${tail}` : location.href.split('#')[0] + tail);
    toast(time !== undefined ? '기록 링크를 복사했어요' : isFile ? '길 번호를 복사했어요' : '링크를 복사했어요');
  } catch { toast(`복사하지 못했어요. 길 번호: ${tail.slice(1)}`); }
}

/** 이 길의 최고 기록을 링크에 담아 보내요. 휴대폰에서는 보낼 앱을 고르는 창이 떠요. */
async function sendRecord(): Promise<void> {
  const time = loadBest(code).sprint!.at(-1)!;
  if (!navigator.share || isFile || !matchMedia('(pointer: coarse)').matches) return copyLink(time);
  try {
    await navigator.share({ text: `Cold Start ${code}번 길 ${formatTime(time)} 완주`, url: location.href.split('#')[0] + buildLink({ code, time }) });
  } catch (error) {
    // 창을 그냥 닫은 것은 고장이 아니에요.
    if ((error as Error).name !== 'AbortError') await copyLink(time);
  }
}

let toastTimer: ReturnType<typeof setTimeout> | undefined;
function toast(text: string): void {
  const box = get('toast');
  // 떠 있던 말이 있으면 그 자리에서 스며 바뀌어요.
  if (box.matches(':popover-open') && box.textContent !== text) move(box, { opacity: 0.2 }, 350);
  box.textContent = text;
  // 나중에 연 것이 위로 와요. 멈춤 창이 떠 있어도 가려지지 않게 다시 열어요.
  box.hidePopover();
  box.showPopover();
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => box.hidePopover(), 2600);
}

/** "무한 주행"을 오래 달린 판은 옆 키를 잘못 눌러 잃지 않게 한 번 더 물어요. */
let askedAt = -Infinity;
function canRestart(): boolean {
  // 다 닿고 방으로 돌아가기 전에 눌러도 방을 두고 혼자 달리지 않아요.
  if (lobby.isIn) return false;
  if (screen !== 'driving' || drive.mode !== 'endless' || drive.outcome || drive.distance < 500) return true;
  const now = performance.now();
  if (now - askedAt < 2600) return true;
  askedAt = now;
  toast('한 번 더 누르면 다시 시작해요');
  return false;
}

/** 지금 화면에서 고를 수 있는 것들 */
function choices(): (HTMLButtonElement | HTMLInputElement)[] {
  const box = pauseBox.open ? pauseBox : album.open ? album : screen === 'menu' || screen === 'result' || screen === 'party' || screen === 'finder' ? get(screen) : null;
  return box ? [...box.querySelectorAll<HTMLButtonElement | HTMLInputElement>('button, input')].filter((c) => !c.disabled && !(c.type === 'radio' && !(c as HTMLInputElement).checked) && c.tabIndex >= 0 && c.checkVisibility({ visibilityProperty: true })) : [];
}

function onTileKey(e: KeyboardEvent): void {
  if (e.altKey || e.ctrlKey || e.metaKey || e.repeat) return;
  if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') turnTile(e.key === 'ArrowRight' ? 1 : -1);
}

function turnTile(step: 1 | -1): boolean {
  if (screen !== 'menu' || pauseBox.open) return false;
  const chosen = document.activeElement;
  if (chosen !== document.body && !chosen?.matches('.way')) return false;
  const tiles = choices().filter((c) => c.matches('.way'));
  return moveFocus(step, tiles, chosen === document.body ? document.querySelector('.way:hover') ?? tiles[0] : chosen);
}

function moveFocus(step: 1 | -1, list = choices(), chosen = document.activeElement): boolean {
  if (!list.length) return false;
  sound?.cue('move');
  const at = list.findIndex((c) => c === chosen);
  list[at < 0 ? (step > 0 ? 0 : list.length - 1) : (at + step + list.length) % list.length].focus({ focusVisible: true } as FocusOptions);
  return true;
}

/** 게임패드로 탭·막대·둘 가운데 하나를 한 칸 바꿔요. */
function adjust(step: 1 | -1): boolean {
  if (turnTab(step) || turnDay(step) || turnTile(step)) return true;
  const chosen = document.activeElement;
  if (!(chosen instanceof HTMLInputElement)) return false;
  if (chosen.type === 'radio') {
    const pair = [...form.querySelectorAll<HTMLInputElement>(`[name=${chosen.name}]`)], next = pair[(pair.indexOf(chosen) + step + pair.length) % pair.length];
    next.click();
    next.focus({ focusVisible: true } as FocusOptions);
    return true;
  }
  if (chosen.type !== 'range') return false;
  if (step > 0) chosen.stepUp(); else chosen.stepDown();
  for (const type of ['input', 'change']) chosen.dispatchEvent(new Event(type, { bubbles: true }));
  return true;
}

/** 마지막으로 쓴 것이 게임패드인지 */
const isPad = () => document.documentElement.classList.contains('pad');

let loud = settings.volume || 0.8;
function act(action: Action): boolean {
  if (action === 'pause') {
    if (pauseBox.open) closePause();
    else if (screen === 'driving') { sound?.cue('pause'); openPause(); }
    else if (screen === 'finder' && !album.open) get('closeFinder').click();
    else return false;
  } else if (action === 'previous' || action === 'next') {
    // 사진을 찍는 동안 ↑↓는 카메라를 올리고 내려요.
    if (screen === 'finder' && !album.open && !isPad()) return false;
    return moveFocus(action === 'next' ? 1 : -1);
  } else if (action === 'less' || action === 'more') {
    return adjust(action === 'more' ? 1 : -1);
  } else if (action === 'back') {
    if (album.open) get('closePhoto').click();
    else if (pauseBox.open) closePause();
    else if (screen === 'result') get('leave').click();
    else if (screen === 'party') get('leaveRoom').click();
    else if (screen === 'finder') get('closeFinder').click();
    else return false;
  } else if (action === 'restart' && (screen === 'driving' || screen === 'result')) {
    if (canRestart()) restart();
  } else if (action === 'confirm') {
    const chosen = choices().find((c) => c === document.activeElement);
    // 고른 칸에 서 있으니, 누르면 나머지 하나로 바꿔요.
    if (chosen?.type === 'radio') adjust(1);
    else if (chosen?.type === 'text') chosen.form!.requestSubmit();
    else if (chosen) chosen.click();
    else if (pauseBox.open) closePause();
    else if (screen === 'driving' && world.isOpening) skipOpening();
    else if (screen === 'menu') start('sprint');
    else if (screen === 'result') get('result').querySelector<HTMLElement>('.go')!.click();
    else if (screen === 'party') choices().find((c) => c.classList.contains('go'))?.click();
    else if (screen === 'finder') get('shoot').click();
    else return false;
  } else if (action === 'view' && screen === 'driving') {
    settings.view = ({ cabin: 'hood', hood: 'chase', chase: 'cabin' } as const)[settings.view];
    saveSettings(settings);
    applySettings();
  } else if (action === 'mute') {
    if (settings.volume) { loud = settings.volume; settings.volume = 0; } else settings.volume = loud;
    saveSettings(settings);
    applySettings();
    toast(settings.volume ? '소리를 켰어요' : '소리를 껐어요');
  } else if (action === 'lens') {
    settings.hasLens = !settings.hasLens;
    saveSettings(settings);
    applySettings();
    toast(settings.hasLens ? '렌즈 효과를 켰어요' : '렌즈 효과를 껐어요');
  } else if (action === 'hud' && screen === 'driving') {
    if (document.documentElement.classList.toggle('bare')) toast('화면 표시를 숨겼어요. H를 누르면 다시 보여요');
  } else if (action === 'wiper' && screen === 'driving') {
    world.hasWipers = !world.hasWipers;
    toast(world.hasWipers ? '와이퍼를 켰어요' : '와이퍼를 껐어요');
  } else if (action === 'full') void toggleFull();
  else if (action === 'record' && screen !== 'menu') void toggleRecording();
  else if (action === 'play') { if (music.isEmpty) get('songs').click(); else music.toggle(); }
  else if ((action === 'nextSong' || action === 'previousSong') && !music.isEmpty) music.skip(action === 'nextSong' ? 1 : -1);
  else return false;
  return true;
}

/** 누른 것이 낼 소리. 코드가 때를 맞춰 직접 내는 것은 data-cue를 비워 두고, 적지 않은 단추는 모두 같은 소리를 내요. */
function cueOf(pressed: HTMLElement): Cue | null {
  if (pressed instanceof HTMLInputElement) return pressed.type === 'checkbox' ? (pressed.checked ? 'on' : 'off') : pressed.type === 'radio' ? 'tab' : null;
  const name = pressed.dataset.cue ?? 'press';
  return name in CUES ? name as Cue : null;
}

function bind(): void {
  addEventListener('keydown', onTileKey);
  input.onAction = act;
  // 타는 동안의 기다림(style.css의 --wait)은 처음 뜨는 표시에만 필요해요. 남아 있으면 급한 말까지 늦어져요.
  get('hud').addEventListener('animationend', (e) => { if (e.animationName === 'settle') document.documentElement.classList.remove('boarding'); });
  // 메뉴에서도 처음 누르는 때부터 바깥 소리가 들려요. 브라우저는 그 전에는 소리를 못 내게 해요.
  for (const type of ['click', 'keydown']) addEventListener(type, () => void startAudio(), { once: true });
  addEventListener('click', (e) => { const pressed = (e.target as Element).closest<HTMLElement>('button, input'), cue = pressed && cueOf(pressed); if (cue) sound?.cue(cue); });
  form.addEventListener('input', (e) => { if ((e.target as HTMLInputElement).type === 'range') sound?.cue('slide'); });
  hud.onNews = (news) => sound?.cue(news);
  // 마우스를 움직이면 키로 고르던 타일을 놓아요. 안 그러면 마우스가 가리키는 것과 밝은 것이 서로 달라요.
  get('menu').addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse' && (e.movementX || e.movementY)) document.querySelector<HTMLElement>('.way:focus-visible')?.blur(); });
  world.glance = input.glance;
  get('stage').addEventListener('pointerdown', () => { if (world.isOpening) skipOpening(); });
  for (const way of document.querySelectorAll<HTMLElement>('.way[data-mode]')) way.onclick = () => start(way.dataset.mode as Mode);
  get('openParty').hidden = !lobby.canPlay;
  get('openParty').onclick = () => openParty(null);
  bindTaps(get('party'), () => resultAt);
  get('today').onclick = () => setCode(dayCode(new Date()));
  get('another').onclick = () => setCode(1000 + Math.floor(Math.random() * 8999));
  if (isFile) get('share').lastChild!.textContent = '길 번호 복사';
  get('share').onclick = () => void copyLink();
  get('send').onclick = () => void sendRecord();
  get('photo').onclick = get('partyPhoto').onclick = openPhoto;
  get('openFinder').onclick = get('openFilm').onclick = openFinder;
  get('closeFinder').onclick = closeFinder;
  get('shoot').onclick = () => void showPhoto(world.snap(settings.quality === 'high' ? 2560 : 1600), '사진', '멈춰 세운 내 차');
  get('keepPhoto').onclick = () => void keepPhoto();
  get('closePhoto').onclick = () => album.close();
  get('openSettings').onclick = openPause;
  const pause = () => { sound?.cue('pause'); openPause(); };
  get('pauseButton').onclick = pause;
  // 가속을 누른 채 다른 손가락으로 누르면 브라우저가 클릭을 안 보내요.
  get('pauseButton').onpointerup = (e) => { if (!e.isPrimary) pause(); };
  bindTaps(get('result'), () => resultAt);
  bindTaps(pauseBox, () => -Infinity);
  get('resume').onclick = get('closeSettings').onclick = closePause;
  // 뒤로 가기처럼 브라우저가 닫은 경우. 늦게 오는 신호라 그새 다시 열렸으면 두어요.
  pauseBox.onclose = () => { if (!pauseBox.open) closePause(); };
  get('restart').onclick = get('again').onclick = restart;
  get('practise').onclick = practise;
  get('carryOn').onclick = carryOn;
  get('quit').onclick = () => { if (lobby.isIn) lobby.leave(); else openMenu(); };
  get('leave').onclick = openMenu;

  get('record').hidden = !Recorder.type;
  get('record').onclick = () => void toggleRecording();
  get('full').hidden = !document.fullscreenEnabled;
  // 아이폰에는 전체 화면 단추가 없고, 홈 화면에 추가한 것만 전체 화면으로 열려요.
  get('homeNote').hidden = document.fullscreenEnabled || matchMedia('(display-mode: standalone)').matches;
  get('full').onclick = () => void toggleFull();
  document.addEventListener('fullscreenchange', () => {
    get('full').textContent = document.fullscreenElement ? '전체 화면 종료' : '전체 화면';
    if (!document.fullscreenElement && !isLeavingFull) interrupt();
  });
  const songs = get<HTMLInputElement>('songs');
  get('pickSongs').onclick = () => songs.click();
  songs.onchange = () => { if (songs.files?.length) void openSongs(songs.files); };
  get('play').onclick = () => music.toggle();
  get('nextSong').onclick = () => music.skip(1);
  music.onReject = (title) => toast(`이 브라우저에서 재생할 수 없는 파일이에요: ${title}`);
  music.onChange = (title) => {
    if (title) get('song').textContent = title;
    else if (music.isEmpty) get('song').textContent = '내 음악';
    get('play').textContent = title ? '일시정지' : '재생';
    for (const id of ['play', 'nextSong']) get(id).hidden = music.isEmpty;
    world.setSong(title);
    isStale = true;
  };

  form.oninput = (e) => {
    if (e.target === songs) return;
    const quality = field('quality').value as typeof settings.quality;
    const isNewQuality = quality !== settings.quality;
    Object.assign(settings, {
      quality, view: field('view').value, light: Number(field('light').value), sight: Number(field('sight').value), touch: Number(field('touch').value),
      volume: Number(field('volume').value), engine: Number(field('engine').value), road: Number(field('road').value), music: Number(field('music').value),
      hasCalls: field('hasCalls').checked,
      hasAutoGas: field('hasAutoGas').checked,
      assist: field('assist').value,
      damage: field('damage').value,
      hasShake: field('hasShake').checked,
      hasLens: field('hasLens').checked,
    });
    saveSettings(settings);
    applySettings();
    if (isNewQuality) toast('화질은 새로고침하면 적용돼요');
  };
  // 손가락으로 끄는 동안에는 :active가 안 붙어서, 값이 바뀌기 시작해서 손을 뗄 때까지를 직접 알려 줘요.
  for (const slider of form.querySelectorAll<HTMLInputElement>('.look input')) {
    const look = (isMoving: boolean) => { slider.classList.toggle('moving', isMoving); pauseBox.classList.toggle('looking', isMoving); };
    slider.addEventListener('input', () => look(true));
    for (const type of ['change', 'pointerup', 'pointercancel']) slider.addEventListener(type, () => look(false));
  }
  form.onsubmit = (e) => e.preventDefault();
  for (const button of form.querySelectorAll<HTMLElement>('[data-bind]')) {
    button.onclick = () => askKey(button);
    button.onblur = () => { if (button.classList.contains('waiting')) input.catchKey(null); };
  }
  get('resetKeys').onclick = () => setKeys(KEYS);
  for (const tab of tabs) {
    tab.onclick = () => openTab(tab);
    tab.onkeydown = (e) => { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') turnTab(e.key === 'ArrowRight' ? 1 : -1); };
  }

  new ResizeObserver(() => { isResized = true; }).observe(get('stage'));
  addEventListener('hashchange', openLink);
  // 출발하기 전에 떠났다 오면 소리를 깨우지 않아요.
  let hadSound = false;
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { interrupt(); hadSound = audio !== null && audio.state !== 'suspended'; void audio?.suspend(); }
    else if (hadSound) void audio?.resume();
  });
  addEventListener('blur', interrupt);
  addEventListener('gamepaddisconnected', () => {
    if (screen !== 'driving' || !document.documentElement.classList.contains('pad')) return;
    interrupt();
    get('pauseTitle').textContent = '게임패드 연결이 끊겼어요';
  });
  // 그래픽 장치가 끊기면(잠자기, 드라이버 재시작) 검은 화면이 돼요. 되살아나면 three.js가 다시 채우니, 겹치던 사진까지 처음부터 다시 그려요.
  get('stage').addEventListener('webglcontextlost', () => {
    interrupt();
    toast('화면이 잠깐 멈췄어요. 검은 화면이 계속되면 새로고침해 주세요');
  });
  get('stage').addEventListener('webglcontextrestored', () => { isResized = true; });
  addEventListener('pagehide', keepDistance);
  // 녹화하던 영상은 저장하기 전까지 이 창에만 있어요.
  addEventListener('beforeunload', (e) => { if (recorder.isOn) e.preventDefault(); });
}

/** 마지막으로 소리 낸 출발까지의 초 */
let countdown = 0;
const NUMBERS = ['출발', '하나', '둘', '셋', '넷', '다섯'];
/** 출발 신호를 셀 때마다 코드라이버가 말하고 불이 하나씩 켜져요. */
function countDown(wait: number): void {
  const left = Math.ceil(wait);
  if (left === countdown) return;
  if (left < countdown && left <= COUNT) { ring(left); voice.say(NUMBERS[left]); }
  countdown = left;
}

/** 출발선의 시계가 1초마다 짧게, 출발할 때 길게 울려요. 말로도 세는 동안에는 말이 묻히지 않게 낮춰요. */
const ring = (left: number) => sound?.cue(left ? 'count' : 'go', { power: settings.hasCalls && voice.isAvailable ? 0.7 : 1 });

/** 중계 화면을 건너뛰고 바로 운전석에 앉아요. */
function skipOpening(): void {
  world.skipOpening();
  sound?.cut();
  board();
  drive.hold((settings.view === 'chase' ? 0 : BOARD) + COUNT);
}

/** 주소가 가리키는 길이나 방을 열어요. */
function openLink(): void {
  const room = lobby.canPlay ? parseRoomLink(location.hash) : null;
  const link = readLink();
  ({ code, time: friendTime } = link);
  lobby.quit();
  openMenu();
  if (link.isOld) toast('예전 차로 세운 기록이라 길만 열었어요');
  if (room) openParty(room);
}

/** 화면이 멈춰 있는지. 같이 달리는 판은 혼자 멈출 수 없어요. */
const isHeld = () => screen === 'finder' || screen === 'paused' && !lobby.isRacing;

function advance(dt: number): void {
  const controls = input.read();
  if (lobby.isRacing) {
    const wait = Math.ceil(-lobby.clock);
    if (wait !== countdown) { countdown = wait; if (wait >= 0 && wait < 4) ring(wait); }
    advanceRace(screen === 'driving' ? controls : COAST, dt);
    hud.update(drive, best, undefined, undefined, dt, { ...lobby.stand(drive), friends: lobby.friends, clock: lobby.clock });
  } else if (screen === 'driving') {
    if (world.isOpening && (controls.throttle > 0.5 || controls.brake > 0.5)) skipOpening();
    countDown(drive.wait);
    drive.step(settings.hasAutoGas ? holdGas(controls, drive.started) : controls, dt);
    tape.record(drive, dt);
    for (const impact of drive.impacts) { world.hit(impact); sound?.hit(impact, drive.car); }
    if (!drive.outcome) {
      const line = drive.started ? caller.next(drive.road, drive.spot.s, drive.speed, drive.end) : null;
      if (line) voice.say(line);
      const warning = drive.mode === 'endless' ? caller.warn(drive.lead) : null;
      if (warning) voice.say(warning);
    } else {
      // 부딪힌 순간이나 정상 휴게소에 닿은 것을 잠깐 보여 주고 결과를 띄워요.
      const isArrival = drive.outcome.kind === 'finish' && !drive.practice;
      if (resultDelay === 0) { voice.stop(); saveOutcome(); if (isArrival) sound?.cue('finish'); }
      resultDelay += dt;
      if (resultDelay > (isArrival ? 2.6 : drive.outcome.kind === 'crash' ? 0.9 : 1.3)) {
        if (drive.practice && drive.outcome.kind === 'crash') practiseAgain();
        else if (drive.mode === 'free' && !drive.practice) recover();
        else if (lobby.isIn) showParty();
        else finish();
      }
    }
    hud.update(drive, best, target, nextGoal(), dt, null, goals[GUIDE].trace);
  } else drive.step(COAST, dt);
}

/** 멈춤을 푼 뒤 시간이 제 빠르기로 돌아오는 데 걸리는 시간(ms) */
const RESUME = 600;
/** 출발선의 자막이 걷히는 시간(초). 화면이 바뀌기 전에 먼저 비켜요. */
const CAPTION = 0.4;

function frame(dt: number): void {
  input.pollPad();
  // 크기를 바꾸면 캔버스가 지워지니 그리기 바로 전에 해요.
  if (isResized) { isResized = false; isStale = true; world.resize(); if (screen === 'result' || screen === 'menu' || screen === 'party') world.room = findRoom(); }
  // 멈췄던 데서 툭 튀어 나가지 않게, 시간이 서서히 다시 흘러요. 친구와 달리는 시계는 늦추지 않아요.
  if (screen === 'driving' && !lobby.isRacing) dt *= clamp((performance.now() - resumedAt) / RESUME, 0.05, 1);
  if (!isHeld()) advance(dt);
  // 중계 화면을 보다가 메뉴나 방으로 가도 자막이 걷히고 달리는 표시가 돌아와요.
  get('slate').hidden = !world.isOpening || world.openingLeft < CAPTION;
  document.documentElement.classList.toggle('opening', world.isOpening);
  // "무한 주행"에 손을 올리면 쫓아올 눈보라가 메뉴에도 몰아쳐요.
  world.bluster = screen === 'menu' && !isStill() && document.querySelector('.way[data-mode=endless]:focus-visible, .tiles:not(:has(:focus-visible)) .way[data-mode=endless]:hover') ? STORM : 0;
  input.rumble(settings.hasShake && screen === 'driving' ? rumble.update(drive, dt) : STILL, performance.now());
  // 장치가 멈춰 있으면 소리의 시계도 멈춰서, 바꾸라는 말이 한때에 쌓이기만 해요.
  if (audio?.state === 'running') {
    sound!.duck(voice.isSpeaking);
    sound!.update(world.seen, isHeld() ? null : world.ear, world.neighbour, world.fans);
  }
  if (screen === 'finder') finder.update(dt, input.read(), input.glance, isPad());
  const { isFilling } = world;
  if (!isHeld() || isStale || isFilling || screen === 'finder') world.render(isHeld() ? 0.0005 : dt);
  // 채우는 동안에는 그리지 않았으니 멈춘 화면이라도 다시 그려요.
  isStale = isFilling;
  holdVeil();
  recorder.hold(isHeld());
  if (recorder.isOn && !isHeld()) recorder.draw(get<HTMLCanvasElement>('stage'), { code: course.code, score: drive.mode === 'sprint' ? formatTime(drive.time) : formatDistance(drive.distance), kmh: world.speed * 3.6 }, world.focus);
}

/** 여는 일이 얼마나 됐는지(0..1). 수온계 바늘이 따라가요. 다음 일이 화면을 붙들어도 바늘은 그 일이 끝날 자리까지 계속 움직여요. */
async function warmTo(share: number): Promise<void> {
  get('loading').style.setProperty('--warm', String(share));
  await nextFrame();
}

/** 여는 동안 보이던 불 꺼진 차를, 곧 나타날 진짜 차의 자리로 옮겨요. */
function placeNight(): void {
  const { scale, x, y } = fitPicture(innerWidth > innerHeight ? NIGHT.wide : NIGHT.tall, world.room, innerWidth, innerHeight);
  document.querySelector<HTMLElement>('#loading img')!.style.transform = `translate(${x}px, ${y}px) scale(${scale})`;
}

async function run(): Promise<void> {
  world = await World.open(get<HTMLCanvasElement>('stage'), settings.quality, warmTo);
  // 장치가 멈춘 동안 부르면, 다시 켜질 때 쌓인 소리가 한꺼번에 나요.
  world.onWipe = (stroke) => { if (audio?.state === 'running' && world.ear === 'seat') sound?.wipe(stroke); };
  world.onReplayHit = (impact) => { if (audio?.state === 'running' && typeof world.ear === 'object') sound?.hit(impact, world.seen.car, world.ear.far); };
  bind();
  await warmTo(0.88);
  openLink();
  get('loading').classList.add('open');
  placeNight();
  await warmTo(1);
  await world.warm();
  world.ignite();
  frame(1 / 60);
  get('loading').classList.add('done');
  let last = performance.now();
  const loop = (now: number) => {
    frame(Math.min(0.05, Math.max(0.0005, (now - last) / 1000)));
    last = now;
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
  // 메뉴가 뜬 뒤, 화면이 끊겨 보이지 않게 띄엄띄엄 만들어요.
  // 소리를 열지 못한 까닭은 출발할 때 startAudio가 알려요.
  const prepare = () => { if (samples.prepareNext()) setTimeout(prepare, 150); else openAudio().catch(() => {}); };
  setTimeout(prepare, 400);
}

// 준비하는 동안 화면이 멈추니, 안내 글이 먼저 보인 다음에 시작해요.
// 제목은 글꼴이 없어도 읽혀서, 못 불러와도 이어 가요.
await document.fonts.load('1em "Cold Start"').catch(() => {});
await warmTo(0.3);
try { await run(); } catch (error) {
  console.error(error);
  get('loading').textContent = '화면을 띄우지 못했어요. 브라우저의 하드웨어 가속(WebGL)이 켜져 있는지 확인해 주세요.';
}

// 개발 서버에서만 여는 측정 도구
if (import.meta.env.DEV) {
  const { createProbe } = await import('../test/probe.ts');
  const game = { get drive() { return drive; }, get world() { return world; }, get sound() { return sound; }, input, start, frame, clearTape() { tape = new Tape(); } };
  Object.assign(window, { rally: Object.defineProperties(createProbe(game), Object.getOwnPropertyDescriptors(game)) });
}

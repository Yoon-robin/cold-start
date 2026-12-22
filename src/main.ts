import { Music } from './audio/music.ts';
import { Sound } from './audio/sound.ts';
import { Voice } from './audio/voice.ts';
import type { Controls } from './sim/car.ts';
import { Course, Drive, SPLIT, type Cause, type Mode } from './sim/drive.ts';
import { Caller } from './sim/notes.ts';
import { formatDistance, formatTime, Hud } from './ui/hud.ts';
import { Input, type Action } from './ui/input.ts';
import { drawMap } from './ui/map.ts';
import { Recorder } from './ui/recorder.ts';
import { compareSections, loadBest, loadSettings, saveResult, saveSettings } from './ui/store.ts';
import { World } from './view/world.ts';

const get = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const COAST: Controls = { steer: 0, throttle: 0, brake: 0 };
const CAUSE: Record<Cause, string> = { tree: '나무를 들이받았어요', lamp: '가로등을 들이받았어요', rail: '가드레일을 들이받았어요', wall: '터널 벽을 들이받았어요', lost: '길을 벗어났어요', storm: '눈보라에 따라잡혔어요' };

type Screen = 'menu' | 'driving' | 'paused' | 'result';

function todayCode(): number {
  const d = new Date();
  return (d.getFullYear() % 100) * 10000 + (d.getMonth() + 1) * 100 + d.getDate();
}
function readCode(): number {
  const match = /^#(\d{1,6})$/.exec(location.hash);
  return match ? Number(match[1]) : todayCode();
}

const settings = loadSettings();
const voice = new Voice();
const hud = new Hud();
const input = new Input(get('touch'), get('stage'));
const music = new Music();
const recorder = new Recorder();
const pauseBox = get<HTMLDialogElement>('pause');
// 달리다가도 조작을 다시 볼 수 있게 메뉴의 안내를 멈춤 화면에도 둬요.
for (const keys of document.querySelectorAll('#menu .keys')) pauseBox.lastElementChild!.before(keys.cloneNode(true));
let audio: AudioContext | null = null;
let sound: Sound | null = null;
let world: World;
let code = readCode();
let best = loadBest(code);
let course = new Course(code);
/** 메뉴에서는 출발 표지를 지나 가로등이 보이는 곳에 서 있어요(m). 표지가 제목과 겹치지 않아요. */
const PARKED = 40;
let drive = new Drive('sprint', course, PARKED);
let caller = new Caller();
let screen: Screen = 'menu';
let resultDelay = 0;
let isBest = false;
/** 멈춘 동안에는 바뀐 것이 있을 때만 다시 그려요. */
let isStale = true;
let isResized = true;

function show(next: Screen): void {
  screen = next;
  get('menu').hidden = next !== 'menu';
  get('result').hidden = next !== 'result';
  hud.isVisible = next === 'driving' || next === 'paused';
  document.documentElement.classList.toggle('driving', next === 'driving');
  if (next !== 'paused' && pauseBox.open) pauseBox.close();
  // 초점이 단추에 남으면 달리다 누른 Space나 Enter가 그 단추를 다시 눌러요. 창이 닫히며 초점을 되돌리니 그다음에 풀어요.
  if (next === 'driving' && document.activeElement instanceof HTMLElement) document.activeElement.blur();
  voice.stop();
}

function paintMenu(): void {
  get('code').textContent = String(code);
  get('map').innerHTML = drawMap(course.road);
  get('bestSprint').textContent = best.sprint ? `최고 기록 ${formatTime(best.sprint[best.sprint.length - 1])}` : '시간을 재며 고개를 넘어요';
  get('bestEndless').textContent = best.endless ? `최고 기록 ${formatDistance(best.endless)}` : '뒤따라오는 눈보라를 피해 달려요';
}

const form = get<HTMLFormElement>('settings');
const field = (name: string) => form.elements.namedItem(name) as HTMLInputElement | HTMLSelectElement;

function applySettings(): void {
  for (const name of ['quality', 'view', 'sight', 'volume', 'engine', 'road', 'music'] as const) field(name).value = String(settings[name]);
  for (const name of ['hasVoice', 'hasAssist', 'hasShake', 'hasLens'] as const) (field(name) as HTMLInputElement).checked = settings[name];
  isStale = true;
  world.view = settings.view;
  world.sight = settings.sight;
  world.shake = settings.hasShake ? 1 : 0;
  world.setLens(settings.hasLens);
  drive.hasAssist = settings.hasAssist;
  voice.isOn = settings.hasVoice;
  voice.volume = settings.volume;
  tuneSound();
}

function tuneSound(): void {
  if (!sound) return;
  sound.volume = settings.volume;
  Object.assign(sound.levels, { engine: settings.engine, road: settings.road, music: settings.music });
}

async function startAudio(): Promise<void> {
  if (audio) return void audio.resume();
  audio = new AudioContext({ latencyHint: 'interactive' });
  sound = new Sound(audio);
  tuneSound();
  try { await sound.load(); } catch (error) {
    console.error('엔진 소리를 준비하지 못했어요', error);
    toast('이 브라우저에서는 엔진 소리를 낼 수 없어요');
  }
}

/** 끝까지 달리다 그만둬도 온 만큼은 기록이에요. */
function keepDistance(): void {
  if (drive.mode === 'endless' && drive.started && !drive.outcome) saveResult(course.code, 'endless', [], drive.distance);
}

function start(mode: Mode): void {
  void startAudio();
  keepDistance();
  drive = new Drive(mode, course);
  caller = new Caller();
  best = loadBest(code);
  resultDelay = 0;
  hud.reset();
  applySettings();
  world.show(drive, mode === 'sprint' ? best.trace : []);
  show('driving');
}

function openMenu(): void {
  keepDistance();
  if (recorder.isOn) void stopRecording();
  best = loadBest(code);
  if (course.code !== code) course = new Course(code);
  drive = new Drive(drive.mode, course, PARKED);
  applySettings();
  world.show(drive, []);
  paintMenu();
  show('menu');
}

function setCode(next: number): void {
  code = next;
  history.replaceState(null, '', next === todayCode() ? location.pathname + location.search : `#${next}`);
  openMenu();
}

function openPause(): void {
  get('pauseTitle').textContent = screen === 'menu' ? '설정' : '잠깐 멈춤';
  get('pauseRow').hidden = screen === 'menu';
  get('closeSettings').hidden = screen !== 'menu';
  if (screen === 'driving') show('paused');
  get('voiceNote').textContent = voice.isAvailable ? '' : '이 기기에 한국어 목소리가 없어 표지판으로만 알려 줘요';
  pauseBox.showModal();
}

function closePause(): void {
  pauseBox.close();
  void audio?.resume();
  if (screen === 'paused') show('driving');
}

async function startRecording(): Promise<void> {
  if (!Recorder.type) return toast('이 브라우저에서는 녹화할 수 없어요');
  await startAudio();
  recorder.start(sound!.tap());
  paintRecording();
}

async function stopRecording(): Promise<void> {
  const saved = recorder.stop();
  paintRecording();
  const file = await saved, url = URL.createObjectURL(file);
  Object.assign(document.createElement('a'), { href: url, download: file.name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  toast(`영상을 저장했어요: ${file.name}`);
}

function paintRecording(): void {
  get('recording').hidden = !recorder.isOn;
  get('record').textContent = recorder.isOn ? '녹화 끝내고 저장' : '녹화 시작';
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
  if (screen === 'driving' && drive.started) openPause();
}

/** 결과 창이 뜨기 전에 다시 시작하거나 닫아도 남도록, 끝난 순간 저장해요. */
function saveOutcome(): void {
  const isCounted = drive.mode === 'endless' || drive.outcome?.kind === 'finish';
  isBest = isCounted && saveResult(course.code, drive.mode, drive.splits, drive.distance, drive.trace);
}

/** 어느 구간에서 벌고 잃었는지 */
function paintSections(gaps: number[]): void {
  get('sections').hidden = !gaps.length;
  get('sections').replaceChildren(...gaps.map((gap, i) => {
    const item = document.createElement('li'), where = document.createElement('small');
    where.textContent = `${((i + 1) * SPLIT) / 1000} km`;
    item.className = gap < 0 ? 'ahead' : 'behind';
    item.append(where, `${gap < 0 ? '−' : '+'}${Math.abs(gap).toFixed(2)}`);
    return item;
  }));
}

function finish(): void {
  const { outcome } = drive;
  if (!outcome) return;
  const isFinish = outcome.kind === 'finish';
  const before = best;
  get('resultTitle').textContent = outcome.kind === 'finish' ? (isBest ? '정상! 새 기록이에요' : '정상에 닿았어요') : CAUSE[outcome.cause];
  get('resultMain').textContent = isFinish ? formatTime(drive.time) : formatDistance(drive.distance);
  if (!isFinish) get('resultMain').append(Object.assign(document.createElement('small'), { textContent: ' 달렸어요' }));
  const more: [string, string][] = [['최고 속도', `${Math.round(drive.topSpeed * 3.6)} km/h`]];
  if (drive.longestSlide > 10) more.push(['가장 긴 드리프트', `${Math.round(drive.longestSlide)} m`]);
  if (drive.mode === 'endless') more.unshift(['최고 기록', isBest ? '이번에 새로 썼어요' : formatDistance(before.endless)]);
  else if (before.sprint && drive.splits.length) {
    const at = drive.splits.length - 1, d = drive.splits[at] - before.sprint[at];
    more.unshift([`${isFinish ? '' : `${((at + 1) * SPLIT) / 1000} km까지 `}이전 기록보다`, `${Math.abs(d).toFixed(2)}초 ${d < 0 ? '빨라요' : '늦어요'}`]);
  }
  get('resultMore').replaceChildren(...more.map(([name, value]) => {
    const row = document.createElement('div');
    row.append(Object.assign(document.createElement('dt'), { textContent: name }), Object.assign(document.createElement('dd'), { textContent: value }));
    return row;
  }));
  paintSections(drive.mode === 'sprint' && before.sprint ? compareSections(drive.splits, before.sprint) : []);
  show('result');
}

let toastTimer: ReturnType<typeof setTimeout> | undefined;
function toast(text: string): void {
  const box = get('toast');
  box.textContent = text;
  // 나중에 연 것이 위로 와요. 멈춤 창이 떠 있어도 가려지지 않게 다시 열어요.
  box.hidePopover();
  box.showPopover();
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => box.hidePopover(), 2600);
}

/** "끝까지"를 오래 달린 판은 옆 키를 잘못 눌러 잃지 않게 한 번 더 물어요. */
let askedAt = -Infinity;
function canRestart(): boolean {
  if (screen !== 'driving' || drive.mode !== 'endless' || drive.outcome || drive.distance < 500) return true;
  const now = performance.now();
  if (now - askedAt < 2600) return true;
  askedAt = now;
  toast('한 번 더 누르면 처음부터 달려요');
  return false;
}

/** 지금 화면에서 고를 수 있는 것들 */
function choices(): HTMLElement[] {
  const box = pauseBox.open ? pauseBox : screen === 'menu' || screen === 'result' ? get(screen) : null;
  return box ? [...box.querySelectorAll<HTMLElement>('button, select, input')].filter((c) => c.checkVisibility()) : [];
}

function moveFocus(step: 1 | -1): boolean {
  const list = choices();
  if (!list.length) return false;
  const at = list.findIndex((c) => c === document.activeElement);
  list[at < 0 ? (step > 0 ? 0 : list.length - 1) : (at + step + list.length) % list.length].focus({ focusVisible: true } as FocusOptions);
  return true;
}

/** 게임패드로 화질·시점·소리 크기를 한 칸 바꿔요. */
function adjust(step: 1 | -1): boolean {
  const chosen = document.activeElement;
  if (chosen instanceof HTMLSelectElement) chosen.selectedIndex = (chosen.selectedIndex + step + chosen.length) % chosen.length;
  else if (chosen instanceof HTMLInputElement && chosen.type === 'range') { if (step > 0) chosen.stepUp(); else chosen.stepDown(); }
  else return false;
  chosen.dispatchEvent(new Event('input', { bubbles: true }));
  return true;
}

let loud = settings.volume || 0.8;
function act(action: Action): boolean {
  if (action === 'pause') {
    if (pauseBox.open) closePause();
    else if (screen === 'driving') openPause();
    else return false;
  } else if (action === 'previous' || action === 'next') {
    return moveFocus(action === 'next' ? 1 : -1);
  } else if (action === 'less' || action === 'more') {
    return adjust(action === 'more' ? 1 : -1);
  } else if (action === 'back') {
    if (!pauseBox.open) return false;
    closePause();
  } else if (action === 'restart' && (screen === 'driving' || screen === 'result')) {
    if (canRestart()) start(drive.mode);
  } else if (action === 'confirm') {
    const chosen = choices().find((c) => c === document.activeElement);
    if (chosen instanceof HTMLSelectElement) adjust(1);
    else if (chosen) chosen.click();
    else if (pauseBox.open) closePause();
    else if (screen === 'menu') start('sprint');
    else if (screen === 'result') start(drive.mode);
    else return false;
  } else if (action === 'view' && screen === 'driving') {
    settings.view = settings.view === 'cabin' ? 'hood' : 'cabin';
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
    toast(settings.hasLens ? '렌즈 느낌을 켰어요' : '렌즈 느낌을 껐어요');
  } else if (action === 'hud' && screen === 'driving') {
    if (document.documentElement.classList.toggle('bare')) toast('글을 숨겼어요. H를 누르면 다시 나와요');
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

function bind(): void {
  input.onAction = act;
  world.glance = input.glance;
  for (const way of document.querySelectorAll<HTMLElement>('.way')) way.onclick = () => start(way.dataset.mode as Mode);
  get('today').onclick = () => setCode(todayCode());
  get('another').onclick = () => setCode(1000 + Math.floor(Math.random() * 8999));
  // 내려받은 파일로 열었으면 주소가 이 컴퓨터의 폴더(사용자 이름까지)라서 남에게 보내지 않고 길 번호만 복사해요.
  const isFile = location.protocol === 'file:';
  if (isFile) get('share').textContent = '길 번호 복사';
  get('share').onclick = async () => {
    try {
      await navigator.clipboard.writeText(isFile ? `Cold Start ${code}번 길이에요. 게임 주소 맨 끝에 붙이면 같은 길이 나와요: #${code}` : `${location.href.split('#')[0]}#${code}`);
      toast(isFile ? '길 번호를 복사했어요' : '이 길의 링크를 복사했어요');
    } catch { toast(`복사하지 못했어요. 길 번호: ${code}`); }
  };
  get('openSettings').onclick = openPause;
  get('pauseButton').onclick = openPause;
  // 가속을 누른 채 다른 손가락으로 누르면 브라우저가 클릭을 안 보내요.
  get('pauseButton').onpointerup = (e) => { if (!e.isPrimary) openPause(); };
  get('resume').onclick = get('closeSettings').onclick = closePause;
  // 뒤로 가기처럼 브라우저가 닫은 경우. 늦게 오는 신호라 그새 다시 열렸으면 두어요.
  pauseBox.onclose = () => { if (!pauseBox.open) closePause(); };
  get('restart').onclick = get('again').onclick = () => start(drive.mode);
  get('quit').onclick = get('leave').onclick = openMenu;

  get('record').hidden = !Recorder.type;
  get('record').onclick = () => void toggleRecording();
  get('full').hidden = !document.fullscreenEnabled;
  // 아이폰에는 전체 화면 단추가 없고, 홈 화면에 추가한 것만 전체 화면으로 열려요.
  get('homeNote').hidden = document.fullscreenEnabled || matchMedia('(display-mode: standalone)').matches;
  get('full').onclick = () => void toggleFull();
  document.addEventListener('fullscreenchange', () => {
    get('full').textContent = document.fullscreenElement ? '전체 화면 끝내기' : '전체 화면';
    if (!document.fullscreenElement && !isLeavingFull) interrupt();
  });
  const songs = get<HTMLInputElement>('songs');
  get('pickSongs').onclick = () => songs.click();
  songs.onchange = () => { if (songs.files?.length) void openSongs(songs.files); };
  get('play').onclick = () => music.toggle();
  get('nextSong').onclick = () => music.skip(1);
  music.onReject = (title) => toast(`이 브라우저에서 못 트는 파일이에요: ${title}`);
  music.onChange = (title) => {
    if (title) get('song').textContent = title;
    else if (music.isEmpty) get('song').textContent = '내 음악 파일 듣기';
    get('play').textContent = title ? '멈춤' : '듣기';
    for (const id of ['play', 'nextSong']) get(id).hidden = music.isEmpty;
    world.setSong(title);
    isStale = true;
  };

  form.oninput = (e) => {
    if (e.target === songs) return;
    const quality = field('quality').value as typeof settings.quality;
    const isNewQuality = quality !== settings.quality;
    Object.assign(settings, {
      quality, view: field('view').value, sight: Number(field('sight').value),
      volume: Number(field('volume').value), engine: Number(field('engine').value), road: Number(field('road').value), music: Number(field('music').value),
      hasVoice: (field('hasVoice') as HTMLInputElement).checked,
      hasAssist: (field('hasAssist') as HTMLInputElement).checked,
      hasShake: (field('hasShake') as HTMLInputElement).checked,
      hasLens: (field('hasLens') as HTMLInputElement).checked,
    });
    saveSettings(settings);
    applySettings();
    if (isNewQuality) toast('화질은 다음에 열 때부터 바뀌어요');
  };
  form.onsubmit = (e) => e.preventDefault();

  new ResizeObserver(() => { isResized = true; }).observe(get('stage'));
  addEventListener('hashchange', () => { code = readCode(); openMenu(); });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { interrupt(); void audio?.suspend(); }
    else void audio?.resume();
  });
  addEventListener('blur', interrupt);
  // 그래픽 장치가 끊기면(잠자기, 드라이버 재시작) 검은 화면이 돼요. 되살아나면 three.js가 다시 채우니 한 번 더 그려요.
  get('stage').addEventListener('webglcontextlost', () => {
    interrupt();
    toast('그래픽이 잠깐 끊겼어요. 검은 화면이 계속되면 새로고침해 주세요');
  });
  get('stage').addEventListener('webglcontextrestored', () => { isStale = true; });
  addEventListener('pagehide', keepDistance);
  // 녹화하던 영상은 저장하기 전까지 이 창에만 있어요.
  addEventListener('beforeunload', (e) => { if (recorder.isOn) e.preventDefault(); });
  addEventListener('pointerdown', (e) => { if (e.pointerType === 'touch') document.documentElement.classList.add('touch'); });
}

function advance(dt: number): void {
  const controls = input.read();
  if (screen === 'driving') {
    drive.step(controls, dt);
    for (const impact of drive.impacts) { world.addJolt(impact.what === 'post' ? 1 : impact.speed); sound?.hit(impact); }
    if (!drive.outcome) {
      const line = drive.started ? caller.next(drive.road, drive.spot.s, drive.speed) : null;
      if (line) voice.say(line);
      const warning = drive.mode === 'endless' ? caller.warn(drive.lead) : null;
      if (warning) voice.say(warning);
    } else {
      // 부딪힌 순간을 잠깐 보여 주고 결과를 띄워요.
      if (resultDelay === 0) { voice.stop(); saveOutcome(); }
      resultDelay += dt;
      if (resultDelay > (drive.outcome.kind === 'crash' ? 0.9 : 0.5)) finish();
    }
    hud.update(drive, best, dt);
  } else drive.step(COAST, dt);
}

function frame(dt: number): void {
  input.pollPad();
  // 크기를 바꾸면 캔버스가 지워지니 그리기 바로 전에 해요.
  if (isResized) { isResized = false; isStale = true; world.resize(); }
  if (screen !== 'paused') advance(dt);
  sound?.duck(voice.isSpeaking);
  sound?.update(drive, screen === 'driving' || screen === 'result');
  if (screen !== 'paused' || isStale) world.render(screen === 'paused' ? 0.0005 : dt);
  isStale = false;
  recorder.hold(screen === 'paused');
  if (recorder.isOn && screen !== 'paused') recorder.draw(get<HTMLCanvasElement>('stage'), { code: course.code, score: drive.mode === 'endless' ? formatDistance(drive.distance) : formatTime(drive.time), kmh: drive.speed * 3.6 });
}

function run(): void {
  if (matchMedia('(pointer: coarse)').matches) document.documentElement.classList.add('touch');
  world = new World(get<HTMLCanvasElement>('stage'), settings.quality);
  bind();
  openMenu();
  let last = performance.now();
  const loop = (now: number) => {
    frame(Math.min(0.05, Math.max(0.0005, (now - last) / 1000)));
    last = now;
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
  get('loading').classList.add('done');
}

// 준비하는 동안 화면이 멈추니, 안내 글이 먼저 보인 다음에 시작해요.
// 뒤쪽 탭으로 열렸을 때는 화면 갱신이 없으니 시간으로도 넘어가요.
await new Promise((ready) => { requestAnimationFrame(() => setTimeout(ready)); setTimeout(ready, 120); });
try { run(); } catch (error) {
  console.error(error);
  get('loading').textContent = '화면을 준비하지 못했어요. 브라우저의 하드웨어 가속(WebGL)이 켜져 있는지 확인해 주세요.';
}

// 개발 서버에서만 여는 측정 도구
if (import.meta.env.DEV) {
  const { createProbe } = await import('../test/probe.ts');
  const game = { get drive() { return drive; }, get world() { return world; }, get sound() { return sound; }, start, frame };
  Object.assign(window, { rally: Object.defineProperties(createProbe(game), Object.getOwnPropertyDescriptors(game)) });
}

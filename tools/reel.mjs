// 출발부터 다시 보기까지 소리를 넣은 영상으로 찍어요: node tools/reel.mjs 이름 [길] [초]   (ffmpeg가 있어야 해요. 1분 10초쯤, shots/이름.mp4)
// 소리 장치를 OfflineAudioContext로 바꿔 화면 한 장마다 소리의 시계도 그만큼만 돌려요. 스피커로는 소리가 안 나요. 소리가 중간에 죽으면 틀린 것으로 끝나요.
import { spawn } from 'node:child_process';
import { rmSync, writeFileSync } from 'node:fs';
import { sleep, visit } from './browser.mjs';

const [name = 'reel', code = '1234', limit = '46'] = process.argv.slice(2);
const FPS = 30, RATE = 48_000, SECONDS = Math.min(46, Number(limit)), CHUNK = 3_000_000;
/** [몇 초에, 할 일]. 5초를 세고 출발해, 차 뒤에서 보다가, 결승 앞으로 옮겨 운전석으로 들어가요. */
const PLAN = [[11, 'window.isGo = true'], [17.5, `rally.world.view = 'chase'`], [25, 'rally.place(rally.drive.end - 150, 27, 0)'], [28.2, `rally.world.view = 'cabin'`]];
const mute = `shots/${name}-mute.mp4`, pcm = `shots/${name}.pcm`, film = `shots/${name}.mp4`;
const ffmpeg = (args) => { const child = spawn('ffmpeg', ['-v', 'error', '-y', ...args], { stdio: ['pipe', 'inherit', 'inherit'] }); return { child, done: new Promise((ready, fail) => child.on('close', (bad) => bad ? fail(new Error(`ffmpeg ${bad}`)) : ready())) }; };

const dead = await visit({ size: 'pc', code: Number(code), quality: 'high' }, async ({ run, call, capture }) => {
  await call('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
  await call('Page.addScriptToEvaluateOnNewDocument', { source: `{
    const tape = window.tape = new OfflineAudioContext(2, ${RATE * (SECONDS + 1)}, ${RATE});
    window.wake = tape.resume.bind(tape); window.hold = tape.suspend.bind(tape);
    Object.defineProperty(tape, 'state', { get: () => window.isRolling ? 'running' : 'suspended' });
    tape.resume = tape.suspend = () => Promise.resolve(); window.AudioContext = function () { return tape; };
  }` });
  await call('Page.reload'); await sleep(1500);
  for (let i = 0; !await run(`Boolean(document.querySelector('#loading.done') && window.rally)`).catch(() => false); i++) { if (i > 200) throw new Error('게임이 20초 안에 열리지 않아요'); await sleep(100); }
  await run(`(async () => {
    const { botInput } = await import('/test/bot.ts'), wait = (ms) => new Promise((ready) => setTimeout(ready, ms)), kept = new Map();
    await wait(2500); window.requestAnimationFrame = () => 0; rally.start('sprint'); await wait(1500);
    rally.input.read = () => window.isGo ? botInput(rally.drive, 1) : { steer: 0, throttle: 0, brake: 0 };
    let n = 0, gate = hold(0); window.isRolling = true; window.sound = tape.startRendering();
    window.step = async (frames) => {
      for (let i = 0; i < frames; i++) { await gate; gate = hold(++n / 60); rally.frame(1 / 60); if (i < frames - 1) await wake(); }
      // 화면의 움직임도 찍는 빠르기가 아니라 영상의 시계를 따라가게 해요.
      for (const each of document.getAnimations()) { if (!kept.has(each)) { each.pause(); kept.set(each, Number(each.currentTime) || 0); } const at = kept.get(each) + 1000 * frames / 60; kept.set(each, at); if (at >= (each.effect?.getComputedTiming().endTime ?? 0)) each.finish(); else each.currentTime = at; }
    };
    window.end = async () => { await gate; await wake(); await sound; };
  })()`);
  const { child, done } = ffmpeg(['-f', 'mjpeg', '-r', String(FPS), '-i', '-', '-c:v', 'libx264', '-crf', '20', '-pix_fmt', 'yuv420p', mute]), plan = [...PLAN];
  for (let i = 0; i < SECONDS * FPS; i++) {
    while (plan.length && i / FPS >= plan[0][0]) await run(`${plan.shift()[1]}; 1`);
    await run(`step(${60 / FPS})`); child.stdin.write(Buffer.from(await capture(), 'base64')); await run('wake().then(() => 1)');
  }
  child.stdin.end(); await done; await run('end()');
  const [size, first] = await run(`sound.then((tape) => {
    const sides = [tape.getChannelData(0), tape.getChannelData(1)], count = ${RATE * SECONDS}, first = sides[0].findIndex((x) => !Number.isFinite(x));
    window.wave = new Int16Array(count * 2); for (let i = 0; i < count; i++) for (const side of [0, 1]) wave[i * 2 + side] = Math.max(-1, Math.min(1, sides[side][i])) * 32767;
    return [wave.byteLength, first];
  })`), parts = [];
  for (let at = 0; at < size; at += CHUNK) parts.push(Buffer.from(await run(`(() => { const part = new Uint8Array(wave.buffer, ${at}, ${Math.min(CHUNK, size - at)}); let text = ''; for (let i = 0; i < part.length; i += 8192) text += String.fromCharCode(...part.subarray(i, i + 8192)); return btoa(text); })()`), 'base64'));
  writeFileSync(pcm, Buffer.concat(parts));
  return first < 0 ? null : first / RATE;
});
await ffmpeg(['-i', mute, '-f', 's16le', '-ar', String(RATE), '-ac', '2', '-i', pcm, '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-shortest', '-movflags', '+faststart', film]).done;
for (const path of [mute, pcm]) rmSync(path);
console.log(film, dead === null ? '소리 끝까지 이어짐' : `소리가 ${dead.toFixed(2)}초에 죽음`);
process.exit(dead === null ? 0 : 1);

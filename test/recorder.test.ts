import assert from 'node:assert/strict';
import { test } from 'node:test';

/** 부른 것만 적어 두고, 조각과 끝을 시험이 직접 보내는 녹화기 */
class FakeRecorder {
  static made: FakeRecorder[] = [];
  static isTypeSupported = () => true;
  mimeType = 'video/webm';
  state = 'inactive';
  onerror = () => {};
  ondataavailable = (_: { data: Blob }) => {};
  onstop = () => {};
  stream: unknown;
  constructor(stream: unknown) { this.stream = stream; FakeRecorder.made.push(this); }
  start() { this.state = 'recording'; }
  stop() { this.state = 'inactive'; }
  give(text: string) { this.ondataavailable({ data: new Blob([text]) }); }
}
const stream = { addTrack() {}, getAudioTracks: () => [], getVideoTracks: () => [] };
Object.assign(globalThis, { MediaRecorder: FakeRecorder, document: { createElement: () => ({ getContext: () => ({}), captureStream: () => stream }) } });
const { Recorder } = await import('../src/ui/recorder.ts');

test('끄자마자 다시 켜도 두 영상이 섞이거나 잘리지 않는다', async () => {
  const recorder = new Recorder(), sound = stream as unknown as MediaStream;
  recorder.start(sound);
  const [a] = FakeRecorder.made;
  a.give('A1');
  const first = recorder.stop();
  recorder.start(sound);
  const b = FakeRecorder.made[1];
  a.give('A2'); a.onstop();
  b.give('B1');
  const second = recorder.stop();
  b.onstop();
  assert.deepEqual([await (await first).text(), await (await second).text()], ['A1A2', 'B1']);
});

test('브라우저가 녹화를 먼저 끊어도 알려 주고, 그때까지 찍은 것은 파일로 남는다', async () => {
  const recorder = new Recorder();
  let broken = 0;
  recorder.start(stream as unknown as MediaStream, () => broken++);
  const last = FakeRecorder.made.at(-1)!;
  last.onerror(); last.state = 'inactive';
  last.give('남은 조각'); last.onstop();
  assert.equal(broken, 1);
  const file = await Promise.race([recorder.stop(), new Promise<null>((done) => setTimeout(done, 50, null))]);
  assert.equal(await file?.text(), '남은 조각');
});

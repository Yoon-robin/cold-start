import { clamp } from '../sim/random.ts';

const TYPES = ['video/mp4;codecs=avc1.640028,mp4a.40.2', 'video/webm;codecs=vp9,opus', 'video/webm'];
const WIDTH = 1920, HEIGHT = 1080;

/** score는 그 판의 기록이에요("정상까지"는 시간, "무한 주행"은 거리). */
interface Caption { code: number; score: string; kmh: number }

/** 달리는 화면과 소리를 1920 × 1080 영상으로 남겨요. 화면 크기가 바뀌어도 끊기지 않게 따로 둔 캔버스에 옮겨 그려요. */
export class Recorder {
  static readonly type = typeof MediaRecorder === 'undefined' ? undefined : TYPES.find((type) => MediaRecorder.isTypeSupported(type));
  private readonly canvas = Object.assign(document.createElement('canvas'), { width: WIDTH, height: HEIGHT });
  private readonly pen = this.canvas.getContext('2d', { alpha: false })!;
  private recorder: MediaRecorder | null = null;
  private file: Promise<File> | null = null;

  get isOn(): boolean { return this.recorder !== null; }

  /** 브라우저가 녹화를 먼저 끊으면 onBreak를 불러요. 그때까지 찍은 것은 stop으로 받아요. */
  start(sound: MediaStream, onBreak = () => {}): void {
    const stream = this.canvas.captureStream(30);
    for (const track of sound.getAudioTracks()) stream.addTrack(track);
    // 앞 녹화의 마지막 조각은 다음 녹화가 시작된 뒤에 올 수도 있어서, 녹화마다 따로 모아요.
    const chunks: Blob[] = [], recorder = this.recorder = new MediaRecorder(stream, { mimeType: Recorder.type, videoBitsPerSecond: 12_000_000, audioBitsPerSecond: 192_000 });
    recorder.ondataavailable = ({ data }) => { if (data.size) chunks.push(data); };
    this.file = new Promise((done) => {
      recorder.onstop = () => {
        const type = recorder.mimeType.split(';')[0];
        done(new File(chunks, `cold-start-${new Date().toLocaleString('sv').replace(/\D/g, '').slice(2)}.${type.endsWith('mp4') ? 'mp4' : 'webm'}`, { type }));
        if (this.recorder === recorder) onBreak();
      };
    });
    recorder.start(1000);
  }

  /** 게임이 멈춘 동안은 영상에 넣지 않아요. */
  hold(isHeld: boolean): void {
    if (isHeld && this.recorder?.state === 'recording') this.recorder.pause();
    else if (!isHeld && this.recorder?.state === 'paused') this.recorder.resume();
  }

  /** 화면을 그린 바로 뒤에 불러야 해요. 그 순간이 지나면 WebGL 캔버스가 비워져요. 넘치는 쪽은 focus가 가운데에 오게 잘라요. */
  draw(stage: HTMLCanvasElement, { code, score, kmh }: Caption, focus: { x: number; y: number }): void {
    const { pen } = this;
    const scale = Math.max(WIDTH / stage.width, HEIGHT / stage.height), w = stage.width * scale, h = stage.height * scale;
    pen.drawImage(stage, clamp(WIDTH / 2 - focus.x * w, WIDTH - w, 0), clamp(HEIGHT / 2 - focus.y * h, HEIGHT - h, 0), w, h);
    pen.shadowColor = '#000c'; pen.shadowBlur = 12; pen.fillStyle = '#f1f6f3'; pen.textBaseline = 'alphabetic';
    const write = (text: string, x: number, y: number, size: number) => { pen.font = `800 ${size}px Pretendard, "Apple SD Gothic Neo", "Malgun Gothic", sans-serif`; pen.fillText(text, x, y); };
    pen.textAlign = 'left';
    write(score, 64, 104, 48);
    write(String(Math.round(kmh)), 64, HEIGHT - 64, 108);
    pen.textAlign = 'right';
    write(`Cold Start ${code}`, WIDTH - 64, HEIGHT - 64, 34);
    pen.shadowBlur = 0;
  }

  /** 녹화를 끝내고 영상 파일을 돌려줘요. */
  stop(): Promise<File> {
    const { recorder, file } = this;
    if (!recorder || !file) return Promise.reject(new Error('녹화하고 있지 않아요'));
    this.recorder = this.file = null;
    if (recorder.state !== 'inactive') recorder.stop();
    // 소리 줄기는 게임이 계속 쓰니 그림 줄기만 닫아요.
    for (const track of recorder.stream.getVideoTracks()) track.stop();
    return file;
  }
}

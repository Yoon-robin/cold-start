import list from './takes.json' with { type: 'json' };

/** 진짜 녹음에서 잘라 온 소리들(public/sounds.mp3). tools/takes.mjs가 만들어요. 파일을 두 번 눌러 연 경우(file://)에는 못 받아서, 계산해 낸 엔진 소리를 그대로 써요. */
export interface Take { kind: string; marks: Float64Array; hz: Float64Array }
export interface Takes { buffer: AudioBuffer; engine: { data: Float32Array; takes: Take[] }; clip(name: keyof typeof list.clips): { from: number; length: number } }

const SOUNDS = `./sounds.mp3?v=${list.tag}`;
/** 자리표를 적은 표본 수(1초) */
const SCALE = 48000;
/** 엔진 두 바퀴에 네 번 터져요. */
const FIRES = 4;

let bytes: Promise<ArrayBuffer | null> | null = null;
/** 미리 받아 둬요. 못 받으면 null이고, 다음에 다시 받아 봐요. */
export function fetchTakes(): Promise<ArrayBuffer | null> {
  return bytes ??= (location.protocol === 'file:' ? Promise.resolve(null) : fetch(SOUNDS).then((reply) => { if (!reply.ok) throw new Error(`${reply.status}`); return reply.arrayBuffer(); }))
    .catch((error: unknown) => { bytes = null; console.warn('녹음한 소리를 받지 못했어요', error); return null; });
}

/** "처음 간격 차이…"로 적은 자리표를 표본 자리로 풀어요. */
export function parseMarks(text: string): number[] {
  const marks: number[] = [];
  let step = 0;
  for (const [i, n] of text.split(' ').map(Number).entries()) { if (i === 1) step = n; else if (i > 1) step += n; marks.push(i ? marks[i - 1] + step : n); }
  return marks;
}

export async function readTakes(ctx: BaseAudioContext, sound: ArrayBuffer): Promise<Takes> {
  // 푸는 동안 원본이 비워져서, 다음 소리 장치를 위해 하나 떠서 넘겨요.
  const buffer = await ctx.decodeAudioData(sound.slice(0)), all = buffer.getChannelData(0), rate = buffer.sampleRate;
  // 압축을 푸는 쪽마다 앞에 붙는 빈칸이 달라서, 맨 앞의 딱 소리부터 재요.
  let click = 0;
  for (let i = 0; i < rate * 0.25; i++) if (Math.abs(all[i]) > Math.abs(all[click])) click = i;
  const takes = list.takes.map(({ kind, marks: text }) => {
    const marks = Float64Array.from(parseMarks(text), (mark) => click + (mark / SCALE) * rate);
    return { kind, marks, hz: Float64Array.from({ length: marks.length - 1 }, (_, i) => (FIRES * rate) / (marks[i + 1] - marks[i])) };
  });
  const end = Math.ceil(Math.max(...takes.map(({ marks }) => marks.at(-1)!)) + rate * 0.05);
  // 받다가 끊긴 파일도 앞부분만 풀리는 수가 있어요. 없는 자리를 읽으면 모든 소리가 죽어서, 아예 안 써요.
  if (all.length < end) throw new Error(`녹음이 ${(all.length / rate).toFixed(1)}초뿐이에요`);
  return { buffer, engine: { data: all.slice(0, end), takes }, clip: (name) => ({ from: click / rate + list.clips[name][0], length: list.clips[name][1] }) };
}

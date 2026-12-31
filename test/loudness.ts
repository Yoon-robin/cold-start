import { Samples } from '../src/audio/samples.ts';
import { fetchTakes } from '../src/audio/takes.ts';
import { Sound } from '../src/audio/sound.ts';
import type { Drive } from '../src/sim/drive.ts';

/** 어떤 주행 순간의 소리를 실시간보다 빠르게 만들어 크기를 재요(dBFS). 개발 서버에서만 써요. */
export async function measureLoudness(drive: Drive, isRunning = true, seconds = 2): Promise<{ rms: number; peak: number }> {
  const rate = 48000;
  const ctx = new OfflineAudioContext(1, rate * seconds, rate);
  const sound = new Sound(ctx, new Samples());
  await sound.load();
  const takes = await fetchTakes();
  if (takes) await sound.useTakes(takes);
  sound.update(drive, isRunning ? 'seat' : null);
  const data = (await ctx.startRendering()).getChannelData(0).subarray(rate * 0.8);
  let sum = 0, peak = 0;
  for (const v of data) { sum += v * v; peak = Math.max(peak, Math.abs(v)); }
  const db = (v: number) => Number((20 * Math.log10(Math.max(v, 1e-6))).toFixed(1));
  return { rms: db(Math.sqrt(sum / data.length)), peak: db(peak) };
}

import type { Sound } from './sound.ts';

/** 고른 음악 파일을 카스테레오로 틀어요. 파일은 이 브라우저 밖으로 나가지 않고, 창을 닫으면 잊어요. */
export class Music {
  /** 곡이 바뀌거나 켜고 꺼질 때 */
  onChange: (title: string | null) => void = () => {};
  /** 이 브라우저가 못 트는 파일을 목록에서 뺐을 때 */
  onReject: (title: string) => void = () => {};
  private readonly player = new Audio();
  private tracks: { title: string; url: string }[] = [];
  private at = 0;
  private isWired = false;

  constructor() {
    this.player.onended = () => this.skip(1);
    this.player.onplay = this.player.onpause = () => this.onChange(this.player.paused ? null : this.tracks[this.at].title);
  }

  get isEmpty(): boolean { return this.tracks.length === 0; }

  open(files: Iterable<File>, sound: Sound): void {
    if (!this.isWired) { sound.addMusic(this.player); this.isWired = true; }
    for (const { url } of this.tracks) URL.revokeObjectURL(url);
    this.tracks = [...files].map((file) => ({ title: file.name.replace(/\.[^.]+$/, ''), url: URL.createObjectURL(file) }));
    this.at = 0;
    if (!this.isEmpty) this.play();
  }

  toggle(): void {
    if (this.player.paused) this.start();
    else this.player.pause();
  }

  skip(step: 1 | -1): void {
    this.at = (this.at + step + this.tracks.length) % this.tracks.length;
    this.play();
  }

  private play(): void {
    this.player.src = this.tracks[this.at].url;
    this.start();
  }

  private start(): void {
    this.player.play().catch((error: DOMException) => {
      // 다음 곡을 바로 눌러 끊긴 것은 오류가 아니에요.
      if (error.name === 'AbortError') return;
      console.error('음악 파일을 틀지 못했어요', error);
      if (error.name === 'NotSupportedError') this.reject();
      else this.onChange(null);
    });
  }

  private reject(): void {
    const [{ title, url }] = this.tracks.splice(this.at, 1);
    URL.revokeObjectURL(url);
    this.onReject(title);
    if (this.isEmpty) return this.onChange(null);
    this.at %= this.tracks.length;
    this.play();
  }
}

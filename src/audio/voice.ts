/** 운영체제의 한국어 목소리로 페이스노트를 읽어요. 목소리가 없으면 조용히 표지판만 보여요. */
export class Voice {
  isOn = false;
  volume = 1;
  private korean: SpeechSynthesisVoice | null = null;

  constructor() {
    if (!('speechSynthesis' in window)) return;
    const pick = () => {
      const voices = speechSynthesis.getVoices().filter((v) => v.lang.replace('_', '-').startsWith('ko'));
      this.korean = voices.find((v) => /natural|neural|sunhi|injoon|yuna/i.test(v.name)) ?? voices.find((v) => v.localService) ?? voices[0] ?? null;
    };
    pick();
    speechSynthesis.addEventListener('voiceschanged', pick);
  }

  get isAvailable(): boolean { return this.korean !== null; }
  get isSpeaking(): boolean { return 'speechSynthesis' in window && speechSynthesis.speaking; }

  say(text: string): void {
    if (!this.isOn || !this.volume || !this.korean) return;
    const line = new SpeechSynthesisUtterance(text);
    line.voice = this.korean;
    line.lang = 'ko-KR';
    line.rate = 1.45;
    line.volume = this.volume;
    speechSynthesis.speak(line);
  }

  stop(): void { if ('speechSynthesis' in window) speechSynthesis.cancel(); }
}

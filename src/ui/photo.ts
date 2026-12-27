import { formatTime } from './hud.ts';

const KOREAN = 'Pretendard, "Apple SD Gothic Neo", "Malgun Gothic", sans-serif', TITLE = `"Cold Start", ${KOREAN}`;

/** 찍은 사진에 기록과 길 번호, 날짜를 적어요. 게임을 모르는 사람이 받아도 무엇인지 알 수 있게요. */
export function signPhoto(photo: HTMLCanvasElement, { code, time, day }: { code: number; time: number; day: Date }): void {
  const { width: w, height: h } = photo, pen = photo.getContext('2d')!, edge = w * 0.035;
  const shade = pen.createLinearGradient(0, h * 0.66, 0, h);
  shade.addColorStop(0, '#070d1700'); shade.addColorStop(1, '#070d17d9');
  pen.fillStyle = shade; pen.fillRect(0, 0, w, h);
  pen.fillStyle = '#f1f6f3'; pen.textBaseline = 'alphabetic';
  const write = (text: string, x: number, size: number, align: CanvasTextAlign, up = 0, font = TITLE) => { pen.font = `${size * w}px ${font}`; pen.textAlign = align; pen.fillText(text, x, h - edge - up * w); };
  write(formatTime(time), edge, 0.08, 'left');
  write('Cold Start', w - edge, 0.026, 'right', 0.03);
  write(`${code}번 길 · ${day.getFullYear()}. ${day.getMonth() + 1}. ${day.getDate()}.`, w - edge, 0.0175, 'right', 0, KOREAN);
}

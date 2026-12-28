import { PAINTS } from '../net/paints.ts';
import { formatTime } from './hud.ts';

const KOREAN = 'Pretendard, "Apple SD Gothic Neo", "Malgun Gothic", sans-serif', TITLE = `"Cold Start", ${KOREAN}`;

/** 사진에 이름을 올릴 사람. id는 방의 자리(0..7), time은 정상까지 걸린 시간(초)이고 못 닿았으면 null이에요. */
export interface Driver { readonly id: number; readonly name: string; readonly time: number | null }
/** 한 줄에 세우는 이름의 수. 더 많으면 옆으로 한 줄을 더 세워요. */
const COLUMN = 4;

/** 찍은 사진에 기록과 길 번호, 날짜를 적어요. 게임을 모르는 사람이 받아도 무엇인지 알 수 있게요. drivers는 닿은 차례예요. */
export function signPhoto(photo: HTMLCanvasElement, { code, day, drivers }: { code: number; day: Date; drivers: readonly Driver[] }): void {
  const { width: w, height: h } = photo, pen = photo.getContext('2d')!, edge = w * 0.035;
  const rows = Math.min(COLUMN, drivers.length), big = drivers.length > COLUMN ? 1 : 1.35, step = 0.027 * big * w;
  const shade = pen.createLinearGradient(0, Math.min(h * 0.66, h - edge - step * (rows + 2)), 0, h);
  shade.addColorStop(0, '#070d1700'); shade.addColorStop(1, '#070d17d9');
  pen.fillStyle = shade; pen.fillRect(0, 0, w, h);
  pen.fillStyle = '#f1f6f3'; pen.textBaseline = 'alphabetic';
  const write = (text: string, x: number, size: number, align: CanvasTextAlign, up = 0, font = TITLE, isBold = false) => { pen.font = `${isBold ? 700 : 400} ${size * w}px ${font}`; pen.textAlign = align; pen.fillText(text, x, h - edge - up * w); };
  if (drivers.length === 1) write(formatTime(drivers[0].time!), edge, 0.08, 'left');
  else {
    const measure = (text: string, size: number, font: string, weight = 400) => { pen.font = `${weight} ${size * w}px ${font}`; return pen.measureText(text).width / w; };
    for (let from = 0, left = edge; from < drivers.length; from += COLUMN) {
      const column = drivers.slice(from, from + COLUMN), told = column.map(({ time }) => time === null ? '미완주' : formatTime(time));
      // 이름이 길면 그만큼 옆으로 밀려나서, 옆줄이나 기록과 겹치지 않아요.
      const names = Math.max(...column.map(({ name }) => measure(name, 0.0185 * big, KOREAN, 700)));
      const right = left + (0.053 * big + names + 0.014 * big + Math.max(...told.map((text) => measure(text, 0.021 * big, TITLE)))) * w;
      for (const [i, { id, name, time }] of column.entries()) {
        const up = (rows - 1 - i) * step / w, tall = 0.0145 * big * w;
        if (time !== null) write(String(from + i + 1), left, 0.021 * big, 'left', up);
        // 차가 선 차례와 이름의 차례가 달라서, 누구 차인지는 색으로 알려요.
        pen.fillStyle = `#${PAINTS[id].toString(16).padStart(6, '0')}`; pen.strokeStyle = '#f1f6f3b3'; pen.lineWidth = w / 1100;
        pen.beginPath(); pen.rect(left + 0.019 * big * w, h - edge - up * w - tall, 0.026 * big * w, tall); pen.fill(); pen.stroke();
        pen.fillStyle = '#f1f6f3';
        write(name, left + 0.053 * big * w, 0.0185 * big, 'left', up, KOREAN, true);
        if (time === null) write(told[i], right, 0.0175 * big, 'right', up, KOREAN); else write(told[i], right, 0.021 * big, 'right', up);
      }
      left = right + 0.03 * w;
    }
  }
  // 제목 글자체에는 대문자만 있어요.
  write('COLD START', w - edge, 0.026, 'right', 0.03);
  write(`${code}번 길 · ${day.getFullYear()}. ${day.getMonth() + 1}. ${day.getDate()}.`, w - edge, 0.0175, 'right', 0, KOREAN);
}

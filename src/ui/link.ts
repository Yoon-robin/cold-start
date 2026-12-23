/** 주소 끝의 `#길` 또는 `#길-시간`. 시간은 보낸 사람의 "정상" 기록을 100분의 1초로 적은 거예요. 그 밖의 것은 담지 않아요. */
export interface Link { code: number; time?: number }

export function parseLink(hash: string): Link | null {
  const match = /^#(\d{1,6})(?:-(\d{1,6}))?$/.exec(hash);
  return match && { code: Number(match[1]), ...(match[2] && { time: Number(match[2]) / 100 }) };
}

/** 시간은 화면에 보이는 숫자와 같게 버림해요. */
export const buildLink = ({ code, time }: Link): string => `#${code}${time === undefined ? '' : `-${Math.floor(time * 100)}`}`;

import { isRoom } from '../net/protocol.ts';
import { MODEL } from '../sim/car.ts';
import { toHundredths } from '../sim/goal.ts';

/**
 * 주소 끝의 `#길` 또는 `#길-시간-차`. 시간은 보낸 사람의 "정상까지" 기록을 100분의 1초로, 차는 그 기록을 세운 차의 물리 버전(MODEL)으로 적은 거예요. 그 밖의 것은 담지 않아요.
 * 첫 버전 때는 차를 적지 않았어요. 다른 차로 세운 기록은 견줄 수 없어서 길만 열고 isOld로 알려요.
 */
export interface Link { code: number; time?: number; isOld?: true }

export function parseLink(hash: string): Link | null {
  const [, code, time, model = '1'] = /^#(\d{1,6})(?:-(\d{1,6})(?:-(\d{1,2}))?)?$/.exec(hash) ?? [];
  if (!code) return null;
  return { code: Number(code), ...(time && (Number(model) === MODEL ? { time: Number(time) / 100 } : { isOld: true as const })) };
}

/** 친구와 달리는 방의 링크. `#room-ABCDE` 모양이에요. */
export const buildRoomLink = (room: string): string => `#room-${room}`;
export function parseRoomLink(hash: string): string | null {
  const room = /^#room-(\w+)$/i.exec(hash)?.[1].toUpperCase();
  return isRoom(room) ? room : null;
}

/** 시간은 화면에 보이는 숫자와 같게 버림해요. */
export const buildLink = ({ code, time }: Link): string => `#${code}${time === undefined ? '' : `-${toHundredths(time)}-${MODEL}`}`;

/** 같이 달리는 방에서 게임과 서버가 주고받는 말. 양쪽이 이 파일을 함께 써요. */

/** 말의 모양이나 차의 물리(car.ts의 MODEL)가 바뀌면 올려요. 열어 둔 옛 게임이 새 서버와 엉뚱한 말을 주고받거나, 빠르기가 다른 차끼리 겨루지 않게 해요. */
export const VERSION = 2;
/** 한 방에 모이는 사람 */
export const MOST = 8;
/** 출발을 누르고 달리기까지(초) */
export const COUNTDOWN = 4;
/** 자리를 알리는 간격(초) */
export const BEAT = 1 / 15;
/** 끊긴 사람의 자리를 맡아 두는 시간(초). 달리는 중이면 남은 사람이 기다리니 짧게, 모여 있을 때는
 *  휴대폰에서 메신저를 열어 링크를 보내고 와도 되게 길게 둬요. 휴대폰은 다른 앱을 보는 동안 연결을 끊어요. */
export const HOLD = { race: 20, room: 300 } as const;
const LONGEST_NAME = 10;
/** 방 번호에는 헷갈리는 글자(0 O 1 I L)를 안 써요. */
export const ROOM_LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const ROOM_LENGTH = 5;

/** 출발한 지 t초에 있던 자리: 길을 따라 s(m), 옆으로 lat(m), 길에서 돌아간 각 turn(rad), 길을 따라 가는 빠르기 along과 오른쪽으로 가는 빠르기 side(m/s), 브레이크(0 또는 1) */
export interface Mark { t: number; s: number; lat: number; turn: number; along: number; side: number; brake: number }
type Row = [t: number, s: number, lat: number, turn: number, along: number, side: number, brake: number];

/** 방에 있는 사람. time은 마지막 판에서 정상에 닿은 시간(초), isIn은 그 판을 달렸는지, isAway는 연결이 잠깐 끊겼는지예요. */
export interface Member { id: number; name: string; isIn: boolean; isAway: boolean; time: number | null }
export interface RoomView { room: string; code: number; host: number; isRacing: boolean; members: Member[] }

export type FromGame =
  | { kind: 'open'; version: number; name: string; code: number }
  | { kind: 'join'; version: number; name: string; room: string }
  | { kind: 'back'; version: number; room: string; key: string }
  | { kind: 'road'; code: number }
  | { kind: 'go' }
  | { kind: 'at'; row: Row }
  | { kind: 'end'; time: number }
  | { kind: 'leave' };

/** 못 들어간 까닭: 방이 없음, 자리가 없음, 게임이 옛것임, 서버가 꽉 참 */
export type Refusal = 'gone' | 'full' | 'old' | 'busy';
export type FromServer =
  | { kind: 'seat'; you: number; key: string }
  | ({ kind: 'room' } & RoomView)
  /** 출발. grid는 앞줄부터 차례로 선 사람이에요. */
  | { kind: 'go'; wait: number; grid: number[] }
  | { kind: 'at'; rows: [id: number, ...Row][] }
  | { kind: 'no'; why: Refusal };

const isNumber = (v: unknown, from: number, to: number): v is number => typeof v === 'number' && Number.isFinite(v) && v >= from && v <= to;
const isCode = (v: unknown): v is number => isNumber(v, 0, 999_999) && Number.isInteger(v);
const isVersion = (v: unknown): v is number => isNumber(v, 0, 1e6);
const ROOM = new RegExp(`^[${ROOM_LETTERS}]{${ROOM_LENGTH}}$`);
export const isRoom = (v: unknown): v is string => typeof v === 'string' && ROOM.test(v);
const LIMITS: readonly [number, number][] = [[0, 7200], [-300, 4000], [-60, 60], [-7, 7], [-100, 100], [-100, 100], [0, 1]];
const isRow = (v: unknown): v is Row => Array.isArray(v) && v.length === LIMITS.length && v.every((n, i) => isNumber(n, ...LIMITS[i]));

/** 이름에서 줄바꿈, 안 보이는 글자, 글의 방향을 뒤집는 글자를 빼고 짧게 해요. */
export function cleanName(name: string): string {
  return [...name.normalize('NFC').replace(/[\p{C}\p{Z}]+/gu, ' ').trim()].slice(0, LONGEST_NAME).join('').trim() || '손님';
}

/** 게임이 보낸 말. 모르는 모양이면 null이에요. */
export function parseFromGame(text: string): FromGame | null {
  let said: Record<string, unknown>;
  try { said = JSON.parse(text) as Record<string, unknown>; } catch { return null; }
  if (typeof said !== 'object' || said === null) return null;
  const { kind, version, name, code, room, key, row, time } = said;
  if (kind === 'open' && isVersion(version) && typeof name === 'string' && isCode(code)) return { kind, version, name: cleanName(name), code };
  if (kind === 'join' && isVersion(version) && typeof name === 'string' && isRoom(room)) return { kind, version, name: cleanName(name), room };
  if (kind === 'back' && isVersion(version) && isRoom(room) && typeof key === 'string' && key.length < 64) return { kind, version, room, key };
  if (kind === 'road' && isCode(code)) return { kind, code };
  if (kind === 'at' && isRow(row)) return { kind, row };
  if (kind === 'end' && isNumber(time, 1, 7200)) return { kind, time };
  if (kind === 'go' || kind === 'leave') return { kind };
  return null;
}

const round = (v: number, by: number) => Math.round(v * by) / by;
const clampTo = (v: number, [from, to]: readonly [number, number]) => Math.min(to, Math.max(from, v));
export const toRow = ({ t, s, lat, turn, along, side, brake }: Mark): Row =>
  [round(t, 100), round(s, 100), round(lat, 100), round(turn, 1000), round(along, 100), round(side, 100), brake].map((v, i) => clampTo(v, LIMITS[i])) as Row;
export const fromRow = ([t, s, lat, turn, along, side, brake]: Row): Mark => ({ t, s, lat, turn, along, side, brake });

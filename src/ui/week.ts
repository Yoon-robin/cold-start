/** 날짜가 곧 그날의 길 번호예요. */
export const dayCode = (d: Date): number => (d.getFullYear() % 100) * 10000 + (d.getMonth() + 1) * 100 + d.getDate();

export interface Day { code: number; name: string }

/** 오늘까지 일곱 날의 길. 오래된 날부터예요. */
export function listDays(now: Date): Day[] {
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i - 6);
    return { code: dayCode(d), name: i === 6 ? '오늘' : '일월화수목금토'[d.getDay()] };
  });
}

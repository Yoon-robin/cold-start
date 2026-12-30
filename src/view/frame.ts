/** 지금까지 바꾼 것이 화면에 나간 다음에 이어 가요. 뒤쪽 탭에서는 화면 갱신이 없으니 시간으로도 넘어가요. */
export const nextFrame = () => new Promise<void>((next) => { requestAnimationFrame(() => setTimeout(next)); setTimeout(next, 120); });

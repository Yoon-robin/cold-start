// 친구 방을 혼자 채워 볼 때 쓰는 흉내 운전자. 다른 도구에서 joinBot을 불러요. 방 서버(npm run party)와 게임을 먼저 켜요.
import { toMark } from '../src/net/follow.ts';
import { BEAT, toRow, VERSION, type FromGame, type FromServer } from '../src/net/protocol.ts';
import { Course, Drive, SPRINT } from '../src/sim/drive.ts';
import { botInput } from '../test/bot.ts';

/** 혼자서도 방을 채워 볼 수 있게, 시험용 운전자 하나를 방에 넣어요. 화면 없이 진짜로 달려서 자리를 알려요. from은 게임 주소, grip은 솜씨, early는 정상 이만큼(m) 앞에서 달리기 시작하는 거리예요. */
export function joinBot({ server = 'ws://localhost:5186/party', from = 'http://localhost:5183', room, name, grip = 0.4, early = 0 }: { server?: string; from?: string; room: string; name: string; grip?: number; early?: number }) {
  const socket = new WebSocket(server, { headers: { Origin: from } } as unknown as string[]), say = (message: FromGame) => socket.send(JSON.stringify(message));
  let code = 0, you = -1, timer: ReturnType<typeof setInterval> | undefined;
  const run = (slot: number, wait: number) => {
    clearInterval(timer);
    const drive = Drive.lineUp(new Course(code), slot), goAt = performance.now() + wait * 1000;
    if (early) { drive.road.extend(SPRINT, -SPRINT); Object.assign(drive.car, new Drive('sprint', drive.course, SPRINT - early).car); drive.spot = drive.road.locate(drive.car.x, drive.car.z, (SPRINT - early + 80) / 2); }
    let last = 0, isIn = false;
    timer = setInterval(() => {
      const clock = (performance.now() - goAt) / 1000;
      if (clock < 0) return;
      drive.started = true;
      for (; last < clock; last += 1 / 60) drive.step(botInput(drive, grip), 1 / 60);
      if (drive.outcome?.kind === 'crash') drive.recover(0);
      say({ kind: 'at', row: toRow(toMark(drive, clock)) });
      if (drive.outcome?.kind === 'finish' && !isIn) { isIn = true; say({ kind: 'end', time: drive.time }); }
    }, BEAT * 1000);
  };
  socket.onopen = () => say({ kind: 'join', version: VERSION, name, room });
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data as string) as FromServer;
    if (message.kind === 'seat') you = message.you;
    if (message.kind === 'room') { code = message.code; if (!message.isRacing) clearInterval(timer); }
    if (message.kind === 'go') run(message.grid.indexOf(you), message.wait);
    if (message.kind === 'no') throw new Error(`${name}이(가) 방에 못 들어갔어요: ${message.why}`);
  };
  return { leave() { clearInterval(timer); if (socket.readyState === WebSocket.OPEN) say({ kind: 'leave' }); socket.close(); } };
}

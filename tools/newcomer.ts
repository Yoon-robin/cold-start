// 처음 온 사람의 흉내로 여러 길을 달려요: node tools/newcomer.ts 첫길 길수 (다른 버전과 견주려면 ROOT=그 버전의 폴더, 운전 보조는 ASSIST=off|normal|high)
// 키를 켜고 끄기만 하고, 늦게 보고(0.25~0.35초), 한번 누르면 적어도 0.15~0.25초 누르고, 차 앞머리가 길을 볼 때까지 꺾어요.
const root = process.env.ROOT ? `file:///${process.env.ROOT}` : new URL("..", import.meta.url).href.slice(0, -1); const { Course, Drive } = await import(root + '/src/sim/drive.ts'); const { findNext, isTooFast } = await import(root + '/src/sim/notes.ts');
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a)); const [from, count] = process.argv.slice(2).map(Number);
const kinds = [['표지 보고 브레이크', 1, 0], ['빨개진 뒤 0.5초에야 밟음', 1, .5], ['가속만 뗌', 0, 0], ['늘 밟음', -1, 0]] as const;
for (const [name, brakes, late] of kinds) for (const [wait, hold] of [[.25, .15], [.35, .25]]) {
  let n = 0, firstMin = 0, done = 0, dist: number[] = [], causes: any = {};
  for (let i = from; i < from + count; i++) {
    const d = new Drive('sprint', new Course(i * 91 + 7)), q: any[] = []; if (process.env.ASSIST) d.assist = process.env.ASSIST; let steer = 0, since = 9, red = 0; n++;
    while (!d.outcome && d.time < 240) {
      const { car, spot, speed, road } = d, a = road.at(spot.s + 7 + speed * .8), aim = wrap(Math.atan2(a.x - car.x, car.z - a.z) - car.psi);
      const want = Math.abs(aim) < .07 ? 0 : Math.sign(aim); since += 1 / 60; if (want !== steer && since > hold) { steer = want; since = 0; }
      const [note] = findNext(road, spot.s, 1), hot = note && isTooFast(note, note.s - spot.s, speed); red = hot ? red + 1 / 60 : 0; const b = brakes >= 0 && red > late;
      q.push({ steer, isKey: true, throttle: b ? 0 : 1, brake: b && brakes > 0 ? 1 : 0 }); d.step(q.length > wait * 60 ? q.shift() : { steer: 0, throttle: 1, brake: 0 }, 1 / 60);
    }
   if (d.time >= 60 || d.outcome?.kind === 'finish') firstMin++; if (d.outcome?.kind === 'finish') done++; else causes[(d.outcome as any)?.cause ?? '시간'] = (causes[(d.outcome as any)?.cause ?? '시간'] ?? 0) + 1; dist.push(d.distance);
  }
  dist.sort((a, b) => a - b); console.log(name, `${wait}/${hold}`, `완주 ${done}/${n}`, `1분 버팀 ${firstMin}`, `가운데 거리 ${dist[n >> 1].toFixed(0)}`, JSON.stringify(causes));
}

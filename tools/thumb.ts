// 휴대폰 엄지의 흉내로 달려요. 핸들 단추를 누르기만 하는 사람과 밀어서 세기를 고르는 사람: node tools/thumb.ts 첫길 길수
import { Course, Drive } from '../src/sim/drive.ts'; import { findNext, isTooFast } from '../src/sim/notes.ts';
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a)), [from, count] = process.argv.slice(2).map(Number);
const cl = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
for (const [wait, hold] of [[.25, .15], [.35, .25]]) for (const [name, gain] of [['단추', 0], ['밀기 1.5', 1.5], ['밀기 2.5', 2.5], ['밀기 3.5', 3.5]] as const) {
  let done = 0, first = 0, wobble = 0, frames = 0; const t: number[] = [], dist: number[] = [], causes: any = {};
  for (let i = from; i < from + count; i++) {
    const d = new Drive('sprint', new Course(i * 91 + 7)), q: any[] = []; let steer = 0, goal = 0, px = 0, isOn = false, since = 9, was = 0;
    while (!d.outcome && d.time < 240) {
      const { car, spot, speed, road } = d, a = road.at(spot.s + 7 + speed * .8), aim = wrap(Math.atan2(a.x - car.x, car.z - a.z) - car.psi); since += 1 / 60;
      if (!gain) { const want = Math.abs(aim) < .07 ? 0 : Math.sign(aim); if (want !== steer && since > hold) { steer = want; since = 0; } }
      else { // 엄지는 hold마다 새로 겨누고, 겨눈 자리는 15% 빗나가요.
        if (since > hold) { goal = cl(aim * gain * (1 + .3 * (Math.sin(i * 7.1 + d.time * 31) * .5)), -1, 1); since = 0; if (!isOn && Math.abs(aim) > .07) { isOn = true; px = 49 * Math.sign(aim); } }
        // 누르면 끝까지 꺾인 데서 시작해, 엄지를 초당 450 px까지 밀어요. 엄지는 늘 3 px쯤 떨려요.
        if (isOn) { px = cl(px + cl(goal * 41 + 3 * Math.sin(d.time * 23 + i) - px, -7.5, 7.5), -49, 49); steer = cl(px / 41, -1, 1); if (Math.abs(steer) < .08) steer = 0; } }
      const [note] = findNext(road, spot.s, 1), hot = note && isTooFast(note, note.s - spot.s, speed);
      q.push({ steer, throttle: hot ? 0 : 1, brake: hot ? 1 : 0 }); d.step(q.length > wait * 60 ? q.shift() : { steer: 0, throttle: 1, brake: 0 }, 1 / 60);
      wobble += Math.abs(d.car.r - was); was = d.car.r; frames++;
    }
    const k = d.outcome?.kind; if (d.time >= 60 || k === 'finish') first++; if (k === 'finish') { done++; t.push(d.time); } else causes[(d.outcome as any)?.cause ?? '시간'] = (causes[(d.outcome as any)?.cause ?? '시간'] ?? 0) + 1; dist.push(d.distance);
  }
  t.sort((a, b) => a - b); dist.sort((a, b) => a - b);
  console.log(`${wait}/${hold} ${name}`.padEnd(20), `완주 ${done}/${count} 1분 ${first} 가운데 시간 ${t[t.length >> 1]?.toFixed(0)}초 거리 ${dist[count >> 1].toFixed(0)} 출렁임 ${(wobble / frames * 60).toFixed(2)}`, JSON.stringify(causes));
}

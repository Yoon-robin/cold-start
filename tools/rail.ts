// 난간에 비비며 달리면 어떻게 되는지 재요: node tools/rail.ts (다른 버전과 견주려면 ROOT=그 버전의 폴더)
// 차를 난간에 붙여 놓고 난간 쪽으로 꺾은 채 밟아요. 그리고 브레이크를 모르고 난간에 기대어 도는 얌체가 얼마나 빠른지 봐요.
const root = process.env.ROOT ? `file:///${process.env.ROOT}` : new URL('..', import.meta.url).href.slice(0, -1);
const { Course, Drive, steerAlong } = await import(root + '/src/sim/drive.ts'); const { placeAt } = await import(root + '/test/place.ts'); const { botInput } = await import(root + '/test/bot.ts');
const mid = (a: number[]) => a.sort((x, y) => x - y)[a.length >> 1];
const spots: any[] = [];
for (const code of [42, 1234, 777, 4242]) { const course = new Course(code); course.road.extend(3400); const all = course.road.samples;
  for (let i = 0; i < all.length - 90; i += 45) { const run = all.slice(i, i + 90); if (all[i].s > 150 && all[i].s < 2900 && all[i].rail && run.every((q: any) => q.rail === all[i].rail && q.tunnel < 0.05 && !q.ice)) spots.push({ course, s: all[i].s, side: all[i].rail }); } }
for (const v of [50, 80]) for (const steer of [0.4, 1]) {
  const rows: number[][] = [], hits: number[] = [];
  for (const { course, s, side } of spots) { const d = placeAt(course, s, 3.2 * side, v / 3.6, 'free', side * 0.06), row: number[] = []; let n = 0;
    for (let i = 1; i <= 180; i++) { d.step({ steer: steer * side, throttle: 1, brake: 0 }, 1 / 60); n += d.impacts.length; if ([30, 60, 120, 180].includes(i)) row.push(d.speed * 3.6); if (d.outcome) break; }
    if (row.length === 4) { rows.push(row); hits.push(n); } }
  console.log(`${v} km/h, 핸들 ${steer}`.padEnd(18), '.5/1/2/3초', [0, 1, 2, 3].map((k) => mid(rows.map((r) => r[k])).toFixed(0)).join(' '), `부딪힘 ${mid(hits)}번, 자리 ${rows.length}`); }
const gaps: number[] = []; let done = 0, n = 0;
for (let code = 300; code < 324; code++) { const run = (think: (d: any) => any) => { const d = new Drive('sprint', new Course(code)); while (!d.outcome && d.time < 400) d.step(think(d), 1 / 60); return d; };
  // 난간이 있으면 거기 붙어서 브레이크 없이 돌아요.
  const rider = run((d) => { const rail = d.road.at(d.spot.s + 12).rail, at = botInput(d); return rail ? { steer: steerAlong(d.road, d.car, d.spot.s, rail * 4.6), throttle: 1, brake: 0 } : at; });
  n++; if (rider.outcome?.kind === 'finish') { done++; gaps.push(rider.time - run((d) => botInput(d)).time); } }
console.log(`난간 타는 얌체: 완주 ${done}/${n}, 제대로 달린 것보다 ${gaps.length ? mid(gaps).toFixed(1) : '?'}초 (빼기면 얌체가 빨라요)`);

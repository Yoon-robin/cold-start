// 길가 눈에 빠질 때 얼마나 느려지는지 재요: node tools/edge.ts (다른 버전과 견주려면 ROOT=그 버전의 폴더)
// 곧은 길을 v km/h로 달리다 가장자리로 deg도 비스듬히 들어가요. 2초 동안 가속만 하거나, 길 쪽으로 꺾어 돌아와요.
const root = process.env.ROOT ? `file:///${process.env.ROOT}` : new URL('..', import.meta.url).href.slice(0, -1); const { Course, Drive } = await import(root + '/src/sim/drive.ts'); const { placeAt } = await import(root + '/test/place.ts');
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const spots: any[] = [];
for (const code of [42, 1234, 777, 4242]) { const course = new Course(code); course.road.extend(3400); const all = course.road.samples;
  for (let i = 0; i < all.length - 40 && spots.length < 400; i += 25) for (const side of [1, -1]) { const run = all.slice(i, i + 40); if (all[i].s > 150 && all[i].s < 2900 && run.every((q: any) => Math.abs(q.k) < .004 && q.rail !== side && q.tunnel < .05 && !q.ice)) spots.push({ course, s: all[i].s, side }); } }
const picks = spots.filter((_, i) => i % Math.max(1, Math.floor(spots.length / 14)) === 0); console.log('자리', spots.length, '고름', picks.length);
for (const v of [50, 80]) for (const [name, lat, deg, back] of [['바퀴만 걸침 3.7m', 3.7, 0, 0], ['가운데까지 4.4m', 4.4, 0, 0], ['3도로 빠짐', 3.3, 3, 1], ['8도로 빠짐', 3.3, 8, 1], ['12도로 빠짐', 3.3, 12, 1], ['18도로 빠짐', 3.3, 18, 1]] as const) {
  const rows: number[][] = [], lats: number[] = []; let returned = 0, n = 0;
  for (const { course, s, side } of picks) {
    const d = placeAt(course, s, lat * side, v / 3.6, 'free', side * deg * Math.PI / 180), row: number[] = []; let far = 0, home = 0;
    for (let i = 0; i < 180; i++) { const a = d.road.at(d.spot.s + 14), aim = wrap(Math.atan2(a.x - d.car.x, d.car.z - a.z) - d.car.psi); d.step({ steer: back ? Math.max(-1, Math.min(1, aim * 3)) : Math.max(-1, Math.min(1, wrap(d.road.at(d.spot.s).psi - d.car.psi) * 4)), throttle: 1, brake: 0 }, 1 / 60); far = Math.max(far, Math.abs(d.spot.lat)); if (!home && i > 10 && Math.abs(d.spot.lat) < 2.8) home = i / 60; if ([14, 29, 59, 119, 179].includes(i)) row.push(d.speed * 3.6); if (d.outcome) break; }
    n++; if (home) returned++; while (row.length < 5) row.push(d.speed * 3.6); rows.push(row); lats.push(far); }
  const mid = (a: number[]) => a.sort((x, y) => x - y)[a.length >> 1];
  console.log(`${v} km/h ${name}`.padEnd(26), '.25/.5/1/2/3초', [0, 1, 2, 3, 4].map((k) => mid(rows.map((r) => r[k])).toFixed(0)).join(' '), `가장 멀리 ${mid(lats).toFixed(1)}m`, back ? `돌아옴 ${returned}/${n}` : ''); }
// 뒤가 눈둑에 닿는 드리프트: 차 앞은 길 안쪽으로 25도, 가는 쪽은 바깥으로 4도.
for (const v of [50, 80]) { const rows: number[][] = []; let bad = 0;
  for (const { course, s, side } of picks) { const d = placeAt(course, s, 2.6 * side, v / 3.6, 'free', -side * 25 * Math.PI / 180), sp = v / 3.6, a = 29 * Math.PI / 180; d.car.vx = sp * Math.cos(a); d.car.vy = side * sp * Math.sin(a); const row: number[] = [];
    for (let i = 0; i < 120; i++) { d.step({ steer: side * .4, throttle: 1, brake: 0 }, 1 / 60); if ([14, 29, 59, 119].includes(i)) row.push(d.speed * 3.6); if (d.outcome) { bad++; break; } } while (row.length < 4) row.push(d.speed * 3.6); rows.push(row); }
  console.log(`${v} km/h 뒤가 눈둑에 닿음`.padEnd(26), [0, 1, 2, 3].map((k) => rows.map((r) => r[k]).sort((x, y) => x - y)[rows.length >> 1].toFixed(0)).join(' '), '사고', bad); }

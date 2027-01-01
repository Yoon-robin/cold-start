import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MODEL } from '../src/sim/car.ts';
import { formatTime } from '../src/ui/hud.ts';
import { buildLink, parseLink } from '../src/ui/link.ts';

test('링크는 길과 기록을 화면에 보이는 숫자 그대로 옮긴다', () => {
  assert.deepEqual(parseLink('#1234'), { code: 1234 });
  assert.equal(buildLink({ code: 1234 }), '#1234');
  for (const time of [174.7, 174.709, 61.239, 600.5, 152.29]) {
    const link = parseLink(buildLink({ code: 261223, time }));
    assert.equal(link?.code, 261223);
    assert.equal(formatTime(link!.time!), formatTime(time), `${time}`);
  }
});

test('모르는 모양의 주소는 읽지 않는다', () => {
  for (const hash of ['', '#', '#abc', '#1234567', '#1234-', '#1234-12a', '#1234-1234567', '#-1234', '#1234-174.7', '#1234-17470-', '#1234-17470-123', '#1234-17470-2-1', '#<b>1</b>']) assert.equal(parseLink(hash), null, hash);
});

test('기록을 링크로 여러 번 주고받아도 1/100초도 빨라지지 않는다', () => {
  // 150.14 × 100은 컴퓨터에서 15013.999…예요.
  assert.equal(buildLink({ code: 1234, time: 150.14 }), `#1234-15014-${MODEL}`);
  for (let hundredths = 12000; hundredths < 30000; hundredths++) {
    const link = buildLink({ code: 1234, time: hundredths / 100 });
    assert.equal(link, `#1234-${hundredths}-${MODEL}`);
    assert.ok(formatTime(hundredths / 100).endsWith(`.${String(hundredths % 100).padStart(2, '0')}`), link);
  }
});

test('예전 차로 세운 기록이 담긴 링크는 길만 열고, 시간은 견주지 않는다', () => {
  assert.deepEqual(parseLink('#1234-17470'), { code: 1234, isOld: true });
  assert.deepEqual(parseLink(`#1234-17470-${MODEL - 1}`), { code: 1234, isOld: true });
  assert.deepEqual(parseLink(`#1234-17470-${MODEL}`), { code: 1234, time: 174.7 });
});

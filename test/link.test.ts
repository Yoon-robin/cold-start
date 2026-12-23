import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatTime } from '../src/ui/hud.ts';
import { buildLink, parseLink } from '../src/ui/link.ts';

test('링크는 길과 기록을 화면에 보이는 숫자 그대로 옮기고, 예전 링크도 읽는다', () => {
  assert.deepEqual(parseLink('#1234'), { code: 1234 });
  assert.equal(buildLink({ code: 1234 }), '#1234');
  for (const time of [174.7, 174.709, 61.239, 600.5, 152.29]) {
    const link = parseLink(buildLink({ code: 261223, time }));
    assert.equal(link?.code, 261223);
    assert.equal(formatTime(link!.time!), formatTime(time), `${time}`);
  }
});

test('모르는 모양의 주소는 읽지 않는다', () => {
  for (const hash of ['', '#', '#abc', '#1234567', '#1234-', '#1234-12a', '#1234-1234567', '#-1234', '#1234-174.7', '#<b>1</b>']) assert.equal(parseLink(hash), null, hash);
});

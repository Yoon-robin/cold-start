# eye.mjs가 켜 둔 창으로 찍어 한 장(shots/eye/이름.jpg)에 붙여요. 날것은 shots/eye/raw/에 있어요. Pillow가 필요해요.
#   python tools/snap.py 이름 줄수 '[{"code":261231,"s":190,"eye":"hood","v":3,"name":"마을"}, …]' [폭 1920]
#     eye 시점, v 빠르기(m/s), lat 옆 자리(m), mode 달리는 방식, setup 찍기 전에 돌릴 코드, probe 값을 물을 코드
#     over 길에서 본 자리 '[[s,옆,높이],[볼 곳],화각]', car 차에서 본 자리 '[[오른쪽,위,뒤],[볼 곳],화각]'(eye를 chase로 두면 차의 겉이 보여요). 둘 다 글로 적어요
#     크게 보기: "setup":"rally.world.camera.setViewOffset(1440, 810, 왼쪽, 위, 576, 324)" (그 길의 둘째 장부터), 풀기는 clearViewOffset()
#   python tools/snap.py quit      창 끄기
import json, sys, urllib.request
from PIL import Image, ImageDraw, ImageFont
if sys.argv[1] == 'quit': print(urllib.request.urlopen('http://127.0.0.1:5299/quit').read().decode()); sys.exit()
name, cols, shots = sys.argv[1], int(sys.argv[2]), json.loads(sys.argv[3]); wide = int(sys.argv[4]) if len(sys.argv) > 4 else 1920
import socket, time
for _ in range(60):
    try: socket.create_connection(('127.0.0.1', 5299), 1).close(); break
    except OSError: time.sleep(.5)
got = json.loads(urllib.request.urlopen(urllib.request.Request('http://127.0.0.1:5299/', json.dumps({'shots': shots}).encode()), timeout=100).read())
if got.get('failed') or got['errors']: print('틀렸어요', got.get('failed'), got['errors'][:3])
font = ImageFont.truetype('malgun.ttf', 15); w = wide // cols; pics = []
for path, label in got['files']:
    im = Image.open(path).convert('RGB'); im = im.resize((w, round(im.height * w / im.width)), Image.LANCZOS)
    d = ImageDraw.Draw(im); box = d.textbbox((0, 0), label, font=font); d.rectangle((w - box[2] - 12, im.height - 24, w, im.height), fill='black'); d.text((w - box[2] - 6, im.height - 22), label, fill='white', font=font); pics.append(im)
if pics:
    h = pics[0].height; rows = -(-len(pics) // cols); out = Image.new('RGB', (w * cols, h * rows))
    for i, im in enumerate(pics): out.paste(im, (i % cols * w, i // cols * h))
    out.save(f'shots/eye/{name}.jpg', quality=90); print(f'shots/eye/{name}.jpg', got.get('took'), '초')

# 옛 그림 여덟, 새 그림 여덟, 진짜 사진 넷을 섞어 "사진 같은 순서"를 열여섯 번 물어요. 까닭과 읽는 법은 docs/REALISM.md에 있어요.
#   python tools/rank.py 묶음 옛것 새것      tools/real.mjs로 찍은 이름 둘. 여덟씩 나눠 묻고 브라우저를 안 써요
#   python tools/rank.py read 묶음 …        이미 물은 묶음을 (여럿이면 합쳐) 다시 읽기
# 진짜 사진은 reference/real/의 jpg(git 밖, 출처는 REALISM.md). 물은 그림과 답은 shots/rank/묶음/에 남아요. Pillow와 codex가 필요해요.
import json, os, random, re, shutil, subprocess, sys
from collections import defaultdict
from glob import glob
from PIL import Image

SCENES = ('start', 'lamp', 'dark', 'bend', 'plain', 'tunnel', 'hood', 'replay')
# 네 번(32쌍)으로는 거의 같은 그림도 25번과 16번을 오갔어요(188차례).
ROUNDS, AT_ONCE = 16, 8
BRIEF = '''첨부한 그림 {n}장(r01~r{n}, 붙인 순서대로)은 눈 내린 밤길을 담았어요. 어떤 것은 진짜 카메라로 찍은 사진이고 어떤 것은 컴퓨터 그림이에요. 몇 장이 진짜인지는 말하지 않아요.
파일을 읽거나 명령을 돌리지 말고 붙은 그림만 보고 답해요.
첫 줄: 진짜 사진일 것 같은 순서로 {n}장을 모두 한 줄에, 가장 사진 같은 것부터 쉼표로 (예: r07, r03, …). 동점 없이, 한 장도 빼지 않아요.
그다음 줄부터: 아래에서 위로 여덟 장마다 컴퓨터 그림이라고 본 가장 큰 까닭 하나를 "r07 — 까닭" 꼴로 짧게(20자 안팎), 이어서 위에서 여섯 장마다 그래도 걸리는 것 하나씩.
'''
folder = lambda name, turn: f'shots/rank/{name}/{turn}'


def ask(name, old, new):
    real = sorted(glob('reference/real/*.jpg'))
    if not real: sys.exit('reference/real/에 진짜 사진이 없어요. 출처는 docs/REALISM.md에 있어요')
    running = []
    for turn in range(1, ROUNDS + 1):
        out = folder(name, turn); os.makedirs(out, exist_ok=True)
        items = [(side, scene, f'shots/real/{version}/{scene}.jpg') for side, version in (('옛것', old), ('새것', new)) for scene in SCENES]
        items += [('진짜', str(i), path) for i, path in enumerate(real, 1)]
        # 이름까지 넣어야 다시 물을 때 순서가 달라져요. 늘 같은 순서면 자리 때문에 생긴 치우침이 합쳐도 안 지워져요.
        random.Random(f'{name}/{turn}').shuffle(items)
        key = {}
        for i, (side, scene, path) in enumerate(items, 1):
            picture = Image.open(path).convert('RGB'); picture.thumbnail((800, 600)); picture.save(f'{out}/r{i:02d}.jpg', quality=88)
            key[f'r{i:02d}'] = [side, scene]
        # 답을 아는 표는 묻는 폴더 밖에 둬요. 평가하는 쪽이 파일을 열어 볼 수도 있어요.
        with open(f'{out}.json', 'w', encoding='utf-8') as f: json.dump(key, f, ensure_ascii=False)
        command = [shutil.which('codex') or 'codex', 'exec', '--skip-git-repo-check', '-m', os.environ.get('JUDGE', 'gpt-6.3-astra'), '-s', 'read-only', '-c', 'windows.sandbox="unelevated"', '-c', 'approval_policy="never"']
        for r in key: command += ['-i', f'{r}.jpg']
        with open(f'{out}/codex.log', 'w', encoding='utf-8') as log:
            process = subprocess.Popen([*command, '-o', 'last.md', '-'], cwd=out, stdin=subprocess.PIPE, stdout=log, stderr=log)
        process.stdin.write(BRIEF.format(n=len(items)).encode()); process.stdin.close(); running.append(process)
        if len(running) == AT_ONCE or turn == ROUNDS:
            for process in running: process.wait(timeout=1200)
            running = []


def read(names):
    places, flaws, ahead, passed, pairs = defaultdict(lambda: defaultdict(list)), defaultdict(list), 0, 0, 0
    for name in names:
        for turn in range(1, len(glob(f'shots/rank/{name}/*.json')) + 1):
            with open(f'{folder(name, turn)}.json', encoding='utf-8') as f: key = json.load(f)
            with open(f'{folder(name, turn)}/last.md', encoding='utf-8') as f: text = f.read()
            order = next(found for line in text.splitlines() if len(found := re.findall(r'r\d\d', line)) >= len(key))
            if sorted(order) != sorted(key): sys.exit(f'{name}/{turn}: 순서에 빠지거나 겹친 그림이 있어요')
            at = {tuple(key[r]): i for i, r in enumerate(order, 1)}
            for (side, scene), place in at.items(): places[side][scene].append(place)
            ahead += sum(at['새것', scene] < at['옛것', scene] for scene in SCENES); pairs += len(SCENES)
            if min(place for (side, _), place in at.items() if side == '진짜') > 1: print(f'{name}/{turn}: 진짜 사진이 맨 앞이 아니에요. 못 가리는 평가니 빼고 다시 물어요')
            lowest = max(place for (side, _), place in at.items() if side == '진짜')
            passed += sum(side == '새것' and place < lowest for (side, _), place in at.items())
            for r, why in re.findall(r'(r\d\d)\s*[—–-]+\s*(.+)', text): flaws[key[r][0]].append(f'{key[r][1]}: {why.strip()}')
    for side in ('진짜', '옛것', '새것'):
        every = [p for list_ in places[side].values() for p in list_]
        print(f'{side} 평균 {sum(every) / len(every):.1f}등 ', ' '.join(f'{scene} {sum(p) / len(p):.0f}' for scene, p in places[side].items()))
    print(f'같은 장면에서 새것이 앞선 횟수 {ahead} / {pairs}, 진짜 사진을 한 장이라도 앞선 새 그림 {passed}')
    for side in ('옛것', '새것'):
        print(f'\n{side}에서 꼽힌 것'); print('\n'.join(f'  {flaw}' for flaw in sorted(flaws[side])))


if sys.argv[1] == 'read': read(sys.argv[2:])
else: ask(*sys.argv[1:4]); read([sys.argv[1]])

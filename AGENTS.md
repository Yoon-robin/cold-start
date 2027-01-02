# Cold Start

눈 오는 밤 고갯길을 달리는 브라우저 랠리 게임이에요. 길과 차와 나무는 코드로, 관중과 바위는 빌려 온 모델로 만들고, 엔진과 관중 소리는 진짜 녹음을 써요. 무엇이고 어떻게 켜는지는 [README.md](README.md)에 있어요. 보이는 글은 전부 한국어예요(답, 커밋, 문서, 주석).

## 무엇부터 읽나

일을 시작하면 [docs/LOOP.md](docs/LOOP.md)와 [docs/IMPROVEMENT_LOG.md](docs/IMPROVEMENT_LOG.md) 둘만 읽어요. 나머지는 그 일에 맞는 것만 열어요.

| 문서 | 무엇이 있나 | 언제 여나 |
|---|---|---|
| [docs/LOOP.md](docs/LOOP.md) | 넘지 않는 선, 일하는 순서, 전에 속은 것 | 늘 |
| [docs/IMPROVEMENT_LOG.md](docs/IMPROVEMENT_LOG.md) | 지금 상태, 할 일, robin에게 물을 것, 최근 차례 | 늘 |
| [docs/REALISM.md](docs/REALISM.md) | 사진과 견준 흠, 순위 묻는 법, 진짜 사진의 값 | 보이는 것을 고칠 때 |
| [docs/MOMENTS.md](docs/MOMENTS.md) | 조작·소리·기기·메뉴의 지금 값, robin이 이상하다고 하면 만질 자리 | 그 밖을 고칠 때 |
| [docs/COMPARE.md](docs/COMPARE.md) | 다른 레이싱 게임에는 있고 우리에게 없는 것 | 새 기능을 고를 때 |
| [docs/REFERENCES.md](docs/REFERENCES.md) | 다른 게임과 글에서 배워 넣은 생각 | 그 생각이 어디서 왔는지 볼 때 |
| [docs/HISTORY.md](docs/HISTORY.md) | 지난 차례에 고친 것과 버린 길. 맨 위에 찾아보기 | 같은 것을 또 고치려 할 때 |

## 어디에 적나

한 가지 사실은 한 곳에만 적어요. 다른 문서에서는 옮겨 적지 않고 가리켜요.

| 적을 것 | 곳 |
|---|---|
| 이번에 한 일과 버린 길 | IMPROVEMENT_LOG의 새 차례 |
| 다음에 할 일, robin에게 물을 것 | IMPROVEMENT_LOG |
| 보이는 것의 흠과 잰 값 | REALISM. 이어 붙이지 않고 그 칸을 바꿔요 |
| 조작·소리·기기의 잰 값 | MOMENTS. 마찬가지로 칸을 바꿔요 |
| 다른 게임에 견줘 모자란 것 | COMPARE. 넣으면 그 줄을 지워요 |
| 배운 생각과 그 출처 | REFERENCES |
| 일하는 규칙 | LOOP |
| 바뀐 조작과 기능, 빌려 쓴 것의 출처 | README |
| 도구 쓰는 법 | 그 파일의 맨 위 주석 |

`test/docs.test.ts`가 끊어진 링크, 없는 파일과 명령, 차례 번호의 어긋남, 길어진 기록, 새어 나간 PC 경로와 이메일을 잡아요.

## 명령

| 무엇 | 명령 |
|---|---|
| 켜기(5183) | `npm run dev` |
| 지난 버전 켜기(5184) | `node tools/old.mjs` |
| 올리기 전에 한 번에 확인 | `npm run check` (5분쯤, 개발 서버를 켜 두고) |
| 고른 것만 확인 | `node tools/check.mjs 타입 시험 빌드` |
| 기준 장면 찍기, 사진과 섞어 순위 묻기 | `node tools/real.mjs 이름`, `python tools/rank.py 묶음 옛것 새것` |
| 밤 화면의 밝기를 경기 영상과 같은 자로 재기 | `python tools/light.py 0,0,1,.7 그림들` |
| 고치는 동안 그 자리만 바로 찍기 | `node tools/eye.mjs`를 켜 두고 `python tools/snap.py 이름 줄수 '[{"s":300}]'` |
| 메뉴부터 완주까지 걷기, 이어지는 장면 | `node tools/look.mjs walk 이름`, `film`, `screens` |
| 상록수, 관중, 바위 다시 굽기(원본은 그 파일의 맨 위 주석) | `node tools/trees.mjs`, `node tools/people.mjs`, `node tools/rocks.mjs` |
| 출발부터 다시 보기까지 소리를 넣은 영상 | `node tools/reel.mjs 이름` |

명령은 Git Bash 기준이에요. 브라우저를 여는 도구는 한 번에 하나만 돌려요. 소리는 도구가 꺼요. `handover/` 폴더가 있는 PC라면 배포와 그 PC의 이야기는 거기에 있어요.

# Cold Start

눈 오는 밤 고갯길을 달리는 브라우저 랠리 게임이에요. 그림·소리·길을 모두 코드로 만들어요. 무엇이고 어떻게 켜는지는 [README.md](README.md)에 있어요. 보이는 글은 전부 한국어예요(답, 커밋, 문서, 주석).

## 어디에 무엇이

| 문서 | 무엇 | 언제 읽나 |
|---|---|---|
| [docs/LOOP.md](docs/LOOP.md) | 일하는 규칙, 넘지 않는 선, 확인하는 법 | 일을 시작할 때마다 |
| [docs/REALISM.md](docs/REALISM.md) | 진짜 사진과 견준 점수, 티가 나는 곳의 차례 | 보이는 것을 고칠 때 |
| [docs/MOMENTS.md](docs/MOMENTS.md) | 조작·소리·기기·메뉴의 잰 값 | 그 밖을 고칠 때 |
| [docs/IMPROVEMENT_LOG.md](docs/IMPROVEMENT_LOG.md) | 지금 상태, 최근 차례, 다음에 볼 것 | 일을 시작할 때마다 |
| [docs/HISTORY.md](docs/HISTORY.md) | 1~175차례에 고친 것과 까닭 | 같은 것을 또 고치려 할 때 찾아봐요 |
| [docs/REFERENCES.md](docs/REFERENCES.md) | 다른 게임에서 배운 것, 만들 후보 | 새 기능을 고를 때 |

한 가지 사실은 한 곳에만 적어요. 잰 값은 REALISM이나 MOMENTS에, 한 일은 IMPROVEMENT_LOG에, 규칙은 LOOP에요.

## 명령

`npm run dev`(5183), `npx tsc --noEmit`, `npm test`, `npm run build`(1 MB 아래), `node tools/look.mjs walk 이름`, `node tools/real.mjs 이름`. 브라우저를 여는 것은 한 번에 하나만, 소리는 꺼요.

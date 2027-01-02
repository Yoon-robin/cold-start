# 진짜처럼 보이는가

보이는 것은 우리의 지난 버전이 아니라 **진짜 밤 경기의 영상과 사진**과 견줘요. 여기에는 지금 꼽히는 흠, 재는 법, 진짜 사진에서 잰 값을 둬요. 규칙은 [LOOP.md](LOOP.md), 지난 점수는 [HISTORY.md](HISTORY.md)에 있어요.

## 지금 (213차례)

아직 사진에 못 미쳐요. 진짜 사진 넷과 섞어 "사진 같은 순서"로 줄 세우면 진짜가 늘 앞의 네 자리(평균 2.5등)를 차지하고, 한 장이라도 앞선 우리 그림은 없어요. 가장 낮은 것은 차가 크게 보이는 장면이에요(`mixed`의 replay 19등).

묶음마다 지금 어디까지 왔는지예요. 차례마다의 점수는 [HISTORY](HISTORY.md)에 있어요.

- **보닛에서 본 눈길(`snow`)**은 205차례(128번)와 207차례(256번에 164번)에 나아졌어요. 205차례에는 앞차가 눈을 뒤집어썼고, 207차례에는 매끈하던 눈둑이 부스러진 덩어리가 됐어요. 212차례에 밤의 빛을 통째로 바꿨고(104번), 213차례에는 그 빛을 받은 눈이 하얗게 뭉개지지 않게 됐어요(115번).
- **마을(`village`)**은 206차례에 까만 상자 같던 벽과 붉게 번지던 십자가를 고쳐 77번 앞섰지만, 80번을 못 넘어 그대로예요.
- **밖에서 본 차(`replay`)**는 193차례(113번)와 198차례(92번)에 이어 212차례(99번)에도 나아졌어요. 등이 마주 볼 때 하얗게 번지고, 똑같은 흰 점 넷이라는 말이 없어졌어요. 213차례(256번에 154번)는 그대로예요. 난간이 번쩍인다는 말은 16번에서 1번이 됐어요.
- **숲(`woods`)**은 190차례(86번)에 이어 208차례(256번에 218번)에 크게 나아졌어요. 그 사이 여섯 번은 나무 하나하나를 고쳐도 그대로였는데, 키가 비슷한 나무끼리 무리 짓고 맨줄기를 길게 하고 길가에 어린나무를 세우니 움직였어요.
- **절개지(`rocks`)**는 192차례(97번)에 이어 207차례(86번)에도 나아졌어요. 길가의 눈둑이 사진처럼 부스러진 덩어리가 됐어요.
- **관중(`crowd`)**은 192차례(105번)에 이어 209차례(167/256)에도 나아졌어요. 어깨를 맞대고 뭉치게만 했을 때는 그대로(61번)였고, 발밑의 눈을 허물고 까만 옷이 빛을 되비추게 하니 움직였어요.
- **운전석(`road`)**은 188차례에 나아졌고(86번) 그 뒤로 그대로예요(209차례 75번, 210차례 66번).

찌그러진 차(189)는 아직 안 물었어요. 진짜 사진 넷이 모두 보통 차라, 랠리차와 종류가 달라서 밀리는 몫도 섞여 있어요. 그래서 빛은 순위보다 아래의 "진짜 경기 영상"에서 잰 값을 먼저 봐요.

꼽힌 흠을 많이 꼽힌 차례로 적어요. 위에서부터 고치고, 다시 재면 표를 통째로 바꿔요. "어디서"는 `tools/real.mjs`에 적힌 묶음(`road`, `woods`, `mixed`, `crowd`, `rocks`, `snow`, `replay`, `moon`)과 장면 이름(bend, hood, lamp 들)이에요.

| # | 무엇 | 어디서 | 진짜는 |
|---|---|---|---|
| 1 | 소나무의 꼭대기와 수관 모양이 넷뿐이라 되풀이돼 보이고(128번에 13번), 긴 맨줄기가 곧고 굵기가 고르다고 해요(16번. 굽이와 굵기를 다르게 해도 그대로였어요). 키와 빽빽함은 208차례에 고쳤어요 | `woods`의 hood, start | 수관이 저마다 한쪽이 비거나 기울어요. 맨줄기에 남은 마른 가지는 다음에 사진으로 확인해요 |
| 2 | 등의 번짐이 둥글고 고르게 퍼지고, 달의 번짐과 닮았어요(28번). 마주 보는 등의 번짐도 둥글고 고르대요(213차례에 256번에 16번) | `woods`와 `snow`의 lamp, plain, `replay`의 start, bend | 번짐은 빛 받은 눈송이 수천 개예요. 크기가 제각각이고 몰린 데와 빈 데가 뚜렷해요 |
| 3 | 관중의 발이 아직 눈 위에 떠 보이고(9번), 자세와 체형이 되풀이돼요(8번). 까만 옷이 모이면 한 덩어리로 뭉쳐요(5번. 진짜는 눈의 1/20 밝기인데 우리는 1/110이에요). 간격은 209차례에 고쳤어요. 불꽃은 210차례에 안 꼽히게 됐어요(열둘 가운데 열 → 0번) | `crowd`의 bend, dark, plain | 발은 눈에 잠기고 발밑이 어두워요. 몇은 서로 보며 이야기해요 |
| 4 | 바위에 얹힌 눈이 크림을 바른 듯 매끈하고, 바위와 눈의 경계가 딱딱해요. 절개지 밑의 높은 눈벽은 213차례에 거칠어졌어요. 차도 옆의 낮은 눈둑은 207차례에 부스러진 덩어리가 됐어요. 달밤에는 덩어리 명암이 0.2로 사진(0.13)보다 세요 | `snow`의 tunnel, `rocks`의 start, bend, `replay`의 bend | 눈은 턱에 두껍게, 가파른 데는 얇게 얹히고 바위 밑으로 스며들어요 |
| 5 | 차체가 각지고 표면이 매끈한 플라스틱 같아요(213차례에 19번). 바퀴가 눈과 만나는 데가 떠 보여요(17번) | `replay`의 tunnel, hood, `snow`의 replay | 판마다 비침이 어긋나고 눈과 때가 얼룩져요 |
| 6 | 깜깜한 데서 미끄러질 때의 눈가루가 아직 반투명한 막이나 연기 같아요(213차례에 19번) | `replay`의 dark, plain | 바퀴 뒤는 거의 안 비치고, 위 끝만 깃털처럼 갈라져요 |
| 7 | 눈길이 보닛 앞에서 방사형으로 고르게 늘어나요(`snow`에서 36번). 셔터를 짧게(200차례), 결을 길게(204차례) 해 봤지만 둘 다 크게 밀렸어요. 천천히 달리는 마을에서는 바퀴 자국이 붓질 같아요 | `snow`의 start, tunnel, `road`의 plain | 자국은 끊기고 겹치고, 가장자리에 부스러기가 있어요. 다져진 데와 덜 다져진 데의 밝기가 달라요 |
| 8 | 마을의 집과 교회가 모형처럼 반듯해요. 벽이 까만 상자라는 말은 206차례에 없어졌어요(7 → 0번) | `village`의 tunnel, hood, start | 지붕선이 처지고 벽에 덧댄 데가 있어요. 집 둘레에 창고, 차, 장작, 치운 눈이 어질러져 있어요 |
| 9 | 보닛 위 보조등 네 개가 새까만 반원으로 뭉치고 서로 똑같아요(`snow`에서 5번) | `snow`의 lamp | 아직 사진으로 안 쟀어요 |
| 10 | 핸들과 대시보드에 결이 안 보여 한 덩어리 같아요. 장갑은 209차례에 천과 가죽으로 나뉘었고, 아직 밋밋하대요(2번) | `woods`와 `road`의 lamp, dark | 까만 고무와 플라스틱도 창에서 드는 빛에 닳은 자리가 드러나요. 롤케이지는 칠해져 있고 바닥과 부품은 알루미늄이 드러나요 |
| 11 | 난간 기둥이 자로 잰 듯 고르게 서 있어요 | `replay`의 bend, lamp | 간격은 진짜도 고르지만, 눈에 묻히거나 휜 곳이 섞여 끊겨 보여요 |

달밤의 진짜 눈길 사진은 아직 못 찾았어요.

## 재는 법

1. **진짜 사진부터 찾아 재요.** 고치려는 장면의 사진을 Wikimedia Commons에서 찾아 자리마다 밝기와 색을 적어요. 사진은 저장소와 게임에 옮기지 않고 보고 재기만 해요.
2. **찍어요.** `node tools/real.mjs 이름 [묶음]`. 묶음 `road`는 버전끼리 견주는 자라 늘 같은 여덟 장면이에요. 그 차례에 바꾼 것이 크게 보이는 묶음(`woods`, `village`, `mixed`, 관중은 `crowd`, 절개지는 `rocks`, 눈길은 `snow`, 밖에서 본 차는 `replay`, 달 그림자는 `moon`)도 하나 더 찍어요. 지난 버전은 `node tools/old.mjs`로 켜고 `URL=http://localhost:5184`를 앞에 붙여 찍어요.
3. **섞어서 물어요.** `python tools/rank.py 묶음 옛것 새것`. 옛것 여덟, 새것 여덟, 진짜 사진 넷(`reference/real/`)을 차례를 바꿔 열여섯 번 섞고, 게임인지조차 모르는 평가자에게 "사진 같은 순서"로 줄 세우게 해요.
4. **읽어요.**
   - 진짜 사진이 맨 앞이 아니면 평가하는 쪽이 못 가리는 것이니 버려요.
   - 바꾼 것이 크게 보이는 묶음에서 새것이 앞선 횟수가 128번 가운데 80번은 넘어야 나아진 거예요. 48~80번은 그대로, 그 아래는 나빠진 거예요. 아슬아슬하면 이름을 바꿔 한 번 더 묻고 `python tools/rank.py read 묶음 묶음`으로 합쳐 봐요. `road`는 그대로이기만 하면 돼요.
   - 진짜 넷이 늘 앞서면 새것과 옛것의 평균은 12.5를 가운데 두고 오르내려요. 진짜에 얼마나 가까운지는 **진짜보다 앞선 새 그림의 수**로 봐요.
   - 너무 좋거나 나쁘면 **같은 지난 코드를 두 번 찍어** 서로 물어요(205차례). 64번 언저리면 그 묶음을 믿어요.
   - 꼽힌 까닭을 모아 위의 표를 바꿔요.

점수를 올리려고 못 달리게 만들면 안 돼요. 전조등 안의 길과 굽이 표지가 읽히는지를 사진으로 봐요.

## 재는 법에서 배운 것

- **또렷하게 하면 숨었던 흠이 보여요**(213차례). 차를 가리던 막을 옅게 하니 눈으로는 더 나아 보였는데, 보조등 넷이 똑같은 흰 점으로 드러나 128번에 55번으로 밀렸어요. 크게 오려 본 그림과 작게 본 그림을 둘 다 봐요.
- **견주는 사진이 같은 종류인지부터 봐요**(212차례). 섞는 사진 넷이 모두 보통 차의 밤길이라, 스무 차례 넘게 랠리차에 승용차의 누런 하향등을 달고 눈벽이 타지 않게 누르고 있었어요. 물건을 아무리 고쳐도 "완성도가 떨어져 보인다"는 말이 나온 까닭이에요. 밤 경기 영상을 재고서야 보였어요.
- **밤의 빛을 바꾸면 새벽도 따로 봐요**(212차례). 밤에 맞춘 등을 새벽에도 그대로 켜니 눈밭이 고르게 하얘져 128번에 42번만 앞섰어요. 세 하늘(달밤, 눈 오는 밤, 새벽)의 등수를 나눠 읽으니 새벽만 밀려 있었어요.
- **나란히 놓고 고르게 하면 속아요**(176차례). 진짜 사진을 옆에 두고 짝지어 물으니 23대 1로 이겼는데, 같은 그림을 섞어 줄 세우니 9.4등에서 11.6등으로 밀렸어요. 무늬 하나가 사진과 닮아서 끌린 거예요.
- **한 장씩 "사진일 확률"을 물으면 흔들려요**(175차례). 같은 그림의 점수가 5점 넘게 오르내렸어요.
- **네 번으로도 모자라요**(188차례). 거의 같은 그림이 32번 가운데 25번에서 16번으로 오갔고, 128번을 견주니 딱 반이었어요. 그래서 열여섯 번 물어요.
- **가장 거슬리던 것을 고치면 다음 것이 꼽혀요**(188차례). 나무는 좋아졌는데 꼽힌 횟수는 24 → 54번으로 늘었어요. 눈발과 길이 안 거슬리게 된 탓이에요. 나빠졌는지는 그것이 크게 보이는 묶음을 따로 물어서 가려요.
- **밝히면 어둠이 가리던 것이 드러나요**(198차례). 새벽 하늘만 사진처럼 밝히니 나무와 산이 오려 붙인 그림자로 보여 128번에 19번만 앞섰어요. 공기와 산등성이와 먼 눈까지 고치고서야 80번이 됐어요. 빛을 바꾸면 그 빛에 비치는 것을 모두 봐요.
- **흐림을 걷어도 가리던 것이 드러나요**(200차례). 해 질 녘의 진짜 사진은 하나도 안 흘러서 새벽의 셔터를 짧게 했더니, 뭉개졌다는 말은 사라지고 나무가 종이 같다는 말이 두 배가 돼 128번에 22번만 앞섰어요. 진짜와 같게 하는 고침도 가려진 흠을 먼저 고친 다음이에요.
- **모양이 이상하다는 말의 까닭이 빛일 수 있어요**(201차례). 나무가 "검은 종이 같다"고 해서 모양만 다섯 번 고쳤는데, 밝기를 재 보니 가운데가 진짜의 반도 안 됐어요. 눈밭이 되비추는 빛을 맨땅만큼만 주고 있었어요. 모양을 고치기 전에 진짜와 밝기부터 견줘요.
- **빛을 걷어도 가리던 것이 드러나요**(202차례). 가로등의 둥근 번짐을 사진에 맞춰 걷으니 번짐을 꼽는 말은 32번에서 1번으로 없어졌는데, 그 빛에 묻혀 있던 나무가 드러나 128번에 22번만 앞섰어요. 하나씩 되돌려 물으니 가장 큰 까닭은 번짐이 아니라 등의 하얀 심지를 너무 작게 줄인 것이었어요. 같은 밤 사진도 오래 열어 찍은 것과 길에 서서 찍은 것은 번짐이 두 배 넘게 달라요. 한 장에 맞추지 말고 여러 장의 사이에 둬요.
- **멈춰 놓고도 그런지부터 봐요**(203차례). "윤곽이 뭉툭한" 소나무를 고치려고 사진과 재 보니 모양은 멀쩡했고, 달릴 때의 흐림이 가장자리를 끊고 있었어요. 달리는 장면에서 꼽힌 것은 차를 세워 한 번 더 찍어 봐요.
- **움직임의 흠은 순위에 안 보여요**(203차례). 톱니로 끊기던 가장자리를 없앴는데 256번에 125번으로 그대로였어요. 멈춘 사진을 작게 놓고 견주는 물음이라, 크게 오려 본 그림과 움직이는 화면으로 따로 봐요.
- **흐르는 화면은 흐림까지 합쳐서 재요**(204차례). 진짜 눈길의 결이 길게 이어지기에 우리 결(1.3 m)도 길게 이었더니 128번에 38번만 앞섰어요. 달릴 때의 흐림이 이미 결을 이어 놓고 있어서, 더 길게 그린 결은 "방사형으로 고르게 늘어진" 줄이 됐어요. 앞뒤로 이어지는 정도를 잰 값은 처음부터 진짜와 비슷했어요. 눈과 숫자가 다르면 고치기 전에 까닭부터 찾아요.
- **여러 장을 겹치면 숨은 흠이 나와요**(204차례). 사진 모드가 스물네 장을 겹쳐 낱알을 지우니, 늘 깔려 있던 어두운 가로줄이 드러났어요. 틈 그늘이 198차례부터 길에 긋던 줄이에요.
- **열여섯 번 물어도 짝은 여덟뿐이에요**(205차례). 새것이 122번, 128번 앞서기에 의심스러워 같은 지난 코드를 두 번 찍어 물으니 57번이었어요. 그런데 장면마다 보면 3번에서 13번까지 쏠려 있어서, 128번을 서로 다른 128번의 증거로 세면 안 돼요. 여덟 장면이 모두 한쪽으로 기울었을 때 믿어요.
- **하나하나가 아니라 짜임이 문제일 수 있어요**(208차례). 나무가 되풀이돼 보인다고 해서 가지와 눈을 여섯 번 고쳤는데 순위는 그대로였어요. 숲 사진에서 나무끼리 얼마나 다른지를 재 보니, 진짜는 키가 거의 같은 무리이고 우리는 그루마다 제멋대로였어요. 무리 짓게 하니 한 번에 나아졌어요. 그 자리에서 가장 많이 꼽히는 것이 안 풀리면 한 단계 멀리서 봐요.
- **순위가 그대로여도 그 흠은 고쳐졌을 수 있어요**(210차례). 불꽃을 새로 그린 뒤에도 66/128이었지만, 그 장면에서 불꽃을 꼽은 말이 열둘 가운데 열에서 0이 됐어요. 여덟 장면 가운데 하나만 바꿨으면 등수가 아니라 그 장면의 말을 세요.
- **종류가 다른 사진과 섞으면 엉뚱한 것이 이겨요**(177차례). 밝은 터널은 눈길 사진들 사이에서는 밀렸는데, 진짜 터널 넷과 섞으니 진짜 바로 다음이었어요. 하늘도 같은 것끼리 섞어요.
- **작은 고침은 순위에 안 보여요**(178, 180차례). 그 장면에서 가장 크게 보이는 것을 바꿔야 등수가 움직여요. 작은 고침은 그 흠이 꼽힌 횟수로 봐요.
- **평가자가 적은 까닭이 진짜 까닭과 다를 수 있어요**(178차례). 여러 가지를 바꿔 밀렸으면 하나씩 되돌려 다시 물어요.
- **평가자에게 주는 진짜 사진은 구석까지 봐요**(182차례). 밤 사진 둘에 사진 보기 단추가 같이 찍혀 있었어요. 잘라 내고 다시 물어도 진짜는 1~4등이었지만, 모르고 두면 엉뚱한 단서가 돼요.
- **한쪽에서 좋은 것이 다른 쪽에서는 가려요**(183차례). 뒤로 말려 오르는 눈가루는 길가에서 보면 진짜 같은데(28/32), 뒤따르는 운전석에서는 겹겹이 쌓여 앞차를 통째로 가렸어요(11/32). 앞차만 낮추니 62/64가 됐어요. 바꾼 것이 보이는 묶음을 모두 물어요.
- **평가자가 잘 보이는 것을 좋아해도 밤은 어두워요**(174차례). 진짜 밤은 등 밖이 까매요.

## 진짜 사진에서 배운 것

| 사진 | 무엇을 배웠나 |
|---|---|
| [눈길 밤 운전, 오리건](https://commons.wikimedia.org/wiki/File:Night_driving_conditions.jpg) | 위쪽 6할이 까매요. 눈은 달려가는 한 점에서 사방으로 뻗어요. 길은 줄로 흘러요 |
| [어두운 숲길](https://commons.wikimedia.org/wiki/File:Driving_in_dark_road.jpg) | 전조등이 닿는 데만 보이고 나무는 뿌리께만 보여요. 보닛은 거의 까매요 |
| [눈보라 속 밤길, 미국 국립공원청](https://commons.wikimedia.org/wiki/File:Winter_storm_night_driving_conditions_(49705458698).jpg) | 전조등 바로 앞의 눈은 굵고 짧고 노란 줄이고 저마다 길이와 밝기가 달라요. 먼 눈은 가늘고 어두워요. 어둠에 낟알이 깔려요 |
| [눈보라, 콜로라도](https://commons.wikimedia.org/wiki/Special:MediaSearch?type=image&search=night+driving+snow) | 보닛은 까만 윤곽만 있고 초점이 나가 있어요 |
| 터널 넷: [모스크바](https://commons.wikimedia.org/wiki/File:Driving_in_the_tunnel,_Moscow,_Russia.jpg), [브리즈번](https://commons.wikimedia.org/wiki/File:Driving_in_Clem_Jones_Tunnel.jpg), [크레타](https://commons.wikimedia.org/wiki/File:202610_Driving_on_Crete_173.jpg), [글렌우드](https://commons.wikimedia.org/wiki/File:Glenwood_Springs_and_Glenwood_Canyon,_CO_8-27-12_(8006897106).jpg) | 벽이 천장보다 1.4~3.7배 밝아요. 가까운 벽이 먼 벽보다 밝아요. 벽은 셋이 밋밋하고 하나만 물때가 있어요. 배관과 연석도 벽과 같은 빛을 받아요. 대시보드까지 누렇게 물들어요 |
| 해 질 녘 눈길 둘: [키르케네스 E6](https://commons.wikimedia.org/wiki/File:E6_kirkenes_Begin.jpg), [노르카프에서 돌아오는 길](https://commons.wikimedia.org/wiki/File:2002_The_way_back_from_Nordkapp.jpg) | 길가의 눈은 (99,108,130)과 (95,92,114)로 빨강이 파랑의 0.76~0.87배예요. 하늘이 눈보다 밝고, 먼 눈밭은 하늘빛에 잠겨요. 집 벽은 (46,52,63)으로 까맣게 남아요 |
| 동트기 전 넷: [푸른 시간](https://commons.wikimedia.org/wiki/File:Blue_Hour_-_Flickr_-_FerTravelPhoto.jpg), [프론하우젠 첫눈](https://commons.wikimedia.org/wiki/File:Fronhausen-Sichertshausen_(Germany),_first_snow_in_November_2015-11-22_(12).JPG), [오이먀콘](https://commons.wikimedia.org/wiki/File:After_sunset_..._near_Oymyakon_in_Yakutia_.._-_Flickr_-_Maarten_Takens.jpg), [스웨덴 겨울 길](https://commons.wikimedia.org/wiki/File:Winter_road_in_Sweden.jpg) | 하늘이 눈보다 2~4배 밝아요(키르케네스는 하늘 152~165, 눈 75~83). 눈은 빨강이 파랑의 0.65~0.87배로 고르게 푸르러요. 살구빛은 지평선 바로 위의 좁은 띠뿐이고 위로 갈수록 짙은 파랑이에요 |
| 전나무 둘: [눈 덮인 가문비나무](https://commons.wikimedia.org/wiki/File:Snowy_spruce_trees_(53460520806).jpg), [튀링겐 숲](https://commons.wikimedia.org/wiki/File:Norway_spruce_(Picea_abies),_near_Gehlberg,_Thuringian_Forest,_Germany,_March_21st_2018_02.jpg) | 폭이 위에서 아래로 매끈하게 늘어 밑폭이 키의 0.22~0.28배예요. 층이 따로 안 보여요. 하늘이 164일 때 나무 안의 밝기는 10/50/90%가 6/51/157이에요 |
| 눈 덮인 소나무 넷: [안개 속](https://commons.wikimedia.org/wiki/File:In_the_fog_(3233485377).jpg), [회색 하늘 앞](https://commons.wikimedia.org/wiki/File:Talvipuu.JPG), [늙은 소나무](https://commons.wikimedia.org/wiki/File:Ketkon_vanha_m%C3%A4nty.JPG), [길가의 줄](https://commons.wikimedia.org/wiki/File:20171203Pinus_sylvestris9.jpg) | 수관을 키 240점으로 놓고 재면 속에 비친 하늘이 7~18%, 성긴 한 그루는 35%예요(우리는 17~27%). 하늘이 181~216일 때 나무의 가운데 밝기는 83~107이에요. 눈은 뭉치의 윗면에만 얹히고, 뭉치는 아래로 처져요 |
| [베란다의 등 셋, 브라스타드](https://commons.wikimedia.org/wiki/File:Three_lamps_on_a_veranda_in_Brastad_1.jpg) | 밤의 창은 고른 판이 아니에요. 등이 있는 자리만 197~250으로 하얗게 타고, 창 가운데는 66~91, 구석은 39~59예요. 창마다 달라요. 둘레의 나무 벽은 14예요 |
| [두 손으로 쥔 핸들](https://commons.wikimedia.org/wiki/File:Ten_and_Two.jpg), [장갑 없는 손](https://commons.wikimedia.org/wiki/File:Woman_hand_steering_wheel_(Unsplash).jpg) | 차 안의 빛은 창에서만 들어요. 대시보드 윗면은 밖의 8할까지 밝은데 바로 아래 앞면은 1할이에요. 부품마다 테두리가 빛나지 않아요. 손가락은 테를 감고 엄지는 테를 따라 누워요 |
| 눈길의 i20 랠리차 둘: [스웨덴 랠리 2018](https://commons.wikimedia.org/wiki/File:Hyundai_vinner_Rally_Sweden_2.jpg), [랠리1 2025](https://commons.wikimedia.org/wiki/File:Hyundai_i20_Rally1_2025.jpg) | 지붕이 뒷바퀴를 지나 뒤까지 이어지고 뒷유리가 서 있어요. 칠은 번들거리지 않는 은청색(161,180,205)과 감색(44,54,70)이고 빨강은 가는 선이에요. 휠은 짙은 회색(80,83,91), 타이어는 (34,39,49)예요. 눈이 223일 때 범퍼 바로 밑은 34~45로 까맣고, 반 미터 밖은 거의 눈 그대로예요. 펜더 뒤와 문턱에 눈이 뭉쳐 있어요 |
| 랠리차 실내 셋: [임프레자 WRC 2006](https://commons.wikimedia.org/wiki/File:Petter_Solberg_-_2006_Rally_Argentina_3.jpg), [DS3 WRC](https://commons.wikimedia.org/wiki/File:Geneva_MotorShow_2013_-_Citroen_DS3_WRC_center_console.jpg), [사트리아 네오](https://commons.wikimedia.org/wiki/File:Proton_Satria_Neo_Rally_Car_interior_-_2011_Tokyo_Auto_Salon.jpg) | 대시보드는 무광 스웨이드나 거친 플라스틱이고 계기판 위만 둥글게 솟아요. 앞 모서리는 각지지 않고 말려 있어요. 핸들은 손이 닿는 아래와 옆만 닳아 허옇게 떠요. 금속이 번쩍이는 데는 나사와 파이프 끝뿐이에요 |
| 랠리차 실내 셋의 밝기(같은 사진에서, 209차례) | 사진마다 창밖을 1로 놓고 보면 대시보드 0.07, 장갑 0.03, 바지 0.03이에요. 까만 가죽과 천도 0이 되지 않아요. 208차례의 우리 장갑은 0.002, 소매는 0이었어요 |
| 레이싱 장갑 둘: [쥔 손](https://commons.wikimedia.org/wiki/File:Puma_Furio_Gloves_-_Genggam.JPG), [검은 장갑](https://commons.wikimedia.org/wiki/File:RMMR081722-23867_(52303122784).jpg) | 손목 덮개가 나팔처럼 벌어져 소매를 덮고 띠가 둘려 있어요. 손목과 손등에 가로 주름이 모여요 |
| 눈보라 속 앞유리 셋: [뉴펀들랜드](https://commons.wikimedia.org/wiki/File:Driving_in_a_Newfoundland_blizzard_-_Flickr_-_pinemikey.jpg), [눈보라를 뚫고](https://commons.wikimedia.org/wiki/File:Driving_Through_A_Blizzard_(16252585287).jpg), [콜로라도와 와이오밍](https://commons.wikimedia.org/wiki/File:Driving_Blizzard_-_Colorado-Wyoming_Border_-_Flickr_-_gregor_y.jpg) | 눈송이와 앞유리의 방울은 크기가 제각각이고 고르게 퍼지지 않고 몰려 있어요 |
| 눈길 넷: [댈러스](https://commons.wikimedia.org/wiki/File:Dallas_snow_2021.jpg), [켈랑퀼래](https://commons.wikimedia.org/wiki/File:Road_at_Kelankyl%C3%A4_20050309.jpg), [핀란드 21번 국도](https://commons.wikimedia.org/wiki/File:Finnish_national_road_21,_Ala-Kilpisj%C3%A4rvi.JPG)(두 장) | 길을 가로질러 잰 밝기의 오르내림은 다져진 길이 2~4%, 자국이 드러난 길이 8~11%예요. 우리는 5~15%예요 |
| 달리며 찍은 눈길 셋: [아침 국도](https://commons.wikimedia.org/wiki/File:Sunrise_on_the_Highway_(12513956145).jpg), [노르웨이의 섬](https://commons.wikimedia.org/wiki/File:Vei_pa_Island.jpg), [아이슬란드 일주 도로](https://commons.wikimedia.org/wiki/File:Ice_covered_ringroad.jpg) | 톤이 고르고, 타이어가 그은 가는 결이 길을 따라 끊기지 않고 빽빽해요. 달려가는 쪽으로 평균 낸 결의 세기는 굵기 1~2, 4~8, 16~32 cm에서 가까이 0.3~1.5, 0.6~3, 0.9~2.4%예요. 우리는 0.4~0.6, 1.3~2.3, 1.3~2.4%라 그 안이에요 |
| 스웨덴 랠리 2020 넷: [에번스](https://commons.wikimedia.org/wiki/File:EvansRallySweden2020(2).jpg), [라피](https://commons.wikimedia.org/wiki/File:LappiRallySweden2020(3).jpg), [로반페라](https://commons.wikimedia.org/wiki/File:KalleRallySweden2020(2).jpg), [베이뷔의 i20](https://commons.wikimedia.org/wiki/File:VeibyRallySweden2020(1).jpg) | 미끄러질 때 바퀴 뒤의 눈은 거의 안 비치게 희고 차 키의 두 배까지 솟아요. 위 끝은 깃털처럼 갈라지고 속에도 밝고 그늘진 데가 있어요. 곧게 달릴 때는 범퍼 높이까지 짙고 그 위로 옅은 김이 떠요. 앞바퀴의 눈은 문턱을 따라 낮게 말려 나와요 |
| 눈 오는 밤의 가로등 넷(뉴저지): [나트륨등, 굵은 눈](https://commons.wikimedia.org/wiki/File:2025-12-14_05_13_01_A_sodium_vapor_street_light_during_a_heavy_snowfall_at_night_along_Pioneer_Boulevard_in_Westampton_Township,_Burlington_County,_New_Jersey.jpg), [나트륨등, 보통 눈](https://commons.wikimedia.org/wiki/File:2024-02-17_03_56_22_A_sodium-vapor_street_light_during_a_moderate_snowfall_at_night_along_Aquetong_Lane_in_the_Mountainview_section_of_Ewing_Township,_Mercer_County,_New_Jersey.jpg), 유도등, LED등 | 심지 둘레만 밝고, 그 밖은 빛 받은 눈송이 낱낱이에요. 별 모양 줄기는 없어요. 등에서 2 m 떨어진 데의 가운데 밝기는 84~126, 밝은 1%는 160~247, 낱알(표준편차)은 14~41이에요. 우리는 63과 8.6이에요(199차례) |
| 길가 전봇대 셋: [온타리오](https://commons.wikimedia.org/wiki/File:Road_(4394930695).jpg), [눈 오는 밤 골목](https://commons.wikimedia.org/wiki/File:Let_It_Snow_-_Christmas_Scene_(23706997221).jpg), [일본 405번 국도](https://commons.wikimedia.org/wiki/File:Route_405_2006_Winter_005.jpg) | 기둥은 저마다 1~2도씩 다른 쪽으로 기울고 높이와 완금의 수가 달라요. 전선은 칸마다, 가닥마다 처진 깊이가 달라요. 가까운 기둥은 나뭇결과 때로 얼룩져요 |
| 눈길의 경주차 둘(Trophée Andros): [2015 헤이키넨](https://commons.wikimedia.org/wiki/File:Troph%C3%A9e_Andros_-_Lans-en-Vercors_-_Toomas_Heikkinen_-_2015.jpg), [2016 안도라](https://commons.wikimedia.org/wiki/File:Andorre2016-106.jpg) | 타이어가 눈에 3~5 cm 파묻히고 닿은 자리가 가장 어두워요. 꽁무니와 바퀴 뒤에 눈이 얼어붙어 칠이 잿빛으로 죽어요 |
| [서울 교회의 네온 십자가](https://commons.wikimedia.org/wiki/File:Red_neon_cross_on_church,_Seoul_(49175254717).jpg) | 통짜 막대가 아니라 가는 관이 테두리를 돌아요. 관의 속은 노르스름하게 타고(255, 254, 224), 번짐은 0.2 m에서 100, 반 미터에서 47로 꺼져요 |
| 제설차가 밀어 둔 눈둑 넷: [브런팅소프의 치운 길](https://commons.wikimedia.org/wiki/File:Cleared_snow_along_the_road_to_Bruntingthorpe_-_geograph.org.uk_-_5696876.jpg), [눈 더미](https://commons.wikimedia.org/wiki/File:Snowbank_2.jpg), [인치로리의 치운 길](https://commons.wikimedia.org/wiki/File:Snow-ploughed_roads_between_Inchrory_and_Balblair_-_geograph.org.uk_-_1645240.jpg), [오버레탐의 눈벽](https://commons.wikimedia.org/wiki/File:Snow_banks_on_the_road_from_Over_Lethame_Farm_-_geograph.org.uk_-_5698184.jpg) | 처음부터 끝까지 모난 덩어리예요. 손톱만 한 것부터 머리만 한 것까지 크기마다 명암의 세기가 비슷해요(0.07~0.13). 마루는 한 뼘마다 들쭉날쭉하고, 차도에 닿는 발치만 흙물이 들어요 |
| 눈 쌓인 고개의 관중 둘: [비탈에 선 무리](https://commons.wikimedia.org/wiki/File:The_spectators_at_Col_de_Moissi%C3%A8re,_Ancelle_on_the_Monte-Carlo_Rally_(31961780007).jpg), [테이프 뒤의 무리](https://commons.wikimedia.org/wiki/File:Spectators_at_Col_de_Moissi%C3%A8re,_Ancelle,_for_the_Monte-Carlo_Rally_(33055753128).jpg) | 옆 사람까지 0.57 m로 어깨가 닿고, 넷에서 열둘씩 뭉치고, 앞줄은 앉아요. 옷의 화소는 검정 32~42%, 잿빛 19~21%, 밝은 것 11~19%, 빨강 6~11%, 파랑 5~10%, 남색 6~8%, 노랑 2~3%예요 |
| 밤 경기장에서 손에 든 불꽃 셋: [마그데부르크 하나](https://commons.wikimedia.org/wiki/File:2022-04-24_Fu%C3%9Fball,_M%C3%A4nner,_3._Liga,_1._FC_Magdeburg_-_FSV_Zwickau_1DX_8416_by_Stepro.jpg), [둘](https://commons.wikimedia.org/wiki/File:2022-04-24_Fu%C3%9Fball,_M%C3%A4nner,_3._Liga,_1._FC_Magdeburg_-_FSV_Zwickau_1DX_8408_by_Stepro.jpg), [드레스덴의 겨울 경기](https://commons.wikimedia.org/wiki/File:2026-01-10_Dresdner_Eisl%C3%B6wen_gegen_Eisb%C3%A4ren_Berlin_(DEL_Winter_Game_2026,_Deutsche_Eishockey-Liga_2025-26)_by_Sandro_Halank%E2%80%93155.jpg) | 불은 둥근 점이 아니라 0.15×0.46 m의 혀 모양이에요. 연기의 붉은빛은 0.3 m에서 0.9, 0.65 m에서 0.4로 꺼지고 1 m에서는 잿빛이에요. 연기는 뒤를 가리며 바람에 길게 누워요 |
| 폭풍의 벽 다섯(모래 폭풍): [빅스프링](https://commons.wikimedia.org/wiki/File:Haboob_in_Big_Spring,_TX.jpg), [아와투키](https://commons.wikimedia.org/wiki/File:Haboob,_Ahwatukee_(1).jpg), [타지 하나](https://commons.wikimedia.org/wiki/File:Haboob,_Taji,_Iraq,_2006.JPG), [둘](https://commons.wikimedia.org/wiki/File:Haboob_approaching_Taji_Iraq_Mar_2006.jpg), [랜섬 캐니언](https://commons.wikimedia.org/wiki/File:Haboob_Ransom_Canyon_Texas_2009.jpg) | 구름처럼 뭉치지 않아요. 벽 안에서 밝은 데(위에서 10%)가 어두운 데(아래에서 10%)의 1.2~1.9배뿐이고, 세로로 늘어진 옅은 결만 있어요. 꼭대기는 넓고 둥글게 부풀어요 |
| 눈 덮인 숲길 일곱: [켈란퀼레의 길](https://commons.wikimedia.org/wiki/File:Road_at_Kelankyl%C3%A4_20050309.jpg), [소나무가 늘어선 겨울 길](https://commons.wikimedia.org/wiki/File:Pine-lined_road_in_the_winter_(Unsplash).jpg), [티오가 로드](https://commons.wikimedia.org/wiki/File:Tioga_Road_after_Snow,_Yosemite_NP_2015_(29122419590).jpg), [눈 덮인 소나무 숲](https://commons.wikimedia.org/wiki/File:Snow-covered_pine_forest_(52601242891).jpg)([두 번째](https://commons.wikimedia.org/wiki/File:Snow-covered_pine_forest_(52601668510).jpg)), [올로스툰투리](https://commons.wikimedia.org/wiki/File:Olostunturi,_Rovaniementie.JPG), [팔라스툰투리](https://commons.wikimedia.org/wiki/File:Pallastunturi,_February_morning_2.JPG) | 같은 때 자란 나무끼리 키가 거의 같아요. 먼 숲의 윤곽은 절반이 숲 높이의 14% 안에 들어요. 다 자란 소나무는 맨줄기가 길고 수관은 위에만 있어요. 길가에는 눈을 뒤집어쓴 어린나무가 무리 지어요 |
| 저녁 눈 마을의 집 여섯: [툰토르프의 첫눈](https://commons.wikimedia.org/wiki/File:First_snow_on_houses_in_Tuntorp,_Brastad.jpg), [툰토르프의 밤길](https://commons.wikimedia.org/wiki/File:House_by_a_road_at_night_in_Tuntorp_1.jpg), [퀘벡 메제레](https://commons.wikimedia.org/wiki/File:Building_of_the_Domaine_de_Maizerets_at_dusk_in_winter,_Quebec_City_02.jpg), [바이버리](https://commons.wikimedia.org/wiki/File:Bibury_after_snowfall_at_dusk_-_geograph.org.uk_-_1158863.jpg), [조하나역](https://commons.wikimedia.org/wiki/File:Snow_and_houses_from_platform_of_Johana_Station_at_dusk.JPG), [시라카와고](https://commons.wikimedia.org/wiki/File:Night_in_Shirakawago_-_Flickr_-_tsuda.jpg) | 빛 안 받은 벽도 까맣지 않아요. 눈의 0.3~0.8배예요. 불 켠 창은 제 둘레의 벽을 비추지 않고, 벽등만 2 m 안에서 245 → 62로 떨어져요. 먼 집의 창은 대부분 어둡고 벽에는 골과 널의 줄이 보여요 |
| 저녁과 맑은 밤의 가로등 셋: [뒬멘](https://commons.wikimedia.org/wiki/File:D%C3%BClmen,_Alte_Sparkasse_--_2021_--_4978-81.jpg)(푸른 저녁), [헬싱키](https://commons.wikimedia.org/wiki/File:Yellow_Snow_(6865892177).jpg), [툰토르프](https://commons.wikimedia.org/wiki/File:Street_lights_along_a_road_in_Tuntorp.jpg)(오래 연 것) | 저녁 하늘이 168이면 등에서 1 m가 벌써 173으로 번짐이 안 보여요. 맑은 밤은 1 m에 27~125, 2 m에 14~54예요. 눈이 없으면 등은 작은 점이에요 |
| [눈 오는 밤의 빈 길](https://commons.wikimedia.org/wiki/File:Empty_road_in_winter_night_(48960058942).jpg) | 등에서 1, 2, 3, 4 m가 161, 86, 71, 38이고 낱알(표준편차)은 40~58이에요. 잘고 촘촘한 눈송이 수천 개가 번짐처럼 보이는 거예요 |
| [밤의 계기판](https://commons.wikimedia.org/wiki/Special:MediaSearch?type=image&search=car+dashboard+night) | 눈금만 빛나고 둘레는 까매요 |

눈보라(콜로라도)와 밤의 계기판은 사진 주소를 적어 두지 않아서 찾는 화면으로 이어져요.

`reference/real/`의 넷은 오리건, 어두운 숲길, 키르케네스, 노르카프 사진이에요. 저장소에는 올리지 않아서 새 PC에는 없어요. 순위를 묻기 전에 robin에게 물어보고 위의 주소에서 받아 `1.jpg`~`4.jpg`로 둬요.

## 진짜 경기 영상

212차례에 밤 경기 영상을 보고 장면마다 밝기를 쟀어요. 유튜브 영상은 내려받지 않고 틀어 놓고 재기만 했어요. 영상은 저장소와 게임에 안 넣어요. 우리 그림은 `node tools/real.mjs 이름 snow`로 찍은 밤 네 장(lamp, dark, plain, tunnel)을 `python tools/light.py 0,0,1,.7 그림들`로 재요.

| 차 앞이 보이는 밤 화면 | 북극 랠리 둘 | 몬테카를로 | 우리(213차례) | 212차례 | 211차례 |
|---|---|---|---|---|---|
| 새까만 몫(12 아래) | 65%, 51% | 56% | 36% | 37% | 14% |
| 하얗게 탄 몫(235 위) | 3%, 7% | 1% | 0% | 1% | 0% |
| 가운데 밝기 | 0, 9 | 1 | 35 | 35 | 47 |
| 75, 90, 98번째 밝기 | 107·173·253, 110·209·255 | 79·125·197 | 155·184·210 | 173·206·233 | 137·189·204 |
| 비친 눈의 빨강/초록, 파랑/초록 | 0.98·0.97, 0.98·1.01 | 0.96·1.03 | 1.02·0.99 | 1.03·0.99 | 1.06·0.99 |

| 영상 | 무엇을 배웠나 |
|---|---|
| 차 안과 보닛: [브린, 북극 랠리 2단계](https://www.youtube.com/watch?v=yEZbcfsiRNA), [북극 랠리의 밤과 낮](https://www.youtube.com/watch?v=aazOlVN76QY), [북극 랠리 시속 200 km](https://www.youtube.com/watch?v=99SFxM6la8M), [에번스, 몬테카를로 2024](https://www.youtube.com/watch?v=zrrNiVAOhFQ), [눈 오는 밤의 스바루](https://www.youtube.com/watch?v=-CzUBrZVITs) | 등은 누렇지 않은 흰색이에요. 가까운 눈벽은 하얗게 타고 길은 중간 잿빛, 둘레는 새까매요. 나무는 등에 비친 것만 보여요. 차 안은 거의 까맣고 노트만 독서등에 비쳐요 |
| 길가: [몬테카를로 2024 첫날 밤](https://www.youtube.com/watch?v=qDComDwcCFw), [몬테카를로의 관중](https://www.youtube.com/watch?v=BU7f4KFkYps), [밤 랠리 모음](https://www.youtube.com/watch?v=8ITcJncLRYs), [스웨덴 랠리 2026 밤](https://www.youtube.com/watch?v=GVGNDR_eTME), [스웨덴 랠리 2026 모음](https://www.youtube.com/watch?v=YBG3s4XVlHo) | 마주 보는 등은 차의 앞을 다 가릴 만큼 번지고 둘레의 공기까지 환해요. 뒤에서 보면 차는 까맣고, 눈가루가 미등에 붉게 물들어요. 관중은 밝은 길 앞의 까만 윤곽이고, 불꽃이 연기와 눈과 길을 온통 붉게 물들여요 |
| 낮의 몬테카를로 2019(받은 것, CC BY 2.0): [헤어핀](https://commons.wikimedia.org/wiki/File:At_Hairpin_on_Route_de_la_Garde_on_Thursday.webm), [라트발라](https://commons.wikimedia.org/wiki/File:Jari-Matti_Latvala_in_Toyota_Yaris_10_at_Route_de_la_Garde_on_Thursday.webm), [로브](https://commons.wikimedia.org/wiki/File:Loeb_at_Hairpin_on_Thursday_Morning_1080p.webm), [누빌](https://commons.wikimedia.org/wiki/File:Thierry_Neuville_in_Hyundai_Car_11_at_Route_de_la_Garde_on_Thursday.webm), [드 메비위스](https://commons.wikimedia.org/wiki/File:Guillaume_De_Mevius_at_Col_de_Moissi%C3%A8re,_Ancelle_on_the_Monte-Carlo_Rally.webm), [관중](https://commons.wikimedia.org/wiki/File:The_spectators_at_Col_de_Moissi%C3%A8re,_Ancelle_on_the_Monte-Carlo_Rally.webm) | 아직 안 쟀어요. 차의 기울기와 카메라가 따라가는 모습을 볼 때 써요 |

까만 몫은 영상까지 줄이지 않아요. 우리 길에는 가로등이 있고, 놀이라서 굽이가 읽혀야 해요.

## 진짜와 우리의 밝기

가운데 밝기(0~255)예요. 고치면 "우리" 칸을 지금 값으로 바꿔요.

| 자리 | 진짜 | 우리 | 잰 차례 |
|---|---|---|---|
| 눈 오는 밤의 하늘과 숲 | 7, 28 | 10~19(가로등 앞 62) | 175 |
| 가로등에서 1, 2, 3 m, 눈 오는 밤 | 161, 86, 71 | 186, 107, 70(201차례 216, 158, 104) | 202 |
| 가로등에서 1, 2, 3 m, 달밤 | 27~125, 14~54, 29 | 152, 87, 63(201차례 189, 119) | 202 |
| 전조등이 비춘 길 | 보통 차는 161, 163이고 노래요. 랠리차는 79~110이고 흰색이에요 | 155. 흰색이에요(212차례 173. 211차례까지 130~189에 노란색) | 213 |
| 그 길의 굵은 얼룩(흐린 그림 둘의 차이) | 11 | 11~19 | 176 |
| 밤의 대시보드와 보닛 | 5~18. 잿빛(−1~+4) | 눈 오는 밤 7~8(0), 달밤 12~13(+3~+5) | 187 |
| 터널의 벽 | 147, 200, 99, 131 | 111 | 177 |
| 터널의 천장 | 45, 54, 72, 55 | 60 | 177 |
| 터널의 길 | 130, 156, 141, 123 | 126 | 177 |
| 터널에서 대시보드 | 100, 14, 없음, 134 | 31 | 177 |
| 집의 벽÷둘레 눈 | 0.3~0.8 | 0.4~0.9(205차례 0.06~0.15) | 206 |
| 눈둑의 덩어리 명암(4~10, 10~25, 25~60 cm) | 0.07~0.13으로 셋이 비슷 | 0.05~0.21(206차례 0.03~0.06) | 207 |
| 숲의 윤곽 절반이 드는 폭÷숲 높이 | 0.14 | 0.25(207차례 0.36) | 208 |
| 관중이 옆 사람과 떨어진 거리(m) | 0.57 | 0.56(208차례 0.77) | 209 |
| 폭풍의 벽에서 밝은 데÷어두운 데 | 1.2~1.9(모래 폭풍) | 1.2~2.3(209차례 2.5~3.8) | 210 |
| 새벽 눈의 빨강÷파랑 | 0.76~0.87 | 0.73~0.82 | 180 |
| 새벽의 하늘(우리는 숲까지) | 152~165 | 129~150 | 198 |
| 낮은 빛의 대시보드 윗면÷창밖 | 0.79(회색 플라스틱) | 0.25(검은 스웨이드) | 187 |
| 계기판 덮개 위÷창밖 | 0.95(회색 플라스틱) | 0.27(검은 스웨이드) | 187 |
| 운전자를 보는 앞면÷창밖 | 0.12 | 0.06 | 187 |
| 핸들 테 위쪽÷창밖 | 0.53 | 0.14~0.25(닳은 데가 밝음) | 187 |
| 범퍼 밑÷둘레 눈 | 0.15 | 0.22 | 186 |
| 구르는 휠÷둘레 눈 | 0.36 | 0.34 | 186 |

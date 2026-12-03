# 미리보기·개발용 주소 옵션

주소 뒤에 붙여 원하는 장면을 바로 봅니다. 여러 개는 `&`로 잇습니다.
예: `http://127.0.0.1:5173/?debug&station=cloudSea&time=23:00&sun=-25&weather=clear`

`debug`만 개발자 도구용 손잡이를 열고, 나머지는 `debug` 없이도 동작합니다 (공개 사이트에서도). 새 옵션을 만들면 이 문서에 함께 적어 주세요.

## 자주 쓰는 조합

| 보고 싶은 것 | 붙일 것 |
|---|---|
| 맑은 밤 | `time=23:00&sun=-25&weather=clear` |
| 맑은 낮 | `time=12:00&sun=35&weather=clear` |
| 노을 | `time=18:00&sun=4&weather=clear` |
| 정차·출발 소리 바로 듣기 | `arrive=20` (탑승 20초 뒤 역 한가운데에 선다) |
| 풍경을 멈추고 사진 찍기 | `progress=0.3` |
| 폭풍 (천둥·비) | `weather=storm` |
| 달이 뜬 구름바다 | `station=cloudSea&time=23:00&sun=-25&weather=clear&moon=16&moonaz=270&moonphase=0.5` |
| 서리숲 오로라 (북쪽 하늘) | `station=frostForest&time=23:00&sun=-25&weather=clear&aurora` |
| 오로라의 전체 흐름 | `station=frostForest&time=23:00&sun=-25&weather=clear&aurora=preview` |
| 거울호수 오로라 반사 (WebGL 저품질) | `station=mirrorLake&time=23:00&sun=-25&weather=clear&aurora&webgl&quality=low` |
| 친구가 탄 객실 흉내 | `riders=2,5` |

## 장면과 운행

| 옵션 | 값 | 뜻 |
|---|---|---|
| `station` | `wheat` `mirrorLake` `frostForest` `cloudSea` `flowerGarden` | 이 역에 고정한다 |
| `progress` | 0~1 | 역 구간에서 어디쯤인가. 0.5가 승강장. **붙이면 열차가 그 자리에 멈춘다** (바퀴 소리도 그 자리 기준) |
| `transition` | 0~1 | 역 사이 구름의 짙기 (구름 속을 지나는 장면) |
| `arrive` | 초 (생략하면 25) | 탑승하고 그만큼 뒤에 역 한가운데에 서도록 운행 시계를 당긴다. `progress`와 같이 쓰지 않는다 |

## 시간과 하늘

| 옵션 | 값 | 뜻 |
|---|---|---|
| `time` | `HH:MM` | 시계 시각 (해·달 위치 계산에 쓰는 시각) |
| `sun` | 고도(도), -90~90 | 해 높이를 강제한다. 음수면 밤. 사는 곳·계절과 상관없이 낮밤을 고정할 때 |
| `sunaz` | 방위(도) | 해 방위를 강제한다 (그림자 방향 확인) |
| `moon` | 고도(도) | 달 높이를 강제한다 |
| `moonaz` | 방위(도) | 달 방위. 90은 객실 왼쪽(부스 A) 창 쪽, 270은 오른쪽 창 쪽 |
| `moonphase` | 0~1 | 달 위상. 0 삭, 0.25 상현, 0.5 보름, 0.75 하현 |
| `aurora` | 값 없음, `0`, `preview` | `?aurora`는 띠를 즉시 최대 세기로 띄운다. `?aurora=preview`는 피어남부터 소멸까지 60초로 압축하고 5초 뒤 반복한다. `?aurora=0`은 끄고, 옵션을 빼면 시간표에 따라 뜬다. |

## 날씨

| 옵션 | 값 | 뜻 |
|---|---|---|
| `weather` | `clear` `cloudy` `rain` `storm` `snow` `fog` | 날씨를 강제한다 |
| `intensity` | 0~1 | 비·눈·안개의 세기 |
| `wind` | m/s | 바람 세기 (바람 소리, 흔들림) |
| `temp` | °C | 기온 (창의 김 등) |

## 화면과 성능

| 옵션 | 값 | 뜻 |
|---|---|---|
| `debug` | | 개발자 도구에 `__camera`, `__scene`, `__cabin`을 내놓는다 (카메라 위치를 바꿔 찍거나 장면을 한 겹씩 볼 때) |
| `quality` | `low` `medium` `high` | 품질 단계를 고정한다 (렌더 해상도 상한: 1, 1.5, 2배) |
| `webgl` | | WebGPU 대신 WebGL2로 그린다 |
| `viewport` | | 화면 높이·키보드 기록을 화면에 띄운다 (앱 안 브라우저에서 화면 문제를 찍어 보낼 때) |

## 사람과 연출

| 옵션 | 값 | 뜻 |
|---|---|---|
| `cat` | | 탑승하자마자 고양이 차장이 온다 |
| `riders` | 자리 번호 목록, 0~7 (예: `2,5`) | 그 자리에 가짜 친구를 앉힌다 (실루엣, 인원수, 대화창, 이름 색 확인) |
| `bald` | 자리 번호 목록 | `riders`와 함께. 그 자리의 가짜 친구는 남자 모습 |
| `swap` | | `riders`와 함께. 자리 바꾸기 요청 카드를 띄운다 |

## 주소의 `#` 뒤 (해시)

물음표 옵션과 달리 `#` 뒤에 붙습니다.

| 옵션 | 뜻 |
|---|---|
| `#room=<32자>` | 친구 객실 초대 주소. 친구 초대 버튼이 만든다 |
| `#ena` | 에나와 함께 탄다 (처음이면 Gemini 키를 묻는다) |
| `#ena=bye` | 저장한 에나의 키를 지운다 (예전 `#gemini`도 같은 뜻) |

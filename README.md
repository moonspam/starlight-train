# 별빛 열차

**창밖은 별빛, 옆자리는 너.**

설치 없이 브라우저에서 바로 타는 3D 열차 여행입니다. 지금 내가 있는 곳의 시간과 날씨 그대로, 밀밭을 지나 호수 위를 달려 구름바다까지 갑니다. 초대 주소 하나로 친구가 옆자리에 앉습니다.

**👉 [타러 가기](https://moonspam.github.io/starlight-train/)**

![별빛 열차](public/starlight-train-social.jpg)

## 무엇을 할 수 있나

- **진짜 시간과 날씨로 달린다.** 해와 달의 위치, 낮·노을·밤이 실제 시각을 따릅니다. 위치를 허용하면 그 동네의 날씨(맑음, 흐림, 비, 눈, 안개, 뇌우)가 창밖에 그대로 옵니다. 허용하지 않으면 서울의 하늘로 달립니다.
- **다섯 역을 돈다.** 밀밭 → 거울호수 → 서리숲 → 구름바다 → 꽃정원. 역은 7분마다 바뀌고, 사이에서 구름 속을 지나갑니다. 시간표가 모두에게 같아서 누구나 같은 순간 같은 역을 지납니다.
- **여러 자리에서 본다.** 좌석, 밖에서 보기(열차 둘레를 도는 3인칭 시점과 사진 찍기), 뒤쪽 테라스, 시계와 날씨만 띄우는 멍 모드.
- **창에 그림을 그린다.** 김 서린 창에 손가락으로 그린 그림은 잠시 뒤 하늘로 떠올라 별자리가 됩니다.
- **고양이 차장이 검표하러 온다.** 별빛으로 된 고양이가 통로를 지나며 도장을 찍어 줍니다. 혼자 타면 맞은편 자리에 올라와 잠깐 곁에 앉아 있다 갑니다.
- **친구와 함께 탄다.** 최대 8명이 한 객실에 탑니다. 대화하고, 서로의 창 그림을 보고, 자리를 바꾸자고 청할 수 있습니다. 위치를 허용한 친구의 이름 옆에는 그 친구 동네의 날씨가 보입니다.

## 친구 객실과 개인 정보

- 서버가 없습니다. 대화와 자리 정보는 브라우저끼리 직접(WebRTC) 오가고, 어디에도 저장되지 않습니다.
- 서로를 찾을 때만 공개 nostr 중계망을 거칩니다. 방 번호는 초대 주소의 `#` 뒤에 있어 웹 서버로 전송되지 않고, 중계망에는 해시와 암호화된 정보만 나갑니다.
- 같은 객실에 탄 사람끼리는 서로의 접속 주소(IP)를 알 수 있습니다. 초대 주소는 친구에게만 보내 주세요.
- 위치는 친구에게 보내지 않습니다. 날씨와 기온만 보냅니다.
- 중계 서버(TURN)가 없어서, 직접 연결을 막는 네트워크(일부 사내망, 일부 이동통신망)에서는 친구와 이어지지 않을 수 있습니다. 혼자 타는 것은 어디서나 됩니다.

## 만든 방법

| | |
|---|---|
| 화면 | [three.js](https://threejs.org/) WebGPU 렌더러 (지원하지 않는 기기는 WebGL2로), 셰이더는 TSL |
| 빌드 | [Vite](https://vite.dev/), TypeScript, 시험은 [Vitest](https://vitest.dev/) |
| 친구 연결 | [Trystero](https://github.com/dmotz/trystero) (nostr 중계망으로 서로 찾고 WebRTC로 직접 연결) |
| 날씨 | [Open-Meteo](https://open-meteo.com/) |
| 해와 달 | [SunCalc](https://github.com/mourner/suncalc) |
| 글꼴 | [Pretendard](https://github.com/orioncactus/pretendard) |
| 모델 | 객실·열차·역은 `blender/`의 스크립트로 만들고, 승객과 고양이는 Python(numpy)으로 만든다 |

## 직접 돌려 보기

Node.js 24가 필요합니다.

```sh
npm ci
npm run dev      # 개발 서버
npm test         # 시험
npm run build    # 배포용 빌드 (dist/)
```

`main`에 푸시하면 GitHub Actions가 시험과 빌드를 거쳐 GitHub Pages에 배포합니다.

### 미리보기 주소

주소 뒤에 붙여 원하는 장면을 바로 볼 수 있습니다.

| 옵션 | 뜻 |
|---|---|
| `?station=` | 역: `wheat`, `mirrorLake`, `frostForest`, `cloudSea`, `flowerGarden` |
| `&time=13:00` | 시각 |
| `&weather=` | 날씨: `clear`, `cloudy`, `rain`, `storm`, `snow`, `fog` (`&intensity=0.8`로 세기) |
| `&progress=0.3` | 역 사이에서 어디쯤 달리고 있는가 (0~1). 붙이면 풍경이 멈춘다 |
| `&cat` | 탑승하자마자 고양이 차장이 온다 |
| `&riders=1,2,3` | 그 자리에 가짜 친구를 앉힌다 (0~7) |
| `&webgl` | WebGL2로 강제 |

예: [밤의 거울호수](https://moonspam.github.io/starlight-train/?station=mirrorLake&time=22:00&weather=clear&progress=0.3)

## 폴더

```
src/
  main.ts        진입점: 장면, 시간·날씨, 화면, 친구 객실을 잇는다
  scene/         객실, 열차, 고양이 차장, 다섯 역 (stations/)
  shaders/       하늘, 유리, 구름, 물, 툰 셰이딩 (TSL)
  systems/       시간표와 날씨, 소리, 품질 조절
  net/           친구 객실 연결, 자리 정하기, 자리 바꾸기, 대화 필터
  ui/            승차권, 버튼, 좌석표, 대화창
blender/         모델과 텍스처를 만드는 스크립트
assets/          화면이 쓰는 소리와 작은 그림
public/          아이콘과 공유 이미지
```

## 출처

고양이 차장은 DreamNoms의 *Somali Cat Animated ver 1.2* (CC BY 4.0)를 고친 것이고, 승객은 MakeHuman 커뮤니티의 CC0 자료로 만들었습니다. 자세한 내용은 [docs/CREDITS.md](docs/CREDITS.md)에 있습니다.

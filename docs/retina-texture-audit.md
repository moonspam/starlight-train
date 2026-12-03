# 레티나 텍스처 점검

`src/scene/tex/` 77장과 `assets/` 이미지 5장을 조사했다. 표의 용량은 디스크의 원본 바이트 수다.

## DPR 2 추산

가로형 뷰포트 1280×720 CSS px, 실제 렌더 2560×1440 px를 기준으로 삼았다. 화면 중앙에서 정면인 표면은 **텍셀/렌더 px ≈ 타일 텍셀 수 × 깊이 ÷ (타일 길이 × 초점거리 px)**다. 멀리 기울어진 표면은 사선 방향으로 더 많은 텍셀을 한 픽셀에 압축하므로 밉맵과 이방성 필터의 영향을 받는다. 1 미만인 곳은 확대 샘플링한다. 수치는 카메라 위치, 보이는 영역, 카드 인스턴스 크기에 따라 달라진다.

| 시점 | 조건과 텍셀/렌더 px | 확대하거나 깨지기 쉬운 곳 |
| --- | --- | --- |
| 좌석 | 세로 FOV 72°, 초점거리 991 px. 벽 패널 1.2 m/1024 px, 0.5–1.5 m에서 0.43–1.29. 가죽 0.6 m/1024 px, 0.3–0.8 m에서 0.52–1.38. | 가장 가까운 벽 나뭇결과 맞닿는 좌석 가죽결이 부드러워질 수 있다. 카펫은 0.35 m 타일로 같은 깊이에서 밀도가 더 높다. |
| 창 그림 | 가로형에서는 세로 FOV 72°. 옆 창까지 1.05 m, 1.7 m 폭은 약 1600 px. 창틀 트림 0.7 m/1024 px는 약 1.55. | 김과 획은 TSL로 그려 렌더 크기를 따른다. 창을 꽉 채우는 시점에서 패널과 베이크 그림자 경계의 확대가 더 잘 보인다. |
| 밖에서 보기 | 세로 FOV 48°, 초점거리 1617 px. 외관 지붕·몸체 PBR은 텍스처당 1024 px. 원경 3회 반복 구릉의 가로 밀도는 밀밭 0.61, 꽃정원 0.61, 서리숲 0.64. 호수 먼 고리는 약 0.86. | 원경 실루엣의 가로 크기가 원본보다 커지고 알파 테스트가 얇은 능선에 계단을 만들 수 있다. 반사는 별도 저해상도 렌더의 영향을 받는다. |
| 좌석·창·테라스 원경 | 같은 원경은 FOV 72°에서 0.99–1.04, 호수 먼 고리는 약 1.39. 가까운 세로 카드(260 m)는 정면에서 좌석·창·테라스 약 1.9–3.0, 밖에서 약 1.2–1.8. | 가까운 띠는 정면에서도 대체로 충분하다. 비스듬히 보이는 띠는 밉맵 및 알파 경계의 영향을 받는다. |
| 테라스·밖 지면 | 1024 px 타일은 밀밭·꽃정원 12 m, 서리숲 15 m. 테라스에서 가까운 지면 깊이 3–6 m를 보면 화면 가로 기준 0.21–0.52, 밖에서 깊이 10 m를 보면 0.42–0.53. | 바로 아래 풀·눈·흙이 부드럽다. 멀리 수평선 가까이서는 반대로 크게 축소된다. |
| 구름바다 | 384 px 구름 카드는 가까운 20–50 m 깊이와 약 18–38 m 폭에서 테라스 0.20–1.08, 밖에서 0.12–0.66. 먼 산·섬·구름 띠는 테라스 약 3.1·1.7·3.1, 밖에서 약 1.9·1.1·1.9. | 가까이 스치는 구름의 결·윤곽이 확대된다. 먼 그림 띠는 유지해도 된다. |
| 밤하늘 | 한 바퀴 4096 px(일반)·3072 px(구름바다). 수평 화면 중앙에서 각각 테라스 0.66·0.49, 밖에서 0.40·0.30. | 은하수와 그림 별이 부드럽다. 절차 별·달·오로라는 렌더 크기를 따른다. |

`DPR_MAX`는 high 2, medium 1.5, low 1이다. 720 CSS px 높이의 뷰포트는 DPR 2에서 각각 1440, 1080, 720 px 높이로 렌더된다. medium/low에서 텍셀/렌더 px 수치는 각각 1.33배/2배지만, 줄어든 렌더 버퍼를 같은 화면에 표시하므로 셰이더 경계와 전체 영상의 선명도는 낮아진다. Canvas와 별도로 표시되는 승차권 CSS에는 이 상한이 적용되지 않는다.

## 코드로 고친 부분

공유 텍스처 로더에는 이미 자동 밉맵, 삼선형 축소 필터, 8× 이방성 필터가 적용된다. 원경 띠·구름 고리·하늘 그림은 가로 반복을 유지하고 세로 경계를 고정했다. 반대편 행이 필터에 섞여 수평 경계에 선이 생길 가능성을 줄인다. 독립 구름 카드는 양 방향을 고정했다. 지면 타일, 객실과 외관 PBR, 조명·소리는 기존 값으로 유지했다.

## 다시 그릴 후보

| 파일 | 현재 | 권장 | 이유 |
| --- | --- | --- | --- |
| `sky-night.webp` | 4096×1024 | 8192×2048 | 작업 중인 파노라마. DPR 2 외부 카메라의 가로 밀도가 낮다. |
| `cloud-sea-sky-night.webp` | 3072×768 | 8192×2048 | 작업 중인 파노라마. 구름바다에서 하늘이 넓게 보인다. |
| `cloud-sea-puff-1.webp`–`cloud-sea-puff-6.webp` | 각각 384×384 | 각각 768×768 | 가까운 카드부터 확대해 윤곽과 그린 결을 살린다. |
| `wheat-ground.webp`, `flower-garden-ground-meadow.webp`, `frost-forest-ground-snow.webp` | 각각 1024×1024 | 각각 2048×2048 | 가까운 타일 세부만 2배로 높인다. 물리적 반복 간격은 유지한다. |
| `wheat-far-hills-day.webp` | 2052×196 | 4104×392 | 밖에서 보기의 능선 밀도가 약 0.61이다. |
| `flower-garden-far-hills-day.webp` | 2072×190 | 4144×380 | 밀밭과 비슷한 거리와 확대율이다. |
| `frost-forest-far-mountains-day.webp` | 2168×189 | 4336×378 | 밖에서 보기의 먼 산 윤곽을 2배 샘플링한다. |
| `mirror-lake-far-hills-day.webp` | 2172×252 | 4344×504 | 밖에서 보기에서 확대되는 능선과 반사 원본의 품질을 높인다. 반사 버퍼의 상한은 그대로다. |
| `pbr-wood-panel-{basecolor,normal,roughness}.webp` | 각각 1024×1024 | 각각 2048×2048 | 좌석에서 벽에 바짝 다가갈 때 나뭇결이 확대된다. |
| `pbr-leather-{basecolor,normal,roughness}.webp` | 각각 1024×1024 | 각각 2048×2048 | 가죽결이 가까운 좌석과 가방에서 확대될 수 있다. |

파일 교체 순서는 하늘, 앞 구름, 지면, 원경, 객실 PBR 순으로 잡았다. 권장 파일을 모두 한꺼번에 2배로 올리면 디코딩된 텍스처 메모리는 해당 파일마다 약 4배 든다.

## 전체 이미지 목록

| 파일 | 해상도 (px) | 용량 (B) | 사용처 |
| --- | ---: | ---: | --- |
| `cabin-carpet.webp` | 512×512 | 70,968 | 현재 런타임 참조 없음 (구형 소재) |
| `cabin-ceiling.webp` | 512×512 | 7,508 | 현재 런타임 참조 없음 (구형 소재) |
| `cloud-sea-day-2.webp` | 2172×382 | 116,864 | 구름바다 먼 구름 고리 |
| `cloud-sea-facade.webp` | 512×512 | 32,688 | 구름바다 등대 외벽 |
| `cloud-sea-far-peaks-day-2.webp` | 2172×382 | 50,994 | 구름바다 먼 산 고리 |
| `cloud-sea-islands-day-2.webp` | 2172×317 | 111,422 | 구름바다 섬 고리 |
| `cloud-sea-puff-1.webp` | 384×384 | 10,806 | 구름바다 인스턴스 구름 카드 |
| `cloud-sea-puff-2.webp` | 384×384 | 7,638 | 구름바다 인스턴스 구름 카드 |
| `cloud-sea-puff-3.webp` | 384×384 | 9,592 | 구름바다 인스턴스 구름 카드 |
| `cloud-sea-puff-4.webp` | 384×384 | 11,132 | 구름바다 인스턴스 구름 카드 |
| `cloud-sea-puff-5.webp` | 384×384 | 13,664 | 구름바다 인스턴스 구름 카드 |
| `cloud-sea-puff-6.webp` | 384×384 | 9,932 | 구름바다 인스턴스 구름 카드 |
| `cloud-sea-rock-cliff.webp` | 512×512 | 67,870 | 구름바다 등대 절벽 |
| `cloud-sea-rock-moss.webp` | 512×512 | 65,858 | 구름바다 등대 바위 이끼 |
| `cloud-sea-sky-night.webp` | 3072×768 | 162,168 | 구름바다 밤하늘 |
| `cloud-sea-stone-viaduct.webp` | 512×512 | 61,894 | 구름바다 교각 석재 |
| `clouds-day.webp` | 2048×372 | 35,742 | 전 역 낮 구름 띠 |
| `flower-garden-far-hills-day.webp` | 2072×190 | 66,646 | 꽃정원 먼 구릉 고리 |
| `flower-garden-ground-meadow.webp` | 1024×1024 | 157,532 | 꽃정원 지면 |
| `flower-garden-mound-1.webp` | 432×384 | 58,016 | 꽃정원 인스턴스 꽃 카드 |
| `flower-garden-mound-2.webp` | 497×384 | 71,346 | 꽃정원 인스턴스 꽃 카드 |
| `flower-garden-mound-3.webp` | 399×384 | 61,196 | 꽃정원 인스턴스 꽃 카드 |
| `flower-garden-mound-4.webp` | 534×384 | 70,896 | 꽃정원 인스턴스 꽃 카드 |
| `flower-garden-near-garden-day.webp` | 4096×233 | 424,420 | 꽃정원 가까운 정원 띠 |
| `frost-forest-far-mountains-day.webp` | 2168×189 | 88,716 | 서리숲 먼 산 고리 |
| `frost-forest-fir-1.webp` | 357×768 | 103,672 | 서리숲 인스턴스 전나무 카드 |
| `frost-forest-fir-2.webp` | 763×768 | 156,156 | 서리숲 인스턴스 전나무 카드 |
| `frost-forest-fir-3.webp` | 652×768 | 150,376 | 서리숲 인스턴스 전나무 카드 |
| `frost-forest-fir-4.webp` | 297×768 | 108,018 | 서리숲 인스턴스 전나무 카드 |
| `frost-forest-ground-snow.webp` | 1024×1024 | 69,404 | 서리숲 눈 지면 |
| `frost-forest-near-forest-day-3.webp` | 2048×264 | 242,096 | 서리숲 가까운 숲 띠 |
| `leather.webp` | 1024×1024 | 22,688 | 현재 런타임 참조 없음 (구형 소재) |
| `mirror-lake-far-hills-day.webp` | 2172×252 | 46,118 | 거울호수 먼 산 고리 |
| `mirror-lake-near-shore-day.webp` | 4096×293 | 482,960 | 거울호수 가까운 낮 기슭 |
| `mirror-lake-near-shore-night.webp` | 4096×293 | 359,966 | 거울호수 가까운 밤 기슭 |
| `pbr-brass-basecolor.webp` | 1024×1024 | 35,260 | 객실 황동·외관 황동 (색) |
| `pbr-brass-normal.webp` | 1024×1024 | 182,108 | 객실 황동·외관 황동 (노멀) |
| `pbr-brass-roughness.webp` | 1024×1024 | 103,774 | 객실 황동·외관 황동 (거칠기) |
| `pbr-cabin-carpet-basecolor.webp` | 1024×1024 | 153,064 | 객실 카펫 (색) |
| `pbr-cabin-carpet-normal.webp` | 1024×1024 | 547,814 | 객실 카펫 (노멀) |
| `pbr-cabin-carpet-roughness.webp` | 1024×1024 | 95,626 | 객실 카펫 (거칠기) |
| `pbr-cabin-ceiling-basecolor.webp` | 1024×1024 | 4,822 | 객실 천장 (색) |
| `pbr-cabin-ceiling-roughness.webp` | 1024×1024 | 65,010 | 객실 천장 (거칠기) |
| `pbr-iron-basecolor.webp` | 1024×1024 | 5,178 | 외관 철물 (색) |
| `pbr-iron-normal.webp` | 1024×1024 | 187,018 | 외관 철물 (노멀) |
| `pbr-iron-roughness.webp` | 1024×1024 | 64,402 | 외관 철물 (거칠기) |
| `pbr-leather-basecolor.webp` | 1024×1024 | 3,396 | 객실 좌석·가방 (색) |
| `pbr-leather-normal.webp` | 1024×1024 | 509,616 | 객실 좌석·가방 (노멀) |
| `pbr-leather-roughness.webp` | 1024×1024 | 215,698 | 객실 좌석·가방 (거칠기) |
| `pbr-roof-basecolor.webp` | 1024×1024 | 8,464 | 외관 지붕 (색) |
| `pbr-roof-normal.webp` | 1024×1024 | 231,464 | 외관 지붕 (노멀) |
| `pbr-roof-roughness.webp` | 1024×1024 | 82,052 | 외관 지붕 (거칠기) |
| `pbr-train-body-basecolor.webp` | 1024×1024 | 8,328 | 외관 차체 (색) |
| `pbr-train-body-normal.webp` | 1024×1024 | 207,828 | 외관 차체 (노멀) |
| `pbr-train-body-roughness.webp` | 1024×1024 | 42,716 | 외관 차체 (거칠기) |
| `pbr-wood-floor-basecolor.webp` | 1024×1024 | 33,398 | 객실 바닥·테라스 데크 (색) |
| `pbr-wood-floor-normal.webp` | 1024×1024 | 396,796 | 객실 바닥·테라스 데크 (노멀) |
| `pbr-wood-floor-roughness.webp` | 1024×1024 | 135,900 | 객실 바닥·테라스 데크 (거칠기) |
| `pbr-wood-panel-basecolor.webp` | 1024×1024 | 31,140 | 객실 벽 패널 (색) |
| `pbr-wood-panel-normal.webp` | 1024×1024 | 191,444 | 객실 벽 패널 (노멀) |
| `pbr-wood-panel-roughness.webp` | 1024×1024 | 96,196 | 객실 벽 패널 (거칠기) |
| `pbr-wood-trim-basecolor.webp` | 1024×1024 | 21,878 | 객실 몰딩·창틀 (색) |
| `pbr-wood-trim-normal.webp` | 1024×1024 | 188,320 | 객실 몰딩·창틀 (노멀) |
| `pbr-wood-trim-roughness.webp` | 1024×1024 | 78,782 | 객실 몰딩·창틀 (거칠기) |
| `sky-night.webp` | 4096×1024 | 111,602 | 구름바다 외 네 역의 밤하늘 |
| `train-body-grain.webp` | 512×512 | 5,338 | 현재 런타임 참조 없음 (구형 소재) |
| `train-deck.webp` | 512×512 | 19,896 | 현재 런타임 참조 없음 (구형 소재) |
| `wheat-far-hills-day.webp` | 2052×196 | 44,304 | 밀밭 먼 구릉 고리 |
| `wheat-ground.webp` | 1024×1024 | 58,902 | 밀밭 지면 |
| `wheat-mound-1.webp` | 768×468 | 144,154 | 밀밭 인스턴스 이삭 카드 |
| `wheat-mound-2.webp` | 768×416 | 130,946 | 밀밭 인스턴스 이삭 카드 |
| `wheat-mound-3.webp` | 396×512 | 84,880 | 밀밭 인스턴스 이삭 카드 |
| `wheat-mound-4.webp` | 459×512 | 86,654 | 밀밭 인스턴스 이삭 카드 |
| `wheat-near-field-day.webp` | 4096×248 | 360,760 | 밀밭 가까운 들판 띠 |
| `wheat-windmill.webp` | 449×512 | 72,596 | 밀밭 풍차 카드 |
| `wood-panel.webp` | 1024×1024 | 39,118 | 밀밭 정거장 벽 |
| `wood-trim.webp` | 1024×1024 | 18,520 | 밀밭 정거장 몰딩·지붕 |
| `assets/textures/fx/glow-soft.png` | 256×256 | 11,067 | 굴뚝 별가루 후광 |
| `assets/textures/fx/sparkle-small.png` | 256×256 | 4,795 | 굴뚝 별가루 작은 점 |
| `assets/textures/fx/sparkle-star.png` | 256×256 | 5,709 | 굴뚝 별가루 사방 반짝이 |
| `assets/textures/ui/ticket-paper.webp` | 1200×420 | 4,670 | 승차권 종이·테두리 |
| `assets/textures/ui/ticket-stub-cut.webp` | 342×395 | 31,394 | 승차권 절취표 |

### 참고용 베이크 이미지

아래 세 장은 지정된 두 디렉터리 밖에 있지만 창 그림 확대와 외관에서 함께 볼 수 있다. UV 아틀라스의 개별 면은 이미지 전체보다 작은 공간을 쓰므로, 해상도만으로 면별 텍셀 밀도를 판단하기 어렵다.

| 파일 | 해상도 (px) | 용량 (B) | 사용처 |
| --- | ---: | ---: | --- |
| `src/scene/cabin-ao.webp` | 2048×2048 | 348,418 | 객실 접촉 그림자 |
| `src/scene/cabin-lamp.webp` | 2048×2048 | 303,484 | 객실 램프 베이크 |
| `src/scene/train-ao.webp` | 1024×1024 | 245,404 | 외관 접촉 그림자 |

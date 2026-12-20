# 출처

## 고양이 차장: Somali Cat Animated ver 1.2

- **만든이:** DreamNoms (https://sketchfab.com/DreamNoms)
- **원본:** https://sketchfab.com/3d-models/somali-cat-animated-ver-12-e185c3fd92b64c32b4515a32b29252fc
- **라이선스:** Creative Commons Attribution 4.0 International (CC BY 4.0), https://creativecommons.org/licenses/by/4.0/
- **받은 곳:** 공개 데이터셋 Objaverse (https://huggingface.co/datasets/allenai/objaverse)에 실린 같은 파일. 파일 안에 만든이, 라이선스, 원본 주소가 적혀 있다.
- **쓰는 파일:** `src/scene/conductor-somali.glb` (`blender/build_conductor.py`로 만든다)

고친 것:

- 털 무늬 그림을 빼고, 몸을 밤하늘빛에 별이 반짝이는 별빛으로 칠한다 (칠은 `src/scene/conductor.ts`).
- 눈의 유리막과 눈동자를 빼고 눈알을 몸과 같은 별빛으로 칠해, 눈을 그리지 않는다.
- 길고 굵은 꼬리를 짧은 방울 꼬리(0.09m)로 새로 만들었다.
- 초록 차장 모자와 금테, 별 배지를 더했다.
- 뛰어오르기와 내려오기, 도장 찍기(앉아서, 서서), 앞발 핥기 동작을 더했다. 서 있을 때는 꼬리를 세우고 앉으면 등에 붙인다. 일어서기는 앉기를 거꾸로 쓴다. 걷기, 앉아 있기, 서 있기의 몸은 원본이고, 걷기는 빠르게 재생한다.
- 바닥 판을 빼고, 크기를 0.15배로 줄이고, 파일을 압축했다.

만든이가 이 작품이나 고친 내용을 보증하거나 지지한다는 뜻은 아니다.

## 승객 실루엣: MakeHuman 자료

CC0 1.0이라 표기할 의무는 없지만 적어 둔다. 몸과 옷과 자세는 MakeHuman 커뮤니티의 자료(https://github.com/makehumancommunity/mpfb2 , https://static.makehumancommunity.org )이고, 자료별 이름은 `blender/build_riders.py`에 있다. 쓰는 파일은 `src/scene/riders-mh.glb`.

## 실사풍 풍경 텍스처

2026-12-18에 OpenAI 이미지 생성 도구로 새로 만든 실사풍 이미지 7장을 사용했다. 실제 촬영 사진은 아니다. 투명 배경 원본을 오브젝트별로 분리하고 일부를 조합하거나 좌우 반전해 반복용으로 만들었다. 저장 형식은 WebP이며 경량판은 같은 원본을 사용한다.

- 위에서 본 밀 이삭 군락 → `wheat-ground`와 경량판
- 밀과 야생화 원본에서 분리한 밀, 개별 꽃 네 종류를 담은 별도 원본 → `wheat-mound-*`, `flower-garden-mound-*`
- 농촌 구릉, 과수원, 설산, 호숫가 산림 → 각 역의 `far-hills-day`, `far-mountains-day`, `cloud-sea-far-peaks-day-2`
- 눈 덮인 전나무와 적운 → `frost-forest-fir-*`, `cloud-sea-puff-*`, `clouds-day`
- 호숫가 숲 → `mirror-lake-near-shore-day`와 같은 이미지에 야간 색을 입힌 `mirror-lake-near-shore-night`
- 사이프러스와 올리브나무, 꽃 핀 과수원, 침엽수림 → `wheat-near-field-day`, `flower-garden-near-garden-day`, `frost-forest-near-forest-day-3`

벚꽃정원의 `cherry-tree-1.webp`부터 `cherry-tree-4.webp`까지는 OpenAI 이미지 생성 도구로 제작한 벚나무 네 그루를 투명 배경 WebP로 분리한 파일이다.
구름바다의 소나무와 암봉을 담은 `cloud-sea-islands-day-2.webp`는 OpenAI 이미지 생성 도구로 제작했다.

거울호수의 천문 마법학교와 절벽 섬 `lake-academy.webp`는 OpenAI 이미지 생성 도구로 제작했다.

역사 표면의 참나무, 널판, 석회암과 녹청 청동(`station-oak`, `station-deck`, `station-stone`, `station-bronze`)은 OpenAI 이미지 생성 도구로 제작하고 WebP로 변환했다.

밀밭 고성, 서리숲 설원 마을, 구름바다 공중도시, 벚꽃정원 온실은 OpenAI 이미지 생성 도구로 제작한 투명 배경 이미지다. 두 장의 원본을 각각 분리해 `route-castle.webp`, `route-alpine.webp`, `route-citadel.webp`, `route-palace.webp`로 저장했다.

창가 전경의 사이프러스와 돌담, 설송, 장미 난간, 부유 암석, 호수의 섬과 배는 OpenAI 이미지 생성 도구로 제작해 near-*.webp로 변환했다.

## 역사 기와와 승강장 목재

[Poly Haven Roof Tiles](https://polyhaven.com/a/roof_tiles)와 [Weathered Planks](https://polyhaven.com/a/weathered_planks)의 CC0 재질을 사용했다. 원본 1K JPG의 Diffuse, OpenGL Normal, ARM(주변광 차폐·거칠기·금속성)을 WebP로 변환해 `station-tiles`와 `station-planks`로 저장했다. 경량 버전은 512px이다. 밀밭 역사 지붕과 밀밭·서리숲 승강장에 적용한다.

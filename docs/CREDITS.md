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

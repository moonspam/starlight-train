"""그림 원본(PNG)을 장면이 쓰는 WebP로 바꿔 src/scene/tex/ 에 둔다. 원본은 저장소에 없다 (따로 보관한다, 같은 경로에 두고 돌린다). Pillow와 numpy만 쓴다 (Blender 필요 없음).

실행: python blender/convert_layers.py
convert_textures.py(Blender)가 다루지 않는 역의 그림을 맡는다. 원본은 건드리지 않는다.
- band: 투명 배경 띠. 내용이 있는 줄만 남기고(그림 바닥 = 땅), 투명한 곳에 가장자리 색을 번지게 채운다
  (채우지 않으면 줄여 그릴 때 투명한 곳의 검정·크로마키 색이 윤곽에 섞여 테두리가 생긴다).
  inset: 양옆에서 잘라 낼 px (끝 몇 px이 반투명이면 이어 붙일 때 틈이 생긴다). (왼쪽, 오른쪽)으로 따로 줄 수 있다.
  floor: 바닥으로 삼을 줄 (그 아래는 버린다). 원본을 여러 장 주면 같은 줄 높이로 옆으로 이어 붙여 한 장으로 만든다.
  match: 원본마다 (배율, 바닥 줄). 이어 붙일 그림의 크기와 바닥이 서로 다를 때, 배율만큼 키운 뒤 바닥을 같은 높이에 맞춘다.
  blend: 양끝의 윤곽은 맞는데 색이 다를 때, 그 px만큼 좌우 끝을 맞은편과 섞는다 (타일과 같은 처리를 가로로만).
- card: 투명 배경 카드. 내용이 있는 네모만 남긴다. 바닥은 불투명한 맨 아랫줄이다 (밑동이 판의 맨 아래에 와야 나무가 뜨지 않는다).
  장면이 카드를 열십자로 세우므로 가로 가운데를 맞춘다 (치우쳐 있으면 줄기가 둘로 보인다).
  centre 'tip': 나무 꼭대기 (밑동 둘레에는 풀과 덤불이 있어 꼭대기로 줄기 자리를 잡는다). 'mass': 덩어리의 무게중심.
  tall: 세로 최대 (가로 최대와 함께 지킨다). 색 번짐 채우기는 band와 같다.
  square: 정사각형 판에 쓰는 카드. 덩어리가 변의 이 비율을 차지하게 투명 여백을 둘러 정사각형으로 만든다 (구름바다의 구름).
- clear: 불투명도(0~255)가 이보다 낮은 곳을 비운다 (둘레에 옅은 얼룩이 넓게 깔린 그림. 어차피 그려지지 않는 값이다). band와 card에 쓴다.
- alpha: 윤곽을 빌려 올 그림 (밤 그림의 나무가 낮 그림과 조금 어긋나, 해 질 무렵 두 겹으로 비치는 것을 막는다). 원본마다 하나.
- mean: 보이는 곳의 평균색을 이 값에 맞춘다.
- like: (그림, 세기). 밝기를 그 그림의 평균과 퍼진 정도(×세기)에 맞추고, 색은 그 그림에서 같은 밝기인 곳의 색을 입힌다 (앞쪽 구름 카드를 뒤쪽 구름 띠와 같은 색으로).
- tile: 불투명 재질 타일. 가장자리 EDGE px을 맞은편과 섞어 네 방향이 이어지게 한다 (그만큼 그림이 작아진다).
"""
import os

import numpy as np
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'src/scene/tex')
EDGE = 96

FOREST = 'assets/textures/frost-forest/'
GARDEN = 'assets/textures/flower-garden/'
WHEAT = 'assets/textures/wheat/'
LAKE = 'assets/textures/mirror-lake/v2/'
CLOUD = 'assets/textures/cloud-sea/v2/'
# (원본, 결과 이름, 종류, 가로 최대, 손볼 곳)
FILES = [
    *((f'assets/textures/cabin/{name}.png', f'cabin-{name}', 'tile', 512, {})
      for name in ('carpet', 'ceiling')),
    *((f'assets/textures/train/{name}.png', f'train-{name}', 'tile', 512, {})
      for name in ('body-grain', 'deck')),
    *((f'assets/textures/cloud-sea/{name}.png', f'cloud-sea-{name}', 'tile', 512, {})
      for name in ('rock-cliff', 'rock-moss', 'stone-viaduct', 'facade')),
    ('assets/concept/frost-forest/pilot/ground-snow.png', 'frost-forest-ground-snow', 'tile', 1024, {}),
    # 양끝 8px 안쪽에서 윤곽선 높이가 3px 차이로 만난다 (2px 안쪽은 불투명한 줄이 15줄 대 32줄)
    (FOREST + 'near-forest-day.png', 'frost-forest-near-forest-day-3', 'band', 2048, {'inset': 8}),
    # 먼 산은 화면에서 커 보이므로 줄이지 않는다. 583줄부터는 바닥이 들쭉날쭉하다
    (FOREST + 'far-mountains-day.png', 'frost-forest-far-mountains-day', 'band', 4096, {'inset': 2, 'floor': 583}),
    # 가까운 나무도 화면에서 700px을 넘지 않는다
    *((FOREST + f'pine-{i}.png', f'frost-forest-fir-{i}', 'card', 768, {'tall': 768, 'centre': 'tip'}) for i in (1, 2, 3, 4)),
    # A–B를 번갈아 놓는 띠. A→B는 4px 안쪽, B→A는 12px 안쪽에서 윤곽선이 1~2px 차이로 만난다
    ((GARDEN + 'near-garden-day.png', GARDEN + 'near-garden-day-alt.png'), 'flower-garden-near-garden-day', 'band', 4096,
     {'inset': ((12, 4), (4, 12))}),
    # 양끝의 윤곽선은 1px 차이로 만나지만 색이 10단계쯤 달라, 선로 정면에서 세로선이 보인다 → 96px을 섞는다
    (GARDEN + 'far-hills-day.png', 'flower-garden-far-hills-day', 'band', 4096, {'inset': 2, 'floor': 563, 'blend': 96}),
    *((GARDEN + f'flower-mound-{i}.png', f'flower-garden-mound-{i}', 'card', 768, {'tall': 384, 'centre': 'mass'}) for i in (1, 2, 3, 4)),
    (GARDEN + 'ground-meadow.png', 'flower-garden-ground-meadow', 'tile', 1024, {'quality': 84}), # 풀결이 짙어 압축 흔적이 묻힌다
    # A–B를 번갈아 놓는 띠. A가 B보다 7.7% 작게 그려져 있어 그만큼 키우고 바닥을 맞춘다: 윤곽이 A→B 0px, B→A 1px 차이로 만난다
    ((WHEAT + 'near-field-day.png', WHEAT + 'near-field-day-alt.png'), 'wheat-near-field-day', 'band', 4096,
     {'inset': ((3, 5), (5, 2)), 'match': ((153 / 142, 510), (1, 524))}),
    # 양끝의 윤곽선은 2px 차이로 만나지만 색이 10단계쯤 다르다 → 96px을 섞는다
    (WHEAT + 'far-hills-day.png', 'wheat-far-hills-day', 'band', 4096, {'inset': 12, 'floor': 568, 'blend': 96}),
    *((WHEAT + f'wheat-mound-{i}.png', f'wheat-mound-{i}', 'card', 768, {'tall': 512, 'centre': 'mass'}) for i in (1, 2, 3, 4)),
    (WHEAT + 'windmill.png', 'wheat-windmill', 'card', 512, {'tall': 512, 'centre': 'mass'}),
    (WHEAT + 'ground-wheat.png', 'wheat-ground', 'tile', 1024, {'quality': 84}),
    # A–B를 번갈아 놓는 띠. 바닥은 A 500줄, B 506줄. 이만큼 안쪽에서 만나면 윤곽이 두 방향 모두 0px 차이다
    ((LAKE + 'near-shore-day.png', LAKE + 'near-shore-day-alt.png'), 'mirror-lake-near-shore-day', 'band', 4096,
     {'inset': ((32, 84), (26, 74)), 'match': ((1, 500), (1, 506)), 'clear': 100}),
    ((LAKE + 'near-shore-night.png', LAKE + 'near-shore-night-alt.png'), 'mirror-lake-near-shore-night', 'band', 4096,
     {'alpha': (LAKE + 'near-shore-day.png', LAKE + 'near-shore-day-alt.png'), 'inset': ((32, 84), (26, 74)), 'match': ((1, 500), (1, 506)), 'clear': 100, 'mean': (16, 33, 42)}),
    (CLOUD + 'islands-day.png', 'cloud-sea-islands-day-2', 'band', 4096, {'floor': 575, 'clear': 100}),
    # 양끝 열은 서로 같은 색이지만 다른 그림이라, 끝의 몇 px이 같은 색으로 늘어져 있다 → 섞지 않고 그대로 잇는다
    (CLOUD + 'cloud-sea-day.png', 'cloud-sea-day-2', 'band', 4096, {}),
    (CLOUD + 'far-peaks-day.png', 'cloud-sea-far-peaks-day-2', 'band', 4096, {}),
    (LAKE + 'far-hills-day.png', 'mirror-lake-far-hills-day', 'band', 4096, {}),
    # 구름 띠(cloud-sea-day-2)의 색을 따르므로 그보다 뒤에 둔다
    *((CLOUD + f'cloud-puff-{i}.png', f'cloud-sea-puff-{i}', 'card', 768, {'centre': 'mass', 'square': 0.93, 'clear': 60, 'like': ('src/scene/tex/cloud-sea-day-2.webp', 0.75)}) for i in range(1, 7)),
]


def bleed(px, passes=48):
    """투명한 곳의 색을 이웃한 보이는 색으로 채운다 (알파는 그대로)."""
    rgb = px[..., :3].astype(np.float32)
    known = px[..., 3] > 127 # 반투명 가장자리의 색(크로마키 찌꺼기)은 믿지 않는다
    rgb[~known] = 0
    for _ in range(passes):
        if known.all():
            break
        total, count = np.zeros_like(rgb), np.zeros(known.shape, np.float32)
        for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0)):
            total += np.roll(rgb * known[..., None], (dy, dx), (0, 1))
            count += np.roll(known, (dy, dx), (0, 1))
        grow = ~known & (count > 0)
        rgb[grow] = total[grow] / count[grow][:, None]
        known = known | grow
    px[..., :3] = rgb.round().astype(np.uint8)
    return px


def seamless(px, edge=EDGE, axes=(0, 1)):
    """가장자리 edge px을 맞은편 바깥쪽과 섞는다. 결과는 edge만큼 작고, 반복하면 원본에서 이웃이던 줄끼리 만난다."""
    f = px.astype(np.float32)
    for axis in axes:
        n = f.shape[axis] - edge
        head, tail = np.take(f, range(edge), axis), np.take(f, range(n, n + edge), axis)
        t = np.linspace(0, 1, edge).reshape((-1, 1, 1) if axis == 0 else (1, -1, 1))
        body = np.take(f, range(n), axis)
        mixed = tail * (1 - t) + head * t
        if axis == 0:
            body[:edge] = mixed
        else:
            body[:, :edge] = mixed
        f = body
    return f.round().astype(np.uint8)


def recolour(px, model, force):
    """px의 밝기 분포와 색을 model에 맞춘다 (알파는 그대로)."""
    luma = lambda a: a[..., :3] @ np.array([0.299, 0.587, 0.114])
    seen = model[model[..., 3] >= 250]
    there, here = luma(seen), luma(px)
    solid = here[px[..., 3] >= 250]
    want = (here - solid.mean()) * (there.std() / solid.std() * force) + there.mean()
    # 밝기 8단계마다 model의 평균색. 너무 드문 밝기(앞뒤 2%)는 쓰지 않는다
    low, high = np.percentile(there, [2, 98])
    steps = np.arange(low, high, 8)
    ramp = np.array([seen[(there >= v) & (there < v + 8)][:, :3].mean(0) for v in steps])
    at = np.clip(want, low, high)
    px[..., :3] = np.stack([np.interp(at, steps + 4, ramp[:, c]) for c in range(3)], -1).round()


os.makedirs(OUT, exist_ok=True)
for src, name, kind, max_w, fix in FILES:
    srcs = [src] if isinstance(src, str) else src
    inset = fix.get('inset', 0)
    insets = [(inset, inset)] if isinstance(inset, int) else inset
    parts = [np.array(Image.open(os.path.join(ROOT, path)).convert('RGB' if kind == 'tile' else 'RGBA')) for path in srcs]
    if 'alpha' in fix:
        for part, path in zip(parts, fix['alpha']):
            bleed(part)[..., 3] = np.array(Image.open(os.path.join(ROOT, path)).convert('RGBA'))[..., 3]
    if 'mean' in fix:
        for part in parts:
            solid = part[..., 3] >= 250
            part[..., :3] = np.clip(part[..., :3] * (np.array(fix['mean']) / part[solid][:, :3].mean(0)), 0, 255).round()
    if 'like' in fix:
        model, force = fix['like']
        for part in parts:
            recolour(part, np.array(Image.open(os.path.join(ROOT, model)).convert('RGBA')), force)
    parts = [part[:, l:part.shape[1] - r] for part, (l, r) in zip(parts, insets)]
    if 'match' in fix:
        sized = [Image.fromarray(part[:floor]).resize((round(part.shape[1] * k), round(floor * k)), Image.LANCZOS) for part, (k, floor) in zip(parts, fix['match'])]
        top = max(p.height for p in sized)
        parts = [np.pad(np.array(p), ((top - p.height, 0), (0, 0), (0, 0))) for p in sized]
    img = Image.fromarray(np.concatenate(parts, axis=1))
    if 'clear' in fix:
        cleared = np.array(img)
        cleared[cleared[..., 3] < fix['clear'], 3] = 0
        img = Image.fromarray(cleared)
    if kind != 'tile':
        alpha = np.array(img)[..., 3]
        rows = np.where((alpha > 5).any(axis=1))[0]
        # 바닥은 여유 없이: 그림 바닥이 땅이다
        floor = fix.get('floor', (np.where((alpha > 127).any(axis=1))[0] if kind == 'card' else rows)[-1] + 1)
        left, right = 0, img.width
        if kind == 'card':
            cols = np.where((alpha > 5).any(axis=0))[0]
            left, right = max(cols[0] - 2, 0), cols[-1] + 3
            if fix['centre'] == 'tip':
                stem = np.where((alpha[rows[0]:rows[0] + (floor - rows[0]) // 30] > 127).any(axis=0))[0]
                mid = (stem[0] + stem[-1] + 1) / 2
            else:
                mid = (alpha.sum(axis=0) * np.arange(img.width)).sum() / alpha.sum() + 0.5
            half = max(mid - left, right - mid)
            left, right = round(mid - half), round(mid + half) # 그림 밖으로 나간 만큼은 투명하게 채워진다
        img = img.crop((left, max(rows[0] - 2, 0), right, floor))
        if 'square' in fix:
            side = round(max(img.size) / fix['square'])
            card = Image.new('RGBA', (side, side))
            card.paste(img, ((side - img.width) // 2, (side - img.height) // 2))
            img = card
    # 줄인 다음에 손본다 (먼저 하면 줄이면서 이음매가 다시 어긋나고, 채워 둔 색이 지워진다)
    grow = EDGE if kind == 'tile' else 0
    scale = min((max_w + grow) / img.width, fix.get('tall', img.height) / img.height)
    if scale < 1:
        img = img.resize((round(img.width * scale), round(img.height * scale)), Image.LANCZOS)
    px = seamless(np.array(img), fix['blend'], (1,)) if 'blend' in fix else np.array(img)
    img = Image.fromarray(seamless(px) if kind == 'tile' else bleed(px))
    out = os.path.join(OUT, name + '.webp')
    # exact: 투명한 곳에 채운 색을 지우지 않는다. 눈밭 타일은 굴곡이 옅어서(밝기 차 5단계) 압축이 세면 이음매가 다시 보인다
    img.save(out, quality=fix.get('quality', 92 if kind == 'tile' else 82), alpha_quality=90, method=6, exact=True)
    print('wrote', out, img.size, img.mode, os.path.getsize(out), 'bytes')

"""design 텍스처(assets/textures/, PNG)를 배포용 WebP로 바꿔 src/scene/tex/ 에 둔다.

실행: blender -b -P blender/convert_textures.py
design이 같은 파일명으로 다시 만들면 이 스크립트만 다시 돌리면 된다. 원본(assets/textures/)은 건드리지 않는다.
- cabin/: 1024 RGB
- mirror-lake/ 투명 레이어(먼 산·호숫가·구름): 알파가 있는 줄만 남기도록 위아래를 잘라 낸다
  → three 쪽은 '그림 바닥 = 수평선'으로 놓고 가로세로 비율만으로 크기를 정한다. RGBA로 저장.
- mirror-lake/sky-night: 불투명 파노라마 (아래 = 수평선, 위 = 천정), 자르지 않는다.
Blender의 WebP 저장은 알파를 버리므로, 자르기·줄이기는 Blender에서 하고 PNG로 쓴 뒤 cwebp(libwebp)로
WebP를 만든다. cwebp가 없으면 Blender WebP(알파 없음)로 대신한다.
"""
import os
import shutil
import subprocess
import tempfile

import bpy
import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, 'assets/textures')
OUT = os.path.join(ROOT, 'src/scene/tex')

# 파일별 (최대 가로, 품질). 첫 다운로드 3MB 이하를 위해 원경은 2048 폭, 밤하늘은 별이 뭉개지지 않게 4096.
SIZE = {'sky-night': (4096, 80), 'clouds-day': (2048, 80)}
DEFAULT = {'cabin': (1024, 80), 'mirror-lake': (2048, 80)}

scene = bpy.context.scene
s = scene.render.image_settings
os.makedirs(OUT, exist_ok=True)


CWEBP = shutil.which('cwebp')
TMP = tempfile.mkdtemp()


def crop_to_alpha(img):
    """알파가 있는 줄(위아래)만 남긴 새 이미지. 위아래 2px 여유."""
    w, h = img.size
    px = np.empty(w * h * 4, dtype=np.float32)
    img.pixels.foreach_get(px)
    px = px.reshape(h, w, 4)                     # Blender는 아래 줄부터
    rows = np.where(px[:, :, 3].max(axis=1) > 0.02)[0]
    if len(rows) == 0:
        return img
    y0, y1 = max(rows[0] - 2, 0), min(rows[-1] + 3, h)
    out = bpy.data.images.new(img.name + '_crop', w, y1 - y0, alpha=True)
    out.pixels.foreach_set(px[y0:y1].ravel())
    out.update()  # 색공간 설정을 바꾸면 버퍼가 다시 생성돼 지워지므로 건드리지 않는다 (기본 sRGB)
    return out


for sub in ('cabin', 'mirror-lake'):
    folder = os.path.join(SRC, sub)
    if not os.path.isdir(folder):
        print('skip', sub)
        continue
    for name in sorted(os.listdir(folder)):
        if not name.lower().endswith('.png'):
            continue
        key = name[:-4]
        max_w, quality = SIZE.get(key, DEFAULT[sub])
        img = bpy.data.images.load(os.path.join(folder, name))
        _ = img.pixels[0]  # 픽셀을 메모리에 올려야 scale이 먹는다
        layer = sub == 'mirror-lake' and key != 'sky-night'
        w, h = img.size
        if w > max_w:  # 불러온 이미지에서 먼저 줄인다 (자른 '생성 이미지'를 scale하면 검게 다시 생성됨)
            img.scale(max_w, max(1, round(h * max_w / w)))
        if layer:
            img = crop_to_alpha(img)
        out = os.path.join(OUT, key + '.webp')
        if CWEBP:
            s.file_format = 'PNG'
            s.color_mode = 'RGBA' if layer else 'RGB'
            s.compression = 0
            png = os.path.join(TMP, key + '.png')
            img.save_render(png, scene=scene)
            subprocess.run([CWEBP, '-quiet', '-q', str(quality), '-alpha_q', '85', '-m', '6', png, '-o', out], check=True)
        else:
            s.file_format = 'WEBP'
            s.color_mode = 'RGB'
            s.quality = quality
            img.save_render(out, scene=scene)
        print('wrote', out, tuple(img.size), os.path.getsize(out), 'bytes', 'RGBA' if layer else 'RGB')

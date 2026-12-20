"""열린 객차(통로 + 4인 부스 2개) 내부를 모델링하고 AO(접촉 그림자) 라이트맵을 구워 glb로 내보낸다.

실행: blender -b -P blender/build_cabin.py  (AO 굽기 포함 약 3분)
결과: src/scene/cabin.glb (Draco), src/scene/cabin-ao.webp, src/scene/cabin-lamp.webp

좌표는 three.js 기준(미터, y 위, 큰 창 z=-2 = 열차 맨 뒤, 진행 방향 +z). 벽마다 로컬(u: 벽을 따라, v: 위, w: 안쪽).
이름 규칙 (src/scene/cabin.ts가 읽는다)
- 재질 이름 = three 재질 키
- ink_ 로 시작하는 오브젝트 = 외곽선(inverted hull)을 붙일 소품
- 빈 오브젝트 L_* = 램프 빛 위치, 사용자 속성 range·power
"""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bmesh  # noqa: E402
import bpy  # noqa: E402
from mathutils import Matrix, Vector  # noqa: E402

from mathutils.geometry import interpolate_bezier

import geo  # noqa: E402
from geo import B, MATS, box, frame, lathe, new_obj, rrect, slab, sweep, tube  # noqa: E402,F401

OUT_GLB = os.path.join(geo.ROOT, 'src/scene/cabin.glb')
OUT_AO = os.path.join(geo.ROOT, 'src/scene/cabin-ao.webp')
OUT_LAMP = os.path.join(geo.ROOT, 'src/scene/cabin-lamp.webp')

W, FRONT, BACK, WALL_H, ARCH, T = 1.4, -3.0, 3.0, 2.3, 0.35, 0.1  # FRONT = 열차 맨 뒤(테라스 쪽)
R = (W * W + ARCH * ARCH) / (2 * ARCH)          # 천장 아치 반지름
CY = WALL_H + ARCH - R                          # 아치 중심 높이
HALF = math.asin(W / R)

geo.init({
    'wall': (0.32, 0.08, 0.04), 'trim': (0.14, 0.04, 0.02), 'leather': (0.03, 0.02, 0.018),
    'brass': (0.6, 0.42, 0.15), 'ceiling': (0.8, 0.68, 0.48), 'floor': (0.06, 0.03, 0.02),
    'carpet': (0.22, 0.04, 0.04), 'lamp': (1.0, 0.75, 0.4), 'doorGlass': (0.8, 0.55, 0.3),
    'paper': (0.85, 0.8, 0.7), 'coffee': (0.16, 0.08, 0.04), 'book': (0.25, 0.2, 0.08), 'suitcase': (0.25, 0.1, 0.04),
})
coll = geo.coll

FR = {
    'front': frame((0, 0, FRONT), (1, 0, 0), (0, 0, 1)),
    'left': frame((-W, 0, 0), (0, 0, -1), (1, 0, 0)),
    'right': frame((W, 0, 0), (0, 0, 1), (-1, 0, 0)),
    'back': frame((0, 0, BACK), (-1, 0, 0), (0, 0, -1)),
    'room': frame((0, 0, 0), (1, 0, 0), (0, 0, 1)),   # u=x, w=z
}

# 몰딩 단면 (a: 바깥쪽, b: 벽에서 튀어나온 높이)
PROF_WINDOW = [(-0.06, 0), (-0.06, 0.035), (-0.05, 0.05), (-0.03, 0.06), (0.0, 0.056), (0.018, 0.044),
               (0.034, 0.04), (0.05, 0.03), (0.06, 0.012), (0.06, 0)]
PROF_PANEL = [(-0.016, 0), (-0.016, 0.01), (-0.008, 0.02), (0.004, 0.024), (0.014, 0.016), (0.02, 0.006), (0.02, 0)]


def molded_panel(fr, name, u0, v0, u1, v1, w=0.0):
    """도드라진 판 + 둘레 몰딩 (02의 벽 패널)"""
    box(fr, name + '_f', 'wall', (u1 - u0 - 0.03, v1 - v0 - 0.03, 0.012), ((u0 + u1) / 2, (v0 + v1) / 2, w + 0.006), 0.004)
    path = [(x, y, w) for x, y in rrect(u0, v0, u1, v1, 0)]
    sweep(fr, name + '_m', 'trim', path, PROF_PANEL)


def panel_row(fr, name, u0, u1, v0, v1, max_w=0.7, gap=0.06, w=0.0):
    n = max(1, math.ceil((u1 - u0) / max_w))
    pw = (u1 - u0 - gap * (n + 1)) / n
    if pw < 0.12:
        return
    for i in range(n):
        a = u0 + gap + i * (pw + gap)
        molded_panel(fr, f'{name}{i}', a, v0, a + pw, v1, w)


def window_frame(fr, name, hole, sash=False):
    x0, y0, x1, y1, r = hole
    o = 0.06
    sweep(fr, name + '_m', 'trim', [(x, y, 0) for x, y in rrect(x0 - o, y0 - o, x1 + o, y1 + o, r + o)], PROF_WINDOW)
    tube(fr, name + '_rim', 'brass', [(x, y, -0.035) for x, y in rrect(x0, y0, x1, y1, r)], 0.008, closed=True)
    box(fr, name + '_sill', 'trim', (x1 - x0 + 0.26, 0.04, 0.14), ((x0 + x1) / 2, y0 - o - 0.02, 0.06), 0.012)
    box(fr, name + '_sill2', 'trim', (x1 - x0 + 0.18, 0.03, 0.08), ((x0 + x1) / 2, y0 - o - 0.055, 0.035), 0.008)
    if sash:
        ym = (y0 + y1) / 2
        box(fr, name + '_sash', 'trim', (x1 - x0, 0.05, 0.05), ((x0 + x1) / 2, ym, -0.04), 0.008)
        box(fr, name + '_lower', 'trim', (x1 - x0, 0.06, 0.04), ((x0 + x1) / 2, y0 + 0.03, -0.045), 0.008)
        box(fr, name + '_latch', 'brass', (0.06, 0.018, 0.025), ((x0 + x1) / 2, ym + 0.03, -0.012), 0.004)


def sconce(fr, name, u, v=1.5):
    box(fr, name + '_plate', 'brass', (0.07, 0.13, 0.014), (u, v, 0.007), 0.005)
    tube(fr, 'ink_' + name + '_arm', 'brass', [(u, v - 0.02, 0.01), (u, v - 0.02, 0.1), (u, v + 0.02, 0.17), (u, v + 0.08, 0.2)],
         0.008, up=(1, 0, 0))
    lathe(fr, 'ink_' + name + '_shade', 'lamp',
          [(0.09, -0.07), (0.084, -0.064), (0.05, 0.06), (0.044, 0.062), (0.078, -0.07)], (u, v + 0.15, 0.2), 28, True)
    lathe(fr, name + '_cap', 'brass', [(0.0, 0.07), (0.05, 0.068), (0.055, 0.058), (0.0, 0.058)], (u, v + 0.15, 0.2), 20, True)


def rack(fr, name, u0, u1, v=2.0):
    """놋쇠 짐칸: 까치발 + 봉 여러 개"""
    us = [u0 + 0.05, u1 - 0.05]
    if u1 - u0 > 2.6:  # 가운데 까치발은 아주 긴 짐칸에만 (창 위를 가리지 않게)
        us.append((u0 + u1) / 2)
    for i, u in enumerate(us):
        tube(fr, f'ink_{name}_br{i}', 'brass',
             [(u, v - 0.3, 0.005), (u, v - 0.24, 0.1), (u, v - 0.14, 0.22), (u, v - 0.02, 0.34)], 0.011, up=(1, 0, 0))
        tube(fr, f'ink_{name}_top{i}', 'brass', [(u, v, 0.0), (u, v, 0.38)], 0.011, up=(1, 0, 0))
        box(fr, f'{name}_pl{i}', 'brass', (0.04, 0.36, 0.012), (u, v - 0.16, 0.006), 0.004)
    for j, w in enumerate((0.07, 0.13, 0.19, 0.25, 0.31)):
        tube(fr, f'ink_{name}_r{j}', 'brass', [(u0, v + 0.012, w), (u1, v + 0.012, w)], 0.007, up=(0, 1, 0))
    tube(fr, f'ink_{name}_lip', 'brass', [(u0, v + 0.05, 0.37), (u1, v + 0.05, 0.37)], 0.01, up=(0, 1, 0))
    tube(fr, f'ink_{name}_lip2', 'brass', [(u0, v, 0.38), (u1, v, 0.38)], 0.01, up=(0, 1, 0))


def bench(fr, name, u0, u1, d=0.5):
    """가죽 벤치: 나무 받침 + 방석 + 세로로 말린 등받이 (w=0 이 벽, 객실 쪽 +w를 향함)"""
    cu, L = (u0 + u1) / 2, u1 - u0
    box(fr, f'ink_{name}_base', 'trim', (L, 0.32, d - 0.06), (cu, 0.16, (d - 0.06) / 2 + 0.03), 0.012)
    molded_panel(fr, f'{name}_bp', u0 + 0.08, 0.06, u1 - 0.08, 0.26, d - 0.03 + 0.0)
    n = max(1, round(L / 0.5))
    cw = (L - 0.02) / n
    for i in range(n):
        box(fr, f'ink_{name}_cush{i}', 'leather', (cw - 0.012, 0.13, d - 0.04),
            (u0 + 0.01 + cw * (i + 0.5), 0.385, d / 2), 0.05, 4)
    # 등받이: 02처럼 매끈한 한 장짜리 가죽 쿠션
    box(fr, f'ink_{name}_back', 'leather', (L - 0.03, 0.58, 0.15), (cu, 0.75, 0.085), 0.07, 6)
    box(fr, f'ink_{name}_cap', 'trim', (L + 0.04, 0.05, 0.17), (cu, 1.06, 0.085), 0.015)
    # 팔걸이 단면은 둥근 가죽 모서리를 따라 일정한 각도로 나눈다.
    prof = rrect(-.036, -.046, .036, .046, .028, 5)
    for s, u in ((-1, u0), (1, u1)):
        uu = u + s * 0.005
        # 세 곡선의 접선을 맞추고 앞쪽 굽이에만 촘촘하게 점을 배치한다.
        def arc(a, b, c, end, steps):
            return interpolate_bezier(*(Vector((uu, y, w)) for y, w in (a, b, c, end)), steps + 1)

        path = arc((.64, .04), (.651, .15), (.665, .29), (.665, d - .07), 6)
        path += arc((.665, d - .07), (.665, d - .02), (.627, d + .02), (.575, d + .02), 12)[1:]
        path += arc((.575, d + .02), (.49, d + .02), (.457, d - .005), (.457, d - .09), 10)[1:]
        sweep(fr, f'ink_{name}_arm{s}', 'leather', path, prof, up=(1, 0, 0), closed=False, closed_profile=True)
        box(fr, f'ink_{name}_side{s}', 'trim', (0.06, 0.3, d - 0.08), (uu, 0.47, d / 2 - 0.02), 0.02, 3)


# ── 배치: 가운데 통로(x ±0.35), 왼쪽 부스 A·오른쪽 부스 B (z -1.1..1.1, 옆벽에 큰 창), 양 끝 구역(작은 창·수납장), 양 끝 출입문 ──
# 뒤(-z) 출입문 너머가 테라스(build_train.py). 내 자리 seat-0 = 부스 A 창가.
arch = [(R * math.sin(a), CY + R * math.cos(a)) for a in [HALF - 2 * HALF * i / 24 for i in range(25)]]
outline_end = [(-W, 0), (W, 0)] + arch
BIG = (-0.85, 0.78, 0.85, 1.95, 0.1)        # 부스 큰 창 (옆벽 로컬 u, v)
SMALL_V = (1.0, 1.85)
DOOR = (-0.42, 0.0, 0.42, 2.02)


def door_set(fr, name):
    """출입문 둘레 몰딩 + 문짝(간유리·손잡이). 문짝 오브젝트 목록을 돌려준다."""
    o = 0.06
    sweep(fr, f'{name}_m', 'trim', [(DOOR[2] + o, 0, 0), (DOOR[2] + o, DOOR[3] + o, 0), (DOOR[0] - o, DOOR[3] + o, 0),
                                    (DOOR[0] - o, 0, 0)], PROF_WINDOW, closed=False)
    n0 = len(geo.objects)
    leaf = fr @ Matrix.Translation((0, 0, -0.025))
    slab(leaf, f'{name}_leaf', 'wall', rrect(-0.435, 0, 0.435, 2.03, 0), [rrect(-0.3, 1.24, 0.3, 1.86, 0.03)], 0.05)
    molded_panel(fr, f'{name}_low0', -0.32, 0.12, 0.32, 0.55, -0.025)
    molded_panel(fr, f'{name}_low1', -0.32, 0.65, 0.32, 1.12, -0.025)
    box(fr, f'{name}_glass', 'doorGlass', (0.6, 0.62, 0.02), (0, 1.55, -0.05), 0)
    sweep(fr, f'{name}_glass_m', 'trim', [(x, y, -0.025) for x, y in rrect(-0.32, 1.22, 0.32, 1.88, 0.04)], PROF_PANEL)
    knob = lathe(fr, f'ink_{name}_knob', 'brass', [(0.0, 0.0), (0.012, 0.0), (0.012, 0.03), (0.03, 0.05), (0.03, 0.07), (0.0, 0.08)],
                 (0, 0, 0), 16, True)
    knob.matrix_world = fr @ Matrix.Translation((0.32, 1.0, -0.025)) @ Matrix.Rotation(math.pi / 2, 4, 'X')
    box(fr, f'{name}_plate', 'brass', (0.05, 0.2, 0.01), (0.32, 1.0, -0.02), 0.004)
    return geo.objects[n0:]


def end_wall(fr, name, windows, animated):
    holes = [rrect(*DOOR, 0)] + [rrect(a, 1.05, b, 1.75, 0.05) for a, b in windows]
    slab(fr, f'{name}_wall', 'wall', outline_end, holes)
    for i, (a, b) in enumerate(windows):
        window_frame(fr, f'{name}_win{i}', (a, 1.05, b, 1.75, 0.05), sash=False)
    leaf = door_set(fr, f'{name}_door')
    for i, (a, b) in enumerate(((-1.3, -0.56), (0.56, 1.3))):
        molded_panel(fr, f'{name}_low{i}', a, 0.14, b, 0.82)
    box(fr, f'{name}_chair', 'trim', (2.8, 0.04, 0.05), (0, 0.9, 0.025), 0.01)
    box(fr, f'{name}_rail', 'trim', (2.8, 0.06, 0.07), (0, 2.16, 0.035), 0.012)
    box(fr, f'{name}_base', 'trim', (2.8, 0.1, 0.03), (0, 0.05, 0.015), 0.006)
    for x in (-1.33, 1.33):
        box(fr, f'{name}_pil{x}', 'trim', (0.08, WALL_H, 0.07), (x, WALL_H / 2, 0.035), 0.012)
    if animated:  # 뒷문: 경첩(오른쪽 문틀)에 빈 오브젝트를 두고 문짝을 그 자식으로 → three에서 열고 닫는다
        hinge = fr @ Matrix.Translation((DOOR[2], 0, -0.025))
        pivot = bpy.data.objects.new(f'door_{name}', None)
        pivot.matrix_world = hinge
        coll.objects.link(pivot)
        for ob in leaf:
            mw = ob.matrix_world.copy()
            ob.parent = pivot
            ob.matrix_world = mw
            geo.objects.remove(ob)
            SEPARATE.append(ob)


SEPARATE = []   # 합치지 않고 따로 내보낼 오브젝트 (움직이는 문)

# 뒷벽(테라스 쪽, z=-3): 출입문 + 양옆 작은 창. 앞벽(z=+3, 탄수차 쪽): 출입문
end_wall(frame((0, 0, FRONT), (1, 0, 0), (0, 0, 1)), 'rear', [(-1.12, -0.68), (0.68, 1.12)], True)
end_wall(frame((0, 0, BACK), (-1, 0, 0), (0, 0, -1)), 'front', [], False)

# ── 옆벽: 부스 큰 창 + 양 끝 구역 작은 창 ──
SIDE = {  # 로컬 u: 왼쪽 = -z, 오른쪽 = z
    'left': dict(small=[(1.75, 2.5), (-2.5, -1.75)], fr=frame((-W, 0, 0), (0, 0, -1), (1, 0, 0))),
    'right': dict(small=[(-2.5, -1.75), (1.75, 2.5)], fr=frame((W, 0, 0), (0, 0, 1), (-1, 0, 0))),
}
TABLE_Y, TABLE_THICKNESS = 0.69, 0.035
TABLE_TOP = TABLE_Y + TABLE_THICKNESS / 2
for side, cfg in SIDE.items():
    fr = cfg['fr']
    smalls = [(a, SMALL_V[0], b, SMALL_V[1], 0.06) for a, b in cfg['small']]
    slab(fr, f'{side}_wall', 'wall', [(FRONT, 0), (BACK, 0), (BACK, WALL_H), (FRONT, WALL_H)], [rrect(*BIG)] + [rrect(*h) for h in smalls])
    window_frame(fr, f'{side}_big', BIG)
    tube(fr, f'ink_{side}_bar', 'brass', [(-0.3, 0.64, 0.0), (-0.3, 0.64, 0.12), (-0.27, 0.64, 0.15), (0.27, 0.64, 0.15),
                                          (0.3, 0.64, 0.12), (0.3, 0.64, 0.0)], 0.013, up=(0, 1, 0))
    for i, h in enumerate(smalls):
        window_frame(fr, f'{side}_win{i}', h, sash=True)
    panel_row(fr, f'{side}_low', FRONT + 0.06, BACK - 0.06, 0.14, 0.74, 0.62)
    cuts = sorted([(FRONT, FRONT), (BIG[0] - 0.07, BIG[2] + 0.07)] + [(a - 0.07, b + 0.07) for a, b in cfg['small']] + [(BACK, BACK)])
    for i in range(len(cuts) - 1):
        panel_row(fr, f'{side}_up{i}', cuts[i][1], cuts[i + 1][0], 0.98, 1.92, 0.6)
    molded_panel(fr, f'{side}_head', -0.8, 2.08, 0.8, 2.26)
    box(fr, f'{side}_chair', 'trim', (6.0, 0.04, 0.05), (0, 0.82, 0.025), 0.01)
    box(fr, f'{side}_cornice', 'trim', (6.0, 0.08, 0.09), (0, WALL_H - 0.04, 0.045), 0.015)
    box(fr, f'{side}_cornice2', 'trim', (6.0, 0.04, 0.13), (0, WALL_H - 0.1, 0.065), 0.01)
    box(fr, f'{side}_base', 'trim', (6.0, 0.1, 0.03), (0, 0.05, 0.015), 0.006)
    for x in (-1.15, 1.15):  # 부스 칸막이 기둥
        box(fr, f'{side}_pil{x}', 'trim', (0.07, WALL_H, 0.06), (x, WALL_H / 2, 0.03), 0.012)
    for i, u in enumerate((-1.0, 1.0)):
        sconce(fr, f'{side}_lamp{i}', u)
    rack(fr, f'{side}_rack', -1.1, 1.1)
    # 탁자 (창 아래, 벽에 붙은 상판 + 기둥 하나)
    box(fr, f'ink_{side}_table', 'trim', (0.72, TABLE_THICKNESS, 0.55), (0, TABLE_Y, 0.3), 0.014, 3)
    lathe(fr, f'ink_{side}_tleg', 'brass', [(0.0, 0.0), (0.12, 0.0), (0.12, 0.015), (0.03, 0.04), (0.02, 0.3), (0.028, 0.65),
                                           (0.05, 0.675), (0.0, 0.675)], (0, 0, 0.42), 18, True)
    box(fr, f'{side}_tbrk', 'brass', (0.5, 0.03, 0.06), (0, 0.66, 0.03), 0.005)
    # 양 끝 구역 수납장 (작은 창 아래)
    for i, (a, b) in enumerate(cfg['small']):
        cu = (a + b) / 2
        box(fr, f'ink_{side}_cab{i}', 'trim', (0.8, 0.86, 0.38), (cu, 0.43, 0.19), 0.015)
        molded_panel(fr, f'{side}_cabp{i}a', cu - 0.36, 0.1, cu - 0.02, 0.76, 0.38)
        molded_panel(fr, f'{side}_cabp{i}b', cu + 0.02, 0.1, cu + 0.36, 0.76, 0.38)
        box(fr, f'{side}_cabtop{i}', 'trim', (0.86, 0.03, 0.42), (cu, 0.875, 0.21), 0.01)
    # 문 옆 세로 손잡이
    for i, u in enumerate((FRONT + 0.25, BACK - 0.25)):
        uu = -u if side == 'left' else u
        tube(fr, f'ink_{side}_grab{i}', 'brass', [(uu, 0.9, 0.0), (uu, 0.9, 0.07), (uu, 1.5, 0.07), (uu, 1.5, 0.0)], 0.013, up=(1, 0, 0))

# 부스 A 탁자 위: 책·찻잔. 부스 B 탁자: 책. 짐칸 위 가방.
fl, frr = SIDE['left']['fr'], SIDE['right']['fr']
box(fl, 'ink_book', 'book', (0.22, 0.03, 0.16), (-0.12, TABLE_TOP + 0.015, 0.32), 0.006)
SAUCER_CENTER, SAUCER_RIM, SAUCER_RADIUS = 0.006, 0.008, 0.065
CUP_FOOT = 0.028
CUP_Y = TABLE_TOP + SAUCER_CENTER + (SAUCER_RIM - SAUCER_CENTER) * CUP_FOOT / SAUCER_RADIUS
lathe(fl, 'ink_cup', 'paper', [(0.0, 0.0), (CUP_FOOT, 0.0), (0.04, 0.05), (0.036, 0.05), (0.024, 0.006), (0.0, 0.006)],
      (0.16, CUP_Y, 0.36), 20, True)
# 찻잔 속 커피: 안쪽 벽(반지름 0.024→0.036)이 높이 0.04에서 약 0.033
lathe(fl, 'ink_coffee', 'coffee', [(0.0, 0.0), (0.0335, 0.0), (0.0335, 0.004), (0.0, 0.004)], (0.16, CUP_Y + 0.036, 0.36), 20, True)
lathe(fl, 'ink_saucer', 'paper', [(0.0, 0.0), (0.045, 0.0), (SAUCER_RADIUS, SAUCER_RIM), (0.0, SAUCER_CENTER)], (0.16, TABLE_TOP, 0.36), 20, True)
box(frr, 'ink_bookB', 'book', (0.2, 0.04, 0.15), (0.1, TABLE_TOP + 0.02, 0.3), 0.006)
box(fl, 'ink_suitcase', 'suitcase', (0.55, 0.22, 0.3), (-0.45, 2.13, 0.2), 0.03, 3)
box(fl, 'suitcase_band', 'brass', (0.03, 0.225, 0.305), (-0.6, 2.13, 0.2), 0.006)
box(fl, 'suitcase_band2', 'brass', (0.03, 0.225, 0.305), (-0.3, 2.13, 0.2), 0.006)
box(frr, 'ink_hatbox', 'suitcase', (0.36, 0.2, 0.3), (0.5, 2.12, 0.2), 0.05, 4)

# ── 부스 벤치 4개 (마주 봄) ──
BENCH_Z = 1.05
for nm, fr, u0, u1 in (
    ('A1', frame((0, 0, BENCH_Z), (-1, 0, 0), (0, 0, -1)), 0.4, 1.38),
    ('A2', frame((0, 0, -BENCH_Z), (1, 0, 0), (0, 0, 1)), -1.38, -0.4),
    ('B1', frame((0, 0, BENCH_Z), (-1, 0, 0), (0, 0, -1)), -1.38, -0.4),
    ('B2', frame((0, 0, -BENCH_Z), (1, 0, 0), (0, 0, 1)), 0.4, 1.38),
):
    bench(fr, f'bench{nm}', u0, u1)
    # 벤치 등받이 뒤판 (통로·옆 부스에서 보이는 면)
    box(fr, f'{nm}_backboard', 'trim', (u1 - u0 + 0.04, 1.1, 0.04), ((u0 + u1) / 2, 0.55, -0.0), 0.012)

# 좌석 위치 (눈높이, three가 읽는다): seat-0 = 부스 A 창가. yaw = 바라보는 방향 (0 = -z)
SEATS = [(-1.02, 0.74, 0), (-0.6, 0.74, 0), (-1.02, -0.74, math.pi), (-0.6, -0.74, math.pi),
         (1.02, 0.74, 0), (0.6, 0.74, 0), (1.02, -0.74, math.pi), (0.6, -0.74, math.pi)]
for i, (x, z, yaw) in enumerate(SEATS):
    geo.empty(f'seat-{i}', (x, 1.2, z), yaw=yaw)

# ── 바닥·천장 ──
rm = FR['room']
box(rm, 'floor', 'floor', (2 * W, 0.04, BACK - FRONT), (0, -0.02, 0), 0)
box(rm, 'carpet', 'carpet', (0.7, 0.008, BACK - FRONT - 0.1), (0, 0.004, 0), 0.003)

bm = bmesh.new()
NA = 32
grid = []
for zi, z in enumerate((FRONT, BACK)):
    grid.append([bm.verts.new((R * math.sin(a), CY + R * math.cos(a), z))
                 for a in [-HALF + 2 * HALF * i / NA for i in range(NA + 1)]])
for i in range(NA):
    fc = bm.faces.new((grid[0][i], grid[0][i + 1], grid[1][i + 1], grid[1][i]))
    fc.normal_update()
    c = fc.calc_center_median()
    if fc.normal.dot(Vector((0, CY, c.z)) - c) < 0:
        fc.normal_flip()
new_obj('ceiling', bm, 'ceiling', rm)
for i, z in enumerate((-2.94, -1.95, -1.12, 0.0, 1.12, 1.95, 2.94)):
    path = [(R * math.sin(a), CY + R * math.cos(a), z) for a in [HALF - 2 * HALF * k / NA for k in range(NA + 1)]]
    sweep(rm, f'rib{i}', 'trim', path, [(-0.05, -0.03), (0.01, -0.03), (0.01, 0.03), (-0.05, 0.03)], closed=False,
          closed_profile=True)
for x in (-1, 1):
    box(rm, f'spring{x}', 'trim', (0.1, 0.06, BACK - FRONT), (x * (W - 0.05), WALL_H + 0.02, 0), 0.01)
    tube(rm, f'rail{x}', 'brass', [(x * 0.7, 2.53, FRONT + 0.1), (x * 0.7, 2.53, BACK - 0.1)], 0.008, up=(1, 0, 0))

for i, z in enumerate((-2.0, 0.0, 2.0)):  # 통로 천장등
    dome = [(0.17 * math.sin(a), -0.17 * math.cos(a)) for a in [math.pi / 2 * k / 8 for k in range(9)]]
    lathe(rm, f'ink_ceil_lamp{i}', 'lamp', dome, (0, 2.6, z), 28)
    lathe(rm, f'ceil_ring{i}', 'brass', [(0.15, -0.012), (0.185, -0.012), (0.185, 0.015), (0.12, 0.05), (0.0, 0.06),
                                         (0.0, 0.0)], (0, 2.6, z), 28, True)

# ── 램프 빛 위치 (three 셰이더가 읽는다) ──
# 벽 램프 빛은 갓보다 부스 안쪽(z ±0.72)에 둬서 마주 보는 벤치·탁자를 앞에서 비춘다
LAMPS = [('L_ceil0', (0, 2.3, -2.0), 3.0, 0.55), ('L_ceil1', (0, 2.3, 0.0), 3.2, 0.8), ('L_ceil2', (0, 2.3, 2.0), 3.0, 0.55),
         ('L_A0', (-1.12, 1.6, 0.72), 2.2, 0.85), ('L_A1', (-1.12, 1.6, -0.72), 2.3, 1.0),
         ('L_B0', (1.12, 1.6, -0.72), 2.2, 0.85), ('L_B1', (1.12, 1.6, 0.72), 2.2, 0.85)]
for name, p, rng, pw in LAMPS:
    geo.empty(name, p, range=rng, power=pw)


merged = geo.merge()
geo.uv_maps(merged + SEPARATE, lightmap=True)
geo.bake_ao(merged + SEPARATE, OUT_AO)
geo.export(OUT_GLB)
geo.bake_lamps(merged + SEPARATE, OUT_LAMP)

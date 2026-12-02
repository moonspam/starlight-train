"""거울호수역: 호수 위 유리 돔 정자(03·04) + 잔교 + 선로 옆 낮은 승강장. glb로 내보낸다 (AO 굽기 없음, 빠름).

실행: blender -b -P blender/build_station.py
결과: src/scene/station.glb (Draco)

좌표는 three.js 기준, 역 그룹 로컬: 선로 중심선 x=0, 수면 y=-1.0, 정자 중심 (16, -1, 0).
three 쪽(src/scene/station.ts)이 이 그룹을 z축으로 흘려보낸다.
빈 오브젝트 L_* = 램프 위치(range·power). 재질: deck, iron, brass, glass, lantern, pile.
"""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import geo  # noqa: E402
from geo import box, frame, lathe, sweep, tube  # noqa: E402

OUT = os.path.join(geo.ROOT, 'src/scene/station.glb')
geo.init({
    'deck': (0.35, 0.2, 0.1), 'iron': (0.85, 0.8, 0.68), 'brass': (0.6, 0.42, 0.15), 'glass': (0.5, 0.6, 0.7),
    'lantern': (1.0, 0.75, 0.4), 'pile': (0.1, 0.08, 0.07),
})
GX, DECK_Y, WATER = 16.0, -0.3, -1.0
G = frame((GX, 0, 0), (1, 0, 0), (0, 0, 1))      # 정자 중심 로컬 (u=x, v=y, w=z)
S = frame((0, 0, 0), (1, 0, 0), (0, 0, 1))        # 역 그룹 로컬

# ── 정자 ──
lathe(G, 'deck', 'deck', [(0, DECK_Y), (6.0, DECK_Y), (6.0, DECK_Y - 0.25), (0, DECK_Y - 0.25)], (0, 0, 0), 48, True)
lathe(G, 'deck_rim', 'iron', [(6.0, DECK_Y + 0.02), (6.12, DECK_Y + 0.02), (6.12, DECK_Y - 0.3), (6.0, DECK_Y - 0.3)],
      (0, 0, 0), 48, True)
for i in range(12):  # 받침 말뚝
    a = 2 * math.pi * i / 12
    box(G, f'gpile{i}', 'pile', (0.25, 0.8, 0.25), (5.4 * math.cos(a), DECK_Y - 0.55, 5.4 * math.sin(a)), 0.03)
lathe(G, 'plinth', 'deck', [(0, DECK_Y + 0.12), (4.6, DECK_Y + 0.12), (4.7, DECK_Y), (0, DECK_Y)], (0, 0, 0), 40, True)

TOP = 3.4
N = 8
for i in range(N):
    a = 2 * math.pi * (i + 0.5) / N
    x, z = 4.3 * math.cos(a), 4.3 * math.sin(a)
    lathe(G, f'ink_col{i}', 'iron', [(0, 0), (0.2, 0), (0.2, 0.18), (0.11, 0.3), (0.09, TOP - 0.55), (0.14, TOP - 0.35),
                                     (0.2, TOP - 0.2), (0.2, TOP), (0, TOP)], (x, DECK_Y + 0.12, z), 14, True)
    # 기둥 사이 장식 아치
    b = 2 * math.pi * (i + 1.5) / N
    x2, z2 = 4.3 * math.cos(b), 4.3 * math.sin(b)
    mx, mz = (x + x2) / 2, (z + z2) / 2
    span = math.hypot(x2 - x, z2 - z)
    path = []
    for k in range(13):
        t = k / 12
        px, pz = x + (x2 - x) * t, z + (z2 - z) * t
        py = TOP - 0.25 - 0.55 * math.sin(math.pi * t) ** 0.6
        path.append((px, py, pz))
    nrm = (mx / math.hypot(mx, mz), 0, mz / math.hypot(mx, mz))
    tube(G, f'arch{i}', 'iron', path, 0.05, up=nrm)
    # 난간 (출입구 한 칸은 비움: 잔교 쪽 -x)
    if abs(math.atan2(mz, mx) - math.pi) > 0.3 and abs(math.atan2(mz, mx) + math.pi) > 0.3:
        for h in (0.85, 0.45):
            tube(G, f'rail{i}_{h}', 'brass', [(x, DECK_Y + 0.12 + h, z), (x2, DECK_Y + 0.12 + h, z2)], 0.03, up=(0, 1, 0))
        for k in range(1, 8):
            t = k / 8
            px, pz = x + (x2 - x) * t, z + (z2 - z) * t
            tube(G, f'bal{i}_{k}', 'brass', [(px, DECK_Y + 0.12, pz), (px, DECK_Y + 0.97, pz)], 0.018, up=(1, 0, 0))
    del span
lathe(G, 'ring', 'iron', [(4.0, TOP), (4.65, TOP), (4.65, TOP + 0.28), (4.0, TOP + 0.28)], (0, DECK_Y + 0.12, 0), 48, True)

# 유리 돔: 판유리 + 놋쇠 갈빗대 + 꼭대기 랜턴·장식
DOME_R, DOME_Y = 4.4, DECK_Y + 0.12 + TOP + 0.28
dome = [(DOME_R * math.cos(t), DOME_R * 0.85 * math.sin(t)) for t in [math.pi / 2 * k / 12 for k in range(13)]]
lathe(G, 'dome', 'glass', dome, (0, DOME_Y, 0), 48)
for i in range(16):
    a = 2 * math.pi * i / 16
    c, s = math.cos(a), math.sin(a)
    tube(G, f'rib{i}', 'brass', [(r * 1.01 * c, DOME_Y + h * 1.01, r * 1.01 * s) for r, h in dome], 0.04, up=(-s, 0, c))
for h in (0.35, 0.65):
    r = DOME_R * math.cos(math.asin(h))
    lathe(G, f'band{h}', 'brass', [(r * 1.0, DOME_Y + DOME_R * 0.85 * h - 0.04), (r * 1.02, DOME_Y + DOME_R * 0.85 * h - 0.04),
                                    (r * 1.02, DOME_Y + DOME_R * 0.85 * h + 0.04), (r * 1.0, DOME_Y + DOME_R * 0.85 * h + 0.04)],
          (0, 0, 0), 48, True)
TOPY = DOME_Y + DOME_R * 0.85
lathe(G, 'finial', 'brass', [(0, 0), (0.5, 0), (0.45, 0.15), (0.3, 0.2), (0.3, 0.55), (0.12, 0.65), (0.08, 1.2),
                              (0.18, 1.3), (0.0, 1.55)], (0, TOPY - 0.05, 0), 20, True)
lathe(G, 'cupola', 'lantern', [(0.28, 0.22), (0.28, 0.5), (0.0, 0.5)], (0, TOPY - 0.05, 0), 16)

# 가운데 매단 등 + 데크 둘레 등
tube(G, 'chain', 'brass', [(0, DOME_Y + 1.5, 0), (0, 2.9, 0)], 0.02, up=(1, 0, 0))
lathe(G, 'ink_hang', 'lantern', [(0, -0.35), (0.22, -0.2), (0.3, 0.0), (0.2, 0.2), (0, 0.25)], (0, 2.7, 0), 18, True)
lathe(G, 'hang_cap', 'brass', [(0, 0.2), (0.24, 0.2), (0.1, 0.35), (0, 0.38)], (0, 2.7, 0), 18, True)
for i in range(8):
    a = 2 * math.pi * i / 8
    x, z = 5.6 * math.cos(a), 5.6 * math.sin(a)
    tube(G, f'lpost{i}', 'brass', [(x, DECK_Y, z), (x, DECK_Y + 0.55, z)], 0.035, up=(1, 0, 0))
    lathe(G, f'ink_lant{i}', 'lantern', [(0, 0), (0.1, 0.02), (0.12, 0.18), (0.06, 0.28), (0, 0.3)], (x, DECK_Y + 0.55, z), 12, True)

# ── 잔교 + 승강장 (선로 옆) ──
box(S, 'pier', 'deck', (GX - 6 - 3.4 + 0.3, 0.18, 2.2), ((3.4 + GX - 6) / 2, DECK_Y - 0.09, 0), 0.02)
for k in range(5):
    x = 4.0 + k * 1.6
    for zz in (-1.0, 1.0):
        box(S, f'ppile{k}{zz}', 'pile', (0.18, 0.75, 0.18), (x, DECK_Y - 0.5, zz), 0.02)
for side in (-1, 1):
    tube(S, f'prail{side}', 'brass', [(3.6, DECK_Y + 0.85, side * 1.05), (GX - 6.1, DECK_Y + 0.85, side * 1.05)], 0.03, up=(0, 1, 0))
    for k in range(9):
        x = 3.6 + k * (GX - 6.1 - 3.6) / 8
        tube(S, f'ppost{side}{k}', 'brass', [(x, DECK_Y, side * 1.05), (x, DECK_Y + 0.85, side * 1.05)], 0.025, up=(1, 0, 0))
box(S, 'platform', 'deck', (1.4, 0.25, 24), (2.7, -0.375, 0), 0.03)
box(S, 'platform_edge', 'iron', (0.08, 0.27, 24), (2.02, -0.37, 0), 0.01)
for k in range(9):
    z = -12 + k * 3
    box(S, f'plpile{k}', 'pile', (0.2, 0.7, 0.2), (2.7, -0.85, z), 0.02)
for k, z in enumerate((-9, -3, 3, 9)):
    tube(S, f'ink_lamppost{k}', 'iron', [(3.2, -0.25, z), (3.2, 2.2, z), (3.0, 2.45, z), (2.7, 2.5, z)], 0.045, up=(0, 0, 1))
    lathe(S, f'ink_plamp{k}', 'lantern', [(0, -0.3), (0.13, -0.25), (0.16, 0.0), (0.06, 0.1), (0, 0.12)], (2.7, 2.4, z), 12, True)

geo.empty('L_center', (GX, 2.5, 0), range=9.0, power=1.3)
geo.empty('L_deck', (GX, 0.4, 0), range=8.0, power=0.6)
for k, z in enumerate((-9, -3, 3, 9)):
    geo.empty(f'L_plat{k}', (2.7, 2.1, z), range=5.0, power=0.8)

merged = geo.merge()
geo.uv_maps(merged)
geo.export(OUT)

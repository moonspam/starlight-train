"""밀밭역 (Wheat Field Station):
02-platform-sunset.png 시안에 맞춘 지브리풍 소박한 목조 간이역.
박공지붕, 목조 트러스(킹 포스트), 차양 처마, 목조 대합실(작은 역무실),
역명판, 벤치, 호박색 걸이등, 시간표 게시판, 우유통 및 화물 상자 등 생활 흔적 구현.

실행: blender -b -P blender/build_wheat.py
결과: src/scene/stations/wheatStation.glb (Draco)
"""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import geo  # noqa: E402
from geo import box, empty, export, frame, frame_axes, lathe, merge, sweep, tube, uv_maps  # noqa: E402

OUT = os.path.join(geo.ROOT, 'src/scene/stations/wheatStation.glb')

COLORS = {
    'wood': (0.45, 0.28, 0.16),        # 주 목재 (기둥, 보, 데크)
    'dark_wood': (0.28, 0.17, 0.11),   # 짙은 목재 (말뚝 기초, 프레임)
    'roof': (0.48, 0.24, 0.18),        # 지붕 너와/슁글
    'trim': (0.62, 0.44, 0.28),        # 트림, 서까래, 역명판 테두리
    'iron': (0.22, 0.20, 0.22),        # 등 브래킷, 체인, 벤치 다리
    'lamp': (1.0, 0.72, 0.32),         # 호박색 랜턴 발광
    'metal': (0.58, 0.55, 0.52),       # 우유통, 금속 부자재
    'sign': (0.35, 0.22, 0.14),        # 메인 역명판
    'poster': (0.85, 0.80, 0.72),      # 게시판 종이/시간표
}

geo.init(COLORS)
S = frame((0, 0, 0), (1, 0, 0), (0, 0, 1))

# ── 1. 승강장 데크 및 말뚝 기초 ──
# 선로 중심 x=0, 침목/자갈 레벨 y=-1.0, 승강장 상단 y=-0.36
DECK_Y = -0.36
PLAT_X_MIN, PLAT_X_MAX = -7.1, -2.1
PLAT_WIDTH = PLAT_X_MAX - PLAT_X_MIN  # 5.0m
PLAT_Z_MIN, PLAT_Z_MAX = -16.5, 7.5
PLAT_LEN = PLAT_Z_MAX - PLAT_Z_MIN    # 24.0m
PLAT_CENTER_X = (PLAT_X_MIN + PLAT_X_MAX) / 2
PLAT_CENTER_Z = (PLAT_Z_MIN + PLAT_Z_MAX) / 2

# 승강장 상판 데크 빔 및 널판
box(S, 'plat_base', 'dark_wood', (PLAT_WIDTH, 0.28, PLAT_LEN), (PLAT_CENTER_X, DECK_Y - 0.20, PLAT_CENTER_Z), 0.02)
# 데크 상판 개별 판자 질감 (z축을 따라 0.45m 간격으로 줄눈)
for i in range(int(PLAT_LEN / 0.5)):
    pz = PLAT_Z_MIN + 0.25 + i * 0.5
    box(S, f'plat_plank_{i}', 'wood', (PLAT_WIDTH + 0.04, 0.06, 0.46), (PLAT_CENTER_X, DECK_Y - 0.03, pz), 0.01)

# 승강장 전면/후면 지지 말뚝
for zi in range(9):
    pz = PLAT_Z_MIN + 0.5 + zi * (PLAT_LEN - 1.0) / 8
    for px in (PLAT_X_MIN + 0.2, PLAT_CENTER_X, PLAT_X_MAX - 0.2):
        box(S, f'pile_{zi}_{px:.1f}', 'dark_wood', (0.24, 0.85, 0.24), (px, DECK_Y - 0.72, pz), 0.02)

# 승강장 끝 계단 (z = -16.5 쪽: 대지 y=-1.08로 내려가는 3단 목조 계단)
for step_idx in range(4):
    sy = DECK_Y - 0.16 * (step_idx + 1)
    sz = PLAT_Z_MIN - 0.35 * (step_idx + 1)
    box(S, f'stair_{step_idx}', 'wood', (2.4, 0.14, 0.40), (PLAT_CENTER_X, sy, sz), 0.02)
    box(S, f'stair_stringer_l_{step_idx}', 'dark_wood', (0.10, 0.22, 0.42), (PLAT_CENTER_X - 1.25, sy - 0.04, sz), 0.01)
    box(S, f'stair_stringer_r_{step_idx}', 'dark_wood', (0.10, 0.22, 0.42), (PLAT_CENTER_X + 1.25, sy - 0.04, sz), 0.01)

# 승강장 후면 안전 난간 (x = PLAT_X_MIN 쪽, 트윈 레일)
for zi in range(12):
    pz = PLAT_Z_MIN + 1.0 + zi * 1.8
    box(S, f'railing_post_{zi}', 'dark_wood', (0.12, 0.95, 0.12), (PLAT_X_MIN + 0.08, DECK_Y + 0.45, pz), 0.015)
box(S, 'railing_top', 'trim', (0.16, 0.08, PLAT_LEN - 3.0), (PLAT_X_MIN + 0.08, DECK_Y + 0.92, PLAT_CENTER_Z + 1.0), 0.02)
box(S, 'railing_mid', 'wood', (0.10, 0.06, PLAT_LEN - 3.0), (PLAT_X_MIN + 0.08, DECK_Y + 0.50, PLAT_CENTER_Z + 1.0), 0.01)


# ── 2. 본체 차양 파빌리온 (Open-sided Timber Shelter) ──
# 기둥 위치: x = -3.2 (선로쪽), x = -6.4 (뒤쪽)
# 기둥 z: -11.5 (대합실 연결부), -6.0 (중앙), -0.5 (전면)
POST_X_FRONT = -3.2
POST_X_BACK = -6.4
POST_ZS = [-11.5, -6.0, -0.5]
POST_H = 2.65
CAP_Y = DECK_Y + POST_H  # y = 2.29

# 주 기둥과 주춧돌, 기둥 캡
for pi, pz in enumerate(POST_ZS):
    for px in (POST_X_FRONT, POST_X_BACK):
        # 돌/콘크리트 주춧돌
        box(S, f'plinth_{pi}_{px:.1f}', 'metal', (0.32, 0.24, 0.32), (px, DECK_Y + 0.12, pz), 0.02)
        # 굵은 원목 기둥
        box(S, f'post_{pi}_{px:.1f}', 'wood', (0.24, POST_H - 0.20, 0.24), (px, DECK_Y + 0.22 + (POST_H - 0.20) / 2, pz), 0.02)
        # 상부 기둥 캡(주두)
        box(S, f'capital_{pi}_{px:.1f}', 'trim', (0.32, 0.14, 0.32), (px, CAP_Y - 0.05, pz), 0.02)

# 기둥을 잇는 길이방향 대들보 (z축 방향 주 빔)
for px in (POST_X_FRONT, POST_X_BACK):
    box(S, f'architrave_{px:.1f}', 'wood', (0.24, 0.26, 12.2), (px, CAP_Y + 0.12, -6.0), 0.02)

# 기둥을 가로지르는 횡방향 결속 보 (x축 방향 타이 빔)
for pi, pz in enumerate(POST_ZS):
    bx = (POST_X_FRONT + POST_X_BACK) / 2
    bw = abs(POST_X_FRONT - POST_X_BACK) + 0.6
    box(S, f'tie_beam_{pi}', 'wood', (bw, 0.24, 0.24), (bx, CAP_Y + 0.12, pz), 0.02)

# 45도 사선 까치발 (Knee Braces / 까치발 가새) - 지브리 목조 건축의 핵심 디테일!
BRACE_LEN = 0.65
for pi, pz in enumerate(POST_ZS):
    # z축 방향 가새 (앞뒤)
    for px in (POST_X_FRONT, POST_X_BACK):
        for sgn in (-1, 1):
            if pi == 0 and sgn == -1:  # 대합실 쪽은 생략
                continue
            if pi == 2 and sgn == 1:
                pass
            p1 = (px, CAP_Y - 0.55, pz)
            p2 = (px, CAP_Y + 0.08, pz + sgn * BRACE_LEN)
            tube(S, f'brace_z_{pi}_{px:.1f}_{sgn}', 'trim', [p1, p2], 0.06, up=(1, 0, 0))
    # x축 방향 가새 (좌우)
    p_in_1 = (POST_X_FRONT, CAP_Y - 0.55, pz)
    p_in_2 = (POST_X_FRONT - BRACE_LEN * 0.9, CAP_Y + 0.08, pz)
    tube(S, f'brace_x_front_{pi}', 'trim', [p_in_1, p_in_2], 0.06, up=(0, 0, 1))

    p_out_1 = (POST_X_BACK, CAP_Y - 0.55, pz)
    p_out_2 = (POST_X_BACK + BRACE_LEN * 0.9, CAP_Y + 0.08, pz)
    tube(S, f'brace_x_back_{pi}', 'trim', [p_out_1, p_out_2], 0.06, up=(0, 0, 1))


# ── 3. 박공 트러스 및 처마 지붕 (Gabled Roof with Timber Truss) ──
# 박공 꼭대기(용마루) X = -4.8, 높이 Y = 3.75
# 처마 끝 X = -2.0 (선로측 overhang 1.2m), X = -7.6 (후면측 overhang 1.2m)
# 처마 높이 Y = 2.45
ROOF_RIDGE_X = (POST_X_FRONT + POST_X_BACK) / 2  # -4.8
ROOF_RIDGE_Y = 3.82
ROOF_EAVES_Y = 2.38
ROOF_X_MIN = -7.8
ROOF_X_MAX = -1.8
ROOF_Z_MIN = -12.4
ROOF_Z_MAX = 0.5
ROOF_LEN = ROOF_Z_MAX - ROOF_Z_MIN  # 12.9m

# 박공면 목조 트러스 (King Post Truss): z = -0.5 (정면) 및 z = -6.0 (중앙)
for pz in (-0.5, -6.0):
    # 중앙 킹 포스트 기둥
    box(S, f'king_post_{pz}', 'trim', (0.16, ROOF_RIDGE_Y - CAP_Y - 0.35, 0.16),
        (ROOF_RIDGE_X, (ROOF_RIDGE_Y + CAP_Y) / 2 + 0.08, pz), 0.015)
    # 사선 서까래 보 (박공 경사)
    tube(S, f'truss_rafter_l_{pz}', 'trim',
         [(ROOF_RIDGE_X, ROOF_RIDGE_Y - 0.12, pz), (POST_X_FRONT, CAP_Y + 0.12, pz)], 0.08, up=(0, 0, 1))
    tube(S, f'truss_rafter_r_{pz}', 'trim',
         [(ROOF_RIDGE_X, ROOF_RIDGE_Y - 0.12, pz), (POST_X_BACK, CAP_Y + 0.12, pz)], 0.08, up=(0, 0, 1))
    # 트러스 보조 버팀목 (Struts)
    tube(S, f'strut_l_{pz}', 'wood',
         [(ROOF_RIDGE_X, CAP_Y + 0.28, pz), ((ROOF_RIDGE_X + POST_X_FRONT) / 2, (ROOF_RIDGE_Y + CAP_Y) / 2 - 0.1, pz)], 0.05, up=(0, 0, 1))
    tube(S, f'strut_r_{pz}', 'wood',
         [(ROOF_RIDGE_X, CAP_Y + 0.28, pz), ((ROOF_RIDGE_X + POST_X_BACK) / 2, (ROOF_RIDGE_Y + CAP_Y) / 2 - 0.1, pz)], 0.05, up=(0, 0, 1))

# 지붕 서까래(Rafters) 촘촘한 배열 (0.9m 간격으로 14열)
for ri in range(15):
    rz = ROOF_Z_MIN + 0.4 + ri * 0.86
    # 좌우 사선 서까래 목재
    tube(S, f'rafter_front_{ri}', 'trim',
         [(ROOF_RIDGE_X, ROOF_RIDGE_Y - 0.06, rz), (ROOF_X_MAX, ROOF_EAVES_Y + 0.06, rz)], 0.045, up=(0, 0, 1))
    tube(S, f'rafter_back_{ri}', 'trim',
         [(ROOF_RIDGE_X, ROOF_RIDGE_Y - 0.06, rz), (ROOF_X_MIN, ROOF_EAVES_Y + 0.06, rz)], 0.045, up=(0, 0, 1))

# 양쪽 경사면 지붕 판자 및 슁글(Shingle) 슬래브 (frame_cols로 정확한 법선/경사각 벡터 배치)
slope_dx = abs(ROOF_X_MAX - ROOF_RIDGE_X)  # 3.0m
slope_dy = abs(ROOF_EAVES_Y - ROOF_RIDGE_Y)  # 1.44m
slope_len = math.hypot(slope_dx, slope_dy)   # 3.328m
u_f_x, u_f_y = slope_dx / slope_len, -slope_dy / slope_len
v_f_x, v_f_y = slope_dy / slope_len, slope_dx / slope_len

# 선로측 지붕면 (x: -4.8 -> -1.8, y: 3.82 -> 2.38)
origin_f = (ROOF_RIDGE_X + slope_dx / 2, (ROOF_RIDGE_Y + ROOF_EAVES_Y) / 2 + 0.06, (ROOF_Z_MIN + ROOF_Z_MAX) / 2)
fr_roof_f = geo.frame_cols(origin_f, (u_f_x, u_f_y, 0), (v_f_x, v_f_y, 0), (0, 0, 1))
box(fr_roof_f, 'roof_slope_front', 'roof', (slope_len + 0.25, 0.12, ROOF_LEN), (0, 0, 0), 0.02)

# 후면측 지붕면 (x: -4.8 -> -7.8, y: 3.82 -> 2.38)
origin_b = (ROOF_RIDGE_X - slope_dx / 2, (ROOF_RIDGE_Y + ROOF_EAVES_Y) / 2 + 0.06, (ROOF_Z_MIN + ROOF_Z_MAX) / 2)
fr_roof_b = geo.frame_cols(origin_b, (-u_f_x, u_f_y, 0), (-v_f_x, v_f_y, 0), (0, 0, 1))
box(fr_roof_b, 'roof_slope_back', 'roof', (slope_len + 0.25, 0.12, ROOF_LEN), (0, 0, 0), 0.02)

# 용마루 마감 빔 (Ridge Beam) & 처마 물받이 트림
box(S, 'ridge_cap', 'trim', (0.28, 0.18, ROOF_LEN + 0.3), (ROOF_RIDGE_X, ROOF_RIDGE_Y + 0.15, (ROOF_Z_MIN + ROOF_Z_MAX) / 2), 0.02)
box(S, 'fascia_front', 'trim', (0.12, 0.22, ROOF_LEN + 0.2), (ROOF_X_MAX + 0.05, ROOF_EAVES_Y + 0.10, (ROOF_Z_MIN + ROOF_Z_MAX) / 2), 0.015)
box(S, 'fascia_back', 'trim', (0.12, 0.22, ROOF_LEN + 0.2), (ROOF_X_MIN - 0.05, ROOF_EAVES_Y + 0.10, (ROOF_Z_MIN + ROOF_Z_MAX) / 2), 0.015)

# 전면 박공 장식 보 (Bargeboard)
tube(S, 'bargeboard_f1', 'trim',
     [(ROOF_RIDGE_X, ROOF_RIDGE_Y + 0.14, ROOF_Z_MAX + 0.05), (ROOF_X_MAX + 0.08, ROOF_EAVES_Y + 0.08, ROOF_Z_MAX + 0.05)], 0.065, up=(0, 0, 1))
tube(S, 'bargeboard_f2', 'trim',
     [(ROOF_RIDGE_X, ROOF_RIDGE_Y + 0.14, ROOF_Z_MAX + 0.05), (ROOF_X_MIN - 0.08, ROOF_EAVES_Y + 0.08, ROOF_Z_MAX + 0.05)], 0.065, up=(0, 0, 1))


# ── 4. 부속 목조 대합실/역무실 (Enclosed Station Master Shed) ──
# 위치: 파빌리온 뒤편 z = -16.0 ~ -11.5, x = -4.0 ~ -7.0
SHED_X_MIN, SHED_X_MAX = -7.0, -4.1
SHED_Z_MIN, SHED_Z_MAX = -16.0, -11.5
SHED_W = SHED_X_MAX - SHED_X_MIN  # 2.9m
SHED_L = SHED_Z_MAX - SHED_Z_MIN  # 4.5m
SHED_CX = (SHED_X_MIN + SHED_X_MAX) / 2
SHED_CZ = (SHED_Z_MIN + SHED_Z_MAX) / 2
SHED_H = 2.75

# 대합실 벽체 (수평 판자벽)
box(S, 'shed_walls', 'wood', (SHED_W, SHED_H, SHED_L), (SHED_CX, DECK_Y + SHED_H / 2, SHED_CZ), 0.02)
# 모서리 기둥 및 하부 걸레받이
for cx in (SHED_X_MIN, SHED_X_MAX):
    for cz in (SHED_Z_MIN, SHED_Z_MAX):
        box(S, f'shed_corner_{cx:.1f}_{cz:.1f}', 'trim', (0.22, SHED_H + 0.08, 0.22), (cx, DECK_Y + SHED_H / 2, cz), 0.015)
box(S, 'shed_baseboard', 'dark_wood', (SHED_W + 0.12, 0.28, SHED_L + 0.12), (SHED_CX, DECK_Y + 0.14, SHED_CZ), 0.02)

# 대합실 전면 창문 (선로/파빌리온 쪽 x = SHED_X_MAX)
box(S, 'shed_win_frame', 'trim', (0.14, 1.15, 1.45), (SHED_X_MAX + 0.02, DECK_Y + 1.45, SHED_CZ - 0.4), 0.02)
box(S, 'shed_win_glass', 'lamp', (0.04, 0.98, 1.28), (SHED_X_MAX + 0.03, DECK_Y + 1.45, SHED_CZ - 0.4), 0.01)
# 격자 창살
box(S, 'shed_win_mullion_v', 'dark_wood', (0.08, 0.98, 0.06), (SHED_X_MAX + 0.04, DECK_Y + 1.45, SHED_CZ - 0.4), 0.008)
box(S, 'shed_win_mullion_h', 'dark_wood', (0.08, 0.06, 1.28), (SHED_X_MAX + 0.04, DECK_Y + 1.45, SHED_CZ - 0.4), 0.008)

# 대합실 출입문 (z = -11.5 면, 파빌리온 안쪽을 향함)
box(S, 'shed_door_frame', 'trim', (1.05, 2.15, 0.12), (SHED_CX, DECK_Y + 1.08, SHED_Z_MAX + 0.02), 0.02)
box(S, 'shed_door_panel', 'wood', (0.88, 2.05, 0.06), (SHED_CX, DECK_Y + 1.04, SHED_Z_MAX + 0.03), 0.015)
box(S, 'shed_door_handle', 'metal', (0.06, 0.14, 0.12), (SHED_CX + 0.32, DECK_Y + 1.02, SHED_Z_MAX + 0.08), 0.01)

# 대합실 지붕 (파빌리온 지붕과 자연스럽게 교차하는 외쪽/맞배 복합 지붕)
SHED_ROOF_Y = DECK_Y + SHED_H
box(S, 'shed_roof_slab', 'roof', (SHED_W + 0.8, 0.14, SHED_L + 0.6), (SHED_CX, SHED_ROOF_Y + 0.16, SHED_CZ - 0.1), 0.02)
box(S, 'shed_roof_cornice', 'trim', (SHED_W + 0.9, 0.18, SHED_L + 0.7), (SHED_CX, SHED_ROOF_Y + 0.08, SHED_CZ - 0.1), 0.02)


# ── 5. 역 고유의 생활 흔적 및 정차 소품 ──

# A. 역명판 (Station Name Signboard): "밀밭" / "Wheat Field"
# 정면 처마 밑(z = -0.5) 킹 포스트 아래에 매단 메인 역명판 - 창가 상단에 예쁘게 걸치도록 높이 조정
SIGN_X = ROOF_RIDGE_X
SIGN_Y = CAP_Y - 0.22  # y = 2.07 (창가 윗부분에 아름답게 프레이밍)
SIGN_Z = -0.42
box(S, 'sign_frame', 'trim', (1.90, 0.60, 0.10), (SIGN_X, SIGN_Y, SIGN_Z), 0.02)
box(S, 'sign_board', 'sign', (1.76, 0.48, 0.06), (SIGN_X, SIGN_Y, SIGN_Z + 0.02), 0.01)
# 체인 매달기
tube(S, 'sign_chain_l', 'iron', [(SIGN_X - 0.7, SIGN_Y + 0.30, SIGN_Z), (SIGN_X - 0.7, CAP_Y + 0.12, SIGN_Z)], 0.018, up=(1, 0, 0))
tube(S, 'sign_chain_r', 'iron', [(SIGN_X + 0.7, SIGN_Y + 0.30, SIGN_Z), (SIGN_X + 0.7, CAP_Y + 0.12, SIGN_Z)], 0.018, up=(1, 0, 0))

# 승강장 전면 독립 스탠드형 작은 역명판 (시안의 시간표/역명 표지판: z = 2.5)
STAND_X = PLAT_X_MAX - 0.8
STAND_Z = 2.5
box(S, 'stand_post_l', 'dark_wood', (0.10, 1.85, 0.10), (STAND_X - 0.6, DECK_Y + 0.92, STAND_Z), 0.01)
box(S, 'stand_post_r', 'dark_wood', (0.10, 1.85, 0.10), (STAND_X + 0.6, DECK_Y + 0.92, STAND_Z), 0.01)
box(S, 'stand_board', 'wood', (1.45, 0.85, 0.08), (STAND_X, DECK_Y + 1.35, STAND_Z), 0.02)
box(S, 'stand_paper', 'poster', (1.25, 0.68, 0.04), (STAND_X, DECK_Y + 1.35, STAND_Z + 0.04), 0.005)
box(S, 'stand_cap', 'roof', (1.60, 0.08, 0.24), (STAND_X, DECK_Y + 1.82, STAND_Z), 0.02)

# B. 목조 대합 벤치 (Vintage Slatted Platform Benches)
# 벤치 1: 차양 아래 파빌리온 후면 기둥 사이 (z = -3.5, x = POST_X_BACK + 0.5)
# 벤치 2: 대합실 벽면 앞 (z = -8.5, x = POST_X_BACK + 0.5)
for bi, bz in enumerate((-3.5, -8.5)):
    bx = POST_X_BACK + 0.55
    # 주철 다리 프레임
    box(S, f'bench_leg_l_{bi}', 'iron', (0.48, 0.44, 0.08), (bx, DECK_Y + 0.22, bz - 0.8), 0.015)
    box(S, f'bench_leg_r_{bi}', 'iron', (0.48, 0.44, 0.08), (bx, DECK_Y + 0.22, bz + 0.8), 0.015)
    # 좌판 슬랫 (slats)
    for si in range(4):
        box(S, f'bench_seat_{bi}_{si}', 'wood', (0.10, 0.04, 1.85), (bx - 0.16 + si * 0.11, DECK_Y + 0.44, bz), 0.008)
    # 등받이 슬랫 (backrest slats)
    for si in range(3):
        box(S, f'bench_back_{bi}_{si}', 'wood', (0.04, 0.10, 1.85), (bx - 0.22, DECK_Y + 0.56 + si * 0.12, bz), 0.008)

# C. 호박색 램프 & 브래킷 (Warm Hanging Lanterns & Iron Brackets)
# 창가 시야와 외부 시점 모두에서 따뜻한 온기가 느껴지도록 높이와 위치 최적화
LANTERN_ZS = [-0.5, -6.0, -11.5, 3.5]
for li, lz in enumerate(LANTERN_ZS):
    lx = POST_X_FRONT if lz <= 0 else STAND_X
    ly = CAP_Y - 0.20 if lz <= 0 else DECK_Y + 1.85
    # 단조 철 브래킷 (곡선 암)
    tube(S, f'bracket_{li}', 'iron', [(lx, ly + 0.15, lz), (lx + 0.38, ly + 0.05, lz), (lx + 0.42, ly - 0.12, lz)], 0.025, up=(0, 0, 1))
    tube(S, f'lantern_cap_chain_{li}', 'iron', [(lx + 0.42, ly - 0.12, lz), (lx + 0.42, ly - 0.26, lz)], 0.015, up=(1, 0, 0))
    # 랜턴 상부 캡
    lathe(S, f'lantern_cap_{li}', 'dark_wood', [(0, 0.12), (0.14, 0.04), (0.16, -0.02), (0, -0.02)], (lx + 0.42, ly - 0.26, lz), 12, True)
    # 랜턴 유리 본체 (발광 lamp 재질)
    lathe(S, f'lantern_glass_{li}', 'lamp', [(0, 0), (0.11, 0), (0.13, -0.16), (0.09, -0.26), (0, -0.26)], (lx + 0.42, ly - 0.28, lz), 12, True)
    # 랜턴 하부 받침
    lathe(S, f'lantern_base_{li}', 'dark_wood', [(0, 0), (0.10, 0), (0.07, -0.05), (0, -0.05)], (lx + 0.42, ly - 0.54, lz), 12, True)
    # Three.js 램프 빈 오브젝트
    empty(f'L_wheat_{li}', (lx + 0.42, ly - 0.40, lz), range=7.5, power=1.4)

# D. 시골 간이역 화물 소품: 우유통 (Milk Cans) & 화물 상자 (Wooden Crates)
# 승강장 구석 (z = -10.5, x = PLAT_X_MAX - 0.8) 에 우유통 2개
for mi, mz in enumerate((-10.2, -10.7)):
    mx = PLAT_X_MAX - 0.75 + (mi % 2) * 0.25
    # 우유통 하부 몸통
    lathe(S, f'milk_can_{mi}', 'metal',
          [(0, 0), (0.18, 0), (0.18, 0.36), (0.11, 0.48), (0.11, 0.58), (0.13, 0.60), (0, 0.60)],
          (mx, DECK_Y, mz), 14, True)
    # 뚜껑 및 손잡이
    lathe(S, f'milk_lid_{mi}', 'iron', [(0, 0.04), (0.12, 0.04), (0.08, 0.08), (0, 0.08)], (mx, DECK_Y + 0.60, mz), 12, True)

# 목조 화물 상자들 (대합실 옆 z = -12.5, x = SHED_X_MAX + 0.45)
box(S, 'crate_large', 'wood', (0.75, 0.65, 0.85), (SHED_X_MAX + 0.50, DECK_Y + 0.33, -12.5), 0.015)
box(S, 'crate_small', 'trim', (0.55, 0.45, 0.55), (SHED_X_MAX + 0.46, DECK_Y + 0.65 + 0.23, -12.4), 0.012)
box(S, 'crate_side', 'wood', (0.60, 0.50, 0.60), (SHED_X_MAX + 0.52, DECK_Y + 0.25, -13.4), 0.015)


# ── 병합 및 내보내기 ──
merged = merge()
uv_maps(merged)
export(OUT)

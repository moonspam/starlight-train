"""열차 외관: 객차 겉껍데기(초록 판재 + 놋쇠 띠·리벳) + 앞쪽 탄수차·기관차 (05 구도용). glb로 내보낸다.

실행: blender -b -P blender/build_train.py
결과: src/scene/train.glb (Draco), src/scene/train-ao.webp

좌표는 three.js 기준. 객실 내부(build_cabin.py)는 |x|<1.5, z -2.1..2.1 을 차지하고, 이 겉껍데기가 그 바깥을 덮는다.
진행 방향은 +z (기관차가 출입문 쪽), 큰 창(-z)이 열차 맨 뒤다. 레일 윗면 y=-0.83, 수면 y=-1.0.
빈 오브젝트 P_chimney = 굴뚝 꼭대기(빛가루가 나오는 곳).
재질: body(초록 판재), brass, roof, iron(검정), wheel, window(불 켜진 창), coal, headlamp.
일부러 실존 기관차(특히 연기 차단판 달린 대형기)를 닮지 않게 작고 둥근 범용 형태로 만든다.
"""
import math
import os
import random
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import geo  # noqa: E402
from geo import box, frame, frame_axes, lathe, rrect, slab, sweep, tube  # noqa: E402

OUT = os.path.join(geo.ROOT, 'src/scene/train.glb')
geo.init({
    'body': (0.06, 0.2, 0.12), 'brass': (0.6, 0.42, 0.15), 'roof': (0.08, 0.08, 0.1), 'iron': (0.03, 0.03, 0.035),
    'wheel': (0.05, 0.04, 0.04), 'window': (1.0, 0.7, 0.35), 'coal': (0.02, 0.02, 0.02), 'headlamp': (1.0, 0.9, 0.7),
    'deck': (0.3, 0.17, 0.09), 'lantern': (1.0, 0.75, 0.4), 'railing': (0.6, 0.42, 0.15),
})
XS, ZE, TOPS, BOT, T = 1.56, 3.16, 2.35, -0.3, 0.06  # 객실 내부(z ±3.0, 벽 두께 0.1) 바깥
RAIL = -0.83
R2, RC = 3.48, -0.7                                  # 지붕 아치 반지름·중심 높이
roof_y = lambda x: RC + math.sqrt(R2 * R2 - x * x)  # noqa: E731
NA, X2, Z2 = 28, 1.66, ZE + 0.12


def roof_profile(half_width, segments, height):
    return [(half_width * (2 * i / segments - 1), height(half_width * (2 * i / segments - 1)))
            for i in range(segments + 1)]


def under_roof(profile, half_width):
    # Follow the actual roof facets, overlapping the underside without crossing the top.
    top = []
    for (x0, y0), (x1, y1) in zip(profile[:-1], profile[1:]):
        lo, hi = max(x0, -half_width), min(x1, half_width)
        if lo < hi:
            top.append((lo, y0 + (y1 - y0) * (lo - x0) / (x1 - x0) - 0.015))
    top.append((half_width, top[0][1]))
    return list(reversed(top))


coach_roof = roof_profile(X2, NA, roof_y)

PROF_FRAME = [(-0.03, 0), (-0.03, 0.02), (-0.01, 0.035), (0.02, 0.03), (0.035, 0.012), (0.035, 0)]


def rivets(fr, name, u0, u1, v, step=0.22, mat='brass', seg=8):
    n = int((u1 - u0) / step)
    for i in range(n + 1):
        lathe(fr, f'{name}{i}', mat, [(0, 0.02), (0.016, 0.012), (0.018, 0.0)], (u0 + i * step, v, 0.0), seg, True)


def side(name, fr, holes):
    """옆 겉판: fr의 w = 바깥, u = 열차 길이 방향"""
    slab(fr, name, 'body', rrect(-ZE, BOT, ZE, TOPS, 0), [rrect(*h) for h in holes], T)
    for i, h in enumerate(holes):
        x0, y0, x1, y1, r = h
        sweep(fr, f'ink_{name}_wf{i}', 'brass', [(x, y, 0) for x, y in rrect(x0 - 0.03, y0 - 0.03, x1 + 0.03, y1 + 0.03, r + 0.03)],
              PROF_FRAME)
    for v, hgt in ((0.68, 0.08), (2.06, 0.07), (BOT + 0.06, 0.1)):  # 큰 창(0.77~1.96)을 가로지르지 않게
        box(fr, f'{name}_band{v}', 'brass', (2 * ZE, hgt, 0.02), (0, v, 0.01), 0.006)
        rivets(fr, f'{name}_riv{v}', -ZE + 0.08, ZE - 0.08, v)
    for u in (-ZE + 0.04, ZE - 0.04):
        box(fr, f'{name}_corner{u}', 'brass', (0.05, TOPS - BOT, 0.03), (u, (TOPS + BOT) / 2, 0.015), 0.008)
        tube(fr, f'ink_{name}_grab{u}', 'brass', [(u * 0.97, 0.1, 0.0), (u * 0.97, 0.1, 0.07), (u * 0.97, 0.9, 0.07),
                                                    (u * 0.97, 0.9, 0.0)], 0.015, up=(1, 0, 0))


# 객실 창과 같은 자리 (조금 크게): 왼쪽 u = z, 오른쪽 u = -z
WIN_V = (0.99, 1.89)
LEFT = frame((-XS, 0, 0), (0, 0, 1), (-1, 0, 0))
RIGHT = frame((XS, 0, 0), (0, 0, -1), (1, 0, 0))
# 부스 큰 창(z ±0.85, y 0.78~1.95)과 양 끝 작은 창(z ±(1.75~2.5)) — 객실 구멍보다 조금 크게. 양쪽 대칭이라 u 부호와 무관
SHELL_HOLES = [(-0.86, 0.77, 0.86, 1.96, 0.11)] + [(a - 0.01, WIN_V[0], b + 0.01, WIN_V[1], 0.07) for a, b in ((-2.5, -1.75), (1.75, 2.5))]
side('left', LEFT, SHELL_HOLES)
side('right', RIGHT, SHELL_HOLES)

# 양 끝 벽: 뒤(큰 창), 앞(출입문)
end_outline = [(-XS, BOT), (XS, BOT)] + under_roof(coach_roof, XS)
REAR = frame((0, 0, -ZE), (-1, 0, 0), (0, 0, -1))
FRONT = frame((0, 0, ZE), (1, 0, 0), (0, 0, 1))
door = (-0.44, BOT + 0.25, 0.44, 2.03)
rear_wins = [(-1.13, 1.04, -0.67, 1.76, 0.06), (0.67, 1.04, 1.13, 1.76, 0.06)]  # 뒷문 양옆 작은 창
slab(REAR, 'rear', 'body', end_outline, [rrect(*door, 0)] + [rrect(*w) for w in rear_wins], T)
for i, w in enumerate(rear_wins):
    sweep(REAR, f'ink_rear_wf{i}', 'brass', [(x, y, 0) for x, y in rrect(w[0] - 0.03, w[1] - 0.03, w[2] + 0.03, w[3] + 0.03, 0.09)], PROF_FRAME)
sweep(REAR, 'rear_df', 'brass', [(door[2] + 0.03, BOT + 0.25, 0), (door[2] + 0.03, door[3] + 0.03, 0),
                                (door[0] - 0.03, door[3] + 0.03, 0), (door[0] - 0.03, BOT + 0.25, 0)], PROF_FRAME, closed=False)
slab(FRONT, 'front', 'body', end_outline, [rrect(*door, 0)], T)
sweep(FRONT, 'front_df', 'brass', [(door[2] + 0.03, BOT + 0.25, 0), (door[2] + 0.03, door[3] + 0.03, 0),
                                   (door[0] - 0.03, door[3] + 0.03, 0), (door[0] - 0.03, BOT + 0.25, 0)], PROF_FRAME, closed=False)
for fr, nm in ((REAR, 'rear'), (FRONT, 'front')):
    box(fr, f'{nm}_band', 'brass', (2 * XS, 0.08, 0.02), (0, 0.9 if nm == 'front' else 0.5, 0.01), 0.006)
    box(fr, f'{nm}_buffer', 'iron', (2.4, 0.22, 0.12), (0, BOT - 0.05, 0.06), 0.02)
    for x in (-0.9, 0.9):
        zz = -ZE - 0.12 if nm == 'rear' else ZE + 0.12
        lathe(frame_axes((x, BOT - 0.05, zz), (1, 0, 0), (0, 0, -1 if nm == 'rear' else 1)), f'{nm}_buf{x}', 'brass',
              [(0, 0.2), (0.12, 0.2), (0.12, 0.0), (0.07, 0.0), (0.07, -0.12), (0, -0.12)], (0, 0, 0), 14, True)

# 지붕: 바깥으로 볼록한 아치 면 + 처마
import bmesh  # noqa: E402
import bpy  # noqa: E402
from mathutils import Matrix, Vector  # noqa: E402
bm = bmesh.new()
rows = [[bm.verts.new((x, y, z)) for x, y in coach_roof] for z in (-Z2, Z2)]
for i in range(NA):
    f = bm.faces.new((rows[0][i], rows[0][i + 1], rows[1][i + 1], rows[1][i]))
    f.normal_update()
    if f.normal.dot(f.calc_center_median() - Vector((0, RC, f.calc_center_median().z))) < 0:
        f.normal_flip()
bmesh.ops.solidify(bm, geom=bm.faces[:], thickness=0.035)  # 두께가 없으면 아래(처마 밑)에서 보면 지붕이 사라진다
geo.new_obj('ink_roof', bm, 'roof', frame((0, 0, 0), (1, 0, 0), (0, 0, 1)))
ROOM = frame((0, 0, 0), (1, 0, 0), (0, 0, 1))
for x in (-1, 1):
    box(ROOM, f'eave{x}', 'brass', (0.06, 0.06, 2 * Z2), (x * X2, roof_y(X2) - 0.02, 0), 0.01)
    box(ROOM, f'gutter{x}', 'roof', (0.14, 0.05, 2 * Z2), (x * 1.6, roof_y(X2) - 0.03, 0), 0.01)
for k in range(3):  # 지붕 환기구
    z = -1.4 + k * 1.4
    box(ROOM, f'ink_vent{k}', 'roof', (0.35, 0.16, 0.35), (0, roof_y(0) + 0.06, z), 0.04, 3)

# 차대·대차·바퀴
box(ROOM, 'underframe', 'iron', (2.6, 0.14, 2 * ZE), (0, BOT - 0.07, 0), 0.01)

GEAR = []
CRANK = 0.18


def moving(name, start, pivot, **props):
    parts = geo.objects[start:]
    del geo.objects[start:]
    origin = geo.B(*pivot)
    for ob in parts:
        ob.data.transform(Matrix.Translation(-origin) @ ob.matrix_world)
        ob.matrix_world = Matrix.Identity(4)
    ob = parts[0]
    if len(parts) > 1:
        with bpy.context.temp_override(active_object=ob, selected_editable_objects=parts, selected_objects=parts):
            bpy.ops.object.join()
    ob.name = name
    ob.location = origin
    ob.data.shade_smooth()
    ob.data.set_sharp_from_angle(angle=math.radians(35))
    for key, value in props.items():
        ob[key] = value
    GEAR.append(ob)


def wheelset(z, r, name, xg=0.72, driving=False):
    start = len(geo.objects)
    center_y = RAIL + r
    for x in (-xg, xg):
        side_start = len(geo.objects)
        sgn = 1 if x > 0 else -1
        prof = [(0, -0.06), (r, -0.06), (r + 0.03, -0.03), (r, 0.0), (r * 0.82, 0.0), (r * 0.8, 0.04), (0.08, 0.05), (0, 0.06)]
        center = (x, RAIL + r, z)
        axle = frame_axes(center, (0, 0, 1), (sgn, 0, 0))
        if driving:
            prof = prof[1:6] + [(r * 0.80, -0.06)]
            lathe(axle, f'ink_{name}_center{x}', 'wheel', [(0, -0.06), (0.13, -0.06), (0.13, 0.052), (0, 0.06)],
                  (0, 0, 0), 16, True)
            for k in range(10):
                a = k * math.tau / 10
                spoke = frame_axes(center, (sgn, 0, 0), (0, math.sin(a), math.cos(a)))
                box(spoke, f'ink_{name}_spoke{k}', 'wheel', (0.08, 0.41, 0.067), (-0.008, 0.30, 0), 0.008, 1)
            face = frame((x + sgn * 0.045, center[1], z), (0, 0, -sgn), (sgn, 0, 0))
            angles = [math.radians(37 + i * 13.25) for i in range(9)]
            weight = [(radius * math.cos(a), radius * math.sin(a))
                      for radius, arc in ((0.49, angles), (0.31, reversed(angles))) for a in arc]
            slab(face, f'ink_{name}_weight', 'wheel', weight, [], 0.075)
        lathe(axle, f'ink_{name}{x}', 'wheel', prof, (0, 0, 0), 24, True)
        lathe(frame_axes((x + sgn * 0.065, RAIL + r, z), (0, 0, 1), (sgn, 0, 0)), f'{name}hub{x}', 'brass',
              [(0, 0.0), (0.07, 0.0), (0.05, 0.03), (0, 0.035)], (0, 0, 0), 12, True)
        if driving:
            pin = frame_axes((0.77 * sgn, center_y - CRANK, z), (0, 0, 1), (sgn, 0, 0))
            lathe(pin, 'ink_crank_boss', 'wheel', [(0, 0), (0.074, 0), (0.074, 0.112), (0, 0.112)],
                  (0, 0, 0), 12, True)
            lathe(pin, 'crank_pin', 'brass', [(0, 0.115), (0.047, 0.115), (0.047, 0.177), (0, 0.177)],
                  (0, 0, 0), 10, True)
            if sgn > 0:
                # Quarter the right wheel and its pin around the shared axle.
                axle_center = geo.B(0, center_y, z)
                quarter = Matrix.Translation(axle_center) @ Matrix.Rotation(math.pi / 2, 4, 'X') @ Matrix.Translation(-axle_center)
                for ob in geo.objects[side_start:]:
                    ob.matrix_world = quarter @ ob.matrix_world
    tube(ROOM, f'{name}axle', 'iron', [(-xg, RAIL + r, z), (xg, RAIL + r, z)], 0.04, up=(0, 1, 0))
    moving(f'gear_{name}', start, (0, center_y, z), wheelRadius=r)


def lathe_x(name, mat, prof, center, seg=24):
    """회전축이 z인 회전체 (보일러 등): 로컬 v축을 z로 눕힌다"""
    cx, cy, cz = center
    return lathe(frame_axes((cx, cy, cz), (1, 0, 0), (0, 0, 1)), name, mat, prof, (0, 0, 0), seg, True)


def link(name, mat, x, start, end, width, thickness):
    """길이 방향이 y–z 평면에 있는 납작한 주행 링크."""
    dy, dz = end[0] - start[0], end[1] - start[1]
    length = math.hypot(dy, dz)
    fr = frame_axes((x, (start[0] + end[0]) / 2, (start[1] + end[1]) / 2),
                    (1, 0, 0), (0, dy / length, dz / length))
    box(fr, name, mat, (thickness, length, width), (0, 0, 0), 0.009, 1)


for bz in (-2.3, 2.3):
    box(ROOM, f'bogie{bz}', 'iron', (1.7, 0.18, 1.6), (0, RAIL + 0.45, bz), 0.02)
    for dz in (-0.5, 0.5):
        wheelset(bz + dz, 0.34, f'cw{bz}{dz}')
    for s in (-1, 1):
        box(ROOM, 'bogie_side', 'iron', (0.12, 0.15, 1.52), (s * 0.82, -0.39, bz), 0.025, 1)
        for dz in (-0.5, 0.5):
            box(ROOM, 'axlebox', 'iron', (0.13, 0.20, 0.22), (s * 0.83, -0.47, bz + dz), 0.015, 1)
        spring = [(s * 0.86 + 0.064 * math.cos(i * math.tau / 8), -0.53 + 0.20 * i / 32,
                   bz + 0.064 * math.sin(i * math.tau / 8)) for i in range(33)]
        tube(ROOM, 'bogie_spring', 'iron', spring, 0.013, up=(0, 1, 0), seg=5)
    lathe_x('brake_cylinder', 'iron', [(0, 0), (0.073, 0), (0.073, 0.28), (0, 0.28)], (0.87, -0.41, bz - 0.14), 10)

# ── 탄수차 ──
DZ = ZE - 2.16  # 객차가 길어진 만큼 탄수차·기관차를 앞으로
TZ0, TZ1 = 2.65 + DZ, 5.9 + DZ
box(ROOM, 'ink_tender', 'body', (2.5, 1.7, TZ1 - TZ0), (0, -0.05 + 0.85, (TZ0 + TZ1) / 2), 0.05, 3)
box(ROOM, 'tender_band', 'brass', (2.52, 0.08, TZ1 - TZ0 + 0.02), (0, 0.55, (TZ0 + TZ1) / 2), 0.01)
box(ROOM, 'tender_band2', 'brass', (2.52, 0.06, TZ1 - TZ0 + 0.02), (0, 1.62, (TZ0 + TZ1) / 2), 0.01)
box(ROOM, 'tender_frame', 'iron', (2.3, 0.2, TZ1 - TZ0), (0, -0.15, (TZ0 + TZ1) / 2), 0.01)
for z in (3.1 + DZ, 3.9 + DZ, 4.7 + DZ, 5.5 + DZ):
    wheelset(z, 0.34, f'tw{z}')
box(ROOM, 'coupler', 'iron', (0.3, 0.15, TZ0 - ZE + 0.2), (0, BOT - 0.05, (ZE + TZ0) / 2), 0.02)
for s in (-1, 1):
    fr = frame((s * 1.25, 0, (TZ0 + TZ1) / 2), (0, 0, -s), (s, 0, 0))
    for h in (0.14, 1.47):
        rivets(fr, 'tender_rivet', -1.47, 1.47, h, step=0.20, mat='iron', seg=5)
    for z in (TZ0 + 0.04, TZ1 - 0.04):
        box(ROOM, 'tender_edge', 'iron', (0.029, 1.50, 0.065), (1.25 * s, 0.78, z), 0.004, 1)
for k in range(3):
    link_z = ZE + 0.13 + 0.105 * k
    path = []
    for i in range(10):
        a = i * math.tau / 10
        radial = 0.043 * math.cos(a)
        path.append((radial if k % 2 else 0, -0.46 + (0 if k % 2 else radial), link_z + 0.063 * math.sin(a)))
    tube(ROOM, 'coupler_chain', 'iron', path, 0.011, up=(0, 1, 0) if k % 2 else (1, 0, 0), seg=5, closed=True)

# 둥근 석탄 더미는 탄수차 측판까지 낮아진다.
coal_rng = random.Random(7)
coal_z = (TZ0 + TZ1) / 2
coal_x_radius, coal_z_radius = 1.235, 1.60


def coal_position(radius, angle):
    c, s = math.cos(angle), math.sin(angle)
    scale = radius / (c**4 + s**4)**0.25
    return coal_x_radius * c * scale, coal_z_radius * s * scale


def coal_height(radius):
    return 1.64 + 0.30 * max(0, 1 - radius**2)**0.85


bm = bmesh.new()
segments = 40
hub = bm.verts.new((0, coal_height(0), coal_z))
previous = None
for band in range(1, 9):
    ring = []
    for k in range(segments):
        a = (k + coal_rng.uniform(-0.29, 0.29)) * math.tau / segments
        radius = band / 8 if band == 8 else (band + coal_rng.uniform(-0.22, 0.22)) / 8
        x, z = coal_position(radius, a)
        height = coal_height(radius) + coal_rng.uniform(-0.025, 0.025) * (1 - radius)
        ring.append(bm.verts.new((x, height, coal_z + z)))
    for i in range(segments):
        j = (i + 1) % segments
        if previous is None:
            bm.faces.new((hub, ring[j], ring[i]))
        else:
            bm.faces.new((previous[i], previous[j], ring[i]))
            bm.faces.new((previous[j], ring[j], ring[i]))
    previous = ring
geo.new_obj('coal_surface', bm, 'coal', ROOM)

# 각 층의 황금각 분포에 위치를 흔들어 넓은 틈 없이 크고 작은 조각을 포갠다.
golden_angle = math.pi * (3 - math.sqrt(5))
for count, low, high in ((152, 0.135, 0.215), (122, 0.069, 0.125)):
    offset = coal_rng.uniform(0, math.tau)
    for i in range(count):
        radius = 0.985 * math.sqrt((i + coal_rng.random()) / count)
        angle = offset + i * golden_angle + coal_rng.uniform(-0.115, 0.115)
        x, z = coal_position(radius, angle)
        scale = 1 - 0.52 * radius**4
        rx, rz = coal_rng.uniform(low, high) * scale, coal_rng.uniform(low, high) * scale
        height = min(rx, rz) * coal_rng.uniform(0.51, 0.77)
        tilt = coal_rng.uniform(0.22, 0.42) * height
        y = coal_height(radius)
        yaw = coal_rng.uniform(0, math.tau)
        c, s = math.cos(yaw), math.sin(yaw)
        bm = bmesh.new()
        for level, corners in ((0, 5), (1, 4)):
            for k in range(corners):
                a = (k + 0.37 * level) * math.tau / corners
                r = coal_rng.uniform(0.82, 1.08) * (1 - 0.37 * level)
                u, v = rx * r * math.cos(a), rz * r * math.sin(a)
                px, pz = x + u * c - v * s, z + u * s + v * c
                edge = max(1, ((px / coal_x_radius)**4 + (pz / coal_z_radius)**4)**0.25)
                h = y + height * (level - 0.24) + tilt * math.cos(a) * level
                bm.verts.new((px / edge, h, coal_z + pz / edge))
        bmesh.ops.convex_hull(bm, input=list(bm.verts))
        bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
        geo.new_obj('coal_lump', bm, 'coal', ROOM)

# ── 기관차 ──
CZ0, CZ1, BZ1 = 6.2 + DZ, 8.1 + DZ, 12.3 + DZ
rr, rcy = 2.2, 2.25 - 2.2 + 0.25
cab_profile = roof_profile(1.45, 16, lambda x: rcy + math.sqrt(rr * rr - x * x))
cab_top = under_roof(cab_profile, 1.3)
assert 1.80 < cab_top[0][1] < 2.2
slab(frame((0, 0, CZ1), (1, 0, 0), (0, 0, 1)), 'ink_cab', 'body',
     [(-1.3, -0.1), (1.3, -0.1)] + cab_top, [], CZ1 - CZ0)
for s in (-1, 1):
    z = (CZ0 + CZ1) / 2 + 0.1
    box(ROOM, f'cabwin{s}', 'window', (0.02, 0.62, 0.8), (s * 1.31, 1.45, z), 0.0)
    fr = frame((s * 1.335, 1.45, z), (0, 0, -s), (s, 0, 0))
    slab(fr, 'cab_window_surround', 'brass', rrect(-0.44, -0.35, 0.44, 0.35, 0.045),
         [rrect(-0.394, -0.305, 0.394, 0.305, 0.024)], 0.028)
    box(ROOM, 'cab_window_divider', 'brass', (0.026, 0.64, 0.025), (s * 1.328, 1.45, z), 0.005, 1)
for x in (-0.65, 0.65):
    box(ROOM, f'cabfront{x}', 'window', (0.55, 0.45, 0.02), (x, 1.75, CZ1 + 0.005), 0.0)
cab_roof = bmesh.new()
rws = [[cab_roof.verts.new((x, y, z)) for x, y in cab_profile]
       for z in (CZ0 - 0.25, CZ1 + 0.2)]
for i in range(16):
    f = cab_roof.faces.new((rws[0][i], rws[0][i + 1], rws[1][i + 1], rws[1][i]))
    f.normal_update()
    if f.normal.y < 0:
        f.normal_flip()
bmesh.ops.solidify(cab_roof, geom=cab_roof.faces[:], thickness=0.035)  # 뒤·아래에서 보면 판이 사라지지 않게
geo.new_obj('ink_cabroof', cab_roof, 'roof', ROOM)
box(ROOM, 'cab_band', 'brass', (2.62, 0.07, CZ1 - CZ0 + 0.02), (0, 0.9, (CZ0 + CZ1) / 2), 0.01)
for s in (-1, 1):
    tube(ROOM, 'cab_gutter', 'roof', [(s * 1.433, 1.958, z) for z in (CZ0 - 0.22, CZ1 + 0.17)], 0.015, seg=6)
    for h, x in ((-0.10, 1.19), (-0.30, 1.26), (-0.50, 1.31)):
        box(ROOM, 'cab_step', 'iron', (0.25, 0.07, 0.30), (s * x, h, CZ0 + 0.28), 0.012, 1)
    for z in (CZ0 + 0.15, CZ0 + 0.41):
        height, run = 0.55, s * 0.15
        length = math.hypot(height, run)
        fr = frame_axes((s * 1.235, -0.225, z), (0, 0, 1), (-run / length, height / length, 0))
        box(fr, 'cab_step_stringer', 'iron', (0.043, length, 0.075), (0, 0, 0), 0.008, 1)
    tube(ROOM, 'cab_grab', 'brass',
         [(1.30 * s, 0.19, CZ0 + 0.17), (1.36 * s, 0.25, CZ0 + 0.17),
          (1.36 * s, 0.81, CZ0 + 0.17), (1.30 * s, 0.88, CZ0 + 0.17)], 0.014, seg=6)

BY = 1.2
lathe_x('ink_boiler', 'body', [(0, 0), (0.78, 0), (0.78, BZ1 - CZ1), (0, BZ1 - CZ1)], (0, BY, CZ1), 32)
for k, z in enumerate((CZ1 + 0.3, CZ1 + 1.6, CZ1 + 2.9, CZ1 + 3.76)):
    lathe_x(f'bband{k}', 'brass', [(0.785, 0), (0.8, 0), (0.8, 0.08), (0.785, 0.08)], (0, BY, z), 32)
lathe_x('ink_smokebox', 'iron', [(0, 0), (0.82, 0), (0.82, 0.75), (0.7, 0.85), (0, 0.85)], (0, BY, BZ1 - 0.1), 32)
lathe_x('smokebox_door', 'iron', [(0, 0), (0.66, 0), (0.66, 0.035), (0.57, 0.077), (0.33, 0.112), (0, 0.12)],
        (0, BY, BZ1 + 0.745), 32)
lathe_x('smokebox_door_rim', 'iron', [(0.61, 0), (0.68, 0), (0.68, 0.045), (0.61, 0.05)],
        (0, BY, BZ1 + 0.749), 28)
lathe_x('smokedoor_handle', 'brass', [(0, 0), (0.11, 0), (0.095, 0.055), (0, 0.064)], (0, BY, BZ1 + 0.86), 12)
for h in (-0.23, 0.23):
    box(ROOM, 'smokebox_hinge', 'iron', (0.46, 0.061, 0.085), (-0.41, BY + h, BZ1 + 0.814), 0.010, 1)
    tube(ROOM, 'smokebox_hinge_pin', 'brass', [(-0.63, BY + h - 0.058, BZ1 + 0.855),
                                             (-0.63, BY + h + 0.058, BZ1 + 0.855)], 0.022, seg=6)
for k in range(14):
    a = k * math.tau / 14
    lathe_x('smokebox_rivet', 'iron', [(0, 0), (0.020, 0), (0.016, 0.014), (0, 0.014)],
            (0.64 * math.cos(a), BY + 0.64 * math.sin(a), BZ1 + 0.79), 5)
lathe(ROOM, 'ink_chimney', 'iron', [(0, 0), (0.26, 0), (0.2, 0.25), (0.2, 0.75), (0.32, 1.05), (0.3, 1.1), (0, 1.1)],
      (0, BY + 0.7, BZ1 + 0.3), 20, True)
lathe(ROOM, 'chimney_rim', 'brass', [(0.29, 1.03), (0.35, 1.06), (0.33, 1.12), (0.27, 1.1)], (0, BY + 0.7, BZ1 + 0.3), 20, True)
lathe(ROOM, 'ink_dome', 'brass', [(0, 0), (0.42, 0), (0.36, 0.25), (0.22, 0.45), (0, 0.5)], (0, BY + 0.68, CZ1 + 2.2), 20, True)
lathe(ROOM, 'ink_sanddome', 'body', [(0, 0), (0.34, 0), (0.28, 0.2), (0, 0.32)], (0, BY + 0.7, CZ1 + 1.0), 18, True)
lathe(ROOM, 'whistle', 'brass', [(0, 0), (0.05, 0), (0.05, 0.25), (0.08, 0.3), (0, 0.32)], (0.25, BY + 0.72, CZ1 + 0.35), 10, True)
for s in (-1, 1):
    lathe(ROOM, 'safety_valve', 'brass', [(0, 0), (0.068, 0), (0.068, 0.04), (0.042, 0.075),
                                        (0.042, 0.14), (0.063, 0.16), (0.058, 0.186), (0, 0.19)],
          (s * 0.13, BY + 0.75, CZ1 + 0.56), 10, True)
lathe_x('ink_headlamp_body', 'brass', [(0, 0), (0.17, 0), (0.17, 0.3), (0, 0.3)], (0, BY + 1.0, BZ1 + 0.45), 16)
lathe_x('headlamp', 'headlamp', [(0, 0.3), (0.15, 0.3), (0, 0.31)], (0, BY + 1.0, BZ1 + 0.45), 16)
for x in (-1, 1):
    seam = frame((x * 0.766, BY - 0.14, (CZ1 + BZ1) / 2), (0, 0, -x), (x, 0, 0))
    rivets(seam, 'boiler_seam', -1.83, 1.83, 0, step=0.27, mat='body', seg=5)
    box(ROOM, f'runboard{x}', 'iron', (0.32, 0.05, BZ1 - CZ1 + 0.6), (x * 1.0, 0.42, (CZ1 + BZ1) / 2 + 0.2), 0.01)
    box(ROOM, f'runedge{x}', 'brass', (0.03, 0.06, BZ1 - CZ1 + 0.6), (x * 1.16, 0.42, (CZ1 + BZ1) / 2 + 0.2), 0.005)
    tube(ROOM, f'handrail{x}', 'brass', [(x * 0.86, BY + 0.35, CZ1 + 0.1), (x * 0.86, BY + 0.35, BZ1 - 0.1)], 0.018, up=(0, 1, 0))
    for z in (CZ1 + 0.28, CZ1 + 1.42, CZ1 + 2.55, BZ1 - 0.27):
        tube(ROOM, 'handrail_stanchion', 'brass', [(x * 0.68, BY + 0.35, z), (x * 0.86, BY + 0.35, z)],
             0.013, up=(0, 1, 0), seg=6)
    tube(ROOM, 'steam_pipe', 'iron', [(x * 0.57, 1.35, BZ1 + 0.48), (x * 0.76, 1.28, BZ1 + 0.48),
                                    (x * 0.92, 1.09, BZ1 + 0.46), (x * 0.94, 0.32, BZ1 + 0.39)], 0.049,
         up=(0, 0, 1), seg=8)
    tube(ROOM, 'feedwater_pipe', 'brass', [(x * 0.86, 0.78, CZ1 - 0.1), (x * 0.77, 0.77, CZ1 + 0.12),
                                        (x * 0.71, 0.88, CZ1 + 0.31), (x * 0.72, 0.91, BZ1 - 0.30),
                                        (x * 0.69, 1.05, BZ1 - 0.14)], 0.023, up=(0, 1, 0), seg=7)
box(ROOM, 'loco_frame', 'iron', (1.5, 0.35, BZ1 - CZ0 + 1.0), (0, 0.05, (CZ0 + BZ1) / 2 + 0.4), 0.02)
box(ROOM, 'beam', 'iron', (2.4, 0.3, 0.15), (0, -0.05, BZ1 + 1.0), 0.02)
for x in (-0.85, 0.85):
    lathe(frame_axes((x, -0.05, BZ1 + 1.08), (1, 0, 0), (0, 0, 1)), f'lbuf{x}', 'brass',
          [(0, 0), (0.12, 0), (0.12, 0.2), (0.07, 0.2), (0.07, 0.32), (0, 0.32)], (0, 0, 0), 14, True)
DR = 0.6
DRIVERS = (CZ1 + 0.45, CZ1 + 1.75, CZ1 + 3.05)
AXLE_Y, CYL_Y = RAIL + DR, 0.13
rod_length = math.hypot(CYL_Y - AXLE_Y + CRANK, BZ1 - 0.62 - DRIVERS[1])
piston_length = 1.04  # Stays inside the cylinder at both ends of the stroke.
for k, z in enumerate(DRIVERS):
    wheelset(z, DR, f'dw{k}', 0.74, driving=True)
for s in (-1, 1):
    side_name = 'left' if s < 0 else 'right'
    pin_y, pin_dz = (AXLE_Y - CRANK, 0) if s < 0 else (AXLE_Y, -CRANK)
    pin_z = DRIVERS[1] + pin_dz
    start = len(geo.objects)
    link('coupling_rod', 'iron', s * 0.846, (pin_y, DRIVERS[0] + pin_dz - 0.06),
         (pin_y, DRIVERS[-1] + pin_dz + 0.06), 0.10, 0.046)
    moving(f'gear_coupling_{side_name}', start, (s * 0.846, pin_y, pin_z))
    crosshead_z = pin_z + math.sqrt(rod_length**2 - (CYL_Y - pin_y)**2)
    start = len(geo.objects)
    link('main_rod', 'iron', s * 0.905, (pin_y, pin_z), (CYL_Y, crosshead_z), 0.113, 0.05)
    moving(f'gear_main_{side_name}', start, (s * 0.905, pin_y, pin_z))
    lathe_x('piston_cylinder', 'iron', [(0, 0), (0.199, 0), (0.23, 0.065), (0.23, 0.58), (0.198, 0.65), (0, 0.65)],
            (s * 0.905, CYL_Y, BZ1 + 0.065), 18)
    for z in (BZ1 + 0.055, BZ1 + 0.674):
        lathe_x('cylinder_cover', 'iron', [(0, 0), (0.224, 0), (0.224, 0.053), (0.202, 0.066), (0, 0.066)],
                (s * 0.905, CYL_Y, z), 18)
    for k in range(8):
        a = k * math.tau / 8
        lathe_x('cylinder_bolt', 'brass', [(0, 0), (0.022, 0), (0.022, 0.022), (0, 0.022)],
                (s * 0.905 + 0.177 * math.cos(a), CYL_Y + 0.177 * math.sin(a), BZ1 + 0.73), 6)
    start = len(geo.objects)
    lathe_x('piston_rod', 'brass', [(0, 0), (0.033, 0), (0.033, piston_length), (0, piston_length)],
            (s * 0.905, CYL_Y, crosshead_z), 10)
    box(ROOM, 'crosshead', 'iron', (0.14, 0.16, 0.22), (s * 0.905, CYL_Y, crosshead_z), 0.02, 1)
    moving(f'gear_slider_{side_name}', start, (s * 0.905, CYL_Y, crosshead_z))
    for dy in (-0.10, 0.10):
        box(ROOM, 'crosshead_guide', 'iron', (0.09, 0.046, 1.25),
            (s * 0.905, CYL_Y + dy, BZ1 - 0.53), 0.008, 1)
wheelset(BZ1 + 0.55, 0.34, 'lead')
box(ROOM, 'cylinder_saddle', 'iron', (1.52, 0.32, 0.64), (0, 0.16, BZ1 + 0.4), 0.05, 1)

geo.empty('P_chimney', (0, BY + 0.7 + 1.12, BZ1 + 0.3))

# ── 뒤 테라스 (전망 데크): 나무 바닥, 놋쇠 난간, 차양 지붕, 흔들리는 등불 2개 ──
TZ_IN, TZ_OUT = -ZE, -4.65
box(ROOM, 'deck', 'deck', (2.7, 0.07, TZ_IN - TZ_OUT), (0, -0.035, (TZ_IN + TZ_OUT) / 2), 0.01)
for k in range(9):  # 바닥 널 홈
    x = -1.2 + k * 0.3
    box(ROOM, f'deck_gap{k}', 'iron', (0.012, 0.004, TZ_IN - TZ_OUT - 0.04), (x, 0.001, (TZ_IN + TZ_OUT) / 2), 0)
box(ROOM, 'deck_frame', 'iron', (2.6, 0.18, TZ_IN - TZ_OUT), (0, -0.16, (TZ_IN + TZ_OUT) / 2), 0.01)
box(ROOM, 'deck_beam', 'brass', (2.74, 0.06, 0.06), (0, -0.04, TZ_OUT + 0.03), 0.01)
RX, RZ = 1.3, TZ_OUT + 0.08
rail_pts = [(-RX, TZ_IN - 0.02), (-RX, RZ), (RX, RZ), (RX, TZ_IN - 0.02)]
for h, r in ((1.02, 0.024), (0.56, 0.014), (0.12, 0.014)):
    tube(ROOM, f'trail{h}', 'railing', [(x, h, z) for x, z in rail_pts], r, up=(0, 1, 0))
for (x0, z0), (x1, z1) in zip(rail_pts[:-1], rail_pts[1:]):  # 난간살
    L = math.hypot(x1 - x0, z1 - z0)
    n = max(2, int(L / 0.16))
    for k in range(1, n):
        t = k / n
        x, z = x0 + (x1 - x0) * t, z0 + (z1 - z0) * t
        tube(ROOM, f'bal{x:.2f}{z:.2f}', 'railing', [(x, 0.12, z), (x, 1.02, z)], 0.013, up=(1, 0, 0) if abs(z1 - z0) > 0.1 else (0, 0, 1))
CANOPY_Y = roof_y(RX)
for x in (-RX, RX):  # 모서리 기둥 (차양까지)
    lathe(ROOM, f'ink_tpost{x}', 'brass', [(0, 0), (0.05, 0), (0.035, 0.08), (0.03, CANOPY_Y - 0.15), (0.05, CANOPY_Y - 0.05), (0, CANOPY_Y)],
          (x, 0, RZ), 12, True)
    lathe(ROOM, f'tfinial{x}', 'brass', [(0, 0), (0.045, 0.02), (0.03, 0.1), (0, 0.16)], (x, 1.02, RZ), 10, True)
# 차양: 지붕 곡면을 뒤로 늘인 얇은 판 (위·아래 면)
cbm = bmesh.new()
for sign, dy in ((1, 0.0), (-1, -0.035)):
    rws2 = [[cbm.verts.new((x, roof_y(x) + dy, z)) for x in [-X2 + 2 * X2 * i / NA for i in range(NA + 1)]] for z in (TZ_IN, TZ_OUT - 0.1)]
    for i in range(NA):
        f = cbm.faces.new((rws2[0][i], rws2[0][i + 1], rws2[1][i + 1], rws2[1][i]))
        f.normal_update()
        want = sign  # 위 판은 바깥(위), 아래 판은 안(아래)을 향하게
        if (f.normal.y > 0) != (want > 0):
            f.normal_flip()
geo.new_obj('ink_canopy', cbm, 'roof', ROOM)
canopy_edge = [-X2 + 2 * X2 * i / NA for i in range(NA + 1)]
tube(ROOM, 'canopy_edge', 'railing', [(x, roof_y(x) - 0.018, TZ_OUT - 0.1) for x in canopy_edge], 0.022, up=(0, 0, 1))
for x in (-1, 1):
    box(ROOM, f'canopy_eave{x}', 'brass', (0.05, 0.05, TZ_IN - TZ_OUT + 0.1), (x * X2, roof_y(X2) - 0.03, (TZ_IN + TZ_OUT - 0.1) / 2), 0.01)

# 등불: 기둥에 단 팔에 매달림. 매단 점에 빈 오브젝트를 두고 자식으로 → three에서 바람에 흔든다
SWAY = []
for i, x in enumerate((-RX + 0.02, RX - 0.02)):
    hang = (x * 0.86, CANOPY_Y - 0.42, RZ + 0.02)
    tube(ROOM, f'ink_tarm{i}', 'brass', [(x, CANOPY_Y - 0.35, RZ), (x * 0.93, CANOPY_Y - 0.32, RZ), (hang[0], CANOPY_Y - 0.36, RZ + 0.02),
                                       (hang[0], hang[1], hang[2])], 0.012, up=(0, 0, 1))
    n0 = len(geo.objects)
    hf = frame(hang, (1, 0, 0), (0, 0, 1))
    lathe(hf, f'tlant_cap{i}', 'brass', [(0, -0.02), (0.07, -0.04), (0.09, -0.06), (0.0, -0.05)], (0, 0, 0), 12, True)
    lathe(hf, f'tlant_glass{i}', 'lantern', [(0.0, -0.3), (0.065, -0.28), (0.075, -0.17), (0.06, -0.06), (0.0, -0.05)], (0, 0, 0), 12, True)
    lathe(hf, f'tlant_base{i}', 'brass', [(0, -0.33), (0.07, -0.31), (0.06, -0.29), (0, -0.29)], (0, 0, 0), 12, True)
    pivot = bpy.data.objects.new(f'sway_lantern{i}', None)
    pivot.location = geo.B(*hang)
    geo.coll.objects.link(pivot)
    bpy.context.view_layer.update()
    for ob in geo.objects[n0:]:
        mw = ob.matrix_world.copy()
        ob.parent = pivot
        ob.matrix_world = mw
        SWAY.append(ob)
    del geo.objects[n0:]
    geo.empty(f'L_terrace{i}', (hang[0], hang[1] - 0.18, hang[2] + 0.1), range=4.5, power=1.1)

merged = geo.merge() + SWAY + GEAR
geo.uv_maps(merged, lightmap=True)
geo.bake_ao(merged, os.path.join(geo.ROOT, 'src/scene/train-ao.webp'), size=1024)
geo.export(OUT)

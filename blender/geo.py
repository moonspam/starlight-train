"""Blender 스크립트 공용 도우미. 좌표는 three.js 기준(미터, y 위)으로 받고 B()로 Blender(z 위)로 바꾼다.

각 스크립트는 sys.path에 blender/를 넣고 `import geo` 후 geo.init(재질색)으로 시작한다.
모든 도형 함수는 로컬 좌표계(u: 가로, v: 위, w: 앞)를 쓰고 frame 행렬로 월드에 놓는다.
"""
import math
import os

import bmesh
import bpy
from mathutils import Matrix, Vector

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MATS = {}
objects = []
coll = None


def init(mat_colors):
    global coll
    bpy.ops.wm.read_factory_settings(use_empty=True)
    coll = bpy.context.scene.collection
    MATS.clear()
    objects.clear()
    for name, c in mat_colors.items():
        m = bpy.data.materials.new(name)
        try:
            m.use_nodes = True
        except AttributeError:
            pass
        bsdf = m.node_tree.nodes.get('Principled BSDF')
        if bsdf:
            bsdf.inputs['Base Color'].default_value = (*c, 1)
        MATS[name] = m


def B(x, y, z):
    """three → Blender 좌표"""
    return Vector((x, -z, y))


def frame(o, u, w):
    """three 좌표로 준 원점·u·w 방향 → 로컬(u,v,w)을 Blender 월드로 보내는 행렬"""
    u, w, v = B(*u), B(*w), B(0, 1, 0)
    o = B(*o)
    return Matrix(((u.x, v.x, w.x, o.x), (u.y, v.y, w.y, o.y), (u.z, v.z, w.z, o.z), (0, 0, 0, 1)))





def frame_axes(o, u, v):
    """회전축(v)을 마음대로 고르는 프레임: lathe를 눕힐 때 (w = u × v)"""
    U, V = Vector(u), Vector(v)
    return frame_cols(o, U, V, U.cross(V))


def frame_cols(o, u, v, w):
    u, v, w, o = B(*u), B(*v), B(*w), B(*o)
    return Matrix(((u.x, v.x, w.x, o.x), (u.y, v.y, w.y, o.y), (u.z, v.z, w.z, o.z), (0, 0, 0, 1)))


def new_obj(name, bm, mat, fr):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    me.materials.append(MATS[mat])
    ob = bpy.data.objects.new(name, me)
    ob.matrix_world = fr
    coll.objects.link(ob)
    objects.append(ob)
    return ob


# ── 도형 도우미 (모두 로컬 u,v,w) ──
def box(fr, name, mat, size, center, bevel=0.006, seg=2):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts:
        v.co = Vector((v.co.x * size[0], v.co.y * size[1], v.co.z * size[2])) + Vector(center)
    if bevel > 0:
        bmesh.ops.bevel(bm, geom=list(bm.edges), offset=min(bevel, min(size) * 0.49), segments=seg,
                        profile=0.5, affect='EDGES', clamp_overlap=True)
    return new_obj(name, bm, mat, fr)


def rrect(x0, y0, x1, y1, r, n=6):
    """반시계 방향 둥근 사각형 꼭짓점"""
    if r < 1e-4:
        return [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]
    pts = []
    for cx, cy, a0 in ((x1 - r, y0 + r, -90), (x1 - r, y1 - r, 0), (x0 + r, y1 - r, 90), (x0 + r, y0 + r, 180)):
        for i in range(n + 1):
            a = math.radians(a0 + 90 * i / n)
            pts.append((cx + r * math.cos(a), cy + r * math.sin(a)))
    return pts


def sweep(fr, name, mat, path, profile, up=(0, 0, 1), closed=True, closed_profile=False):
    """path(로컬 3D 점)를 따라 profile[(a: 옆, b: up 방향)]을 쓸어 만든 띠. 몰딩·놋쇠 봉·천장 리브."""
    up = Vector(up).normalized()
    pts = [Vector(p) for p in path]
    n = len(pts)
    ca = sum(a for a, _ in profile) / len(profile)
    cb = sum(b for _, b in profile) / len(profile)
    bm = bmesh.new()
    rings, refs = [], []
    for i, p in enumerate(pts):
        a = pts[i - 1] if (closed or i > 0) else None
        b = pts[(i + 1) % n] if (closed or i < n - 1) else None
        e1 = (p - a).normalized() if a is not None else None
        e2 = (b - p).normalized() if b is not None else None
        t = ((e1 if e1 is not None else e2) + (e2 if e2 is not None else e1)).normalized()
        side = t.cross(up).normalized()
        e = e2 if e2 is not None else e1
        m = 1 / max(side.dot(e.cross(up).normalized()), 0.35)
        rings.append([bm.verts.new(p + side * pa * m + up * pb) for pa, pb in profile])
        refs.append(p + side * ca * m + up * cb)
    k = len(profile)
    for i in range(n if closed else n - 1):
        j2 = (i + 1) % n
        r0, r1 = rings[i], rings[j2]
        mid = (refs[i] + refs[j2]) / 2
        for j in range(k if closed_profile else k - 1):
            jj = (j + 1) % k
            f = bm.faces.new((r0[j], r0[jj], r1[jj], r1[j]))
            f.normal_update()
            if f.normal.dot(f.calc_center_median() - mid) < 0:
                f.normal_flip()
    return new_obj(name, bm, mat, fr)


def tube(fr, name, mat, path, r, up=(0, 0, 1), seg=10, closed=False):
    prof = [(r * math.cos(2 * math.pi * i / seg), r * math.sin(2 * math.pi * i / seg)) for i in range(seg)]
    return sweep(fr, name, mat, path, prof, up=up, closed=closed, closed_profile=True)


def lathe(fr, name, mat, profile, center, seg=24, closed_profile=False):
    """로컬 v축 둘레로 profile[(반지름, 높이)]를 돌린 회전체"""
    cx, cy, cz = center
    bm = bmesh.new()
    rings = []
    for i in range(seg):
        a = 2 * math.pi * i / seg
        rings.append([bm.verts.new((cx + r * math.cos(a), cy + y, cz + r * math.sin(a))) for r, y in profile])
    k = len(profile)
    rc = sum(r for r, _ in profile) / k
    yc = sum(y for _, y in profile) / k
    for i in range(seg):
        a = 2 * math.pi * (i + 0.5) / seg
        ref = Vector((cx + rc * math.cos(a), cy + yc, cz + rc * math.sin(a)))
        r0, r1 = rings[i], rings[(i + 1) % seg]
        for j in range(k if closed_profile else k - 1):
            jj = (j + 1) % k
            f = bm.faces.new((r0[j], r1[j], r1[jj], r0[jj]))
            f.normal_update()
            if f.normal.dot(f.calc_center_median() - ref) < 0:
                f.normal_flip()
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    if closed_profile:  # 닫힌 회전체는 진짜 바깥으로. 위 중심 비교는 오목한 단면(탁자 발 윗면, 찻잔 안쪽)에서 거꾸로 나온다
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    return new_obj(name, bm, mat, fr)


def slab(fr, name, mat, outline, holes, t=0.1):
    """구멍 뚫린 벽판: 로컬 w = -t..0"""
    cu = bpy.data.curves.new(name, 'CURVE')
    cu.dimensions = '2D'
    cu.fill_mode = 'BOTH'
    cu.extrude = t / 2
    for poly in [outline] + holes:
        sp = cu.splines.new('POLY')
        sp.points.add(len(poly) - 1)
        for p, (x, y) in zip(sp.points, poly):
            p.co = (x, y, 0, 1)
        sp.use_cyclic_u = True
    tmp = bpy.data.objects.new(name + '_c', cu)
    coll.objects.link(tmp)
    tmp.matrix_world = fr @ Matrix.Translation((0, 0, -t / 2))
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(tmp.evaluated_get(dg))
    mw = tmp.matrix_world.copy()
    bpy.data.objects.remove(tmp)
    me.materials.clear()
    me.materials.append(MATS[mat])
    ob = bpy.data.objects.new(name, me)
    ob.matrix_world = mw
    coll.objects.link(ob)
    objects.append(ob)
    return ob



def empty(name, pos, **props):
    """three 좌표 위치의 빈 오브젝트 (glb 노드 + extras)"""
    e = bpy.data.objects.new(name, None)
    e.location = B(*pos)
    for k, v in props.items():
        e[k] = v
    coll.objects.link(e)
    return e


def merge(obs=None):
    """재질·외곽선(ink_) 여부별로 합친다 (드로우 콜 줄이기). 합친 오브젝트 목록을 돌려준다."""
    groups = {}
    for ob in (obs or objects):
        key = (ob.data.materials[0].name, ob.name.startswith('ink_'))
        groups.setdefault(key, []).append(ob)
    merged = []
    for (mat, ink), group in groups.items():
        for ob in group:
            ob.data.transform(ob.matrix_world)   # 월드 좌표로 굽기
            ob.matrix_world = Matrix.Identity(4)
        with bpy.context.temp_override(active_object=group[0], selected_editable_objects=group, selected_objects=group):
            bpy.ops.object.join()
        group[0].name = ('ink_' if ink else '') + mat
        group[0].data.name = group[0].name
        merged.append(group[0])
    for ob in merged:  # 각진 곳은 각지게, 곡면은 부드럽게
        ob.data.shade_smooth()
        ob.data.set_sharp_from_angle(angle=math.radians(35))
    return merged


def uv_maps(merged, lightmap=False):
    """UV0 = 1m 단위 상자 투영(반복 텍스처용), UV1 = 라이트맵(선택)"""
    bpy.ops.object.select_all(action='DESELECT')
    for ob in merged:
        ob.select_set(True)
        while ob.data.uv_layers:
            ob.data.uv_layers.remove(ob.data.uv_layers[0])
        ob.data.uv_layers.new(name='UVMap')
        if lightmap:
            ob.data.uv_layers.new(name='lightmap')
    bpy.context.view_layer.objects.active = merged[0]
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    for ob in merged:
        ob.data.uv_layers.active_index = 0
    bpy.ops.uv.cube_project(cube_size=1.0, correct_aspect=True, clip_to_bounds=False, scale_to_bounds=False)
    if lightmap:
        for ob in merged:
            ob.data.uv_layers.active_index = 1
        bpy.ops.uv.smart_project(angle_limit=math.radians(50), island_margin=0.0, area_weight=0.0,
                                 correct_aspect=True, scale_to_bounds=False)
        bpy.ops.uv.pack_islands(margin=0.003, rotate=True)
    bpy.ops.object.mode_set(mode='OBJECT')


def bake_ao(merged, out_path, size=2048, distance=0.45, samples=256):
    """선택한 오브젝트의 UV1에 AO를 굽고 WebP(흑백)로 저장한다."""
    bake_uv1(merged, out_path, 'AO', size, samples, distance=distance)


def bake_lamps(merged, out_path, size=2048, samples=128):
    """L_* 위치에서 직접광과 확산 반사광을 굽는다."""
    lamps = []
    for anchor in tuple(coll.objects):
        if anchor.type != 'EMPTY' or not anchor.name.startswith('L_'):
            continue
        light = bpy.data.lights.new(anchor.name, 'POINT')
        light.color = (1.0, 0.66, 0.36)
        light.energy = 36 * anchor['power']
        light.shadow_soft_size = 0.16
        ob = bpy.data.objects.new(light.name, light)
        coll.objects.link(ob)
        ob.location = anchor.location
        lamps.append(ob)
    assert lamps, 'No L_* lamp anchors'
    try:
        bake_uv1(merged, out_path, 'DIFFUSE', size, samples)
    finally:
        for ob in lamps:
            light = ob.data
            bpy.data.objects.remove(ob, do_unlink=True)
            bpy.data.lights.remove(light)


def bake_uv1(merged, out_path, kind, size, samples, distance=0.45):
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    try:
        prefs = bpy.context.preferences.addons['cycles'].preferences
        prefs.compute_device_type = 'METAL'
        prefs.get_devices()
        for d in prefs.devices:
            d.use = True
        scene.cycles.device = 'GPU'
    except Exception as ex:  # GPU가 없으면 CPU
        print('GPU off:', ex)
    scene.cycles.samples = samples
    scene.world = bpy.data.worlds.new('w')
    scene.world.light_settings.distance = distance  # 가까운 접촉만 어둡게
    is_lamp = kind == 'DIFFUSE'
    if is_lamp:
        scene.world.node_tree.nodes['Background'].inputs['Strength'].default_value = 0
        scene.cycles.max_bounces = 2
        scene.cycles.diffuse_bounces = 2
        scene.render.bake.use_pass_direct = True
        scene.render.bake.use_pass_indirect = True
        scene.render.bake.use_pass_color = False
        scene.view_settings.view_transform = 'Standard'
        scene.view_settings.exposure = -2  # WebP에 선형 광량 0..4 저장
    img = bpy.data.images.new(kind, size, size, alpha=False, float_buffer=is_lamp)
    if not is_lamp:
        img.colorspace_settings.name = 'Non-Color'
    targets = []
    for m in MATS.values():
        n = m.node_tree.nodes.new('ShaderNodeTexImage')
        n.image = img
        m.node_tree.nodes.active = n
        targets.append((m, n))
    for ob in merged:
        ob.data.uv_layers.active_index = 1
    bpy.ops.object.select_all(action='DESELECT')
    for ob in merged:
        ob.select_set(True)
    bpy.ops.object.bake(type=kind, margin=6, use_clear=True, target='IMAGE_TEXTURES')
    s = scene.render.image_settings
    s.file_format = 'WEBP'
    s.quality = 82
    s.color_mode = 'RGB'  # WebP는 흑백 저장을 못 한다
    img.save_render(out_path, scene=scene)
    for m, n in targets:  # glb에는 베이크 대상 노드를 넣지 않는다
        m.node_tree.nodes.remove(n)
    for ob in merged:
        ob.data.uv_layers.active_index = 0


def export(path):
    """Draco 압축 glb. 라이트맵 UV 정밀도를 위해 texcoord 양자화는 14비트."""
    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', export_extras=True, export_yup=True,
                              export_texcoords=True, export_normals=True, export_materials='EXPORT',
                              export_cameras=False, export_lights=False, export_apply=True,
                              export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=7,
                              export_draco_texcoord_quantization=14, export_draco_normal_quantization=10)
    print('EXPORT', path, os.path.getsize(path), 'bytes')

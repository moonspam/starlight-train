"""Build the Cloud Sea viaduct span and lighthouse stop as Draco GLBs.

Run blender -b -P blender/build_cloudsea.py
Pass -- /path/to/cloud-sea to convert design layers from another checkout (cwebp required).
Coordinates are three.js metres. Each span is 24 m long with its rails at y=-0.83.
"""
import math
import os
import random
import shutil
import subprocess
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Vector, noise

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import geo
from geo import box, frame, frame_axes, lathe, sweep

OUT = os.path.join(geo.ROOT, 'src/scene/stations')
COLORS = {
    'stone': (0.48, 0.41, 0.35), 'trim': (0.66, 0.55, 0.42),
    'rock': (0.27, 0.24, 0.25), 'moss': (0.27, 0.34, 0.22),
    'roof': (0.30, 0.16, 0.13), 'wood': (0.24, 0.14, 0.10),
    'lamp': (1.0, 0.66, 0.25),
}
S = frame((0, 0, 0), (1, 0, 0), (0, 0, 1))


def export(name):
    meshes = geo.merge()
    for ob in meshes:
        if name == 'cloudViaduct':
            # The vertex shader bends the span. Long faces would cut across the curve as chords.
            bm = bmesh.new()
            bm.from_mesh(ob.data)
            for z in range(-10, 12, 2):
                bmesh.ops.bisect_plane(bm, geom=[*bm.verts, *bm.edges, *bm.faces],
                                       dist=.0001, plane_co=geo.B(0, 0, z), plane_no=geo.B(0, 0, 1))
            assert all(abs(a.co.y - b.co.y) <= 2.001 for a, b in (edge.verts for edge in bm.edges))
            bm.to_mesh(ob.data)
            bm.free()
        if ob.name == 'rock':
            sharp = ob.data.attributes.get('sharp_edge')
            if sharp:
                ob.data.attributes.remove(sharp)
    geo.uv_maps(meshes)
    geo.export(os.path.join(OUT, name + '.glb'))


geo.init(COLORS)
top, spring, radius = -1.15, -12.5, 9.15
arch = [(radius * math.cos(math.pi * i / 32),
         spring + radius * math.sin(math.pi * i / 32)) for i in range(33)]
wall = [(12, top), (12, -105), (radius, -105), *arch,
        (-radius, -105), (-12, -105), (-12, top)]
wall_frame = frame_axes((-2.76, 0, 0), (0, 0, 1), (0, 1, 0))
geo.slab(wall_frame, 'arched stonework', 'stone', wall, [], 5.52)
box(S, 'coping', 'trim', (6.0, .44, 24), (0, -1.23, 0), .06)
for side in (-1, 1):
    box(S, 'parapet', 'stone', (.32, .47, 24), (side * 2.77, -.9, 0), .04)
    box(S, 'parapet coping', 'trim', (.43, .12, 24), (side * 2.77, -.63, 0), .03)
    for i in range(16):
        a, b = math.pi * (i + .04) / 16, math.pi * (i + .96) / 16
        block = [(r * math.cos(t), spring + r * math.sin(t))
                 for r, t in ((radius, a), (radius + .65, a), (radius + .65, b), (radius, b))]
        edge = frame_axes((side * 2.77 - .09, 0, 0), (0, 0, 1), (0, 1, 0))
        geo.slab(edge, 'voussoir', 'trim', block, [], .22)
export('cloudViaduct')

geo.init(COLORS)
rng = random.Random(18)
for x, y, z, sx, sy, sz in [(-19, -24, 0, 18, 25, 19), (-30, -21, 4, 10, 22, 12),
                            (-10, -21, -11, 8, 22, 11), (-22, -29, -13, 10, 29, 10),
                            (-11, -26, 11, 8, 27, 10), (-28, -31, 12, 10, 25, 9)]:
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=4, location=geo.B(x, y, z))
    ob = bpy.context.object
    ob.name = 'weathered escarpment'
    for v in ob.data.vertices:
        p = v.co.copy()
        bands = .048 * math.sin(13 * p.z + 3 * p.x) + .03 * math.sin(18 * p.x - 7 * p.y)
        erosion = .18 * noise.fractal(p * 1.55 + Vector((x, y, z)), 1.5, 2, 2)
        v.co *= 1 + bands + erosion
        v.co.x = min(v.co.x, (-2.35 - x) / sx)
        lip = -.56 + .30 * math.sin(9 * p.x + 3 * p.y)
        v.co.z = min(v.co.z, (lip - y) / sy)
    ob.scale = (sx, sz, sy)
    ob.data.materials.append(geo.MATS['rock'])
    ob.data.materials.append(geo.MATS['moss'])
    ob.data.update()
    for poly in ob.data.polygons:
        if y + poly.center.z * sy > -1.8 and poly.normal.z > .55:
            poly.material_index = 1
    geo.objects.append(ob)

box(S, 'platform', 'stone', (8.4, .72, 26.5), (-6.35, -.79, -1), .18)
box(S, 'platform edge', 'trim', (.19, .13, 26.45), (-2.2, -.39, -1), .04)
for j in range(12):
    x = -10.5 - j * 1.9
    stone = box(S, 'path flagstone', 'trim', (1.55, .14, 1.25),
                (x, -.43, 4.8 + math.sin(j * .31) * 1.35), .14)
    stone.rotation_euler.z += rng.uniform(-.16, .16)

grass_vertices, grass_faces = [], []
for _ in range(137):
    x, z = rng.uniform(-33, -11), rng.uniform(6.3, 8.3)
    blade_height = rng.uniform(.12, .42)
    i = len(grass_vertices)
    grass_vertices.extend(geo.B(*p) for p in [(x - .07, -.64, z), (x + .07, -.64, z),
                                               (x + rng.uniform(-.2, .2), -.64 + blade_height, z + .09),
                                               (x, -.64, z + .10)])
    grass_faces.extend([(i, i + 1, i + 2), (i + 1, i + 3, i + 2)])
grass_mesh = bpy.data.meshes.new('grass blades')
grass_mesh.from_pydata(grass_vertices, [], grass_faces)
grass = bpy.data.objects.new('grass', grass_mesh)
geo.coll.objects.link(grass)
grass.data.materials.append(geo.MATS['moss'])
geo.objects.append(grass)

box(S, 'station foundation', 'trim', (6.4, .25, 9.5), (-14, -.31, -3), .10)
box(S, 'station stone walls', 'stone', (6, 2.85, 9.1), (-14, 1.18, -3), .095)
box(S, 'station cornice', 'trim', (6.3, .20, 9.65), (-14, 2.51, -3), .055)


def arch_outline(width, sill, shoulder, crown):
    return [(-width, sill), (width, sill), *[
        (width * math.cos(math.pi * i / 24), shoulder + crown * math.sin(math.pi * i / 24))
        for i in range(25)
    ]]


# The long facade has a fanlight under the curved eaves, plus three arched openings below.
roof_frame = frame_axes((-17.65, 0, -3), (0, 0, 1), (0, 1, 0))
cap = [(w * math.cos(math.pi * i / 36), 2.62 + h * math.sin(math.pi * i / 36))
       for w, h, index in [(5.12, 2.65, range(37)), (4.73, 2.36, range(36, -1, -1))]
       for i in index]
geo.slab(roof_frame, 'curved standing seam roof', 'roof', cap, [], 7.3)
geo.slab(frame_axes((-17.83, 0, -3), (0, 0, 1), (0, 1, 0)), 'rear fascia', 'trim', cap, [], .18)
geo.slab(frame_axes((-10.35, 0, -3), (0, 0, 1), (0, 1, 0)), 'front fascia', 'trim', cap, [], .21)
for x in (-17.3, -16.35, -15.4, -14.45, -13.5, -12.55, -11.6, -10.65):
    seam = [(x, 2.62 + 2.66 * math.sin(a), -3 + 5.13 * math.cos(a))
            for a in (math.pi * i / 36 for i in range(37))]
    geo.tube(S, 'raised roof seam', 'roof', seam, .025, up=(1, 0, 0))
for x in (-17.35, -10.99):
    front = x > -14
    direction = 1 if front else -1
    face = frame_axes((x, 0, -3), (0, 0, direction), (0, 1, 0))
    geo.slab(face, 'stone gable', 'stone', arch_outline(4.65, 2.53, 2.66, 2.31), [], .21)
    face = frame_axes((x + direction * .22, 0, -3), (0, 0, direction), (0, 1, 0))
    geo.slab(face, 'fanlight archivolt', 'trim', arch_outline(3.58, 2.72, 2.84, 1.87), [], .14)
    face = frame_axes((x + direction * .36, 0, -3), (0, 0, direction), (0, 1, 0))
    geo.slab(face, 'glowing fanlight', 'lamp', arch_outline(3.31, 2.84, 2.89, 1.58), [], .05)
    for z in (-2.52, -1.69, -.85, 0, .85, 1.69, 2.52):
        top = 2.89 + 1.58 * math.sqrt(1 - (z / 3.31) ** 2)
        box(S, 'fanlight mullion', 'wood', (.10, top - 2.83, .064),
            (x + direction * .435, (top + 2.83) / 2, -3 + z), .01)
    for z in (-6, -3, 0):
        frame_at = frame_axes((x + direction * .14, 0, z), (0, 0, direction), (0, 1, 0))
        geo.slab(frame_at, 'lower window surround', 'trim', arch_outline(.81, .23, 1.65, .58), [], .13)
        glass_at = frame_axes((x + direction * .28, 0, z), (0, 0, direction), (0, 1, 0))
        geo.slab(glass_at, 'lower arched glazing', 'lamp', arch_outline(.65, .34, 1.62, .46), [], .04)
        box(S, 'lower mullion', 'wood', (.08, 1.75, .065), (x + direction * .36, 1.21, z), .009)
        box(S, 'window sill', 'trim', (.31, .12, 1.78), (x + direction * .24, .23, z), .025)
        box(S, 'window crossbar', 'wood', (.07, .055, 1.27), (x + direction * .36, 1.33, z), .008)
# 기둥은 바닥(-0.445)에서 처마 밑(약 2.45)까지, 처마에 5cm 박히게
for z in (-7.9, -4.65, -1.35, 1.9):
    box(S, 'canopy post', 'wood', (.18, 2.945, .18), (-8.45, 1.0275, z), .04)
    box(S, 'canopy stone foot', 'trim', (.32, .38, .32), (-8.45, -.20, z), .045)
    geo.tube(S, 'canopy brace', 'wood', [(-8.45, 2.13, z), (-8.98, 2.54, z)], .065, up=(0, 0, 1))
canopy = box(S, 'sloped canopy eaves', 'roof', (3.12, .22, 10.2), (-9.55, 2.64, -3), .08)
# 처마를 선로 쪽으로 기울인다. 물체 원점이 월드 원점이라 그냥 돌리면 처마가 0.7m 떠올라 기둥과 떨어진다 → 처마 가운데를 제자리에 둔다
eaves_center = Vector((-9.55, 2.64, -3))
before = canopy.matrix_world @ eaves_center
canopy.rotation_euler.y = .075
bpy.context.view_layer.update()
canopy.location += before - canopy.matrix_world @ eaves_center

first_tower_part = len(geo.objects)
tower = (-16, -.42, 6)
lathe(S, 'tower foundation', 'rock', [(0, -5), (3.4, -5), (3.17, -1), (2.65, .07), (0, .07)], tower, 24, True)
lathe(S, 'tapered tower', 'stone', [(0, 0), (2.6, 0), (2.42, .6), (1.48, 14.4), (0, 14.4)], tower, 20, True)
for height, width in ((.4, 2.54), (4.1, 2.2), (9.6, 1.82), (13.7, 1.65), (14.45, 2.14), (16.9, 1.66)):
    lathe(S, 'stone belt', 'trim', [(0, height), (width, height), (width, height + .24),
                                   (0, height + .24)], tower, 24, True)
for y in (2, 6, 10):
    box(S, 'tower slit', 'wood', (.19, .86, .43), (-16 + 2.45 - y * .068, y, 6), .04)
lathe(S, 'lantern lens', 'lamp', [(0, 14.65), (1.39, 14.65), (1.39, 16.85), (0, 16.85)], tower, 16, True)
for i in range(12):
    a = i * math.tau / 12
    box(S, 'lantern frame', 'wood', (.13, 2.28, .13), (-16 + 1.42 * math.cos(a), 15.34, 6 + 1.42 * math.sin(a)), .02)
lathe(S, 'copper cupola', 'roof', [(0, 17), (1.94, 17), (1.52, 17.45),
                                 (.35, 18.55), (.11, 19.05), (0, 19.1)], tower, 24, True)
for part in geo.objects[first_tower_part:]:
    matrix = part.matrix_world.copy()
    matrix[0][3] -= 18
    matrix[2] *= .77
    part.matrix_world = matrix
geo.empty('Beacon', (-34, 15.34 * .77, 6))
export('cloudLighthouse')

# Convert any design layers already delivered, leaving the original PNGs intact.
source = (sys.argv[sys.argv.index('--') + 1] if '--' in sys.argv
          else os.path.join(geo.ROOT, 'assets/textures/cloud-sea'))
layers = ('sky-night', 'far-peaks-day', 'islands-day', 'cloud-sea-day')
materials = ('rock-cliff', 'rock-moss', 'stone-viaduct', 'facade')
puffs = tuple(f'cloud-puff-{i}' for i in range(1, 7))
for key in (*layers, *materials, *puffs):
    path = os.path.join(source, key + '.png')
    if not os.path.isfile(path):
        continue
    img = bpy.data.images.load(path)
    w, h = img.size
    crop = []
    if key in layers and key != 'sky-night':
        pixels = np.empty(w * h * 4, dtype=np.float32)
        img.pixels.foreach_get(pixels)
        rows = np.flatnonzero(pixels.reshape(h, w, 4)[:, :, 3].max(axis=1) > .02)
        assert len(rows), f'{path} has no visible pixels'
        start, end = max(0, rows[0] - 2), min(h, rows[-1] + 3)
        # Blender's pixel rows start at the bottom, cwebp's crop starts at the top.
        crop = ['-crop', '0', str(h - end), str(w), str(end - start)]
    cwebp = shutil.which('cwebp')
    name = 'cloud-sea-day' if key == 'cloud-sea-day' else 'cloud-sea-' + key
    out = os.path.join(geo.ROOT, 'src/scene/tex', name + '.webp')
    width = 3072 if key == 'sky-night' else 2048 if key in layers else 768 if key in materials else 384
    subprocess.run([cwebp, '-quiet', '-q', '79', '-alpha_q', '85', '-m', '6', *crop,
                    '-resize', str(min(w, width)), '0', path, '-o', out], check=True)

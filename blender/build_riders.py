# -*- coding: utf-8 -*-
"""앉은 승객 한 쌍(여자 rider-0, 남자 rider-1)을 MakeHuman의 CC0 자료로 만들어 src/scene/riders-mh.glb에 둔다. Blender 없이 돈다.

준비 (저장소 밖에 둔다. 패키지도 별도의 가상 환경에 설치한다):
  pip install numpy scipy scikit-image fast-simplification DracoPy
  자료 폴더/mpfb2/  github.com/makehumancommunity/mpfb2의 src/mpfb/data 가운데 3dobjs, targets, rigs
  자료 폴더/a/<이름>/  static.makehumancommunity.org 의 asset pack에서 꺼낸 bvh·obj·mhclo
    poses01: callharvey3d_sittingdefault / hair01: toigo_curled_under_bob / skirts01: toigo_long_full_skirt
    shirts01: toigo_fisherman_sweater / makehuman_system_assets: male_elegantsuit01, short02, shoes02
실행: python -I blender/build_riders.py <자료 폴더>
자료는 모두 CC0 1.0이고 (mpfb2의 LICENSE.md C절, 각 pack 페이지), 결과물에도 제한이 없다 (같은 문서 D절).

MakeHuman 좌표: 1 = 0.1m, 위 +y, 얼굴 +z. 장면 좌표: m, 위 +y, 얼굴 -z.
"""
import glob
import gzip
import json
import os
import struct
import sys

import DracoPy
import fast_simplification
import numpy as np
from scipy import ndimage as nd
from scipy.spatial import Delaunay
from skimage.measure import marching_cubes

DATA = sys.argv[1]
OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'src/scene/riders-mh.glb')
MH = os.path.join(DATA, 'mpfb2/src/mpfb/data')
read = lambda p: open(p, encoding='utf-8', errors='replace').read()


def load_obj(path):
    """(정점, 면, 면의 그룹)"""
    v, f, g, group = [], [], [], ''
    for line in read(path).splitlines():
        p = line.split()
        if not p:
            continue
        if p[0] == 'v':
            v.append([float(x) for x in p[1:4]])
        elif p[0] == 'g':
            group = p[1]
        elif p[0] == 'f':
            f.append([int(x.split('/')[0]) - 1 for x in p[1:]])
            g.append(group)
    return np.array(v), f, g


BASE, FACES, GROUPS = load_obj(os.path.join(MH, '3dobjs/base.obj'))
MESHES = {}


def triangles(faces):
    return np.array([[f[0], f[i], f[i + 1]] for f in faces for i in range(1, len(f) - 1)])


BODY = triangles([f for f, g in zip(FACES, GROUPS) if g == 'body'])
JOINTS = {}
for f, g in zip(FACES, GROUPS):
    if g.startswith('joint-'):
        JOINTS.setdefault(g, set()).update(f)


def target(name, amount, v):
    for line in gzip.open(os.path.join(MH, 'targets', name + '.target.gz'), 'rt', encoding='utf-8', errors='replace'):
        p = line.split()
        if len(p) == 4 and not p[0].startswith('#'):
            v[int(p[0])] += amount * np.array([float(x) for x in p[1:]])


RIG = json.loads(read(os.path.join(MH, 'rigs/standard/rig.default.json')))
RIG = RIG.get('bones', RIG)
WEIGHTS = json.loads(read(os.path.join(MH, 'rigs/standard/weights.default.json')))['weights']
NAMES = list(RIG)
INDEX = {n: i for i, n in enumerate(NAMES)}
W = np.zeros((len(BASE), len(NAMES)), np.float32)
for bone, pairs in WEIGHTS.items():
    if bone in INDEX:
        for i, w in pairs:
            W[int(i), INDEX[bone]] += w
W /= np.maximum(W.sum(1, keepdims=True), 1e-6)


def read_bvh(path):
    """뼈마다 회전 행렬 (Blender 좌표: 위 z). 이 자세는 뼈의 쉬는 축이 모두 세계 축이라 뼈 길이와 상관없이 옮겨 쓸 수 있다."""
    text = read(path)
    names = [l.split()[1] for l in text.splitlines() if l.split()[:1] in (['ROOT'], ['JOINT'])]
    values = np.array([float(x) for x in text[text.index('MOTION'):].splitlines()[3].split()]).reshape(len(names), 6)
    out = {}
    for n, (_, _, _, x, y, z) in zip(names, values):
        out[n] = rot(0, x) @ rot(1, y) @ rot(2, z)
    return out


def rot(axis, degrees):
    c, s = np.cos(np.radians(degrees)), np.sin(np.radians(degrees))
    m = np.eye(3)
    a, b = [(1, 2), (2, 0), (0, 1)][axis]
    m[a, a] = m[b, b] = c
    m[a, b], m[b, a] = -s, s
    return m


C = np.array([[1, 0, 0], [0, 0, 1], [0, -1, 0]], float)  # Blender(x, y, z) → MakeHuman(x, z, -y)


def joint(bone, v):
    h = RIG[bone]['head']
    if h['strategy'] == 'CUBE':
        return v[list(JOINTS[h['cube_name']])].mean(0)
    if h['strategy'] == 'MEAN':
        return v[h['vertex_indices']].mean(0)
    return v[h['vertex_index']]


def pose_matrices(v, pose, extra):
    """extra: 뼈 → 세계 축(MakeHuman 좌표) 추가 회전"""
    done = {}

    def solve(n):
        if n in done:
            return done[n]
        p = RIG[n].get('parent')
        R = C @ pose.get(n, np.eye(3)) @ C.T
        head = joint(n, v)
        if p and p in RIG:
            GR, Gt = solve(p)
            R_world = extra.get(n, np.eye(3)) @ (GR @ R)
            t = GR @ head + Gt
        else:
            R_world, t = extra.get(n, np.eye(3)) @ R, head
        done[n] = (R_world, t - R_world @ head)
        return done[n]
    return [solve(n) for n in NAMES]


def skin(points, weights, mats):
    out = np.zeros_like(points)
    for i, (R, t) in enumerate(mats):
        w = weights[:, i]
        hit = w > 1e-5
        if hit.any():
            out[hit] += w[hit, None] * (points[hit] @ R.T + t)
    return out


def wear(name, v):
    """mhclo: 옷의 정점마다 몸의 정점 셋과 무게, 그리고 떨어진 거리. (정점, 무게, 삼각형)"""
    folder = os.path.join(DATA, 'a', name)
    if name not in MESHES:
        MESHES[name] = load_obj(glob.glob(os.path.join(folder, '*.obj'))[0])
    scale, rows, on = np.ones(3), [], False
    for line in read(glob.glob(os.path.join(folder, '*.mhclo'))[0]).splitlines():
        p = line.split()
        if not p or p[0].startswith('#'):
            continue
        if p[0] in ('x_scale', 'y_scale', 'z_scale'):
            a = 'xyz'.index(p[0][0])
            scale[a] = abs(v[int(p[1]), a] - v[int(p[2]), a]) / float(p[3])
        elif p[0] == 'verts':
            on = True
        elif on:
            try:
                rows.append([float(x) for x in p])
            except ValueError:
                on = not rows or not p[0].startswith('delete')  # 'verts' 뒤에 다른 설정이 끼어드는 파일이 있다
    idx, w, off = np.zeros((len(rows), 3), int), np.zeros((len(rows), 3)), np.zeros((len(rows), 3))
    for i, r in enumerate(rows):
        if len(r) == 1:
            idx[i], w[i] = int(r[0]), (1, 0, 0)
        else:
            idx[i], w[i], off[i] = [int(x) for x in r[:3]], r[3:6], r[6:9] if len(r) >= 9 else 0
    points = (v[idx] * w[..., None]).sum(1) + off * scale
    _, faces, _ = MESHES[name]
    skinning = np.clip((W[idx] * w[..., None]).sum(1), 0, None)
    skinning /= np.maximum(skinning.sum(1, keepdims=True), 1e-6)
    return points, skinning, triangles(faces)


# ---- 복셀로 합치기 ----
H = 0.0035
SEAT = 0.45  # 방석 윗면
LOW = np.array([-0.27, -0.12, -0.62])
SIZE = np.ceil((np.array([0.27, 1.50, 0.30]) - LOW) / H).astype(int)


def shell(points, tris):
    """삼각형 표면이 지나는 칸"""
    grid = np.zeros(SIZE, bool)
    a, b, c = points[tris[:, 0]], points[tris[:, 1]], points[tris[:, 2]]
    long = np.maximum.reduce([np.linalg.norm(b - a, axis=1), np.linalg.norm(c - a, axis=1), np.linalg.norm(c - b, axis=1)])
    steps = np.ceil(long / (H * 0.6)).astype(int) + 1
    for n in np.unique(steps):
        hit = steps == n
        i, j = np.meshgrid(np.arange(n + 1), np.arange(n + 1), indexing='ij')
        keep = (i + j) <= n
        u, w = (i[keep] / n)[:, None, None], (j[keep] / n)[:, None, None]
        p = a[hit][None] * (1 - u - w) + b[hit][None] * u + c[hit][None] * w
        k = np.floor((p.reshape(-1, 3) - LOW) / H).astype(int)
        k = k[((k >= 0) & (k < SIZE)).all(1)]
        grid[k[:, 0], k[:, 1], k[:, 2]] = True
    return grid


def close(grid, r):
    """거리로 부풀렸다가 같은 만큼 줄인다 (큰 반지름도 빠르다)"""
    grown = nd.distance_transform_edt(~grid) <= r
    return nd.distance_transform_edt(grown) > r


def slices(grid, axis):
    out = grid.copy()
    for k in range(grid.shape[axis]):
        s = [slice(None)] * 3
        s[axis] = k
        out[tuple(s)] = nd.binary_fill_holes(grid[tuple(s)])
    return out


def crown(p, depth=0.085):
    """정수리는 볼록하다: 가르마 자리가 비어 납작해지지 않게 볼록 껍질로 채운다"""
    top = p[p[:, 1] > p[:, 1].max() - depth]
    grid = np.zeros(SIZE, bool)
    a, b = np.floor((top.min(0) - LOW) / H).astype(int), np.ceil((top.max(0) - LOW) / H).astype(int) + 1
    at = np.stack(np.meshgrid(*[np.arange(x, y) for x, y in zip(a, b)], indexing='ij'), -1)
    grid[a[0]:b[0], a[1]:b[1], a[2]:b[2]] = Delaunay(top).find_simplex((at + 0.5) * H + LOW) >= 0
    return grid


def build(look):
    v = BASE.copy()
    for name, amount in look['targets']:
        target(name, amount, v)
    pose = read_bvh(glob.glob(os.path.join(DATA, 'a', look['pose'], '*.bvh'))[0])
    mats = pose_matrices(v, pose, look.get('turn', {}))
    parts = {'body': (skin(v, W, mats), BODY)}
    for name in look['wear']:
        p, w, t = wear(name, v)
        q = skin(p, w, mats)
        if name in look.get('hair', ()):
            q[:, 2] -= look.get('hairback', 0)
            # 끝으로 갈수록 조금 풍성하게 (단발이 머리에 붙은 두건처럼 보이지 않게)
            low, high = q[:, 1].min(), q[:, 1].max()
            mid, wide = q.mean(0), 1 + look.get('flare', 0) * np.clip((high - q[:, 1]) / (high - low), 0, 1) ** 1.5
            q[:, 0] = mid[0] + (q[:, 0] - mid[0]) * wide
        parts[name] = (q, t)
    # 장면 좌표로: 0.1m → m, 얼굴을 -z로 (y축 반 바퀴). 크기를 맞추고 방석과 바닥에 앉힌다
    k = look['scale'] * 0.1
    body = parts['body'][0]
    hip = (joint_posed('upperleg01.L', v, mats) + joint_posed('upperleg01.R', v, mats)) / 2
    place = lambda q: (q - hip) * np.array([-k, k, -k]) + np.array([0, look['hip'], look['back']])
    parts = {n: (fit(place(q), look), t) for n, (q, t) in parts.items()}
    for name in look.get('full', ()):  # 무릎 위의 치마가 배 앞에서 솟지 않게 눕힌다
        q = parts[name][0]
        lap = q[:, 2] < -0.06
        q[lap, 1] = ease(q[lap, 1], look['lap'] - 0.03, look['lap'])
    solid = nd.binary_fill_holes(close(shell(*parts['body']), 2))
    for name in look['wear']:
        s = nd.binary_dilation(shell(*parts[name]))
        if name in look.get('full', ()):           # 치마: 안을 채운다
            s = slices(close(s, 4), 1)
            hem = np.arange(SIZE[1]) * H + LOW[1] < 0.22  # 밑단은 다듬지 않는다 (얇아서 해진 것처럼 된다)
            s = np.where(hem[None, :, None], s, nd.gaussian_filter(s.astype(np.float32), 2.2) > 0.5)
        elif name in look.get('hair', ()):         # 머리: 겹친 판 사이를 메운다
            s = slices(close(s | (solid & nd.binary_dilation(s, iterations=12)), 3), 1)
            s |= crown(parts[name][0][np.unique(parts[name][1])])
        solid |= s
    return parts, solid


def ease(x, start, end):
    """start까지는 그대로, 그 너머는 end에 닿지 않게 부드럽게 눌러 담는다"""
    room = end - start
    return np.where(x > start, start + room * np.tanh((x - start) / room), x)


def fit(p, look):
    p = p.copy()
    p[:, 1] = np.where(p[:, 1] < SEAT, SEAT - (SEAT - p[:, 1]) * look.get('legs', 1), p[:, 1])
    p[:, 1] = np.where(p[:, 1] > SEAT, SEAT + (p[:, 1] - SEAT) * look.get('torso', 1), p[:, 1])
    # 폭은 어깨 아래에서만 줄인다 (머리까지 줄이면 얼굴이 납작해진다)
    low = np.clip((look['neck'] - p[:, 1]) / 0.08, 0, 1)
    p[:, 0] *= 1 - (1 - look.get('narrow', 1)) * low
    p[:, 0] = np.sign(p[:, 0]) * ease(np.abs(p[:, 0]), 0.165, 0.2)  # 옆자리
    p[:, 2] = ease(p[:, 2], 0.09, 0.142)                              # 등받이
    p[:, 2] = -ease(-p[:, 2], 0.42, 0.518)                            # 맞은편 사람의 발
    over = p[:, 2] < -0.36                                            # 탁자 밑
    p[over, 1] = ease(p[over, 1], 0.6, 0.655)
    return p


def joint_posed(bone, v, mats):
    R, t = mats[INDEX[bone]]
    return R @ joint(bone, v) + t


def mesh(solid, look):
    solid = nd.binary_fill_holes(close(solid, look.get('close', 2)))
    # 방석에 눌린 엉덩이와 바닥: 아래는 잘라 낸다
    y = np.arange(SIZE[1]) * H + LOW[1]
    z = np.arange(SIZE[2]) * H + LOW[2]
    solid[np.ix_(np.ones(SIZE[0], bool), y < SEAT - 0.012, z > -0.25)] = False
    solid[:, y < 0.002] = False
    label, n = nd.label(solid)
    solid = label == 1 + np.argmax(nd.sum(solid, label, range(1, n + 1)))
    # 부호 있는 거리로 바꿔 부드럽게 한다 (칸의 계단이 남지 않게)
    far = nd.distance_transform_edt(solid) - nd.distance_transform_edt(~solid)
    far = nd.gaussian_filter(np.clip(far, -6, 6), look.get('soft', 1.6))
    far = np.pad(far, 2, constant_values=-6)
    p, f, _, _ = marching_cubes(far, 0.0)
    p = (p - 2 + 0.5) * H + LOW
    q, t = fast_simplification.simplify(p.astype(np.float32), f.astype(np.int32), target_count=look.get('tris', 7600), agg=3)
    vol = np.einsum('ij,ij->i', q[t[:, 0]], np.cross(q[t[:, 1]], q[t[:, 2]])).sum() / 6
    # 법선은 줄이기 전의 거리장에서 얻는다 (면을 줄여도 테두리 선이 매끈하다)
    at = ((q - LOW) / H - 0.5 + 2).T
    n = -np.stack([nd.map_coordinates(g, at, order=1) for g in np.gradient(nd.gaussian_filter(far, 1.0))], 1)
    n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)
    return q, (t if vol > 0 else t[:, ::-1]), abs(vol), n


LOOKS = {
    'rider-0': {
        'targets': [
            ('macrodetails/universal-female-young-averagemuscle-averageweight', 1),
            ('macrodetails/asian-female-young', 0.5),
            ('macrodetails/caucasian-female-young', 0.5),
            ('macrodetails/proportions/female-young-averagemuscle-averageweight-idealproportions', 0.4),
        ],
        'pose': 'callharvey3d_sittingdefault',
        'wear': ['toigo_long_full_skirt', 'toigo_fisherman_sweater', 'toigo_curled_under_bob', 'shoes02'],
        'full': ['toigo_long_full_skirt'],
        'hair': ['toigo_curled_under_bob'],
        'scale': 1.05,
        'hip': 0.53,
        'back': 0.0,
        'narrow': 0.88,
        'turn': {'upperleg01.L': (0, -7, 0), 'upperleg01.R': (0, 7, 0), 'upperarm01.L': (0, 0, -6), 'upperarm01.R': (0, 0, 6), 'head': (4, 7, -2)},  # 뼈 → 세계 축 (x, y, z) 추가 회전
        'torso': 1.045,
        'legs': 0.99,
        'neck': 1.1,
        'hairback': 0.12,
        'flare': 0.2,
        'lap': 0.635,
        'soft': 2.0,
    },
    'rider-1': {
        'targets': [
            ('macrodetails/universal-male-young-averagemuscle-averageweight', 1),
            ('macrodetails/asian-male-young', 0.5),
            ('macrodetails/caucasian-male-young', 0.5),
            ('macrodetails/proportions/male-young-averagemuscle-averageweight-idealproportions', 0.4),
        ],
        'pose': 'callharvey3d_sittingdefault',
        'wear': ['male_elegantsuit01', 'short02', 'shoes02'],
        'hair': ['short02'],
        'scale': 1.03,
        'hip': 0.535,
        'back': 0.0,
        'narrow': 0.83,
        'turn': {'upperleg01.L': (0, -2, 0), 'upperleg01.R': (0, 2, 0), 'upperarm01.L': (0, 0, -5), 'upperarm01.R': (0, 0, 5), 'head': (0, -5, 2)},  # 뼈 → 세계 축 (x, y, z) 추가 회전
        'torso': 1.05,
        'legs': 0.89,
        'neck': 1.15,
    },
}


def check(name, p, t):
    """객실 치수 (src/scene/rider.test.ts와 같다)"""
    assert p[:, 1].min() > -0.002 and np.abs(p[:, 0]).max() < 0.21 and p[:, 2].max() < 0.155 and p[:, 2].min() > -0.53, name
    assert p[p[:, 2] < -0.38, 1].max() < 0.67 and 1.3 < p[:, 1].max() < 1.42, name
    edges = np.sort(np.concatenate([t[:, [0, 1]], t[:, [1, 2]], t[:, [2, 0]]]), 1)
    used = np.unique(edges, axis=0, return_counts=True)[1]
    print(name, '면 하나뿐인 모서리', (used == 1).sum(), '면이 셋 이상인 모서리', (used > 2).sum())
    assert (used >= 2).all(), name + ': 닫힌 메시가 아니다'


meshes = {}
for key, look in LOOKS.items():
    look['turn'] = {b: rot(1, a[1]) @ rot(0, a[0]) @ rot(2, a[2]) for b, a in look['turn'].items()}
    _, solid = build(look)
    p, t, vol, n = mesh(solid, look)
    check(key, p, t)
    meshes[key] = p.astype(np.float32), t.astype(np.uint32), n.astype(np.float32)
    print(key, 'tris', len(t), 'top', p[:, 1].max().round(3), 'vol', round(float(vol), 4))

doc = {'asset': {'version': '2.0', 'generator': 'starlight-train riders'}, 'extensionsUsed': ['KHR_draco_mesh_compression'],
       'extensionsRequired': ['KHR_draco_mesh_compression'], 'scene': 0, 'scenes': [{'nodes': [0, 1]}], 'nodes': [], 'meshes': [],
       'materials': [{'name': 'rider'}], 'accessors': [], 'bufferViews': [], 'buffers': []}
body = b''
for i, name in enumerate(('rider-0', 'rider-1')):
    p, t, n = meshes[name]
    data = DracoPy.encode(p, faces=t, normals=n.astype(np.float64), quantization_bits=14, compression_level=10)
    back = DracoPy.decode(data)
    ids = {a['attribute_type']: a['unique_id'] for a in back.attributes}
    print(name, 'faces', len(t), '->', len(back.faces), 'points', len(p), '->', len(back.points))
    assert ids.keys() >= {0, 1} and len(back.faces) > 0.98 * len(t)
    a = len(doc['accessors'])
    count = len(back.points)
    doc['accessors'] += [{'componentType': 5126, 'count': count, 'type': 'VEC3', 'min': p.min(0).tolist(), 'max': p.max(0).tolist()},
                         {'componentType': 5126, 'count': count, 'type': 'VEC3'}, {'componentType': 5125, 'count': int(np.size(back.faces)), 'type': 'SCALAR'}]
    doc['bufferViews'].append({'buffer': 0, 'byteOffset': len(body), 'byteLength': len(data)})
    doc['meshes'].append({'name': name, 'primitives': [{'attributes': {'POSITION': a, 'NORMAL': a + 1}, 'indices': a + 2, 'material': 0,
                          'extensions': {'KHR_draco_mesh_compression': {'bufferView': i, 'attributes': {'POSITION': ids[0], 'NORMAL': ids[1]}}}}]})
    doc['nodes'].append({'name': name, 'mesh': i})
    body += data + b'\0' * (-len(data) % 4)
doc['buffers'].append({'byteLength': len(body)})
head = json.dumps(doc, separators=(',', ':')).encode()
head += b' ' * (-len(head) % 4)
blob = struct.pack('<III', 0x46546C67, 2, 28 + len(head) + len(body)) + struct.pack('<II', len(head), 0x4E4F534A) + head + struct.pack('<II', len(body), 0x004E4942) + body
open(OUT, 'wb').write(blob)
print(OUT, len(blob), 'bytes')

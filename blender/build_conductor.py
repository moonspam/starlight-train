# -*- coding: utf-8 -*-
"""고양이 차장: DreamNoms의 Somali Cat Animated ver 1.2 (CC BY 4.0)를 턱시도로 고쳐 src/scene/conductor-somali.glb에 둔다. Blender 없이 돈다.

원본: https://sketchfab.com/3d-models/somali-cat-animated-ver-12-e185c3fd92b64c32b4515a32b29252fc
받은 곳: 공개 데이터셋 Objaverse (huggingface.co/datasets/allenai/objaverse)의 glbs/000-116/e185c3fd92b64c32b4515a32b29252fc.glb
        sha256 52f3b3260d2610ba82e2b7fe0fd4a9e610a5a387f1b2d4c7c2419719ad3bd408. 파일 안에 만든이, 라이선스, 원본 주소가 적혀 있다.
준비 (저장소 밖에 둔다): pip install numpy scipy DracoPy
실행: python -I blender/build_conductor.py <받은 glb>

고친 것: 바닥 판과 눈의 유리막, 털 무늬 그림을 빼고 (몸은 conductor.ts가 별빛으로 칠한다), 눈은 그리지 않고 (눈알을 몸과 같은 재질로 묶어 눈구멍만 메운다),
길고 굵은 꼬리를 짧은 방울 꼬리로 새로 만들고, 모자와 별 배지를 더하고, 뛰어오르기·내려오기(hop_up, hop_down)와 도장(stamp_sit, stamp_stand), 앞발 핥기(groom) 동작을 더했다.
걷기·앉기·앉아 있기·서 있기의 몸은 원본이다 (꼬리는 서 있을 때 세우고 앉으면 등에 붙인다. 일어서기는 앉기를 거꾸로 쓴다. 원본의 일어서기도 그렇다).
"""
import hashlib
import json
import os
import struct
import sys

import DracoPy
import numpy as np
from scipy.interpolate import CubicHermiteSpline, PchipInterpolator
from scipy.spatial.transform import Rotation as R, Slerp

SRC = sys.argv[1]
OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'src/scene/conductor-somali.glb')
SCALE = 0.15      # 원본 1 → 0.15m (앉은키 0.52m. 더 크면 방석에 앞발이 다 올라오지 않는다)
GROUND = -1.762   # 원본의 바닥
FPS = 24

data = open(SRC, 'rb').read()
assert hashlib.sha256(data).hexdigest() == '52f3b3260d2610ba82e2b7fe0fd4a9e610a5a387f1b2d4c7c2419719ad3bd408', '다른 파일이다'
size = struct.unpack('<I', data[12:16])[0]
src, body = json.loads(data[20:20 + size]), np.frombuffer(data, np.uint8)[28 + size:]
NODES = src['nodes']
JOINTS = src['skins'][0]['joints']
NAME = {n['name'].rsplit('_', 1)[0]: i for i, n in enumerate(NODES)}
PARENT = {c: i for i, n in enumerate(NODES) for c in n.get('children', [])}


def acc(i):
    a = src['accessors'][i]
    v = src['bufferViews'][a['bufferView']]
    dt, k = np.dtype({5121: 'u1', 5123: '<u2', 5125: '<u4', 5126: '<f4'}[a['componentType']]), {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}[a['type']]
    row = dt.itemsize * k
    at = v.get('byteOffset', 0) + a.get('byteOffset', 0) + np.arange(a['count'])[:, None] * v.get('byteStride', row) + np.arange(row)
    out = np.ascontiguousarray(body[at]).view(dt).reshape(a['count'], k)
    return out[:, 0] if k == 1 else out


# ---------- 뼈대와 자세 ----------
def rest(i):
    n = NODES[i]
    if 'matrix' in n:
        m = np.array(n['matrix']).reshape(4, 4).T
        return m[:3, 3].copy(), R.from_matrix(m[:3, :3]).as_quat()
    return np.array(n.get('translation', [0, 0, 0]), float), np.array(n.get('rotation', [0, 0, 0, 1]), float)


CLIPS = {}
for a in src['animations']:
    CLIPS[a['name']] = {(c['target']['node'], c['target']['path']): (acc(a['samplers'][c['sampler']]['input']), acc(a['samplers'][c['sampler']]['output']))
                        for c in a['channels'] if c['target']['path'] != 'scale'}


def sample(clip, t):
    """클립의 한 순간: 뼈마다 (위치, 회전)"""
    pose = {}
    for i in JOINTS:
        p, q = rest(i)
        for path in ('translation', 'rotation'):
            if (i, path) not in CLIPS[clip]:
                continue
            T, V = CLIPS[clip][(i, path)]
            at = float(np.clip(t, T[0], T[-1]))
            if path == 'translation':
                p = V[0] if len(T) == 1 else np.array([np.interp(at, T, V[:, k]) for k in range(3)])
            else:
                q = V[0] if len(T) == 1 else Slerp(T, R.from_quat(V))([at]).as_quat()[0]
        pose[i] = (np.array(p, float), np.array(q, float))
    return pose


def mix(a, b, k):
    return {i: (a[i][0] * (1 - k) + b[i][0] * k, Slerp([0, 1], R.from_quat([a[i][1], b[i][1]]))([k]).as_quat()[0]) for i in JOINTS}


def world(pose):
    """뼈마다 세계 좌표의 (위치, 회전). 뼈대 위쪽의 노드들은 서로 지워져 단위 행렬이다."""
    out = {}
    for i in JOINTS:  # 부모가 먼저 오는 순서다
        p, q = pose[i]
        if PARENT[i] in out:
            P, Q = out[PARENT[i]]
            out[i] = (P + Q.apply(p), Q * R.from_quat(q))
        else:
            out[i] = (p, R.from_quat(q))
    return out


def turn(pose, bone, rot):
    """세계 축 기준으로 그 뼈를 (자식들과 함께) 돌린다."""
    i = NAME[bone]
    W = world(pose)
    Q = W[PARENT[i]][1] if PARENT[i] in W else R.identity()
    pose[i] = (pose[i][0], (Q.inv() * rot * W[i][1]).as_quat())


LIMBS = {'Paw.L': ['UpperArm.L', 'Arm.L'], 'Paw.R': ['UpperArm.R', 'Arm.R'], 'Foot.L': ['Hip.L', 'Thigh.L', 'Heel.L'], 'Foot.R': ['Hip.R', 'Thigh.R', 'Heel.R']}


def reach(pose, limb, target, tilt=0.0, floor=-1e9):
    """발을 target으로 옮기고 다리를 따라 굽힌다 (FABRIK). tilt는 발을 x축으로 숙이는 각. 무릎과 뒤꿈치는 floor 아래로 내려가지 않는다."""
    W = world(pose)
    chain = LIMBS[limb]
    at = np.array([W[NAME[b]][0] for b in chain] + [W[NAME[limb]][0]])
    # 다리 끝(뼈의 길이 방향 끝)은 정지 자세의 발 자리에서 잰 길이다
    lengths = [np.linalg.norm(at[k + 1] - at[k]) for k in range(len(chain) - 1)] + [1.027 if limb.startswith('Paw') else 0.426]
    tip = W[NAME[chain[-1]]][0] + W[NAME[chain[-1]]][1].apply([0, lengths[-1], 0])
    at[-1] = tip
    want = np.array(target, float)
    far = np.linalg.norm(want - at[0])
    if far > sum(lengths) * 0.985:  # 닿지 않으면 닿는 데까지
        want = at[0] + (want - at[0]) * sum(lengths) * 0.985 / far
    goal = at.copy()
    for _ in range(60):
        goal[-1] = want
        for k in range(len(chain) - 1, -1, -1):
            d = goal[k] - goal[k + 1]
            goal[k] = goal[k + 1] + d / np.linalg.norm(d) * lengths[k]
            if k:
                goal[k][1] = max(goal[k][1], floor)
        goal[0] = at[0]
        for k in range(len(chain)):
            d = goal[k + 1] - goal[k]
            goal[k + 1] = goal[k] + d / np.linalg.norm(d) * lengths[k]
    for k, bone in enumerate(chain):
        W = world(pose)
        a, b = W[NAME[bone]][1].apply([0, 1, 0]), goal[k + 1] - goal[k]
        if k < len(chain) - 1:
            a = W[NAME[chain[k + 1]]][0] - W[NAME[bone]][0]
        a, b = a / np.linalg.norm(a), b / np.linalg.norm(b)
        axis, dot = np.cross(a, b), np.clip(a @ b, -1, 1)
        if np.linalg.norm(axis) > 1e-9:
            turn(pose, bone, R.from_rotvec(axis / np.linalg.norm(axis) * np.arccos(dot)))
    paw = NAME[limb]
    pose[paw] = (goal[-1].copy(), (R.from_rotvec([tilt, 0, 0]) * R.from_quat(pose[paw][1])).as_quat())


def ease(x, a, b):
    k = np.clip((x - a) / (b - a), 0, 1)
    return k * k * (3 - 2 * k)


def bump(x, *at):
    """올라갔다(at0→at1) 머물고(→at2) 내려온다(→at3)"""
    return ease(x, at[0], at[1]) * (1 - ease(x, at[2], at[3]))


IDLE = sample('Idle', 0)
PAWS = {limb: world(IDLE)[NAME[limb]][0] for limb in LIMBS}
CENTER = np.array([0, 0.3, 0.1])


TAIL = NAME['TailBase']
TAIL_LEN = 0.6  # 방울 꼬리의 길이 (원본 단위, 0.09m)
# 꼬리의 방향: 곧추선 데서 머리 쪽으로 숙인 각. 서 있을 때는 뒤로 조금 젖히고, 앉으면 등에 붙인다 (뒤로 두면 등받이에 닿는다)
TAIL_UP, TAIL_TUCKED = np.radians(-20), np.radians(50)


def swing(a, b):
    """방향 a를 b로 (큰 원을 따라) 돌리는 회전"""
    axis = np.cross(a, b)
    n = np.linalg.norm(axis)
    return R.from_rotvec(axis / n * np.arctan2(n, np.dot(a, b))) if n > 1e-9 else R.identity()


def carry(pose, up=1.0, sway=0.0):
    """방울 꼬리를 든다. up 1은 서 있을 때, 0은 앉아서 등에 붙인 것. sway는 좌우로 흔든 각. 몸이 어떻게 기울든 꼬리는 이 방향을 지킨다."""
    lean = TAIL_TUCKED + (TAIL_UP - TAIL_TUCKED) * up
    W = world(pose)
    aim = R.from_rotvec([0, 0, sway]) * swing(W[TAIL][1].apply([0, 1, 0]), np.array([0, np.cos(lean), -np.sin(lean)]))
    pose[TAIL] = (pose[TAIL][0], (W[PARENT[TAIL]][1].inv() * aim * W[TAIL][1]).as_quat())
    return pose


FAR, HIGH, G = 0.922, 0.45, 8.0  # 바닥에서 방석까지의 거리와 높이(m), 떨어지는 빠르기. conductor.ts의 planVisit·poseAt과 같다


def curve(*keys):
    """(때, 값, 빠르기)를 지나는 매끈한 곡선"""
    return CubicHermiteSpline(*np.array(keys, float).T)


def spring(t, at, speed, w):
    """닿는 순간의 자리와 빠르기에서 제자리로 잦아든다 (무게를 받아 눌렸다 돌아온다)"""
    return (at + (speed + w * at) * t) * np.exp(-w * t)


class Hop:
    """한 번의 도약. 때(초): lift까지 발을 딛고 몸을 밀고, touch에 앞발이 닿는다. 그 사이에만 poseAt이 자리를 옮긴다 (앞으로는 고르게, 위아래는 던진 물체처럼).
    f·y는 제자리에서 몸이 앞·위로 나간 만큼(m), pitch는 앞을 든 각. 발은 딛는 동안 제자리에 붙어 있다."""

    def __init__(self, rise, lift, touch, f, y, pitch, look, spine, tail, held, w):
        self.rise, self.lift, self.touch, self.held, self.w = rise, lift, touch, held, w
        T = touch - lift
        self.vf, self.v0 = FAR / T, (rise + G * T * T / 2) / T
        self.v1 = self.v0 - G * T
        self.f, self.y = curve(*f[:-1], (lift, f[-1][0], self.vf)), curve(*y[:-1], (lift, y[-1][0], self.v0))
        self.f0, self.f1, self.y0, self.y1 = f[-1][0], f[-1][1], y[-1][0], y[-1][1]
        self.pitch, self.look, self.spine, self.tail = (PchipInterpolator(*np.array(k, float).T) for k in (pitch, look, spine, tail))

    def offset(self, t):
        if t < self.lift:
            return float(self.f(t)), float(self.y(t))
        if t < self.touch:
            k = ease(t, self.lift, self.touch)
            return self.f0 + (self.f1 - self.f0) * k, self.y0 + (self.y1 - self.y0) * k
        return spring(t - self.touch, self.f1, self.vf, self.w[0]), spring(t - self.touch, self.y1, self.v1, self.w[1])

    def root(self, t):
        """poseAt이 옮기는 자리 (앞, 위)"""
        u = float(np.clip((t - self.lift) / (self.touch - self.lift), 0, 1))
        return FAR * u, self.rise * u + G / 2 * (self.touch - self.lift) ** 2 * u * (1 - u)

    def __call__(self, t):
        pose = {i: (p.copy(), q.copy()) for i, (p, q) in IDLE.items()}
        f, y = self.offset(t)
        pitch = R.from_rotvec([float(self.pitch(t)), 0, 0])  # +x로 돌면 앞(-z)이 들린다
        shift = np.array([0, y, -f]) / SCALE
        root = NAME['SpineRoot']
        W = world(pose)
        parent = W[PARENT[root]]
        moved = CENTER + pitch.apply(W[root][0] - CENTER) + shift
        pose[root] = (parent[1].inv().apply(moved - parent[0]), (parent[1].inv() * pitch * W[root][1]).as_quat())
        bend = float(self.spine(t))  # 등을 굽히면(+) 어깨와 엉덩이가 안으로 모인다
        turn(pose, 'UpperSpine', R.from_rotvec([-0.5 * bend, 0, 0]))
        turn(pose, 'LowerSpine', R.from_rotvec([bend, 0, 0]))
        turn(pose, 'Neck', R.from_rotvec([float(self.look(t)) - 0.6 * float(self.pitch(t)) + 0.5 * bend, 0, 0]))
        turn(carry(pose), 'TailBase', R.from_rotvec([float(self.tail(t)), 0, 0]))
        for limb, home in PAWS.items():
            front = limb.startswith('Paw')
            off, on, keys, tilts = self.held[front]
            lag = 0.025 if limb.endswith('L') else 0  # 두 발이 아주 조금 어긋나게
            air = ease(t, off, off + 0.12) * (1 - ease(t - lag, on - 0.14, on))
            at, way = (PchipInterpolator(keys[0], keys[1])(np.clip(t, keys[0][0], keys[0][-1])), PchipInterpolator(keys[0], tilts)(np.clip(t, keys[0][0], keys[0][-1])))
            swung = CENTER + pitch.apply(home - CENTER) + shift
            target = home * (1 - air) + (swung + np.array([0, at[0], -at[1]])) * air
            if t < off or t > on + lag:
                target = home.copy()
            elif t < self.lift:
                target[1] = max(target[1], home[1])
            reach(pose, limb, target, float(way) * air, home[1] + 0.06 if air < 0.5 else -1e9)
        return pose


HOPS = {
    'hop_up': Hop(HIGH, 0.66, 1.16,
                  f=[(0, 0, 0), (0.42, -0.045, 0), (0.54, -0.05, 0), (0.07, -0.13)], y=[(0, 0, 0), (0.42, -0.1, 0), (0.54, -0.112, 0), (0.05, 0.02)],
                  pitch=[(0, 0), (0.42, 0.1), (0.54, 0.13), (0.66, 0.64), (0.8, 0.5), (1.0, 0.12), (1.16, -0.1), (1.32, -0.06), (1.6, 0), (1.85, 0)],
                  look=[(0, 0), (0.35, 0.3), (0.54, 0.34), (0.75, 0.1), (1.0, -0.2), (1.16, -0.22), (1.36, -0.2), (1.75, 0), (1.85, 0)],
                  spine=[(0, 0), (0.42, 0.2), (0.54, 0.24), (0.68, -0.16), (0.9, 0.12), (1.08, 0.3), (1.3, 0.3), (1.7, 0), (1.85, 0)],
                  tail=[(0, 0), (0.42, -0.3), (0.54, -0.3), (0.72, 0.45), (1.05, 0.25), (1.28, -0.35), (1.75, 0), (1.85, 0)],
                  held={True: (0.52, 1.16, ([0.52, 0.66, 0.86, 1.02, 1.16], [[0.1, 0.1], [0.35, 0.2], [0.42, 0.3], [0.2, 0.3], [-0.05, 0.2]]), [0.5, 0.7, 0.4, 0.0, -0.1]),
                        False: (0.66, 1.3, ([0.66, 0.76, 0.94, 1.1, 1.3], [[0, -0.1], [-0.05, -0.55], [0.4, -0.1], [0.5, 0.25], [0.1, 0.1]]), [-0.9, -0.9, -0.2, 0.2, 0.1])},
                  w=(10, 8.5)),
    'hop_down': Hop(-HIGH, 0.72, 1.14,
                    f=[(0, 0, 0), (0.45, 0.05, 0), (0.6, 0.075, 0), (0.19, -0.16)], y=[(0, 0, 0), (0.45, -0.05, 0), (0.6, -0.065, 0), (-0.05, 0.07)],
                    pitch=[(0, 0), (0.45, -0.2), (0.6, -0.26), (0.72, -0.24), (0.9, -0.4), (1.14, -0.56), (1.34, -0.1), (1.55, 0), (1.8, 0)],
                    look=[(0, 0), (0.4, -0.34), (0.6, -0.36), (0.85, -0.12), (1.14, 0.12), (1.4, -0.12), (1.72, 0), (1.8, 0)],
                    spine=[(0, 0), (0.45, 0.16), (0.6, 0.2), (0.76, -0.14), (0.98, 0), (1.16, 0.1), (1.34, 0.32), (1.68, 0), (1.8, 0)],
                    tail=[(0, 0), (0.45, -0.15), (0.6, -0.15), (0.85, 0.2), (1.12, -0.1), (1.34, -0.35), (1.72, 0), (1.8, 0)],
                    held={True: (0.6, 1.14, ([0.6, 0.74, 0.94, 1.14], [[0.1, 0.15], [0.12, 0.5], [0.0, 0.45], [-0.05, 0.2]]), [0.3, 0.2, -0.1, 0]),
                          False: (0.72, 1.33, ([0.72, 0.84, 1.06, 1.2, 1.33], [[0, -0.1], [0.05, -0.5], [0.25, -0.35], [0.4, 0.2], [0.1, 0.1]]), [-0.8, -0.8, -0.5, 0.1, 0.1])},
                    w=(11, 10)),
}


def press(pose, t, at, ahead):
    """오른 앞발을 들어 ahead만큼 앞에 꾹 찍고 되돌린다. 찍는 순간이 at(초)."""
    lift = bump(t, at - 0.62, at - 0.24, at - 0.22, at)
    out = bump(t, at - 0.62, at - 0.2, at + 0.42, at + 0.85)
    back = bump(t, at + 0.42, at + 0.6, at + 0.66, at + 0.85)
    nod = bump(t, at - 0.36, at + 0.02, at + 0.4, at + 0.9)
    lean = bump(t, at - 0.7, at - 0.3, at + 0.5, at + 0.9)
    home = world(pose)[NAME['Paw.R']][0]
    planted = {limb: world(pose)[NAME[limb]][0] for limb in LIMBS if limb != 'Paw.R'}
    turn(pose, 'UpperSpine', R.from_rotvec([0, 0, 0.05 * lean]) * R.from_rotvec([-0.05 * nod, 0, 0]))
    turn(pose, 'Neck', R.from_rotvec([-0.22 * nod, 0, 0]))
    turn(pose, 'Head', R.from_rotvec([-0.12 * nod, 0, 0]))
    for limb in ('Paw.L',):
        reach(pose, limb, planted[limb])
    reach(pose, 'Paw.R', home + np.array([-0.12 * out, 0.62 * lift + 0.22 * back, -ahead * out - 0.14 * lift]), 0.55 * lift)
    return pose


def stamp_stand(t):
    """서서 찍기 (통로에서). 먼저 고개를 들어 승객을 올려다보고, 그다음에 찍는다. 찍는 순간은 conductor.ts의 PRESS.stand와 같다."""
    pose = carry(sample('Idle', t % 2))
    look = bump(t, 0.1, 0.5, 1.15, 1.5)
    turn(pose, 'Neck', R.from_rotvec([0.28 * look, 0, 0]))
    turn(pose, 'Head', R.from_rotvec([0.22 * look, 0, 0]))
    return press(pose, t, 1.7, 0.46)


def seated(t):
    """앉아 있기. 꼬리는 등에 붙이고 이따금 까딱인다 (2초마다 되풀이)."""
    return carry(sample('SittingIdle', t % 2), 0, sway=0.3 * np.sin(np.pi * t) ** 3)


SEATED = sample('SittingIdle', 0)
MOUTH = world(SEATED)[NAME['Head']][1].inv().apply(np.array([0, 0.86, -1.12]) - world(SEATED)[NAME['Head']][0])


def groom(t):
    """앉아서 고개를 숙이고, 오른 앞발을 접어 올려 두 차례 핥고 내려놓는다. 혀가 없으니 핥을 때마다 고개가 짧게 끄덕이고 발이 마중 나온다."""
    pose = seated(t)
    up, bow = bump(t, 0.15, 0.85, 3.95, 4.7), bump(t, 0.0, 0.8, 3.9, 4.6)
    lick = np.sin((t - 0.95) * 2 * np.pi * 2.6) * (bump(t, 0.95, 1.05, 2.0, 2.1) + bump(t, 2.5, 2.6, 3.55, 3.65))
    peek = bump(t, 2.1, 2.25, 2.35, 2.5)  # 사이에 잠깐 고개를 들어 발을 본다
    home, planted = world(pose)[NAME['Paw.R']][0], world(pose)[NAME['Paw.L']][0]
    turn(pose, 'UpperSpine', R.from_rotvec([0, 0, 0.06 * up]) * R.from_rotvec([-0.08 * bow, 0, 0]))
    turn(pose, 'Neck', R.from_rotvec([-0.36 * bow + 0.1 * peek - 0.04 * lick, 0, 0]))
    turn(pose, 'Head', R.from_rotvec([0, -0.16 * bow, 0.1 * bow]) * R.from_rotvec([-0.46 * bow + 0.12 * peek - 0.1 * lick, 0, 0]))
    P, Q = world(pose)[NAME['Head']]
    near = P + Q.apply(MOUTH) + [0.06, -0.3 + 0.03 * lick, -0.1]  # 발목은 입 아래에, 발끝이 입에 닿는다
    reach(pose, 'Paw.L', planted)
    reach(pose, 'Paw.R', home * (1 - up) + near * up + np.array([0.04, 0, -0.25]) * np.sin(up * np.pi), 1.3 * up)  # 앞으로 둥글게 들어 올린다
    return pose


def settle(t):
    """앉기. 엉덩이가 뒤로 빠지기 전에 꼬리를 등에 붙인다 (거꾸로 쓰는 일어서기에서는 몸이 다 선 뒤에 뗀다)."""
    return carry(sample('SitDown', t), 1 - ease(t, 0.15, 0.7))


def stamp_sit(t):  # 앉고 나서 찍는다
    return press(settle(t) if t < 1.5 else seated(t - 1.5), t, 2.1, 0.1)


for name, one in HOPS.items():  # 확인: 딛고 있는 발은 제자리에 붙어 있고, 떼고 닿는 순간에 몸이 튀지 않는다
    for limb, home in PAWS.items():
        off, on = one.held[limb.startswith('Paw')][:2]
        for t in [*np.arange(0, off, 0.04), *np.arange(on + 0.03, on + 0.6, 0.04)]:
            slip = np.linalg.norm(world(one(t))[NAME[limb]][0] - home) * SCALE
            assert slip < 0.02, (name, limb, round(float(t), 2), slip)
    for t in (one.lift, one.touch):
        jump = np.subtract(np.add(one.offset(t + 1e-4), one.root(t + 1e-4)), np.add(one.offset(t - 1e-4), one.root(t - 1e-4)))
        assert np.abs(jump).max() < 2e-3, (name, t, jump)

ANIMS = {  # 앉기(SitDown)는 stamp_sit의 앞부분이다
    'groom': (4.8, groom), 'idle': (2.0, lambda t: carry(sample('Idle', t), sway=0.04 * np.sin(np.pi * t))),
    'walk': (4 / 3, lambda t: carry(sample('WalkClean', t), sway=0.09 * np.sin(1.5 * np.pi * t))),
    'sit': (2.0, seated), 'stand_up': (1.5, lambda t: settle(1.5 - t)),
    'hop_up': (1.85, HOPS['hop_up']), 'hop_down': (1.8, HOPS['hop_down']), 'stamp_sit': (3.2, stamp_sit), 'stamp_stand': (3.2, stamp_stand),
}


# ---------- 메시 ----------
def part(mesh):
    p = src['meshes'][mesh]['primitives'][0]
    a = {k: acc(v) for k, v in p['attributes'].items()}
    w = a['WEIGHTS_0'].astype(float)
    return {'p': a['POSITION'].astype(float), 'n': a['NORMAL'].astype(float),
            'j': a['JOINTS_0'].astype(np.uint8), 'w': w / w.sum(1, keepdims=True), 't': acc(p['indices']).reshape(-1, 3).astype(np.uint32)}


def join(parts):
    out, n = {k: np.concatenate([p[k] for p in parts]) for k in ('p', 'n', 'j', 'w')}, 0
    faces = []
    for p in parts:
        faces.append(p['t'] + n)
        n += len(p['p'])
    return {**out, 't': np.concatenate(faces).astype(np.uint32)}


def bobtail(sides=10, rings=12):
    """방울 꼬리. 원본의 길고 굵은 꼬리(0.6m)는 좁은 방석 위에서 등받이와 팔걸이를 뚫는다 → 꼬리의 첫 뼈에 붙은 짧은 꼬리로 새로 만든다.
    뿌리부터 도톰하고 끝이 둥글다. 원본의 꼬리는 z 쪽으로 곧게 뻗어 있다."""
    bone = JOINTS.index(TAIL)
    joint = np.linalg.inv(acc(src['skins'][0]['inverseBindMatrices']).reshape(-1, 4, 4).transpose(0, 2, 1)[bone])[:3, 3]
    far = np.linspace(0, 1, rings)
    radius = (0.09 + 0.06 * ease(far, 0.1, 0.6)) * np.sqrt(1 - ease(far, 0.6, 1) ** 2)  # 막대 끝의 공처럼 보이지 않게 뿌리도 도톰하게
    around = np.arange(sides) / sides * 2 * np.pi
    ring = np.stack([np.cos(around), np.sin(around), np.zeros(sides)], 1)
    p = np.concatenate([joint + ring * r + [0, 0, at] for r, at in zip(radius, far * TAIL_LEN)])  # 뼈마디에서 시작한다 (더 앞에서 시작하면 앉았을 때 뒤로 튀어나온다)
    t = [f for r in range(rings - 1) for k in range(sides) for a, b in [(r * sides + k, r * sides + (k + 1) % sides)]
         for f in ([a, b, a + sides], [b, b + sides, a + sides])]
    j, w = np.zeros((len(p), 4), np.uint8), np.zeros((len(p), 4))
    j[:, 0], w[:, 0] = bone, 1
    return {'p': p, 'n': np.tile(ring, (rings, 1)), 'j': j, 'w': w, 't': np.array(t, np.uint32)}


def rigid(p, t, bone='Head', smooth=True):
    """한 뼈에 붙는 조각. 면 방향은 바깥."""
    p, t = np.array(p, float), np.array(t, np.uint32)
    if not smooth:
        p, t = p[t].reshape(-1, 3), np.arange(t.size, dtype=np.uint32).reshape(-1, 3)
    n = np.zeros_like(p)
    cross = np.cross(p[t[:, 1]] - p[t[:, 0]], p[t[:, 2]] - p[t[:, 0]])
    for k in range(3):
        np.add.at(n, t[:, k], cross)
    n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12)
    j = np.zeros((len(p), 4), np.uint8)
    j[:, 0] = JOINTS.index(NAME[bone])
    w = np.zeros((len(p), 4))
    w[:, 0] = 1
    return {'p': p, 'n': n, 'j': j, 'w': w, 't': t}


def lathe(rings, sides=40):
    """(반지름x, 반지름z, 높이, z 중심)의 고리들을 잇는다. 아래에서 위로."""
    p, t = [], []
    for i, (rx, rz, y, z) in enumerate(rings):
        for k in range(sides):
            a = k / sides * 2 * np.pi
            p.append([np.cos(a) * rx, y, z + np.sin(a) * rz])
            if i:
                b, c = (i - 1) * sides + k, (i - 1) * sides + (k + 1) % sides
                t += [[b, b + sides, c], [c, b + sides, c + sides]]
    return np.array(p), np.array(t)


def star(r, depth):
    ring = [[np.sin(k * np.pi / 5) * (r if k % 2 == 0 else r * 0.44), np.cos(k * np.pi / 5) * (r if k % 2 == 0 else r * 0.44), 0] for k in range(10)]
    p = np.array(ring + [[0, 0, -depth], [0, 0, depth * 0.3]])
    t = [[10, k, (k + 1) % 10] for k in range(10)] + [[11, (k + 1) % 10, k] for k in range(10)]
    t = [[a, c, b] for a, b, c in t] if np.cross(p[t[0][1]] - p[10], p[t[0][2]] - p[10])[2] > 0 else t
    return p, np.array(t)


def hat():
    """차장 모자: 통, 위로 퍼진 윗면, 금테, 앞챙, 별 배지. 두 귀 사이에 조금 뒤로 젖혀 얹는다. 원점은 통의 아랫면 가운데."""
    place = lambda p: (R.from_euler('xz', [0.06, -0.06]).apply(np.asarray(p) * 1.14) + [0.0, 1.585, -1.37]) if len(p) else p
    cap = lathe([(0.205, 0.215, -0.05, 0), (0.205, 0.215, 0.09, 0), (0.27, 0.285, 0.18, 0.0), (0.285, 0.3, 0.21, 0.0), (0.278, 0.292, 0.235, 0.0), (0.2, 0.21, 0.258, 0.0), (0.001, 0.001, 0.268, 0.0)])
    band = lathe([(0.209, 0.219, 0.02, 0), (0.213, 0.223, 0.03, 0), (0.213, 0.223, 0.065, 0), (0.209, 0.219, 0.075, 0)])
    # 앞챙: 통의 앞 반 바퀴에서 앞으로 내려온다
    p, t, K = [], [], 24
    for k in range(K + 1):
        a = np.pi + np.pi * (0.08 + 0.84 * k / K)
        out = 0.17 * np.sin((k / K) * np.pi) ** 0.6
        c, s = np.cos(a), np.sin(a)
        for r, y in ((0, 0.03), (out, 0.012), (out, -0.008), (0, 0.004)):
            p.append([c * (0.205 + r * 0.9), y, s * (0.215 + r)])
        if k:
            for m in range(4):
                a0, a1 = (k - 1) * 4 + m, (k - 1) * 4 + (m + 1) % 4
                t += [[a0, a1, a0 + 4], [a1, a1 + 4, a0 + 4]]
    p, t = np.array(p), np.array(t)
    vol = lambda p, t: np.einsum('ij,ij->i', p[t[:, 0]], np.cross(p[t[:, 1]], p[t[:, 2]])).sum()
    visor = (p, t if vol(p, t) > 0 else t[:, ::-1])
    badge = star(0.075, 0.03)
    badge = (R.from_rotvec([0.55, 0, 0]).apply(badge[0]) + [0, 0.135, -0.262], badge[1])
    fix = lambda q: (place(q[0]), q[1])
    cloth = join([rigid(*fix(cap)), rigid(*fix(visor), smooth=False)])
    gold = join([rigid(*fix(band)), rigid(*fix(badge), smooth=False)])
    return cloth, gold


fur = join([part(6), part(1), part(4), bobtail()])  # 눈알도 몸과 같은 별빛으로 칠해 눈구멍을 메운다 (눈은 그리지 않는다)
cloth, gold = hat()
PARTS = {'fur': fur, 'whisker': part(7), 'cloth': cloth, 'gold': gold}

# ---------- glb ----------
blob, views, accessors = b'', [], []


def put(raw, **more):
    global blob
    views.append({'buffer': 0, 'byteOffset': len(blob), 'byteLength': len(raw), **more})
    blob += raw + b'\0' * (-len(raw) % 4)
    return len(views) - 1


def accessor(**a):
    accessors.append(a)
    return len(accessors) - 1


def floats(a, kind):
    a = np.asarray(a, np.float32)
    bounds = {'min': [float(a.min())], 'max': [float(a.max())]} if kind == 'SCALAR' else {}
    return accessor(bufferView=put(a.tobytes()), componentType=5126, count=len(a), type=kind, **bounds)


meshes, materials = [], []
for name, m in PARTS.items():
    w = np.round(m['w'] * 255).astype(int)
    w[np.arange(len(w)), w.argmax(1)] += 255 - w.sum(1)
    generic = {3: m['j'].astype(np.uint8), 4: w.astype(np.uint8)}
    packed = DracoPy.encode(m['p'].astype(np.float32), faces=m['t'], normals=m['n'].astype(np.float64), generic_attributes=generic, quantization_bits=13, compression_level=10,
                            normal_quantization_bits=9)
    back = DracoPy.decode(packed)
    ids = {a['attribute_type']: a['unique_id'] for a in back.attributes if a['attribute_type'] in (0, 1)}
    count = len(back.points)
    assert len(back.faces) > 0.97 * len(m['t']), name
    att = {'POSITION': accessor(componentType=5126, count=count, type='VEC3', min=m['p'].min(0).tolist(), max=m['p'].max(0).tolist()),
           'NORMAL': accessor(componentType=5126, count=count, type='VEC3')}
    uid = {'POSITION': ids[0], 'NORMAL': ids[1], 'JOINTS_0': 3, 'WEIGHTS_0': 4}
    assert len(set(uid.values())) == len(uid), uid
    att['JOINTS_0'] = accessor(componentType=5121, count=count, type='VEC4')
    att['WEIGHTS_0'] = accessor(componentType=5121, normalized=True, count=count, type='VEC4')
    materials.append({'name': name, 'doubleSided': name == 'whisker'})
    meshes.append({'name': name, 'primitives': [{'attributes': att, 'indices': accessor(componentType=5125, count=int(np.size(back.faces)), type='SCALAR'), 'material': len(materials) - 1,
                                                 'extensions': {'KHR_draco_mesh_compression': {'bufferView': put(packed), 'attributes': uid}}}]})

order = {i: k for k, i in enumerate(JOINTS)}
nodes = []
for i in JOINTS:
    p, q = rest(i)
    kids = [order[c] for c in NODES[i].get('children', []) if c in order]
    label = 'head' if i == NAME['Head'] else NODES[i]['name'].rsplit('_', 1)[0].replace('.', '')
    nodes.append({'name': label, 'translation': p.tolist(), 'rotation': q.tolist(), **({'children': kids} if kids else {})})
roots = [order[i] for i in JOINTS if PARENT[i] not in order]
for k, name in enumerate(PARTS):
    nodes.append({'name': f'cat-{name}', 'mesh': k, 'skin': 0})
nodes.append({'name': 'cat', 'scale': [SCALE] * 3, 'translation': [0, -GROUND * SCALE, 0], 'children': roots + list(range(len(JOINTS), len(nodes)))})

times, animations = {}, []
for name, (length, at) in ANIMS.items():
    T = np.linspace(0, length, round(length * (40 if name in HOPS else FPS)) + 1)  # 도약은 빨라서 촘촘히
    poses = [at(t) for t in T]
    samplers, channels = [], []
    for i in JOINTS:
        for path, k, kind in (('translation', 0, 'VEC3'), ('rotation', 1, 'VEC4')):
            v = np.array([pose[i][k] for pose in poses])
            if k:
                for s in range(1, len(v)):
                    v[s] *= -1 if v[s] @ v[s - 1] < 0 else 1
            still = np.ptp(v, 0).max() < 1e-4
            if still and not k and np.abs(v[0] - rest(i)[0]).max() < 1e-4 and i not in (NAME['SpineRoot'], NAME['Root']) and not NODES[i]['name'].startswith(('Paw', 'Foot', 'TailBase_')):
                continue  # 어느 클립에서도 움직이지 않는 위치
            t, v = (T[:1], v[:1]) if still else (T, v)
            key = (len(t), round(float(t[-1]), 4))
            if key not in times:
                times[key] = floats(t, 'SCALAR')
            if k:
                q = np.round(v * 32767).astype('<i2')
                out = accessor(bufferView=put(q.tobytes()), componentType=5122, normalized=True, count=len(q), type='VEC4')
            else:
                out = floats(v, kind)
            channels.append({'sampler': len(samplers), 'target': {'node': order[i], 'path': path}})
            samplers.append({'input': times[key], 'output': out, 'interpolation': 'LINEAR'})
    animations.append({'name': name, 'samplers': samplers, 'channels': channels})

inverse = floats(acc(src['skins'][0]['inverseBindMatrices']), 'MAT4')
doc = {'asset': {'version': '2.0', 'generator': 'starlight-train build_conductor.py', 'copyright': 'Somali Cat Animated ver 1.2 by DreamNoms, CC BY 4.0, modified',
                 'extras': {**src['asset']['extras'], 'changes': 'Removed the fur texture, the floor and the eye glass, merged the eyeballs into the body so no eyes are drawn, replaced the tail with a short bobtail, added a conductor hat and hop/stamp/groom animations'}},
       'extensionsUsed': ['KHR_draco_mesh_compression'], 'extensionsRequired': ['KHR_draco_mesh_compression'],
       'scene': 0, 'scenes': [{'nodes': [len(nodes) - 1]}], 'nodes': nodes, 'meshes': meshes, 'materials': materials,
       'skins': [{'joints': list(range(len(JOINTS))), 'inverseBindMatrices': inverse}], 'animations': animations,
       'accessors': accessors, 'bufferViews': views, 'buffers': [{'byteLength': len(blob)}]}
head_ = json.dumps(doc, separators=(',', ':')).encode()
head_ += b' ' * (-len(head_) % 4)
open(OUT, 'wb').write(struct.pack('<III', 0x46546C67, 2, 28 + len(head_) + len(blob)) + struct.pack('<II', len(head_), 0x4E4F534A) + head_ + struct.pack('<II', len(blob), 0x004E4942) + blob)
print(OUT, 28 + len(head_) + len(blob), 'bytes; json', len(head_), 'triangles', sum(len(m['t']) for m in PARTS.values()))


# ---------- 확인: 동작마다 차지하는 자리 (m) ----------
def skinned(pose, m):
    W = world(pose)
    ib = acc(src['skins'][0]['inverseBindMatrices']).reshape(-1, 4, 4).transpose(0, 2, 1)
    mats = []
    for k, i in enumerate(JOINTS):
        M = np.eye(4)
        M[:3, :3], M[:3, 3] = W[i][1].as_matrix(), W[i][0]
        mats.append(M @ ib[k])
    M = np.einsum('vk,vkij->vij', m['w'], np.array(mats)[m['j']])
    return (np.einsum('vij,vj->vi', M[:, :3, :3], m['p']) + M[:, :3, 3] - [0, GROUND, 0]) * SCALE


for name, (length, at) in ANIMS.items():
    all_ = np.concatenate([skinned(at(t), PARTS[k]) for t in np.linspace(0, length, 9) for k in ('fur', 'cloth')])
    print(f'{name:12s} x {all_[:, 0].min():.3f}~{all_[:, 0].max():.3f}  y {all_[:, 1].min():.3f}~{all_[:, 1].max():.3f}  z {all_[:, 2].min():.3f}~{all_[:, 2].max():.3f}')

# ---------- 확인: 꼬리가 좌석을 뚫지 않는다 ----------
# 방석 위에서는 등받이까지 0.24m다 (conductor.ts의 LEAP_TO). 가죽 쿠션이라 3cm까지는 눌린 것으로 본다.
tail = bobtail()
for name in ('idle', 'walk', 'sit', 'groom', 'stand_up', 'stamp_sit', 'stamp_stand'):
    for t in np.linspace(0, ANIMS[name][0], round(ANIMS[name][0] * 12) + 1):
        v = skinned(ANIMS[name][1](t), tail)
        assert v[:, 1].min() > -0.012, (name, t, '꼬리가 방석에 잠긴다', v[:, 1].min())
        assert v[:, 2].max() < 0.24 + 0.03, (name, t, '꼬리가 등받이를 뚫는다', v[:, 2].max())
        assert np.abs(v[:, 0]).max() < 0.24, (name, t, '꼬리가 옆으로 너무 나간다 (방석과 나란히 설 때는 옆이 등받이다)', np.abs(v[:, 0]).max())

// 고양이 차장: 말없이 통로를 지나가며 검표 도장을 찍는다. 혼자일 때는 맞은편 자리에 올라와 도장을 찍고 잠깐 곁에 앉았다 가고,
// 친구와 탔을 때는 사람이 앉은 줄마다 통로에 멈춰, 승객을 올려다보고 도장을 찍고 지나간다.
// 몸은 DreamNoms의 Somali Cat을 고친 것이고 (blender/build_conductor.py, 출처는 docs/CREDITS.md), 털 대신 별빛으로 칠한다.
import * as THREE from 'three/webgpu';
import { clamp, dot, float, floor, fract, hash, length, mix, normalView, positionGeometry, positionViewDirection, sin, smoothstep, step, time, uniform, vec3 } from 'three/tsl';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { U } from '../shaders/env';
import { noInk, rgb } from '../shaders/toon';

/** 한 구간(7분)에서 검표를 시작하는 때 (초). 역을 떠난 뒤(222초), 다음 구름(400초) 전에 끝난다. 모두 같은 순간에 본다. */
export const VISIT_AT = 240;
const FIRST_VISIT = 40; // 혼자 처음 탔을 때는 탑승하고 이만큼 뒤에 먼저 한 번 온다
const STAY = 60;        // 혼자일 때 도장을 찍고 곁에 앉아 있는 시간
const WALK = 0.42;      // m/s
const STRIDE = 0.27;    // walk 클립의 발이 바닥을 미는 속도 (m/s). 빠르기를 맞춰야 발이 미끄러지지 않는다
const DOOR = 2.35;      // 앞문(z 3) 앞. 여기서 별빛처럼 나타나고, 되돌아와 사라진다. 코끝까지 0.45m라 문을 뚫지 않는다
const BENCH = 0.45;     // 방석 윗면
const AHEAD = 0.45;     // 친구와 탔을 때 멈추는 자리: 그 줄에서 탁자 쪽으로 이만큼 나온 통로. 좌석 바로 옆은 팔걸이(z 0.53부터)와 옆 사람에 가려 창가에서 보이지 않는다
const PRESS = { sit: 0.65, stand: 0.53 }; // 도장 동작에서 앞발이 닿는 때 (stamp_sit 2.1초, stamp_stand 1.7초. 서서 찍을 때는 먼저 승객을 올려다본다)
const RISE = 1.5;       // 일어서는 시간 (stand_up 클립의 길이)
// 도약: 전체 시간, 발을 떼는 때, 앞발이 닿는 때 (초). 발을 딛고 있는 앞뒤의 몸짓은 클립에 들어 있다 (blender/build_conductor.py의 HOPS와 같다)
const HOPS = { hop_up: { time: 1.85, lift: 0.66, touch: 1.16 }, hop_down: { time: 1.8, lift: 0.72, touch: 1.14 } };
const GRAVITY = 8;      // 같은 파일의 G
// 통로에서 뛰는 자리와 방석에 닿는 자리. 앞뒤 자리 사이의 빈 곳을 비스듬히 지나 팔걸이(x 0.36~0.43, z 0.53부터)를 비켜 오른다.
// 둘 사이의 거리는 build_conductor.py의 FAR와 같아야 한다. 방석에서는 등받이(z 0.89)까지 0.24m다 (같은 파일의 꼬리 확인이 이 값을 쓴다)
const LEAP_FROM = { x: 0.08, z: 0.1 };
const LEAP_TO = { x: 0.82, z: 0.65 };
const pause = () => 8 + Math.random() * 10; // 앉고 나서, 또는 핥고 나서 다음에 핥을 때까지 (초)
const TURN = 2.4;       // 몸을 돌리는 빠르기 (rad/s)
const FACING = [2, 3, 0, 1, 6, 7, 4, 5]; // 탁자 건너 마주 보는 자리 (net/riders.ts와 같다)

type Point = { x: number; y: number; z: number };
/** yaw는 그동안 몸이 향하는 쪽 (처음, 끝). 앞은 -z다. mine은 내 표에 찍는 도장인가. */
type Step = { kind: 'appear' | 'walk' | 'turn' | 'stamp' | 'hop_up' | 'hop_down' | 'sit' | 'rise' | 'vanish'; from: Point; to: Point; yaw: [number, number]; start: number; end: number; mine?: boolean };

const heading = (dx: number, dz: number) => Math.atan2(-dx, -dz);
/** a에서 b까지 가까운 쪽으로 도는 각 */
const swing = (a: number, b: number) => Math.atan2(Math.sin(b - a), Math.cos(b - a));

/**
 * 한 번의 검표. seats는 자리 여덟의 x·z, mine은 내 자리, friends는 친구가 앉은 자리.
 * 친구가 없으면 맞은편 자리에 앉으며 도장을 찍고 STAY초 머문다.
 * 있으면 사람이 앉은 줄(앞뒤)마다 그 무릎 앞 통로에 멈춰, 승객이 있는 쪽(왼쪽 먼저)을 차례로 바라보고 찍는다. 들어온 앞문으로 되돌아가 사라진다.
 * 멈추는 자리와 바라보는 순서는 누가 보든 같다 (모두 같은 순간에 같은 모습을 본다). 화면마다 다른 것은 어느 도장이 내 것인가뿐이다.
 */
export function planVisit(seats: { x: number; z: number }[], mine: number, friends: number[]): { steps: Step[]; perch: number | undefined } {
  const steps: Step[] = [];
  let at: Point = { x: 0, y: 0, z: DOOR };
  let time = 0;
  let yaw = 0;
  const add = (kind: Step['kind'], to: Point, seconds: number, facing = yaw) => {
    const step: Step = { kind, from: at, to, yaw: [yaw, facing], start: time, end: time + seconds };
    steps.push(step);
    at = to;
    yaw = facing;
    time += seconds;
    return step;
  };
  const turn = (facing: number) => {
    const angle = Math.abs(swing(yaw, facing));
    if (angle > 0.02) add('turn', at, Math.max(0.35, angle / TURN), facing);
  };
  const walk = (to: Point) => {
    const far = Math.hypot(to.x - at.x, to.z - at.z);
    if (far < 1e-6) return;
    turn(heading(to.x - at.x, to.z - at.z));
    add('walk', to, far / WALK);
  };
  const toward = ({ x, z }: { x: number; z: number }) => heading(x - at.x, z - at.z);
  add('appear', at, 1.4);
  let perch: number | undefined;
  if (friends.length === 0) {
    perch = FACING[mine];
    // 통로에서 자리로 비스듬히 뛰어올라 창가로 걸어간다. 방석(깊이 0.32m)보다 몸이 길어서, 서 있는 동안에는 방석과 거의 나란히 선다
    const { x, z } = seats[perch], sx = Math.sign(x), sz = Math.sign(z);
    const edge = { x: sx * LEAP_TO.x, y: BENCH, z: sz * LEAP_TO.z }, floor = { x: sx * LEAP_FROM.x, y: 0, z: sz * LEAP_FROM.z };
    const spot = { ...edge, x: sx * Math.max(Math.abs(x), LEAP_TO.x) };
    const inward = heading(sx, sz * 0.25), outward = heading(-sx, -sz * 0.45); // 앞뒤 발이 모두 방석에 닿는 쪽. 나갈 때는 가슴이 팔걸이 앞을 비켜 가게 더 튼다
    walk(floor);
    turn(toward(edge));
    add('hop_up', edge, HOPS.hop_up.time, inward);
    walk(spot);
    add('stamp', spot, 3.2, toward(seats[mine])).mine = true; // 앉으면서 돌아본다. 서서 돌면 엉덩이가 등받이를 뚫는다
    add('sit', spot, STAY);
    add('rise', spot, RISE, spot.x === edge.x ? outward : toward(edge)); // 일어서면서 나갈 쪽으로 돈다
    walk(edge);
    turn(outward);
    add('hop_down', floor, HOPS.hop_down.time, toward(floor));
  } else {
    // 앞문에서 안쪽으로 들어가며, 사람이 앉은 줄마다 한 번 멈춘다
    const riders = [mine, ...friends];
    const rows = [...new Set(riders.map((i) => seats[i].z))].sort((a, b) => b - a);
    for (const z of rows) {
      walk({ x: 0, y: 0, z: z - Math.sign(z) * AHEAD });
      for (const side of [-1, 1]) {
        const here = riders.filter((i) => seats[i].z === z && Math.sign(seats[i].x) === side);
        if (!here.length) continue;
        const near = here.reduce((a, b) => (Math.abs(seats[a].x) < Math.abs(seats[b].x) ? a : b)); // 통로 쪽에 앉은 사람을 본다
        turn(toward(seats[near]));
        add('stamp', at, 3.2).mine = here.includes(mine);
      }
    }
  }
  walk({ x: 0, y: 0, z: DOOR });
  add('vanish', at, 1.4);
  return { steps, perch };
}

/** 그 순간의 자리와 하는 일. 끝났으면 undefined. */
export function poseAt(steps: Step[], time: number): (Point & { step: Step; along: number; yaw: number }) | undefined {
  const step = steps.find(({ start, end }) => time >= start && time < end);
  if (!step) return;
  const { from, to, kind, yaw: [yaw, facing] } = step;
  const along = (time - step.start) / (step.end - step.start);
  let k = along, over = 0, turned = THREE.MathUtils.smoothstep(along, 0, 1);
  if (kind === 'hop_up' || kind === 'hop_down') {
    // 발을 딛고 있는 동안은 제자리고, 떠 있는 동안만 던진 물체처럼 옮긴다. 몸도 공중에서 돌린다
    const { lift, touch } = HOPS[kind];
    k = THREE.MathUtils.clamp((time - step.start - lift) / (touch - lift), 0, 1);
    over = GRAVITY / 2 * (touch - lift) ** 2 * k * (1 - k);
    turned = kind === 'hop_up' ? THREE.MathUtils.smoothstep(k, 0.5, 1) : THREE.MathUtils.smoothstep(k, 0, 0.5); // 팔걸이 앞을 지나는 동안에는 가는 쪽을 본다
  }
  // 앉을 때는 먼저 돌고 꼬리를 내리고, 일어설 때는 꼬리를 먼저 들고 돈다 (build_conductor.py의 settle)
  if (kind === 'stamp') turned = THREE.MathUtils.smoothstep(along, 0, 0.3);
  if (kind === 'rise') turned = THREE.MathUtils.smoothstep(along, 0.4, 1);
  return { x: from.x + (to.x - from.x) * k, y: from.y + (to.y - from.y) * k + over, z: from.z + (to.z - from.z) * k, yaw: yaw + swing(yaw, facing) * turned, step, along };
}

const CLIPS = ['idle', 'walk', 'hop_up', 'hop_down', 'groom', 'sit', 'stand_up', 'stamp_sit', 'stamp_stand'] as const;
type Clip = typeof CLIPS[number];

export function createConductor() {
  const root = new THREE.Group();
  const appear = uniform(0);
  // 별빛처럼 잘게 나타났다 사라진다
  const cell = floor(positionGeometry.mul(16)).add(500);
  const here = step(hash(dot(cell, vec3(1, 57, 113))), appear);
  const paint = (color: THREE.Node<'vec3'>) => {
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, blending: THREE.NoBlending, alphaTest: 0.5 });
    m.colorNode = color.add(rgb(0xffd890).mul(appear.mul(appear.oneMinus()).mul(3)));
    m.opacityNode = here;
    return noInk(m);
  };
  const rim = smoothstep(0.62, 0.92, float(1).sub(clamp(normalView.dot(positionViewDirection), 0, 1)));
  // 별빛 몸: 밤하늘빛 몸에 별이 반짝이고 빛이 아래에서 위로 흐른다. 승객처럼 얼굴은 그리지 않는다 (조명을 받지 않고 스스로 빛난다)
  const p = positionGeometry;
  const flow = sin(p.y.mul(2.2).sub(time.mul(1.6))).mul(0.5).add(0.5).pow(3);
  const sky = mix(rgb(0x10143c), rgb(0x3b2f8a), smoothstep(-1.8, 1.9, p.y)).add(rgb(0x5a6cff).mul(flow).mul(0.3));
  // 별: 칸마다 하나, 자리와 크기를 흩뜨린다 (줄 맞춘 물방울무늬가 되지 않게)
  const lattice = p.mul(6), seed = dot(floor(lattice).add(500), vec3(1, 57, 113)), id = hash(seed);
  const off = vec3(hash(seed.add(1)), hash(seed.add(2)), hash(seed.add(3))).sub(0.5).mul(0.6);
  const twinkle = sin(time.mul(id.mul(3).add(1.5)).add(id.mul(40))).mul(0.4).add(0.6);
  const star = float(1).sub(smoothstep(0, id.mul(id).mul(0.24).add(0.07), length(fract(lattice).sub(0.5).sub(off)))).pow(2).mul(step(0.4, id)).mul(twinkle);
  const starlight = sky.add(rgb(0xfff2c8).mul(star)).add(rgb(0xaec4ff).mul(rim).mul(0.9));
  root.visible = false;

  let body: { mixer: THREE.AnimationMixer; actions: Map<Clip, THREE.AnimationAction>; head: THREE.Object3D; rest: THREE.Quaternion; gaze: number } | undefined;
  const turnHead = new THREE.Quaternion(), up = new THREE.Vector3();

  let visit: ReturnType<typeof planVisit> | undefined;
  let lick: number | undefined, rest = 0; // 앞발을 핥은 지 몇 초인가, 다음까지 남은 시간
  let clock = 0, life = 0, aboard = 0;
  let greeted = false;
  let served = -1; // 지난 검표의 구간 번호
  let stamped: Step | undefined;

  return {
    root,
    /** 몸(conductor-somali.glb)을 입힌다. */
    wear({ scene, animations }: GLTF) {
      const paints: Record<string, THREE.Node<'vec3'>> = {
        fur: starlight, whisker: rgb(0xc9d4ff),
        cloth: rgb(0x1f4a3c).mul(U.lamp.mul(0.5).add(U.day.mul(0.5)).add(0.25)).add(rgb(0xffb060).mul(rim).mul(0.12)),
        gold: rgb(0xe2b04e).mul(U.lamp.mul(0.5).add(U.day.mul(0.4)).add(0.35)),
      };
      scene.traverse((o) => {
        o.frustumCulled = false;
        if (!(o instanceof THREE.Mesh)) return;
        const old = o.material as THREE.MeshStandardMaterial;
        o.material = paint(paints[old.name]);
        o.material.side = old.side;
        old.dispose();
        o.renderOrder = 6; // 창유리(5)와 빗방울(5.5) 다음 (rider.ts와 같다)
      });
      root.add(scene);
      const mixer = new THREE.AnimationMixer(scene);
      const actions = new Map(CLIPS.map((name) => [name, mixer.clipAction(animations.find((clip) => clip.name === name)!).setEffectiveWeight(Number(name === 'idle')).play()]));
      const head = scene.getObjectByName('head')!;
      body = { mixer, actions, head, rest: head.quaternion.clone(), gaze: 0 };
    },
    /**
     * now는 실제 시각(ms). riding은 탑승했는가. 검표를 시작할 때가 되면 스스로 온다.
     * 내 자리 앞에서 도장을 찍는 순간 true를 한 번 돌려준다.
     */
    update(dt: number, now: number, riding: boolean, seats: { pos: THREE.Vector3 }[], mine: number, friends: number[], force = false): boolean {
      life += dt;
      if (riding) aboard += dt;
      const segment = Math.floor(now / 420_000), second = (now % 420_000) / 1000;
      const scheduled = second >= VISIT_AT && second < VISIT_AT + 3 && served !== segment;
      const first = !greeted && (friends.length === 0 || force) && aboard > (force ? 1 : FIRST_VISIT);
      if (!visit && riding && seats.length === 8 && (scheduled || first)) {
        if (scheduled) served = segment;
        greeted = true;
        visit = planVisit(seats.map(({ pos }) => ({ x: pos.x, z: pos.z })), mine, friends);
        clock = 0;
        stamped = undefined;
      }
      root.visible = Boolean(visit);
      if (!visit || !body) return false;
      // 앉아 있던 자리에 누가 앉거나 친구가 타면 일어나 간다
      const sitting = visit.steps.find((one) => one.kind === 'sit');
      if (sitting && clock > sitting.start && clock < sitting.end && (friends.length > 0 || mine === visit.perch)) clock = sitting.end;
      clock += dt;
      const pose = poseAt(visit.steps, clock);
      if (!pose) {
        visit = undefined;
        root.visible = false;
        return false;
      }
      const { step: doing, along } = pose;
      appear.value = doing.kind === 'appear' ? along : doing.kind === 'vanish' ? 1 - along : 1;
      root.position.set(pose.x, pose.y, pose.z);
      root.rotation.y = pose.yaw;
      const still = doing.kind === 'stamp' || doing.kind === 'sit';
      const seated = still && pose.y > 0.1;
      const walking = doing.kind === 'walk' || doing.kind === 'turn';
      const { mixer, actions, head, rest: bare } = body;
      // 앉아 있을 때는 이따금 앞발을 핥는다
      const grooming = actions.get('groom')!.getClip().duration;
      if (doing.kind !== 'sit') [lick, rest] = [undefined, pause()];
      else if (lick !== undefined) {
        lick += dt;
        if (lick >= grooming) [lick, rest] = [undefined, pause()];
      } else {
        rest -= dt;
        if (rest < 0 && doing.end - clock > grooming) lick = 0;
      }
      // 이따금 창밖을 본다
      const gaze = doing.kind === 'sit' && lick === undefined ? THREE.MathUtils.smoothstep(Math.sin(life * 0.23), 0.2, 0.7) * 0.66 * Math.sign(-root.position.x) * Math.sign(-root.position.z) : 0;
      const hopping = doing.kind === 'hop_up' || doing.kind === 'hop_down' ? doing.kind : undefined;
      const clip: Clip = walking ? 'walk' : hopping ?? (doing.kind === 'stamp' ? (seated ? 'stamp_sit' : 'stamp_stand') : doing.kind === 'rise' ? 'stand_up' : lick !== undefined ? 'groom' : seated ? 'sit' : 'idle');
      for (const [name, action] of actions) {
        if (name === 'walk') action.timeScale = WALK / STRIDE;
        if (name === 'hop_up' || name === 'hop_down' || name === 'groom' || name === 'stand_up' || name === 'stamp_sit' || name === 'stamp_stand') { // 몸의 이동과 같은 시계로 움직인다
          action.timeScale = 0;
          if (name === clip) action.time = clip === 'groom' ? lick! : along * action.getClip().duration;
        }
        const weight = action.getEffectiveWeight();
        action.setEffectiveWeight(weight + (Number(name === clip) - weight) * (1 - Math.exp(-dt * 12)));
      }
      head.quaternion.copy(bare); // 믹서는 값이 그대로면 다시 쓰지 않는다 → 고개 돌린 것이 쌓이지 않게 되돌린다
      mixer.update(dt);
      bare.copy(head.quaternion);
      body.gaze += (gaze - body.gaze) * (1 - Math.exp(-dt * 2));
      up.set(0, 1, 0).applyQuaternion(head.parent!.getWorldQuaternion(turnHead).invert()); // 목뼈는 기울어 있다
      head.quaternion.premultiply(turnHead.setFromAxisAngle(up, body.gaze));
      // 내 쪽을 보고 앞발을 찍은 순간이 내 도장이다
      if (doing.kind === 'stamp' && doing !== stamped && along > (seated ? PRESS.sit : PRESS.stand)) {
        stamped = doing;
        return Boolean(doing.mine);
      }
      return false;
    },
  };
}

import { fingerBrush, fingerWidth } from './finger';
import { rubGlass } from '../systems/sound';
import { tunnelPass } from './tunnel';
import { createRideMotion } from './rideMotion';
import { travelProps } from './travelProps';
import { cabinDetails } from './cabinDetails';
// 객실: 내부(glb + AO), 열차 외관·기관차, 창유리(김·빗방울), 창 그림 → 별자리, 밖에서 보기·테라스 카메라 연출.
// 큰 창(-z)이 열차 맨 뒤, 진행 방향 +z. 좌석 시점 카메라 = 승객의 눈 (승객은 그리지 않는다).
import * as THREE from 'three/webgpu';
import { modelWorldMatrix, modelWorldMatrixInverse, positionGeometry, abs, cameraPosition, float, lights, max, mix, mx_cell_noise_float, mx_noise_float, normalMap, normalWorld, output, positionLocal, positionWorld, sin, smoothstep, texture, time, uniform, uv, vec2, vec3, vec4 } from 'three/tsl';
import type { Cabin, CameraMode, Quality, Stroke, WorldState } from '../types';
import { U } from '../shaders/env';
import { fogMode, fogRegrow, frostedDoor, glassMaterial, raindropMaterial } from '../shaders/glass';
import { glow, pixelAngle, rgb, setToonLow, toon } from '../shaders/toon';
import { chassisDetails, coachPanels, boilerDetails, driverDetails, roofDetails, lanternCage } from './trainDetails';
import { splitAcrossDoor } from './doorway';
import { cameraEffects, env, LOOP, quality as Q, setQuality as setEnvQuality, shared, updateEnv } from './env';
import { disposeTree, gltfLoader, lampsOf, loadScalarMap, loadTexture, releaseDraco, texUrl, useDraco } from './loader';
import cabinUrl from './cabin.glb?url';
import aoUrl from './cabin-ao.webp?url';
import lampUrl from './cabin-lamp.webp?url';
import { createConductor } from './conductor';
import conductorUrl from './conductor-somali.glb?url';
import ridersUrl from './riders-mh.glb?url';
import { riderMaterial } from './rider';
import trainUrl from './train.glb?url';
import trainAoUrl from './train-ao.webp?url';
import starUrl from '../../assets/textures/fx/sparkle-star.png';
import glowUrl from '../../assets/textures/fx/glow-soft.png';
import smallUrl from '../../assets/textures/fx/sparkle-small.png';
import { dust, makeSlot, MAX_STARS, meshesOf, rainStreaks, roundedRect, sampleTrip, type Slot, SPRITE_LAYER, sunBeams } from './cabinParts';
import { createStardust, type Stardust } from './stardust';
import { outdoorFog } from '../shaders/sky';
import { runningGear } from './runningGear';
import { aimHeadlamp, disposeTrainShadow, headlamp as head, TrainMaterial, trainExteriorView, trainNightLight, trainSun, updateTrainSun } from './trainLighting';

// 내 자리 = 부스 A 창가 (glb의 seat-0 노드로 덮어쓴다). 처음 시선은 창 쪽 대각선.
const SEAT_POS = new THREE.Vector3(-1.08, 1.2, 0.66);
const SEAT_TURN = 0.5; // 창 쪽으로 돌린 각도 (rad, 약 29° = 창 법선에서 약 60° 비스듬히)
const WINDOW_POS = new THREE.Vector3(-0.42, 1.32, 0); // 부스 A 큰 창 앞 (창을 정면으로)
const WINDOW_YAW = Math.PI / 2;
// 테라스: 통로를 따라 뒷문으로 나가 데크에 서서 뒤(-z)를 본다
const TERRACE_POS = new THREE.Vector3(0.15, 1.58, -3.6); // 데크 안쪽에 서서: 난간·등불·차양 끝이 화면에 들어오게
// 통로에 나온 뒤의 길 (자리에서 통로까지는 앉은 자리에 맞춰 setMode가 잇는다)
const TERRACE_PATH = [new THREE.Vector3(0, 1.6, -1.6), new THREE.Vector3(0, 1.6, -2.7), new THREE.Vector3(0.05, 1.6, -3.3)];
const DRAG = 0.004; // rad/px
const PITCH = THREE.MathUtils.degToRad(30);
// 화면 비율 대응: 세로 시야 tan은 최소 0.625(64°), 가로 시야 tan은 최소 0.55(큰 창 + 여백)
const V_TAN = Math.tan(THREE.MathUtils.degToRad(36)); // 부스 창가는 가까워서 조금 넓게 (세로 72°)
const H_TAN_MIN = 0.55;

// 창유리 (객실 구멍과 같은 자리). 로컬 x·y 사각형 + 위치·회전 (법선은 객실 안쪽).
// 옆벽 로컬 x: 왼쪽 = -z, 오른쪽 = z. 부스 A 큰 창(BIG)이 그림 창.
const BIG = { x0: -0.85, y0: 0.78, x1: 0.85, y1: 1.95, r: 0.1 };
type Pane = { x: number; z: number; rot: number; r: [number, number, number, number, number] };
const L_SIDE = { x: -1.47, rot: Math.PI / 2 }, R_SIDE = { x: 1.47, rot: -Math.PI / 2 };
const PANES: Pane[] = [ // 큰 창 둘(부스 A·B)은 김이 서리는 그림 창이라 buildGlass가 따로 만든다
  { ...L_SIDE, z: 0, r: [1.75, 1.0, 2.5, 1.85, 0.06] }, { ...L_SIDE, z: 0, r: [-2.5, 1.0, -1.75, 1.85, 0.06] },
  { ...R_SIDE, z: 0, r: [-2.5, 1.0, -1.75, 1.85, 0.06] }, { ...R_SIDE, z: 0, r: [1.75, 1.0, 2.5, 1.85, 0.06] },
  { x: 0, z: -3.05, rot: 0, r: [-1.12, 1.05, -0.68, 1.75, 0.05] }, { x: 0, z: -3.05, rot: 0, r: [0.68, 1.05, 1.12, 1.75, 0.05] },
];
// 밖에서 보기: 부스 A 큰 창을 통과해 나간 뒤, 열차(객차~기관차) 둘레를 도는 3인칭 시점에 머문다.
const EXIT_WINDOW = new THREE.Vector3(-1.47, 1.36, 0); // 부스 A 큰 창
const WINDOW_INTERIOR = new THREE.Vector3(-0.65, 1.36, 0);
const WINDOW_ARRIVAL = new THREE.Vector3(-1.2, 1.36, 0);
const SEAT_SETTLE_SECONDS = 1.8;
const TRAIN_CENTER = new THREE.Vector3(0, 1.1, 5.0); // 테라스 끝(-4.7) ~ 기관차 앞(14.6)
const TRAIN_RADIUS = 7.6; // 화면에 맞출 열차 크기 (작을수록 가깝게)
const ORBIT_START = { az: -2.2, el: 0.11 }; // 왼쪽 뒤에서 비스듬히: 큰 창·옆창·기관차가 한 화면에
const ORBIT_EL = [0.05, THREE.MathUtils.degToRad(17)];
// 첫 화면 (승차권 뒤): 밖에서 보기보다 멀고 낮은 데서 본다. 열차는 승차권 위쪽에 오도록 화면 높이의 rise만큼 올려 잡는다 (승차권 높이를 알기 전의 값)
const INTRO = { far: 2, el: 0.1, rise: 0.2 };
const X_AXIS = new THREE.Vector3(1, 0, 0);
const TOUR_SHOT_SECONDS = 50;
const TOUR_FADE_SECONDS = 1.2;

// 뒷문 구멍: 폭 ±0.42(문설주 판은 ±0.425), 높이 2.02, 뒷벽 두께 (build_cabin.py의 DOOR)
const DOORWAY = { half: 0.425, y: [0, 2.03], z: [-3.25, -2.9] } as const;

// ── 창 그림 → 별자리 ──
const SKY_DIST = 600;
const RISE = 0.3;        // 그린 자리에서 하늘 위로 떠오르는 각도 (rad)
const SKY_HALF = 0.085;  // 별자리 반지름 (rad, 약 ±5°): 창 너비(약 87°)의 1/4 이하
const MAX_CONSTELLATIONS = 4; // 동시에 하늘에 있는 별자리 수 (넘치면 가장 오래된 것을 재사용)
const PEN_WAIT = 15_000;     // 그리기 시작한 친구의 획을 기다려 주는 시간 (ms). 탭을 닫아도 영영 기다리지 않게
const MAX_STROKES = 48;       // 별자리가 되기 전에 쌓아 두는 획 수 상한 (친구가 보낸 것은 바깥 입력)

export function createCabin(): Cabin {
  const root = new THREE.Group();
  const camera = new THREE.PerspectiveCamera(64, 16 / 9, 0.05, 3000);
  camera.rotation.order = 'YXZ';
  camera.position.copy(SEAT_POS);
  shared.camera = camera;

  let mode: CameraMode = 'seat';
  let yaw = 0, pitch = 0;
  let seatTourYaw = SEAT_TURN;
  let tourTime = 0;
  let tourCut: { time: number; next: CameraMode; done: () => void } | null = null;
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  let canvas: HTMLElement | null = null;
  let drag: { id: number; x: number; y: number } | null = null;
  type Tween = { from: THREE.Vector3; to: THREE.Vector3; y0: number; y1: number; p0: number; p1: number; t: number; dur: number; done: () => void; plain?: boolean };
  let tween: Tween | null = null;
  type Trip = {
    kind: 'exterior' | 'terrace'; t: number; dur: number; dir: 1 | -1;
    curve: THREE.CatmullRomCurve3; seatView: THREE.Quaternion; pathView: THREE.Quaternion; terraceView: THREE.Quaternion;
    orbitReturn?: { az: number; el: number; t: number }; done: () => void;
    home: { az: number; el: number; far: number; rise: number }; // 밖에서 머무는 자리 (탑승할 때는 첫 화면의 먼 자리)
  };
  let trip: Trip | null = null;
  const seatOrigin = SEAT_POS.clone();
  // 자리 8개 (glb의 seat-0..7)와 자리마다 앉는 검은 실루엣 (친구와 함께 탈 때만 보인다)
  const seats: { pos: THREE.Vector3; yaw: number }[] = [];
  const figures: THREE.Mesh[] = [];
  let friends: number[] = [];
  let looks: number[] = [];               // 자리마다 앉은 사람의 모습 (Rider.look)
  let bodies: THREE.BufferGeometry[] = []; // 모습마다 실루엣 하나
  const dress = () => figures.forEach((figure, seat) => { figure.geometry = bodies[looks[seat] ?? 0] ?? bodies[0]; });
  let mySeat = 0;
  const conductor = createConductor();
  root.add(conductor.root);
  let stampListener: (() => void) | undefined;
  const callConductor = new URLSearchParams(location.search).has('cat'); // 개발용: 탑승하자마자 고양이 차장이 온다
  // far: 열차까지 거리의 배수, rise: 열차를 화면 가운데보다 올려 잡는 높이 (화면 높이의 비율). 둘 다 첫 화면에서만 쓴다
  const orbit = { ...ORBIT_START, far: 1, rise: 0 };
  const riseView = new THREE.Quaternion();
  let seated = false; // 한 번이라도 자리에 앉았는가 (탑승하러 날아드는 동안에는 내 실루엣이 아직 없다)
  let introTime = -1; // 0 이상이면 첫 화면 (승차권 뒤에서 달리는 열차)
  let ticketTop = () => innerHeight;
  let introAz: number | undefined;
  const orbitLook = new THREE.Matrix4();
  const orbitView = new THREE.Quaternion();
  let tunnelChase = 0;
  let platformClearance = 0;
  let platformRoofAngle = 0.42;
  let rearDoor: THREE.Object3D | null = null;
  const lanterns: THREE.Object3D[] = [];
  let lookYaw = 0, lookPitch = 0; // 테라스 둘러보기
  const owned = new Set<THREE.Texture>(); // 이 객실이 불러온 텍스처 (dispose 때 해제)
  const texCache = new Map<string, Promise<THREE.Texture>>();
  const pbrTex = (key: string, srgb: boolean) => {
    let p = texCache.get(key);
    if (!p) {
      const url = texUrl(`pbr-${key}`)!;
      p = key.endsWith('-roughness') ? loadScalarMap(url,owned,true) : loadTexture(url,srgb,owned);
      texCache.set(key,p);
    }
    return p;
  };
  const loadPbr = (prefix: string) => Promise.all([
    pbrTex(`${prefix}-basecolor`, true),
    pbrTex(`${prefix}-normal`, false),
    pbrTex(`${prefix}-roughness`, false),
  ]);
  const pbrMats = new Set<THREE.MeshBasicNodeMaterial>();
  let updateExteriorLights: (() => void) | undefined;
  let props: ReturnType<typeof travelProps> | undefined;
  let watchListener: (() => void) | undefined;
  let tapStart: PointerEvent | undefined;
  let updateRunningGear: ReturnType<typeof runningGear> | undefined;
  const sunlight = new THREE.Group();
  const coffeeSteam = new THREE.Group();
  const steamTime = uniform(0);
  const rideMotion = createRideMotion();
  const liquid = uniform(new THREE.Vector3());
  let plume: Stardust | undefined;
  let rain: THREE.Sprite | undefined;
  const snowfall = U.snow;
  const raindrops: THREE.Mesh[] = []; // 창마다 빗방울 한 겹
  let appliedQuality: Quality | undefined;

  /** 탄젠트 공간 법선 맵을 위해 정점 탄젠트를 계산하고 퇴화 정점 0벡터를 방지한다. */
  function ensureTangents(geometry: THREE.BufferGeometry) {
    if (geometry.getAttribute('tangent') || !geometry.index || !geometry.getAttribute('position') || !geometry.getAttribute('normal') || !geometry.getAttribute('uv')) return;
    geometry.computeTangents();
    const tan = geometry.getAttribute('tangent');
    if (!tan) return;
    const arr = tan.array as Float32Array;
    for (let i = 0; i < arr.length; i += 4) {
      if (arr[i] * arr[i] + arr[i + 1] * arr[i + 1] + arr[i + 2] * arr[i + 2] < 1e-6) {
        arr[i] = 1; arr[i + 1] = 0; arr[i + 2] = 0; arr[i + 3] = 1;
      }
    }
  }

  function setQuality(quality: Quality) {
    setEnvQuality(quality);
    const next = Q.value;
    if (appliedQuality === next) return;
    const low = next === "low";
    sunlight.visible = next === "high";
    coffeeSteam.visible = !low;
    if (plume) {
      plume.setQuality(next);
    }
    if (rain) rain.count = low ? 300 : 700;
    for (const material of pbrMats) setToonLow(material, low);
    appliedQuality = next;
  }

  // 앉은 쪽의 큰 창을 쓴다 (창 그림, 밖에서 보기). 위 상수는 왼쪽(부스 A) 기준이고, 오른쪽(부스 B)에 앉으면 x를 뒤집는다
  const rightSide = () => SEAT_POS.x > 0;
  const near = (v: THREE.Vector3) => (rightSide() ? v.clone().setX(-v.x) : v);
  const windowYaw = () => (rightSide() ? -WINDOW_YAW : WINDOW_YAW);
  const orbitStart = () => ({ az: rightSide() ? -ORBIT_START.az : ORBIT_START.az, el: ORBIT_START.el, far: 1, rise: 0 });
  // 김 마스크 (흰색 = 김, 검정 = 닦임). 큰 창마다 하나: 0 = 왼쪽(부스 A), 1 = 오른쪽(부스 B)
  const mists = [0, 1].map(() => {
    const ctx = document.createElement('canvas').getContext('2d')!;
    ctx.canvas.width = 512;
    ctx.canvas.height = Math.round(512 * (BIG.y1 - BIG.y0) / (BIG.x1 - BIG.x0));
    return { ctx, tex: new THREE.CanvasTexture(ctx.canvas), glass: null as THREE.Mesh | null };
  });
  /** 두 창의 김을 한 색으로 덮는다 (처음에, 그리고 다시 서릴 때) */
  function mist(style: string) {
    for (const { ctx, tex } of mists) {
      ctx.fillStyle = style;
      ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
      tex.needsUpdate = true;
    }
  }
  mist('#fff');
  type Line = { right: boolean; points: THREE.Vector2[] }; // 한 획과 그 획을 그은 창
  let strokes: Line[] = [];
  let drawing: (Line & { width: number; last: number; sent: number; start: number }) | null = null;
  let releaseTimer = -1;  // 손 뗀 뒤 흐른 시간
  let regrow = -1;        // 김이 다시 서리기 시작한 뒤 흐른 시간
  let penListener: Parameters<Cabin['onPen']>[0] | undefined;
  const pens = new Map<string, number>(); // 그리는 중인 친구 → 기다려 줄 시한
  const tips = new Map<string, THREE.Vector2>();
  const trail = makeSlot();
  root.add(trail.stars, trail.line);
  trail.opacity.value = .34;
  const sparks: { p: THREE.Vector3; age: number }[] = [];
  function sparkle(point: THREE.Vector2, right: boolean) {
    const glass = mists[Number(right)].glass;
    if (!glass || mode !== 'window' || right !== rightSide()) return;
    const p = new THREE.Vector3(BIG.x0 + point.x * (BIG.x1 - BIG.x0), BIG.y0 + point.y * (BIG.y1 - BIG.y0), 0);
    p.applyMatrix4(glass.matrixWorld).lerp(camera.position, .014);
    if (sparks.length && sparks.at(-1)!.p.distanceTo(p) < .032) return;
    sparks.push({ p, age: 0 });
    if (sparks.length > 10) sparks.shift();
  }
  function fadeSparks(dt: number) {
    if (!sparks.length) return;
    for (const s of sparks) s.age += dt;
    while (sparks.length && sparks[0].age >= .36) sparks.shift();
    trail.stars.visible = sparks.length > 0 && mode === 'window';
    trail.stars.count = sparks.length;
    sparks.forEach(({ p, age }, i) => {
      trail.pos.setXYZ(i, p.x, p.y + age * .044, p.z);
      trail.size.setX(i, .033 * (1 - age / .36));
    });
    trail.pos.needsUpdate = trail.size.needsUpdate = true;
  }
  const slots = Array.from({ length: MAX_CONSTELLATIONS }, makeSlot);
  for (const sl of slots) root.add(sl.stars, sl.line);
  const ray = new THREE.Raycaster();
  ray.layers.set(SPRITE_LAYER); // 창유리는 레이어 1

  const glassUV = (e: PointerEvent): THREE.Vector2 | null => {
    const glass = mists[Number(rightSide())].glass;
    if (!glass || !canvas) return null;
    const r = canvas.getBoundingClientRect();
    ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera);
    const hit = ray.intersectObject(glass, false)[0];
    return hit?.uv ? hit.uv.clone() : null;
  };
  const brush = fingerBrush();
  function paint(a: THREE.Vector2, b: THREE.Vector2, right: boolean, width = 1) {
    const { ctx, tex } = mists[Number(right)];
    brush(ctx, a, b, width);
    tex.needsUpdate = true;
  }

  // 연속된 두 묶음은 끝점 하나를 공유한다. 손을 떼면 예전 탭에도 완성된 획을 보낸다.
  function flushPreview() {
    if (!drawing || drawing.start === drawing.points.length - 1) return;
    const { points, start, right, width } = drawing;
    penListener?.(points.slice(start).map(p => [p.x, p.y]), right, width);
    drawing.start = points.length - 1;
    drawing.sent = drawing.last;
  }

  const down = (e: PointerEvent) => {
    if (tween || trip || tourCut || mode === 'ambient') return;
    tapStart = mode === 'seat' && e.button === 0 && !drag ? e : undefined;
    try { canvas!.setPointerCapture(e.pointerId); } catch { /* 합성 이벤트 등 */ }
    if (mode === 'window') {
      const p = glassUV(e);
      if (!p) return;
      if (drawing || strokes.length >= MAX_STROKES) return;
      drawing = { right: rightSide(), points: [p], width: 1, last: e.timeStamp, sent: e.timeStamp, start: 0 };
      strokes.push(drawing);
      releaseTimer = -1;
      penListener?.([], drawing.right);
      if (regrow >= 0) bakeRegrow();
      paint(p, p, drawing.right);
      sparkle(p, drawing.right);
      drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
    } else {
      drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
    }
  };
  const move = (e: PointerEvent) => {
    if (!drag || e.pointerId !== drag.id) return;
    if (tapStart && Math.hypot(e.clientX - tapStart.clientX, e.clientY - tapStart.clientY) > 6) tapStart = undefined;
    if (mode === 'window' && drawing) {
      const samples = e.getCoalescedEvents?.();
      for (const sample of samples?.length ? samples : [e]) {
        const p = glassUV(sample), last = drawing.points.at(-1)!;
        // 창틀을 벗어났다가 다시 들어올 때 두 지점을 가로지르는 선이 생기지 않게 한다.
        if (!p) { endStroke(); break; }
        if (p.distanceTo(last) < .0025) continue;
        const speed = p.distanceTo(last) * 1000 / Math.max(5, sample.timeStamp - drawing.last);
        const pressure = sample.pointerType === 'mouse' ? .5 : sample.pressure || .5;
        drawing.width = fingerWidth(speed, pressure, drawing.width);
        drawing.last = sample.timeStamp;
        paint(last, p, drawing.right, drawing.width);
        sparkle(p, drawing.right);
        drawing.points.push(p);
        if (drawing.last - drawing.sent >= 65 || drawing.points.length - drawing.start >= 32) flushPreview();
        if (drawing.points.length >= 4096) {
          flushPreview();
          drawing.points = drawing.points.filter((_, i) => i === 0 || i % 2 === 1);
          drawing.start = drawing.points.length - 1;
        }
        if (sample === (samples?.at(-1) ?? e)) rubGlass(speed);
      }
    } else if (mode === 'seat') {
      yaw += (e.clientX - drag.x) * DRAG;
      pitch = THREE.MathUtils.clamp(pitch + (e.clientY - drag.y) * DRAG, -PITCH, PITCH);
    } else if (mode === 'terrace') { // 테라스: 좌우 360°, 위아래 ±30°
      lookYaw += (e.clientX - drag.x) * DRAG;
      lookPitch = THREE.MathUtils.clamp(lookPitch + (e.clientY - drag.y) * DRAG, -PITCH, PITCH);
    } else if (mode === 'exterior') { // 열차 둘레를 돈다 (위아래는 제한)
      orbit.az -= (e.clientX - drag.x) * 0.005;
      orbit.el = THREE.MathUtils.clamp(orbit.el + (e.clientY - drag.y) * 0.004, ORBIT_EL[0], ORBIT_EL[1]);
    }
    drag.x = e.clientX; drag.y = e.clientY;
  };
  const up = (e: PointerEvent) => {
    if (drag?.id !== e.pointerId) return;
    drag = null;
    if (tapStart && e.type === 'pointerup' && mode === 'seat' && !trip && !tween && !tourCut && canvas &&
        Math.hypot(e.clientX - tapStart.clientX, e.clientY - tapStart.clientY) <= 6) {
      const r = canvas.getBoundingClientRect();
      ray.setFromCamera(new THREE.Vector2(2 * (e.clientX - r.left) / r.width - 1, 1 - 2 * (e.clientY - r.top) / r.height), camera);
      if (props?.tap(ray.ray) === 'watch') watchListener?.();
    }
    tapStart = undefined;
    endStroke();
  };
  /** 그리던 획을 끝낸다: 친구에게 보내고, 2초 뒤 별자리로. */
  function endStroke() {
    if (!drawing) return;
    flushPreview();
    penListener?.(drawing.points.map((p) => [p.x, p.y]), drawing.right);
    drawing = null;
    releaseTimer = 0;
  }
  /** 친구가 아직 그리는 중인가 (시한이 지난 펜은 잊는다) */
  function expirePens() {
    if (!pens.size) return;
    const now = performance.now();
    for (const [id, until] of pens) if (until < now) {
      pens.delete(id);
      tips.delete(id);
    }
  }

  /** 그린 획 → 유리 위 별 위치 (약 9cm 간격) */
  function launch() {
    for (const right of [false, true]) launchFrom(right, strokes.filter((line) => line.right === right).map((line) => line.points));
    strokes = [];
  }
  /** 한 창에 그린 획들을 그 창에서 하늘로 */
  function launchFrom(right: boolean, lines: THREE.Vector2[][]) {
    const bigGlass = mists[Number(right)].glass;
    if (!bigGlass || lines.length === 0) return;
    bigGlass.updateMatrixWorld();
    const w = BIG.x1 - BIG.x0, h = BIG.y1 - BIG.y0;
    const pts: THREE.Vector3[] = [];
    const segs: number[] = [];
    for (const s of lines) {
      let last: THREE.Vector3 | null = null;
      let acc = 0;
      s.forEach((p, i) => {
        const wp = new THREE.Vector3(BIG.x0 + p.x * w, BIG.y0 + p.y * h, 0).applyMatrix4(bigGlass!.matrixWorld);
        if (last) acc += wp.distanceTo(last);
        if (!last || acc > 0.09 || i === s.length - 1) {
          if (last && pts.length) segs.push(pts.length - 1, pts.length);
          pts.push(wp);
          acc = 0;
        }
        last = wp;
      });
    }
    if (pts.length < 2) return;
    const cam = WINDOW_POS.clone(); // 그리는 자리(그 창 앞) 기준: 어느 자리에서 보든, 친구가 그린 것도 같은 하늘에 뜬다
    if (right) cam.x = -cam.x;
    const center = pts.reduce((a, p) => a.add(p), new THREE.Vector3()).divideScalar(pts.length).sub(cam).normalize();
    const axis = center.clone().cross(new THREE.Vector3(0, 1, 0)).normalize();
    // 하늘 위 자리: 가운데 방향을 위로 RISE만큼, 모양은 각도 반지름 SKY_HALF 안으로 줄인다
    const up = center.clone().applyAxisAngle(axis, RISE);
    const dirs = pts.map((p) => p.clone().sub(cam).normalize());
    const span = Math.max(...dirs.map((d) => d.angleTo(center)), 1e-3);
    const k = Math.min(1, SKY_HALF / span);
    const to = dirs.map((d) => d.clone().sub(center).multiplyScalar(k).applyAxisAngle(axis, RISE).add(up).normalize());
    // 빈 칸 또는 가장 오래된 칸을 쓴다
    const slot = slots.reduce((best, sl) => (sl.t < 0 ? sl : best.t < 0 ? best : sl.t > best.t ? sl : best), slots[0]);
    const n = Math.min(pts.length, MAX_STARS);
    slot.from = pts.slice(0, n);
    slot.to = to.slice(0, n);
    slot.cam.copy(cam);
    slot.n = n;
    slot.t = 0;
    const idx = slot.line.geometry.index!;
    const segN = Math.min(segs.length, MAX_STARS * 4) & ~1;
    let m = 0;
    for (let i = 0; i < segN; i += 2) if (segs[i] < n && segs[i + 1] < n) { idx.setX(m++, segs[i]); idx.setX(m++, segs[i + 1]); }
    idx.needsUpdate = true;
    slot.line.geometry.setDrawRange(0, m);
    slot.stars.count = n;
    slot.stars.visible = slot.line.visible = true;
    placeSlot(slot);
  }

  const tmpDir = new THREE.Vector3(), tmpP = new THREE.Vector3();
  /** 날아가는 동안만 위치를 다시 계산한다 */
  function placeSlot(c: Slot) {
    const fly = THREE.MathUtils.smootherstep(c.t, 0.5, 3.0);
    const pulse = 1 + 0.6 * Math.sin(Math.min(c.t, 0.5) * Math.PI * 2);
    const lp = c.line.geometry.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < c.n; i++) {
      const p = c.from[i];
      const d0 = p.distanceTo(c.cam);
      tmpDir.copy(p).sub(c.cam).normalize().lerp(c.to[i], fly).normalize(); // 멀어지며 작게 모여 하늘 위로
      const dist = d0 * Math.pow(SKY_DIST / d0, fly);
      tmpP.copy(tmpDir).multiplyScalar(dist).add(c.cam);
      c.pos.setXYZ(i, tmpP.x, tmpP.y, tmpP.z);
      c.size.setX(i, 0.055 * (dist / d0) * (1 - 0.65 * fly) * pulse);
      lp.setXYZ(i, tmpP.x, tmpP.y, tmpP.z);
    }
    c.pos.needsUpdate = c.size.needsUpdate = lp.needsUpdate = true;
  }

  function updateConstellations(dt: number) {
    for (const c of slots) {
      if (c.t < 0) continue;
      c.t += dt;
      // 0~0.5초: 유리 위에서 빛남, 0.5~3초: 하늘로 날아감, ~63초: 별자리로 남음, 3초 동안 사라짐
      if (c.t <= 3.1) placeSlot(c);
      const glowIn = THREE.MathUtils.smoothstep(c.t, 0, 0.4);
      const out = 1 - THREE.MathUtils.smoothstep(c.t, 63, 66);
      c.opacity.value = glowIn * out * (c.t > 3 ? 0.75 : 1.2);
      if (c.t > 66) {
        c.t = -1;
        c.stars.visible = c.line.visible = false;
      }
    }
  }

  const regrowTau = () => THREE.MathUtils.clamp(10 + (env.temperature - 8) * 0.3, 5, 15);
  /** 다시 서리던 중에 새로 그리기 시작하면, 그때까지의 서림을 마스크에 한 번 굽고 이어 그린다 */
  function bakeRegrow() {
    mist(`rgba(255,255,255,${fogRegrow.value})`);
    fogRegrow.value = 0;
    regrow = -1;
  }

  function updateFog(dt: number) {
    fadeSparks(dt);
    expirePens();
    if (releaseTimer >= 0 && !drawing) {
      releaseTimer += dt;
      if (releaseTimer >= 2 && !pens.size) { // 모두 손 떼고 2초 → 선이 빛나며 날아간다, 김이 다시 서리기 시작
        releaseTimer = -1;
        launch();
        regrow = 0;
      }
    }
    if (regrow >= 0) {
      regrow += dt;
      // 기온이 낮을수록 빨리 서린다: 약 10초(8°C), 6초(-5°C), 14초(25°C).
      // 진행도는 시간으로만 계산해 셰이더에 넘긴다 (프레임 수·8비트 반올림과 무관). 끝나면 마스크를 한 번만 리셋.
      const tau = regrowTau();
      fogRegrow.value = Math.min(1, (1 - Math.exp((-3 * regrow) / tau)) / (1 - Math.exp(-3)));
      if (regrow >= tau) {
        mist('#fff');
        fogRegrow.value = 0;
        regrow = -1;
      }
    }
  }

  /** 뒷문 열림 0..1 (경첩 기준 바깥으로 약 100°) */
  function setDoor(open: number) {
    if (rearDoor) rearDoor.rotation.z = open * 1.75;
  }
  /** 테라스 등불: 바람 세기에 따라 흔들린다 */
  function swayLanterns() {
    const w = THREE.MathUtils.clamp(env.wind / 10, 0.03, 1);
    lanterns.forEach((o, i) => {
      o.rotation.x = Math.sin(env.time * (1.7 + i * 0.3) + i) * 0.12 * w;
      o.rotation.z = Math.sin(env.time * (1.3 + i * 0.2) + i * 2) * 0.08 * w;
    });
  }

  async function loadLightmap(url: string, color = false) {
    const map = color ? await loadTexture(url,true,owned) : await loadScalarMap(url,owned,false);
    map.wrapS = map.wrapT = THREE.ClampToEdgeWrapping;
    map.flipY = false; // glTF UV는 위가 0
    return texture(map, uv(1));
  }

  async function buildInterior() {
    const [
      cat, people, gltf, ao, lamp,
      [panel, panelN, panelR],
      [trim, trimN, trimR],
      [floor, floorN, floorR],
      [leather, leatherN, leatherR],
      [carpet, carpetN, carpetR],
      [ceiling, ceilingR],
      [brass, brassN, brassR],
    ] = await Promise.all([
      gltfLoader.loadAsync(conductorUrl), gltfLoader.loadAsync(ridersUrl),
      gltfLoader.loadAsync(cabinUrl), loadLightmap(aoUrl), loadLightmap(lampUrl, true),
      loadPbr('wood-panel'), loadPbr('wood-trim'), loadPbr('wood-floor'),
      loadPbr('leather'), loadPbr('cabin-carpet'),
      Promise.all([pbrTex('cabin-ceiling-basecolor', true), pbrTex('cabin-ceiling-roughness', false)]),
      loadPbr('brass'),
    ]);
    const lamps = lampsOf(gltf.scene);
    const tex = (t: THREE.Texture, meters: number) => texture(t, uv().div(meters)).rgb;
    const texR = (t: THREE.Texture, meters: number) => texture(t, uv().div(meters)).r;
    const shading = { lamps, interior: true, continuous: true };
    const base = { ...shading, ao: ao.r, lampMap: lamp.rgb.mul(4) }; // 베이크의 -2스톱 복원
    const woodAge = mx_noise_float(positionWorld.mul(vec3(2.8, .48, 2.8))).mul(.13).add(1);
    const exposed = smoothstep(.63, .96, ao.r);
    const trimOpts = {
      albedo: tex(trim, 0.7).mul(rgb(0xefd3a6)).mul(woodAge),
      normal: tex(trimN, 0.7), normalScale: 0.8, roughness: texR(trimR, 0.7), gloss: 0.18, shininess: 26,
    };
    // Four recessed buttons per backrest. Distances are in cabin metres.
    const cushion = positionWorld;
    const dx = cushion.x.abs().sub(.89).abs().sub(.212);
    const dy = cushion.y.sub(.75).abs().sub(.115);
    const front = smoothstep(.88, .894, cushion.z.abs()).oneMinus()
      .mul(smoothstep(.48, .56, cushion.y)).mul(normalWorld.z.abs());
    const fold = smoothstep(.012, .084, vec2(dx, dy).length()).oneMinus().mul(front);
    const crease = smoothstep(.001, .018, dx.abs().sub(dy.abs()).abs()).oneMinus().mul(fold);
    const rubbed = exposed.mul(smoothstep(.32, .62, cushion.y).oneMinus().mul(.43).add(.34));
    const grainWear = mx_noise_float(cushion.mul(vec3(5,12,7))).mul(.12).add(.88);
    const polish = rubbed.mul(grainWear).mul(fold.oneMinus());
    const hide = mix(rgb(0x692e21), tex(leather, .54), .66)
      .mul(polish.mul(.46).add(1)).mul(fold.mul(.45).add(crease.mul(.28)).oneMinus());
    const cupCenter = uniform(new THREE.Vector3());
    const radial = positionWorld.xz.sub(cupCenter.xz);
    const ripple = sin(radial.length().mul(490).sub(liquid.z.mul(5))).mul(liquid.y);
    const slope = radial.mul(30).mul(ripple);
    const coffeeNormal = normalWorld.add(vec3(slope.x.sub(liquid.x), 0, slope.y)
      .mul(smoothstep(.5, .95, normalWorld.y))).normalize();
    const mats: Record<string, THREE.Material> = {
      wall: toon({
        ...base, albedo: tex(panel, 1.2).mul(rgb(0xad876c)).mul(woodAge),
        normal: tex(panelN, 1.2), normalScale: 0.85, roughness: texR(panelR, 1.2).mul(woodAge).sub(exposed.mul(.08)).max(.27), gloss: .19, shininess: 24,
      }),
      trim: toon({ ...base, ...trimOpts }),
      leather: toon({
        ...base, albedo: hide,
        normal: tex(leatherN, .54), normalScale: .68, roughness: texR(leatherR, .54).add(fold.mul(.18)).sub(polish.mul(.15)).max(.24), gloss: .34, shininess: 22, rim: 0.08,
      }),
      brass: toon({
        ...base, albedo: mix(rgb(0xc6954f), tex(brass, .3), .43).mul(exposed.mul(.27).add(.73)),
        normal: tex(brassN, 0.3), normalScale: 0.65, roughness: texR(brassR, 0.3),
        metal: true, gloss: .83, shininess: 28, glossColor: rgb(0xfff2cc), rim: 0.15,
      }),
      ceiling: toon({
        ...base, albedo: mix(rgb(0xd8c49a), tex(ceiling, 0.85), 0.65),
        roughness: texR(ceilingR, 0.85), gloss: 0.05, shininess: 14,
      }),
      floor: toon({
        ...base, albedo: tex(floor, 1.0).mul(rgb(0xbc8258)),
        normal: tex(floorN, 1.0), normalScale: 0.9, roughness: texR(floorR, 1.0), gloss: 0.16, shininess: 22,
      }),
      carpet: toon({
        ...base, albedo: mix(rgb(0x5a1e1c), tex(carpet, 0.35), 0.75),
        normal: tex(carpetN, 0.35), normalScale: 0.75, roughness: texR(carpetR, 0.35), gloss: 0.04, shininess: 10,
      }),
      coffee: toon({ ...base, albedo: rgb(0x2a160c), surfaceNormal: coffeeNormal, roughness: float(.18), gloss: .32, shininess: 40 }), // 찻잔 속 커피 (build_cabin.py)
      paper: toon({ ...base, albedo: rgb(0xeee4cc) }),
      book: toon({ ...base, albedo: mix(rgb(0x172d3a), tex(leather, .31), .14), roughness: texR(leatherR, .31), gloss: .12 }),
      suitcase: toon({
        ...base, albedo: tex(leather, 0.4).mul(rgb(0xc88e60)),
        normal: tex(leatherN, 0.4), normalScale: 0.75, roughness: texR(leatherR, 0.4), gloss: 0.3, shininess: 20, rim: 0.08,
      }),
      lamp: glow(0xffc77a, 6),
      doorGlass: frostedDoor(),
    };
    for (const m of Object.values(mats)) if (m instanceof THREE.MeshBasicNodeMaterial) pbrMats.add(m);
    // GLB meshes may have baked transforms. Apply displacement in cabin space.
    const vertex = modelWorldMatrix.mul(vec4(positionGeometry, 1)).xyz;
    const offset = (delta: THREE.Node<'vec3'>) => positionGeometry.add(modelWorldMatrixInverse.mul(vec4(delta, 0)).xyz);
    const flex = smoothstep(2.43, 2.6, vertex.y).oneMinus().mul(smoothstep(2.2, 2.4, vertex.y));
    (mats.lamp as THREE.MeshBasicNodeMaterial).positionNode = offset(vec3(U.domeShift.mul(flex), 0, 0));
    const height = vertex.x.sub(cupCenter.x).mul(liquid.x);
    (mats.coffee as THREE.MeshBasicNodeMaterial).positionNode = offset(vec3(0, height, 0));
    const shadeY = positionWorld.y;
    const wallLight = smoothstep(.0, .082, shadeY.sub(1.635).abs()).oneMinus();
    const domeLight = smoothstep(2.43, 2.6, shadeY).oneMinus();
    const diffuser = mix(wallLight, domeLight, smoothstep(1.8, 2.3, shadeY));
    const glassVein = mx_noise_float(positionWorld.mul(64)).mul(.055).add(1);
    (mats.lamp as THREE.MeshBasicNodeMaterial).colorNode = mix(rgb(0xffae54), rgb(0xffdfaa), diffuser)
      .mul(U.lamp.mul(diffuser.mul(1.74).add(.96)).add(.29)).mul(glassVein);
    const steam = new THREE.SpriteNodeMaterial({ transparent: true, depthWrite: false });
    const x = uv().x.sub(0.5), rise = uv().y;
    const wisp = (offset: number, phase: number, speed: number) => {
      const flow = rise.mul(3.4).sub(steamTime.mul(speed));
      const drift = mx_noise_float(vec2(flow, phase)).mul(rise.mul(0.31).add(0.035));
      const width = rise.mul(0.20).add(0.049);
      const distance = x.sub(offset).sub(drift).div(width);
      const softness = distance.mul(distance).mul(-2.1).exp();
      const density = mx_noise_float(vec2(flow.mul(1.65).add(phase), x.mul(2).add(phase)));
      return softness.mul(smoothstep(-0.46, 0.33, density).mul(0.92).add(0.08));
    };
    steam.colorNode = mix(rgb(0xfffbf6), rgb(0xffead0), U.lamp.mul(0.55));
    steam.opacityNode = wisp(-0.073, 1.4, 0.76).add(wisp(0.105, 5.7, 1.12).mul(0.74))
      .mul(smoothstep(0, 0.23, rise)).mul(smoothstep(0.31, 1, rise).oneMinus())
      .mul(smoothstep(0.32, 0.5, abs(x)).oneMinus()).mul(mix(0.20, 0.115, U.day));
    for (const o of meshesOf(gltf.scene)) {
      ensureTangents(o.geometry);
      const old = o.material as THREE.Material;
      if (old.name === 'coffee') {
        const surface = new THREE.Box3().setFromObject(o);
        const sprite = new THREE.Sprite(steam);
        surface.getCenter(sprite.position);
        cupCenter.value.copy(sprite.position);
        sprite.position.y = surface.max.y;
        sprite.center.set(0.5, 0);
        sprite.scale.set(0.16, 0.23, 1);
        sprite.layers.set(SPRITE_LAYER);
        sprite.renderOrder = 5.75; // 유리와 빗방울 뒤에 합성하고, 앞쪽 실루엣은 김을 가린다.
        coffeeSteam.add(sprite);
      }
      o.material = mats[old.name] ?? mats.wall;
      old.dispose();
    }
    // 내 자리(seat-0)와 처음 시선, 뒷문 경첩
    const seat = gltf.scene.getObjectByName('seat-0');
    if (seat) {
      seat.getWorldPosition(SEAT_POS);
      seatOrigin.copy(SEAT_POS);
      yaw = ((seat.userData as { yaw?: number }).yaw ?? 0) + SEAT_TURN;
      seatTourYaw = yaw;
      pitch = -0.14; // 탁자·찻잔이 들어오게 살짝 내려다본다
    }
    rearDoor = gltf.scene.getObjectByName('door_rear') ?? null;
    // 뒷문 문설주: 안쪽 벽과 바깥 차체 사이(두께 15cm)에 옆면이 없어서, 테라스에서 돌아보면 그 틈으로 객실이 비치고
    // 문틀 몰딩만 통로에 막대처럼 떠 보였다 → 구멍의 양옆과 위를 판으로 막는다 (문 구멍 ±0.42 × 2.02, build_cabin.py의 DOOR)
    const jambMat = toon({ ...shading, ...trimOpts });
    pbrMats.add(jambMat);
    for (const [x, y, turnY, turnX, w, h] of [[-0.425, 1.01, 1, 0, 0.15, 2.04], [0.425, 1.01, -1, 0, 0.15, 2.04], [0, 2.025, 0, 1, 0.85, 0.15]]) {
      const jambGeo = new THREE.PlaneGeometry(w, h);
      ensureTangents(jambGeo);
      const jamb = new THREE.Mesh(jambGeo, jambMat);
      jamb.position.set(x, y, -3.045);
      jamb.rotation.set(turnX * Math.PI / 2, turnY * Math.PI / 2, 0); // 구멍 안쪽을 보게
      root.add(jamb);
    }
    const dark = riderMaterial();
    conductor.wear(cat);
    bodies = [0, 1].map((look) => (people.scene.getObjectByName(`rider-${look}`) as THREE.Mesh).geometry);
    for (let i = 0, node; (node = gltf.scene.getObjectByName(`seat-${i}`)); i++) {
      const pos = node.getWorldPosition(new THREE.Vector3());
      const yaw = (node.userData as { yaw?: number }).yaw ?? 0;
      seats.push({ pos, yaw });
      const figure = new THREE.Mesh(bodies[0], dark);
      figure.position.set(pos.x, 0, pos.z);
      figure.rotation.y = yaw;
      figure.visible = false;
      figure.renderOrder = 6; // 창유리(5) 다음에 그린다 (rider.ts)
      figures.push(figure);
      root.add(figure);
    }
    dress();
    props = travelProps(lamps, owned);
    root.add(gltf.scene, coffeeSteam, cabinDetails(lamps), props.group);
  }

  async function buildExterior() {
    const [
      gltf, ao,
      [body, bodyN, bodyR],
      [brass, brassN, brassR],
      [iron, ironN, ironR],
      [roof, roofN, roofR],
      [floor, floorN, floorR],
    ] = await Promise.all([
      gltfLoader.loadAsync(trainUrl), loadLightmap(trainAoUrl),
      loadPbr('train-body'), loadPbr('brass'), loadPbr('iron'), loadPbr('roof'), loadPbr('wood-floor'),
    ]);
    updateRunningGear = runningGear(gltf.scene, LOOP);
    const moon = new THREE.DirectionalLight(0xbacaff);
    const terraces = lampsOf(gltf.scene).map(({ pos, range, power }) => {
      const lamp = new THREE.PointLight(0xffbf79, 0, range);
      lamp.position.copy(pos);
      return { lamp, power };
    });
    const chimney = new THREE.Vector3(0, 3, 12.6);
    gltf.scene.updateMatrixWorld(true);
    gltf.scene.getObjectByName('P_chimney')?.getWorldPosition(chimney);
    const chimneyLight = new THREE.PointLight(0xffd57a, 0, 16);
    chimneyLight.position.copy(chimney).add(new THREE.Vector3(0, 1.2, -1.8));
    const plumePulse = uniform(1);
    const exteriorLights = lights([trainSun, moon, head, chimneyLight, ...terraces.map(({ lamp }) => lamp)]);
    root.add(trainSun, trainSun.target, moon, moon.target, head, head.target, chimneyLight, ...terraces.map(({ lamp }) => lamp));

    const beamLength = 9;
    const beamGeometry = new THREE.ConeGeometry(1.65, beamLength, 24, 1, true)
      .rotateX(-Math.PI / 2).translate(0, 0, beamLength / 2);
    const haze = new THREE.MeshBasicNodeMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.BackSide,
    });
    const beamDepth = positionLocal.z.div(beamLength);
    haze.colorNode = rgb(0xffe3ba).mul(trainNightLight)
      .mul(U.fog.mul(0.065).add(U.rain.mul(0.025)).add(0.008))
      .mul(smoothstep(0, 0.12, beamDepth)).mul(smoothstep(1, 0.1, beamDepth));
    const beam = new THREE.Mesh(beamGeometry, haze);
    beam.layers.set(SPRITE_LAYER);
    beam.visible = false;
    root.add(beam);

    updateExteriorLights = () => {
      updateTrainSun(Q.value, cameraEffects.outside);
      const dir = U.moonDir.value;
      moon.position.copy(dir);
      const moonHeight = cameraEffects.outside ? THREE.MathUtils.smoothstep(dir.y, 0, 0.22) * 1.1 : Math.max(dir.y, 0) * 0.85;
      moon.intensity = moonHeight * U.moonIllum.value * (1 - U.tunnel.value) * (1 - U.day.value) * (1 - U.cloud.value * 0.8);
      for (const { lamp, power } of terraces) lamp.intensity = power * U.lamp.value * 11;
      head.intensity = 7 + U.lamp.value * 48;
      const night = trainNightLight.value;
      plumePulse.value = 1 + Math.sin(time.value * 1.7) * 0.12 * night;
      if (plume) plume.arrival.visible = U.arrivalAge.value < 3.88;
      const flare = Math.sin(Math.PI * Math.min(1, U.arrivalAge.value / 2.4));
      chimneyLight.position.z = chimney.z - .25 - 1.55 * U.rolling.value;
      chimneyLight.intensity = (16 + 12 * flare) * plumePulse.value * night;
      beam.visible = night > 0 && Q.value !== 'low';
    };

    const P = positionWorld;
    const speckle = mx_noise_float(P.mul(7)).mul(0.5).add(0.5);
    const grime = speckle.mul(mix(0.6, 1, ao.r.oneMinus()));
    const dust = smoothstep(-.65, .45, P.y).oneMinus().mul(grime);
    const soot = smoothstep(.3, 2.2, P.sub(vec3(chimney.x, chimney.y - .7, chimney.z)).length()).oneMinus().mul(grime);
    const dirt = (color: THREE.Node<'vec3'>, amount: THREE.Node<'float'>, tint: number) =>
      mix(color, rgb(tint), amount);
    const standard = (
      color: THREE.Node<'vec3'>, rough: THREE.Node<'float'>, metalness: number,
      normal?: ReturnType<typeof normalMap>,
    ) => {
      const m = new TrainMaterial({ metalness });
      m.lightsNode = exteriorLights;
      m.colorNode = color;
      m.aoNode = ao.r.pow(1.35);
      // 빗물은 위로 드러난 면에 주로 고인다.
      const wet = smoothstep(.08, .85, normalWorld.y).mul(U.rain).mul(snowfall.oneMinus());
      m.roughnessNode = mix(max(rough, .23), float(.17), wet.mul(.78));
      if (normal) m.normalNode = normal;
      m.outputNode = vec4(outdoorFog(output.rgb), 1);
      return m;
    };
    const tex = (t: THREE.Texture, meters: number) => texture(t, uv().div(meters));
    const bump = (t: THREE.Texture, meters: number, scale: number) => normalMap(tex(t, meters).rgb, vec2(scale));
    // 차체 아래는 먼지, 창 아래쪽에는 세로로 흐른 물자국이 남는다.
    const streaks = mx_noise_float(P.mul(vec3(24, 1.7, 24))).mul(.5).add(.5);
    const runoff = smoothstep(-.14, .88, P.y).oneMinus().mul(streaks);
    const boiler = smoothstep(9.06, 9.16, P.z);
    const pits = mx_noise_float(P.mul(82)).mul(.5).add(.5);
    const chipped = smoothstep(.52, .79, pits).mul(ao.r.oneMinus().mul(.65).add(runoff.mul(.45)));
    const enamel = mix(rgb(0x103a32), rgb(0x21493e), speckle.mul(.38).add(.26));
    const tarnish = smoothstep(.34, .83, grime.add(ao.r.oneMinus().mul(.42)));
    const plank = tex(body, 0.55).rgb.mul(rgb(0x94acaa)).mul(runoff.mul(-.36).add(1));
    const brassColor = mix(mix(rgb(0xc39c5f), tex(brass, .3).rgb, .44), rgb(0x516654), tarnish.mul(.47));
    // The hot smokebox gathers soot above the door. Recesses retain oxide,
    // while exposed fittings pick up tighter highlights than the cast shell.
    const smokebox = smoothstep(13.18,13.39,P.z).mul(smoothstep(.24,.55,P.y));
    const carbon = smokebox.mul(smoothstep(.57,2.02,P.y)).mul(streaks.mul(.44).add(.56));
    const oxide = smoothstep(.34,.76,grime.add(ao.r.oneMinus().mul(.31))).mul(.34);
    const ironBase = mix(rgb(0x77757a),tex(iron,.5).rgb,.42);
    const ironColor = mix(ironBase,rgb(0x71472f),oxide).mul(carbon.mul(-.41).add(1));
    const winGlow = glow(0xffc070, 3);
    const view = cameraPosition.sub(P).normalize();
    const paneReflection = view.negate().reflect(normalWorld);
    const paneSky = mix(U.horizon, U.zenith, smoothstep(-.12, .78, paneReflection.y));
    const angle = normalWorld.dot(view).abs().oneMinus().pow(4);
    const shade = smoothstep(1.48, 1.98, P.y).mul(.58).oneMinus();
    const cabLight = rgb(0xffbb72).mul(U.lamp.mul(1.42).add(.09)).mul(shade);
    winGlow.colorNode = mix(cabLight, paneSky, angle.mul(.56).add(U.day.mul(.36)).add(.09));
    const lantern = glow(0xffc77a, 5);
    const facingGlass = normalWorld.dot(cameraPosition.sub(positionWorld).normalize()).abs();
    const grainGlass = mx_noise_float(positionWorld.mul(118)).mul(.07).add(1);
    const diffuser = mix(rgb(0xb47938), rgb(0xffebc6), facingGlass.pow(.68));
    lantern.colorNode = diffuser.mul(U.lamp.mul(2.7).add(.39)).mul(grainGlass)
      .add(U.sky.mul(facingGlass.oneMinus().pow(3)).mul(.41));
    const paint = mix(mix(plank, enamel, boiler), rgb(0x77523a), chipped);
    const bodyPaint = standard(dirt(paint, dust.mul(.26).add(soot.mul(.27)), 0x51483e),
      tex(bodyR, .55).r.mul(.54).add(boiler.mul(streaks).mul(.105)).add(dust.mul(.22)).add(chipped.mul(.32)), .16, bump(bodyN, .55, .46));
    bodyPaint.metalnessNode = boiler.mul(.19).add(.16).add(chipped.mul(.42));
    const coal = standard(rgb(0x252321), mix(float(0.45), float(0.84), speckle), 0);
    // 셀마다 알갱이 위치·색·위상을 고정하고, AO가 낮은 틈에는 옅은 청록빛을 더한다.
    const grains = P.mul(31);
    const seed = mx_cell_noise_float(grains);
    const grainCenter = vec3(seed, seed.mul(7).fract(), seed.mul(17).fract()).mul(0.42).add(0.29);
    const grain = smoothstep(0.12, 0.27, grains.fract().sub(grainCenter).length()).oneMinus()
      .mul(smoothstep(0.62, 0.70, seed.mul(19).fract()));
    const coalPulse = sin(time.mul(0.73)).mul(trainNightLight).mul(0.10).add(1);
    const twinkle = sin(time.mul(mix(0.42, 0.88, seed)).add(seed.mul(Math.PI * 2))).mul(0.24).add(0.76).mul(coalPulse);
    const cyan = rgb(0x9ee5ff);
    const whiteGold = mix(rgb(0xffffff), rgb(0xffd57a), smoothstep(0.935, 0.97, seed));
    const color = mix(cyan, whiteGold, smoothstep(0.83, 0.91, seed));
    const cracks = smoothstep(0.16, 0.58, ao.r).oneMinus().mul(mix(0.42, 1, speckle));
    coal.emissiveNode = color.mul(grain).mul(twinkle).mul(mix(2.15, 0.48, U.day))
      .add(cyan.mul(cracks).mul(mix(0.14, 0.035, U.day)));
    const brassPaint = standard(dirt(brassColor, soot.mul(0.45), 0x514539),
      tex(brassR, .3).r.mul(.73).add(soot.mul(.22)).add(tarnish.mul(.19)), 1, bump(brassN, 0.3, 0.33));
    // Dust collects along the standing seams and the lip of the arched roof.
    const seamDistance = P.z.div(1.4).fract().sub(.5).abs().mul(1.4).min(P.z.abs().sub(3.19).abs());
    const seam = smoothstep(.015,.145,seamDistance).oneMinus().mul(smoothstep(3.28,3.36,P.z.abs()).oneMinus());
    const rim = smoothstep(1.28,1.66,P.x.abs());
    const deposits = seam.mul(.46).add(rim.mul(.52)).mul(streaks).add(grime.mul(.22));
    const mats = {
      body: bodyPaint,
      brass: brassPaint,
      roof: standard(dirt(tex(roof, 1).rgb.mul(vec3(.78,.76,.68)), deposits.add(soot.mul(.3)).min(.92), 0x382e24),
        tex(roofR, 1).r.mul(.59).add(deposits.mul(.31)), .42, bump(roofN, 1, .63)),
      iron: standard(dirt(ironColor, dust.mul(0.28).add(soot.mul(0.24)), 0x57473c),
        tex(ironR,.5).r.mul(.73).add(dust.mul(.15)).add(oxide.mul(.33)).add(carbon.mul(.19)).min(.94), 1, bump(ironN, 0.5, 0.45)),
      wheel: standard(dirt(ironColor.mul(0.68), dust.mul(0.5), 0x695641),
        tex(ironR, 0.5).r.mul(0.8).add(dust.mul(0.24)), 1, bump(ironN, 0.5, 0.38)),
      coal,
      deck: standard(tex(floor, 1).rgb.mul(rgb(0xe7cfb5)), tex(floorR, 1).r, 0, bump(floorN, 1, 0.5)),
      railing: standard(brassColor.mul(0.87), tex(brassR, 0.3).r.mul(0.86), 1, bump(brassN, 0.3, 0.32)),
      window: winGlow,
      headlamp: glow(0xfff0c8, 6),
      lantern,
    };
    const powder = smoothstep(.56, 1.04, normalWorld.y.add(speckle.mul(.23)))
      .mul(snowfall).mul(U.rain).mul(.94);
    mats.roof.colorNode = mix(mats.roof.colorNode as THREE.Node<'vec3'>, rgb(0xe9f1fa), powder);
    mats.roof.roughnessNode = mix(mats.roof.roughnessNode as THREE.Node<'float'>, .93, powder);
    mats.roof.metalnessNode = powder.oneMinus().mul(.42);
    // 불 켜진 객차 옆창 바로 둘레에만 닿는 따뜻한 빛.
    const alongWindows = max(
      smoothstep(BIG.x1 + 0.32, BIG.x1, abs(P.z)),
      smoothstep(0.66, 0.31, abs(abs(P.z).sub(2.125))),
    );
    const windowSpill = alongWindows.mul(smoothstep(0.5, 0.99, P.y)).mul(smoothstep(2.32, 1.85, P.y))
      .mul(smoothstep(1.22, 1.47, abs(P.x))).mul(U.lamp).mul(U.day.oneMinus()).mul(trainExteriorView);
    const rodSteel = standard(tex(iron, .42).rgb.mul(.43).add(vec3(.23, .225, .21)),
      tex(ironR, .42).r.mul(.44).add(.12), .84, bump(ironN, .42, .22));
    const rodName = /^gear_(main|coupling|slider)_/;
    const coalBounds = new THREE.Box3();
    for (const ob of meshesOf(gltf.scene)) {
      ensureTangents(ob.geometry);
      const old = ob.material as THREE.Material;
      const link = rodName.test(ob.name) || rodName.test(ob.parent?.name ?? '');
      ob.material = link && old.name === 'iron' ? rodSteel : mats[old.name as keyof typeof mats] ?? mats.body;
      if (ob.material instanceof TrainMaterial) {
        ob.receiveShadow = true;
        // 흔들리는 랜턴은 정적인 차체 그림자에서 제외한다.
        ob.castShadow = !ob.parent?.name.startsWith('sway_');
      }
      if (old.name === 'headlamp') {
        const bounds = new THREE.Box3().setFromObject(ob);
        bounds.getCenter(head.position);
        head.position.z = bounds.max.z + 0.03;
        head.target.position.copy(head.position).add(new THREE.Vector3(0, -0.23, 1));
        aimHeadlamp();
        beam.position.copy(head.position);
        beam.lookAt(head.target.position);
      }
      if (old.name === 'coal') coalBounds.expandByObject(ob);
      old.dispose();
    }
    // 새 부속에는 GLB의 AO 아틀라스 좌표가 없다. 모두 한 메시로 묶어 그린다.
    const steel = new TrainMaterial({ color: 0x52606a, metalness: .74, roughness: .36 });
    steel.lightsNode = exteriorLights;
    steel.outputNode = vec4(outdoorFog(output.rgb), 1);
    const tyre = new TrainMaterial({ color: 0x93918b, metalness: .85, roughness: .29 });
    tyre.lightsNode = exteriorLights;
    tyre.outputNode = vec4(outdoorFog(output.rgb), 1);
    const railBounce = vec3(.024, .031, .046).mul(trainNightLight);
    tyre.emissiveNode = railBounce;
    rodSteel.emissiveNode = railBounce.mul(.86);
    driverDetails(gltf.scene, tyre);
    const seams = new THREE.Mesh(roofDetails(), steel);
    seams.castShadow = seams.receiveShadow = true;
    const pipes = new THREE.Mesh(boilerDetails(), steel);
    pipes.castShadow = pipes.receiveShadow = true;
    const bronze = new TrainMaterial({ color: 0x997647, metalness: .82, roughness: .38 });
    bronze.lightsNode = exteriorLights;
    bronze.outputNode = vec4(outdoorFog(output.rgb), 1);
    const panels = new THREE.Mesh(coachPanels(), bronze);
    panels.receiveShadow = true;
    const chassis = new THREE.Mesh(chassisDetails(), steel);
    chassis.castShadow = chassis.receiveShadow = true;
    gltf.scene.add(seams, pipes, panels, chassis);
    const coalCenter = coalBounds.getCenter(new THREE.Vector3());
    const coalSpill = rgb(0x86e7df).mul(trainNightLight).mul(coalPulse).mul(0.15)
      .mul(smoothstep(3.2, 0.8, P.sub(vec3(coalCenter.x, coalCenter.y, coalCenter.z)).length()))
      .mul(smoothstep(coalCenter.y - 0.65, coalCenter.y - 0.05, P.y));
    bodyPaint.emissiveNode = plank.mul(vec3(0.46, 0.28, 0.11)).mul(windowSpill).add(coalSpill);
    brassPaint.emissiveNode = coalSpill;
    // 객차 지붕과 환기구의 차가운 밤하늘 반사.
    const skylight = U.horizon.mul(trainNightLight).mul(normalWorld.y.max(0)).mul(.085);
    steel.emissiveNode = skylight;
    mats.roof.emissiveNode = skylight.mul(ao.r);
    gltf.scene.traverse((ob) => { if (ob.name.startsWith('sway_')) lanterns.push(ob); });
    const guard = lanternCage();
    const patina = new TrainMaterial({ color: 0x966b38, roughness: .42, metalness: .81 });
    patina.lightsNode = exteriorLights;
    for (const pivot of lanterns) pivot.add(new THREE.Mesh(guard, patina));
    const [starTex, glowTex, smallTex] = await Promise.all([
      loadTexture(starUrl, false, owned),
      loadTexture(glowUrl, false, owned),
      loadTexture(smallUrl, false, owned),
    ]);
    plume = createStardust(chimney, { star: starTex, glow: glowTex, small: smallTex }, plumePulse);
    rain = rainStreaks(700, snowfall);
    root.add(gltf.scene, plume.group, rain);
  }

  function buildGlass() {
    const wet = raindropMaterial(U.rain.mul(snowfall.oneMinus()));
    /** 같은 유리에 빗방울을 한 겹 더 (비가 올 때만, update) */
    const addDrops = (pane: THREE.Mesh) => {
      const drops = new THREE.Mesh(pane.geometry, wet);
      drops.position.copy(pane.position);
      drops.rotation.copy(pane.rotation);
      drops.renderOrder = 5.5; // 김 서린 유리(5) 다음, 사람 실루엣(6) 전
      drops.layers.set(SPRITE_LAYER);
      drops.visible = false;
      root.add(drops);
      raindrops.push(drops);
    };
    [L_SIDE, R_SIDE].forEach((wall, at) => { // 큰 창 둘: 김이 서리고 그림을 그린다
      const glass = new THREE.Mesh(roundedRect(BIG.x0, BIG.y0, BIG.x1, BIG.y1, BIG.r), glassMaterial(mists[at].tex));
      glass.position.set(wall.x, 0, 0);
      glass.rotation.y = wall.rot;
      glass.renderOrder = 5;
      glass.layers.set(SPRITE_LAYER);
      root.add(glass);
      mists[at].glass = glass;
      addDrops(glass);
    });
    const plain = glassMaterial();
    // 뒷문 유리: 간유리 상자를 감추고, 옆 창과 같은 맑은 판(빗방울 포함)을 문짝에 단다. 문이 열리면 함께 돈다.
    // 상자의 얇은 축(로컬 y)이 객실 쪽(월드 +z)이라 판을 x축으로 -90° 돌려 그쪽을 보게 한다 (앞문은 바로 탄수차라 간유리 그대로)
    const doorBox = root.getObjectByName('rear_door_glass');
    if (doorBox?.parent) {
      doorBox.visible = false;
      const g = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 0.62), plain);
      g.position.copy(doorBox.position).add(new THREE.Vector3(0, -0.05, -1.55));
      g.rotation.x = -Math.PI / 2;
      g.renderOrder = 5;
      g.layers.set(SPRITE_LAYER);
      doorBox.parent.add(g);
      addDrops(g);
      raindrops.at(-1)!.removeFromParent();
      doorBox.parent.add(raindrops.at(-1)!); // 빗방울도 문짝을 따라 돈다
    }
    for (const p of PANES) {
      const g = new THREE.Mesh(roundedRect(...p.r), plain);
      g.position.set(p.x, 0, p.z);
      g.rotation.y = p.rot;
      g.renderOrder = 5;
      g.layers.set(SPRITE_LAYER);
      root.add(g);
      addDrops(g);
    }
  }


  /** 객실 FOV: 가로 시야가 큰 창 + 여백 아래로 줄지 않게 */
  const seatTan = () => Math.max(V_TAN, H_TAN_MIN / camera.aspect);
  /** 밖에서 보기 FOV: 세로 48° 기본, 휴대폰 세로에서도 가로 42°는 남게 */
  const extTan = () => Math.max(Math.tan(THREE.MathUtils.degToRad(24)), Math.tan(THREE.MathUtils.degToRad(21)) / camera.aspect);
  /** 화면 비율에 맞춰 열차(경계구)가 화면 안에 들어오는 거리 */
  function orbitDistance(far = 1) {
    const vt = extTan();
    return far * TRAIN_RADIUS / Math.sin(Math.atan(Math.min(vt, vt * camera.aspect)));
  }
  function orbitPos({ az, el, far = 1 }: { az: number; el: number; far?: number } = orbit) {
    // 앞뒤에서 볼 때 짧아 보이는 차체를 조금 크게 잡는다. 역 지붕과 터널 접근은 기존 거리를 유지한다.
    const endView = THREE.MathUtils.smoothstep(Math.abs(Math.cos(az)), .68, 1);
    const approach = Math.max(platformClearance, tunnelChase);
    const d = orbitDistance(far) * (far === 1 ? 1 - .14 * endView * (1 - approach) : 1);
    // Clear the station roof when passing the platform on the left of the train.
    el = THREE.MathUtils.lerp(el, Math.max(el, platformRoofAngle), platformClearance * THREE.MathUtils.smoothstep(-Math.sin(az), 0, 0.65));
    // Follow the rear deck through the vault, then restore the user's orbit.
    if (tunnelChase > 0) {
      const rear = Math.PI - .105 * Math.sin(az);
      const delta = Math.atan2(Math.sin(rear - az), Math.cos(rear - az));
      az += delta * tunnelChase;
      el = THREE.MathUtils.lerp(el, .086, tunnelChase);
    }
    const c = Math.cos(el);
    return new THREE.Vector3(Math.sin(az) * c, Math.sin(el), Math.cos(az) * c).multiplyScalar(THREE.MathUtils.lerp(d, 19, tunnelChase)).add(TRAIN_CENTER);
  }

  /** 시선을 숙여 열차를 화면 위쪽으로 올리는 회전 (rise = 화면 높이의 비율) */
  const lowered = (rise: number) => riseView.setFromAxisAngle(X_AXIS, -Math.atan(2 * rise * extTan()));

  const windowTan = () => Math.max(seatTan(), (BIG.x1 - BIG.x0) * 0.55 / ((WINDOW_POS.x - L_SIDE.x) * camera.aspect));
  function fitFov(tan: number) {
    const fov = THREE.MathUtils.radToDeg(2 * Math.atan(tan));
    if (Math.abs(fov - camera.fov) > 0.01) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
  }

  function cutTo(next: CameraMode) {
    mode = next;
    cameraEffects.outside = next === 'exterior' || next === 'terrace';
    setDoor(next === 'terrace' ? 1 : 0);
    if (next === 'exterior') {
      Object.assign(orbit, orbitStart());
      camera.position.copy(orbitPos());
      camera.lookAt(TRAIN_CENTER);
      fitFov(extTan());
    } else if (next === 'terrace') {
      lookYaw = -0.12; lookPitch = -0.2;
      camera.position.copy(TERRACE_POS);
      camera.rotation.set(lookPitch, lookYaw, 0);
      fitFov(seatTan());
    } else {
      const window = next === 'window';
      camera.position.copy(window ? near(WINDOW_POS) : seatOrigin);
      camera.rotation.set(window ? 0 : pitch, window ? windowYaw() : yaw, 0);
      fitFov(window ? windowTan() : seatTan());
    }
  }

  function updateTour(dt: number) {
    tourTime = reducedMotion.matches ? 0 : tourTime + dt;
    const shot = Math.floor(tourTime / TOUR_SHOT_SECONDS) % 3;
    const elapsed = tourTime % TOUR_SHOT_SECONDS;
    const drift = Math.sin(elapsed / TOUR_SHOT_SECONDS * Math.PI * 2);
    cameraEffects.outside = shot !== 0;
    setDoor(shot === 1 ? 1 : 0);
    if (shot === 2) {
      camera.position.copy(orbitPos({ az: ORBIT_START.az + 0.24 * drift, el: ORBIT_START.el + 0.035 * drift }));
      camera.lookAt(TRAIN_CENTER);
      fitFov(extTan());
    } else {
      camera.position.copy(shot === 0 ? SEAT_POS : TERRACE_POS);
      camera.position.z += 0.08 * drift;
      camera.rotation.set(shot === 0 ? -0.14 + 0.035 * drift : -0.2, (shot === 0 ? seatTourYaw : -0.12) + 0.16 * drift, 0);
      fitFov(seatTan());
    }
    const distance = Math.min(elapsed, TOUR_SHOT_SECONDS - elapsed);
    cameraEffects.fade = tourTime < TOUR_FADE_SECONDS
      ? 0 : 1 - THREE.MathUtils.smoothstep(distance, 0, TOUR_FADE_SECONDS);
  }

  const cabin: Cabin = {
    root,
    camera,
    async load(quality, el, onProgress) {
      setEnvQuality(quality);
      useDraco();
      let done = 0;
      const step = <T,>(p: Promise<T>) => p.then((v) => { onProgress?.((++done / 3) * 0.95); return v; });
      await Promise.all([step(buildInterior()), step(buildExterior()), step(Promise.resolve())]);
      // 뒷벽을 통으로 가로지르는 띠(안쪽 허리 몰딩·걸레받이, 바깥 금색 띠)를 문간에서 잘라 문짝에 붙인다: 문이 열리면 함께 비킨다
      if (rearDoor) {
        root.updateMatrixWorld(true);
        for (const mesh of meshesOf(root)) {
          // 가구·창틀과 문짝은 문간을 가로지르는 띠가 아니다.
          if (mesh.name.startsWith('ink_') || rearDoor.getObjectById(mesh.id)) continue;
          const piece = splitAcrossDoor(mesh, DOORWAY);
          if (piece) rearDoor.attach(piece);
        }
      }
      buildGlass();
      sunlight.add(sunBeams(), dust(240));
      root.add(sunlight);
      appliedQuality = undefined;
      setQuality(quality);
      canvas = el;
      el.addEventListener('pointerdown', down);
      el.addEventListener('pointermove', move);
      el.addEventListener('pointerup', up);
      el.addEventListener('pointercancel', up);
      el.addEventListener('lostpointercapture', up);
      onProgress?.(1);
    },
    setQuality,
    update(state: WorldState, dt: number, skyYaw?: number) {
      camera.layers.enable(SPRITE_LAYER);
      // 밖에 나가 있으면 빗방울은 보이지 않으니 그리지 않는다 (지난 프레임의 값이면 충분하다)
      if (rain) rain.visible = U.rain.value > 0;
      for (const drops of raindrops) drops.visible = U.rain.value > 0 && U.snow.value < 1 && !cameraEffects.outside;
      // 내 자리의 실루엣은 카메라가 객실 밖에 있을 때만 (좌석 시점은 내 눈이다)
      // 혼자 테라스에 나와 있을 때는 자리가 비어 있다 (거기 서 있는 것이 나다). 친구와 탔으면 단체 사진을 위해 둔다
      const mine = seated && cameraEffects.outside && (friends.length > 0 || mode !== 'terrace');
      figures.forEach((figure, seat) => { figure.visible = seat === mySeat ? mine : friends.includes(seat); });
      updateEnv(state, dt, skyYaw);
      const ride = rideMotion(U.rolling.value, dt, reducedMotion.matches);
      liquid.value.set(ride.tilt, ride.ripple, ride.phase);
      U.domeShift.value = ride.lamp;
      props?.update(state, dt);
      updateRunningGear?.(U.offset.value, reducedMotion.matches);
      if (coffeeSteam.visible) steamTime.value += dt * (reducedMotion.matches ? 0.09 : 0.85);
      if (conductor.update(dt, Date.now(), introTime < 0 && !trip, seats, mySeat, friends, callConductor)) stampListener?.();
      tunnelChase = tunnelPass(state, LOOP).chase;
      platformRoofAngle = state.station === 'frostForest' ? 0.27 : 0.42;
      platformClearance = state.station === 'cloudSea' || state.station === 'frostForest'
        ? 1 - THREE.MathUtils.smoothstep(Math.abs(state.progress - 0.5) * LOOP, 38, 90)
        : 0;
      cameraEffects.cloud = THREE.MathUtils.clamp(state.transition || 0, 0, 1);
      cameraEffects.outside = mode === 'exterior' || mode === 'terrace';
      cameraEffects.fade = 0;
      updateExteriorLights?.();
      pixelAngle.value = (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))) / canvas!.clientHeight;
      fogMode.value += ((mode === 'window' ? 1 : 0.22) - fogMode.value) * Math.min(dt * 2, 1);
      updateFog(dt);
      updateConstellations(dt);
      swayLanterns();
      if (tourCut) {
        const cut = tourCut;
        const previous = cut.time;
        cut.time += reducedMotion.matches ? TOUR_FADE_SECONDS * 2 : dt;
        if (previous < TOUR_FADE_SECONDS && cut.time >= TOUR_FADE_SECONDS) {
          tourTime = 0;
          cutTo(cut.next);
        }
        if (mode === 'ambient') updateTour(dt);
        cameraEffects.fade = Math.max(cameraEffects.fade,
          1 - THREE.MathUtils.smoothstep(Math.abs(cut.time - TOUR_FADE_SECONDS), 0, TOUR_FADE_SECONDS));
        if (cut.time >= TOUR_FADE_SECONDS * 2) { tourCut = null; cut.done(); }
        return;
      }
      if (mode === 'ambient') {
        updateTour(dt);
        return;
      }
      if (trip) {
        const s = trip;
        if (s.orbitReturn) {
          cameraEffects.outside = true;
          const arc = s.orbitReturn;
          arc.t = Math.min(arc.t + dt / Math.max(1.2, Math.abs(arc.az) * 1.35), 1);
          const k = THREE.MathUtils.smootherstep(arc.t, 0, 1);
          camera.position.copy(orbitPos({
            az: s.home.az + arc.az * (1 - k),
            el: THREE.MathUtils.lerp(arc.el, s.home.el, k),
            far: s.home.far,
          }));
          camera.lookAt(TRAIN_CENTER);
          fitFov(extTan());
          if (arc.t === 1) s.orbitReturn = undefined;
          return;
        }
        if (s.t < 0) {
          s.t = Math.min(0, s.t + dt / SEAT_SETTLE_SECONDS);
          const rise = THREE.MathUtils.smootherstep(s.t, -1, 0);
          camera.position.lerpVectors(seatOrigin, near(WINDOW_ARRIVAL), rise);
          camera.quaternion.slerpQuaternions(s.seatView, s.pathView, rise);
          fitFov(seatTan());
          return;
        }
        const returningThroughWindow = s.kind === 'exterior' && s.dir < 0;
        if (returningThroughWindow && s.t >= 1) {
          s.t = Math.min(s.t + dt / SEAT_SETTLE_SECONDS, 2);
          const settle = THREE.MathUtils.smootherstep(s.t, 1, 2);
          camera.position.lerpVectors(near(WINDOW_ARRIVAL), seatOrigin, settle);
          camera.quaternion.slerpQuaternions(s.pathView, s.seatView, settle);
          fitFov(seatTan());
          if (s.t === 2) { trip = null; s.done(); }
          return;
        }
        s.t = Math.min(s.t + dt / s.dur, 1);
        if (Number.isNaN(s.t)) s.t = 1;
        const k = THREE.MathUtils.smootherstep(s.t, 0, 1);
        const point = s.dir > 0 ? k : 1 - k;
        const u = Number.isNaN(point) ? 1 : point;
        cameraEffects.outside = false;
        const end = s.curve.points.at(-1)!;
        if (s.kind === 'exterior') {
          const framing = orbitPos(s.home);
          if (!end.equals(framing)) {
            end.copy(framing);
            s.curve.updateArcLengths();
          }
        }
        const position = sampleTrip(s.curve, u);
        if (!position) {
          trip = null;
          cutTo(mode);
          s.done();
          return;
        }
        camera.position.copy(position);
        if (s.kind === 'exterior') {
          cameraEffects.outside = Math.abs(camera.position.x) > -EXIT_WINDOW.x; // 어느 쪽 창으로 나가든
          // 창 안을 보던 방향에서 열차 전체를 보는 방향으로 경로 내내 고르게 돌린다
          // (끝 1/3에 몰아서 돌리면 초당 37°로 휙 꺾였다. 이렇게 하면 최고 19°)
          orbitView.setFromRotationMatrix(orbitLook.lookAt(end, TRAIN_CENTER, camera.up)).multiply(lowered(s.home.rise));
          camera.quaternion.slerpQuaternions(s.pathView, orbitView, u);
          fitFov(THREE.MathUtils.lerp(seatTan(), extTan(), THREE.MathUtils.smoothstep(u, 0.14, 0.92)));
        } else {
          cameraEffects.outside = camera.position.z < -3.05;
          // 시선: 길의 앞 60%에 걸쳐 뒷문 쪽으로 돌아서고, 나머지에서 테라스 시선으로 (앞 1/4에 몰면 고개가 휙 돌았다)
          camera.quaternion.slerpQuaternions(s.seatView, s.pathView, THREE.MathUtils.smoothstep(u, 0, 0.62));
          camera.quaternion.slerp(s.terraceView, THREE.MathUtils.smoothstep(u, 0.62, 1));
          setDoor(THREE.MathUtils.smoothstep(u, 0.4, 0.63));
          fitFov(seatTan());
        }
        if (s.t >= 1 && !returningThroughWindow) { const d = s.done; trip = null; d(); }
        return;
      }
      if (mode === 'terrace') {
        fitFov(seatTan());
        camera.position.copy(TERRACE_POS);
        camera.rotation.set(lookPitch, lookYaw, 0);
        return;
      }
      if (!tween) fitFov(mode === 'exterior' ? extTan() : mode === 'window' ? windowTan() : seatTan());
      if (mode === 'exterior' && !tween) {
        if (introTime >= 0) { // 첫 화면: 손으로 돌리지 않으니 천천히 좌우로 흐른다
          introTime += reducedMotion.matches ? 0 : dt;
          // 승차권이 덮은 만큼 올려, 그 위에 남은 화면의 가운데에 열차를 둔다 (눕힌 휴대폰, 초대받은 화면, 출처를 펼친 화면은 승차권이 더 높다)
          const rise = THREE.MathUtils.clamp((innerHeight - ticketTop()) / (2 * innerHeight), 0, 0.4);
          orbit.rise += (rise - orbit.rise) * Math.min(dt * 5, 1);
          const sway = Math.sin(introTime * 0.1);
          // 서리숲은 선로에서 16m부터 나무가 서 있고 가장 안쪽 가지가 14.3m까지 온다. 옆에서 멀리 보면 카메라가 숲 속에 들어가니,
          // 선로를 따라 뒤에서 본다: 화면 비율이 어떻든 선로에서 옆으로 7.5~11.5m
          const az = state.station === 'frostForest'
            ? Math.asin((9.5 + 2 * sway) / orbitDistance(orbit.far)) - Math.PI
            : ORBIT_START.az + 0.2 * sway;
          orbit.az = introAz = introAz === undefined ? az : introAz + (az - introAz) * Math.min(dt * 0.6, 1); // 역이 바뀌면 천천히 옮겨 간다
        }
        camera.position.copy(orbitPos());
        camera.lookAt(TRAIN_CENTER);
        camera.quaternion.multiply(lowered(orbit.rise));
        return;
      }
      if (tween) {
        tween.t = Math.min(tween.t + dt / tween.dur, 1);
        const k = THREE.MathUtils.smootherstep(tween.t, 0, 1);
        const windowMix = mode === 'window' ? k : 1 - k;
        fitFov(tween.plain ? seatTan() : THREE.MathUtils.lerp(seatTan(), windowTan(), windowMix));
        camera.position.lerpVectors(tween.from, tween.to, k);
        camera.rotation.set(THREE.MathUtils.lerp(tween.p0, tween.p1, k), THREE.MathUtils.lerp(tween.y0, tween.y1, k), 0);
        if (tween.t >= 1) { const d = tween.done; tween = null; d(); }
        return;
      }
      if (mode === 'seat') {
        camera.position.copy(seatOrigin);
        camera.position.x += ride.x;
        camera.position.y += ride.y;
        camera.rotation.set(pitch, yaw, ride.roll);
      }
    },
    intro(top) {
      ticketTop = top;
      cutTo('exterior');
      Object.assign(orbit, INTRO);
      introTime = 0;
    },
    setMode(next) {
      const boarding = introTime >= 0; // 첫 화면에서 자리로: 그 먼 자리에서 창으로 날아 들어온다
      introTime = -1;
      if (!boarding) seated = true; // 앉아 있다가 다른 화면으로 간다
      drag = null;
      endStroke(); // 그리던 획도 2초 뒤 별자리로
      const prev = mode;
      if (prev === 'seat') {
        // Keep the neutral seat origin across mode changes, without suspension offsets.
        yaw = camera.rotation.y;
        pitch = camera.rotation.x;
      }
      if (next === 'ambient' || prev === 'ambient') {
        // Ambient shots can be outside without a matching trip or manual orbit state.
        return new Promise((done) => {
          tourCut = { time: cameraEffects.fade * TOUR_FADE_SECONDS, next, done };
        });
      }
      if (reducedMotion.matches) {
        cutTo(next);
        return Promise.resolve();
      }
      const outside = (m: CameraMode) => m === 'exterior' || m === 'terrace';
      if (outside(next) || outside(prev)) {
        const kind = (outside(next) ? next : prev) as 'exterior' | 'terrace';
        const seatView = prev === 'seat' ? camera.quaternion.clone()
          : new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, yaw, 0, 'YXZ'));
        const pathView = new THREE.Quaternion();
        const start = outside(prev) ? seatOrigin.clone() : camera.position.clone();
        let pts: THREE.Vector3[];
        let orbitReturn: Trip['orbitReturn'];
        const home = boarding ? { ...orbit } : orbitStart(); // 밖에서 열차를 보는 자리 (앉은 쪽 창 밖)
        if (kind === 'exterior') {
          // 복귀할 땐 외부 궤도에서 창 쪽 진입점으로 돌아간 뒤 출발 경로를 거꾸로 탄다.
          if (next === 'exterior') Object.assign(orbit, home);
          else {
            const delta = orbit.az - home.az;
            const az = Math.atan2(Math.sin(delta), Math.cos(delta));
            if (Math.hypot(az, orbit.el - home.el) > 0.001) orbitReturn = { az, el: orbit.el, t: 0 };
          }
          const windowPath = [near(EXIT_WINDOW), near(new THREE.Vector3(-2.65, 1.37, 0)),
            near(new THREE.Vector3(-7 + 4.15 * tunnelChase, 2.65, -1.1)), orbitPos(home)];
          pts = [near(WINDOW_ARRIVAL), ...windowPath];
          pathView.setFromRotationMatrix(orbitLook.lookAt(near(WINDOW_ARRIVAL), near(WINDOW_INTERIOR), camera.up));
        } else {
          // 통로를 따라 걸어가 뒷문을 열고 테라스로
          if (next === 'terrace') { lookYaw = -0.12; lookPitch = -0.2; }
          // 일어나 자기 쪽 통로로 나온 뒤 뒷문으로. 첫 두 점을 한 자리(부스 A 창가)에 맞춰 두면 다른 자리에서는 객실을 가로질러 휙 날아갔다
          const aisle = new THREE.Vector3(Math.sign(start.x) * 0.05, 1.6, Math.min(start.z - 0.5, 0.15));
          pts = [start, new THREE.Vector3(start.x * 0.79, 1.5, start.z * 0.91), aisle, ...TERRACE_PATH, TERRACE_POS.clone()];
        }
        const points: THREE.Vector3[] = [];
        for (const point of pts) {
          const last = points.at(-1);
          if (!last || point.distanceToSquared(last) >= 1e-6) points.push(point);
        }
        if (points.length < 2) {
          cutTo(next);
          return Promise.resolve();
        }
        mode = next;
        const curve = new THREE.CatmullRomCurve3(points, false, 'centripetal');
        return new Promise((done) => {
          const terraceView = new THREE.Quaternion().setFromEuler(new THREE.Euler(lookPitch, lookYaw, 0, 'YXZ'));
          // 테라스: 5m 남짓을 걷는 길. 3.2초면 가장 빠를 때 초속 3m라 뛰는 것처럼 보였다. 뒤돌아 앉은 자리에서는 돌아설 시간을 더 준다
          const turn = seatView.angleTo(pathView) / Math.PI;
          // 탑승은 두 배 먼 데서 오니 조금 더 길게 (같은 3.6초면 가장 빠를 때 초속 20m)
          trip = { kind, t: next === 'exterior' ? -1 : 0, dur: kind === 'exterior' ? (boarding ? 4.2 : 3.6) : 4.6 + 1.4 * turn, dir: outside(next) ? 1 : -1,
            curve, seatView, pathView, terraceView, orbitReturn, done, home };
        });
      }
      const y0 = Math.atan2(Math.sin(camera.rotation.y), Math.cos(camera.rotation.y));
      if (prev === 'seat') yaw = y0;
      mode = next;
      const to = next === 'window' ? near(WINDOW_POS) : seatOrigin;
      let ty = next === 'window' ? windowYaw() : yaw;
      while (ty - y0 > Math.PI) ty -= 2 * Math.PI;
      while (ty - y0 < -Math.PI) ty += 2 * Math.PI;
      if (next === 'seat') yaw = ty;
      const p1 = next === 'window' ? 0 : pitch;
      return new Promise((done) => {
        tween = { from: camera.position.clone(), to: to.clone(), y0, y1: ty, p0: camera.rotation.x, p1, t: 0, dur: 1.2, done };
      });
    },
    sit(seat, look) {
      const target = seats[seat];
      const other = look === undefined || look === seat ? undefined : seats[look];
      if (!target || (seat === mySeat && !other)) return Promise.resolve();
      // 창으로 날아드는 중 (탑승, 밖에서 보다 돌아오기): 길은 떠날 때 자리 쪽의 창으로 잡혀 있다.
      // 같은 쪽 자리이고 아직 창을 지나기 전이면 내려앉을 자리만 바꾼다. 아니면 앉은 뒤에 옮긴다 (도중에 바꾸면 화면이 튄다)
      const flight = trip?.kind === 'exterior' && trip.dir < 0 ? trip : undefined;
      if (flight && (flight.t > 1.1 || target.pos.x > 0 !== rightSide())) {
        const landed = flight.done;
        return new Promise((done) => { flight.done = () => { landed(); void cabin.sit(seat, look).then(done); }; });
      }
      mySeat = seat;
      // 처음 시선은 자기 쪽 창을 향한 대각선 (seat-0과 같은 각도를 자리에 맞게 뒤집는다). look이 있으면 그 사람 쪽 (카메라 앞 = -z)
      const diagonal = target.yaw + SEAT_TURN * (target.pos.x < 0 ? 1 : -1) * (Math.cos(target.yaw) > 0 ? 1 : -1);
      const view = other ? Math.atan2(target.pos.x - other.pos.x, target.pos.z - other.pos.z) : diagonal;
      SEAT_POS.copy(target.pos);
      seatTourYaw = diagonal; // 멍 모드의 자리 장면은 늘 창 쪽
      seatOrigin.copy(target.pos);
      if (mode !== 'seat' || tween || trip || tourCut || reducedMotion.matches) {
        yaw = view;
        pitch = -0.14;
        flight?.seatView.setFromEuler(new THREE.Euler(pitch, yaw, 0, 'YXZ')); // 내려앉을 때의 시선도 새 자리에 맞춘다
        if (mode === 'seat' && !tween && !trip && !tourCut) camera.position.copy(target.pos);
        return Promise.resolve();
      }
      const y0 = Math.atan2(Math.sin(camera.rotation.y), Math.cos(camera.rotation.y));
      let y1 = view;
      while (y1 - y0 > Math.PI) y1 -= 2 * Math.PI;
      while (y1 - y0 < -Math.PI) y1 += 2 * Math.PI;
      yaw = y1;
      pitch = -0.14;
      return new Promise((done) => {
        tween = { from: camera.position.clone(), to: target.pos.clone(), y0, y1, p0: camera.rotation.x, p1: pitch, t: 0, dur: 1.2, done, plain: true };
      });
    },
    setFriends(list, shapes = []) {
      friends = list;
      looks = shapes;
      dress();
    },
    onPen(listener) { penListener = listener; },
    onWatch(listener) { watchListener = listener; },
    onStamp(listener) { stampListener = listener; },
    friendPen(id, stroke, right = false, width) {
      if (!stroke.length) {
        tips.delete(id);
        pens.set(id, performance.now() + PEN_WAIT);
        return;
      }
      if (strokes.length >= MAX_STROKES) {
        pens.delete(id);
        tips.delete(id);
        return;
      }
      if (width !== undefined && !pens.has(id)) return;
      if (regrow >= 0) bakeRegrow();
      const points = stroke.map(([x, y]) => new THREE.Vector2(x, y));
      const end = points.at(-1)!;
      if (width !== undefined) {
        pens.set(id, performance.now() + PEN_WAIT);
        if (!tips.has(id)) paint(points[0], points[0], right);
        for (let i = 1; i < points.length; i++) paint(points[i - 1], points[i], right, width);
        tips.set(id, end);
        sparkle(end, right);
        if (!drawing) releaseTimer = 0;
        return;
      }
      pens.delete(id);
      // 미리보기 없이 보내는 이전 버전, 한 점만 찍은 획, 끝 묶음이 빠진 경우.
      if (!tips.get(id)?.equals(end)) points.forEach((p, i) => paint(points[i - 1] ?? p, p, right));
      tips.delete(id);
      strokes.push({ right, points });
      if (!drawing) releaseTimer = 0;
    },
    dispose() {
      canvas?.removeEventListener('pointerdown', down);
      canvas?.removeEventListener('pointermove', move);
      canvas?.removeEventListener('pointerup', up);
      canvas?.removeEventListener('pointercancel', up);
      canvas?.removeEventListener('lostpointercapture', up);
      plume?.dispose();
      disposeTrainShadow();
      disposeTree(root); // 객실·외관·유리·별자리 칸·빛가루 등 지오메트리·재질
      owned.forEach((t) => t.dispose());
      owned.clear();
      for (const { tex } of mists) tex.dispose();
      releaseDraco();
    },
  };
  return cabin;
}


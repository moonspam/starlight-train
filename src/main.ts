import { U } from './shaders/env';
import { createArrivalLights } from './scene/arrivalLights';
import { createWatch } from './ui/watch';
// 진입점. scene, systems, ui를 잇기만 한다.
import * as THREE from 'three/webgpu';
import { createCabin, createPost, createStation, createStationSwap } from './scene';
import { auroraEvent, cameraEffects, quality as sceneQuality, setQuality as setSceneQuality } from './scene/env';
import { setCompactTextures } from './scene/loader';
import { createFpsGovernor, createSound, createWorld, detectQuality } from './systems';
import { getLocationLabel } from './systems/world';
import { createHud, stationNames } from './ui';
import { weatherText } from './ui/weather';
import { createEna, ENA_NAME, enaKey, forgetKey } from './net/ena';
import { clean, CHAT_MAX } from './net/filter';
import { FACING, host } from './net/riders';
import type { CameraMode, Quality, Rider, WorldState } from './types';
import type { SwapNotice } from './net/swap';

let mode: CameraMode = 'seat';
let heading: CameraMode = 'seat'; // 가는 중인 화면 (소리를 듣는 자리를 정할 때)
let busy = false;
/** 멍 모드에선 품질을 한 단계 낮추고, 나오면 원래대로 (조절기가 이미 내렸다면 그 값으로). */
let quality: Quality = 'high';
function applyQuality(q: Quality) {
  cabin.setQuality(q);
  swap.station.setQuality(q);
  post.setQuality(q);
}
const lowerOf = (q: Quality): Quality => (q === 'high' ? 'medium' : 'low');
/** 카메라 전환. 연출 중엔 버튼을 숨기고 연타를 막는다. */
async function go(next: CameraMode) {
  if (busy) return;
  busy = true;
  heading = next;
  hud.setMode(null);
  room?.setReady(false);
  try {
    await cabin.setMode(next);
    if (next === 'ambient') applyQuality(lowerOf(quality));
    else if (mode === 'ambient') applyQuality(quality);
    mode = next;
  } catch (err) {
    console.error(err);
  } finally {
    hud.setMode(mode); // 실패해도 버튼과 조작은 되살린다
    room?.setReady(mode === 'seat');
    busy = false;
  }
}
// 에나의 키: #ena면 저장된 키를 쓰거나 한 번 묻는다. 승차권 안내보다 먼저 (net/ena.ts)
const enaCode = enaKey();
// HUD(로딩 화면)를 가장 먼저 띄운다. 렌더러 초기화·에셋 로딩 동안 승차권과 진행률이 보여야 한다.
const hud = createHud({
  onDraw: () => void go(mode === 'window' ? 'seat' : 'window'),
  onOutside: () => void go(mode === 'exterior' ? 'seat' : 'exterior'),
  onTerrace: () => void go(mode === 'terrace' ? 'seat' : 'terrace'),
  onAmbientView: view => cabin.setAmbientView(view),
  onAmbient: () => void go(mode === 'ambient' ? 'seat' : 'ambient'),
  onInvite: invite,
  onNewRoom() {
    // 나만 나온다: 남은 친구들은 서로 직접 이어져 있어 그대로 이야기한다. 옛 주소로는 그 객실에, 새 주소로는 새 객실에 탄다
    void room?.leave();
    room = undefined;
    aboard = new Set();
    taken.clear();
    asked = undefined;
    greet = false; // 새 객실은 내가 방장
    hud.showSwap(null);
    hud.setRiders(null);
    hud.setSeats(seat, {});
    seen = undefined;
    alone();
    history.replaceState(null, '', `${location.pathname}${location.search}`); // 옛 객실 번호를 지워야 invite가 새 번호를 만든다
    invite();
  },
  onSay(text) {
    if (room) return room.say(text);
    const line = clean(text, CHAT_MAX);
    if (!ena || !line) throw new Error('No chat recipient');
    hud.addChat(who.name, line, true);
    ena.say(line);
  },
  onSwap: (yes) => room?.answer(yes),
  onSeat(next) {
    if (room) return taken.has(next) ? room.ask(next) : room.sit(next); // 자리가 바뀌면 showRiders가 불린다
    if (next === enaSeat) enaSeat = seat; // 에나와는 묻지 않고 바로 바꾼다
    seat = next;
    hud.setSeats(seat, {});
    alone();
    void cabin.sit(seat);
  },
  async onShutter() {
    if (busy || (mode !== 'exterior' && mode !== 'terrace')) return;
    busy = true;
    hud.setMode(null);
    try {
      const image = await capture();
      await hud.showPhoto(image, world.snapshot(new Date()));
    } catch (err) {
      console.error(err);
    } finally {
      hud.setMode(mode); // 캡처·미리보기가 실패해도 잠기지 않게
      busy = false;
    }
  },
}, Boolean(roomCode()), Boolean(enaCode));

/** 친구 초대: 객실을 만들고(이미 있으면 그 객실) 초대 주소를 복사·공유한 뒤 탄다. */
function invite() {
    // 방 번호 32자: 앞 12자는 방 찾기용(중계망에 해시로 나간다), 뒤 20자는 암호용(중계망에 어떤 모양으로도 나가지 않는다)
    const code = roomCode() ?? Array.from(crypto.getRandomValues(new Uint8Array(32)), (byte) => (byte % 36).toString(36)).join('');
    history.replaceState(null, '', `#room=${code}`);
    const link = `${location.origin}${location.pathname}#room=${code}`; // 개발용 ?주소 덮어쓰기는 딸려 가지 않게
    // 누른 순간(사용자 입력 안)에 복사·공유해야 브라우저가 허락한다. 손가락으로 쓰는 기기는 공유 창, 그 밖은 복사
    const share = 'share' in navigator && matchMedia('(pointer: coarse)').matches;
    const sent = (share ? navigator.share({ title: '별빛 열차', url: link }) : navigator.clipboard.writeText(link))
      .then(() => (share ? '' : '초대 주소를 복사했어요. 친구에게 보내 주세요.'), () => link); // 복사를 못 하면 주소를 그대로 보여 준다
    void ride(code).then(async () => { if (room) hud.note(await sent); });
}

// 친구 객실. 초대 주소(#room=...)로 들어왔거나 초대 버튼을 눌렀을 때만 연결 코드를 불러온다 → 혼자 탈 때는 내려받지 않는다.
// 방 번호는 주소의 # 뒤에 둔다 (# 뒤는 서버로 전송되지 않는다).
let room: Awaited<ReturnType<typeof import('./net/room').enterRoom>> | undefined;
let entering = false;
let who: { name: string; look: number }; // 승차권에서 정한 이름과 모습
let agreed = false; // 객실 안내를 보고 열었는가 (초대받은 사람은 승차권에서 본다)
// 연결 라이브러리가 알리는 오류 → 안내 문구. 직접 연결 실패는 이동통신망이나 방화벽이 엄격한 네트워크에서 흔하다 (중계 서버가 없어서)
const ROOM_ERRORS: Record<string, string> = {
  'room-full': '객실 8자리가 모두 찼어요.',
  'peer-connect-failed': '친구와 직접 연결을 맺지 못했어요. 이동통신망이나 방화벽이 엄격한 네트워크에서는 막힐 수 있어요.',
  'relay-failed': '연결을 이어 주는 중계망에 닿지 못했어요. 네트워크를 확인해 주세요.',
  'decrypt-failed': '초대 주소가 서로 달라요. 주소를 다시 받아 주세요.',
};
const SWAP_NOTES: Record<SwapNotice, (name: string) => string> = {
  sent: (name) => `${name}님에게 자리를 바꾸자고 했어요.`,
  declined: () => '지금은 어려운가 봐요.',
  cooldown: (name) => `${name}님에게는 조금 뒤에 다시 물어봐 주세요.`,
  busy: (name) => `${name}님의 답을 기다리는 중이에요.`,
  cancelled: () => '자리를 바꾸자고 한 것을 거두었어요.',
};
let seat = 0; // 내 자리 (0 = 부스 A 창가)
function roomCode() {
  return /^[a-z0-9]{32}$/.exec(new URLSearchParams(location.hash.slice(1)).get('room') ?? '')?.[0];
}
const taken = new Set<number>(); // 친구가 앉은 자리
let asked: string | undefined; // 자리를 바꾸자고 청해 답을 기다리는 친구
let greet = false; // 초대받아 탔고 아직 방장을 바라보지 않았다 (처음 앉을 때 한 번)
let seen: { list: Rider[]; self: string } | undefined; // 지난번 목록 (답을 기다리는 표시가 바뀌면 다시 그린다)
let aboard = new Set<string>(); // 지난번 목록에 있던 사람 (새로 탄 사람을 가려 알린다)
/** 혼자다: 밖에서 볼 때 내 자리에 앉아 있을 내 모습만 정한다. 에나가 탔으면 맞은편에 앉히고 대화창을 연다. */
function alone() {
  const looks: number[] = [];
  looks[seat] = who.look;
  if (!ena) return cabin.setFriends([], looks);
  enaSeat ??= FACING[seat];
  looks[enaSeat] = 0;
  cabin.setFriends([enaSeat], looks);
  hud.setRiders([{ id: 'me', ...who, seat, since: 0 }, { id: 'ena', name: ENA_NAME, look: 0, seat: enaSeat, since: 0 }], 'me');
  hud.setSeats(seat, { [enaSeat]: { name: ENA_NAME } });
}
// AI 승객 에나 (비밀 주소로 혼자 탔을 때만, net/ena.ts)
let ena: ReturnType<typeof createEna> | undefined;
let enaSeat: number | undefined;
/** 에나에게 알려 주는 지금 창밖. */
function outside() {
  const state = world.snapshot(new Date());
  const time = `${String(state.now.getHours()).padStart(2, '0')}:${String(state.now.getMinutes()).padStart(2, '0')}`;
  return `${stationNames[state.station]} 근처, ${time}, ${weatherText[state.weather][1]}, ${state.sun.altitude < 0 ? '밤' : '낮'}`;
}
/** 함께 탄 사람이 바뀌었다: 이름 목록, 좌석표, 실루엣, 내 자리를 맞춘다. */
function showRiders(list: Rider[], self: string) {
  seen = { list, self };
  for (const rider of list) if (rider.id !== self && !aboard.has(rider.id)) hud.notify(`${rider.name}님이 탔어요.`, 'join');
  aboard = new Set(list.map((rider) => rider.id));
  const me = list.find((rider) => rider.id === self);
  const others = list.filter((rider) => rider.id !== self && rider.seat >= 0);
  if (me && me.seat >= 0) seat = me.seat;
  hud.setRiders(list, self);
  taken.clear();
  for (const rider of others) taken.add(rider.seat);
  hud.setSeats(seat, Object.fromEntries(others.map(({ id, seat: at, name, away }) => [at, { name, away, asked: id === asked }])));
  const looks: number[] = [];
  for (const rider of list) if (rider.seat >= 0) looks[rider.seat] = rider.look;
  cabin.setFriends(others.map((rider) => rider.seat), looks);
  const first = greet && me && me.seat >= 0 ? host(list, self) : undefined; // 자리가 정해지고 방장이 보이면 그쪽을 본다
  if (first) greet = false;
  void cabin.sit(seat, first?.seat);
}
let sky: string | undefined; // 친구에게 마지막으로 알린 내 동네의 하늘
/** 내 동네의 하늘을 친구에게 알린다. 위치를 허용한 사람만 (서울 날씨를 내 동네라고 알리지 않게), 바뀌었을 때만. */
function shareSky(state: WorldState) {
  if (!room) return;
  const local = getLocationLabel(state) === '내 위치'
    ? { weather: state.weather, temperature: Math.round(state.temperature), night: state.sun.altitude < 0 } : undefined;
  const text = JSON.stringify(local) ?? '';
  if (text === sky) return;
  sky = text;
  room.setSky(local);
}
async function ride(code: string) {
  if (room || entering) return;
  entering = true;
  try {
    agreed ||= await hud.askOpen(); // 새 객실로 옮길 때는 다시 묻지 않는다
    if (!agreed) return;
    hud.note('객실을 여는 중이에요.');
    const [{ enterRoom }, { ANSWER_MS }] = await Promise.all([import('./net/room'), import('./net/swap')]);
    room = await enterRoom(code, who, seat, {
      riders: showRiders,
      chat(from, text, mine, delivery) {
        hud.addChat(from.name, text, mine, from.id, delivery);
        if (!mine) hud.notify(`${from.name}: ${text}`, 'chat');
      },
      pen: (from, stroke, right, width) => cabin.friendPen(from, stroke, right, width),
      card: (from) => hud.showSwap(from, ANSWER_MS),
      swapNotice: (kind, name) => hud.note(SWAP_NOTES[kind](name)),
      asked(id) {
        asked = id;
        if (seen) showRiders(seen.list, seen.self);
      },
      error(kind) {
        console.warn('[room]', kind);
        hud.note(`${ROOM_ERRORS[kind] ?? '친구와 연결이 고르지 않아요.'} (${kind})`, 15_000); // 종류를 같이 보여 줘야 원인을 안다
      },
    });
    room.setReady(mode === 'seat' && !busy);
    sky = undefined; // 새 객실에는 처음부터 알린다
    hud.note('');
  } catch (err) {
    console.error(err);
    hud.note('객실을 열지 못했어요. 잠시 뒤 다시 시도해 주세요.');
  } finally {
    entering = false;
  }
}

const forceWebGL = new URLSearchParams(location.search).has('webgl');
// 최종 출력은 후처리 풀스크린 패스 하나라 기본 MSAA는 대역폭 낭비 (안티에일리어싱은 후처리 FXAA가 맡는다)
const renderer = new THREE.WebGPURenderer({ antialias: false, forceWebGL }); // WebGPU 미지원 시 WebGL2로 자동 대체
renderer.shadowMap.enabled = true;
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight, false); // 캔버스 CSS 크기는 index.html의 100%가 맡는다 (인라인 px를 쓰면 회전 후 화면과 사진 비율이 어긋남)
document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0b1026);
const world = createWorld();
const sound = createSound();
const cabin = createCabin();
cabin.onPen((stroke, right, width) => room?.pen(stroke, right, width));
const watch = createWatch(stationNames);
cabin.onWatch(() => { if (mode === 'seat' && !busy) watch.open(world.snapshot(new Date())); });
cabin.onStamp(() => { if (mode === 'seat' && !busy) hud.stamp(world.snapshot(new Date())); });
const effectiveQuality = (): Quality => (mode === 'ambient' ? lowerOf(quality) : quality);
// 운행 시간표상 지금 역으로 시작한다. 다음 역 준비와 교체는 교체기가 맡는다 (scene/stationSwap.ts).
const swap = createStationSwap(world.snapshot(new Date()).station, {
  create: createStation,
  compile: (root) => renderer.compileAsync(root, cabin.camera, scene), // 이 역을 지금 장면에 놓인 것처럼 미리 컴파일
  quality: effectiveQuality,
  stage: scene,
});
const arrivalLights = createArrivalLights();
scene.add(cabin.root, swap.station.root, arrivalLights.mesh);

let post: { render(): void; setQuality(q: Quality): void };
let governor: ReturnType<typeof createFpsGovernor>;
try {
  await renderer.init();
  const backend = (renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend ? 'webgpu' : 'webgl';
  quality = detectQuality(backend);
  setSceneQuality(quality);
  const gl = backend === 'webgl' ? renderer.getContext() as WebGL2RenderingContext : undefined;
  const maxSkyWidth = gl ? gl.getParameter(gl.MAX_TEXTURE_SIZE) : 8192;
  // Pick texture sizes before asset loading so later quality changes reuse the same URLs.
  setCompactTextures(sceneQuality.value !== 'high' || matchMedia('(pointer: coarse)').matches || maxSkyWidth < 8192);
  governor = createFpsGovernor(quality);
  const loaded = [0, 0];
  const progress = (i: number) => (p: number) => {
    loaded[i] = p;
    hud.setProgress(((loaded[0] + loaded[1]) / 2) * 0.9); // 마지막 10%는 셰이더 컴파일
  };
  await Promise.all([
    cabin.load(quality, renderer.domElement, progress(0)),
    swap.station.load(quality, progress(1)),
  ]);
  post = createPost(renderer, scene, cabin.camera);
  // 탑승 직후 첫 프레임에 모든 재질이 컴파일되며 끊기지 않도록 로딩 중에 미리 컴파일한다
  await renderer.compileAsync(scene, cabin.camera);
  post.render(); // 실제 후처리 경로도 로딩 화면 뒤에서 한 번 그려 컴파일해 둔다
  hud.setProgress(1);
} catch (err) {
  console.error(err);
  hud.showError('열차를 준비하지 못했어요. 이 브라우저가 3D 그래픽(WebGPU·WebGL2)을 지원하는지 확인하고 다시 시도해 주세요.');
  throw err;
}

function resize() {
  const { clientWidth: w, clientHeight: h } = renderer.domElement; // 키보드가 열리면 창보다 낮다 (index.html의 --scene-height)
  if (!w || !h) return; // 화면에서 잠시 빠진 동안에는 그대로 둔다
  cabin.camera.aspect = w / h;
  cabin.camera.updateProjectionMatrix();
  renderer.setSize(w, h, false);
}
resize();
let resized = false; // 크기를 바꾸면 캔버스가 비니, 바로 다시 그릴 수 있는 다음 프레임의 앞에서 바꾼다
new ResizeObserver(() => { resized = true; }).observe(renderer.domElement);

/** 화면에 보이는 그대로 찍는다. 후처리까지 포함한 한 프레임을 렌더해 같은 태스크 안에서 바로 복사한다 (늦으면 빈 이미지). */
async function capture(): Promise<Blob> {
  post.render();
  const src = renderer.domElement;
  const out = document.createElement('canvas');
  out.width = src.width;
  out.height = src.height;
  out.getContext('2d')!.drawImage(src, 0, 0);
  return new Promise((resolve, reject) => out.toBlob((b) => (b ? resolve(b) : reject(new Error('사진 인코딩 실패'))), 'image/png'));
}

// 첫 화면: 승차권 뒤에서, 멀리서 본 열차가 풍경 속을 달린다
cabin.intro(() => document.querySelector('.train-notice, .train-ticket')?.getBoundingClientRect().top ?? innerHeight); // 승차권 위의 안내까지 피한다
mode = 'exterior';
const clock = new THREE.Timer();
// 탭이 숨겨졌다 돌아온 직후 첫 프레임 간격은 성능과 무관하니 조절기에 넣지 않는다
let skipSample = false;
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) skipSample = true;
});
let lastFrame = 0;
let notedAurora: number | undefined;
renderer.setAnimationLoop((t) => {
  // 멍 모드는 충전 중 오래 켜 두니 발열을 줄이려 30fps로 제한한다
  if (mode === 'ambient' && t - lastFrame < 1000 / 30 - 1) return;
  lastFrame = t;
  if (resized) { resized = false; resize(); }
  clock.update(t);
  // 첫 프레임은 rAF 시각이 Timer를 만든 시각보다 앞서 음수가 나온다. 그대로 두면 첫 화면이 멈춘 채
  // 탑승이 '첫 화면에서 오는 길'로 잡히지 않아, 누르는 순간 카메라가 가까운 자리로 뚝 끊겨 옮겨 갔다
  const raw = Math.max(clock.getDelta(), 0);
  const dt = Math.min(raw, 0.1);
  // 프레임이 계속 떨어지면 품질을 한 단계 내린다
  // 멍 모드는 일부러 30fps로 그리니 조절기 표본에서 뺀다 (안 그러면 평상시 품질까지 내려간다)
  const lower = skipSample || mode === 'ambient' ? null : governor.sample(raw);
  skipSample = false;
  if (lower) {
    quality = lower;
    applyQuality(effectiveQuality());
  }
  const raw0 = world.snapshot(new Date());
  const state = { ...raw0, transition: swap.update(raw0, dt) };
  hud.tick(state);
  shareSky(state);
  watch.update(state);
  cabin.update(state, dt, swap.station.skyYaw?.(state.progress));
  if (who && auroraEvent !== undefined && auroraEvent !== notedAurora) {
    notedAurora = auroraEvent;
    hud.note("북쪽 하늘에 오로라가 피었어요.");
  }
  swap.station.update(state, dt);
  arrivalLights.update(state, dt, cabin.camera, quality);
  // 멍 모드는 안팎 장면이 번갈아 바뀌어도 소리는 객실에서 듣는 그대로 둔다 (장면마다 소리가 출렁이지 않게)
  const where = heading === 'ambient' || !cameraEffects.outside ? 'cabin' : heading === 'terrace' ? 'terrace' : 'outside';
  sound.update(state, dt, where, U.tunnel.value);
  post.render();
});

await new Promise((shown) => requestAnimationFrame(() => requestAnimationFrame(shown))); // 장면이 실제로 그려진 뒤에 승차권 뒤를 비춘다
// 주소창에서 객실(# 뒤)을 바꾸거나 지우면 처음부터 다시 탄다. 그냥 두면 화면은 예전 객실에 남고, 초대 버튼은 아무도 없는 새 주소를 복사한다
// (초대 버튼이 쓰는 replaceState는 이 이벤트를 내지 않는다)
addEventListener('hashchange', () => location.reload());
const preview = new URLSearchParams(location.search);
if (preview.has('debug')) Object.assign(window, { __camera: cabin.camera, __scene: scene, __cabin: cabin, __renderer: renderer }); // 개발용: 카메라와 장면, 객실을 내놓는다 (전환 속도를 재거나 풍경을 한 겹씩 볼 때)
if (roomCode()) void import('./net/room'); // 초대받았으면 연결 코드를 미리 내려받아 둔다 (잇는 것은 탑승을 누른 뒤다)
who = await hud.waitForBoard();
sound.start(); // 탑승하기 탭의 사용자 입력 안에서 시작 (음소거로 탔으면 소리 없이)
void world.start();
alone();
// 초대 주소로 들어왔다: 탑승을 누른 지금 잇기 시작한다. 날아드는 동안 자리가 정해지면 그 자리에 바로 내려앉는다
// (같은 쪽 창으로 들어오는 자리일 때. 늦게 정해지거나 반대쪽 자리면 앉은 뒤에 옮긴다. scene/cabin.ts의 sit)
const invited = roomCode();
agreed = Boolean(invited);
greet = Boolean(invited);
setTimeout(() => { greet = false; }, 20_000); // 탈 때만: 빈 객실이었으면 나중에 온 사람 쪽으로 갑자기 돌지 않게
if (invited) void ride(invited);
if (enaCode && !invited) { // 친구 객실에서는 아직 타지 않는다
  ena = createEna(enaCode, who.name, outside, {
    reply: (text) => hud.addChat(ENA_NAME, text, false),
    error: (kind) => {
      if (kind === 'key') forgetKey();
      hud.note({ key: 'Gemini 키가 맞지 않아서 지웠어요. 새로 고치면 다시 물어볼게요.', off: '에나에게 말이 닿지 않았어요.' }[kind], 8000);
    },
  });
  alone();
  void cabin.sit(seat, enaSeat); // 날아 들어와 앉으면 에나를 본다
}
await go('seat'); // 탑승: 멀리서 창으로 날아 들어와 앉는다
ena?.greet();
// 개발용: ?riders=2,5 → 그 자리에 가짜 친구를 앉혀 본다 (친구 없이 실루엣·인원수·대화창을 볼 때). &bald=5 → 그 자리는 남자
const listed = (key: string) => (preview.get(key) ?? '').split(',').filter(Boolean).map(Number).filter(Number.isInteger);
if (preview.has('riders')) {
  const bald = listed('bald');
  const fake = listed('riders').map((at, i): Rider => ({ id: `preview-${i}`, name: i === 1 ? '열글자짜리긴이름친구' : `친구${i + 1}`, look: Number(bald.includes(at)), seat: at, since: 0 }));
  showRiders([{ id: 'me', ...who, seat, since: 0, sky: { weather: 'clear', temperature: 8, night: false } }, ...fake.map((rider, i): Rider => ({
    ...rider, away: i === 2, sky: ([{ weather: 'rain', temperature: 12, night: false }, { weather: 'clear', temperature: -3, night: true }] as const)[i],
  }))], 'me');
  if (preview.has('swap')) hud.showSwap('열글자짜리긴이름친구', 15_000); // &swap → 자리 바꾸기 카드
}

// 모듈 사이의 인터페이스 약속.
//
// 렌더링 규약
// - three 코어는 'three/webgpu', TSL은 'three/tsl'에서 import한다. 앱 코드에서 'three'를 직접 import하지 않는다.
//   애드온은 'three/addons/...'에서 import해도 된다 (같은 코어를 공유함, 0단계에서 확인).
// - 렌더러는 WebGPURenderer (미지원 기기는 WebGL2로 자동 대체, ?webgl 로 강제 가능).
//   GLSL ShaderMaterial·onBeforeCompile은 쓰지 않는다. 셰이더는 TSL/NodeMaterial로 만든다.
// - 후처리는 three의 RenderPipeline(TSL 노드)로 한다. EffectComposer는 쓰지 않는다.
// - 런타임 텍스처·모델은 src/ 에서 ESM import로 불러온다.
//
// main.ts가 아래 셋을 잇는다.
// - src/scene/index.ts:   createCabin(), createStation(id), createPost(renderer, scene, camera) → { render(), setQuality(q) }
// - src/systems/index.ts: createWorld(), detectQuality(backend), createSound(), createFpsGovernor(initial)
// - src/ui/index.ts:      createHud(handlers, invited, ena)

import type { Object3D, PerspectiveCamera } from 'three/webgpu';

/** 현실 날씨 원본 6종. 맑음·비 2종 연출로의 매핑은 scene 쪽에서 한다. */
export type Weather = 'clear' | 'cloudy' | 'rain' | 'snow' | 'fog' | 'storm';
export type StationId = 'wheat' | 'mirrorLake' | 'frostForest' | 'cloudSea' | 'flowerGarden';
/** 기기 성능 품질 단계. impl의 detectQuality()가 시작 시 한 번 정한다. */
export type Quality = 'low' | 'medium' | 'high';
export type Backend = 'webgpu' | 'webgl';
/** 로딩 진행률 콜백, 0..1 */
export type Progress = (fraction: number) => void;

/** 각도는 모두 라디안. 방위각은 북쪽 0, 시계 방향(동 π/2, 남 π, 서 3π/2). suncalc 2.x 값(도)을 라디안으로만 바꾸면 된다. */
export interface Horizontal {
  altitude: number;  // 지평선 위 고도, 0 = 지평선, π/2 = 천정
  azimuth: number;
}

/** impl이 매 프레임 만들고 art가 읽는다. */
export interface WorldState {
  now: Date;                 // 실제 시각 (URL 덮어쓰기 시 덮어쓴 시각)
  station: StationId;        // 운행 시간표(UTC)상 지금 역. 역마다 7분, 5개 역 한 바퀴 35분
  arrivalSeconds?: number;
  progress: number;          // 지금 역 구간 진행률 0..1
  nextStation: StationId;    // 다음 역 (main.ts가 미리 load한다)
  transition: number;        // 역 사이 '구름 속 통과' 강도 0..1. 구간 끝 20초 동안 0→1, 다음 구간 처음 20초 동안 1→0. 1 근처에서 역을 교체한다
  sun: Horizontal;
  moon: Horizontal & {
    phase: number;           // 0..1, 0 = 삭, 0.25 = 상현, 0.5 = 보름, 0.75 = 하현 (suncalc phase)
    illumination: number;    // 밝은 면 비율 0..1 (suncalc fraction)
  };
  weather: Weather;
  intensity: number;         // 날씨 강도 0..1
  windSpeed: number;         // m/s
  temperature: number;       // °C, 김 서림 계산용
}

/** 역 장면 (art). main.ts가 root를 장면에 붙인다. */
export interface StationScene {
  readonly root: Object3D;
  skyYaw?(progress: number): number;
  load(quality: Quality, onProgress?: Progress): Promise<void>;
  /** 실행 중 품질 단계 변경 (프레임이 떨어지면 main.ts가 내린다). */
  setQuality(quality: Quality): void;
  update(state: WorldState, dt: number): void;  // dt: 직전 프레임부터 지난 초
  dispose(): void;
}

export type AmbientView = 'auto' | 'seat' | 'terrace' | 'exterior';

/**
 * seat: 좌석에서 360° 둘러보기 / window: 김 서린 창 클로즈업(그림)
 * exterior: 열차 밖 3인칭 시점. 열차와 나란히 달리며 풍경이 흘러간다. 드래그로 열차 주위를 둘러본다. 머무는 동안 셔터로 찍는다.
 * terrace: 맨 뒤 칸 뒤쪽의 바깥 테라스(전망 데크)에 서서 밖을 본다. 멀어지는 선로와 풍경, 바람. 드래그로 둘러본다. 셔터로 찍을 수 있다.
 * ambient: 멍 모드(대시보드). 카메라가 좌석 창가·테라스·밖에서 보기를 천천히 오가는 자동 투어. 드래그 입력은 받지 않는다.
 */
export type CameraMode = 'seat' | 'window' | 'exterior' | 'terrace' | 'ambient';

/**
 * 객실 (art). 모든 역에서 공통.
 * 캔버스 포인터 입력(둘러보기 드래그, 창 닦기)은 Cabin이 canvas에 직접 붙여 처리한다.
 * 창 그림 → 별자리 연출도 Cabin 안에서 끝낸다.
 */
export interface Cabin {
  readonly root: Object3D;
  readonly camera: PerspectiveCamera;  // main.ts가 이 카메라로 렌더한다
  load(quality: Quality, canvas: HTMLElement, onProgress?: Progress): Promise<void>;
  /** 실행 중 품질 단계 변경. */
  setQuality(quality: Quality): void;
  update(state: WorldState, dt: number, skyYaw?: number): void;
  /**
   * 첫 화면: 밖에서 보기보다 멀리서, 달리는 열차를 본다 (승차권 뒤). load 뒤에 부른다. 여기서 setMode('seat')가 탑승이다 (창으로 날아 들어와 앉는다).
   * ticketTop은 승차권 윗변의 화면 y(px). 열차를 그 위에 남은 화면의 가운데에 둔다.
   */
  intro(ticketTop: () => number): void;
  setAmbientView(view: AmbientView): void;
  /** 카메라 전환 연출. 전환이 끝나면 resolve. */
  setMode(mode: CameraMode): Promise<void>;
  /**
   * 내 자리를 옮긴다 (0..7, glb의 seat 노드). 좌석 시점이면 카메라가 약 1초 동안 옮겨 가고 끝나면 resolve.
   * look을 주면 창 쪽 대각선 대신 그 자리에 앉은 사람을 바라본다 (같은 자리여도 돌아본다. 탑승해 처음 앉을 때 상대를 보게).
   */
  sit(seat: number, look?: number): Promise<void>;
  /**
   * 친구들이 앉은 자리. 자리마다 검은 실루엣이 앉는다.
   * 카메라가 객실 밖에 있을 때는 내 자리에도 실루엣을 둔다 (단체 사진). 혼자일 때도 두되, 혼자 테라스에 서 있을 때는 비운다.
   * looks[자리]는 그 자리에 앉은 사람의 모습 (Rider.look, 내 자리 포함). 없으면 0.
   */
  setFriends(seats: number[], looks?: number[]): void;
  /** 큰 창에 획을 시작할 때(빈 목록), 그릴 때(굵기 포함), 끝낼 때(완성된 획) 부를 함수를 정한다. 친구에게 보내는 데 쓴다. right는 오른쪽(부스 B) 큰 창인가. */
  onPen(listener: (stroke: Stroke, right: boolean, width?: number) => void): void;
  /** 고양이 차장이 내 자리 앞에서 검표 도장을 찍을 때 부를 함수를 정한다. */
  onWatch(listener: () => void): void;
  onStamp(listener: () => void): void;
  /**
   * 친구의 같은 소식을 받는다 (값은 이미 확인된 것). 획은 내 창에도 그려지고,
   * 모두가 손을 뗀 뒤 2초가 지나면 합쳐진 그림이 별자리로 날아간다.
   */
  friendPen(id: string, stroke: Stroke, right?: boolean, width?: number): void;
  dispose(): void;
}

/** 시간·날씨 (impl). */
export interface World {
  /** 탑승하기 탭 직후 호출. 위치 권한 요청, 날씨 첫 조회, 30분 갱신 시작. 위치 거절·실패 시 서울로 resolve (reject하지 않음). */
  start(): Promise<void>;
  /**
   * 매 프레임 호출. 개발용 URL 덮어쓰기를 반영한다 (모든 옵션은 docs/debug-urls.md):
   * ?weather=<Weather> &intensity=0..1 &time=HH:MM &temp=<°C> &wind=<m/s>
   * &station=<StationId> &progress=0..1 &transition=0..1 (구름 강도. station을 줘도 켜진다)
   * &arrive[=초] (탑승하고 그만큼 뒤에 역에 선다. 값이 없으면 25초)
   */
  snapshot(now: Date): WorldState;
}

/** 소리 (impl). Web Audio API. */
export interface Sound {
  /** 탑승하기 탭 처리 중(사용자 입력 안)에 동기로 호출해야 한다. 음소거(systems/sound의 muted)로 타면 소리 없이 시작한다. */
  start(): void;
  /** where: 듣는 자리 (기본 객실). 밖에 나가면 바깥 소리가 열리고 커진다 */
  update(state: WorldState, dt: number, where?: 'cabin' | 'terrace' | 'outside', tunnelCover?: number): void;
}

/** 화면 UI (impl). DOM 오버레이만 다룬다. 캔버스 입력은 건드리지 않는다. */
export interface HudHandlers {
  onDraw(): void;     // 창 그림 버튼 (누를 때마다 seat ↔ window)
  onOutside(): void;  // 밖에서 보기 버튼 (누를 때마다 seat ↔ exterior)
  onTerrace(): void;  // 테라스 버튼 (누를 때마다 seat ↔ terrace)
  onAmbientView(view: AmbientView): void;
  onAmbient(): void;  // 멍 모드 버튼 (seat ↔ ambient)
  onInvite(): void;   // 친구 초대 버튼: 방을 만들고(이미 있으면 그 방) 초대 주소를 복사·공유한다
  onNewRoom(): void;  // 새 객실 열기: 나만 지금 객실에서 나와 새 객실로 옮기고, 새 초대 주소를 복사·공유한다
  onSay(text: string): void | Promise<void>;  // 대화 한 줄 보내기
  onSeat(seat: number): void; // 좌석표에서 자리를 골랐다: 빈자리면 옮겨 앉고 (혼자일 때도), 친구 자리면 바꾸자고 청한다
  onSwap(yes: boolean): void; // 자리 바꾸기 카드에 답했다
  onShutter(): void;  // 셔터 버튼 (exterior·terrace에서 보임)
}
export interface Hud {
  setProgress: Progress;
  /** 로딩 끝 (장면이 그려지기 시작한 뒤) → 승차권 뒤로 장면이 비치고 탑승하기가 켜진다 → 누르면 그 자리에서 승차권의 이름과 모습(Rider.look)으로 resolve. */
  waitForBoard(): Promise<{ name: string; look: number }>;
  /** 현재 카메라 모드에 맞는 버튼만 보인다. seat: 창 그림·밖에서 보기·테라스·멍 모드 / window: 돌아가기 / exterior·terrace: 셔터·돌아가기 / ambient: 큰 시계·날씨만 (탭하면 돌아가기가 잠깐 보임, 화면 꺼짐 방지) / null: 모두 숨김(전환 중). */
  setMode(mode: CameraMode | null): void;
  /** 로딩 실패. 승차권 자리에 메시지와 '다시 시도'(새로고침) 버튼을 보인다. */
  showError(message: string): void;
  /** 매 프레임 호출. 멍 모드의 시계·날씨 표시, 밤 화면 어둡게 등에 쓴다 (내부에서 초당 1번 정도로 줄여 갱신). */
  tick(state: WorldState): void;
  /** 친구 객실을 열기 전에 초대 주소와 접속 주소 안내를 보이고 묻는다. */
  askOpen(): Promise<boolean>;
  /** 친구 객실: 이 탭이 뒤에 있을 때만, 알림을 허용한 사람에게 브라우저 알림을 띄운다. 같은 tag의 알림은 새것으로 바뀐다. */
  notify(body: string, tag: string): void;
  /** 친구 객실: 함께 탄 사람 (나 포함, self는 내 id). 방에 없으면 null. 좌석 시점에서만 보인다. */
  setRiders(riders: Rider[] | null, self?: string): void;
  /** 좌석표: 내 자리와, 친구가 앉은 자리의 이름. away는 자리를 비운 친구, asked는 내가 바꾸자고 청해 답을 기다리는 친구. */
  setSeats(mine: number, friends: Record<number, { name: string; away?: boolean; asked?: boolean }>): void;
  /** 자리 바꾸기 카드 (좌석 시점에서만 보인다). null이면 거둔다. ms는 답을 기다리는 시간. */
  showSwap(from: string | null, ms?: number): void;
  /** 친구 객실: 대화 한 줄을 화면에 더한다. name과 text는 바깥에서 온 글이라 글자 그대로만 보인다. from(친구 id)이 있으면 그 친구의 색으로 이름을 쓴다. */
  addChat(name: string, text: string, mine: boolean, from?: string, delivery?: import('./net/chat').Delivery): void;
  /** 잠깐 보이는 안내 한 줄 (초대 주소 복사, 연결 문제 등). ms 뒤에 사라진다 (기본 6초). */
  note(text: string, ms?: number): void;
  /** 검표 도장: 작은 승차권에 발자국 도장이 찍혔다가 사라진다 (좌석 시점에서만 보인다). */
  stamp(state: WorldState): void;
  /** 캡처 이미지(화면에 보이는 그대로)에 승차권 도장을 찍어 미리보기 → 공유/저장. 닫으면 resolve. */
  showPhoto(image: Blob, state: WorldState): Promise<void>;
}

/**
 * 함께 탄 사람 (친구 객실). id는 연결 라이브러리가 주는 사람 식별자, seat는 0..7 (아직 못 앉았으면 -1),
 * since는 그 자리에 앉은 시각(ms)으로 먼저 앉은 사람이 자리를 지키는 데 쓴다.
 * no는 같은 이름 가운데 몇 번째인가 (1부터, 아직 못 정했으면 없다. net/riders.ts의 numbered).
 * look은 실루엣 모습: 0 단발에 긴 치마(여자), 1 짧은 머리에 바지(남자).
 * away는 탭을 내려 두었는가 (자리 바꾸기를 청할 수 없다). sky는 위치를 허용한 사람만 있다.
 */
export type Rider = { id: string; name: string; look: number; seat: number; since: number; no?: number; away?: boolean; sky?: Sky };

/** 그 사람 동네의 하늘 (위치는 보내지 않는다). night는 해가 졌는가. */
export type Sky = { weather: Weather; temperature: number; night: boolean };

/** 창 그림 한 획: 큰 창 좌표 0..1의 점 목록. 친구에게 보낼 때 빈 목록은 '그리기 시작'을 뜻한다. */
export type Stroke = [number, number][];

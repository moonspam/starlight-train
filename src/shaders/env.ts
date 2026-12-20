// 객실·역·하늘·물·유리가 함께 읽는 환경 uniform. 값은 src/scene/env.ts 의 updateEnv()가 매 프레임 쓴다.
import * as THREE from 'three/webgpu';
import { uniform } from 'three/tsl';

export const U = {
  day: uniform(0),        // 0 밤 … 1 한낮 (해 고도)
  dusk: uniform(0),       // 노을 정도 (해가 지평선 근처일 때 1)
  tunnel: uniform(0),
  domeShift: uniform(0),
  lamp: uniform(1),       // 객실 램프 세기 (낮엔 약하게, 뇌우엔 깜빡임)
  sunDir: uniform(new THREE.Vector3(0, -1, 0)),
  moonDir: uniform(new THREE.Vector3(0, 1, 0)),
  moonPhase: uniform(0.5),
  aurora: uniform(0),
  auroraTime: uniform(0),
  auroraRibbon: uniform(1),
  auroraLift: uniform(0),
  moonIllum: uniform(1),
  zenith: uniform(new THREE.Color()),  // 하늘 꼭대기 색 (선형)
  horizon: uniform(new THREE.Color()), // 지평선 색 = 안개 색
  windowBounce: uniform(new THREE.Color(0, 0, 0)),
  sky: uniform(new THREE.Color()),     // 창으로 들어오는 하늘빛 (객실 보조광)
  cloud: uniform(0),      // 구름 양 0..1
  snow: uniform(0),       // 강수 중 눈의 비율
  rain: uniform(0),       // 비 세기 0..1
  fog: uniform(0),        // 안개 농도 0..1
  veil: uniform(0),       // 안개 날씨 0..1 (하늘까지 뿌옇다)
  wind: uniform(3),       // m/s
  drift: uniform(0),      // 바람에 흘러간 거리 (m). 시간에 바람을 곱하면 바람이 바뀔 때 그동안의 시간만큼 한꺼번에 밀린다
  rolling: uniform(1), // 정차 0 … 순항 1
  approach: uniform(0),
  arrivalAge: uniform(4), // 도착 후 초, 4에서 종료
  offset: uniform(0),     // 열차가 달린 거리 (m), 원경 스크롤용
  breath: uniform(0.5),   // 김 서림 짙기 0..1 (기온이 낮을수록 짙다)
};

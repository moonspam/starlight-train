import { tunnelPass, lampSpacing } from './tunnel';
// WorldState → 환경 uniform. 시간대별 에셋 없이 해 고도 하나로 낮·노을·밤을 잇는다.
import * as THREE from 'three/webgpu';
import type { Quality, WorldState } from '../types';
import { auroraAt, auroraFlow, auroraVisibility, followAurora } from '../systems/aurora';
import { U } from '../shaders/env';

/** 한 주기(progress 0→1, 7분) 동안 달리는 거리. 정자는 한 주기에 한 번 지나간다. */
export const LOOP = 2400;

/**
 * 방위 → three 방향. 열차 맨 뒤 큰 창(-z)이 남쪽을 보게 둔다(해·달이 창에 잘 걸리도록).
 * 북 = +z, 동 = -x (북을 보고 섰을 때 오른쪽).
 */
function dirFrom(altitude: number, azimuth: number, out = new THREE.Vector3()) {
  const c = Math.cos(altitude);
  return out.set(-Math.sin(azimuth) * c, Math.sin(altitude), Math.cos(azimuth) * c);
}

// 개발용 덮어쓰기: ?quality=low|medium|high, ?sun=<고도 도>, ?sunaz=<방위 도> (시간대 확인용)
const q = new URLSearchParams(location.search);
const auroraMode = q.get('aurora');
const PREVIEW_SECONDS = 60;
const previewWindow = { start: 0, duration: 1500 };
let previewStarted: number | undefined;
let followAuroraVisibility: ReturnType<typeof followAurora> | undefined;
export let auroraEvent: number | undefined;
const QUALITIES: Quality[] = ['low', 'medium', 'high'];
const qParam = q.get('quality') as Quality | null;
const forcedQuality = qParam && QUALITIES.includes(qParam) ? qParam : null;
const sunDeg = Number(q.get('sun'));
const forcedSun = q.has('sun') && Number.isFinite(sunDeg) ? THREE.MathUtils.degToRad(THREE.MathUtils.clamp(sunDeg, -90, 90)) : null;
const azDeg = Number(q.get('sunaz'));
const forcedAz = q.has('sunaz') && Number.isFinite(azDeg) ? THREE.MathUtils.degToRad(azDeg) : null; // 개발용: 해 방위 (도)
// 개발용: ?moon=<고도 도> &moonaz=<방위 도> &moonphase=<0 삭, 0.5 보름> (달이 뜬 하늘을 아무 때나 볼 때)
const degParam = (key: string) => (q.has(key) && Number.isFinite(Number(q.get(key))) ? THREE.MathUtils.degToRad(Number(q.get(key))) : null);
const forcedMoon = degParam('moon'), forcedMoonAz = degParam('moonaz');
const phaseParam = Number(q.get('moonphase'));
const forcedPhase = q.has('moonphase') && Number.isFinite(phaseParam) ? THREE.MathUtils.euclideanModulo(phaseParam, 1) : null;

/** 렌더 카메라 (cabin이 만들고 station이 수면 반사 설정에 쓴다) */
export const shared = { camera: null as THREE.Camera | null };
export const cameraEffects = { cloud: 0, outside: false, fade: 0 };

export const quality = { value: 'high' as Quality };
export function setQuality(qv: Quality) {
  quality.value = forcedQuality ?? qv;
}

/** JS 쪽에서도 쓰는 값 (블룸·카메라 등) */
export const env = { day: 0, dusk: 0, temperature: 8, time: 0, wind: 3 };

const C = (h: number) => new THREE.Color(h);
const NIGHT_Z = C(0x0a1a52), NIGHT_H = C(0x2a56a8);   // 02의 짙고 선명한 남색 밤하늘
const DAY_Z = C(0x1a58d0), DAY_H = C(0x86c2f2);       // 01의 진한 파랑 낮
const DUSK_Z = C(0x4a3f8f), DUSK_H = C(0xf2955a);     // 노을
const GREY_Z = C(0x2c3848), GREY_H = C(0x56657a);     // 비구름 (낮에도 하얗게 날지 않게 짙은 푸른 회색)
const tmp = new THREE.Color();
// Linear diffuse ground returns, before sky, weather and window attenuation.
const terrain: Record<WorldState['station'], THREE.Color> = {
  wheat: new THREE.Color(1, .63, .26),
  mirrorLake: new THREE.Color(.27, .68, .87),
  frostForest: new THREE.Color(.76, .91, 1),
  cloudSea: new THREE.Color(.82, .82, 1),
  flowerGarden: new THREE.Color(1, .47, .56),
};
const auroraTint = new THREE.Color(.12, .88, .69);
const WHITE = new THREE.Color(0.95, 0.92, 0.85);
const FOG_NIGHT = C(0x1c2740), FOG_DAY = C(0xb9c6d0); // 안개 날씨: 파란 하늘 대신 희뿌연 잿빛 (밤엔 어두운 남회색)
const haze = new THREE.Color();
let flicker = 0;
let snowStation: WorldState['station'] | undefined;

/** 날씨가 바뀌면 서서히 따라가는 값. 하나가 0에서 1까지 가는 데 SLOW초, 탑승 직후 처음 받은 날씨는 QUICK초 */
const SLOW = 45, QUICK = 6;
const eased = { rain: 0, cloud: 0, fog: 0, veil: 0, wind: 0, breath: 0 };
let seen: WorldState['weather'] | undefined; // 지난 프레임의 날씨
let changes = 0;
let quick = 0; // 빠르게 따라가는 남은 시간 (초)
function ease(target: typeof eased, weather: WorldState['weather'], dt: number) {
  if (seen === undefined) Object.assign(eased, target); // 첫 프레임은 바로 그 날씨
  else if (seen !== weather && changes++ === 0) quick = QUICK;
  seen = weather;
  const step = dt / (quick > 0 ? QUICK : SLOW);
  quick = Math.max(0, quick - dt);
  for (const key of Object.keys(eased) as (keyof typeof eased)[]) {
    const reach = key === 'wind' ? step * 12 : step; // 바람은 m/s라 12m/s를 한 번에 가는 폭으로 본다
    eased[key] += THREE.MathUtils.clamp(target[key] - eased[key], -reach, reach);
  }
}

function updateAurora(state: WorldState, altitude: number, dt: number) {
  const now = state.now.getTime();
  const preview = auroraMode === 'preview';
  const forced = auroraMode !== null && auroraMode !== '0';
  const event = forced ? previewWindow : auroraMode === '0' ? undefined : auroraAt(now);
  let seconds = forced ? env.time : (now - (event?.start ?? now)) / 1000;
  if (preview) {
    const clock = performance.now();
    previewStarted ??= clock;
    seconds = ((clock - previewStarted) / 1000) % (PREVIEW_SECONDS + 5);
  }
  const visibility = forced
    ? auroraVisibility(-1, 'clear', state.station)
    : auroraVisibility(altitude, state.weather, state.station);
  followAuroraVisibility ??= followAurora(visibility);
  const gate = followAuroraVisibility(visibility, dt);
  auroraEvent = event && visibility > 0 && (!preview || seconds < PREVIEW_SECONDS)
    ? forced ? -1 : event.start
    : undefined;

  const scale = preview ? previewWindow.duration / PREVIEW_SECONDS : 1;
  const flow = event && (!forced || preview) ? auroraFlow(event, seconds * scale) : undefined;
  U.aurora.value = event ? gate * (flow?.strength ?? 1) : 0;
  U.auroraRibbon.value = flow?.ribbon ?? 1;
  U.auroraLift.value = flow?.lift ?? 0;
  U.auroraTime.value = (flow?.motion ?? seconds) / scale;
}

export function updateEnv(s: WorldState, dt: number, skyYaw = 0) {
  env.time += dt;
  const alt = forcedSun ?? s.sun.altitude;
  updateAurora(s, alt, dt);
  const day = THREE.MathUtils.smoothstep(alt, -0.12, 0.2);
  const dusk = Math.max(0, 1 - Math.abs(alt - 0.02) / 0.16) * (1 - day * 0.5);
  dirFrom(alt, (forcedAz ?? s.sun.azimuth) - skyYaw, U.sunDir.value);
  dirFrom(forcedMoon ?? s.moon.altitude, (forcedMoonAz ?? s.moon.azimuth) - skyYaw, U.moonDir.value);
  U.moonPhase.value = forcedPhase ?? s.moon.phase;
  U.moonIllum.value = forcedPhase === null ? s.moon.illumination : (1 - Math.cos(forcedPhase * Math.PI * 2)) / 2;

  // 날씨마다 하늘·빛·비·안개의 세기를 따로 서서히 바꾼다
  const k = THREE.MathUtils.clamp(s.intensity, 0, 1);
  const rainy = s.weather === 'rain' || s.weather === 'storm' || s.weather === 'snow';
  const rainTarget = rainy ? 0.35 + 0.65 * k : 0;
  const cloudTarget = rainy ? 0.75 + 0.25 * k : s.weather === 'cloudy' ? 0.3 + 0.5 * k : s.weather === 'fog' ? 0.25 : 0.22 - 0.12 * day; // 맑은 낮은 옅은 구름만
  ease({
    rain: rainTarget,
    cloud: cloudTarget,
    fog: s.weather === 'fog' ? 0.3 + 0.5 * k : rainy ? 0.2 * k : 0,
    veil: Number(s.weather === 'fog'),
    wind: s.windSpeed,
    breath: THREE.MathUtils.clamp((18 - s.temperature) / 22, 0.25, 1),
  }, s.weather, dt);
  const { rain, cloud, fog, veil } = eased;

  const z = U.zenith.value, h = U.horizon.value;
  z.copy(NIGHT_Z).lerp(DAY_Z, day).lerp(DUSK_Z, dusk * 0.7).lerp(GREY_Z, rain * (0.4 + 0.5 * day));
  h.copy(NIGHT_H).lerp(DAY_H, day).lerp(DUSK_H, dusk).lerp(GREY_H, rain * (0.4 + 0.5 * day));
  // 안개 날씨: 하늘과 먼 풍경이 같은 잿빛으로 잠긴다 (파란 하늘 아래 먼 산만 하늘색 벽이 되지 않게)
  haze.copy(FOG_NIGHT).lerp(FOG_DAY, day).lerp(DUSK_H, dusk * 0.4);
  h.lerp(haze, veil * 0.9);
  z.lerp(haze, veil * 0.75);
  // 창으로 들어오는 하늘빛: 밤엔 아주 약한 남색, 낮엔 밝은 하늘색
  // 그림자 쪽은 차가운 하늘빛 (낮)
  U.sky.value.copy(h).lerp(tmp.copy(z), 0.3).lerp(WHITE, 0.35 * day).multiplyScalar(0.08 + 0.92 * day * (1 - 0.45 * rain));

  const ground = U.windowBounce.value;
  const overcast = Math.max(veil, rain, cloud * .65);
  ground.copy(terrain[s.station]).lerp(WHITE, overcast * .58).lerp(h, dusk * .48);
  ground.multiplyScalar(day * (1 - .52 * overcast) * (1 - s.transition * .8));
  ground.add(tmp.copy(auroraTint).multiplyScalar(U.aurora.value * .48));

  const pass = tunnelPass(s, LOOP);
  U.tunnel.value = pass.cover;
  if (pass.cover > 0) {
    U.sky.value.multiplyScalar(1 - .97 * pass.cover);
    ground.multiplyScalar(1 - pass.cover);
    const pool = (.5 - .5 * Math.cos(pass.z * Math.PI * 2 / lampSpacing)) ** 3;
    ground.add(tmp.setRGB(1, .45, .14).multiplyScalar(.78 * pool * pass.cover));
  }

  // 램프: 밤엔 주 조명, 낮엔 약하게. 뇌우는 가끔 깜빡인다.
  let lamp = 1 - 0.9 * day * (1 - pass.cover); // 낮엔 거의 끈다
  if (s.weather === 'storm') {
    if (flicker <= 0 && Math.random() < dt * 0.35) flicker = 0.25 + Math.random() * 0.35;
    if (flicker > 0) {
      flicker -= dt;
      lamp *= 0.35 + 0.65 * (Math.sin(env.time * 60) > 0 ? 1 : 0.2);
    }
  }
  U.lamp.value = lamp;
  U.day.value = day;
  U.dusk.value = dusk;
  U.cloud.value = cloud;
  // U.rain은 전체 강수량이다. 역 전환 때는 즉시, 같은 역에서 비와 눈이 바뀌면 8초간 섞는다.
  const snow = Number(s.weather === 'snow');
  if (s.station !== snowStation || U.rain.value === 0 || rain === 0) U.snow.value = snow;
  else if (rainy) U.snow.value = THREE.MathUtils.clamp(snow, U.snow.value - dt / 8, U.snow.value + dt / 8);
  snowStation = s.station;
  U.rain.value = rain;
  U.fog.value = fog;
  U.veil.value = veil;
  U.wind.value = eased.wind;
  U.drift.value += eased.wind * dt;
  const previous = U.offset.value / LOOP;
  // Only trigger on a continuous arrival, never when loading a parked train.
  U.arrivalAge.value = s.progress === .5 && previous >= .485 && previous < .5
    ? 0 : Math.min(4, U.arrivalAge.value + dt);
  U.rolling.value = Math.min(1, Math.sqrt(Math.abs(s.progress - .5) / .015));
  U.offset.value = s.progress * LOOP;
  U.breath.value = eased.breath;
  env.day = day;
  env.dusk = dusk;
  env.temperature = s.temperature;
  env.wind = eased.wind;
}

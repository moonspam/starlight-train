import { getMoonIllumination, getMoonPosition, getPosition } from 'suncalc';
import type { Backend, Horizontal, Quality, StationId, Weather, World, WorldState } from '../types';

type Conditions = Pick<WorldState, 'weather' | 'intensity' | 'windSpeed' | 'temperature'>;
type Coordinates = Pick<GeolocationCoordinates, 'latitude' | 'longitude'>;

const SEOUL: Coordinates = { latitude: 37.5665, longitude: 126.9780 };
const DEFAULT: Conditions = { weather: 'clear', intensity: 0, windSpeed: 3, temperature: 8 };
const WEATHER: Weather[] = ['clear', 'cloudy', 'rain', 'snow', 'fog', 'storm'];
const STATIONS: StationId[] = ['wheat', 'mirrorLake', 'frostForest', 'cloudSea', 'flowerGarden'];
const weatherLocation = Symbol('weatherLocation');
type LocationLabel = '서울' | '내 위치';
type WeatherReading = Conditions & { locationLabel?: LocationLabel };

export function getLocationLabel(state: WorldState): LocationLabel | undefined {
  return (state as WorldState & { [weatherLocation]?: LocationLabel })[weatherLocation];
}
const FLOOR: Record<Weather, number> = { clear: 0, cloudy: 0.55, fog: 0.5, rain: 0.25, snow: 0.25, storm: 0.65 };
const clamp = (value: number) => Math.max(0, Math.min(1, value));

// Open-Meteo WMO codes: 0–1 clear, 2–3 cloudy, 45/48 fog, 51–67/80–82 rain,
// 71–77/85–86 snow, 95–99 storm. Unknown codes leave the previous forecast intact.
export function weatherFromCode(code: number): Weather | undefined {
  if ([0, 1].includes(code)) return 'clear';
  if ([2, 3].includes(code)) return 'cloudy';
  if ([45, 48].includes(code)) return 'fog';
  if ([51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82].includes(code)) return 'rain';
  if ([71, 73, 75, 77, 85, 86].includes(code)) return 'snow';
  if ([95, 96, 99].includes(code)) return 'storm';
}

export function readConditions(current: unknown): Conditions | undefined {
  if (!current || typeof current !== 'object') return;
  const { weather_code, precipitation, wind_speed_10m, temperature_2m } =
    current as Record<string, unknown>;
  if (
    typeof weather_code !== 'number' ||
    typeof precipitation !== 'number' || !Number.isFinite(precipitation) || precipitation < 0 ||
    typeof wind_speed_10m !== 'number' || !Number.isFinite(wind_speed_10m) || wind_speed_10m < 0 ||
    typeof temperature_2m !== 'number' || !Number.isFinite(temperature_2m)
  ) return;

  const weather = weatherFromCode(weather_code);
  if (!weather) return;
  // Dry weather uses a fixed intensity; precipitation reaches full intensity at 2 mm per API interval.
  const wet = weather === 'rain' || weather === 'snow' || weather === 'storm';
  const intensity = wet ? Math.max(FLOOR[weather], clamp(precipitation / 2)) : FLOOR[weather];
  return { weather, intensity, windSpeed: wind_speed_10m, temperature: temperature_2m };
}

export function parseOverrides(params: URLSearchParams) {
  const number = (key: string) => {
    const text = params.get(key)?.trim();
    return text && Number.isFinite(Number(text)) ? Number(text) : undefined;
  };
  const weather = WEATHER.find((candidate) => candidate === params.get('weather'));
  const intensity = number('intensity');
  const windSpeed = number('wind');
  const progress = number('progress');
  const transition = number('transition');
  const time = params.get('time') ?? '';
  const arrive = number('arrive');
  return {
    weather,
    intensity: intensity === undefined ? undefined : clamp(intensity),
    temperature: number('temp'),
    windSpeed: windSpeed === undefined ? undefined : Math.max(0, windSpeed),
    time: /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time) ? time : undefined,
    station: STATIONS.find((station) => station === params.get('station')),
    progress: progress === undefined ? undefined : clamp(progress),
    transition: transition === undefined ? undefined : clamp(transition),
    /** 탑승하고 이만큼(초) 뒤에 역 한가운데에 서도록 운행 시계를 당긴다 (정차·출발 소리를 바로 들어 볼 때) */
    arrive: params.has('arrive') ? Math.max(0, arrive ?? 25) : undefined,
  };
}

/** 운행표의 한 구간(ms)과 그 가운데의 정차 시각. routeAt과 같아야 한다 */
const SEGMENT = 420_000;
export function arrivalShift(nowMs: number, seconds: number) {
  return (((SEGMENT / 2 - seconds * 1000 - nowMs) % SEGMENT) + SEGMENT) % SEGMENT;
}

export function overrideTime(now: Date, time?: string): Date {
  if (!time) return now;
  const [hours, minutes] = time.split(':').map(Number);
  const date = new Date(now);
  date.setHours(hours, minutes, 0, 0);
  return date;
}

export function toRadians({ azimuth, altitude }: Horizontal): Horizontal {
  return { azimuth: azimuth * Math.PI / 180, altitude: altitude * Math.PI / 180 };
}

export function arrivalSeconds(ms: number) {
  const elapsed = ((ms % SEGMENT) + SEGMENT) % SEGMENT;
  const until = SEGMENT / 2 - 6000 - elapsed;
  return Math.ceil((until < -12000 ? until + SEGMENT : Math.max(0, until)) / 1000);
}

export function routeAt(now: Date, overrides: { station?: StationId; progress?: number; transition?: number }) {
  const segment = SEGMENT;
  const cycle = segment * STATIONS.length;
  const elapsed = (now.getTime() % cycle + cycle) % cycle;
  const index = overrides.station ? STATIONS.indexOf(overrides.station) : Math.floor(elapsed / segment);
  const seconds = (elapsed % segment) / 1000;
  const duration = segment / 1000;
  const edge = clamp(1 - Math.min(seconds, duration - seconds) / 20);
  // Every station's platform is at 0.5. Brake into it and ease out of a 12 s stop.
  const fromMidpoint = seconds - duration / 2;
  const leg = clamp((Math.abs(fromMidpoint) - 6) / 6);
  const brakingDistance = 6 * leg * leg * (2 - leg);
  const movingDistance = Math.max(0, Math.abs(fromMidpoint) - 12);
  const scheduledProgress = 0.5 + Math.sign(fromMidpoint) * (movingDistance + brakingDistance) / (duration - 12);
  return {
    station: STATIONS[index],
    nextStation: STATIONS[(index + 1) % STATIONS.length],
    progress: overrides.progress ?? scheduledProgress,
    transition: overrides.transition ?? (overrides.station ? 0 : edge * edge * (3 - 2 * edge)),
  };
}

function locate(onLatePosition: (coordinates: Coordinates) => void): Promise<Coordinates> {
  return new Promise((resolve) => {
    if (!navigator.geolocation) return resolve(SEOUL);
    // The browser's geolocation timeout excludes time waiting for permission.
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      resolve(SEOUL);
    }, 8000);
    const finish = (coordinates: Coordinates) => {
      clearTimeout(timer);
      resolve(coordinates);
    };
    try {
      navigator.geolocation.getCurrentPosition(
        ({ coords }) => timedOut ? onLatePosition(coords) : finish(coords),
        () => finish(SEOUL),
        { timeout: 8000, maximumAge: 300_000 },
      );
    } catch {
      finish(SEOUL);
    }
  });
}

export function createWorld(): World {
  const overrides = parseOverrides(new URLSearchParams(location.search));
  let coordinates = SEOUL;
  let conditions: WeatherReading = DEFAULT;
  let started: Promise<void> | undefined;
  let shift = 0; // ?arrive: 운행 시계를 당긴 만큼(ms)

  let read = -Infinity; // 날씨를 마지막으로 받은 때
  async function refresh() {
    const requestedPosition = coordinates;
    const params = new URLSearchParams({
      latitude: requestedPosition.latitude.toFixed(2),
      longitude: requestedPosition.longitude.toFixed(2),
      current: 'weather_code,precipitation,wind_speed_10m,temperature_2m',
      wind_speed_unit: 'ms',
    });
    try {
      const response = await fetch(`https://api.open-meteo.com/v1/forecast?${params}`, {
        signal: AbortSignal.timeout(8000),
      });
      if (!response.ok) return;
      const next = readConditions((await response.json())?.current);
      if (next && coordinates === requestedPosition) {
        read = Date.now();
        conditions = { ...next, locationLabel: requestedPosition === SEOUL ? '서울' : '내 위치' };
      }
    } catch {
      // Keep the last complete reading through offline periods and timeouts.
    }
  }

  return {
    start() {
      if (!started && overrides.arrive !== undefined) shift = arrivalShift(Date.now(), overrides.arrive);
      return started ??= (async () => {
        coordinates = await locate((position) => {
          coordinates = position;
          void refresh();
        }).catch(() => SEOUL);
        await refresh();
        // 30분마다. 받지 못했으면 2분 뒤에 다시 시도하고, 재워 둔 탭으로 돌아오면 (그동안 타이머가 멈춰 있었다) 바로 받는다
        const due = () => { if (!globalThis.document?.hidden && Date.now() - read >= 30 * 60_000) void refresh(); };
        setInterval(due, 2 * 60_000);
        globalThis.document?.addEventListener('visibilitychange', due); // 시험(브라우저 밖)에는 document가 없다
      })();
    },
    snapshot(now) {
      const date = overrideTime(now, overrides.time);
      const { latitude, longitude } = coordinates;
      const { phase, fraction } = getMoonIllumination(date);
      return {
        now: date,
        [weatherLocation]: conditions.locationLabel,
        ...routeAt(new Date(now.getTime() + shift), overrides),
        arrivalSeconds: overrides.progress === undefined ? arrivalSeconds(now.getTime() + shift) : undefined,
        sun: toRadians(getPosition(date, latitude, longitude)),
        moon: { ...toRadians(getMoonPosition(date, latitude, longitude)), phase, illumination: fraction },
        weather: overrides.weather ?? conditions.weather,
        intensity: overrides.intensity ?? (overrides.weather ? FLOOR[overrides.weather] : conditions.intensity),
        windSpeed: overrides.windSpeed ?? conditions.windSpeed,
        temperature: overrides.temperature ?? conditions.temperature,
      };
    },
  };
}

type DeviceSignals = { cores?: number; memory?: number; shortEdge?: number };

export function qualityFor(backend: Backend, { cores, memory, shortEdge }: DeviceSignals): Quality {
  // Below 4 cores, 4 GiB or 360 CSS px, drop one tier. Missing signals pass.
  const constrained = (cores ?? 4) < 4 || (memory ?? 4) < 4 || (shortEdge ?? 360) < 360;
  if (backend === 'webgpu') return constrained ? 'medium' : 'high';
  return constrained ? 'low' : 'medium';
}

export function detectQuality(backend: Backend): Quality {
  return qualityFor(backend, {
    cores: navigator.hardwareConcurrency,
    memory: (navigator as Navigator & { deviceMemory?: number }).deviceMemory,
    shortEdge: Math.min(screen.width, screen.height),
  });
}

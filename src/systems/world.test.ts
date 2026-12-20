import { getMoonIllumination, getMoonPosition, getPosition } from 'suncalc';
import { describe, expect, it, vi } from 'vitest';
import { arrivalSeconds, arrivalShift, createWorld, getLocationLabel, overrideTime, parseOverrides, qualityFor, readConditions, routeAt, toRadians, weatherFromCode } from './world';

describe('current weather', () => {
  it.each([
    ['clear', [0, 1]],
    ['cloudy', [2, 3]],
    ['fog', [45, 48]],
    ['rain', [51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82]],
    ['snow', [71, 73, 75, 77, 85, 86]],
    ['storm', [95, 96, 99]],
  ] as const)('maps %s codes', (weather, codes) => {
    expect(codes.map(weatherFromCode)).toEqual(codes.map(() => weather));
  });

  it('scales precipitation and rejects malformed readings', () => {
    const current = { weather_code: 61, precipitation: 1, wind_speed_10m: 9, temperature_2m: -2 };
    expect(readConditions(current)).toEqual({ weather: 'rain', intensity: 0.5, windSpeed: 9, temperature: -2 });
    expect(readConditions({ ...current, precipitation: 0 })?.intensity).toBe(0.25);
    expect(readConditions({ ...current, precipitation: 4 })?.intensity).toBe(1);
    expect(readConditions({ ...current, weather_code: 4 })).toBeUndefined();
    expect(readConditions({ ...current, temperature_2m: null })).toBeUndefined();
  });
});

it('parses and applies URL overrides on the current local date', () => {
  const overrides = parseOverrides(new URLSearchParams('weather=snow&intensity=2&time=02:37&temp=-8&wind=0'));
  expect(overrides).toMatchObject({ weather: 'snow', intensity: 1, time: '02:37', temperature: -8, windSpeed: 0 });
  const today = new Date(2026, 10, 28, 15);
  expect(overrideTime(today, overrides.time)).toEqual(new Date(2026, 10, 28, 2, 37));
  expect(today.getHours()).toBe(15);
  expect(parseOverrides(new URLSearchParams('weather=mist&intensity=-1&time=24:00&temp=&wind=Infinity')))
    .toMatchObject({ weather: undefined, intensity: 0, time: undefined, temperature: undefined, windSpeed: undefined });
});

it('converts north-clockwise bearings and signed elevations to radians', () => {
  expect([0, 90, 180, 270].map((azimuth) => toRadians({ azimuth, altitude: -30 }).azimuth))
    .toEqual([0, Math.PI / 2, Math.PI, 3 * Math.PI / 2]);
  expect(toRadians({ azimuth: 0, altitude: -30 }).altitude).toBeCloseTo(-Math.PI / 6);
});

const route = (seconds: number, query = '') => routeAt(new Date(seconds * 1000), parseOverrides(new URLSearchParams(query)));

it('loops through each station in order at seven-minute boundaries', () => {
  const stations = ['wheat', 'mirrorLake', 'frostForest', 'cloudSea', 'flowerGarden', 'wheat'];
  for (let i = 0; i < 5; i++) {
    expect(route(i * 420)).toEqual({ station: stations[i], nextStation: stations[i + 1], progress: 0, transition: 1 });
    expect(route((i + 1) * 420 - 0.001).station).toBe(stations[i]);
  }
  expect(route(2100)).toEqual(route(0));
});

it('eases into and out of transitions over twenty seconds on each side', () => {
  expect([399, 400, 405, 410, 415, 420, 425, 430, 435, 440, 441].map((s) => route(s).transition))
    .toEqual([0, 0, 0.15625, 0.5, 0.84375, 1, 0.84375, 0.5, 0.15625, 0, 0].map((value) => expect.closeTo(value, 6)));
});

it('freezes the selected station and supports an independent fixed progress', () => {
  expect(route(420, 'station=flowerGarden')).toEqual({ station: 'flowerGarden', nextStation: 'wheat', progress: 0, transition: 0 });
  expect(route(123, 'station=cloudSea&progress=0.2')).toEqual({ station: 'cloudSea', nextStation: 'flowerGarden', progress: 0.2, transition: 0 });
  expect(route(500, 'station=invalid&progress=2')).toMatchObject({ station: 'mirrorLake', progress: 1 });
  expect(route(500, 'progress=')).toEqual(route(500));
});

it('forces the cloud transition, even over a fixed station', () => {
  expect(route(123, 'station=cloudSea&transition=0.6').transition).toBe(0.6);
  expect(route(123, 'transition=2').transition).toBe(1);
  expect(route(420, 'transition=0').transition).toBe(0);
  expect(route(420, 'transition=')).toEqual(route(420));
});

it('brakes at the platform, holds for twelve seconds, then departs', () => {
  expect([204, 210, 216].map((seconds) => route(seconds).progress)).toEqual([0.5, 0.5, 0.5]);
  expect(route(203).progress).toBeLessThan(0.5);
  expect(route(217).progress).toBeGreaterThan(0.5);
  expect(route(210 + 420 * 3).progress).toBe(0.5);
});

it('keeps the UTC schedule and cloud transition when only the scene progress is frozen', () => {
  for (const seconds of [200, 410, 420, 430, 600]) {
    expect(route(seconds, 'progress=0.98')).toEqual({ ...route(seconds), progress: 0.98 });
  }
});

it('keeps the epoch schedule continuous at UTC midnight', () => {
  const midnight = Date.parse('1970-01-02T00:00:00Z') / 1000;
  expect(route(midnight - 1)).toMatchObject({ station: 'wheat', progress: expect.closeTo(287 / 408) });
  expect(route(midnight)).toEqual(route(300));
  expect(route(-0.001).station).toBe('flowerGarden');
});

it('recomputes both sky positions for the override while keeping the UTC route moving', () => {
  vi.stubGlobal('location', { search: '?weather=rain&time=21:12&temp=0&wind=0' });
  try {
    const now = new Date(2026, 10, 28, 12, 1);
    const date = new Date(2026, 10, 28, 21, 12);
    const { phase, fraction } = getMoonIllumination(date);
    const state = createWorld().snapshot(now);
    expect(state).toMatchObject({
      now: date,
      ...routeAt(now, {}),
      weather: 'rain',
      intensity: 0.25,
      temperature: 0,
      windSpeed: 0,
      sun: toRadians(getPosition(date, 37.5665, 126.978)),
      moon: { ...toRadians(getMoonPosition(date, 37.5665, 126.978)), phase, illumination: fraction },
    });
  } finally {
    vi.unstubAllGlobals();
  }
});

it('uses a late geolocation fix and discards the stale fallback response', async () => {
  vi.useFakeTimers();
  vi.stubGlobal('location', { search: '' });
  let found!: PositionCallback;
  vi.stubGlobal('navigator', {
    geolocation: { getCurrentPosition: (callback: PositionCallback) => { found = callback; } },
  });
  const report = (weather_code: number) => Response.json({
    current: { weather_code, precipitation: 0, wind_speed_10m: 1, temperature_2m: 8 },
  });
  let finishFallback!: (response: Response) => void;
  const fetch = vi.fn<(url: string) => Promise<Response>>()
    .mockImplementationOnce(() => new Promise((resolve) => { finishFallback = resolve; }))
    .mockResolvedValueOnce(report(71));
  vi.stubGlobal('fetch', fetch);
  try {
    const world = createWorld();
    const start = world.start();
    await vi.advanceTimersByTimeAsync(8000);
    expect(getLocationLabel(world.snapshot(new Date()))).toBeUndefined();
    const params = (index: number) => new URL(fetch.mock.calls[index][0]).searchParams;
    expect(params(0).get('latitude')).toBe('37.57');
    expect(params(0).get('longitude')).toBe('126.98');

    const coords = { latitude: 35.12345, longitude: 129.08765 };
    found({ coords } as GeolocationPosition);
    expect(getLocationLabel(world.snapshot(new Date()))).toBeUndefined();
    await vi.advanceTimersByTimeAsync(0);
    expect(params(1).get('latitude')).toBe('35.12');
    expect(params(1).get('longitude')).toBe('129.09');
    finishFallback(report(0));
    await start;
    const now = new Date();
    expect(getLocationLabel(world.snapshot(now))).toBe('내 위치');
    expect(world.snapshot(now).weather).toBe('snow');
    expect(world.snapshot(now).sun).toEqual(toRadians(getPosition(now, coords.latitude, coords.longitude)));
  } finally {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});

it('keeps the last successful weather and its location after a late location fetch fails', async () => {
  vi.useFakeTimers();
  vi.stubGlobal('location', { search: '' });
  let found!: PositionCallback;
  vi.stubGlobal('navigator', {
    geolocation: { getCurrentPosition: (callback: PositionCallback) => { found = callback; } },
  });
  vi.stubGlobal('fetch', vi.fn()
    .mockResolvedValueOnce(Response.json({
      current: { weather_code: 61, precipitation: 0, wind_speed_10m: 1, temperature_2m: 8 },
    }))
    .mockRejectedValueOnce(new Error('offline')));
  try {
    const world = createWorld();
    const start = world.start();
    await vi.advanceTimersByTimeAsync(8000);
    await start;
    expect(getLocationLabel(world.snapshot(new Date()))).toBe('서울');

    found({ coords: { latitude: 35, longitude: 129 } } as GeolocationPosition);
    await vi.advanceTimersByTimeAsync(0);
    const state = world.snapshot(new Date());
    expect(state).toMatchObject({ weather: 'rain', temperature: 8 });
    expect(getLocationLabel(state)).toBe('서울');
  } finally {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});

it('retries a failed reading soon, then reads again only every half hour or on returning to a stale tab', async () => {
  vi.useFakeTimers();
  vi.stubGlobal('location', { search: '' });
  vi.stubGlobal('navigator', {});
  let visible!: () => void;
  const page = { hidden: false, addEventListener: (_: string, listener: () => void) => { visible = listener; } };
  vi.stubGlobal('document', page);
  const report = () => Promise.resolve(Response.json({ current: { weather_code: 0, precipitation: 0, wind_speed_10m: 1, temperature_2m: 8 } }));
  const fetch = vi.fn(report).mockRejectedValueOnce(new Error('offline'));
  vi.stubGlobal('fetch', fetch);
  try {
    await createWorld().start();
    expect(fetch).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(2 * 60_000);
    expect(fetch).toHaveBeenCalledTimes(2);
    visible();
    await vi.advanceTimersByTimeAsync(28 * 60_000);
    expect(fetch).toHaveBeenCalledTimes(2);
    page.hidden = true; // 뒤로 간 동안에는 받지 않고, 돌아오면 바로 받는다
    await vi.advanceTimersByTimeAsync(60 * 60_000);
    expect(fetch).toHaveBeenCalledTimes(2);
    page.hidden = false;
    visible();
    expect(fetch).toHaveBeenCalledTimes(3);
  } finally {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});

it.each([
  ['webgpu', 'high', 'medium'],
  ['webgl', 'medium', 'low'],
] as const)('drops %s quality one tier for any constrained device signal', (backend, defaultTier, constrainedTier) => {
  expect(qualityFor(backend, {})).toBe(defaultTier);
  expect(qualityFor(backend, { cores: 4, memory: 4, shortEdge: 360 })).toBe(defaultTier);
  expect(qualityFor(backend, { cores: 3 })).toBe(constrainedTier);
  expect(qualityFor(backend, { memory: 2 })).toBe(constrainedTier);
  expect(qualityFor(backend, { shortEdge: 320 })).toBe(constrainedTier);
});

it('?arrive pulls the route clock so the train stops that many seconds later', () => {
  const now = Date.UTC(2026, 11, 3, 13, 7, 41);
  const shift = arrivalShift(now, 25);
  expect(routeAt(new Date(now + shift + 25_000), {}).progress).toBe(0.5);
  expect(routeAt(new Date(now + shift), {}).progress).toBeLessThan(0.5);
  expect(parseOverrides(new URLSearchParams('arrive')).arrive).toBe(25);
  expect(parseOverrides(new URLSearchParams('arrive=40')).arrive).toBe(40);
  expect(parseOverrides(new URLSearchParams('')).arrive).toBeUndefined();
});

it('counts down to the platform and switches trainside destinations after departure', () => {
  expect([203999, 204000, 216000, 216001, 419999, 420000].map(arrivalSeconds))
    .toEqual([1, 0, 0, 408, 205, 204]);
});

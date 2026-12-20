import { expect, test, vi } from 'vitest';
import type { WorldState } from '../types';

vi.stubGlobal('location', { search: '' });
const { U } = await import('../shaders/env');
const { updateEnv } = await import('./env');

const at = (weather: WorldState['weather'], intensity: number) => ({
  now: new Date(0), station: 'wheat', transition: 0,
  weather, intensity, windSpeed: 3, temperature: 8, progress: 0,
  sun: { altitude: 1, azimuth: 0 }, moon: { altitude: 0, azimuth: 0, phase: 0, illumination: 0 },
}) as WorldState;
const run = (state: WorldState, seconds: number) => { for (let i = 0; i < seconds * 10; i++) updateEnv(state, 0.1); };

test('starts in the current weather, follows the first reading quickly and later changes slowly', () => {
  updateEnv(at('clear', 0), 0.1);
  expect(U.rain.value).toBe(0);
  run(at('rain', 1), 3); // 탑승 직후 처음 받은 날씨: 6초
  expect(U.rain.value).toBeCloseTo(0.5, 1);
  run(at('rain', 1), 4);
  expect(U.rain.value).toBeCloseTo(1, 5);
  run(at('clear', 0), 9); // 그 뒤의 변화: 45초
  expect(U.rain.value).toBeCloseTo(0.8, 1);
  run(at('clear', 0), 40);
  expect(U.rain.value).toBeCloseTo(0, 5);
});

test('keeps the cloud drift continuous when the wind changes', () => {
  const before = U.drift.value;
  updateEnv({ ...at('clear', 0), windSpeed: 15 }, 0.1);
  expect(U.drift.value - before).toBeGreaterThan(0);
  expect(U.drift.value - before).toBeLessThan(1);
});

test('rotates sunlight and moonlight with the station sky and resets on swap', () => {
  const state = at('clear', 0);
  updateEnv(state, 0);
  const sun = U.sunDir.value.clone();
  const moon = U.moonDir.value.clone();
  updateEnv(state, 0, Math.PI / 2);
  expect(U.sunDir.value.x).toBeCloseTo(sun.z);
  expect(U.sunDir.value.y).toBeCloseTo(sun.y);
  expect(U.moonDir.value.x).toBeCloseTo(moon.z);
  updateEnv(state, 0);
  expect(U.sunDir.value).toEqual(sun);
  expect(U.moonDir.value).toEqual(moon);
});

test('clear daylight has less cloud cover without losing precipitation or fog', () => {
  run(at('clear', 0), 50);
  expect(U.cloud.value).toBeLessThan(.2);
  expect(U.veil.value).toBe(0);
  run(at('cloudy', .6), 50);
  expect(U.cloud.value).toBeGreaterThan(.5);
  for (const kind of ['rain', 'storm', 'snow'] as const) {
    run(at(kind, .8), 50);
    expect(U.cloud.value).toBeGreaterThan(.9);
    expect(U.rain.value).toBeGreaterThan(.8);
  }
  run(at('fog', .6), 50);
  expect(U.veil.value).toBe(1);
  expect(U.fog.value).toBeGreaterThan(.5);
  expect(U.rain.value).toBe(0);
});

test('uses snow on every route and blends a change to rain without carrying it across stops', () => {
  for (const station of ['wheat', 'mirrorLake', 'frostForest', 'cloudSea', 'flowerGarden'] as const) {
    run({ ...at('snow', 1), station }, 50);
    expect(U.snow.value).toBe(1);
    run({ ...at('rain', 1), station }, 4);
    expect(U.snow.value).toBeCloseTo(.5);
    updateEnv({ ...at('storm', 1), station: station === 'wheat' ? 'cloudSea' : 'wheat' }, .1);
    expect(U.snow.value).toBe(0);
  }
});

test('snow begins and clears without a burst of rain', () => {
  run(at('clear', 0), 50);
  updateEnv(at('snow', 1), .1);
  expect(U.snow.value).toBe(1);
  run(at('snow', 1), 50);
  run(at('clear', 0), 12);
  expect(U.rain.value).toBeGreaterThan(0);
  expect(U.snow.value).toBe(1);
  run(at('clear', 0), 50);
  expect(U.snow.value).toBe(0);
});

test('star fan fires once on arrival and stays quiet on departure or a parked load', () => {
  const step = (progress: number) => updateEnv({ ...at('clear', 0), progress }, .1);
  step(0);
  step(.5);
  expect(U.arrivalAge.value).toBe(4);
  step(.48);
  expect(U.rolling.value).toBe(1);
  step(.49625);
  expect(U.rolling.value).toBeCloseTo(.5);
  step(.5);
  expect(U.rolling.value).toBe(0);
  expect(U.arrivalAge.value).toBe(0);
  step(.5);
  expect(U.arrivalAge.value).toBe(.1);
  run({ ...at('clear', 0), progress: .5 }, 12);
  step(.50375);
  expect(U.arrivalAge.value).toBe(4);
  expect(U.rolling.value).toBeCloseTo(.5);
});

test('window bounce follows terrain, loses saturation in rain and fades between stations', () => {
  const clear = at('clear', 0);
  run(clear, 60);
  const wheat = U.windowBounce.value.clone();
  expect(wheat.r).toBeGreaterThan(wheat.b);
  updateEnv({ ...clear, station: 'frostForest' }, .1);
  expect(U.windowBounce.value.b).toBeGreaterThan(U.windowBounce.value.r);
  updateEnv({ ...clear, transition: 1 }, .1);
  expect(U.windowBounce.value.r).toBeLessThan(wheat.r * .25);
  run(at('rain', 1), 60);
  const wet = U.windowBounce.value;
  expect(wet.r).toBeLessThan(wheat.r);
  expect(wet.b / wet.r).toBeGreaterThan(wheat.b / wheat.r);
  run(clear, 60);
});

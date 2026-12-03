import { expect, test, vi } from 'vitest';
import type { WorldState } from '../types';

vi.stubGlobal('location', { search: '' });
const { U } = await import('../shaders/env');
const { updateEnv } = await import('./env');

const at = (weather: WorldState['weather'], intensity: number) => ({
  now: new Date(0), station: 'wheat',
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

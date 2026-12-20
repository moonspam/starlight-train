import { expect, test } from 'vitest';
import { tunnelPass } from './tunnel';

test('the vault darkens the carriage only between the two portals in the forest', () => {
  const pass = (progress: number) => tunnelPass({ station: 'frostForest', progress }, 2400);
  expect(pass(.395)).toEqual({ z: 0, cover: 1, chase: 1 });
  expect(pass(.385).cover).toBeCloseTo(pass(.405).cover);
  expect(pass(.385).cover).toBeGreaterThan(0);
  expect(pass(.385).cover).toBeLessThan(1);
  expect(pass(.379).chase).toBe(1);
  expect(pass(.379).cover).toBe(0);
  expect(pass(.42).cover).toBe(0);
  expect(pass(.5).chase).toBe(0);
  expect(tunnelPass({ station: 'wheat', progress: .395 }, 2400).cover).toBe(0);
});

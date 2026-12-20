import { expect, it } from 'vitest';
import { platformStar, stationStars } from './stationStars';
import { arrivalSeconds, routeAt } from './world';

it('illuminates the station emblem only on final approach and through the stop', () => {
  const at = (ms: number) => platformStar({ ...routeAt(new Date(ms), {}), arrivalSeconds: arrivalSeconds(ms) });
  expect(at(173999)).toBeUndefined();
  expect(at(174000)).toBe(stationStars.wheat);
  expect(at(216000)).toBe(stationStars.wheat);
  expect(at(216001)).toBeUndefined();
  expect(at(420000 + 180000)).toBe(stationStars.mirrorLake);
});

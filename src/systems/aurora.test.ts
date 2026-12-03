import { expect, test } from 'vitest';
import { auroraAt } from './aurora';

test('aurora windows are shared, rare, 25 minutes long, and require a clear dark sky', () => {
  const at = (ms: number, station = 'mirrorLake' as const) => auroraAt(ms, -.4, 'clear', station);
  const first = Date.UTC(2026, 11, 1);
  const nights = Array.from({ length: 60 }, (_, day) => {
    const midnight = first + day * 86_400_000 + 54_000_000;
    return Array.from({ length: 240 }, (_, minute) => at(midnight + (minute - 120) * 60_000)).find(Boolean);
  }).filter((event) => event !== undefined);
  expect(nights.length).toBeGreaterThan(18);
  expect(nights.length).toBeLessThan(42);
  const { id } = nights[0];
  expect(at(id - 1)).toBeUndefined();
  expect(at(id + 1_499_999)?.id).toBe(id);
  expect(at(id + 1_500_000)).toBeUndefined();
  expect(auroraAt(id + 60_000, -.4, 'clear', 'frostForest')?.strength).toBeGreaterThan(at(id + 60_000)!.strength);
  expect(auroraAt(id + 60_000, -.4, 'cloudy', 'frostForest')).toBeUndefined();
  expect(auroraAt(id + 60_000, -.1, 'clear', 'frostForest')).toBeUndefined();
  expect(auroraAt(id + 60_000, -.4, 'clear', 'frostForest', false)).toBeUndefined();
  expect(auroraAt(id, .4, 'rain', 'frostForest', true)?.id).toBe(-1);
});

import { expect, it } from 'vitest';
import { cascadeProgress, lakePass, waterfallSound } from './lakePass';

it('places the arch crossing below the cascade and restores the platform waterline', () => {
  expect(lakePass(cascadeProgress)).toEqual({ drop: 16, spray: 1 });
  expect(lakePass(.5)).toEqual({ drop: 0, spray: 0 });
  expect(lakePass(.42).drop).toBeCloseTo(lakePass(.28).drop);
  expect(lakePass(.42).drop).toBeGreaterThan(0);
  expect(lakePass(.42).drop).toBeLessThan(16);
});

it('brings the falls into earshot before the mist and leaves other routes silent', () => {
  const gain = (progress: number) => waterfallSound({ station: 'mirrorLake', progress });
  expect(gain(.31)).toBeGreaterThan(0);
  expect(lakePass(.31).spray).toBe(0);
  expect(gain(.35)).toBe(1);
  expect(gain(.36)).toBeCloseTo(gain(.34));
  expect(gain(.39)).toBeLessThan(gain(.36));
  expect(gain(.42)).toBe(0);
  expect(waterfallSound({ station: 'cloudSea', progress: .35 })).toBe(0);
});

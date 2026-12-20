import { expect, test, vi } from 'vitest';

vi.stubGlobal('location', { search: '' });
const { skyYaw, beaconLight } = await import('./cloudSea');

test('follows the alternating Cloud Sea headings without a loop seam', () => {
  const max = 40 * Math.PI / 180;
  expect(skyYaw(.25)).toBeCloseTo(max);
  expect(skyYaw(.75)).toBeCloseTo(-max);
  expect(skyYaw(.5)).toBeCloseTo(0);
  expect(Math.abs(skyYaw(.51))).toBeLessThan(.001);
  for (let i = 0; i <= 100; i++) {
    const progress = i / 100;
    expect(Math.abs(skyYaw(progress))).toBeLessThanOrEqual(max);
    expect(skyYaw(progress + 1)).toBeCloseTo(skyYaw(progress), 12);
  }
});

test('the lighthouse cuts through daytime fog and falls off before the station disappears', () => {
  const clear = beaconLight(1, 0, 0, 34);
  const fog = beaconLight(1, .8, 0, 34);
  const night = beaconLight(0, 0, 0, 34);
  expect(clear.power).toBe(0);
  expect(clear.scattering).toBe(0);
  expect(fog.power).toBeGreaterThan(0);
  expect(fog.range).toBeLessThan(clear.range);
  expect(beaconLight(0, 0, 1, 34).scattering).toBeGreaterThan(night.scattering);
  expect(beaconLight(0, 0, 0, 230).power).toBeLessThan(night.power);
  expect(beaconLight(0, 1, 1, 310).power).toBe(0);
});

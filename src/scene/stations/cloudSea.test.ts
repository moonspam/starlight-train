import { expect, test, vi } from 'vitest';

vi.stubGlobal('location', { search: '' });
const { skyYaw } = await import('./cloudSea');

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

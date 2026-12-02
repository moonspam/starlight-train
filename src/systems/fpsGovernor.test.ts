import { expect, it } from 'vitest';
import { createFpsGovernor } from './index';

function samples(fps: number, count: number, governor = createFpsGovernor('high')) {
  return Array.from({ length: count }, () => governor.sample(1 / fps));
}

it.each([30, 60])('keeps quality at %i FPS', (fps) => {
  expect(samples(fps, fps * 15).every((quality) => quality === null)).toBe(true);
});

it('warms up, then downgrades one tier per five seconds of sustained 20 FPS', () => {
  const governor = createFpsGovernor('high');
  expect(samples(20, 99, governor).every((quality) => quality === null)).toBe(true);
  expect(governor.sample(1 / 20)).toBe('medium');
  expect(samples(20, 99, governor).every((quality) => quality === null)).toBe(true);
  expect(governor.sample(1 / 20)).toBe('low');
  expect(samples(60, 600, governor).every((quality) => quality === null)).toBe(true);
});

it('uses the most recent three seconds instead of averaging the full warmup', () => {
  const governor = createFpsGovernor('high');
  samples(60, 120, governor);
  expect(samples(20, 60, governor).at(-1)).toBe('medium');
});

it.each([1 / 29, 0.55])('counts sustained frame intervals of %s seconds', (dt) => {
  const governor = createFpsGovernor('high');
  const warmup = Math.ceil(5 / dt);
  for (let i = 1; i < warmup; i++) expect(governor.sample(dt)).toBeNull();
  expect(governor.sample(dt)).toBe('medium');
});

it('ignores gaps over five seconds in both warmup and the rolling window', () => {
  const governor = createFpsGovernor('medium');
  samples(20, 99, governor);
  expect(governor.sample(30)).toBeNull();
  expect(governor.sample(1 / 20)).toBe('low');

  const fast = createFpsGovernor('high');
  samples(60, 300, fast);
  expect(fast.sample(30)).toBeNull();
  expect(fast.sample(1 / 60)).toBeNull();
});

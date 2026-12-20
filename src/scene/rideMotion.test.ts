import { expect, test } from 'vitest';
import { createRideMotion } from './rideMotion';

test('suspension stays within seat, cup and lamp clearances at cruising speed', () => {
  const motion = createRideMotion();
  let peak = 0;
  for (let i = 0; i < 3600; i++) {
    const ride = motion(1, 1 / 60, false);
    peak = Math.max(peak, Math.abs(ride.x));
    expect(Math.abs(ride.y)).toBeLessThan(.002);
    expect(Math.abs(ride.roll)).toBeLessThan(.003);
    expect(Math.abs(ride.tilt * .0335)).toBeLessThan(.0015);
    expect(Math.abs(ride.lamp)).toBeLessThan(.004);
  }
  expect(peak).toBeGreaterThan(.004);
  expect(peak).toBeLessThan(.005);
});

test('a stop damps the motion while reduced motion cancels it immediately', () => {
  const motion = createRideMotion();
  for (let i = 0; i < 60; i++) motion(1, 1 / 60, false);
  expect(motion(0, .016, false).x).not.toBe(0);
  for (let i = 0; i < 180; i++) motion(0, 1 / 60, false);
  const still = { x: 0, y: 0, roll: 0, lamp: 0, tilt: 0, ripple: 0 };
  expect(motion(0, .016, false)).toMatchObject(still);
  motion(1, .1, false);
  expect(motion(1, .016, true)).toMatchObject(still);
});

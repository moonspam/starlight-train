import { expect, test } from 'vitest';
import { auroraAt, auroraFlow, auroraNight, auroraVisibility, followAurora } from './aurora';

const MINUTE = 60_000;
const FIRST = Date.UTC(2026, 11, 1, 12);

test('schedules roughly seven nights in twelve, with a second event on a quarter of active nights', () => {
  const nights = Array.from({ length: 720 }, (_, i) => {
    const start = FIRST + i * 1440 * MINUTE;
    const windows = auroraNight(start);
    for (const [index, event] of windows.entries()) {
      const end = event.start + event.duration * 1000;
      expect(event.start).toBeGreaterThanOrEqual(start);
      expect(end).toBeLessThanOrEqual(start + 300 * MINUTE);
      expect(event.duration).toBeGreaterThanOrEqual(index === 0 ? 20 * 60 : 12 * 60);
      expect(event.duration).toBeLessThanOrEqual(index === 0 ? 30 * 60 : 15 * 60);
      expect(auroraAt(event.start - 1)).toBeUndefined();
      expect(auroraAt(event.start)).toEqual(event);
      expect(auroraAt(end - 1)).toEqual(event);
      expect(auroraAt(end)).toBeUndefined();
      expect(auroraNight(event.start)).toEqual(windows);
      if (index === 1) expect(event.start - windows[0].start - windows[0].duration * 1000)
        .toBeGreaterThanOrEqual(40 * MINUTE);
    }
    return windows;
  });
  const active = nights.filter((windows) => windows.length > 0);
  expect(active.length / nights.length).toBeCloseTo(7 / 12, 1);
  expect(active.filter((windows) => windows.length === 2).length / active.length).toBeCloseTo(.25, 1);
});

test('fades from haze to ribbon, peaks one or two times, then fades back to zero', () => {
  for (const duration of [12 * 60, 25 * 60, 30 * 60]) {
    const event = { start: FIRST, duration };
    const at = (seconds: number) => auroraFlow(event, seconds);
    expect(at(0)).toMatchObject({ strength: 0, ribbon: 0, lift: 0, motion: 0 });
    expect(at(duration)).toMatchObject({ strength: 0, ribbon: 0 });
    expect(at(30).strength).toBeGreaterThan(0);
    expect(at(30).ribbon).toBe(0);
    expect(at(210).ribbon).toBe(1);
    expect(at(duration - 45).strength).toBeGreaterThan(0);
    expect(at(duration - 45).ribbon).toBe(0);

    const pulses: number[] = [];
    let secondsInPulse = 0, max = 0, motion = 0;
    for (let seconds = 1; seconds <= duration; seconds++) {
      const frame = at(seconds);
      max = Math.max(max, frame.strength);
      expect(frame.motion - motion).toBeGreaterThanOrEqual(.9999);
      motion = frame.motion;
      if (frame.lift > 1e-9) secondsInPulse++;
      else if (secondsInPulse) {
        pulses.push(secondsInPulse);
        secondsInPulse = 0;
      }
    }
    expect(max).toBeGreaterThan(1.5);
    expect(max).toBeLessThanOrEqual(1.8);
    expect(pulses.length).toBeGreaterThanOrEqual(1);
    expect(pulses.length).toBeLessThanOrEqual(2);
    for (const length of pulses) {
      expect(length).toBeGreaterThanOrEqual(29);
      expect(length).toBeLessThanOrEqual(60);
    }
  }
});

test('ramps the visible intensity for 25 seconds independently of the schedule', () => {
  const frost = auroraVisibility(-.4, 'clear', 'frostForest');
  const lake = auroraVisibility(-.4, 'clear', 'mirrorLake');
  const cloudy = auroraVisibility(-.4, 'cloudy', 'mirrorLake');
  expect([frost, lake, cloudy, auroraVisibility(-.1, 'clear', 'frostForest')]).toEqual([1, .55, 0, 0]);
  const follow = followAurora(frost);
  expect(follow(lake, 0)).toBe(1);
  expect(follow(lake, 12.5)).toBeCloseTo(.775);
  expect(follow(lake, 12.5)).toBeCloseTo(.55);
  expect(follow(cloudy, 12.5)).toBeCloseTo(.275);
  expect(follow(frost, 0)).toBeCloseTo(.275);
  expect(follow(frost, 25)).toBe(1);
});

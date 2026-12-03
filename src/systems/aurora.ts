import type { StationId, Weather } from '../types';

const MINUTE = 60_000;
const DAY = 1440 * MINUTE;
const NIGHT_START = 720 * MINUTE; // 12:00 UTC = 21:00 KST.
const WINDOW = 300;

export type AuroraWindow = { start: number; duration: number };

function hash(value: number) {
  value = Math.imul(value ^ (value >>> 16), 0x45d9f3b);
  value = Math.imul(value ^ (value >>> 16), 0x45d9f3b);
  return (value ^ (value >>> 16)) >>> 0;
}

/** Windows are shared across time zones. duration is in seconds. */
export function auroraNight(now: number): AuroraWindow[] {
  const night = Math.floor((now - NIGHT_START) / DAY);
  const seed = hash(night);
  if (seed % 12 >= 7) return [];

  const duration = 20 + hash(seed + 1) % 11;
  const second = hash(seed + 2) % 4 === 0 ? 12 + hash(seed + 3) % 4 : 0;
  const lastStart = WINDOW - duration - (second ? 40 + second : 0);
  const offset = hash(seed + 4) % (lastStart + 1);
  const clock = night * DAY + NIGHT_START;
  const first = { start: clock + offset * MINUTE, duration: duration * 60 };
  if (!second) return [first];

  const earliestSecond = offset + duration + 40;
  const slack = WINDOW - earliestSecond - second;
  const secondOffset = earliestSecond + hash(seed + 5) % (slack + 1);
  return [first, { start: clock + secondOffset * MINUTE, duration: second * 60 }];
}

export function auroraAt(now: number) {
  const offset = ((now - NIGHT_START) % DAY + DAY) % DAY;
  if (offset >= WINDOW * MINUTE) return;
  return auroraNight(now).find(({ start, duration }) => now >= start && now < start + duration * 1000);
}

const clamp = (x: number) => Math.max(0, Math.min(1, x));
const smooth = (x: number) => x * x * (3 - 2 * x);

export function auroraFlow(window: AuroraWindow, seconds: number) {
  const seed = hash(Math.floor(window.start / MINUTE));
  const length = 30 + hash(seed + 2) % 31;
  const haze = smooth(clamp(seconds / 210)) * smooth(clamp((window.duration - seconds) / 270));
  const ribbon = smooth(clamp((seconds - 55) / 155)) *
    smooth(clamp((window.duration - seconds - 70) / 200));
  let peak = 0;
  let extraMotion = 0;
  const count = 1 + seed % 2;
  for (let i = 0; i < count; i++) {
    const center = window.duration * (count === 1 ? .51 : .40 + .19 * i);
    const p = clamp((seconds - center + length / 2) / length);
    peak += Math.sin(Math.PI * p) ** 2;
    // Integral of the pulse keeps the accelerated movement continuous at both ends.
    extraMotion += length * (p / 2 - Math.sin(2 * Math.PI * p) / (4 * Math.PI));
  }
  const breath = 1 + .15 * Math.sin(seconds * 2 * Math.PI / (42 + seed % 29) + seed % 628 / 100);
  return {
    strength: haze * (breath + (1.67 - breath) * peak),
    ribbon,
    lift: .045 * peak,
    motion: seconds + 1.35 * extraMotion,
  };
}

export function auroraVisibility(sun: number, weather: Weather, station: StationId) {
  return sun < -Math.PI / 15 && weather === 'clear' ? station === 'frostForest' ? 1 : .55 : 0;
}

export function followAurora(initial: number) {
  let from = initial, target = initial, elapsed = 25, value = initial;
  return (next: number, dt: number) => {
    if (next !== target) {
      from = value;
      target = next;
      elapsed = 0;
    }
    elapsed = Math.min(elapsed + dt, 25);
    value = from + (target - from) * smooth(elapsed / 25);
    return value;
  };
}

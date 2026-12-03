import type { StationId, Weather } from '../types';
import { SEGMENT, STATIONS } from './world';

const MINUTE = 60_000;
const DAY = 1440 * MINUTE;
const DURATION = 25 * MINUTE;
const CYCLE = STATIONS.length * SEGMENT;
const FROST = STATIONS.indexOf('frostForest') * SEGMENT;

/** UTC 15:00 (KST 자정) 전후의 공통 운행 시각으로 정한 오로라. */
export function auroraAt(now: number, sun: number, weather: Weather, station: StationId, force?: boolean) {
  const strength = station === 'frostForest' ? 1 : .55;
  if (force === true) return { id: -1, strength, seconds: 0 };
  if (force === false || sun >= -Math.PI / 15 || weather !== 'clear') return;

  const midnight = 900 * MINUTE;
  const night = Math.round((now - midnight) / DAY);
  const seed = Math.imul(night ^ (night >>> 16), 0x45d9f3b) >>> 0;
  const roll = seed % 12;
  if (roll >= 6) return;

  const candidate = night * DAY + midnight + (Math.floor(seed / 12) % 121 - 60) * MINUTE;
  // 추가 이벤트 두 번은 서리숲 진입 시각에 시작한다.
  const start = roll < 4 ? candidate : Math.floor(candidate / CYCLE) * CYCLE + FROST;
  const elapsed = now - start;
  if (elapsed < 0 || elapsed >= DURATION) return;
  const fade = Math.min(elapsed, DURATION - elapsed, MINUTE) / MINUTE;
  return { id: start, strength: strength * fade, seconds: elapsed / 1000 };
}

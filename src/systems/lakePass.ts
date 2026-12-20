import type { WorldState } from '../types';

export const cascadeProgress = .35;

function fade(distance: number, near: number, far: number) {
  const u = Math.max(0, Math.min(1, (distance - near) / (far - near)));
  return 1 - u * u * (3 - 2 * u);
}

export function lakePass(progress: number) {
  const distance = Math.abs(progress - cascadeProgress);
  return { drop: 16 * fade(distance, .018, .095), spray: fade(distance, .004, .031) };
}

export function waterfallSound(state: Pick<WorldState, 'progress' | 'station'>) {
  if (state.station !== 'mirrorLake') return 0;
  const distance = Math.abs(state.progress - cascadeProgress);
  return fade(distance, 0, .062) / (1 + (distance / .019) ** 2);
}

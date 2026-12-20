import { MathUtils } from 'three/webgpu';
import type { WorldState } from '../types';

export const tunnelHalf = 24;
export const tunnelCenter = 948;
export const lampSpacing = 8;

// Signed position of the centre relative to the passenger car, in metres.
export function tunnelPass(state: Pick<WorldState, 'station' | 'progress'>, loop: number) {
  const z = state.station === 'frostForest' ? tunnelCenter - state.progress * loop : Infinity;
  const distance = Math.abs(z);
  const cover = 1 - MathUtils.smoothstep(distance, tunnelHalf - 5, tunnelHalf + 4);
  const chase = 1 - MathUtils.smootherstep(distance, tunnelHalf + 31, tunnelHalf + 68);
  return { z, cover, chase };
}

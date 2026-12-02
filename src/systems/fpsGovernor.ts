import type { Quality } from '../types';

export function createFpsGovernor(initial: Quality): { sample(dt: number): Quality | null } {
  const windowSeconds = 3;
  const decisionDelay = 5;
  const epsilon = 1e-9;
  const frames: number[] = [];
  let windowDuration = 0;
  let untilDecision = decisionDelay;
  let quality = initial;

  return {
    sample(dt) {
      // The caller skips the first frame after tab restore. Count slow foreground frames.
      if (!Number.isFinite(dt) || dt <= 0 || dt > 5 || quality === 'low') return null;

      frames.push(dt);
      windowDuration += dt;
      while (windowDuration - frames[0] >= windowSeconds - epsilon) {
        windowDuration -= frames.shift()!;
      }
      untilDecision -= dt;
      if (untilDecision > epsilon) return null;

      // Count only the fraction of the oldest frame inside the last three seconds.
      const outside = Math.max(0, windowDuration - windowSeconds);
      const fps = (frames.length - outside / frames[0]) / windowSeconds;
      if (fps >= 30 - epsilon) return null;

      // Measure during startup and after each downgrade, then wait five seconds before deciding again.
      // Only downgrade to avoid switching back and forth.
      untilDecision = decisionDelay;
      quality = quality === 'high' ? 'medium' : 'low';
      return quality;
    },
  };
}

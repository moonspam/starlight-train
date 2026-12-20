import type { StationId, WorldState } from '../types';

// Shared 100 × 60 engraving coordinates for the watch and atlas.
export const stationStars: Record<StationId, { color: string; points: [number, number][] }> = {
  wheat: { color: '#ffca69', points: [[15,53],[40,37],[28,21],[53,29],[47,10],[66,21],[86,7],[76,29],[53,29],[61,45],[40,37]] },
  mirrorLake: { color: '#75e2ed', points: [[6,31],[30,27],[50,7],[70,27],[94,31],[70,35],[50,53],[30,35],[6,31]] },
  frostForest: { color: '#a7ceff', points: [[12,47],[30,22],[39,35],[50,5],[63,35],[73,22],[88,47],[50,43],[50,55]] },
  cloudSea: { color: '#dac3ff', points: [[9,41],[18,27],[32,27],[43,10],[60,8],[73,25],[85,28],[92,43],[70,49],[45,42],[26,52]] },
  flowerGarden: { color: '#ffaacb', points: [[50,5],[60,21],[79,21],[65,34],[69,53],[50,43],[31,53],[35,34],[21,21],[40,21],[50,5]] },
};

export function platformStar({ station, progress, arrivalSeconds }: Pick<WorldState, 'station' | 'progress' | 'arrivalSeconds'>) {
  return progress === .5 || (progress < .5 && arrivalSeconds !== undefined && arrivalSeconds <= 30)
    ? stationStars[station] : undefined;
}

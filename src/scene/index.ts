// 장면 모듈의 진입점. 내보내는 이름과 시그니처는 src/types.ts 약속대로 유지할 것.
import type { StationId, StationScene } from '../types';
import { createCloudSea } from './stations/cloudSea';
import { createFlowerGarden } from './stations/flowerGarden';
import { createFrostForest } from './stations/frostForest';
import { createMirrorLake } from './stations/mirrorLake';
import { createWheat } from './stations/wheat';
export { createCabin } from './cabin';
export function createStation(id: StationId): StationScene {
  if (id === 'wheat') return createWheat();
  if (id === 'cloudSea') return createCloudSea();
  if (id === 'frostForest') return createFrostForest();
  if (id === 'flowerGarden') return createFlowerGarden();
  return createMirrorLake();
}
export { createPost } from './post';
export { createStationSwap } from './stationSwap';

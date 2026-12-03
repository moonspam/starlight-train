import { expect, it } from 'vitest';
import { U } from '../shaders/env';
import { invalidateTrainShadow, trainExteriorView, trainNightLight, trainSun, updateTrainSun } from './trainLighting';

it('enables the exterior night lights only from dusk onwards', () => {
  U.day.value = 0.35;
  updateTrainSun('high', true);
  expect(trainNightLight.value).toBe(0);
  U.day.value = 0.185;
  updateTrainSun('high', true);
  expect(trainNightLight.value).toBeCloseTo(0.5);
  U.day.value = 0;
  updateTrainSun('low', true);
  expect(trainNightLight.value).toBe(1);
  updateTrainSun('high', false);
  expect(trainNightLight.value).toBe(0);
});

it('refreshes the train shadow only for high exterior views in sunlight', () => {
  U.day.value = 1;
  U.sunDir.value.set(1, 1, 0).normalize();
  updateTrainSun('low', true);
  expect(trainSun.shadow.needsUpdate).toBe(false);
  updateTrainSun('medium', true);
  expect(trainSun.shadow.needsUpdate).toBe(false);
  updateTrainSun('high', false);
  expect(trainSun.shadow.needsUpdate).toBe(false);
  expect(trainExteriorView.value).toBe(0);

  updateTrainSun('high', true);
  expect(trainSun.shadow.needsUpdate).toBe(true);
  expect(trainExteriorView.value).toBe(1);
  trainSun.shadow.needsUpdate = false; // 렌더러가 그림자 맵을 그린 뒤
  updateTrainSun('high', true);
  expect(trainSun.shadow.needsUpdate).toBe(false);
  invalidateTrainShadow(); // 차양이 이동하면 해 방향이 같아도 다시 그린다.
  expect(trainSun.shadow.needsUpdate).toBe(true);
  trainSun.shadow.needsUpdate = false;
  U.sunDir.value.set(1, 1, 1).normalize();
  updateTrainSun('high', true);
  expect(trainSun.shadow.needsUpdate).toBe(true);
  updateTrainSun('low', true);
  invalidateTrainShadow();
  expect(trainSun.shadow.needsUpdate).toBe(false);
});

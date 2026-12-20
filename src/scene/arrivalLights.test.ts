import { expect, test, vi } from 'vitest';
import { PerspectiveCamera } from 'three/webgpu';
import type { StationId, WorldState } from '../types';
import { stationStars } from '../systems/stationStars';

vi.stubGlobal('location', { search: '' });
const { arrivalLight, createArrivalLights } = await import('./arrivalLights');

test('station lights fade symmetrically across approach and departure', () => {
  expect(arrivalLight(.5)).toBe(1);
  expect(arrivalLight(.49)).toBeCloseTo(arrivalLight(.51));
  expect(arrivalLight(.49)).toBeLessThan(1);
  expect(arrivalLight(.49)).toBeGreaterThan(0);
  expect(arrivalLight(.47)).toBe(0);
  expect(arrivalLight(.53)).toBe(0);
});

test('all routes share one finite instance buffer and turn off away from the platform', () => {
  const { mesh, update } = createArrivalLights();
  const camera = new PerspectiveCamera();
  for (const station of Object.keys(stationStars) as StationId[]) {
    const state = { station, progress: .5 } as WorldState;
    update(state, .016, camera, 'high');
    const full = mesh.count;
    expect(mesh.visible).toBe(true);
    expect(mesh.instanceMatrix.array.every(Number.isFinite)).toBe(true);
    update(state, .016, camera, 'low');
    expect(mesh.count).toBeGreaterThan(0);
    if (station !== 'mirrorLake') expect(mesh.count).toBeLessThan(full);
    update({ ...state, progress: .6 }, .016, camera, 'low');
    expect(mesh.visible).toBe(false);
  }
});

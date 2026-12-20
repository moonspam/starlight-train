import { expect, test } from 'vitest';
import * as THREE from 'three/webgpu';
import { disposeTree } from '../loader';
import { fittings } from './details';
import { alpineShelter, gardenVault, pierGallery, stationEntrance, wheatShelter } from './architecture';

test('the glazed vault spans the pergola and meets both gutter lines', () => {
  const platform = new THREE.Group();
  const frame = fittings(platform, new Set(), -.645);
  gardenVault(platform, frame);
  frame.finish();
  const glass = platform.getObjectByName('garden-glass-vault') as THREE.Mesh;
  const bounds = new THREE.Box3().setFromObject(glass);
  expect(bounds.min.x).toBeCloseTo(-6.09);
  expect(bounds.max.x).toBeCloseTo(-3.01);
  expect(bounds.min.y).toBeCloseTo(2.34);
  expect(bounds.max.y).toBeCloseTo(2.98);
  expect(bounds.max.z - bounds.min.z).toBeCloseTo(16.12);
  expect(platform.children).toHaveLength(3);
  disposeTree(platform);
});

test.each([alpineShelter, pierGallery, stationEntrance, wheatShelter])('%s batches structural members by material', build => {
  const platform = new THREE.Group();
  const frame = fittings(platform, new Set(), 0);
  build(frame);
  frame.finish();
  expect(platform.children.length).toBeLessThanOrEqual(5);
  const bounds = new THREE.Box3().setFromObject(platform);
  expect(bounds.isEmpty()).toBe(false);
  expect([...bounds.min.toArray(), ...bounds.max.toArray()].every(Number.isFinite)).toBe(true);
  disposeTree(platform);
});

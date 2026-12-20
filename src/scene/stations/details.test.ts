import { expect, test } from 'vitest';
import * as THREE from 'three/webgpu';
import { fittings } from './details';
import { disposeTree } from '../loader';

test('contact shadows travel with the furniture in one transparent batch', () => {
  const platform = new THREE.Group();
  const furniture = fittings(platform, new Set(), -.36);
  furniture.seat(-5, 2);
  furniture.trunk(-4, -1);
  furniture.finish();
  const patches = platform.children.filter(o => o.name === 'platform-contacts');
  expect(patches).toHaveLength(1);
  const mesh = patches[0] as THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
  expect(mesh.material.depthWrite).toBe(false);
  const positions = mesh.geometry.getAttribute('position');
  expect(positions.count).toBe(7 * 4);
  expect(mesh.geometry.getAttribute('density').count).toBe(positions.count);
  platform.position.z = 24;
  platform.updateMatrixWorld(true);
  const bounds = new THREE.Box3().setFromObject(mesh);
  expect(bounds.min.y).toBeCloseTo(-.354);
  expect(bounds.max.y).toBeCloseTo(-.354);
  expect(bounds.min.z).toBeGreaterThan(22);
  expect(bounds.max.z).toBeLessThan(28);
  disposeTree(platform);
});

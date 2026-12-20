import { vec3 } from 'three/tsl';
import { expect, test } from 'vitest';
import * as THREE from 'three/webgpu';
import { APPROACH, foreground, groveOpening, foothills, groveZ, landmark } from './landmarks';
import { disposeTree } from '../loader';

test('approach scenery stays behind the track and foothill edges meet the ground', () => {
  const root = new THREE.Group();
  const map = new THREE.Texture({ width: 1536, height: 473 } as HTMLImageElement);
  landmark(root, map, -73, 108, -1.46, 'castle');
  const light = vec3(1);
  foothills(root, map, light, -65, -1.09, 158, 58, 2.55);
  const [castle, hill] = root.children.filter(o => o instanceof THREE.Mesh);
  const lights = root.getObjectByName('night-castle') as THREE.Sprite;
  expect(lights.position.z).toBe(-APPROACH);
  expect(lights.material.depthWrite).toBe(false);
  expect(castle.position.z).toBe(-APPROACH);
  expect(new THREE.Box3().setFromObject(root).max.x).toBeLessThan(-10);
  const pos = hill.geometry.attributes.position;
  let peak = 0;
  for (let i = 0; i < pos.count; i++) {
    peak = Math.max(peak, pos.getY(i));
    if (Math.abs(pos.getX(i)) === 29 || Math.abs(pos.getZ(i)) === 79) expect(pos.getY(i)).toBeLessThan(0);
  }
  expect(peak).toBeGreaterThan(1);
  disposeTree(root);
  map.dispose();
});

test('grove openings stay inside the repeated tile and only affect the landmark side', () => {
  for (let i = 0; i <= 120; i++) {
    expect(groveZ(18, i, 120)).toBe(i);
    const shift = groveZ(-18, i, 120);
    expect(shift).toBeGreaterThanOrEqual(0);
    expect(shift).toBeLessThanOrEqual(120);
    expect(Math.abs(shift - (120 - APPROACH % 120))).toBeGreaterThan(18);
  }
});

test('the clearing travels with the landmark and closes on the next tile', () => {
  const trees = new THREE.InstancedMesh(undefined, undefined, 2);
  trees.setMatrixAt(0, new THREE.Matrix4().makeTranslation(-20, 0, 48));
  trees.setMatrixAt(1, new THREE.Matrix4().makeTranslation(-20, 0, 168));
  const update = groveOpening([trees], 120, 1200);
  update(940);
  expect(trees.instanceMatrix.array[14]).toBe(48);
  expect(trees.instanceMatrix.array[30]).toBeGreaterThan(168);
  update(960);
  expect(trees.instanceMatrix.array[14]).toBeGreaterThan(48);
  expect(trees.instanceMatrix.array[30]).toBe(168);
  update(1080);
  expect(trees.instanceMatrix.array[14]).toBe(48);
  trees.dispose();
  trees.geometry.dispose();
  (trees.material as THREE.Material).dispose();
});

test('mirrored foreground panels keep positive instance scales', () => {
  const root = new THREE.Group();
  const map = new THREE.Texture({ width: 800, height: 400 } as HTMLImageElement);
  const panels = foreground(root, map, [[-12, -197, -6, -1, 1], [-12, -187, 6, -1, -1]]);
  const matrix = new THREE.Matrix4();
  expect(panels.count).toBe(2);
  for (let i = 0; i < panels.count; i++) {
    panels.getMatrixAt(i, matrix);
    expect(matrix.determinant()).toBeGreaterThan(0);
  }
  disposeTree(root);
  map.dispose();
});

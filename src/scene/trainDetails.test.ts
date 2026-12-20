import { expect, test } from 'vitest';
import * as THREE from 'three/webgpu';
import { chassisDetails, driverDetails, lanternCage } from './trainDetails';
import { runningGear } from './runningGear';
import { disposeTree } from './loader';

test('driver trim rotates with each axle and clears both coupling rods', () => {
  const train = new THREE.Group();
  for (let i = 0; i < 3; i++) {
    const axle = new THREE.Group();
    axle.name = 'gear_dw' + i;
    axle.userData.wheelRadius = .6;
    train.add(axle);
  }
  driverDetails(train, new THREE.MeshBasicMaterial());
  const turn = runningGear(train, 2400);
  turn(0, false);
  turn(.6 * Math.PI / 2, false);
  train.updateMatrixWorld(true);
  const trims = train.children.map(axle => axle.children[0] as THREE.Mesh);
  for (const mesh of trims) {
    expect(mesh.geometry).toBe(trims[0].geometry);
    expect(mesh.matrixWorld.elements[6]).toBeCloseTo(1);
    const bounds = new THREE.Box3().setFromObject(mesh);
    expect(bounds.max.x).toBeLessThan(.823);
    expect(bounds.min.x).toBeGreaterThan(-.823);
  }
  const ray = new THREE.Raycaster();
  for (const side of [-1, 1]) {
    ray.set(new THREE.Vector3(side, .56, 0), new THREE.Vector3(-side, 0, 0));
    expect(ray.intersectObject(trims[0])[0].point.x * side).toBeCloseTo(.747);
  }
  disposeTree(train);
});

test('the terrace lamp guard reaches the canopy hook and surrounds the glass', () => {
  const cage = lanternCage();
  cage.computeBoundingBox();
  const box = cage.boundingBox!;
  expect(box.max.y).toBeGreaterThan(0);
  expect(box.min.y).toBeLessThan(-.29);
  expect(box.max.x).toBeGreaterThan(.075);
  expect(box.min.x).toBeLessThan(-.075);
  cage.dispose();
});

test('fixed hardware keeps rail clearance and stays inside the buffer beam width', () => {
  const geometry = chassisDetails();
  geometry.computeBoundingBox();
  const bounds = geometry.boundingBox!;
  expect(bounds.min.y).toBeGreaterThan(-.83);
  expect(bounds.min.x).toBeGreaterThan(-1.2);
  expect(bounds.max.x).toBeLessThan(1.2);
  expect(bounds.max.z).toBeCloseTo(14.734);
  geometry.dispose();
});

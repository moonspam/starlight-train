import { expect, test } from 'vitest';
import * as THREE from 'three/webgpu';
import { watchAngles } from './travelProps';
import { cabinDetails } from './cabinDetails';
import { disposeTree } from './loader';

test('cabin trim stays on the four seat backs and clear of the aisle', () => {
  const group = cabinDetails([]);
  expect(group.children).toHaveLength(4);
  const back = group.getObjectByName('upholstery') as THREE.Mesh;
  const p = back.geometry.getAttribute('position');
  const booths = new Set<string>();
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    if (Math.abs(x) < .4 || Math.abs(x) > 1.38 || y < .46 || y > 1.04 || Math.abs(Math.abs(z) - .89) > .01) {
      throw new Error('Upholstery outside the seat back');
    }
    booths.add(Math.sign(x) + '/' + Math.sign(z));
  }
  expect(booths.size).toBe(4);
  disposeTree(group);
});

test('watch advances clockwise and the hour hand follows fractional hours', () => {
  const noon = watchAngles(new Date(2026, 0, 1, 12, 0));
  expect(noon.hour).toBeCloseTo(0);
  expect(noon.minute).toBeCloseTo(0);
  const afternoon = watchAngles(new Date(2026, 0, 1, 15, 30));
  expect(afternoon.hour).toBeCloseTo(-7 * Math.PI / 12);
  expect(afternoon.minute).toBeCloseTo(-Math.PI);
});

test('the case handle stays above the main window and inside the luggage rack', () => {
  const group = cabinDetails([]);
  const bounds = new THREE.Box3().setFromObject(group.getObjectByName('luggage-straps')!);
  expect(bounds.min.y).toBeGreaterThan(2);
  expect(bounds.max.y).toBeLessThan(2.25);
  expect(bounds.max.x).toBeLessThan(-.95);
  disposeTree(group);
});

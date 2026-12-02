import { expect, test } from 'vitest';
import * as THREE from 'three/webgpu';
import { splitAcrossDoor } from './doorway';

const DOOR = { half: 0.425, y: [0, 2.03], z: [-3.25, -2.9] } as const;

function area(geometry: THREE.BufferGeometry) {
  const p = geometry.attributes.position;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  let sum = 0;
  for (let i = 0; i < p.count; i += 3) sum += new THREE.Triangle(a.fromBufferAttribute(p, i), b.fromBufferAttribute(p, i + 1), c.fromBufferAttribute(p, i + 2)).getArea();
  return sum;
}

test('a rail that runs the whole wall is cut at both jambs and the middle goes to the door', () => {
  const rail = new THREE.Mesh(new THREE.BoxGeometry(2.78, 0.04, 0.05).translate(0, 0.9, -2.975));
  const post = new THREE.Mesh(new THREE.BoxGeometry(0.04, 2, 0.05).translate(1, 1, -2.975)); // 문간을 넘지 않는 부재
  const parent = new THREE.Group().add(rail, post);
  parent.updateMatrixWorld(true);
  const before = area(rail.geometry.toNonIndexed()); // 상자는 색인이 있는 형상이다

  expect(splitAcrossDoor(post, DOOR)).toBeNull();
  const piece = splitAcrossDoor(rail, DOOR)!;

  const xs = (g: THREE.BufferGeometry) => Array.from({ length: g.attributes.position.count }, (_, i) => g.attributes.position.getX(i));
  expect(Math.max(...xs(piece.geometry).map(Math.abs))).toBeCloseTo(0.425);
  // 남은 쪽에는 문간 안쪽에 꼭짓점이 없다. 양끝 마구리(x = ±1.39)는 그대로다
  expect(xs(rail.geometry).every(x => Math.abs(x) >= 0.425 - 1e-6)).toBe(true);
  expect(area(rail.geometry) + area(piece.geometry)).toBeCloseTo(before);
  expect(piece.geometry.attributes.uv.count).toBe(piece.geometry.attributes.position.count);
  expect(piece.parent).toBe(parent);
});

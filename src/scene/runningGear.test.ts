import { Group } from 'three/webgpu';
import { expect, test } from 'vitest';
import { runningGear } from './runningGear';

test('wheel travel wraps with the track and the quartered rods stay on their pins', () => {
  const train = new Group();
  function part(name: string, y: number, z: number, wheelRadius?: number) {
    const node = new Group();
    node.name = `gear_${name}`;
    node.position.set(0, y, z);
    if (wheelRadius) node.userData.wheelRadius = wheelRadius;
    train.add(node);
    return node;
  }
  const driver = part('dw1', 0, 0, 0.6);
  const lead = part('lead', 0, 0, 0.34);
  const left = part('main_left', -0.18, 0);
  const right = part('main_right', 0, -0.18);
  const coupling = part('coupling_left', -0.18, 0);
  part('coupling_right', 0, -0.18);
  const slider = part('slider_left', 0.36, 1.8);
  part('slider_right', 0.36, 1.66);

  const loop = 2400;
  const update = runningGear(train, loop);
  update(loop - 0.6 * Math.PI / 2, false);
  update(0, false);
  expect(driver.rotation.x).toBeCloseTo(Math.PI / 2);
  expect(lead.rotation.x).toBeCloseTo(0.6 * Math.PI / 2 / 0.34);
  expect(left.position.y).toBeCloseTo(0);
  expect(left.position.z).toBeCloseTo(-0.18);
  expect(right.position.y).toBeCloseTo(0.18);
  expect(right.position.z).toBeCloseTo(0);
  expect(coupling.position.toArray()).toEqual(left.position.toArray());
  expect(slider.position.y).toBe(0.36);
  expect(slider.position.distanceTo(left.position)).toBeCloseTo(Math.hypot(0.54, 1.8));
  expect(Math.atan2(slider.position.z - left.position.z, slider.position.y - left.position.y))
    .toBeCloseTo(Math.atan2(1.8, 0.54) + left.rotation.x);

  update(0, false);
  update(0.2, true);
  expect(driver.rotation.x).toBeCloseTo(Math.PI / 2);
  update(0.3, false);
  expect(driver.rotation.x).toBeCloseTo(Math.PI / 2 + 0.1 / 0.6);
});

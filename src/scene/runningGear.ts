import type { Object3D } from 'three/webgpu';

export function runningGear(train: Object3D, loop: number) {
  const wheels: { axle: Object3D; radius: number }[] = [];
  train.traverse((axle) => {
    const radius = axle.userData.wheelRadius;
    if (typeof radius === 'number' && radius > 0) wheels.push({ axle, radius });
  });

  const driver = train.getObjectByName('gear_dw1');
  const rods = ['left', 'right'].flatMap((side) => {
    const coupling = train.getObjectByName(`gear_coupling_${side}`);
    const main = train.getObjectByName(`gear_main_${side}`);
    const slider = train.getObjectByName(`gear_slider_${side}`);
    if (!driver || !coupling || !main || !slider) return [];
    const pinY = main.position.y - driver.position.y;
    const pinZ = main.position.z - driver.position.z;
    const restY = slider.position.y - main.position.y;
    const restZ = slider.position.z - main.position.z;
    const lengthSquared = restY ** 2 + restZ ** 2;
    const restAngle = Math.atan2(restZ, restY);
    return [(sin: number, cos: number) => {
      main.position.y = coupling.position.y = driver.position.y + pinY * cos - pinZ * sin;
      main.position.z = coupling.position.z = driver.position.z + pinY * sin + pinZ * cos;
      const dy = slider.position.y - main.position.y;
      const dz = Math.sqrt(lengthSquared - dy ** 2);
      slider.position.z = main.position.z + dz;
      main.rotation.x = Math.atan2(dz, dy) - restAngle;
    }];
  });

  let previous: number | undefined;
  return (offset: number, reducedMotion: boolean) => {
    const delta = offset - (previous ?? offset);
    previous = offset;
    // The track scroll wraps at a station boundary.
    const distance = delta - Math.round(delta / loop) * loop;
    if (!distance || reducedMotion) return;
    for (const { axle, radius } of wheels) {
      axle.rotation.x = (axle.rotation.x + distance / radius) % (2 * Math.PI);
    }
    if (driver) {
      const { x } = driver.rotation;
      const sin = Math.sin(x), cos = Math.cos(x);
      for (const pose of rods) pose(sin, cos);
    }
  };
}

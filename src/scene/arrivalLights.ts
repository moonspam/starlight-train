import * as THREE from 'three/webgpu';
import { uniform, uv } from 'three/tsl';
import type { WorldState, Quality } from '../types';
import { stationStars } from '../systems/stationStars';
import { U } from '../shaders/env';
import { LOOP } from './env';

export function arrivalLight(progress: number) {
  return 1 - THREE.MathUtils.smoothstep(Math.abs(progress - .5) * LOOP, 4, 62);
}

// Keep the lights fixed to the scenery while the last carriage rolls past.
export function createArrivalLights() {
  const count = 192;
  const material = new THREE.MeshBasicNodeMaterial({
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
  });
  const tint = uniform(new THREE.Color());
  const p = uv().sub(.5).mul(2).abs();
  const halo = p.length().oneMinus().max(0);
  const rays = p.x.mul(p.y).mul(64).oneMinus().max(0).mul(halo.pow(2));
  material.colorNode = tint.mul(halo.pow(4).mul(1.7).add(rays)).add(halo.pow(18).mul(3));
  material.opacityNode = U.approach.mul(U.rain.mul(.42).oneMinus()).mul(U.day.mul(.65).add(.65));
  const mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(), material, count);
  mesh.name = 'arrival-lights';
  mesh.frustumCulled = false;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  const pose = new THREE.Object3D();
  const samples = Array.from({length: count}, (_, i) => ({
    a: (i * .618034 + .33) % 1, b: (i * .754878 + .13) % 1, c: (i * .414214 + .57) % 1,
  }));
  let t = 0;
  function update(state: WorldState, dt: number, camera: THREE.Camera, quality: Quality) {
    const { station, progress } = state;
    const strength = arrivalLight(progress);
    U.approach.value = strength;
    mesh.visible = strength > 0;
    if (!mesh.visible) return;
    t += dt;
    const { points, color } = stationStars[station];
    tint.value.set(color);
    const z = (.5 - progress) * LOOP;
    const lake = station === 'mirrorLake';
    mesh.count = lake ? (points.length - 1) * 12 : quality === 'low' ? 80 : quality === 'medium' ? 128 : count;
    pose.quaternion.copy(camera.quaternion);
    for (let i = 0; i < mesh.count; i++) {
      const { a, b, c } = samples[i];
      const side = i % 2 ? 1 : -1;
      const phase = a * Math.PI * 2 + t;
      const pulse = .55 + .45 * Math.sin(phase * 2 + b * 7);
      const along = z + (b - .5) * 88;
      let size = .1 + pulse * .25;
      if (lake) {
        // The same stars are visible to the lake's reflection camera on layer zero.
        const segment = Math.floor(i / 12);
        const u = (Math.floor(i / 2) % 6) / 6;
        const [x, y] = points[segment], [nx, ny] = points[segment + 1];
        pose.position.set(side * 18, 2.8 - (y + (ny - y) * u - 30) * .09 + .08 * Math.sin(t),
          z + (x + (nx - x) * u - 50) * .19);
        size = u === 0 ? 1.1 + .48 * pulse : .18 + .09 * pulse;
      } else if (station === 'cloudSea') {
        const wave = along * .23 + t * .85;
        pose.position.set(side * (10 + Math.cos(wave) * 2 + a), 1.45 + Math.sin(wave) * 1.35 + c * .65, along);
        size *= 1.85;
      } else if (station === 'frostForest') {
        const fall = (c + t * .095) % 1;
        pose.position.set(side * (3 + a * 10 + Math.sin(phase) * .55), 5 - 6 * fall, along);
        size *= Math.sin(fall * Math.PI) * 1.45;
      } else if (station === 'wheat') {
        pose.position.set(side * (3 + a * 11), .38 + c * .85 + .23 * Math.sin(phase), along);
        size *= .45 + Math.pow(.5 + .5 * Math.sin(along * .35 - t * 1.3), 3);
      } else {
        const rise = (c + t * .115) % 1;
        pose.position.set(side * (3 + a * 6 + .85 * Math.sin(phase)), -.45 + rise * 4, along + Math.cos(phase));
        size *= Math.sin(rise * Math.PI);
      }
      pose.scale.setScalar(size);
      pose.updateMatrix();
      mesh.setMatrixAt(i, pose.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  }
  return { mesh, update };
}

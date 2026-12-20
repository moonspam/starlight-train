import * as THREE from 'three/webgpu';
import type { Quality } from '../types';
import {
  abs, attribute, cameraPosition, clamp, cos, cross, dot, float, fract, length, max, mix, normalize,
  positionLocal, positionWorld, sin, smoothstep, step, texture, uniform, uv, vec2, vec3,
} from 'three/tsl';
import { U } from './env';
import { outdoorFog } from './sky';
import { rgb } from './toon';

/** 구름의 밤·노을 색. 앞쪽 구름 카드와 먼 구름 띠(stations/cloudSea.ts의 paintedLayer)가 함께 써서 한 색으로 만난다. */
export const CLOUD_NIGHT = vec3(.19, .28, .53), CLOUD_DUSK = vec3(1.07, .57, .48);

// The reflected moon direction defines a broad path across both cloud layers.
export function cloudMoonlight(art: THREE.Node<'vec3'>) {
  const view = normalize(positionWorld.sub(cameraPosition));
  const moon = U.moonDir;
  const azimuth = dot(normalize(view.xz.add(vec2(.0001, 0))), normalize(moon.xz.add(vec2(.0001, 0))));
  const slope = smoothstep(.08, .55, view.y.add(moon.y).abs()).oneMinus();
  const path = smoothstep(.78, .995, azimuth).mul(slope);
  const shimmer = sin(positionWorld.x.mul(.083).add(positionWorld.z.mul(.051)).add(U.drift.mul(.023)))
    .mul(.22).add(.78);
  const visible = smoothstep(0, .13, moon.y).mul(U.day.oneMinus()).mul(U.moonIllum.pow(2))
    .mul(smoothstep(.22, .65, U.cloud).oneMinus()).mul(U.veil.oneMinus());
  return vec3(.43, .50, .64).mul(art.r.mul(.65).add(.35)).mul(path.mul(shimmer).mul(visible));
}

export function cloudCards(images: THREE.Texture[], rainSites: readonly (readonly [number, number])[], orbit: THREE.Node<'vec4'>, stride: number) {
  const root = new THREE.Group();
  const drift = uniform(0), rise = uniform(0), stormLight = uniform(0);
  const source = uniform(new THREE.Vector3());
  const direction = uniform(new THREE.Vector3(1,0,0));
  const strength = uniform(0);
  // Evaluate after the cloud cards have been wrapped and turned into camera space.
  const ray = positionWorld.sub(source);
  const reach = dot(ray, direction);
  const spread = reach.max(0).mul(.19).add(1.1);
  const crossSection = ray.sub(direction.mul(reach)).length();
  const spill = smoothstep(.08, 1, crossSection.div(spread)).oneMinus()
    .mul(smoothstep(0, 8, reach)).mul(smoothstep(48, 128, reach).oneMinus()).mul(strength);
  const seed = THREE.MathUtils.seededRandom;
  seed(718);
  const batches = images.map(() => [] as number[][]);
  // Overlapping beds meet the painted horizon. A shuffled prefix keeps low quality evenly spread.
  const tileDepth = (width: number) => stride / Math.round(stride / width);
  for (const [width, rows, level, size] of [[264, 23, -20, 26], [960, 37, -32, 43], [1210, 25, -55, 69]]) {
    // Whole tiles per trip keep the cloud field continuous across the progress seam.
    const depth = tileDepth(width);
    const step = width / rows;
    for (let x = 0; x < rows; x++) {
      for (let z = 0; z < rows; z++) {
        const i = Math.floor(seed() * batches.length);
        const radius = Math.hypot(x - rows / 2, z - rows / 2) / rows;
        batches[i].push([
          (x + seed() * .88) * step - width / 2,
          level - seed() * 11 - radius * 9,
          (z + seed() * .88) / rows * depth - depth / 2,
          width,
          size * (.70 + seed() * .75),
          .61 + seed() * .28,
          0,
          seed() * (width < 300 ? .65 : width < 1000 ? 1 : 1.3),
        ]);
      }
    }
  }
  rainSites.forEach(([x, z], i) => batches[i].push([x, -19, z, 264, 37, .72, 1, -1]));
  const quad = new THREE.PlaneGeometry(1, 1);
  const cards = batches.map((batch, index) => {
    batch.sort((a, b) => a[7] - b[7]);
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.index = quad.index;
    geometry.setAttribute('position', quad.attributes.position);
    geometry.setAttribute('uv', quad.attributes.uv);
    geometry.setAttribute('puff', new THREE.InstancedBufferAttribute(new Float32Array(batch.flatMap((b) => b.slice(0, 4))), 4));
    geometry.setAttribute('shape', new THREE.InstancedBufferAttribute(new Float32Array(batch.flatMap((b) => [b[4], b[5], b[6], tileDepth(b[3])])), 4));
    geometry.instanceCount = batch.length;

    const puff = attribute('puff', 'vec4'), shape = attribute('shape', 'vec4');
    const depth = shape.w;
    const wrap = (value: THREE.Node<'float'>, period: THREE.Node<'float'>) => fract(value.div(period).add(.5)).sub(.5).mul(period);
    const x = mix(wrap(puff.x.add(drift).sub(orbit.x), puff.w), puff.x, shape.z);
    const z = mix(wrap(puff.z.sub(drift.mul(.38)).sub(orbit.y), depth), puff.z, shape.z);
    const center = vec3(x.mul(orbit.z).add(z.mul(orbit.w)), puff.y.add(rise), z.mul(orbit.z).sub(x.mul(orbit.w)));
    const toward = normalize(cameraPosition.sub(center).add(vec3(.0001, 0, 0)));
    const right = normalize(vec3(toward.z, 0, toward.x.negate()));
    const up = cross(toward, right);
    const clearing = smoothstep(.58, 1.2, length(vec2(x, z).sub(vec2(-73, -15)).div(vec2(43, 52))));
    const opens = smoothstep(.23, .35, U.rain).mul(step(puff.w, 300)).mul(float(1).sub(shape.z));
    // Let tiled cards recede before wrapping to the other side of the train.
    const edge = smoothstep(0, .07, float(.5).sub(max(abs(x).div(puff.w), abs(z).div(depth))));
    const size = shape.x.mul(mix(float(1), clearing, opens)).mul(mix(edge, 1, shape.z));
    const material = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide, alphaTest: .24 });
    material.positionNode = center.add(right.mul(positionLocal.x.mul(size))).add(up.mul(positionLocal.y.mul(size).mul(shape.y)));
    const sample = texture(images[index], uv());
    const altitude = smoothstep(-75, -11, positionWorld.y);
    const daylight = sample.rgb.mul(mix(float(.68), float(1), altitude));
    const night = sample.rgb.mul(CLOUD_NIGHT);
    const dusk = sample.rgb.mul(CLOUD_DUSK);
    let color = mix(mix(night, daylight, U.day), dusk, U.dusk.mul(.73));
    color = mix(color.add(cloudMoonlight(sample.rgb)), U.horizon, U.rain.mul(.53));
    color = outdoorFog(color, .00014);
    material.colorNode = color.add(sample.rgb.mul(rgb(0xffc27b)).mul(spill.mul(1.35))).add(rgb(0x95baff).mul(stormLight.mul(smoothstep(240, 25, length(positionWorld.sub(cameraPosition))))));
    material.opacityNode = sample.a;
    const mesh = new THREE.Mesh(geometry, material);
    mesh.frustumCulled = false;
    root.add(mesh);
    return { geometry, count: batch.length };
  });
  quad.dispose();
  return {
    root, drift, rise, stormLight, source, direction, strength,
    setQuality(quality: Quality) {
      const fraction = { high: 1, medium: .65, low: .45 }[quality];
      for (const { geometry, count } of cards) geometry.instanceCount = Math.ceil(count * fraction);
    },
  };
}

export function rainbowMaterial() {
  const opacity = uniform(0);
  const p = positionLocal.xy;
  const r = length(p);
  const band = float(1).sub(clamp(r.sub(34).div(5), 0, 1));
  const hue = vec3(
    cos(band.mul(5).sub(.35)).mul(.5).add(.5),
    cos(band.mul(5).sub(2)).mul(.5).add(.5),
    cos(band.mul(5).sub(4)).mul(.5).add(.5),
  );
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide });
  m.colorNode = mix(hue, rgb(0xffffff), .28);
  m.opacityNode = smoothstep(33, 35, r).mul(smoothstep(40, 38, r))
    .mul(smoothstep(-3, 11, p.y)).mul(opacity);
  return { material: m, opacity };
}

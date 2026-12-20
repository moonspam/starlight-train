import * as THREE from 'three/webgpu';
import { cameraPosition, mix, normalWorld, positionWorld, smoothstep, uv } from 'three/tsl';
import { U } from '../../shaders/env';
import { outdoorFog } from '../../shaders/sky';
import { rgb } from '../../shaders/toon';
import type { fittings } from './details';

type Frame = ReturnType<typeof fittings>;

// A shallow glazed vault over the rose walk. The glazing and the ribs use
// the same section so the crest and gutter lines meet even at oblique angles.
export function gardenVault(platform: THREE.Group, frame: Frame) {
  const { iron, gold, bar, rib } = frame;
  const section = (i: number, z: number) => {
    const t = i / 8 - 1;
    return new THREE.Vector3(-4.55 + t * 1.54, 2.34 + .64 * (1 - t * t), z);
  };
  const roof = new THREE.PlaneGeometry(3.08, 16.12, 16, 1);
  const points = roof.attributes.position;
  for (let i = 0; i < points.count; i++) {
    const p = section(i % 17, i < 17 ? -12.06 : 4.06);
    points.setXYZ(i, p.x, p.y, p.z);
  }
  roof.computeVertexNormals();
  const glass = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide });
  const eye = cameraPosition.sub(positionWorld).normalize();
  const edge = normalWorld.dot(eye).abs().oneMinus().pow(3);
  const sky = mix(U.horizon, U.zenith, eye.y.abs());
  const seam = smoothstep(.41, .5, uv().y.mul(26).fract().sub(.5).abs());
  glass.colorNode = outdoorFog(sky.mul(.85).add(rgb(0x87a5a0).mul(.11)).add(seam.mul(.04)));
  glass.opacityNode = edge.mul(.36).add(.16).add(seam.mul(.14)).add(U.rain.mul(.12));
  const canopy = new THREE.Mesh(roof, glass);
  canopy.name = 'garden-glass-vault';
  platform.add(canopy);
  for (let i = 0; i <= 26; i++) {
    const z = -12.06 + i * .62;
    rib(iron, Array.from({ length: 17 }, (_, j) => section(j, z)), i % 13 ? .026 : .052);
  }
  for (const i of [0, 4, 8, 12, 16]) {
    const p = section(i, -4);
    bar(iron, p.x, p.y + .645, -4, .062, .065, 16.2);
  }
  for (const x of [-6.09, -3.01]) {
    bar(iron, x, 2.91, -4, .105, .117, 16.32);
    bar(gold, x, 2.95, -4, .123, .019, 16.34);
  }
  for (const z of [-12.06, 4.06]) {
    bar(iron, -4.55, 2.98, z, 3.13, .08, .078);
    for (const i of [2, 4, 6, 8, 10, 12, 14]) {
      const p = section(i, z);
      rib(gold, [new THREE.Vector3(-4.55, 2.34, z), p], .017);
    }
  }
}

export function alpineShelter({ bar, iron, oak, gold }: Frame) {
  for (const end of [-7.28, 14.28]) {
    for (let i = 0; i < 4; i++) {
      const x = -5.82 + i * 1.1;
      bar(iron, x, .52, end, .082, 1.04, .082);
      bar(gold, x, 1.062, end, .116, .046, .116);
    }
    for (const y of [.46, .98]) bar(oak, -4.17, y, end, 3.44, .081, .083);
  }
  // Boarded gable ends, raking fascias and exposed timber ties.
  for (const end of [-1, 1]) {
    const z = 1 + end * 3.86;
    bar(oak, -4.78, 2.62, z, 3.53, .18, .21);
    for (let i = -8; i <= 8; i++) {
      const h = .81 - Math.abs(i) * .088;
      bar(oak, -4.78 + i * .18, 2.69 + h / 2, z, .172, h, .084);
    }
    bar(iron, -4.78, 3.04, z + end * .084, .078, .84, .06);
    for (const side of [-1, 1]) {
      bar(oak, -4.78 + side * .92, 3.08, z + end * .51, 2.13, .22, .12, -side * .46);
      bar(iron, -4.78 + side * .92, 3.01, z + end * .58, 2.12, .035, .025, -side * .46);
      bar(oak, -4.78 + side * 1.02, 2.28, z, .89, .115, .136, -side * .78);
    }
  }
  for (const side of [-1, 1]) {
    const x = -4.78 + side * 1.84;
    bar(oak, x, 2.59, 1, .13, .21, 8.89);
    bar(iron, x + side * .081, 2.65, 1, .072, .093, 8.97);
    for (let i = 0; i <= 10; i++) {
      bar(oak, x - side * .22, 2.58, -3.1 + .82 * i, .68, .109, .125, -side * .46);
    }
    const z = 1 + side * 1.62;
    bar(oak, -5.99, 1.66, z, .17, 1.49, .123);
    bar(iron, -5.894, 1.66, z, .034, 1.32, .04);
    bar(oak, -5.95, .86, z - side * .3, .24, .12, .105, .68);
    for (const y of [1.24, 2.08]) bar(gold, -5.87, y, z, .025, .042, .053);
  }
  bar(oak, -5.99, 2.37, 1, .22, .118, 3.51);
  bar(iron, -5.96, 2.44, 1, .28, .039, 3.59);
  bar(iron, -5.85, .965, 1, .066, .038, 3.43);
}

// Preserve the illuminated upper panes behind the pair of timber doors.
export function stationEntrance({ bar, iron, gold, oak, contact }: Frame) {
  for (const side of [-1, 1]) {
    const z = -3 + side * .35;
    bar(oak, -10.43, .65, z, .12, .99, .685);
    for (const edge of [-1, 1]) {
      bar(iron, -10.355, 1.14, z + edge * .302, .085, 1.93, .078);
      bar(oak, -10.34, .65, z + edge * .232, .086, .62, .054);
    }
    for (const y of [.34, .95, 1.14, 2.04]) bar(iron, -10.35, y, z, .08, .071, .64);
    bar(gold, -10.285, 1.07, z - side * .202, .054, .205, .038);
    bar(gold, -10.37, .26, z, .05, .106, .56);
  }
  for (let i = 0; i < 2; i++) {
    bar(0x867866, -10.25 + .3 * i, .119 - .06 * i, -3, .62, .238 - .12 * i, 1.82 + i * .28);
  }
  contact(-9.74, -3, .54, 2.32, .49);
  // Cast-iron rain heads, with collars and an offset back to the post.
  for (const z of [-7.9, 1.9]) {
    bar(iron, -8.26, 1.29, z, .084, 2.58, .084);
    for (const y of [.44, 1.58, 2.42]) bar(iron, -8.32, y, z, .24, .055, .14);
    bar(iron, -8.26, 2.7, z, .2, .3, .22);
    bar(gold, -8.26, 2.81, z, .231, .034, .243);
    bar(iron, -8.13, 2.86, z, .38, .094, .12);
  }
  bar(iron, -7.99, 2.91, -3, .12, .12, 10.26);
}

export function wheatShelter({ bar, iron, gold, arch, oak, rib }: Frame) {
  for (let i = 0; i < 30; i++) {
    const z = -12.49 + i * .435;
    rib(0x854532, [new THREE.Vector3(-4.8, 3.995, z), new THREE.Vector3(-4.8, 3.995, z + .43)], .146);
  }
  for (const x of [-3.2, -6.4]) {
    for (const z of [-8.75, -3.25]) {
      arch(iron, x, 2.08, z, 5.5, .52, .042);
      for (const side of [-1, 1]) {
        bar(iron, x, 2.48, z + side * 1.95, .043, .36, .045);
        bar(gold, x + .13, 2.13, z + side * 2.75, .03, .061, .061);
      }
    }
  }
  for (let i = 0; i <= 20; i++) {
    const z = -12.26 + .63 * i;
    bar(oak, -2.12, 2.79, z, .79, .087, .106, -.447);
  }
  bar(iron, -1.71, 2.74, -5.95, .125, .098, 13.1);
  bar(gold, -1.64, 2.773, -5.95, .024, .023, 13.12);
}

export function pierGallery({ rib, bar, gold, iron }: Frame) {
  // The eight columns in the pavilion meet the drum at y=3.22.
  for (const [radius, height] of [[4.52, 3.24], [4.64, 3.42], [4.32, 4.18]]) {
    const ring = Array.from({ length: 65 }, (_, i) => {
      const a = Math.PI * i / 32;
      return new THREE.Vector3(16 + radius * Math.cos(a), height, radius * Math.sin(a));
    });
    rib(height === 3.42 ? gold : iron, ring, .044);
  }
  for (let i = 0; i < 8; i++) {
    const a = Math.PI * (i + .5) / 4;
    const x = 16 + 4.3 * Math.cos(a), z = 4.3 * Math.sin(a);
    for (const y of [.39, 3.12]) bar(gold, x, y, z, .326, .072, .326);
    bar(iron, x, 3.47, z, .41, .129, .41);
  }
  for (const side of [-1, 1]) {
    const z = side * 1.05;
    bar(iron, 6.75, .43, z, 6.35, .042, .045);
    for (let i = 0; i < 8; i++) {
      const x = 3.6 + (i + .5) * 6.3 / 8;
      for (const slope of [-1, 1]) bar(iron, x, .636, z, .87, .026, .024, slope * .48);
    }
  }
}

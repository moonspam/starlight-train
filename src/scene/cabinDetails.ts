import { travelHardware } from './travelProps';
import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { rgb, toon } from '../shaders/toon';

// Coordinates follow the fixed benches, table tops and sconces in build_cabin.py.
// These additions have no baked lightmap, so use the cabin lamp positions directly.
export function cabinDetails(lamps: Parameters<typeof toon>[0]['lamps']) {
  const group = new THREE.Group();
  const brass: THREE.BufferGeometry[] = [], hide: THREE.BufferGeometry[] = [], ivory: THREE.BufferGeometry[] = [];
  const light = { lamps, continuous: true, interior: true };
  const ring = (x: number, y: number, z: number, radius: number, gauge: number) =>
    new THREE.TorusGeometry(radius, gauge, 6, 32).rotateX(Math.PI / 2).translate(x, y, z);
  for (const side of [-1, 1]) for (const end of [-1, 1]) {
    const center = side * .89;
    for (const x of [center - .212, center + .212]) for (const y of [.635, .865]) {
      hide.push(new THREE.SphereGeometry(.018, 12, 8).scale(1, 1, .45).translate(x, y, end * .89));
    }
    const outline = new THREE.Shape();
    outline.moveTo(-.36, -.22);
    for (let i = 0; i < 4; i++) {
      const a = (i - 1) * Math.PI / 2;
      outline.absarc(i < 2 ? .36 : -.36, i === 0 || i === 3 ? -.167 : .167, .053, a, a + Math.PI / 2, false);
    }
    const path = outline.getPoints(6).map(p => new THREE.Vector3(center + p.x, .75 + p.y, end * .89));
    hide.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(path, true), 72, .0045, 6, true));
    // Bound edges on the opal shades.
    brass.push(ring(side * 1.2, 1.583, end, .089, .004));
    brass.push(ring(side * 1.2, 1.702, end, .052, .003));
  }
  for (const z of [-2, 0, 2]) {
    brass.push(ring(0, 2.532, z, .156, .005));
    brass.push(new THREE.SphereGeometry(.027, 12, 8).scale(1, .62, 1).translate(0, 2.431, z));
  }
  // Porcelain handle, gilt lip and saucer line.
  ivory.push(new THREE.TorusGeometry(.019, .004, 8, 24, Math.PI * 1.28)
    .rotateZ(-Math.PI * .64).translate(-.999, .739, -.16));
  brass.push(ring(-1.04, .764, -.16, .038, .0015), ring(-1.04, .715, -.16, .059, .0012));
  for (const [x, z, width, length, height] of [[-1.08, .12, .16, .22, .03], [1.1, .1, .15, .2, .04]]) {
    const top = .7075 + height;
    ivory.push(new THREE.BoxGeometry(width + .001, height - .009, length - .008).translate(x, top - height / 2, z));
    for (const side of [-1, 1]) {
      brass.push(new THREE.BoxGeometry(.0018, .0016, length - .03).translate(x + side * (width / 2 - .015), top, z));
      brass.push(new THREE.BoxGeometry(width - .03, .0016, .0018).translate(x, top, z + side * (length / 2 - .015)));
    }
    brass.push(ring(x, top, z, .029, .0013));
    for (const a of [0, Math.PI / 4, Math.PI / 2, 3 * Math.PI / 4]) {
      brass.push(new THREE.BoxGeometry(.002, .0016, a % (Math.PI / 2) ? .044 : .077).rotateY(a).translate(x, top, z));
    }
  }
  const straps: THREE.BufferGeometry[] = [];
  travelHardware(brass, straps);
  function batch(name: string, parts: THREE.BufferGeometry[], material: THREE.Material) {
    const mesh = new THREE.Mesh(mergeGeometries(parts), material);
    mesh.name = name;
    group.add(mesh);
    parts.forEach(part => part.dispose());
  }
  batch('luggage-straps', straps, toon({ ...light, albedo: rgb(0x532c1e), gloss: .2 }));
  batch('upholstery', hide, toon({ ...light, albedo: rgb(0x51261c), gloss: .18, shininess: 29 }));
  batch('gilt', brass, toon({ ...light, albedo: rgb(0xb38848), gloss: .64, shininess: 42 }));
  batch('porcelain-paper', ivory, toon({ ...light, albedo: rgb(0xe9d8b4), gloss: .12 }));
  return group;
}

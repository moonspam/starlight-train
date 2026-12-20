import { nightLights } from './nightLights';
import * as THREE from 'three/webgpu';
import { mix, normalWorld, positionLocal, positionWorld, smoothstep, texture, uv, vec2, vec3 } from 'three/tsl';
import { U } from '../../shaders/env';
import { outdoorFog } from '../../shaders/sky';
import { rgb } from '../../shaders/toon';

export const APPROACH = 192;

// A shallow curved backdrop, fixed in route coordinates. Leave the station
// itself unobstructed when the train stops.
export function landmark(parent: THREE.Object3D, map: THREE.Texture, x: number, width: number, base: number,
  kind: 'castle' | 'alpine' | 'citadel' | 'palace') {
  map.wrapS = map.wrapT = THREE.ClampToEdgeWrapping;
  const { width: w, height: h } = map.image as HTMLImageElement;
  const height = width * h / w;
  const geo = new THREE.PlaneGeometry(width, height, 32, 1);
  const points = geo.attributes.position;
  for (let i = 0; i < points.count; i++) {
    const u = points.getX(i) / width;
    points.setZ(i, -width * .18 * u * u);
  }
  const art = texture(map);
  const light = mix(vec3(.095, .155, .32), vec3(1, 1, 1), U.day);
  const sun = mix(light, vec3(1.12, .58, .35), U.dusk.mul(.72)).mul(U.rain.mul(.25).oneMinus());
  const amber = smoothstep(.42, .84, art.r).mul(smoothstep(.26, .58, art.r.sub(art.g)))
    .mul(smoothstep(.23, .55, art.r.sub(art.b)));
  // Light the panes, not the similarly coloured straw and masonry.
  const q = uv();
  const halo = (x: number, y: number, w: number, h: number) =>
    smoothstep(0, 1, q.sub(vec2(x, y)).div(vec2(w, h)).length()).oneMinus();
  let emission = amber.mul(3);
  if (kind === 'castle') {
    emission = emission.mul(smoothstep(.16, .25, q.y));
  } else if (kind === 'palace') {
    const wings = halo(.28, .27, .134, .145).add(halo(.72, .27, .134, .145));
    const doors = halo(.445, .33, .055, .21).add(halo(.555, .33, .055, .21));
    const panes = wings.add(doors).mul(smoothstep(.07, .38, art.g).oneMinus());
    emission = panes.mul(1.48).add(halo(.5, .64, .15, .26).mul(.19));
  } else if (kind === 'citadel') {
    const nave = halo(.534, .61, .025, .19).add(halo(.46, .625, .024, .14));
    const windows = art.r.sub(art.b).mul(4).clamp(0, 1);
    emission = emission.add(nave.mul(windows).mul(1.45)).add(halo(.52, .68, .13, .29).mul(.13));
  }
  const lamps = rgb(kind === 'palace' ? 0xffaf81 : kind === 'citadel' ? 0xffcf88 : 0xffa349).mul(emission).mul(U.day.oneMinus().add(U.dusk.mul(.28)));
  const mist = smoothstep(0, .17, uv().y).oneMinus().mul(kind === 'citadel' ? .52 : .16);
  const mat = new THREE.MeshBasicNodeMaterial({ alphaTest: .42 });
  const far = smoothstep(260, 490, positionWorld.z.abs());
  mat.colorNode = outdoorFog(mix(art.rgb.mul(sun).add(lamps), U.horizon, mist.max(far)));
  mat.opacityNode = art.a.mul(far.oneMinus().mul(2).min(1));
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'route-landmark';
  mesh.rotation.y = Math.PI / 2;
  mesh.position.set(x, base + height / 2, -APPROACH);
  parent.add(mesh);
  nightLights(parent, kind, -APPROACH);
  return mesh;
}

// Open a vista between groves, retaining the same number of instances and
// shadow origins. The approach falls at 48 m within the 120 m forest tile.
export function groveZ(x: number, z: number, tile: number) {
  if (x > 0) return z;
  const center = tile - APPROACH % tile;
  const gap = Math.min(39, 9 + Math.abs(x) * .58);
  const delta = z - center;
  return center + Math.sign(delta || 1) * (gap + Math.abs(delta) * (1 - gap / (delta < 0 ? center : tile - center)));
}

// A low, uneven ridge in front of the cut edge. The whole perimeter is
// buried in the existing ground so oblique views never expose a skirt.
export function foothills(parent: THREE.Object3D, surface: THREE.Texture, light: THREE.Node<'vec3'>,
  x: number, ground: number, width: number, depth: number, rise: number) {
  const geo = new THREE.PlaneGeometry(depth, width, 20, 56).rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const u = pos.getX(i) / depth + .5, v = pos.getZ(i) / width + .5;
    const crest = .4 + .14 * Math.sin(v * 12);
    const slope = (u - crest) / (u < crest ? crest : 1 - crest);
    const h = (1 - slope * slope) ** 2 * Math.sin(v * Math.PI) ** 2;
    pos.setY(i, rise * h * (.83 + .29 * Math.sin(v * 21) + .13 * Math.cos(v * 37)) - .19);
  }
  geo.computeVertexNormals();
  const mat = new THREE.MeshBasicNodeMaterial();
  const grain = texture(surface, positionLocal.xz.div(12)).rgb;
  const slopeLight = normalWorld.dot(U.sunDir).mul(.44).add(.76);
  mat.colorNode = outdoorFog(grain.mul(light).mul(mix(1, slopeLight, U.day)));
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(x, ground, -APPROACH);
  parent.add(mesh);
}

// Only open the tile containing the landmark. Tree and shadow instances
// share the same route-space origins even when quality reduces draw counts.
export function groveOpening(meshes: THREE.InstancedMesh[], tile: number, stop: number) {
  const start = Math.floor((stop - APPROACH) / tile) * tile;
  const originals = meshes.map(mesh => {
    const m = mesh.instanceMatrix;
    return Float32Array.from({ length: m.count }, (_, i) => m.array[i * 16 + 14]);
  });
  let previous = -1;
  return (distance: number) => {
    const offset = Math.floor(distance / tile) * tile;
    if (offset === previous) return;
    previous = offset;
    const lo = start - offset;
    meshes.forEach((mesh, j) => {
      const m = mesh.instanceMatrix;
      let changed = false;
      originals[j].forEach((z, i) => {
        const index = i * 16 + 14;
        const value = z >= lo && z < lo + tile ? lo + groveZ(m.array[index - 2], z - lo, tile) : z;
        if (m.array[index] === value) return;
        m.array[index] = value;
        changed = true;
      });
      if (changed) {
        m.needsUpdate = true;
        mesh.boundingSphere = null;
      }
    });
  };
}

// Near silhouettes travel with the route. Each group uses one draw call, with
// a different distance and angle on either side of the open view.
type Layer = readonly [x: number, z: number, width: number, y: number, yaw: number];
export function foreground(parent: THREE.Object3D, map: THREE.Texture, layers: readonly Layer[], heightScale = 1) {
  const { width, height } = map.image as HTMLImageElement;
  map.wrapS = map.wrapT = THREE.ClampToEdgeWrapping;
  const image = texture(map);
  const sky = mix(vec3(.068, .115, .26), vec3(.98, .99, 1), U.day);
  const tint = mix(sky, vec3(1.14, .65, .38), U.dusk.mul(.61));
  const mat = new THREE.MeshBasicNodeMaterial({ alphaTest: .39, side: THREE.DoubleSide });
  const distance = smoothstep(145, 310, positionWorld.z.abs());
  mat.opacityNode = image.a.mul(distance.oneMinus().mul(2).min(1));
  mat.colorNode = outdoorFog(mix(image.rgb.mul(tint).mul(U.rain.mul(.28).oneMinus()), U.horizon, distance));
  const geometry = new THREE.PlaneGeometry(1, 1, 8, 1).translate(0, .5, 0);
  const pos = geometry.attributes.position;
  for (let i = 0; i < pos.count; i++) pos.setZ(i, -.32 * pos.getX(i) ** 2);
  const group = new THREE.InstancedMesh(geometry, mat, layers.length);
  const pose = new THREE.Object3D();
  layers.forEach(([x, z, w, y, yaw], i) => {
    pose.position.set(x, y, z);
    pose.rotation.y = Math.sign(w) * Math.PI / 2 + yaw;
    pose.scale.set(Math.abs(w), Math.abs(w) * heightScale * height / width, Math.abs(w));
    pose.updateMatrix();
    group.setMatrixAt(i, pose.matrix);
  });
  group.name = 'route-foreground';
  parent.add(group);
  return group;
}

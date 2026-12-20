import type * as THREE from 'three/webgpu';
import { hash, mix, mx_noise_float, normalWorld, smoothstep, texture, vec2, vec3 } from 'three/tsl';
import { U } from '../../shaders/env';

type P = THREE.Node<'vec3'>;
export type MaterialMaps = readonly [color: THREE.Texture, normal: THREE.Texture, arm: THREE.Texture];
export const plankMaps = ['station-planks', 'station-planks-normal', 'station-planks-arm'];
export const tileMaps = ['station-tiles', 'station-tiles-normal', 'station-tiles-arm'];

function finish(maps: MaterialMaps, coord: THREE.Node<'vec2'>, alongV: P, strength: number) {
  const albedo = texture(maps[0], coord).rgb;
  const relief = texture(maps[1], coord).xy.mul(2).sub(1).mul(strength);
  const arm = texture(maps[2], coord);
  // Both surfaces are projected in metres. Their U axis runs along the track.
  const normal = normalWorld.add(vec3(0, 0, relief.x)).add(alongV.mul(relief.y)).normalize();
  const roughness = arm.g.mul(U.rain.mul(.43).oneMinus()).max(.25);
  return { albedo, normal, roughness, ao: arm.r.mul(.66).add(.34) };
}

export function agedBoards(maps: MaterialMaps, p: P, start: number, spacing: number) {
  const row = p.z.sub(start).div(spacing);
  // One of nine photographed boards per physical plank. Keep the black
  // joints outside the visible range; the geometry already has real gaps.
  const strip = row.floor().mod(9).add(.55).add(row.fract().sub(.5).mul(.81)).div(9);
  const offset = hash(row.floor().add(17));
  const material = finish(maps, vec2(strip, p.x.div(2.85).add(offset)), vec3(1, 0, 0), .56);
  const wear = smoothstep(.22, 1.24, p.x.add(3.09).abs()).oneMinus();
  const washed = mix(material.albedo.mul(vec3(1.67, 1.49, 1.32)), material.albedo.mul(2.05), wear.mul(.58));
  return { ...material, albedo: washed.mul(offset.mul(.22).add(.89)) };
}

export function clayRoof(maps: MaterialMaps, p: P) {
  const slope = p.x.add(4.8);
  const side = slope.sign();
  const coord = vec2(p.z.div(8.7).add(side.mul(.23)), slope.abs().div(-3.23).add(.98));
  const material = finish(maps, coord, vec3(side.negate().mul(.902), .433, 0), .72);
  const runoff = mx_noise_float(vec3(p.z.mul(2.6), slope.mul(.56), 1.8));
  const damp = smoothstep(2.28, 3.38, slope.abs().add(runoff.mul(.45)));
  const clay = material.albedo.mul(vec3(.94, .73, .6)).mul(mix(vec3(1), vec3(.65, .77, .71), damp));
  return { ...material, albedo: clay };
}

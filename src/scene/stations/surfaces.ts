import type * as THREE from 'three/webgpu';
import { mix, mx_noise_float, normalLocal, normalWorld, positionLocal, positionWorld, smoothstep, step, texture, vec2, vec3 } from 'three/tsl';

// Merged GLBs use metres in model space. Scaled boxes and instances need
// their parent station's travel removed from world space instead.
export function surfaces(stopZ?: THREE.Node<'float'>) {
  const p = stopZ ? positionWorld.sub(vec3(0, 0, stopZ)) : positionLocal;
  const n = (stopZ ? normalWorld : normalLocal).abs();
  const across = mix(p.x, p.z, step(n.z, n.x));
  const flat = step(n.x.max(n.z), n.y);
  const coord = mix(vec2(across, p.y), p.xz, flat);
  const sample = (map: THREE.Texture, width: number, height: number) =>
    texture(map, coord.div(vec2(width, height))).rgb;
  // Offset neighbouring beams in station space, never in camera space.
  const oak = (map: THREE.Texture) => {
    const grain = coord.div(vec2(1.18, 2.65));
    const offset = mx_noise_float(p.mul(vec3(.27, .036, .27)));
    const timber = texture(map,grain.add(vec2(offset.mul(.19),offset.mul(.47)))).rgb;
    const endGrain = flat.mul(.12);
    return timber.mul(offset.mul(.17).add(1).sub(endGrain));
  };
  const stone = (map: THREE.Texture) => {
    const blocks = sample(map,2.7,1.86);
    const grain = texture(map,coord.yx.div(.74)).g;
    return blocks.mul(grain.mul(.39).add(.9));
  };
  const bronze = (map: THREE.Texture) => {
    const metal = sample(map,1.4,1.4);
    const aged = smoothstep(.02,.36,metal.r).oneMinus().mul(.37);
    return metal.mul(mix(vec3(1),vec3(.48,.91,.84),aged));
  };
  const deck = (map: THREE.Texture) => texture(map, p.xz.div(vec2(3.8, 2))).rgb;
  const foot = (floor: number) => smoothstep(floor, floor + .34, p.y).mul(.48).add(.52);
  return { oak, stone, bronze, deck, foot, flat };
}

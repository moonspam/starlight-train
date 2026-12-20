import * as THREE from 'three/webgpu';
import { float, hash, instanceIndex, mix, positionWorld, smoothstep, time, uv, vec2, vec3 } from 'three/tsl';
import { U } from '../../shaders/env';
import { rgb } from '../../shaders/toon';

// Route-local metres. Keep each light field in front of its own skyline.
const fields = {
  castle:  { count: 43, x: -19, span: 43, size: .91, tint: 0xffc445 },
  alpine:  { count: 38, x: -23, span: 46, size: 1.2, tint: 0x85dfff },
  palace:  { count: 36, x: -16, span: 31, size: .91, tint: 0xff8da9 },
  citadel: { count: 32, x: -82, span: 164, size: 5.8, tint: 0xff9c47 },
  lake:    { count: 45, x: -36, span: 65, size: 2, tint: 0x5affdd },
};

export function nightLights(parent: THREE.Object3D, kind: keyof typeof fields, z: number) {
  const { count, x, span, size, tint } = fields[kind];
  const mat = new THREE.SpriteNodeMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  const id = float(instanceIndex);
  const seed = hash(id.add(41));
  const lane = hash(id.add(87)).sub(.5);
  const depth = hash(id.add(137)).sub(.5);
  const t = time.mul(seed.mul(.42).add(.45)).add(seed.mul(57));
  const age = time.mul(kind === 'citadel' ? .044 : .095).add(seed).fract();
  const pulse = age.mul(Math.PI).sin().max(0);
  let y = hash(id.add(261)).mul(2.6).add(.42).add(t.sin().mul(.55));
  let along = lane.mul(span).add(t.cos().mul(1.3));
  if (kind === 'alpine') {
    y = age.oneMinus().mul(10).add(.25);
  } else if (kind === 'palace') {
    y = age.mul(4).add(.42);
    along = lane.sign().mul(depth.mul(-6).add(7.5)).add(t.cos().mul(1.2));
  } else if (kind === 'citadel') {
    y = age.mul(47).sub(6);
    along = lane.mul(span).add(age.mul(15));
  } else if (kind === 'lake') {
    y = lane.mul(10).add(time.mul(.55)).sin().mul(1.2).add(1.75).add(seed);
  }
  mat.positionNode = vec3(depth.mul(-x * .74).add(t.sin()), y, along);
  mat.scaleNode = pulse.mul(.47).add(.53).mul(size);
  const p = uv().sub(.5).mul(2).abs();
  const radius = p.length();
  const core = kind === 'citadel' ? p.mul(vec2(1.25, .72)).length() : radius;
  const glow = radius.oneMinus().max(0).pow(3);
  const spark = smoothstep(.025, .16, core).oneMinus();
  const rays = kind === 'alpine' ? p.x.min(p.y).mul(-36).exp().mul(glow) : float(0);
  mat.colorNode = mix(rgb(tint), vec3(1, .94, .78), spark.mul(.64)).mul(3);
  const visibility = smoothstep(.05, .68, U.day).oneMinus()
    .mul(U.rain.mul(.7).oneMinus()).mul(U.veil.mul(.9).oneMinus())
    .mul(smoothstep(span, span * 2, positionWorld.z.abs()).oneMinus());
  // Stagger the quiet intervals so neighbouring lights gather and disperse.
  const wave = smoothstep(-.92, .34, time.mul(.36).add(lane.mul(8)).add(1.6).sin());
  mat.opacityNode = spark.add(glow.mul(.27)).add(rays).mul(pulse.pow(2)).mul(wave.mul(.8).add(.2)).mul(visibility);
  const lights = new THREE.Sprite(mat);
  lights.name = 'night-' + kind;
  lights.count = count;
  lights.position.set(x, 0, z);
  // GPU offsets extend well beyond the default unit sprite bounds.
  lights.frustumCulled = false;
  parent.add(lights);
  return lights;
}

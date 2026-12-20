import type * as THREE from 'three/webgpu';
import { cameraPosition, normalWorld, float, mix, mx_noise_float, positionWorld, smoothstep, vec2, vec3 } from 'three/tsl';
import { U } from '../../shaders/env';
import { sunAmount } from '../../shaders/toon';

// The leading lanterns brighten first. Their pools respond to the same light.
export function platformLamp() {
  const nearby = smoothstep(12, 34, positionWorld.z.abs()).oneMinus();
  const welcome = U.rolling.oneMinus().mul(.27).add(nearby.mul(.35));
  return U.lamp.mul(welcome.add(.67));
}

type N = THREE.Node<'vec3'>;

// 역 좌표에서 태양 쪽으로 광선을 쏜다. 지붕은 평면, 기둥은 유한 길이의
// 투영 선분으로 근사해 별도의 그림자 렌더 패스 없이 부드러운 경계를 만든다.
export function shelterLight(p: N, sun: N, roof: {
  x: number; z: number; y: number; width: number; length: number;
  slats?: { spacing: number; width: number; railOffset: number };
  posts: readonly (readonly [number, number])[];
}) {
  const height = float(roof.y).sub(p.y).max(0);
  const path = sun.xz.mul(height.div(sun.y.max(.075)));
  const hit = p.xz.add(path).sub(vec2(roof.x, roof.z)).abs();
  const edge = hit.x.sub(roof.width / 2).max(hit.y.sub(roof.length / 2));
  let shade = smoothstep(-.14, .14, edge).oneMinus();
  if (roof.slats) {
    const { spacing, width, railOffset } = roof.slats;
    const rib = hit.y.div(spacing).add(.5).fract().sub(.5).abs().mul(spacing);
    const rail = hit.x.sub(railOffset).abs();
    const open = smoothstep(width * .15, width, rib).mul(smoothstep(.055, .155, rail));
    shade = shade.mul(open.oneMinus());
  }
  const lengthSq = path.dot(path).max(.0001);
  for (const [x, z] of roof.posts) {
    const delta = vec2(x, z).sub(p.xz);
    const along = delta.dot(path).div(lengthSq).clamp(0, 1);
    const distance = delta.sub(path.mul(along)).length();
    const blur = along.mul(.085).add(.025);
    shade = shade.max(smoothstep(float(.1).sub(blur), blur.add(.1), distance).oneMinus());
  }
  const strength = shade.mul(sunAmount()).mul(smoothstep(.01, .14, sun.y)).mul(smoothstep(0, .12, height));
  return mix(vec3(1), vec3(.37, .46, .59), strength);
}

// 물자국은 하단에 모이고 빗물에 노출된 곳은 젖으면 더 어두워진다.
export function weathered(base: N, p: N, floor: number) {
  const streaks = mx_noise_float(p.mul(vec3(5, .78, 5)));
  const stain = smoothstep(.02, .58, p.y.sub(floor).add(streaks.mul(.27))).oneMinus();
  const wall = normalWorld.y.abs().oneMinus();
  const run = smoothstep(.13, .57, streaks).mul(wall).mul(stain.mul(.22).add(.13));
  const exposure = normalWorld.y.max(0).mul(.15).add(.12);
  const damp = stain.mul(wall.mul(.29).add(.1)).add(run).add(U.rain.mul(exposure));
  return base.mul(streaks.mul(.22).add(1)).mul(mix(vec3(1), vec3(.24, .32, .28), damp));
}

// A grazing reflection broken up by the existing grain. No reflection pass.
export function wetFloor(color: N, grain: N) {
  const view = cameraPosition.sub(positionWorld).normalize();
  const grazing = view.y.abs().oneMinus().pow(3);
  const wet = smoothstep(.12, .84, U.rain).mul(smoothstep(.78, .98, normalWorld.y));
  const film = smoothstep(.045, .37, grain.g).mul(.74).add(.26);
  const reflection = mix(U.horizon, U.zenith, view.y.abs()).mul(grazing.mul(.34).add(.035));
  const ripple = mx_noise_float(vec3(vec2(positionWorld.x,positionWorld.z.add(U.offset)).mul(2.6),positionWorld.y));
  const pools = smoothstep(-.33,.46,ripple.add(grain.r.mul(.38)));
  const sheen = reflection.mul(film).mul(pools.mul(.61).add(.55));
  return mix(color, color.mul(.76).add(sheen), wet);
}

// Keep the warm colour through the brightest part of the glass.
export function lampGlass(tint: N) {
  const view = cameraPosition.sub(positionWorld).normalize();
  const facing = normalWorld.dot(view).abs();
  const glow = platformLamp().mul(1.63).add(.32).mul(facing.mul(.45).add(.55));
  const rim = facing.oneMinus().pow(3);
  return tint.mul(glow).mul(facing.mul(.24).add(.76))
    .add(mix(U.horizon,U.zenith,normalWorld.y.abs()).mul(rim).mul(.37));
}

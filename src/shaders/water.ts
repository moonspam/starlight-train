// 거울호수 수면 (TSL reflector). 하늘·은하수·정자 불빛이 비치고, 바람에 일렁이고, 비가 오면 동심원이 퍼진다.
import * as THREE from 'three/webgpu';
import {
  abs, cameraPosition, clamp, float, floor, fract, hash, length, max, mix, mx_noise_float, normalize, positionWorld,
  pow, reflector, smoothstep, time, vec2, vec3,
} from 'three/tsl';
import { U } from './env';
import { outdoorFog } from './sky';

type V2 = THREE.Node<'vec2'>;

/** 빗방울 동심원 한 겹: 칸마다 시차를 둔 고리. xy = 일렁임 방향, z = 고리 밝기 */
function rings(p: V2, cell: number, seed: number) {
  const g = p.div(cell).add(seed);
  const id = floor(g);
  const s = id.x.add(5000).add(id.y.add(5000).mul(71)).add(seed * 13); // 음수 seed 방지
  const c = vec2(hash(s), hash(s.add(2.3))).mul(0.6).add(0.2);
  const f = fract(g).sub(c);
  const t = fract(time.mul(0.85).add(hash(s.add(5.1))));
  const r = length(f);
  const ring = smoothstep(0.045, 0.0, abs(r.sub(t.mul(0.29)))).mul(float(1).sub(t));
  const dir = f.div(max(r, 0.001));
  return { off: dir.mul(ring), glow: ring };
}

export function createWater(resolutionScale: number) {
  // 반사는 낮은 해상도로 그려 늘리므로, 가장자리를 다듬지 않으면 열차 윤곽이 계단처럼 깨져 비친다
  const reflection = reflector({ resolutionScale, samples: 4 });
  const m = new THREE.MeshBasicNodeMaterial();
  const P = positionWorld;
  const dist = length(P.sub(cameraPosition));
  // 물은 세계에 고정, 열차가 +z로 달리니 무늬는 offset만큼 밀린다
  const q = vec2(P.x, P.z.add(U.offset));
  const w = clamp(U.wind.div(8), 0.04, 1.2);
  const t = time.mul(0.5);
  const wave = vec2(
    mx_noise_float(vec3(q.x.mul(0.25), q.y.mul(0.6), t)),
    mx_noise_float(vec3(q.x.mul(0.25).add(17), q.y.mul(0.6), t.mul(1.3))),
  ).mul(0.006).mul(w).div(dist.mul(0.015).add(1));
  const r1 = rings(q, 1.3, 0), r2 = rings(q, 0.9, 0.5);
  const near = smoothstep(45, 8, dist).mul(U.rain);
  const drop = r1.off.add(r2.off).mul(0.005).mul(near);
  // 짧은 잔물결은 먼 거리에서 사라져 반짝임을 줄인다.
  const ripple = mx_noise_float(vec3(q.x.mul(2.1), q.y.mul(5.8), t.mul(2.4)))
    .mul(w).mul(smoothstep(65, 4, dist));
  reflection.uvNode = reflection.uvNode!.add(wave).add(drop).add(vec2(0, ripple.mul(0.003)));

  const V = normalize(cameraPosition.sub(P));
  const fres = pow(float(1).sub(clamp(V.y.add(ripple.mul(0.055)), 0, 1)), 5).mul(0.94).add(0.06);
  const deep = mix(vec3(0.004, 0.01, 0.035), vec3(0.018, 0.086, 0.104), U.day);
  let col = mix(deep, reflection.rgb, fres);
  col = col.add(vec3(0.6, 0.65, 0.8).mul(r1.glow.add(r2.glow)).mul(near).mul(mix(float(0.022), float(0.075), U.day)));
  m.colorNode = outdoorFog(col.mul(float(1).sub(U.rain.mul(0.25))), 0.0004);

  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(6000, 6000), m);
  mesh.rotation.x = -Math.PI / 2;
  mesh.add(reflection.target);
  return { mesh, reflection };
}

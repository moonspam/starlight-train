// 함께 탄 사람의 실루엣. 몸은 riders-mh.glb(blender/build_riders.py가 치수를 확인해 만든다)이고, 여기는 칠이다.
import * as THREE from 'three/webgpu';
import { clamp, float, normalView, positionViewDirection, smoothstep, vec3 } from 'three/tsl';
import { U } from '../shaders/env';
import { noInk, rgb } from '../shaders/toon';

/**
 * 거의 검정에, 가장자리만 가늘게 따뜻한 역광 테 (램프가 밝을수록 또렷하다).
 * 먹선은 긋지 않고(noInk), 창유리 다음에 그려서(transparent + NoBlending, cabin.ts의 renderOrder) 밖에서 불 켜진 창에 비친다.
 */
export function riderMaterial() {
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, blending: THREE.NoBlending });
  // 시선 방향 기준으로 잰다. 카메라 정면 축(normalView.z)으로 재면 화면 가장자리의 가까운 실루엣이 통째로 테가 된다
  const rim = smoothstep(0.7, 0.92, float(1).sub(clamp(normalView.dot(positionViewDirection), 0, 1)));
  m.colorNode = vec3(0.012, 0.008, 0.007).add(rgb(0xffb060).mul(rim).mul(U.lamp.mul(0.9).add(0.2)));
  return noInk(m);
}

// 역들이 함께 쓰는 것: 그림 불러오기, 먼 실루엣과 가까운 띠, 먼 구릉 고리, 선로의 먼 쪽을 덮는 판, 상자.
import * as THREE from 'three/webgpu';
import { sin, float, max, mix, positionWorld, smoothstep, step, texture, uv, vec2, vec3 } from 'three/tsl';
import { U } from '../../shaders/env';
import { hazeScale, outdoorFog } from '../../shaders/sky';
import { rgb } from '../../shaders/toon';
import { LOOP } from '../env';
import { loadTexture, texUrl } from '../loader';

type F = THREE.Node<'float'>;
type N = THREE.Node<'vec3'>;

/** src/scene/tex의 그림 여럿을 불러온다. 하나라도 실패하면 던진다. */
export async function loadTextures(names: string[], owned: Set<THREE.Texture>) {
  // Wait for every request so late successes are owned before cleanup runs.
  const results = await Promise.allSettled(names.map(async (name) => {
    // Layers at different distances can share one GPU texture within this scene.
    const url = texUrl(name)!;
    for (const map of owned) if (map.userData.layerUrl === url && url) return map;
    const color = !name.endsWith('-normal') && !name.endsWith('-arm');
    const map = await loadTexture(url, color, owned);
    map.userData.layerUrl = url;
    return map;
  }));
  return results.map((result) => {
    if (result.status === 'rejected') throw result.reason;
    return result.value;
  });
}

/**
 * 원경 실루엣 한 겹: 투명 배경 그림(그림 바닥 = 수평선)을 가로 비율에 맞춰 되풀이한다.
 * u는 주기 1 (고리는 한 바퀴, 기슭은 LOOP m)이라 progress 1→0 에서 끊기지 않는다.
 * night를 안 주면 낮 그림을 남색으로 가라앉혀 밤에 쓴다.
 * light를 주면 낮 그림에 그 조명색만 곱한다 (밤·노을 색을 그 역의 땅·나무와 똑같이 맞출 때).
 */
export async function ridge(u: F, hy: F, heightM: number, lengthM: number, opts: {
  day: string; night?: string; haze: number; light?: N; fog?: number; owned: Set<THREE.Texture>;
}) {
  const [td, tn] = await loadTextures(opts.night ? [opts.day, opts.night] : [opts.day], opts.owned);
  const m = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide, alphaTest: 0.4 });
  // 낮·밤 그림은 같은 반복 횟수를 쓰고, 높이는 각자 가로세로 비율대로 (그림이 늘어나지 않게).
  const aspect = (t: THREE.Texture) => { const im = t.image as { width: number; height: number }; return im.width / im.height; };
  const repeat = Math.max(1, Math.round(lengthM / (heightM * aspect(td))));
  const layer = (t: THREE.Texture) => {
    t.wrapT = THREE.ClampToEdgeWrapping; // Keep the opaque base out of the transparent top mip samples.
    const hT = lengthM / (repeat * aspect(t));
    const c = texture(t, vec2(u.mul(repeat), hy.div(hT)));
    return { rgb: c.rgb, a: c.a.mul(step(0, hy)).mul(step(hy, hT)) };
  };
  const D = layer(td);
  if (opts.light) {
    m.colorNode = outdoorFog(mix(D.rgb.mul(opts.light), U.horizon, hazeScale.mul(opts.haze * 0.5)), opts.fog);
    m.opacityNode = D.a;
    return m;
  }
  const Nt = tn ? layer(tn) : { rgb: D.rgb.mul(vec3(0.15, 0.25, 0.48)), a: D.a };
  // 낮·밤을 해 고도로 섞되, 알파를 곱해 섞어 투명 가장자리 색이 번지지 않게
  const wD = D.a.mul(U.day), wN = Nt.a.mul(float(1).sub(U.day));
  const a = wD.add(wN);
  let col: N = D.rgb.mul(wD).add(Nt.rgb.mul(wN)).div(max(a, 0.001));
  col = mix(col, rgb(0x6a4a7a), U.dusk.mul(0.25));
  m.colorNode = outdoorFog(mix(col, U.horizon, hazeScale.mul(opts.haze * 0.5)));
  m.opacityNode = a;
  return m;
}

/**
 * 가까운 띠: 선로 양옆 260m에 그림을 세워 열차 속도로 흘린다 (거울호수 기슭과 같은 방식). 그림 바닥이 groundY에 온다.
 * vanish를 주면 앞뒤로 멀어질수록 그림이 낮아져 먼 구릉(반지름 1700m)에 닿기 전에 땅으로 잦아든다. 안 주면 구릉에 꽂힌 자리가 직각으로 끊겨 보인다.
 */
export async function nearBands(root: THREE.Object3D, name: string, groundY: number, heightM: number, opts: {
  light: N; owned: Set<THREE.Texture>; fog?: number; vanish?: boolean; distance?: number;
}) {
  const tall = opts.vanish ? max(smoothstep(500, 1550, positionWorld.z.abs()).oneMinus(), 0.001) : float(1);
  const along = positionWorld.z.add(U.offset).div(LOOP);
  // Keep the closer treeline irregular and periodic across the loop seam.
  const phase = along.mul(Math.PI * 2);
  const profile = opts.distance ? sin(phase.mul(13)).mul(.32).add(sin(phase.mul(31)).mul(.21)).add(.79) : float(1);
  const band = await ridge(opts.distance ? along.add(.27) : along, positionWorld.y.sub(groundY).div(tall.mul(profile)), heightM, LOOP,
    { ...opts, day: name, haze: 0.2 });
  for (const side of [-1, 1]) {
    const strip = new THREE.Mesh(new THREE.PlaneGeometry(4000, heightM + 8), band);
    strip.position.set(side * (opts.distance ?? 260), groundY + (heightM + 8) / 2 - 1, 0);
    strip.rotation.y = side * -Math.PI / 2;
    root.add(strip);
  }
}

/**
 * 먼 구릉 고리: 그림을 한 바퀴에 세 번 돌려 붙인다. 그림의 맨 아랫줄(빈틈없이 불투명)이 땅(groundY)에 닿는다.
 * light는 그 역의 햇빛 색, haze는 지평선 색을 섞는 정도, fog는 안개 짙기.
 */
export function hillRing(image: THREE.Texture, opts: { radius: number; groundY: number; light: N; haze: number; fog: number }) {
  const copies = 3;
  const art = image.image as { width: number; height: number };
  const height = 2 * Math.PI * opts.radius / copies * art.height / art.width;
  image.wrapT = THREE.ClampToEdgeWrapping; // 위아래로 되풀이하면 맨 윗줄에 땅 색이 번진다
  const sample = texture(image, vec2(uv().x.mul(copies), uv().y));
  const material = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, alphaTest: 0.45 });
  material.colorNode = outdoorFog(mix(sample.rgb.mul(opts.light), U.horizon, hazeScale.mul(opts.haze)), opts.fog);
  material.opacityNode = sample.a;
  const ring = new THREE.Mesh(new THREE.CylinderGeometry(opts.radius, opts.radius, height, 144, 1, true), material);
  ring.position.y = opts.groundY + height / 2 - 1;
  return ring;
}

/** 상자를 놓는 함수를 만든다 (선로, 승강장). 상자 모양 하나를 그 역 안에서 함께 쓰고, 역을 치울 때 같이 해제된다. */
export function boxes() {
  const cube = new THREE.BoxGeometry();
  return (parent: THREE.Object3D, mat: THREE.Material, x: number, y: number, z: number, w: number, h: number, d: number) => {
    const mesh = new THREE.Mesh(cube, mat);
    mesh.position.set(x, y, z);
    mesh.scale.set(w, h, d);
    parent.add(mesh);
    return mesh;
  };
}

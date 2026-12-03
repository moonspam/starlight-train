// 거울호수역. 하늘 돔, 반사 수면, 물 위 선로, 유리 돔 정자, 원경 시차 레이어.
// 열차는 원점에 서 있고 세상이 -z로 흘러간다 (진행 방향 +z). 한 주기(LOOP m)에 정자가 한 번 지나간다.
import * as THREE from 'three/webgpu';
import { mix, positionWorld, uniform, uv, vec3 } from 'three/tsl';
import type { Quality, StationScene } from '../../types';
import { U } from '../../shaders/env';
import { outdoorFog, skyMaterial } from '../../shaders/sky';
import { glow, rgb, toon } from '../../shaders/toon';
import { createWater } from '../../shaders/water';
import { LOOP, quality as Q, setQuality as setEnvQuality, shared } from '../env';
import { disposeTree, gltfLoader, lampsOf, releaseDraco, useDraco } from '../loader';
import { receiveHeadlamp, receiveTrainShadow } from '../trainLighting';
import { farTrack, loadTextures, ridge } from './common';
import stationUrl from '../station.glb?url';

const WATER_Y = -1.0;
const RAIL_TOP = -0.83;
const REFLECTION_SCALE: Record<Quality, number> = { low: 0.2, medium: 0.35, high: 0.5 };
const PASS_AT = 0.5; // 정자가 열차 옆을 지나는 progress

export function createMirrorLake(): StationScene {
  const root = new THREE.Group();
  const track = new THREE.Group();
  const sleepers = new THREE.Group();
  const fade = uniform(0);
  let station: THREE.Object3D | null = null;
  let updateSky: ((quality: Quality) => void) | undefined;
  let water: ReturnType<typeof createWater> | undefined;
  let loading = false, disposed = false, usesDraco = false;
  const owned = new Set<THREE.Texture>(); // 이 역이 불러온 텍스처 (dispose 때 해제)

  function cleanup() {
    root.traverse((o) => { if (o instanceof THREE.InstancedMesh) o.dispose(); });
    disposeTree(root);
    root.clear();
    track.clear();
    sleepers.clear();
    owned.forEach((t) => t.dispose());
    owned.clear();
    water?.reflection.dispose();
    water = undefined;
    station = null;
    updateSky = undefined;
    if (usesDraco) {
      usesDraco = false;
      releaseDraco();
    }
  }

  function checkActive() {
    if (disposed) throw new DOMException('Station disposed during load', 'AbortError');
  }

  function setQuality(quality: Quality) {
    setEnvQuality(quality);
    const next = Q.value;
    updateSky?.(next);
    if (water) water.reflection.reflector.resolutionScale = REFLECTION_SCALE[next];
  }

  return {
    root,
    async load(quality: Quality, onProgress) {
      checkActive();
      if (usesDraco) throw new Error('Station load already started');
      loading = usesDraco = true;
      setEnvQuality(quality);
      useDraco();
      try {
        await build(quality, onProgress);
        checkActive();
      } catch (error) {
        disposed = true;
        throw error;
      } finally {
        loading = false;
        if (disposed) cleanup();
      }
    },
    setQuality,
    update() {
      const off = U.offset.value;
      sleepers.position.z = -(off % sleepers.userData.gap);
      // off = PASS_AT*LOOP 에서 z=0(열차 옆), 이후 뒤(-z)로 멀어진다. ±LOOP/2(안개 속)에서 이어 붙는다.
      if (station) {
        station.position.z = LOOP / 2 - ((off + LOOP / 2 - PASS_AT * LOOP + LOOP) % LOOP);
        fade.value = THREE.MathUtils.smoothstep(Math.abs(station.position.z), 850, 1150);
      }
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      if (!loading) cleanup();
    },
  };

  async function build(quality: Quality, onProgress?: (progress: number) => void) {
    // 하늘은 모든 것 뒤(반지름 2800 < far 3000)에 두고 불투명 물체를 다 그린 뒤 그린다 → 가려진 픽셀은 early-z로 건너뜀
    const [skyNight, cloudsDay] = await loadTextures(['sky-night', 'clouds-day'], owned);
    checkActive();
    const skyTextures = { night: skyNight, clouds: cloudsDay };
    let lowSky = Q.value === "low";
    const sky = new THREE.Mesh(new THREE.SphereGeometry(2800, 64, 32), skyMaterial(Q.value, skyTextures));
    updateSky = (next) => {
      if (lowSky === (next === "low")) return;
      const previous = sky.material;
      sky.material = skyMaterial(next, skyTextures);
      previous.dispose();
      lowSky = next === "low";
    };
    sky.renderOrder = 1000;
    sky.frustumCulled = false;
    root.add(sky);

    water = createWater(REFLECTION_SCALE[Q.value]);
    water.mesh.position.y = WATER_Y;
    root.add(water.mesh);
    // 반사 카메라는 레이어 0만 (mrtNode 재질은 레이어 1, cabin.ts 주석 참고)
    water.reflection.reflector.getVirtualCamera(shared.camera!).layers.set(0);
    onProgress?.(0.3);
    checkActive();

    // 먼 산 (고리, 고정) + 가까운 기슭 (양옆 띠, 열차 따라 흐름)
    const ringR = 1700;
    // 높이 200m: 앞의 버드나무 위로 능선이 보인다. 한 바퀴에 정수 번 되풀이되게 맞추므로 실제로는 206m다
    const ringMat = await ridge(
      uv().x, positionWorld.y.sub(WATER_Y), 200, 2 * Math.PI * ringR, // 고리 uv.x는 이음매 없이 한 바퀴
      { owned, day: 'mirror-lake-far-hills-day', haze: 0.4 });
    const ring = new THREE.Mesh(new THREE.CylinderGeometry(ringR, ringR, 400, 160, 1, true), ringMat);
    ring.position.y = WATER_Y + 200 - 2;
    root.add(ring);
    checkActive();
    const shoreLen = 4000;
    const shoreU = positionWorld.z.add(U.offset).div(LOOP); // 주기 = 한 바퀴(LOOP m)
    // 밤 그림은 낮 그림의 윤곽으로 오려 두었다 (blender/convert_layers.py)
    const shoreMat = await ridge(shoreU, positionWorld.y.sub(WATER_Y), 28, LOOP,
      { owned, day: 'mirror-lake-near-shore-day', night: 'mirror-lake-near-shore-night', haze: 0.15 });
    [-1, 1].forEach((s) => {
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(shoreLen, 40), shoreMat);
      mesh.position.set(s * 260, WATER_Y + 20 - 1, 0);
      mesh.rotation.y = s * -Math.PI / 2;
      root.add(mesh);
    });
    checkActive();

    // 선로: 레일은 길게 고정, 침목은 간격만큼만 흘려 끝없이 이어지게
    const steel = receiveHeadlamp(toon({ albedo: rgb(0x8a8f9a), lamps: [], gloss: 0.6, shininess: 40, glossColor: rgb(0xdfe6ff), outdoor: true }));
    for (const x of [-0.72, 0.72]) {
      // Short faces keep near-plane clipping from drawing long rail slivers across the cabin.
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.12, 6000, 1, 1, 250), steel);
      rail.position.set(x, RAIL_TOP - 0.06, 0);
      track.add(rail);
    }
    const wood = receiveTrainShadow(toon({ albedo: rgb(0x3a2a20), lamps: [], outdoor: true }));
    const N = 2400, gap = 0.75; // 원근에서 침목 간격이 1px 아래로 줄어들 때까지 양쪽에 배치
    const sl = new THREE.InstancedMesh(new THREE.BoxGeometry(2.3, 0.08, 0.22), wood, N);
    const mtx = new THREE.Matrix4();
    for (let i = 0; i < N; i++) sl.setMatrixAt(i, mtx.makeTranslation(0, RAIL_TOP - 0.16, (i - N / 2) * gap));
    sl.frustumCulled = false;
    sleepers.add(sl);
    sleepers.userData.gap = gap;
    track.add(sleepers);
    track.add(farTrack(wood, 2.3, RAIL_TOP - 0.115));
    root.add(track);

    // 역 (정자·잔교·승강장)
    onProgress?.(0.6);
    checkActive();
    const gltf = await gltfLoader.loadAsync(stationUrl);
    station = gltf.scene;
    root.add(station);
    checkActive();
    const lamps = lampsOf(gltf.scene);
    const base = { lamps, local: true, outdoor: true };
    const glass = new THREE.MeshBasicNodeMaterial();
    glass.colorNode = outdoorFog(mix(U.zenith.mul(0.6).add(vec3(0.02, 0.03, 0.06)), rgb(0xffc27a).mul(1.3), U.lamp.mul(0.5)), 0.0012);
    const lantern = glow(0xffc77a, 5);
    lantern.colorNode = outdoorFog(rgb(0xffc77a).mul(U.lamp.mul(5).add(0.4)), 0.0012);
    const mats: Record<string, THREE.Material> = {
      deck: receiveTrainShadow(toon({ ...base, albedo: rgb(0x6b4630) })),
      iron: toon({ ...base, albedo: rgb(0xe8dcc0), gloss: 0.15 }),
      brass: toon({ ...base, albedo: rgb(0xc9a04e), gloss: 0.9, shininess: 28, glossColor: rgb(0xfff2cc) }),
      pile: toon({ ...base, albedo: rgb(0x2a2420) }),
      glass,
      lantern,
    };
    // 이어 붙는 지점(±LOOP/2) 근처에선 지평선 색으로 사라지게 (갑자기 생기거나 없어지지 않도록)
    for (const mt of Object.values(mats) as THREE.MeshBasicNodeMaterial[]) mt.colorNode = mix(mt.colorNode as THREE.Node<'vec3'>, U.horizon, fade);
    const unused = new Set(Object.values(mats));
    const replaced = new Set<THREE.Material>();
    gltf.scene.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      const material = o.material as THREE.Material;
      replaced.add(material);
      o.material = mats[material.name] ?? mats.iron;
      unused.delete(o.material);
    });
    for (const material of [...replaced, ...unused]) material.dispose();
    setQuality(quality);
    onProgress?.(1);
  }
}

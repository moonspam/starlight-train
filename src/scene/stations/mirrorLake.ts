import { railway, curveRailway } from './railway';
import { lakeCascade, viaduct } from './lakeCascade';
import { cascadeProgress, lakePass } from '../../systems/lakePass';
import bridgeUrl from './cloudViaduct.glb?url';
import { pierGallery } from './architecture';
import { chime } from './chimes';
import { nightLights } from './nightLights';
import { foreground } from './landmarks';
import { weathered, platformLamp, wetFloor, lampGlass } from './stationLight';
import { surfaces } from './surfaces';
import { fittings, shade } from './details';
// 거울호수역. 하늘 돔, 반사 수면, 물 위 선로, 유리 돔 정자, 원경 시차 레이어.
// 열차는 원점에 서 있고 세상이 -z로 흘러간다 (진행 방향 +z). 한 주기(LOOP m)에 정자가 한 번 지나간다.
import * as THREE from 'three/webgpu';
import { atan, float, vec2, smoothstep, time, positionLocal, cameraPosition, normalWorld, texture, mix, positionWorld, uniform, uv, vec3 } from 'three/tsl';
import type { Quality, StationScene } from '../../types';
import { U } from '../../shaders/env';
import { outdoorFog, skyMaterial } from '../../shaders/sky';
import { glow, rgb, sunAmount, toon } from '../../shaders/toon';
import { createWater } from '../../shaders/water';
import { LOOP, quality as Q, setQuality as setEnvQuality, shared } from '../env';
import { disposeTree, gltfLoader, lampsOf, releaseDraco, useDraco } from '../loader';
import { receiveTrainShadow } from '../trainLighting';
import { loadTextures, ridge } from './common';
import stationUrl from '../station.glb?url';

const WATER_Y = -1.14; // below the ballast and above the shortest station piling
const REFLECTION_SCALE: Record<Quality, number> = { low: 0.2, medium: 0.35, high: 0.5 };
const PASS_AT = 0.5; // 정자가 열차 옆을 지나는 progress

export function createMirrorLake(): StationScene {
  const root = new THREE.Group();
  const basin = new THREE.Group();
  let school: THREE.Mesh | undefined;
  const waterLevel = uniform(WATER_Y);
  let crossing: ReturnType<typeof viaduct> | undefined;
  let falls: ReturnType<typeof lakeCascade> | undefined;
  let sleepers: THREE.Group | undefined;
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
    basin.clear();
    school = undefined;
    crossing = falls = undefined;
    sleepers = undefined;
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
      const { drop, spray } = lakePass(off / LOOP);
      basin.position.y = -drop;
      waterLevel.value = WATER_Y - drop;
      const z = cascadeProgress * LOOP - off;
      if (crossing) {
        // Let the parapets slip under the surface before culling the distant spans.
        const sink = THREE.MathUtils.smoothstep(Math.abs(z), 440, 660);
        crossing.position.set(0, -sink * 1.2, z);
        crossing.visible = sink < 1;
        if (crossing.visible) crossing.setSpanDetail(z);
      }
      if (falls) {
        const sink = THREE.MathUtils.smoothstep(Math.abs(z), 360, 740);
        falls.group.position.set(-16, WATER_Y - 60 * sink, z);
        falls.group.visible = sink < 1;
        falls.spray.value = spray;
      }
      if (sleepers) sleepers.position.z = -(off % .75);
      // off = PASS_AT*LOOP 에서 z=0(열차 옆), 이후 뒤(-z)로 멀어진다. ±LOOP/2(안개 속)에서 이어 붙는다.
      if (station) {
        station.position.z = LOOP / 2 - ((off + LOOP / 2 - PASS_AT * LOOP + LOOP) % LOOP);
        if (school) school.rotation.y = Math.atan2(-school.position.x, -station.position.z - school.position.z);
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
    const [skyNight, cloudsDay, academy, deckMap, bronzeMap, islet, masonry, rock, moss, trees] = await loadTextures(['sky-night', 'clouds-day', 'lake-academy', 'station-deck', 'station-bronze', 'near-islet', 'cloud-sea-stone-viaduct', 'cloud-sea-rock-cliff', 'cloud-sea-rock-moss', 'mirror-lake-near-shore-day'], owned);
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
    root.add(basin);
    basin.add(water.mesh);
    falls = lakeCascade(rock, moss, trees);
    foreground(falls.group, islet, [[-38,23,23,-.15,.12],[-33,-14,-16,-.19,.35],[-55,-40,25,-.22,.24],[-36,12,10,-.2,-.16],[-45,-66,31,-.16,.6],[-57,-94,24,-.19,.31],[89,74,32,-.15,-.7],[95,54,17,-.13,-.42]]);
    basin.add(falls.group);
    const bridge = await gltfLoader.loadAsync(bridgeUrl);
    crossing = viaduct(bridge.scene, masonry, rock);
    // Alternating inspection bays, just beyond each selected pier lamp.
    const bays = fittings(crossing, owned, -.56, deckMap);
    for (let i = -4; i <= 4; i++) {
      const side = i % 2 ? -1 : 1;
      const z = 72 * i + 15;
      const outer = side * 4.06;
      bays.bar(bays.iron,side*3.32,-.17,z,1.64,.18,3.3);
      bays.bar(bays.oak,side*3.52,-.04,z,1.19,.08,3.2);
      bays.fence(outer,z-1.55,z+1.55);
      for (const end of [-1,1]) {
        const at = z + end*1.55;
        bays.bar(bays.iron,side*3,.52,at,.06,1.04,.06);
        for (const y of [.35,.65,.99]) bays.bar(y===.99 ? bays.oak : bays.iron,side*3.53,y,at,1.06,.05,.07);
        bays.rib(bays.iron,[new THREE.Vector3(side*2.72,-2.43,at),new THREE.Vector3(outer,-.76,at)],.075);
      }
    }
    bays.finish();
    curveRailway(crossing, 'mirrorLake');
    root.add(crossing);
    checkActive();
    // 반사 카메라는 레이어 0만 (투명 효과는 레이어 1, cabin.ts 주석 참고)
    water.reflection.reflector.getVirtualCamera(shared.camera!).layers.set(0);
    onProgress?.(0.3);
    checkActive();

    // 먼 산 (고리, 고정) + 가까운 기슭 (양옆 띠, 열차 따라 흐름)
    const ringR = 1700;
    // 높이 200m: 앞의 버드나무 위로 능선이 보인다. 한 바퀴에 정수 번 되풀이되게 맞추므로 실제로는 206m다
    const ringMat = await ridge(
      uv().x, positionWorld.y.sub(waterLevel), 200, 2 * Math.PI * ringR, // 고리 uv.x는 이음매 없이 한 바퀴
      { owned, day: 'mirror-lake-far-hills-day', haze: 0.4 });
    const ring = new THREE.Mesh(new THREE.CylinderGeometry(ringR, ringR, 400, 160, 1, true), ringMat);
    ring.position.y = WATER_Y + 200 - 2;
    basin.add(ring);
    checkActive();
    const shoreLen = 4000;
    const shoreU = positionWorld.z.add(U.offset).div(LOOP); // 주기 = 한 바퀴(LOOP m)
    // 밤 그림은 낮 그림의 윤곽으로 오려 두었다 (blender/convert_layers.py)
    const shoreMat = await ridge(shoreU, positionWorld.y.sub(waterLevel), 28, LOOP,
      { owned, day: 'mirror-lake-near-shore-day', night: 'mirror-lake-near-shore-night', haze: 0.15 });
    [-1, 1].forEach((s) => {
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(shoreLen, 40), shoreMat);
      mesh.position.set(s * 260, WATER_Y + 20 - 1, 0);
      mesh.rotation.y = s * -Math.PI / 2;
      basin.add(mesh);
    });
    checkActive();

    // A lower shoreline breaks up the straight reflection, leaving open water between coves.
    const inlet = shoreU.mul(Math.PI * 2);
    // Leave open water between headlands. Preserve tree height and let the
    // shoreline recede in depth instead of squeezing whole forests into strips.
    const reach = inlet.mul(9).sin().mul(.46).add(inlet.mul(17).sin().mul(.27)).add(.46);
    for (const side of [-1,1]) {
      const bay = reach.add(inlet.mul(5).add(side*1.7).sin().mul(.25));
      const retreat = smoothstep(.02,.71,bay).oneMinus().mul(16);
      const bankMat = await ridge(shoreU.add(.35), positionWorld.y.sub(waterLevel).add(retreat), 15, LOOP,
        { owned, day: 'mirror-lake-near-shore-day', night: 'mirror-lake-near-shore-night', haze: .075 });
      const phase = positionLocal.x.mul(side).add(U.offset).mul(2*Math.PI/LOOP);
      const bend = phase.mul(9).sin().mul(21).add(phase.mul(17).sin().mul(11))
        .add(phase.mul(5).add(side*1.7).sin().mul(19));
      bankMat.positionNode = positionLocal.add(vec3(0,0,bend));
      const bank = new THREE.Mesh(new THREE.PlaneGeometry(shoreLen, 28, 800, 1), bankMat);
      bank.position.set(side * 159, WATER_Y + 13, 0);
      bank.rotation.y = -side * Math.PI / 2;
      basin.add(bank);
    }
    checkActive();

    sleepers = railway(root, 'mirrorLake', deckMap, rock);

    // 역 (정자·잔교·승강장)
    onProgress?.(0.6);
    checkActive();
    const gltf = await gltfLoader.loadAsync(stationUrl);
    station = gltf.scene;
    basin.add(station);
    checkActive();
    const lamps = lampsOf(gltf.scene);
    const base = { lamps, local: true, outdoor: true, continuous: true };
    const face = surfaces();
    const patina = weathered(face.bronze(bronzeMap), positionLocal, -.3);
    const pier = texture(deckMap, positionLocal.zx.div(2)).rgb;
    const boards = mix(face.deck(deckMap), pier, smoothstep(3.34, 3.42, positionLocal.x)
      .mul(smoothstep(9.92, 10.02, positionLocal.x).oneMinus()));
    // 돔 기단 높이에서 빛이 통과하는 지점. 유리는 옅게, 테두리와 16개 골조는 진하게.
    const center = positionLocal.xz.sub(vec2(16, 0));
    const ray = U.sunDir.xz.mul(float(3.5).sub(positionLocal.y).div(U.sunDir.y.max(.075)));
    const hit = center.add(ray);
    const radius = hit.length();
    const rib = atan(hit.y, hit.x.add(.0001)).mul(8).sin().abs().mul(radius);
    const frame = smoothstep(.16, .58, rib).oneMinus().max(smoothstep(3.91, 4.12, radius));
    const cover = smoothstep(4.53, 4.77, radius).oneMinus().mul(frame.mul(.42).add(.19))
      .mul(sunAmount()).mul(smoothstep(.01, .14, U.sunDir.y));
    // 가장 가까운 둘레 등까지의 거리. 중앙 통로를 따라 잔교에도 금빛이 닿는다.
    const angle = atan(center.y, center.x.add(.0001)).mul(4).cos();
    const radial = center.length().sub(5.6);
    const pool = radial.mul(radial).add(angle.oneMinus().mul(3.92)).add(.55).reciprocal();
    const gleam = rgb(0xffad58).mul(pool).mul(platformLamp().pow(2)).mul(.56);
    const glass = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
    const view = cameraPosition.sub(positionWorld).normalize();
    const fresnel = normalWorld.dot(view).abs().oneMinus().pow(3);
    const reflection = view.negate().reflect(normalWorld);
    const skyTint = mix(U.horizon, U.zenith, reflection.y.clamp(0, 1));
    const veil = texture(cloudsDay, reflection.xz.mul(.43).add(.5));
    glass.colorNode = outdoorFog(mix(skyTint.mul(.58), U.horizon, veil.a.mul(.6).add(fresnel.mul(.4)))
      .add(rgb(0xffb773).mul(platformLamp().mul(.16))), .0012);
    glass.opacityNode = fresnel.mul(.43).add(.44);
    const lantern = glow(0xffc77a, 5);
    lantern.colorNode = outdoorFog(lampGlass(rgb(0xffc77a)), 0.0012);
    const mats: Record<string, THREE.Material> = {
      deck: receiveTrainShadow(toon({ ...base, albedo: weathered(boards, positionLocal, -.44).mul(.81), gloss: .09, shininess: 42 })),
      iron: toon({ ...base, albedo: patina.mul(.88), gloss: .28, shininess: 54 }),
      brass: toon({ ...base, albedo: mix(rgb(0x99713c), patina, .21), gloss: .72, shininess: 28, glossColor: rgb(0xfff2cc) }),
      pile: toon({ ...base, albedo: rgb(0x2a2420) }),
      glass,
      lantern,
    };
    const floor = mats.deck as THREE.MeshBasicNodeMaterial;
    floor.colorNode = wetFloor((floor.colorNode as THREE.Node<'vec3'>).mul(cover.oneMinus()).add(gleam.mul(boards).mul(2.5)), boards);
    const brass = mats.brass as THREE.MeshBasicNodeMaterial;
    brass.colorNode = (brass.colorNode as THREE.Node<'vec3'>).add(gleam.mul(.18));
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
    // 정자 맞은편, 첫 숲보다 앞에 놓아 수면 반사에도 같은 실루엣이 보인다.
    academy.wrapS = academy.wrapT = THREE.ClampToEdgeWrapping;
    const island = new THREE.MeshBasicNodeMaterial({ alphaTest: .45 });
    const stone = texture(academy);
    const amber = smoothstep(.3, .75, stone.r).mul(smoothstep(.19, .5, stone.r.sub(stone.b)))
      .mul(smoothstep(.08, .29, stone.r.sub(stone.g)));
    const light = mix(vec3(.095, .15, .31), vec3(1, 1, 1), U.day);
    const sunset = mix(light, vec3(1.12, .57, .36), U.dusk.mul(.68));
    const glowStrength = U.day.oneMinus().mul(3.5).add(U.dusk.mul(1.4));
    const litStone = stone.rgb.mul(sunset).add(rgb(0xff8726).mul(amber).mul(glowStrength));
    // 절벽 아래 안개만 천천히 흘린다. 맑은 낮에는 창과 첨탑을 선명하게 유지한다.
    const drift = uv().x.mul(16).add(time.mul(.17)).sin().mul(.026);
    const mist = smoothstep(0, .19, uv().y.add(drift)).oneMinus().mul(U.fog.mul(.35).add(.34));
    island.colorNode = mix(outdoorFog(mix(litStone, U.horizon, mist)), U.horizon, fade);
    island.positionNode = positionLocal.sub(vec3(0, fade.mul(53), 0));
    island.opacityNode = stone.a;
    school = new THREE.Mesh(new THREE.PlaneGeometry(82, 82 * 962 / 1536), island);
    school.position.set(-96, WATER_Y + 41 * 962 / 1536 - .28, 28);
    school.rotation.y = Math.PI / 2;
    station.add(school);
    nightLights(station, 'lake', 0);
    foreground(station, islet, [[-32, -15, 13, WATER_Y - .09, -.27]]);

    const trim = fittings(station, owned, -.3);
    for (const side of [-1, 1]) {
      trim.bar(trim.iron, 6.7, -.055, side * 1.02, 6.55, .085, .105);
      for (let i = 0; i < 9; i++) {
        const x = 3.6 + i * 6.3 / 8;
        trim.contact(x, side * 1.02, .34, .16);
        trim.bar(trim.iron, x, .055, side * 1.05, .105, .21, .105);
        trim.bar(trim.gold, x, .17, side * 1.05, .114, .025, .114);
      }
    }
    trim.bar(trim.iron, 5.1, 1.29, 1.05, .082, 2.52, .082);
    trim.bar(trim.gold, 5.1, 2.56, 1.05, .13, .065, .13);
    trim.bar(trim.iron, 5.1, 2.44, 1.32, .066, .065, .61);
    chime(station, 'mirrorLake', 5.1, 2.12, 1.54);
    pierGallery(trim);
    trim.finish(color => color.add(gleam.mul(.15)));
    const canopy = shade(10, 10, .48);
    canopy.position.set(16, -.17, 0);
    station.add(canopy);
    setQuality(quality);
    onProgress?.(1);
  }
}

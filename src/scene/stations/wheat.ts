import { railway, railOffset, curveRailway } from './railway';
import { agedBoards, clayRoof, plankMaps, tileMaps, type MaterialMaps } from './weatheredMaterials';
import { wheatShelter } from './architecture';
import { chime } from './chimes';
import { foothills, foreground, landmark } from './landmarks';
import { shelterLight, weathered, platformLamp, wetFloor, lampGlass } from './stationLight';
import { surfaces } from './surfaces';
import { fittings, shade } from './details';
import { standDensity, tuft } from './foliage';
import * as THREE from 'three/webgpu';
import { attribute, cameraWorldMatrix, float, normalWorld, mix, positionGeometry, positionWorld, sin, smoothstep, step, texture, time, uniform, uv, positionLocal, mx_noise_float, vec2, vec3, vec4 } from 'three/tsl';
import type { Quality, StationScene } from '../../types';
import { U } from '../../shaders/env';
import { outdoorFog, skyMaterial } from '../../shaders/sky';
import { rgb, toon } from '../../shaders/toon';
import { LOOP, quality, setQuality as setEnvQuality } from '../env';
import { disposeTree, gltfLoader, lampsOf, releaseDraco, useDraco } from '../loader';
import { invalidateTrainShadow, receiveTrainShadow } from '../trainLighting';
import { hillRing, loadTextures, nearBands } from './common';
import stationUrl from './wheatStation.glb?url';
import { FONT, fontReady } from '../../font';

const GROUND = -1.09;
const TILE = 48; // 밀이 되풀이되는 길이 (m)
const GROUND_TILE = 12; // 바닥 그림 한 장의 폭 (m). LOOP을 나눠떨어지게
const MOUNDS = [1, 2, 3, 4].map(i => `wheat-mound-${i}`);
const TALL = [1.2, 1.15, 1.35, 1.35]; // 카드마다 높이 (m). 포기마다 0.8~1.2배
const WHEAT: Record<Quality, number> = { low: 1200, medium: 2000, high: 2800 }; // 8의 배수: 카드 네 장이 양쪽에 같은 수로 선다
const HAZE = .00022; // 먼 밭과 가까운 띠, 풍차의 안개: 기본값이면 지평선에서 하늘색이 되어 덜 바랜 구릉 앞에 선으로 남는다
const MILL_TALL = 15;
const EAR_TINT = vec3(1, .92, .74); // 이삭 그림이 바닥보다 희어서 황금빛으로 누른다
// 간판·시각표에 쓰는 글자 (캔버스에 그리기 전에 서체를 받아 둔다)
const SIGN_GLYPHS = '밀밭역거울호수서리숲구름바다벚꽃정원별빛열차시각표WHEATFIELD0123456789:';

function createSignTexture(owned: Set<THREE.Texture>): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 160;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#3a2417';
  ctx.fillRect(0, 0, 512, 160);
  ctx.fillStyle = '#22150e';
  ctx.fillRect(10, 10, 492, 140);
  ctx.fillStyle = '#eedac3';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `700 54px ${FONT}`;
  ctx.fillText('밀  밭', 256, 62);
  ctx.font = `600 20px ${FONT}`;
  ctx.fillStyle = '#cbb297';
  ctx.fillText('W H E A T   F I E L D', 256, 114);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  owned.add(tex);
  return tex;
}

function createPosterTexture(owned: Set<THREE.Texture>): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 384;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#f3ecda';
  ctx.fillRect(0, 0, 256, 384);
  ctx.fillStyle = '#5c4836';
  ctx.textAlign = 'center';
  ctx.font = `700 22px ${FONT}`;
  ctx.fillText('별빛 열차 시각표', 128, 42);
  ctx.strokeStyle = '#b8a692';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(28, 58);
  ctx.lineTo(228, 58);
  ctx.stroke();
  ctx.font = `14px ${FONT}`;
  ctx.textAlign = 'left';
  ctx.fillStyle = '#7a6552';
  const rows = ['밀밭역      14:00', '거울호수역   14:07', '서리숲역    14:14', '구름바다역   14:21', '벚꽃정원역    14:28'];
  rows.forEach((r, idx) => {
    ctx.fillText(r, 38, 98 + idx * 36);
  });
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  owned.add(tex);
  return tex;
}

export function createWheat(): StationScene {
  const root = new THREE.Group();
  const stop = new THREE.Group();
  const owned = new Set<THREE.Texture>();
  let sleepers: THREE.Group | undefined;
  const cropTiles = new THREE.Group();
  const stopZ = uniform(0);
  const canopyCasters: THREE.Mesh[] = [];
  let shadowCanopyZ = Infinity;
  let sky: THREE.Mesh<THREE.SphereGeometry, THREE.MeshBasicNodeMaterial> | undefined;
  let skyTextures = {};
  let tier: Quality = 'high';
  let started = false, disposed = false;
  const light = mix(vec3(0.055, 0.075, 0.14), vec3(1, 0.95, 0.82), U.day)
    .mul(mix(vec3(1), vec3(1.3, 0.66, 0.48), U.dusk)).mul(U.rain.mul(-0.48).add(1));

  function setQuality(q: Quality) {
    setEnvQuality(q);
    const next = quality.value;
    if (sky && (next === 'low') !== (tier === 'low')) {
      sky.material.dispose();
      sky.material = skyMaterial(next, skyTextures);
    }
    tier = next;
    for (const mound of cropTiles.children) (mound as THREE.InstancedMesh).count = WHEAT[next] / MOUNDS.length * 3;
  }

  function cleanup() {
    if (Number.isFinite(shadowCanopyZ)) invalidateTrainShadow();
    root.traverse(o => { if (o instanceof THREE.InstancedMesh) o.dispose(); });
    disposeTree(root);
    root.clear();
    stop.clear();
    owned.forEach(t => t.dispose());
    owned.clear();
  }

  function build(
    stationModel: THREE.Object3D,
    cards: THREE.Texture[],
    ridge: THREE.Texture,
    night: THREE.Texture,
    clouds: THREE.Texture,
    planks: MaterialMaps,
    tiles: MaterialMaps,
    oakMap: THREE.Texture,
    turf: THREE.Texture,
    mill: THREE.Texture,
  ) {
    skyTextures = { night, clouds };
    sky = new THREE.Mesh(new THREE.SphereGeometry(2800, 64, 32), skyMaterial(tier, skyTextures));
    sky.renderOrder = 1000;
    root.add(sky, stop);
    ridge.wrapT = THREE.ClampToEdgeWrapping;
    const z = positionWorld.z.add(U.offset);
    // 두 크기의 밭 결을 겹쳐 지평선까지 이어 준다. LOOP 경계에서 두 무늬 모두 정수 번 반복된다.
    const fieldUV = vec2(positionWorld.x, z).div(GROUND_TILE);
    const grain = texture(turf, fieldUV).rgb;
    const swath = texture(turf, fieldUV.yx.mul(.125)).r;
    // 넓은 색 변화도 운행 한 바퀴마다 이어진다.
    const phase = z.mul(2 * Math.PI * 24 / LOOP);
    const variation = mx_noise_float(vec3(fieldUV.x.mul(.45), sin(phase), sin(phase.add(Math.PI / 2))));
    const gold = mix(vec3(.53, .30, .12), grain.mul(vec3(1.08, 1.21, 1.33)), .54)
      .mul(swath.mul(.29).add(.88)).mul(variation.mul(.47).add(1));
    const earth = new THREE.MeshBasicNodeMaterial();
    // 선로 가장자리의 흙에서 먼 이삭까지 한 지면으로 이어 준다.
    const verge = smoothstep(1.66, 3.65, positionWorld.x.sub(railOffset(positionWorld.z,'wheat')).abs().add(variation.mul(.48)));
    const soil = mix(rgb(0x453421), rgb(0x967748), grain.r);
    earth.colorNode = outdoorFog(mix(soil, gold, verge).mul(light), HAZE);
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(4600, 4600), receiveTrainShadow(earth));
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = GROUND;
    root.add(ground);
    const size = attribute('size', 'float');
    const coverage = standDensity(TILE, 27);
    const tuftStyle = attribute('tuftVariation','vec2');
    const windPhase = positionLocal.z.mul(2*Math.PI*2/TILE).add(positionLocal.x.mul(.32)).add(time);
    const sway = sin(windPhase.add(tuftStyle.x.mul(.78))).mul(uv().y.pow(2))
      .mul(U.wind.mul(.016).add(.038));
    const stems = positionLocal.add(vec3(sway, 0, sway.mul(.35)))
      .sub(vec3(0, coverage.oneMinus().pow(3).mul(1.65), 0));
    // 밀 타일은 승강장과 따로 흐른다 → 승강장 자리에 든 밀은 그리지 않는다 (바닥을 뚫고 나왔다)
    const pad = new THREE.Box3().setFromObject(stationModel).expandByScalar(0.4);
    const along = positionWorld.z.sub(stopZ);
    const onPlatform = step(pad.min.x, positionWorld.x).mul(step(positionWorld.x, pad.max.x))
      .mul(step(pad.min.z, along)).mul(step(along, pad.max.z));
    const perCard = WHEAT.high / cards.length * 3;
    const sheets = cards.map((card, i) => {
      card.wrapS = card.wrapT = THREE.ClampToEdgeWrapping;
      const { width, height } = card.image as { width: number; height: number };
      // Vary the crop without sampling beyond the transparent card edges.
      const crop = uv().x.sub(.5).mul(size.sign()).mul(tuftStyle.x.mul(.16).add(.84));
      const ear = texture(card, vec2(crop.add(.5),uv().y));
      const straw = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide, alphaTest: .4 });
      straw.positionNode = stems;
      // 밑동은 좁히고 양옆은 이삭 결에 따라 불규칙하게 잘라 직선 단면을 없앤다.
      const strand = sin(uv().x.mul(184).add(uv().y.mul(4))).mul(.04);
      const outline = uv().x.sub(.5).abs().add(strand).add(uv().y.oneMinus().mul(.1));
      const edge = smoothstep(.37, .53, outline).oneMinus();
      straw.opacityNode = ear.a.mul(onPlatform.oneMinus()).mul(edge);
      // 색만 조금 흐리게 읽는다: 또렷하면 달릴 때 이삭 무늬가 번쩍인다 (윤곽은 그대로)
      const exposure = uv().y.mul(.88).add(.19).mul(size.abs().mul(.32).add(.68));
      // 높이가 줄기 전에 먼 밭과 같은 색이 되도록 먼저 섞는다.
      const detail = smoothstep(.25, 1, coverage.toVarying());
      // Shared wind fronts roll through the heads while stems stay in shade.
      const gust = sin(along.mul(.21).add(positionWorld.x.mul(.48)).sub(time.mul(U.wind.mul(.08).add(.54))));
      const tipLight = smoothstep(.52,.98,uv().y).mul(gust.mul(.5).add(.5)).mul(U.day).mul(U.rain.oneMinus());
      const ears = ear.bias(float(.35)).rgb.mul(EAR_TINT).mul(exposure)
        .mul(mix(vec3(.88,.82,.74),vec3(1.09,1.07,1.01),tuftStyle.y))
        .mul(mix(vec3(.93,.89,.83),vec3(1.19,1.12,.98),tipLight));
      const crest = sin(along.mul(.35).sub(time.mul(1.3)).add(positionWorld.x.abs().mul(.55)));
      const shimmer = smoothstep(.68, 1, crest).mul(uv().y.pow(5)).mul(U.approach);
      straw.colorNode = outdoorFog(mix(gold, ears, detail).mul(light).add(ears.mul(shimmer.mul(.68))), HAZE);
      const sheet = tuft(TALL[i] * width / height, TALL[i]);
      sheet.setAttribute('tuftVariation',new THREE.InstancedBufferAttribute(new Float32Array(perCard*2),2));
      sheet.setAttribute('size', new THREE.InstancedBufferAttribute(new Float32Array(perCard), 1));
      const mesh = new THREE.InstancedMesh(sheet, straw, perCard);
      cropTiles.add(mesh);
      return mesh;
    });
    let seed = 17;
    const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
    const spot = new THREE.Matrix4();
    const COLS = 25, ROWS = WHEAT.high / 2 / COLS; // 한쪽을 칸으로 나눠 칸마다 한 포기: 그냥 흩뿌리면 듬성듬성 뭉친다
    for (let i = 0; i < WHEAT.high; i++) {
      const cell = (i >> 1) * 389 % (COLS * ROWS); // 낮은 품질에서 앞에서부터 잘라 써도 고르게 남게 섞는다
      const reach = 25 * ((cell % COLS + random()) / COLS) ** 1.31;
      const x = (i % 2 ? 1 : -1) * (2.26 + reach);
      const z = (Math.floor(cell / COLS) + random()) / ROWS * TILE;
      // 선로 가까이는 낮게: 밖에서 열차의 아랫부분을 가리지 않는다
      const grown = (.8 + .4 * random()) * THREE.MathUtils.lerp(.43, 1, Math.min(reach / 2.6, 1)) * (i & 8 ? -1 : 1);
      // 홀짝은 좌우를 가르므로 카드는 그 윗자리로 고른다: 8포기마다 네 장이 양쪽에 한 번씩 선다
      const spread = random(), hue = random();
      const breadth = Math.abs(grown) * (.98 + .28*spread);
      const scale = new THREE.Vector3(breadth, Math.abs(grown), breadth);
      const mesh = sheets[((i >> 1) + (i >> 3) + (i & 1)*2) % sheets.length];
      const slot = (i >> 3) * 2 + (i & 1);
      for (let tile = 0; tile < 3; tile++) {
        mesh.setMatrixAt(slot * 3 + tile, spot.makeRotationY(i * 2.4).scale(scale).setPosition(x, GROUND - .065, z + (tile - 1) * TILE));
        mesh.geometry.attributes.tuftVariation.setXY(slot * 3 + tile,spread,hue);
        mesh.geometry.attributes.size.setX(slot * 3 + tile, grown);
      }
    }
    root.add(cropTiles);
    setQuality(tier);

    // 풍차 한 채: 승강장과 함께 지나간다. 세로로 선 채 보는 쪽만 향한다
    const { width: millW, height: millH } = mill.image as { width: number; height: number };
    mill.wrapS = mill.wrapT = THREE.ClampToEdgeWrapping;
    const tower = texture(mill, uv());
    const millMat = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide, alphaTest: .4 });
    const sideways = cameraWorldMatrix.mul(vec4(1, 0, 0, 0)).xyz;
    millMat.positionNode = sideways.mul(positionGeometry.x).add(vec3(0, positionGeometry.y, 0));
    millMat.colorNode = outdoorFog(tower.rgb.mul(light), HAZE);
    millMat.opacityNode = tower.a;
    const windmill = new THREE.Mesh(new THREE.PlaneGeometry(MILL_TALL * millW / millH, MILL_TALL).translate(0, MILL_TALL / 2, 0), millMat);
    windmill.position.set(-64, GROUND, 36);
    windmill.frustumCulled = false; // 셰이더에서 펼치니 원래 경계와 다르다
    stop.add(windmill);

    // 먼 구릉: 그림의 맨 아랫줄(빈틈없이 불투명)이 밀밭에 닿는다. 가까운 띠(260m, 앞뒤 2km)를 가리지 않게 멀리 둔다
    root.add(hillRing(ridge, { radius: 1700, groundY: GROUND, light, haze: .08, fog: .00009 }));

    // 조명 목록 추출 및 재질 맵 구성
    const lamps = lampsOf(stationModel, 'L_wheat_');
    const signTex = createSignTexture(owned);
    const posterTex = createPosterTexture(owned);

    const stationMats = new Map<string, THREE.Material>();

    // 원본 나뭇결에 이미 짙은 적갈색이 들어 있어 목재색은 선형 공간에서 섞는다.
    const outside = { outdoor: true, continuous: true, lamps, lampsZ: stopZ };
    const face = surfaces();
    const sunlight = shelterLight(positionLocal, U.sunDir, {
      x: -4.8, z: -5.95, y: 2.75, width: 6, length: 12.9,
      posts: [-11.5, -6, -.5].flatMap(z => [[-3.2, z], [-6.4, z]] as const),
    });
    const spill = lamps.reduce<THREE.Node<'float'>>((light, lamp) => {
      const d = positionLocal.sub(vec3(lamp.pos.x, lamp.pos.y, lamp.pos.z)).length();
      return light.add(smoothstep(.2, 4.6, d).oneMinus().pow(2));
    }, float(0));
    const warm = rgb(0xffad58).mul(spill).mul(platformLamp().pow(2));
    const trim = face.oak(oakMap);
    const frame = trim.mul(.72);
    const deck = agedBoards(planks, positionLocal, -16.5, .5);
    const top = smoothstep(.91, .99, normalWorld.y).mul(smoothstep(.03, .09, positionLocal.y.add(.36).abs()).oneMinus());
    const oakGrain = mix(trim, deck.albedo, top);
    const upright = weathered(trim, positionLocal, -.47).mul(face.foot(-.36).mul(.55).add(.45));
    const wood = mix(upright, deck.albedo.mul(1.25), top);
    stationMats.set('wood', receiveTrainShadow(toon({
      ...outside, albedo: wood, gloss: .18, shininess: 38,
      surfaceNormal: mix(normalWorld, deck.normal, top).normalize(),
      roughness: mix(.8, deck.roughness, top), ao: mix(1, deck.ao, top),
    })));
    stationMats.set('dark_wood', toon({ ...outside, albedo: wood.mul(.38) }));
    stationMats.set('trim', toon({ ...outside, albedo: frame }));
    const roof = clayRoof(tiles, positionLocal);
    stationMats.set('roof', toon({ ...outside, albedo: roof.albedo, surfaceNormal: roof.normal,
      roughness: roof.roughness, ao: roof.ao, gloss: .24, shininess: 36 }));
    stationMats.set('iron', toon({ ...outside, albedo: rgb(0x28262a) }));
    stationMats.set('metal', toon({ ...outside, albedo: rgb(0x8e8a84) }));

    for (const name of ['wood', 'trim', 'dark_wood']) {
      const mat = stationMats.get(name) as THREE.MeshBasicNodeMaterial;
      const lit = (mat.colorNode as THREE.Node<'vec3'>).mul(sunlight).add(warm.mul(oakGrain).mul(.44));
      mat.colorNode = name === 'wood' ? wetFloor(lit, oakGrain) : lit;
    }

    const lampMat = new THREE.MeshBasicNodeMaterial();
    const lanternLight = rgb(0xffcf78);
    lampMat.colorNode = outdoorFog(lampGlass(lanternLight), 0.001);
    stationMats.set('lamp', lampMat);

    // 역명판 및 시각표 게시판 전용 로컬 좌표계 UV 매핑
    const signUv = vec2(
      positionLocal.x.sub(-4.8 - 0.88).div(1.76),
      positionLocal.y.sub(2.07 - 0.24).div(0.48)
    );
    const sign = toon({ albedo: texture(signTex, signUv).rgb, outdoor: true, lamps, lampsZ: stopZ });
    // The exported paper and board fronts are coplanar with their frames.
    sign.positionNode = positionLocal.add(vec3(0, 0, .008));
    stationMats.set('sign', sign);

    const posterUv = vec2(
      positionLocal.x.sub(-2.9 - 0.625).div(1.25),
      positionLocal.y.sub(0.99 - 0.34).div(0.68)
    );
    const poster = toon({ albedo: texture(posterTex, posterUv).rgb, outdoor: true, lamps, lampsZ: stopZ });
    poster.positionNode = positionLocal.add(vec3(0, 0, .008));
    stationMats.set('poster', poster);

    stationModel.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        const orig = o.material as THREE.Material;
        const custom = stationMats.get(orig.name);
        if (custom) o.material = custom;
        if (orig.name === 'roof') canopyCasters.push(o);
        orig.dispose();
      }
    });
    stop.add(stationModel);
    const furniture = fittings(stop, owned, -.36, oakMap);
    furniture.sign('밀밭', '#674127', 'wheat', -6.4, 1.65, -2.72, 1.62, 2.32);
    furniture.seat(-5.85, 5.38);
    furniture.fence(-6.93, 6.22, 7.34);
    for (const x of [-3.2, -6.4]) for (const z of [-11.5, -6, -.5]) {
      furniture.contact(x, z, .71, .71);
      for (const y of [.34, 2.25]) {
        furniture.bar(furniture.iron, x, y, z, .259, .14, .259);
        furniture.bar(furniture.gold, x, y + .07, z, .265, .023, .265);
      }
    }
    chime(stop, 'wheat', -3.2, 2.28, -1.44);
    furniture.trunk(-4.42, 1.69);
    wheatShelter(furniture);
    furniture.finish(color => color.mul(sunlight).add(warm.mul(.13)));
    const shelter = shade(5.2, 16, .56);
    shelter.position.set(-4.57, -.348, -6);
    stop.add(shelter);

    curveRailway(cropTiles, 'wheat');
    sleepers = railway(root, 'wheat', oakMap, turf);
  }

  return {
    root, setQuality,
    async load(q, onProgress) {
      if (started || disposed) throw new Error('Wheat station unavailable');
      started = true;
      setQuality(q);
      useDraco();
      try {
        const fonts = fontReady(SIGN_GLYPHS);
        const results = await Promise.allSettled([
          gltfLoader.loadAsync(stationUrl),
          loadTextures([...MOUNDS, 'wheat-far-hills-day', 'sky-night', 'clouds-day', 'station-oak', 'wheat-ground', 'wheat-windmill', 'route-castle', 'near-cypress', ...plankMaps, ...tileMaps], owned),
        ] as const);
        await fonts;
        if (disposed) throw new DOMException('Station disposed during load', 'AbortError');
        if (results[0].status === 'rejected') throw results[0].reason;
        const stationGlb = results[0].value;
        if (results[1].status === 'rejected') throw results[1].reason;
        const maps = results[1].value;
        build(stationGlb.scene, maps.slice(0, 4), maps[4], maps[5], maps[6],
          [maps[12], maps[13], maps[14]], [maps[15], maps[16], maps[17]], maps[7], maps[8], maps[9]);
        foothills(stop, maps[8], light, -65, GROUND, 158, 58, 2.55);
        landmark(stop, maps[10], -73, 108, GROUND - .37, 'castle');
        foreground(stop, maps[11], [[-34, -214, 12, GROUND - .42, -.23], [-43, -165, -9, GROUND - .58, .26]]);
        await nearBands(root, 'wheat-near-field-day', GROUND, 10, { owned, light, vanish: true, fog: HAZE, distance: 83 });
        await nearBands(root, 'wheat-near-field-day', GROUND, 32, { owned, light, vanish: true, fog: HAZE });
        if (disposed) throw new DOMException('Station disposed during load', 'AbortError');
        onProgress?.(1);
      } catch (error) { disposed = true; cleanup(); throw error; }
      finally { releaseDraco(); }
    },
    update(state) {
      cropTiles.position.z = -(state.progress * LOOP % TILE);
      stopZ.value = stop.position.z = (0.5 - state.progress) * LOOP;
      // 승강장 차양이 그림자 카메라 근처를 지날 때만 다시 굽는다.
      const canopyZ = Math.abs(stopZ.value - 4.5) < 38 ? stopZ.value : Infinity;
      const active = Number.isFinite(canopyZ);
      if (active !== Number.isFinite(shadowCanopyZ) || Math.abs(canopyZ - shadowCanopyZ) > 0.024) {
        for (const mesh of canopyCasters) mesh.castShadow = active;
        shadowCanopyZ = canopyZ;
        invalidateTrainShadow();
      }
      if (sleepers) sleepers.position.z = -(state.progress * LOOP % 0.75);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      cleanup();
    },
  };
}

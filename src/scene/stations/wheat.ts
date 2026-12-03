import * as THREE from 'three/webgpu';
import { attribute, cameraWorldMatrix, float, mix, positionGeometry, positionWorld, sin, step, texture, time, uniform, uv, positionLocal, mx_noise_float, vec2, vec3, vec4 } from 'three/tsl';
import type { Quality, StationScene } from '../../types';
import { U } from '../../shaders/env';
import { outdoorFog, skyMaterial } from '../../shaders/sky';
import { noInk, rgb, toon } from '../../shaders/toon';
import { LOOP, quality, setQuality as setEnvQuality } from '../env';
import { disposeTree, gltfLoader, lampsOf, loadTexture, releaseDraco, texUrl, useDraco } from '../loader';
import { invalidateTrainShadow, receiveHeadlamp, receiveTrainShadow } from '../trainLighting';
import { boxes, farTrack, hillRing, nearBands } from './common';
import stationUrl from './wheatStation.glb?url';
import { FONT, fontReady } from '../../font';

const GROUND = -1.09;
const TILE = 48; // 밀이 되풀이되는 길이 (m)
const GROUND_TILE = 12; // 바닥 그림 한 장의 폭 (m). LOOP을 나눠떨어지게
const MOUNDS = [1, 2, 3, 4].map(i => `wheat-mound-${i}`); // 낮은 것 둘, 높은 것 둘 (4에는 양귀비)
const CROP = -.68; // 밀 이랑 윗면: 먼 밭은 이 면이 그린다. 포기의 좁은 밑동은 이 아래에 묻힌다
const TALL = [1.2, 1.15, 1.35, 1.35]; // 카드마다 높이 (m). 포기마다 0.8~1.2배
const WHEAT: Record<Quality, number> = { low: 1200, medium: 2000, high: 2800 }; // 8의 배수: 카드 네 장이 양쪽에 같은 수로 선다
const HAZE = .00022; // 먼 밭과 가까운 띠, 풍차의 안개: 기본값이면 지평선에서 하늘색이 되어 덜 바랜 구릉 앞에 선으로 남는다
const MILL_TALL = 15;
const EAR_TINT = vec3(1, .92, .74); // 이삭 그림이 바닥보다 희어서 황금빛으로 누른다
// 간판·시각표에 쓰는 글자 (캔버스에 그리기 전에 서체를 받아 둔다)
const SIGN_GLYPHS = '밀밭역거울호수서리숲구름바다꽃정원별빛열차시각표WHEATFIELD0123456789:';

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
  const rows = ['밀밭역      14:00', '거울호수역   14:07', '서리숲역    14:14', '구름바다역   14:21', '꽃정원역    14:28'];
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
  let sleepers: THREE.InstancedMesh | undefined;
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
    sleepers?.dispose();
    for (const mound of cropTiles.children) (mound as THREE.InstancedMesh).dispose();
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
    woodPanel: THREE.Texture,
    woodTrim: THREE.Texture,
    turf: THREE.Texture,
    mill: THREE.Texture,
  ) {
    skyTextures = { night, clouds };
    sky = new THREE.Mesh(new THREE.SphereGeometry(2800, 64, 32), skyMaterial(tier, skyTextures));
    sky.renderOrder = 1000;
    root.add(sky, stop);
    ridge.wrapT = THREE.ClampToEdgeWrapping;
    const z = positionWorld.z.add(U.offset);
    const wave = sin(positionWorld.x.mul(0.83).add(z.mul(0.26)).add(U.drift.mul(0.16)).add(time));
    const swath = mx_noise_float(vec3(positionWorld.x.mul(.13), z.mul(.08), 3)).mul(.7).add(.5);
    const gold = mix(rgb(0xb98a40), rgb(0xf2d088), swath);
    const earth = new THREE.MeshBasicNodeMaterial();
    earth.colorNode = outdoorFog(gold.mul(light).mul(wave.mul(.035).add(.95)), HAZE);
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(4600, 4600), receiveTrainShadow(earth));
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = GROUND;
    root.add(ground);
    // A continuous crop layer carries the distant field where individual ears become subpixel.
    const canopyGeometry = new THREE.PlaneGeometry(400, 4000).rotateX(-Math.PI / 2);
    const canopy = new THREE.MeshBasicNodeMaterial();
    const paintedCrop = texture(turf, vec2(positionWorld.x, z).div(GROUND_TILE));
    canopy.colorNode = outdoorFog(mix(gold, paintedCrop.rgb, .28).mul(light).mul(wave.mul(.10).add(.94)), HAZE);
    for (const side of [-1, 1]) {
      const tops = new THREE.Mesh(canopyGeometry, canopy);
      tops.position.set(side * 202.3, CROP, 0);
      root.add(tops);
    }
    // 밀 카드는 한 장이 늘 보는 쪽을 향한다 (flowerGarden.ts의 꽃 포기와 같은 방식).
    // 크기는 포기마다 size에 둔다. 음수면 그림을 좌우로 뒤집는다 (네 장으로 여덟 가지 모양)
    const sideways = cameraWorldMatrix.mul(vec4(1, 0, 0, 0)).xyz;
    const upward = cameraWorldMatrix.mul(vec4(0, 1, 0, 0)).xyz;
    const size = attribute('size', 'float');
    const base = positionLocal.sub(positionGeometry);
    const sway = sin(base.z.mul(.24).add(time)).mul(uv().y).mul(U.wind.mul(.04).add(.075));
    const facing = base.add(sideways.mul(positionGeometry.x).add(upward.mul(positionGeometry.y)).mul(size.abs())).add(sideways.mul(sway));
    // 밀 타일은 승강장과 따로 흐른다 → 승강장 자리에 든 밀은 그리지 않는다 (바닥을 뚫고 나왔다)
    const pad = new THREE.Box3().setFromObject(stationModel).expandByScalar(0.4);
    const along = positionWorld.z.sub(stopZ);
    const onPlatform = step(pad.min.x, positionWorld.x).mul(step(positionWorld.x, pad.max.x))
      .mul(step(pad.min.z, along)).mul(step(along, pad.max.z));
    const perCard = WHEAT.high / cards.length * 3;
    const sheets = cards.map((card, i) => {
      card.wrapS = card.wrapT = THREE.ClampToEdgeWrapping;
      const { width, height } = card.image as { width: number; height: number };
      const ear = texture(card, vec2(uv().x.sub(.5).mul(size.sign()).add(.5), uv().y));
      const straw = noInk(new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide, alphaTest: .4 }));
      straw.positionNode = facing;
      straw.opacityNode = ear.a.mul(onPlatform.oneMinus());
      // 색만 조금 흐리게 읽는다: 또렷하면 달릴 때 이삭 무늬가 번쩍인다 (윤곽은 그대로)
      straw.colorNode = outdoorFog(ear.bias(float(1.3)).rgb.mul(EAR_TINT).mul(light));
      const sheet = new THREE.PlaneGeometry(TALL[i] * width / height, TALL[i]).translate(0, TALL[i] / 2, 0);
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
      const reach = 25 * ((cell % COLS + random()) / COLS) ** 1.2;
      const x = (i % 2 ? 1 : -1) * (2.55 + reach);
      const z = (Math.floor(cell / COLS) + random()) / ROWS * TILE;
      // 선로 가까이는 낮게: 밖에서 열차의 아랫부분을 가리지 않는다
      const grown = (.8 + .4 * random()) * THREE.MathUtils.lerp(.7, 1, Math.min(reach / 5, 1)) * (i & 8 ? -1 : 1);
      // 홀짝은 좌우를 가르므로 카드는 그 윗자리로 고른다: 8포기마다 네 장이 양쪽에 한 번씩 선다
      const mesh = sheets[(i >> 1) % sheets.length];
      const slot = (i >> 3) * 2 + (i & 1);
      for (let tile = 0; tile < 3; tile++) {
        mesh.setMatrixAt(slot * 3 + tile, spot.makeTranslation(x, GROUND, z + (tile - 1) * TILE));
        mesh.geometry.attributes.size.setX(slot * 3 + tile, grown);
      }
    }
    root.add(cropTiles);
    setQuality(tier);

    // 풍차 한 채: 승강장과 함께 지나간다. 세로로 선 채 보는 쪽만 향한다
    const { width: millW, height: millH } = mill.image as { width: number; height: number };
    mill.wrapS = mill.wrapT = THREE.ClampToEdgeWrapping;
    const tower = texture(mill, uv());
    const millMat = noInk(new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide, alphaTest: .4 }));
    millMat.positionNode = sideways.mul(positionGeometry.x).add(vec3(0, positionGeometry.y, 0));
    millMat.colorNode = outdoorFog(tower.rgb.mul(light), HAZE);
    millMat.opacityNode = tower.a;
    const windmill = new THREE.Mesh(new THREE.PlaneGeometry(MILL_TALL * millW / millH, MILL_TALL).translate(0, MILL_TALL / 2, 0), millMat);
    windmill.position.set(-64, CROP - .15, 36);
    windmill.frustumCulled = false; // 셰이더에서 펼치니 원래 경계와 다르다
    stop.add(windmill);

    // 먼 구릉: 그림의 맨 아랫줄(빈틈없이 불투명)이 밀밭에 닿는다. 가까운 띠(260m, 앞뒤 2km)를 가리지 않게 멀리 둔다
    root.add(hillRing(ridge, { radius: 1700, groundY: GROUND, light, haze: .08, fog: .00009 }));

    // 조명 목록 추출 및 재질 맵 구성
    const lamps = lampsOf(stationModel, 'L_wheat_');
    const signTex = createSignTexture(owned);
    const posterTex = createPosterTexture(owned);

    const stationMats = new Map<string, THREE.Material>();

    const woodAlbedo = texture(woodPanel, uv().mul(vec2(1.2, 0.4))).rgb.mul(rgb(0xb58862));
    stationMats.set('wood', receiveTrainShadow(toon({ albedo: woodAlbedo, outdoor: true, lamps, lampsZ: stopZ })));

    const darkWoodAlbedo = texture(woodPanel, uv().mul(vec2(0.8, 0.3))).rgb.mul(rgb(0x523624));
    stationMats.set('dark_wood', toon({ albedo: darkWoodAlbedo, outdoor: true, lamps, lampsZ: stopZ }));

    const trimAlbedo = texture(woodTrim, uv().mul(vec2(1.5, 0.5))).rgb.mul(rgb(0xcca072));
    stationMats.set('trim', toon({ albedo: trimAlbedo, outdoor: true, lamps, lampsZ: stopZ }));

    const roofAlbedo = texture(woodTrim, uv().mul(vec2(2.0, 0.8))).rgb.mul(rgb(0x9a4a35));
    stationMats.set('roof', toon({ albedo: roofAlbedo, outdoor: true, lamps, lampsZ: stopZ }));

    stationMats.set('iron', toon({ albedo: rgb(0x28262a), outdoor: true, lamps, lampsZ: stopZ }));
    stationMats.set('metal', toon({ albedo: rgb(0x8e8a84), outdoor: true, lamps, lampsZ: stopZ }));

    const lampMat = new THREE.MeshBasicNodeMaterial();
    const lanternLight = rgb(0xffcf78);
    lampMat.colorNode = outdoorFog(lanternLight.mul(U.lamp.mul(4.0).add(0.45)), 0.001);
    stationMats.set('lamp', lampMat);

    // 역명판 및 시각표 게시판 전용 로컬 좌표계 UV 매핑
    const signUv = vec2(
      positionLocal.x.sub(-4.8 - 0.88).div(1.76),
      positionLocal.y.sub(2.07 - 0.24).div(0.48)
    );
    stationMats.set('sign', toon({ albedo: texture(signTex, signUv).rgb, outdoor: true, lamps, lampsZ: stopZ }));

    const posterUv = vec2(
      positionLocal.x.sub(-2.9 - 0.625).div(1.25),
      positionLocal.y.sub(0.99 - 0.34).div(0.68)
    );
    stationMats.set('poster', toon({ albedo: texture(posterTex, posterUv).rgb, outdoor: true, lamps, lampsZ: stopZ }));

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

    // 선로 자갈 도상, 레일, 침목
    const timber = (color: number) => toon({ albedo: rgb(color), lamps, lampsZ: stopZ, outdoor: true });
    const box = boxes();
    box(root, receiveTrainShadow(timber(0x6e6050)), 0, -1.09, 0, 3.3, 0.09, 4500);
    const railMetal = receiveHeadlamp(timber(0x979190));
    for (const x of [-0.72, 0.72]) box(root, railMetal, x, -0.89, 0, 0.07, 0.12, 4500);
    const tie = receiveHeadlamp(timber(0x472c25));
    sleepers = new THREE.InstancedMesh(new THREE.BoxGeometry(2.4, 0.09, 0.22), tie, 1600);
    const matrix = new THREE.Matrix4();
    for (let i = 0; i < sleepers.count; i++) sleepers.setMatrixAt(i, matrix.makeTranslation(0, -1, (i - 800) * 0.75));
    root.add(sleepers, farTrack(tie, 2.4, -.95));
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
          ...[...MOUNDS, 'wheat-far-hills-day', 'sky-night', 'clouds-day', 'wood-panel', 'wood-trim', 'wheat-ground', 'wheat-windmill']
            .map(name => loadTexture(texUrl(name)!, true, owned)),
        ] as const);
        await fonts;
        if (disposed) throw new DOMException('Station disposed during load', 'AbortError');
        if (results[0].status === 'rejected') throw results[0].reason;
        const stationGlb = results[0].value;
        const maps = results.slice(1).map(r => { if (r.status === 'rejected') throw r.reason; return r.value as THREE.Texture; });
        build(stationGlb.scene, maps.slice(0, 4), maps[4], maps[5], maps[6], maps[7], maps[8], maps[9], maps[10]);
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

import * as THREE from 'three/webgpu';
import { attribute, cameraWorldMatrix, float, mix, mx_noise_float, normalWorld, positionGeometry, positionLocal, positionWorld, smoothstep, texture, uniform, uv, vec2, vec3, vec4 } from 'three/tsl';
import type { Quality, StationScene } from '../../types';
import { U } from '../../shaders/env';
import { outdoorFog, skyMaterial, type SkyTextures } from '../../shaders/sky';
import { noInk, rgb } from '../../shaders/toon';
import { LOOP, quality, setQuality as setEnvQuality } from '../env';
import { disposeTree } from '../loader';
import { receiveHeadlamp, receiveTrainShadow } from '../trainLighting';
import { boxes, farTrack, hillRing, loadTextures, nearBands } from './common';

const GROUND = -1.06;
const TILE = 64;
const GRASS_TILE = 12; // 풀밭 그림 한 장의 폭 (m). LOOP을 나눠떨어지게: 한 바퀴 돌아도 무늬가 이어진다
const MOUND_WIDTH = 1.3; // 꽃 카드 한 장의 폭 (m). 포기마다 0.7~1.35배
const MOUNDS = [1, 2, 3, 4].map(i => `flower-garden-mound-${i}`); // 장미, 데이지, 라벤더, 야생화
const FLOWERS: Record<Quality, number> = { low: 184, medium: 320, high: 520 }; // 8의 배수: 카드 네 장이 양쪽에 같은 수로 선다
const LAMPS = [-9, -4, 1] as const; // 처마에 매단 등 (승강장 가운데가 -4)
const POSTS = [-11.5, -6.5, -1.5, 3.5] as const; // 정자 기둥 네 쌍
// 풀밭 그림은 구릉·생울타리보다 노랗고 밝다 (평균 130,158,48 대 구릉 발치 95,127,71): 채도를 조금 빼고 눌러서 맞춘다
const TURF_TINT = vec3(.70, .78, 1.05);

export function createFlowerGarden(): StationScene {
  const root = new THREE.Group();
  const platform = new THREE.Group();
  const beds = new THREE.Group();
  const owned = new Set<THREE.Texture>();
  const flowers: THREE.InstancedMesh[] = [];
  const platformZ = uniform(0);
  let sky: THREE.Mesh<THREE.SphereGeometry, THREE.MeshBasicNodeMaterial> | undefined;
  let skyTextures: SkyTextures = {};
  let sleepers: THREE.InstancedMesh | undefined;
  let tier: Quality = 'high';
  let started = false, loading = false, disposed = false;
  const daylight = mix(vec3(.067, .105, .24), vec3(1.04, 1.01, .95), U.day)
    .mul(mix(vec3(1), vec3(2.1, 1.02, .71), U.dusk))
    .mul(U.rain.mul(-.24).add(1));

  function setQuality(q: Quality) {
    setEnvQuality(q);
    const next = quality.value;
    if (sky && (tier === 'low') !== (next === 'low')) {
      const old = sky.material;
      sky.material = skyMaterial(next, skyTextures);
      old.dispose();
    }
    tier = next;
    for (const mounds of flowers) mounds.count = FLOWERS[tier] / flowers.length * 3;
  }

  function cleanup() {
    root.traverse(object => { if (object instanceof THREE.InstancedMesh) object.dispose(); });
    disposeTree(root);
    platform.clear();
    beds.clear();
    root.clear();
    for (const map of owned) map.dispose();
    owned.clear();
    flowers.length = 0;
    sky = sleepers = undefined;
    skyTextures = {};
  }

  function build(hills: THREE.Texture, night: THREE.Texture, clouds: THREE.Texture, turf: THREE.Texture, cards: THREE.Texture[]) {
    skyTextures = { night, clouds };
    sky = new THREE.Mesh(new THREE.SphereGeometry(2800, 64, 32), skyMaterial(tier, skyTextures));
    sky.renderOrder = 1000;
    root.add(sky, platform, beds);

    const lit = LAMPS.map(z =>
      smoothstep(3.6, .18, positionWorld.sub(vec3(-3.38, 1.6, platformZ.add(z))).length()).pow(2)).reduce((a, b) => a.add(b));
    const warm = rgb(0xffa74f).mul(lit).mul(U.lamp).mul(.75);
    // 윗면은 그대로, 옆면은 조금 어둡게: 색만 칠하면 지붕 살대와 돌 기단이 한 덩어리로 뭉쳐 보인다
    const painted = (color: number, glow = 0) => {
      const mat = new THREE.MeshBasicNodeMaterial();
      mat.colorNode = outdoorFog(rgb(color).mul(normalWorld.y.mul(.16).add(.84)).mul(daylight).add(warm.mul(glow)));
      return mat;
    };

    const grass = new THREE.MeshBasicNodeMaterial();
    // 풀밭: 그림을 열차 속도로 흘리고, 큰 얼룩을 곱해 같은 무늬가 줄지어 보이지 않게 한다
    const travelled = vec2(positionWorld.x, positionWorld.z.add(U.offset));
    const meadow = mx_noise_float(vec3(travelled.mul(.05), 2.4));
    const blades = texture(turf, travelled.div(GRASS_TILE)).rgb;
    grass.colorNode = outdoorFog(mix(vec3(blades.dot(vec3(.3, .6, .1))), blades, .78).mul(TURF_TINT).mul(meadow.mul(.1).add(.95))
      .mul(daylight).add(warm.mul(.35)));
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(4700, 4700), receiveTrainShadow(grass, 0.32));
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = GROUND;
    root.add(ground);

    // 먼 구릉: 그림의 맨 아랫줄(빈틈없이 불투명)이 풀밭에 닿는다. 가까운 띠(260m, 앞뒤 2km)를 가리지 않게 멀리 둔다
    root.add(hillRing(hills, { radius: 1700, groundY: GROUND, light: daylight, haze: .16, fog: .00017 }));

    const box = boxes();
    const gravel = receiveTrainShadow(painted(0x66635b));
    const steel = receiveHeadlamp(painted(0xa4a7a7));
    const wood = receiveHeadlamp(painted(0x654937, .48));
    const stone = painted(0x998a72, .42);
    const paving = receiveTrainShadow(painted(0xb5a68c, .42));
    const foliage = painted(0x406744, .09);
    box(root, gravel, 0, -1.05, 0, 2.8, .12, 4500);
    for (const x of [-.72, .72]) box(root, steel, x, -.86, 0, .07, .10, 4500);
    const matrix = new THREE.Matrix4();
    sleepers = new THREE.InstancedMesh(new THREE.BoxGeometry(2.24, .08, .23), wood, 480);
    for (let i = 0; i < sleepers.count; i++) sleepers.setMatrixAt(i, matrix.makeTranslation(0, -.95, (i - 240) * .75));
    root.add(sleepers, farTrack(wood, 2.24, -.905));

    // 승강장 (컨셉 02-platform-sunset-v2): 돌 기단 위에 긴 덩굴 정자 한 채. 기둥 네 쌍과 주춧돌, 촘촘한 지붕 살대, 처마에 매단 등, 벤치
    box(platform, stone, -3.99, -.89, -4, 4.24, .36, 24);
    box(platform, paving, -3.99, -.68, -4, 4.4, .07, 24.16); // 덮개돌: 기단보다 조금 내민다
    const pose = new THREE.Object3D();
    let seed = 137;
    const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
    // 나무 토막, 잎, 장미는 수가 많아 한 무리씩 한 번에 그린다
    const timber: THREE.Matrix4[] = [], leaves: THREE.Matrix4[] = [], roses: THREE.Matrix4[] = [];
    const beam = (x: number, y: number, z: number, w: number, h: number, d: number, lean = 0) => {
      pose.position.set(x, y, z);
      pose.rotation.set(lean, 0, 0);
      pose.scale.set(w, h, d);
      pose.updateMatrix();
      timber.push(pose.matrix.clone());
    };
    const sprig = (x: number, y: number, z: number, rose = false) => {
      pose.position.set(x, y, z);
      pose.rotation.set(random(), random() * Math.PI, random() - .5);
      if (rose) pose.scale.setScalar(.1 + random() * .05);
      else pose.scale.set(.13 + random() * .19, .15, .15 + random() * .2);
      pose.updateMatrix();
      (rose ? roses : leaves).push(pose.matrix.clone());
    };
    for (const x of [-5.72, -3.38]) {
      for (const z of POSTS) {
        box(platform, stone, x, -.47, z, .4, .36, .4); // 주춧돌
        beam(x, .9, z, .18, 2.4, .18);
        for (const side of [-1, 1]) beam(x, 1.78, z + side * .36, .1, .1, .82, side * Math.PI / 4); // 버팀목
        for (let i = 0; i < 11; i++) { // 기둥을 감아 오르는 덩굴과 장미
          const turn = i * 1.1 + z;
          sprig(x + Math.cos(turn) * .15, -.2 + i * .21, z + Math.sin(turn) * .15);
          if (i % 3 === 1) sprig(x + Math.cos(turn + .6) * .22, -.2 + i * .21, z + Math.sin(turn + .6) * .22, true);
        }
      }
      beam(x, 2.16, -4, .2, .2, 16.6);
    }
    for (let i = 0; i < 27; i++) beam(-4.55, 2.31, -12.06 + i * .62, 3.1, .09, .11); // 지붕 살대
    for (const end of [-12.1, 4.1]) { // 지붕 양끝에 얹힌 덩굴 더미
      for (let i = 0; i < 34; i++) sprig(-3.1 - random() * 2.9, 2.42 - random() ** 3 * .6, end + (random() - .5) * 2.4, i % 3 === 0);
    }
    for (let i = 0; i < 18; i++) sprig(-3.36 + (random() - .5) * .3, 2.34 - random() ** 2 * .4, -10.6 + i * .78 + random() * .4, i % 4 === 0); // 처마를 따라 듬성듬성

    // 벤치: 정자 뒤쪽에 선로를 보고 앉는다
    beam(-5.05, -.2, -9, .46, .06, 1.8);
    beam(-5.31, .1, -9, .05, .3, 1.8);
    for (const z of [-9.82, -8.18]) {
      beam(-5.05, -.43, z, .44, .43, .07);
      beam(-5.31, -.02, z, .06, .62, .07);
      beam(-5.05, .03, z, .5, .05, .09);
    }

    const glass = new THREE.MeshBasicNodeMaterial();
    glass.colorNode = outdoorFog(rgb(0xffc478).mul(U.lamp.mul(2.6).add(.36)));
    for (const z of LAMPS) {
      beam(-3.38, 1.93, z, .03, .26, .03);
      beam(-3.38, 1.79, z, .22, .05, .22);
      box(platform, glass, -3.38, 1.66, z, .26, .21, .26);
    }

    const heap = (geometry: THREE.BufferGeometry, mat: THREE.Material, poses: THREE.Matrix4[]) => {
      const mesh = new THREE.InstancedMesh(geometry, mat, poses.length);
      poses.forEach((pose, i) => mesh.setMatrixAt(i, pose));
      platform.add(mesh);
    };
    heap(new THREE.BoxGeometry(), wood, timber);
    const blob = new THREE.IcosahedronGeometry(1, 0);
    heap(blob, foliage, leaves);
    heap(blob, painted(0xe9a0ad, .2), roses);

    // 꽃 포기: 카드 한 장이 늘 보는 쪽을 향한다. 나무처럼 열십자로 세우면 줄기 없는 덩어리라 겹친 장이 눌려 보이고, 위에서는 십자가 드러난다.
    // 카메라의 오른쪽·위쪽으로 펼치므로 열차가 달릴 때는 돌지 않고, 내려다봐도 그림이 눌리지 않는다.
    // 크기는 포기마다 size에 둔다. 음수면 그림을 좌우로 뒤집는다 (네 장으로 여덟 가지 모양)
    const sideways = cameraWorldMatrix.mul(vec4(1, 0, 0, 0)).xyz;
    const upward = cameraWorldMatrix.mul(vec4(0, 1, 0, 0)).xyz;
    const size = attribute('size', 'float');
    const facing = positionLocal.sub(positionGeometry)
      .add(sideways.mul(positionGeometry.x).add(upward.mul(positionGeometry.y)).mul(size.abs()));
    for (const card of cards) {
      card.wrapS = card.wrapT = THREE.ClampToEdgeWrapping;
      const { width, height } = card.image as { width: number; height: number };
      const tall = MOUND_WIDTH * height / width;
      const petals = texture(card, vec2(uv().x.sub(.5).mul(size.sign()).add(.5), uv().y));
      const bloom = noInk(new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide, alphaTest: .38 }));
      bloom.positionNode = facing;
      bloom.colorNode = outdoorFog(petals.bias(float(1.3)).rgb.mul(daylight).add(warm.mul(.16)));
      bloom.opacityNode = petals.a;
      const count = FLOWERS.high / cards.length * 3;
      const sheet = new THREE.PlaneGeometry(MOUND_WIDTH, tall).translate(0, tall / 2, 0);
      sheet.setAttribute('size', new THREE.InstancedBufferAttribute(new Float32Array(count), 1));
      const mounds = new THREE.InstancedMesh(sheet, bloom, count);
      flowers.push(mounds);
      beds.add(mounds);
    }
    seed = 137;
    for (let i = 0; i < FLOWERS.high; i++) {
      const z = random() * TILE;
      const row = Math.floor(random() ** 1.45 * 8);
      const drift = Math.sin(z * Math.PI * 2 / TILE + row);
      let x = (i % 2 ? -1 : 1) * (6.55 + row ** 1.5 + drift * .9 + random() * 2.1);
      const grown = (.7 + random() * .65) * (i & 8 ? -1 : 1);
      // 승강장 옆에 서는 줄(역에 섰을 때 기단 길이만큼)은 포기가 덮개돌에 올라서지 않게 바깥으로 민다
      if (x < 0 && Math.abs(z - LOOP / 2 % TILE + 4) < 13) x = Math.min(x, -6.3 - MOUND_WIDTH * Math.abs(grown) / 2);
      // 홀짝은 좌우를 가르므로 카드는 그 윗자리로 고른다: 8포기마다 네 장이 양쪽에 한 번씩 선다
      const mounds = flowers[(i >> 1) % flowers.length];
      const slot = (i >> 3) * 2 + (i & 1);
      for (let tile = 0; tile < 3; tile++) {
        mounds.setMatrixAt(slot * 3 + tile, matrix.makeTranslation(x, GROUND, z + (tile - 1) * TILE));
        mounds.geometry.attributes.size.setX(slot * 3 + tile, grown);
      }
    }
    setQuality(tier);
  }

  return {
    root, setQuality,
    async load(q, onProgress) {
      if (started || disposed) throw new Error('Flower garden station unavailable');
      started = loading = true;
      setQuality(q);
      try {
        const maps = await loadTextures(['flower-garden-far-hills-day', 'sky-night', 'clouds-day', 'flower-garden-ground-meadow', ...MOUNDS], owned);
        if (disposed) throw new DOMException('Station disposed during load', 'AbortError');
        build(maps[0], maps[1], maps[2], maps[3], maps.slice(4));
        await nearBands(root, 'flower-garden-near-garden-day', GROUND, 32, { owned, light: daylight, vanish: true });
        if (disposed) throw new DOMException('Station disposed during load', 'AbortError');
        onProgress?.(1);
      } catch (error) {
        disposed = true;
        throw error;
      } finally {
        loading = false;
        if (disposed) cleanup();
      }
    },
    update(state) {
      const distance = state.progress * LOOP;
      platformZ.value = platform.position.z = LOOP / 2 - distance;
      beds.position.z = -(distance % TILE);
      if (sleepers) sleepers.position.z = -(distance % .75);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      if (!loading) cleanup();
    },
  };
}

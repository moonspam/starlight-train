import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mix, mx_noise_float, positionWorld, smoothstep, texture, uniform, vec2, vec3 } from 'three/tsl';
import type { Quality, StationScene } from '../../types';
import { U } from '../../shaders/env';
import { outdoorFog, skyMaterial, type SkyTextures } from '../../shaders/sky';
import { rgb, toon } from '../../shaders/toon';
import { LOOP, quality, setQuality as setEnvQuality } from '../env';
import { disposeTree } from '../loader';
import { receiveHeadlamp, receiveTrainShadow } from '../trainLighting';
import { boxes, farTrack, hillRing, loadTextures, nearBands } from './common';

const SNOW_Y = -1.08;
const EDGE_HEIGHT = 36; // 가까운 숲 띠의 높이 (m)
const SHELTER_Z = 2.7;
const GROVE_LENGTH = 120;
const SNOW_TILE = 15; // 눈밭 그림 한 장의 폭 (m). LOOP을 나눠떨어지게: 한 바퀴 돌아도 무늬가 이어진다
const COPIES = 9;
const TREE_HEIGHT = 3.7; // 카드 한 장의 키 (m). 나무마다 0.7~2.35배
const FIRS = [1, 2, 3, 4].map(i => `frost-forest-fir-${i}`);
// 3번 그림은 나무 옆에 덤불이 붙어 있다. 줄기를 축으로 함께 열십자로 세우면 높은 데서 덤불이 옆으로 누운 나무처럼 보인다
// → 덤불만 떼어 밑동 가까이에 따로 열십자로 세운다. 조각은 [왼쪽, 아래, 오른쪽, 위] (그림의 비율)
const BUSHY = {
  card: 2,
  tree: [[0, 0, 0.522, 0.2045], [0, 0.2045, 0.71, 0.302], [0, 0.302, 1, 1]],
  bush: [0.8, 0, 1, 0.302], // 덤불의 오른쪽 절반. 왼쪽은 줄기에 붙어 있어 자르면 직선이 남는다 → 이 절반을 거울로 이어 양쪽을 만든다
  at: 0.09,
} as const;
const TREES: Record<Quality, number> = { low: 48, medium: 72, high: 104 }; // 8의 배수: 카드 네 장이 양쪽에 같은 수로 선다
const LANTERNS = [[-3.55, -2.6], [-3.55, 4.6], [-6.27, -2.85]] as const;

export function createFrostForest(): StationScene {
  const root = new THREE.Group();
  const stop = new THREE.Group();
  const owned = new Set<THREE.Texture>();
  const lampZ = uniform(0);
  let firs: THREE.InstancedMesh[] = []; // 카드 한 장에 한 무리
  let sleepers: THREE.InstancedMesh | undefined;
  let sky: THREE.Mesh<THREE.SphereGeometry, THREE.MeshBasicNodeMaterial> | undefined;
  let skyTextures: SkyTextures = {};
  let tier: Quality = 'high';
  let started = false, disposed = false, loading = false;

  function setQuality(q: Quality) {
    setEnvQuality(q);
    const next = quality.value;
    if (sky && (tier === 'low') !== (next === 'low')) {
      const old = sky.material;
      sky.material = skyMaterial(next, skyTextures);
      old.dispose();
    }
    tier = next;
    for (const stand of firs) stand.count = TREES[tier] / firs.length * COPIES;
  }

  function cleanup() {
    root.traverse(object => { if (object instanceof THREE.InstancedMesh) object.dispose(); });
    disposeTree(root);
    root.clear();
    stop.clear();
    owned.forEach(t => t.dispose());
    owned.clear();
    firs = [];
    sleepers = sky = undefined;
    skyTextures = {};
  }

  const daylight = mix(vec3(0.055, 0.10, 0.26), vec3(1.02, 1.01, 0.99), U.day)
    .mul(mix(vec3(1), vec3(1.9, 0.97, 0.92), U.dusk))
    .mul(U.rain.mul(-0.22).add(1));

  function build(mountains: THREE.Texture, night: THREE.Texture, clouds: THREE.Texture, drift: THREE.Texture, cards: THREE.Texture[]) {
    skyTextures = { night, clouds };
    sky = new THREE.Mesh(new THREE.SphereGeometry(2800, 64, 32), skyMaterial(tier, skyTextures));
    sky.renderOrder = 1000;
    root.add(sky, stop);

    const snow = new THREE.MeshBasicNodeMaterial();
    // 눈밭: 바람결 그림을 열차 속도로 흘리고, 큰 얼룩을 곱해 같은 무늬가 줄지어 보이지 않게 한다
    const travelled = vec2(positionWorld.x, positionWorld.z.add(U.offset));
    const terrain = mx_noise_float(vec3(travelled.mul(0.045), 4));
    const [a, b, c] = LANTERNS.map(([x, z]) =>
      smoothstep(3.6, 0.1, positionWorld.xz.sub(vec2(x, lampZ.add(z + SHELTER_Z))).length()).pow(2));
    const warm = rgb(0xff9d39).mul(a.add(b).add(c)).mul(U.lamp).mul(1.6);
    snow.colorNode = outdoorFog(texture(drift, travelled.div(SNOW_TILE)).rgb.mul(1.05).mul(daylight).mul(terrain.mul(0.07).add(0.97)).add(warm));
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(4600, 4600), receiveTrainShadow(snow, 0.28));
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = SNOW_Y;
    root.add(ground);

    // 먼 산: 좌우가 이어지는 그림이라 그대로 돌려 붙인다
    root.add(hillRing(mountains, { radius: 1200, groundY: SNOW_Y, light: daylight, haze: 0.16, fog: 0.00024 }));

    // 전나무: 그림 카드를 열십자로 세운다 (어느 쪽에서 봐도 나무가 서 있다)
    firs = cards.map((card, i) => {
      card.wrapS = card.wrapT = THREE.ClampToEdgeWrapping;
      const { width, height } = card.image as HTMLImageElement;
      const treeWidth = TREE_HEIGHT * width / height;
      /** 그림의 한 조각(u0~u1, v0~v1)을 카드 속 제자리에 놓은 판 */
      const piece = ([u0, v0, u1, v1]: readonly number[]) => {
        const part = new THREE.PlaneGeometry(treeWidth * (u1 - u0), TREE_HEIGHT * (v1 - v0))
          .translate(treeWidth * ((u0 + u1) / 2 - 0.5), TREE_HEIGHT * (v0 + v1) / 2, 0);
        const at = part.attributes.uv;
        for (let k = 0; k < at.count; k++) at.setXY(k, u0 + at.getX(k) * (u1 - u0), v0 + at.getY(k) * (v1 - v0));
        return part;
      };
      /** 판들을 줄기 둘레로 turn만큼 돌려 열십자로 세운다. */
      const crossed = (plates: THREE.PlaneGeometry[], turn = 0) => plates.flatMap(side =>
        [side.rotateY(turn), side.clone().rotateY(Math.PI / 2)]);
      let parts: THREE.PlaneGeometry[];
      if (i === BUSHY.card) {
        const half = piece(BUSHY.bush).translate(treeWidth * (0.5 - BUSHY.bush[0]), 0, 0);
        const bush = crossed([half, half.clone().rotateY(Math.PI)], Math.PI / 4); // 돌리지 않으면 나무와 같은 면에 겹친다
        for (const part of bush) part.translate(treeWidth * BUSHY.at, 0, 0);
        parts = [...crossed(BUSHY.tree.map(piece)), ...bush];
      } else parts = crossed([piece([0, 0, 1, 1])]);
      const pine = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide, alphaTest: 0.5 });
      pine.opacityNode = texture(card).a;
      pine.colorNode = outdoorFog(texture(card).rgb.mul(daylight));
      const stand = new THREE.InstancedMesh(mergeGeometries(parts), pine, TREES.high / cards.length * COPIES);
      for (const part of parts) part.dispose();
      root.add(stand);
      return stand;
    });
    const pose = new THREE.Object3D();
    let seed = 59;
    const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
    for (let i = 0; i < TREES.high; i++) {
      const x = (i % 2 ? -1 : 1) * (16 + 94 * random() ** 1.5);
      const cluster = (Math.floor(i / 2) % 5 + 0.5) * GROVE_LENGTH / 5;
      const z = cluster + (random() - 0.5) * 16;
      pose.scale.setScalar(0.7 + random() * 1.65);
      random(); // 입체 나무 때 폭에 쓰던 값. 건너뛰어야 나무 자리가 전과 같다
      pose.rotation.y = random() * Math.PI * 2;
      // 홀짝은 좌우를 가르므로 카드는 그 윗자리로 고른다: 8그루마다 네 장이 양쪽에 한 번씩 선다
      const stand = firs[(i >> 1) % firs.length];
      const slot = (i >> 3) * 2 + (i & 1);
      for (let tile = 0; tile < COPIES; tile++) {
        pose.position.set(x, SNOW_Y, z + (tile - 4) * GROVE_LENGTH);
        pose.updateMatrix();
        stand.setMatrixAt(slot * COPIES + tile, pose.matrix);
      }
    }

    const material = (color: number) => toon({ albedo: rgb(color), lamps: [], outdoor: true });
    const ballast = receiveHeadlamp(material(0x797481)), rail = receiveHeadlamp(material(0x93949e));
    const wood = material(0x795342), beam = receiveHeadlamp(material(0x483832));
    const roofSnow = material(0xe4eff9);
    const box = boxes();
    box(root, ballast, 0, -1.085, 0, 2.9, 0.1, 4500);
    for (const x of [-0.72, 0.72]) {
      const steel = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.12, 4500, 1, 1, 180), rail);
      steel.position.set(x, -0.89, 0);
      root.add(steel);
    }
    const poseMatrix = new THREE.Matrix4();
    sleepers = new THREE.InstancedMesh(new THREE.BoxGeometry(2.35, 0.08, 0.23), beam, 1600);
    for (let i = 0; i < sleepers.count; i++) sleepers.setMatrixAt(i, poseMatrix.makeTranslation(0, -1.0, (i - 800) * 0.75));
    root.add(sleepers, farTrack(beam, 2.35, -0.955));

    box(stop, beam, -4.35, -0.76, 3.5, 4.6, 0.64, 22);
    const deck = new THREE.MeshBasicNodeMaterial();
    deck.colorNode = outdoorFog(rgb(0x8a624d).mul(daylight).add(warm.mul(0.55)));
    const planks = new THREE.InstancedMesh(new THREE.BoxGeometry(4.63, 0.13, 0.263), receiveTrainShadow(deck), 80);
    for (let i = 0; i < planks.count; i++) {
      planks.setMatrixAt(i, poseMatrix.makeTranslation(-4.35, -0.39, -7.3625 + i * 0.275));
    }
    stop.add(planks);
    box(stop, roofSnow, -6.28, -0.29, 3.5, 0.8, 0.12, 21.8);
    box(stop, roofSnow, -2.19, -0.32, 3.5, 0.27, 0.06, 21.8);
    for (const x of [-6.1, -3.45]) {
      for (const z of [-2.85, 4.85]) box(stop, beam, x, 0.99, z, 0.19, 2.68, 0.19);
      box(stop, beam, x, 2.32, 1, 0.24, 0.23, 8.3);
    }
    for (const s of [-1, 1]) {
      box(stop, beam, -4.78 + s * 0.92, 2.78, 1, 2.02, 0.20, 8.8).rotation.z = -s * 0.46;
      box(stop, roofSnow, -4.78 + s * 0.95, 2.91, 1, 2.12, 0.18, 8.95).rotation.z = -s * 0.46;
    }
    box(stop, roofSnow, -4.78, 3.34, 1, 0.25, 0.15, 8.94);
    for (const z of [-1.95, -1.55, -1.15, -0.75, 2.75, 3.15, 3.55, 3.95]) {
      box(stop, wood, -6.07, 0.98, z, 0.13, 2.57, 0.39);
    }
    box(stop, wood, -5.82, 0.15, 1, 0.56, 0.16, 3.3);
    for (const z of [-0.38, 2.38]) box(stop, beam, -5.82, -0.09, z, 0.37, 0.36, 0.17);

    const lantern = new THREE.MeshBasicNodeMaterial();
    lantern.colorNode = outdoorFog(rgb(0xffc16c).mul(U.lamp.mul(4).add(0.65)));
    for (const [x, z] of LANTERNS) {
      box(stop, beam, x, 2.31, z, 0.08, 0.28, 0.08);
      box(stop, lantern, x, 2.05, z, 0.22, 0.34, 0.22);
      for (const y of [1.87, 2.23]) box(stop, beam, x, y, z, 0.31, 0.07, 0.31);
    }
    const driftGeometry = new THREE.IcosahedronGeometry(1, 1);
    const drifts = new THREE.InstancedMesh(driftGeometry, roofSnow, 42);
    for (let i = 0; i < drifts.count; i++) {
      const onRoof = i < 26;
      const side = i % 2 ? 1 : -1;
      pose.position.set(onRoof ? -4.78 + side * 1.82 : -6.42,
        onRoof ? 2.54 : -.32, onRoof ? -3 + Math.floor(i / 2) * .66 : -7 + (i - 26) * 1.32);
      pose.rotation.set(0, 0, onRoof ? -side * .46 : 0);
      pose.scale.set(.25 + random() * .22, .09 + random() * .1, .52 + random() * .33);
      pose.updateMatrix();
      drifts.setMatrixAt(i, pose.matrix);
    }
    stop.add(drifts);
    for (const child of stop.children) child.position.z += SHELTER_Z;
    setQuality(tier);
  }

  return {
    root, setQuality,
    async load(q, onProgress) {
      if (started || disposed) throw new Error('Frost forest station unavailable');
      started = loading = true;
      setQuality(q);
      try {
        const maps = await loadTextures(['frost-forest-far-mountains-day', 'sky-night', 'clouds-day', 'frost-forest-ground-snow', ...FIRS], owned);
        if (disposed) throw new DOMException('Station disposed during load', 'AbortError');
        build(maps[0], maps[1], maps[2], maps[3], maps.slice(4));
        await nearBands(root, 'frost-forest-near-forest-day-3', SNOW_Y, EDGE_HEIGHT, { owned, light: daylight });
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
      lampZ.value = stop.position.z = LOOP / 2 - distance;
      for (const stand of firs) stand.position.z = -(distance % GROVE_LENGTH);
      if (sleepers) sleepers.position.z = -(distance % 0.75);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      if (!loading) cleanup();
    },
  };
}

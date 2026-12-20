import { railway, curveRailway } from './railway';
import { alpineTunnel } from './alpineTunnel';
import { tunnelCenter, tunnelHalf } from '../tunnel';
import { agedBoards, plankMaps, type MaterialMaps } from './weatheredMaterials';
import { alpineShelter } from './architecture';
import { chime } from './chimes';
import { foothills, foreground, landmark, groveOpening } from './landmarks';
import { shelterLight, weathered, platformLamp, wetFloor, lampGlass } from './stationLight';
import { surfaces } from './surfaces';
import { fittings, shade, treeShade } from './details';
import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { dFdx, dFdy, normalWorld, positionLocal, sin, mix, mx_noise_float, positionWorld, smoothstep, texture, uniform, uv, vec2, vec3 } from 'three/tsl';
import type { Quality, StationScene } from '../../types';
import { U } from '../../shaders/env';
import { outdoorFog, skyMaterial, type SkyTextures } from '../../shaders/sky';
import { rgb, toon } from '../../shaders/toon';
import { LOOP, quality, setQuality as setEnvQuality } from '../env';
import { disposeTree } from '../loader';
import { receiveTrainShadow } from '../trainLighting';
import { boxes, hillRing, loadTextures, nearBands } from './common';

const SNOW_Y = -1.08;
const EDGE_HEIGHT = 36; // 가까운 숲 띠의 높이 (m)
const SHELTER_Z = 2.7;
const GROVE_LENGTH = 120;
const SNOW_TILE = 15; // 눈밭 그림 한 장의 폭 (m). LOOP을 나눠떨어지게: 한 바퀴 돌아도 무늬가 이어진다
const COPIES = 9;
const TREE_HEIGHT = 3.7; // 카드 한 장의 키 (m). 나무마다 0.7~2.35배
const FIRS = [1, 2, 3, 4].map(i => `frost-forest-fir-${i}`);
const TREES: Record<Quality, number> = { low: 48, medium: 72, high: 104 }; // 8의 배수: 카드 네 장이 양쪽에 같은 수로 선다
const LANTERNS = [[-3.15, -2.39], [-3.15, 4.39], [-6.27, -2.85]] as const;

export function createFrostForest(): StationScene {
  const root = new THREE.Group();
  let tunnel: THREE.Group | undefined;
  const stop = new THREE.Group();
  const owned = new Set<THREE.Texture>();
  const lampZ = uniform(0);
  let opening: ReturnType<typeof groveOpening> | undefined;
  let shadows: THREE.InstancedMesh | undefined;
  let firs: THREE.InstancedMesh[] = []; // 카드 한 장에 한 무리
  let sleepers: THREE.Group | undefined;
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
    if (shadows) shadows.count = TREES[tier] * COPIES;
    for (const stand of firs) stand.count = TREES[tier] / firs.length * COPIES;
  }

  function cleanup() {
    tunnel = undefined;
    opening = undefined;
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

  function build(mountains: THREE.Texture, night: THREE.Texture, clouds: THREE.Texture, drift: THREE.Texture, oakMap: THREE.Texture, plankSet: MaterialMaps, cards: THREE.Texture[], stoneMap: THREE.Texture) {
    skyTextures = { night, clouds };
    sky = new THREE.Mesh(new THREE.SphereGeometry(2800, 64, 32), skyMaterial(tier, skyTextures));
    sky.renderOrder = 1000;
    root.add(sky, stop);

    const snow = new THREE.MeshBasicNodeMaterial();
    // 눈밭: 바람결 그림을 열차 속도로 흘리고, 큰 얼룩을 곱해 같은 무늬가 줄지어 보이지 않게 한다
    const travelled = vec2(positionWorld.x, positionWorld.z.add(U.offset));
    const terrain = mx_noise_float(vec3(travelled.mul(0.045), 4));
    const local = positionWorld.sub(vec3(0, 0, lampZ.add(SHELTER_Z)));
    const shelterSun = shelterLight(local, U.sunDir, {
      x: -4.78, z: 1, y: 2.68, width: 3.98, length: 8.95,
      posts: [[-6.1, -2.85], [-3.45, -2.85], [-6.1, 4.85], [-3.45, 4.85]],
    });
    const pools = LANTERNS.map(([x, z]) => {
      const delta = local.sub(vec3(x, 1.68, z));
      return smoothstep(0, 4.6, delta.length()).oneMinus().pow(2);
    });
    const warm = rgb(0xffa24c).mul(pools.reduce((a, b) => a.add(b))).mul(platformLamp().pow(2)).mul(2.35);
    const portal = smoothstep(tunnelHalf - 6, tunnelHalf + 1, travelled.y.sub(tunnelCenter).abs());
    const shadeTunnel = portal.max(smoothstep(4, 8, travelled.x.abs())).mul(.94).add(.06);
    const crystals = texture(drift, travelled.yx.div(3)).rgb;
    const snowfield = texture(drift, travelled.div(SNOW_TILE)).rgb;
    const cold = smoothstep(-.42,.34,terrain).oneMinus().mul(.23);
    const driftColor = mix(snowfield,crystals,.23).mul(mix(vec3(1.05),vec3(.67,.81,1.04),cold));
    // Sculpt only the verge between the ballast and the first trunks.
    // Taper to the original grade before the station, tunnel and distant skirt.
    const x = positionLocal.x, z = positionLocal.z;
    const route = z.add(U.offset);
    const phase = route.mul(2*Math.PI/LOOP);
    const ridge = sin(phase.mul(49).add(x.mul(.53))).mul(.31)
      .add(sin(phase.mul(105).sub(x.mul(.37))).mul(.16)).add(.63);
    const bank = smoothstep(1.8,5.6,x.abs()).mul(smoothstep(7,12.5,x.abs()).oneMinus());
    const open = smoothstep(18,46,route.sub(LOOP/2).abs())
      .mul(smoothstep(tunnelHalf+3,tunnelHalf+26,route.sub(tunnelCenter).abs()))
      .mul(smoothstep(100,158,z.abs()).oneMinus());
    snow.positionNode = positionLocal.add(vec3(0,ridge.mul(bank).mul(open),0));
    const slope = dFdx(positionWorld).cross(dFdy(positionWorld)).normalize();
    const slopeLight = slope.xz.dot(U.sunDir.xz).mul(U.day).mul(.56).add(1);
    snow.colorNode = outdoorFog(driftColor.mul(daylight).mul(terrain.mul(.1).add(.97))
      .mul(slopeLight).mul(shadeTunnel).add(warm));
    const snowGrid = new THREE.PlaneGeometry(1,1,58,322).rotateX(-Math.PI/2);
    const points = snowGrid.attributes.position;
    for (let i=0;i<points.count;i++) {
      const col = i%59 - 29, row = Math.floor(i/59)-161;
      points.setXYZ(i,Math.abs(col)===29 ? Math.sign(col)*2300 : col*.5,0,
        Math.abs(row)===161 ? Math.sign(row)*2300 : row);
    }
    const ground = new THREE.Mesh(snowGrid, receiveTrainShadow(snow, .28));
    ground.position.y = SNOW_Y;
    curveRailway(ground,'frostForest');
    root.add(ground);

    // 먼 산: 좌우가 이어지는 그림이라 그대로 돌려 붙인다
    root.add(hillRing(mountains, { radius: 1200, groundY: SNOW_Y, light: daylight, haze: 0.16, fog: 0.00024 }));

    // 전나무: 그림 카드를 열십자로 세운다 (어느 쪽에서 봐도 나무가 서 있다)
    firs = cards.map(card => {
      card.wrapS = card.wrapT = THREE.ClampToEdgeWrapping;
      const { width, height } = card.image as HTMLImageElement;
      const treeWidth = TREE_HEIGHT * width / height;
      // 새 전나무 그림에는 덤불이 없다. 밑동을 자르지 않고 가지 끝을 굽혀 깊이를 준다.
      const parts = [0, 1, 2].map(layer => {
        const tree = new THREE.PlaneGeometry(treeWidth, TREE_HEIGHT, 4, 2);
        const p = tree.attributes.position;
        for (let k = 0; k < p.count; k++) {
          const x = p.getX(k);
          p.setZ(k, x * x / treeWidth * .64);
        }
        return tree.translate(0, TREE_HEIGHT / 2, 0).rotateY(layer * Math.PI * 2 / 3);
      });
      const pine = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide, alphaTest: 0.5 });
      pine.opacityNode = texture(card).a;
      const crown = smoothstep(.04,.78,uv().y);
      const pineLight = mix(vec3(.56,.63,.75),vec3(1.06,1.04,1),crown);
      pine.colorNode = outdoorFog(texture(card).rgb.mul(pineLight).mul(daylight));
      const stand = new THREE.InstancedMesh(mergeGeometries(parts), pine, TREES.high / cards.length * COPIES);
      for (const part of parts) part.dispose();
      root.add(stand);
      return stand;
    });
    const pose = new THREE.Object3D();
    let seed = 59;
    const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
    for (let i = 0; i < TREES.high; i++) {
      const x = (i % 2 ? -1 : 1) * (13 + 78 * random() ** 1.85);
      const cluster = (Math.floor(i / 2) % 5 + 0.5) * GROVE_LENGTH / 5;
      const z = cluster + (random() - 0.5) * 16;
      pose.scale.setScalar(1.08 + random() * 2.05);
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

    shadows = treeShade(firs, SNOW_Y, 5);
    opening = groveOpening([...firs, shadows], GROVE_LENGTH, LOOP / 2);
    root.add(shadows);
    const material = (color: number) => toon({ albedo: rgb(color), lamps: [], outdoor: true });
    const face = surfaces(lampZ);
    const wood = new THREE.MeshBasicNodeMaterial();
    const recess = smoothstep(-.32, .24, positionWorld.y).mul(smoothstep(1.48, 2.32, positionWorld.y).oneMinus());
    wood.colorNode = outdoorFog(weathered(face.oak(oakMap), local, -.32).mul(recess.mul(.44).add(.49)).mul(daylight.mul(shelterSun).add(warm.mul(1.32))));
    const timber = toon({ albedo: weathered(face.oak(oakMap), local, -.32).mul(.42), lamps: [], outdoor: true, continuous: true });
    timber.colorNode = (timber.colorNode as THREE.Node<'vec3'>).add(warm.mul(face.oak(oakMap)).mul(.46));
    const roofSnow = material(0xe4eff9);
    const box = boxes();
    for (const grove of [...firs, shadows]) curveRailway(grove,'frostForest');
    const poseMatrix = new THREE.Matrix4();
    sleepers = railway(root, 'frostForest', oakMap, stoneMap);

    box(stop, timber, -4.35, -0.76, 3.5, 4.6, 0.64, 22);
    const boards = agedBoards(plankSet, local, -7.5, .275);
    const deck = toon({ continuous: true, outdoor: true, lamps: [], albedo: boards.albedo,
      surfaceNormal: boards.normal, roughness: boards.roughness, ao: boards.ao, gloss: .19, shininess: 32 });
    const litBoards = (deck.colorNode as THREE.Node<'vec3'>).mul(shelterSun).add(warm.mul(boards.albedo).mul(1.76));
    deck.colorNode = wetFloor(litBoards, boards.albedo);
    const planks = new THREE.InstancedMesh(new THREE.BoxGeometry(4.63, 0.13, 0.263), receiveTrainShadow(deck), 80);
    for (let i = 0; i < planks.count; i++) {
      planks.setMatrixAt(i, poseMatrix.makeTranslation(-4.35, -0.39, -7.3625 + i * 0.275));
    }
    stop.add(planks);
    box(stop, roofSnow, -6.28, -0.29, 3.5, 0.8, 0.12, 21.8);
    box(stop, roofSnow, -2.19, -0.32, 3.5, 0.27, 0.06, 21.8);
    for (const x of [-6.1, -3.45]) {
      for (const z of [-2.85, 4.85]) box(stop, timber, x, 0.99, z, 0.19, 2.68, 0.19);
      box(stop, timber, x, 2.32, 1, 0.24, 0.23, 8.3);
    }
    for (const s of [-1, 1]) {
      box(stop, timber, -4.78 + s * 0.92, 2.78, 1, 2.02, 0.20, 8.8).rotation.z = -s * 0.46;
      box(stop, roofSnow, -4.78 + s * 0.95, 2.91, 1, 2.12, 0.18, 8.95).rotation.z = -s * 0.46;
    }
    box(stop, roofSnow, -4.78, 3.34, 1, 0.25, 0.15, 8.94);
    for (const z of [-1.95, -1.55, -1.15, -0.75, 2.75, 3.15, 3.55, 3.95]) {
      box(stop, wood, -6.07, 0.98, z, 0.13, 2.57, 0.39);
    }

    const trim = fittings(stop, owned, -.325, oakMap);
    // Break up the exposed retaining face below the platform boards.
    for (const end of [-7.52,14.52]) {
      for (const y of [-.94,-.73,-.52]) trim.bar(trim.oak,-4.35,y,end,4.59,.191,.075);
      for (const x of [-6.42,-5.1,-3.62,-2.29]) {
        trim.bar(trim.iron,x,-.74,end,.107,.64,.14);
        for (const y of [-.54,-.89]) trim.bar(trim.iron,x,y,end,.155,.065,.177);
      }
    }
    for (let i=0;i<12;i++) trim.bar(trim.iron,-2.048,-.74,-7.35+i*1.97,.09,.65,.105);
    const lantern = new THREE.MeshBasicNodeMaterial();
    lantern.colorNode = outdoorFog(lampGlass(rgb(0xffc16c)));
    for (const [x, z] of LANTERNS) {
      const support = x > -4 ? -3.45 : -6.1;
      trim.bar(trim.iron, (support + x) / 2, 2.56, z, Math.abs(support - x) + .08, .07, .07);
      trim.bar(trim.iron, x, 2.38, z, .034, .43, .034);
      box(stop, lantern, x, 1.68, z, 0.22, 0.34, 0.22);
      trim.lanternFrame(x, 1.68, z, .22, .34);
    }
    chime(stop, 'frostForest', -3.45, 2.22, -1.36);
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
    // One continuous wind-packed bank at each end, fading below the snowfield.
    const apron = new THREE.PlaneGeometry(5.8,1.65,36,9).rotateX(-Math.PI/2);
    const vertices = apron.attributes.position;
    for (let i=0;i<vertices.count;i++) {
      const u = apron.attributes.uv.getX(i), v = apron.attributes.uv.getY(i);
      const lip = .23 + .075*Math.sin(u*14) + .055*Math.sin(u*26);
      const height = lip * Math.sin(Math.PI*u)**.55 * (1-v)**1.6;
      vertices.setY(i,height-.023);
    }
    apron.computeVertexNormals();
    const packed = new THREE.MeshBasicNodeMaterial({side:THREE.DoubleSide});
    packed.colorNode = outdoorFog(driftColor.mul(daylight).mul(normalWorld.dot(U.sunDir).mul(.34).add(.81)).add(warm));
    for (const side of [-1,1]) {
      const bank = new THREE.Mesh(apron,packed);
      bank.rotation.y = side>0 ? Math.PI : 0;
      bank.position.set(-4.35,SNOW_Y,3.5+side*11.68);
      stop.add(bank);
    }
    alpineShelter(trim);
    trim.sign('서리숲', '#284742', 'snow', -5.98, 1.35, -1.4, 1.42);
    trim.fence(-5.82, 5.4, 14);
    // 낮은 판벽 위의 실제 개구부. 뒤쪽 숲이 비치고 유리 가장자리에만 서리가 낀다.
    const glass = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide });
    const pane = uv().mul(vec2(6, 2)).fract().sub(.5).abs();
    const edge = pane.x.max(pane.y).add(texture(drift, uv().mul(3)).r.mul(.12));
    const ice = smoothstep(.4, .59, edge);
    glass.colorNode = outdoorFog(mix(U.zenith.mul(.24), U.horizon, ice).add(warm.mul(.4)));
    glass.opacityNode = ice.mul(.48).add(.28);
    const glazing = new THREE.Mesh(new THREE.PlaneGeometry(3.18, 1.26), glass);
    glazing.rotation.y = Math.PI / 2;
    glazing.position.set(-6.09, 1.335, 1);
    stop.add(glazing);
    // Short glazed returns shelter the benches without closing the platform.
    for (const end of [-1, 1]) {
      const z = 1 + end * 3.85;
      const side = new THREE.Mesh(new THREE.PlaneGeometry(1.48, 1.26), glass);
      side.position.set(-5.32, 1.335, z);
      stop.add(side);
      for (let i = 0; i <= 6; i++) {
        trim.bar(trim.iron, -6.06 + i * 1.48 / 6, 1.66, z, .034, 1.32, .066);
      }
      for (const y of [1.01, 1.66, 2.32]) trim.bar(trim.oak, -5.32, y, z, 1.56, .066, .115);
      trim.bar(trim.oak, -4.58, 1.29, z, .115, 2.58, .139);
      trim.contact(-4.58, z, .43, .43);
      for (let i = 0; i < 9; i++) trim.bar(trim.oak, -5.98 + i * .165, .49, z, .158, .98, .094);
    }
    for (let i = 0; i < 19; i++) {
      const z = -.53 + i * .17;
      trim.bar(trim.oak, -6.08, .49, z, .12, .98, .158);
      trim.bar(trim.oak, -6.08, 2.44, z, .12, .29, .158);
    }
    for (let i = 0; i <= 6; i++) {
      const z = -.59 + i * .53;
      trim.bar(trim.iron, -6.05, 1.66, z, .105, 1.34, i % 3 ? .038 : .088);
    }
    trim.bar(trim.iron, -6.04, 1.66, 1, .09, .045, 3.22);
    trim.bar(trim.oak, -6.01, 1.01, 1, .38, .09, 3.32);
    for (const x of [-3.45, -6.1]) {
      trim.arch(trim.oak, x, 1.97, 1, 7.7, .64, .075);
      for (const side of [-1, 1]) {
        const z = 1 + side * 3.85;
        trim.contact(x, z, .62, .62);
        trim.bar(trim.iron, x, 2.43, z, .29, .17, .29);
        trim.bar(trim.gold, x, 2.34, z, .255, .03, .255);
      }
    }
    for (const z of [-1.45, 1, 3.45]) {
      trim.seat(-5.57, z);
    }
    trim.trunk(-4.94, -2.03);
    trim.finish(color => color.mul(shelterSun).add(warm.mul(.085)));
    const shelter = shade(4.2, 12, .58);
    shelter.position.set(-4.52, -.31, 1);
    stop.add(shelter);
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
        const maps = await loadTextures(['frost-forest-far-mountains-day', 'sky-night', 'clouds-day', 'frost-forest-ground-snow', 'station-oak', ...plankMaps, 'route-alpine', 'near-pines', ...FIRS, 'station-stone'], owned);
        if (disposed) throw new DOMException('Station disposed during load', 'AbortError');
        build(maps[0], maps[1], maps[2], maps[3], maps[4], [maps[5], maps[6], maps[7]], maps.slice(10, 10 + FIRS.length), maps[maps.length - 1]);
        tunnel = alpineTunnel(maps.at(-1)!, maps[3], daylight);
        root.add(tunnel);
        foothills(stop, maps[3], daylight, -53, SNOW_Y, 136, 54, 2.5);
        landmark(stop, maps[8], -66, 95, SNOW_Y - .25, 'alpine');
        foreground(stop, maps[9], [[-22, -207, 8, SNOW_Y - .17, -.24], [-33, -172, -9, SNOW_Y - .24, .18]]);
        await nearBands(root, 'frost-forest-near-forest-day-3', SNOW_Y, 15, { owned, light: daylight, distance: 110, vanish: true });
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
      opening?.(distance);
      if (tunnel) tunnel.position.z = tunnelCenter - distance;
      lampZ.value = stop.position.z = LOOP / 2 - distance;
      if (shadows) shadows.position.z = -(distance % GROVE_LENGTH);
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

import { petalCarpet } from './petalCarpet';
import { railway, railOffset } from './railway';
import { gardenVault } from './architecture';
import { chime } from './chimes';
import { APPROACH, foothills, foreground, landmark, groveOpening } from './landmarks';
import { shelterLight, weathered, platformLamp, wetFloor, lampGlass } from './stationLight';
import { surfaces } from './surfaces';
import { fittings, shade, treeShade } from './details';
import * as THREE from 'three/webgpu';
import { attribute, cameraPosition, dFdx, dFdy, modelWorldMatrix, positionGeometry, vec4, mix, sin, mx_noise_float, normalWorld, positionLocal, positionWorld, smoothstep, texture, uniform, uv, vec2, vec3 } from 'three/tsl';
import type { Quality, StationScene } from '../../types';
import { U } from '../../shaders/env';
import { outdoorFog, skyMaterial, type SkyTextures } from '../../shaders/sky';
import { rgb } from '../../shaders/toon';
import { LOOP, quality, setQuality as setEnvQuality } from '../env';
import { disposeTree } from '../loader';
import { receiveTrainShadow } from '../trainLighting';
import { boxes, hillRing, loadTextures, nearBands } from './common';

const GROUND = -1.06;
const TILE = 240;
const TILES = 5;
const TREES = [1, 2, 3, 4].map(i => `cherry-tree-${i}`);
const COUNT: Record<Quality, number> = { low: 112, medium: 176, high: 240 };
const PETALS: Record<Quality, number> = { low: 160, medium: 420, high: 820 };
const LAMPS = [-9, -4, 1] as const; // 처마에 매단 등 (승강장 가운데가 -4)
const POSTS = [-11.5, -6.5, -1.5, 3.5] as const; // 정자 기둥 네 쌍

type Scalar = THREE.Node<'float'>;

function relief(x: Scalar, z: Scalar) {
  const along = z.add(U.offset);
  const phase = along.mul(2 * Math.PI / LOOP);
  const rise = sin(phase.mul(21).add(x.mul(.092))).mul(1.67)
    .add(sin(phase.mul(37).sub(x.mul(.16))).mul(.81)).add(3.1);
  const slope = smoothstep(17,48,x.abs()).mul(smoothstep(74,110,x.abs()).oneMinus());
  const station = smoothstep(32,92,along.sub(LOOP/2).abs());
  const approach = smoothstep(12,42,along.sub(LOOP/2 - APPROACH).abs());
  const hill = rise.mul(slope).mul(station).mul(approach);
  return hill.mul(smoothstep(325,410,z.abs()).oneMinus());
}

function gardenGrid(compact: boolean) {
  const xs = [-2350], zs = [-2350];
  for (let x=-112; x<=112; x+= compact ? 4 : 2) xs.push(x);
  xs.push(2350);
  for (let z=-420; z<=420; z+= compact ? 4 : 2) zs.push(z);
  zs.push(2350);
  const grid = new THREE.PlaneGeometry(1,1,xs.length-1,zs.length-1).rotateX(-Math.PI/2);
  const p = grid.attributes.position;
  for (let i=0;i<p.count;i++) {
    const row = Math.floor(i/xs.length);
    p.setXYZ(i,xs[i%xs.length],0,zs[row]);
  }
  return grid;
}

export function createFlowerGarden(): StationScene {
  const root = new THREE.Group();
  const platform = new THREE.Group();
  const beds = new THREE.Group();
  const flowerDetails = new THREE.Group();
  let palace: THREE.Mesh | undefined;
  const owned = new Set<THREE.Texture>();
  const trees: THREE.InstancedMesh[] = [];
  const breeze = uniform(0);
  let petals: THREE.InstancedMesh | undefined;
  const platformZ = uniform(0);
  let sky: THREE.Mesh<THREE.SphereGeometry, THREE.MeshBasicNodeMaterial> | undefined;
  let skyTextures: SkyTextures = {};
  let sleepers: THREE.Group | undefined;
  let tier: Quality = 'high';
  let started = false, loading = false, disposed = false;
  const daylight = mix(vec3(.067, .105, .24), vec3(1.04, 1.01, .95), U.day)
    .mul(mix(vec3(1), vec3(2.1, 1.02, .71), U.dusk))
    .mul(U.rain.mul(-.24).add(1));

  let opening: ReturnType<typeof groveOpening> | undefined;
  let shadows: THREE.InstancedMesh | undefined;
  function setQuality(q: Quality) {
    setEnvQuality(q);
    const next = quality.value;
    if (sky && (tier === 'low') !== (next === 'low')) {
      const old = sky.material;
      sky.material = skyMaterial(next, skyTextures);
      old.dispose();
    }
    tier = next;
    for (const tree of trees) tree.count = COUNT[tier] / trees.length * TILES;
    if (shadows) shadows.count = COUNT[tier] * TILES;
    if (petals) petals.count = PETALS[tier];
  }

  function cleanup() {
    opening = undefined;
    root.traverse(object => { if (object instanceof THREE.InstancedMesh) object.dispose(); });
    disposeTree(root);
    flowerDetails.clear();
    platform.clear();
    beds.clear();
    palace = undefined;
    root.clear();
    for (const map of owned) map.dispose();
    owned.clear();
    trees.length = 0;
    petals = undefined;
    sky = sleepers = undefined;
    skyTextures = {};
  }

  function build(hills: THREE.Texture, night: THREE.Texture, clouds: THREE.Texture, petalsMap: THREE.Texture, oakMap: THREE.Texture, stoneMap: THREE.Texture, cards: THREE.Texture[]) {
    skyTextures = { night, clouds };
    sky = new THREE.Mesh(new THREE.SphereGeometry(2800, 64, 32), skyMaterial(tier, skyTextures));
    sky.renderOrder = 1000;
    root.add(sky, platform, beds);

    const local = positionWorld.sub(vec3(0, 0, platformZ));
    const shadeLight = shelterLight(local, U.sunDir, {
      x: -4.55, y: 2.31, z: -4, width: 3.1, length: 16.5,
      slats: { spacing: .62, width: .077, railOffset: 1.17 },
      posts: POSTS.flatMap(z => [[-5.72, z], [-3.38, z]] as const),
    });
    const lit = LAMPS.map(z =>
      smoothstep(.18, 4.6, local.sub(vec3(-3.38, 1.66, z)).length()).oneMinus().pow(2)).reduce((a, b) => a.add(b));
    const warm = rgb(0xffa74f).mul(lit).mul(platformLamp().pow(2)).mul(1.35);
    // 윗면은 그대로, 옆면은 조금 어둡게: 색만 칠하면 지붕 살대와 돌 기단이 한 덩어리로 뭉쳐 보인다
    const painted = (color: number, glow = 0) => {
      const mat = new THREE.MeshBasicNodeMaterial();
      mat.colorNode = outdoorFog(rgb(color).mul(normalWorld.y.mul(.16).add(.84)).mul(daylight).add(warm.mul(glow)));
      return mat;
    };

    const carpet = new THREE.MeshBasicNodeMaterial();
    const travelled = vec2(positionWorld.x, positionWorld.z.add(U.offset));
    const swath = mx_noise_float(vec3(travelled.mul(vec2(.105,.052)),2.4));
    const patch = mx_noise_float(vec3(travelled.mul(.31),7));
    const verge = positionWorld.x.sub(railOffset(positionWorld.z,'flowerGarden')).abs();
    const shelter = smoothstep(1.48,4.8,verge);
    const loose = texture(petalsMap,travelled.div(2.4)).rgb;
    const layer = texture(petalsMap,vec2(travelled.x.mul(3).add(travelled.y.mul(4)),
      travelled.y.mul(3).sub(travelled.x.mul(4))).div(20)).rgb;
    const banks = smoothstep(-.52,.58,swath.add(patch.mul(.38)));
    // Wind gathers the light upper layer in broken ribbons across the older petals.
    const ripple = mx_noise_float(vec3(travelled.x.mul(.83).add(swath.mul(3.1)),
      travelled.y.mul(.23).add(patch.mul(.58)),3.7));
    const crest = smoothstep(.02,.49,ripple.add(patch.mul(.32)).add(layer.r.mul(.27)));
    const tint = mix(vec3(.62,.39,.49),vec3(1.08,.94,.82),banks);
    const driftTint = mix(tint,vec3(1.18,1.12,1.02),crest.mul(.66));
    const fallen = mix(loose,layer,crest.mul(.73)).mul(driftTint)
      .mul(shelter.mul(.45).add(.55)).mul(U.rain.mul(-.24).add(1));
    const depth = local.x.negate();
    const across = local.z.add(APPROACH).abs();
    const avenue = smoothstep(5, 10, depth).mul(smoothstep(35, 41, depth).oneMinus());
    const edge = across.sub(depth.mul(.14)).add(patch.mul(.22));
    const path = smoothstep(.08, .65, edge).oneMinus().mul(avenue);
    const pathColor = rgb(0xad8066).mul(layer.r.mul(.54).add(.56));
    const slopeNormal = dFdx(positionWorld).cross(dFdy(positionWorld)).normalize();
    const diffuse = slopeNormal.dot(U.sunDir).mul(.34).add(.86);
    carpet.colorNode = outdoorFog(mix(fallen,pathColor,path.mul(.86))
      .mul(diffuse).mul(daylight).add(warm.mul(.35)));
    carpet.positionNode = positionLocal.add(vec3(railOffset(positionLocal.z,'flowerGarden'),
      relief(positionLocal.x,positionLocal.z),0));
    const compact = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches;
    const ground = new THREE.Mesh(gardenGrid(compact), receiveTrainShadow(carpet, 0.32));
    ground.position.y = GROUND;
    root.add(ground);

    root.add(hillRing(hills, { radius: 1700, groundY: GROUND, light: daylight, haze: .16, fog: .00017 }));

    const box = boxes();
    const face = surfaces(platformZ);
    const timberMat = painted(0x654937);
    timberMat.colorNode = outdoorFog(weathered(face.oak(oakMap), local, -.28).mul(vec3(.58, .51, .5))
      .mul(normalWorld.y.mul(.26).add(.74)).mul(face.foot(-.28)).mul(daylight.add(warm.mul(2))));
    const limestone = weathered(face.stone(stoneMap), local, -.78);
    const stone = painted(0x998a72);
    stone.colorNode = outdoorFog(limestone.mul(.72).mul(daylight.mul(shadeLight).add(warm)));
    const paving = painted(0xb5a68c);
    paving.colorNode = outdoorFog(wetFloor(limestone.mul(vec3(1.02, 1.11, 1.25)).mul(daylight.mul(shadeLight).add(warm.mul(1.45))), limestone));
    receiveTrainShadow(paving);
    const foliage = painted(0x406744, .09);
    foliage.side = THREE.DoubleSide;
    const vein = smoothstep(.0, .035, uv().x.sub(.5).abs()).oneMinus();
    const leafTone = mix(rgb(0x233d22), rgb(0x799348), uv().y);
    foliage.colorNode = outdoorFog(leafTone.add(vein.mul(.065)).mul(normalWorld.y.abs().mul(.55).add(.48))
      .mul(daylight.mul(shadeLight).add(warm.mul(.28))));
    sleepers = railway(root, 'flowerGarden', oakMap, stoneMap);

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
      if (rose) pose.scale.setScalar(.042 + random() * .04);
      else pose.scale.set(.046 + random() * .052, .036, .09 + random() * .097);
      pose.updateMatrix();
      (rose ? roses : leaves).push(pose.matrix.clone());
    };
    for (const x of [-5.72, -3.38]) {
      for (const z of POSTS) {
        box(platform, stone, x, -.47, z, .4, .36, .4); // 주춧돌
        beam(x, .9, z, .18, 2.4, .18);
        for (const side of [-1, 1]) beam(x, 1.78, z + side * .36, .1, .1, .82, -side * Math.PI / 4); // 버팀목
        for (let i = 0; i < 36; i++) { // 기둥을 감아 오르는 덩굴과 장미
          const turn = i * .49 + z;
          sprig(x + Math.cos(turn) * .15, -.2 + i * .067, z + Math.sin(turn) * .15);
          if (i % 3 === 1) sprig(x + Math.cos(turn + .6) * .22, -.2 + i * .067, z + Math.sin(turn + .6) * .22, true);
        }
      }
      beam(x, 2.16, -4, .2, .2, 16.6);
    }
    for (let i = 0; i <= 26; i += 2) beam(-4.55, 2.31, -12.06 + i * .62, 3.1, .09, .11); // 아치 하부의 가로보
    for (const end of [-12.1, 4.1]) { // 지붕 양끝에 얹힌 덩굴 더미
      for (let i = 0; i < 125; i++) sprig(-3.1 - random() * 2.9, 2.42 - random() ** 3 * .6, end + (random() - .5) * 2.4, i % 3 === 0);
    }
    for (let i = 0; i < 80; i++) sprig(-3.36 + (random() - .5) * .3, 2.34 - random() ** 2 * .4, -11.6 + i * .19 + random() * .4, i % 4 === 0); // 처마를 따라 듬성듬성

    const trim = fittings(platform, owned, -.645, oakMap);
    gardenVault(platform, trim);
    trim.sign('벚꽃정원', '#753848', 'flower', -5.72, 1.58, .55, 1.74, 2.08);
    for (const z of [-9, -4, 1]) {
      trim.arch(trim.iron, -3.38, 2.17, z, 5, .52, .035);
      trim.arch(trim.gold, -3.38, 2.17, z, 4.95, .44, .012);
      for (const side of [-1, 1]) {
        trim.bar(trim.iron, -3.38, 2.61, z + side * 1.94, .049, .32, .049);
      }
      trim.seat(-5.05, z);
      const shadow = shade(4.3, 8, .43);
      shadow.position.set(-4.32, -.634, z);
      platform.add(shadow);
      for (let i = 0; i < 12; i++) beam(-5.72, .06, z + (i - 5.5) * .38, .05, 1.36, .05);
    }
    for (const y of [.68, .8]) beam(-5.72, y, -4, .1, .08, 15);
    for (const z of POSTS) for (const x of [-5.72, -3.38]) {
      trim.contact(x, z, .96, .96);
      for (const y of [.4, 2.62]) {
        trim.bar(trim.iron, x, y, z, .226, .11, .226);
        trim.bar(trim.gold, x, y + .055, z, .234, .018, .234);
      }
    }
    trim.bar(0x786954, -2.2, .003, -4, .025, .006, 24);


    const glass = new THREE.MeshBasicNodeMaterial();
    glass.colorNode = outdoorFog(lampGlass(rgb(0xffc478)));
    for (const z of LAMPS) {
      beam(-3.38, 1.93, z, .03, .26, .03);
      trim.lanternFrame(-3.38, 1.66, z, .26, .21);
      box(platform, glass, -3.38, 1.66, z, .26, .21, .26);
    }

    chime(platform, 'flowerGarden', -3.38, 2.08, -.22);
    trim.trunk(-4.98, -1.01);
    trim.finish(color => color.mul(shadeLight).add(warm.mul(.12)));
    const heap = (geometry: THREE.BufferGeometry, mat: THREE.Material, poses: THREE.Matrix4[]) => {
      const mesh = new THREE.InstancedMesh(geometry, mat, poses.length);
      poses.forEach((pose, i) => mesh.setMatrixAt(i, pose));
      (poses === timber ? platform : flowerDetails).add(mesh);
    };
    platform.add(flowerDetails);
    heap(new THREE.BoxGeometry(), timberMat, timber);
    // Fold the two sides along the midrib and curl the tip.
    const leaf = new THREE.PlaneGeometry(2, 2, 2, 6);
    const points = leaf.attributes.position;
    for (let i = 0; i < points.count; i++) {
      const t = points.getY(i), u = points.getX(i);
      const width = Math.cos(t * Math.PI / 2) * (1 - t * .28);
      points.setXYZ(i, u * width, Math.abs(u) * width * .57 - t * t * .68, t);
    }
    leaf.computeVertexNormals();
    heap(leaf, foliage, leaves);
    const rosePetals: THREE.Matrix4[] = [];
    for (const stem of roses) for (let i = 0; i < 9; i++) {
      const turn = i * 2.4, r = i < 5 ? .5 : .23;
      pose.position.set(Math.cos(turn) * r, i < 5 ? 0 : .25, Math.sin(turn) * r);
      pose.rotation.set(0, -turn, i < 5 ? .5 : 1.13, 'YXZ');
      pose.scale.set(.62, .127, .46);
      pose.updateMatrix();
      rosePetals.push(stem.clone().multiply(pose.matrix));
    }
    pose.rotation.order = 'XYZ';
    const blossom = painted(0xffc7db, .2);
    blossom.colorNode = outdoorFog(mix(rgb(0x982c48), rgb(0xffdae0), uv().y)
      .mul(daylight.add(warm.mul(.32))));
    heap(new THREE.SphereGeometry(1, 7, 4), blossom, rosePetals);

    // 창에서 보이는 나무는 가까이 두되, 외부 카메라와 열차 사이에서는 가린다.
    const outward = smoothstep(-.5, 4, positionWorld.x.abs().sub(cameraPosition.x.abs()));
    const sameSide = smoothstep(0, 3, positionWorld.x.mul(cameraPosition.x));
    const view = mix(1, outward, sameSide);
    const depthFade = smoothstep(180, 354, positionWorld.z.abs()).oneMinus();
    for (const card of cards) {
      card.wrapS = card.wrapT = THREE.ClampToEdgeWrapping;
      const tree = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide, alphaTest: .34 });
      const variety = attribute('variety','vec3');
      const image = texture(card,vec2(mix(uv().x,uv().x.oneMinus(),variety.x),uv().y));
      const canopy = smoothstep(.18, .53, uv().y);
      const bloom = mix(vec3(1.08,.60,.76),vec3(1.22,1.02,1.05),variety.y);
      const tint = mix(vec3(.71,.63,.65),bloom,canopy).mul(variety.z.mul(.23).add(.86));
      const moon = vec3(.084, .036, .063).mul(U.day.oneMinus()).mul(canopy);
      // Keep the photograph's fine shadows and add a broad sun-facing lobe.
      const face = cameraPosition.xz.sub(positionWorld.xz);
      const front = face.div(face.length().max(.1));
      const sideLight = vec2(front.y,front.x.negate()).dot(U.sunDir.xz);
      const flank = uv().x.sub(.5).mul(2);
      const crownLight = sideLight.mul(flank).mul(.29)
        .add(uv().y.sub(.63).mul(.48)).sub(flank.mul(flank).mul(.13));
      const direct = U.day.mul(U.rain.mul(-.72).add(1));
      const shape = crownLight.mul(canopy).mul(direct).add(1)
        .mul(smoothstep(.045,.25,uv().y).mul(.32).add(.68));
      tree.colorNode = outdoorFog(image.rgb.mul(tint).mul(shape).mul(daylight.add(moon)).add(warm.mul(.24)));
      tree.opacityNode = image.a.mul(view).mul(depthFade);
      const geometry = new THREE.PlaneGeometry(9.8, 6.4, 6, 5).translate(0, 3.2, 0);
      // Pivot each crown around its trunk, including the bend at the root only.
      const count = COUNT.high / cards.length * TILES;
      geometry.setAttribute('variety',new THREE.InstancedBufferAttribute(new Float32Array(count*3),3));
      geometry.setAttribute('treeScale', new THREE.InstancedBufferAttribute(new Float32Array(count), 1));
      const dx = positionGeometry.x.mul(attribute('treeScale', 'float'));
      const base = positionLocal.sub(vec3(dx,0,0));
      const world = modelWorldMatrix.mul(vec4(base,1));
      const bend = railOffset(world.z, 'flowerGarden');
      const toward = cameraPosition.xz.sub(world.xz).sub(vec2(bend,0));
      const right = vec2(toward.y,toward.x.negate()).div(toward.length().max(.01));
      const limit = attribute('treeScale', 'float').mul(61).add(207);
      const sink = smoothstep(limit.sub(105),limit,world.z.abs()).mul(10);
      // A shallow rounded crown keeps the trunk and its shadow anchored.
      const crown = smoothstep(.18,.6,uv().y).mul(smoothstep(.73,1,uv().y).oneMinus());
      const bulge = flank.mul(flank).oneMinus().mul(crown).mul(.67)
        .mul(attribute('treeScale','float')).mul(smoothstep(16,48,toward.length()).oneMinus());
      const lean = variety.z.sub(.5).mul(.21).mul(positionGeometry.y).mul(attribute('treeScale', 'float'));
      const offset = right.mul(dx.add(lean)).add(vec2(right.y.negate(),right.x).mul(bulge));
      tree.positionNode = base.add(vec3(bend.add(offset.x),relief(world.x,world.z).sub(sink),offset.y));
      const grove = new THREE.InstancedMesh(geometry, tree, count);
      trees.push(grove);
      beds.add(grove);
    }
    seed = 137;
    // Stagger the two groves. Even the lowest tier samples the full length.
    for (let i = 0; i < COUNT.high; i++) {
      const side = i % 2 ? -1 : 1;
      const slot = Math.floor(i / 2);
      const z = (slot * 91.68 + random() * 4.3 + side * 17 + TILE) % TILE;
      const wave = Math.sin(z * Math.PI * 8 / TILE + side * 1.8);
      const pocket = Math.sin(z * Math.PI * 14 / TILE - side);
      const edge = 10 + 4 * wave + 3 * pocket + random() * 4;
      const band = slot < 28 ? 0 : slot < 56 ? 1 : slot % 3 + 2;
      const x = side * (Math.max(side > 0 ? 9 + random()*3 : 8, edge) + band * (7 + random() * 5) + random() * band);
      // Permute each block of four so each quality tier keeps balanced instance counts.
      const turn = (Math.floor(slot / 4) * 3 + (side < 0 ? 2 : 0)) % trees.length;
      const tree = trees[(slot + turn) % trees.length];
      const scale = (.77 + random() * .51) * (1 + band * .12);
      pose.rotation.set(0,0,0);
      const spread = scale * (.82 + random()*.36);
      const mirror = random() < .5 ? 0 : 1;
      const hue = random(), value = random();
      pose.scale.set(spread, scale, spread);
      for (let tile = 0; tile < TILES; tile++) {
        const index = (Math.floor(i / 8) * 2 + i % 2) * TILES + tile;
        pose.position.set(x, GROUND - .36 * scale, z + (tile - Math.floor(TILES / 2)) * TILE);
        pose.updateMatrix();
        tree.setMatrixAt(index, pose.matrix);
        tree.geometry.getAttribute('treeScale').setX(index, spread);
        tree.geometry.getAttribute('variety').setXYZ(index,mirror,hue,value);
      }
    }

    shadows = treeShade(trees, GROUND, 10);
    shadows.geometry.dispose();
    shadows.geometry = new THREE.PlaneGeometry(10,8.7,5,5).rotateX(-Math.PI/2);
    const shadowMat = shadows.material as THREE.MeshBasicNodeMaterial;
    // A dense contact shadow under the trunk, softer broken light under the flowers.
    const radius = uv().sub(.5).length();
    const contact = smoothstep(.03,.21,radius).oneMinus();
    const dapple = mx_noise_float(vec3(travelled.mul(1.35),1.2));
    const away = uv().sub(.5).add(U.sunDir.xz.mul(vec2(.12,-.14)).mul(U.day));
    const canopyShade = smoothstep(.06,.43,away.length().add(dapple.mul(.08))).oneMinus()
      .mul(smoothstep(.42,.5,radius).oneMinus());
    const flecks = smoothstep(-.28,.52,dapple.add(patch.mul(.6))).mul(.31).add(.32);
    shadowMat.opacityNode = contact.mul(.44).add(canopyShade.mul(flecks).mul(1.19)).min(.83)
      .mul(U.day.mul(.48).add(.52)).mul(U.rain.mul(-.32).add(1))
      .mul(smoothstep(150,245,positionWorld.z.abs()).oneMinus());
    opening = groveOpening([...trees, shadows], TILE, LOOP / 2);
    beds.add(shadows);
    // 길을 따라 바람에 흩어지는 꽃잎. 객실 안으로 들어오지 않게 선로 바깥에 둔다.
    const petal = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
    // 꼭짓점마다 순환하면 경계에서 꽃잎이 길게 늘어난다. 중심만 순환시킨다.
    const center = attribute('petalCenter', 'vec3');
    const phase = center.x.mul(4).add(breeze.mul(1.6));
    const fall = center.y.sub(breeze.mul(.74)).div(6).fract();
    const along = center.z.sub(U.offset).add(24).div(48).fract().mul(48).sub(24);
    petal.positionNode = positionLocal.add(vec3(center.x.add(sin(phase).mul(.62)), fall.mul(6).add(GROUND), along));
    const glint = smoothstep(.88, 1, sin(phase.add(fall.mul(12)))).mul(U.approach);
    const blush = rgb(0xffcbda).mul(daylight.add(vec3(.12,.045,.08))).mul(sin(phase).mul(.23).add(.96));
    petal.colorNode = outdoorFog(blush.add(rgb(0xffe7eb).mul(glint.mul(2.4))));
    petals = new THREE.InstancedMesh(new THREE.CircleGeometry(.035, 6), petal, PETALS.high);
    petals.frustumCulled = false;
    const centers = new THREE.InstancedBufferAttribute(new Float32Array(PETALS.high * 3), 3);
    petals.geometry.setAttribute('petalCenter', centers);
    pose.position.set(0, 0, 0);
    for (let i = 0; i < PETALS.high; i++) {
      centers.setXYZ(i, (i % 2 ? -1 : 1) * (2.7 + random() * 13), random() * 6, random() * 48);
      pose.rotation.set(random() * 3, random() * 3, random() * 3);
      pose.scale.set(.52, .65 + random() * .55, 1);
      pose.updateMatrix();
      petals.setMatrixAt(i, pose.matrix);
    }
    const shadowZ = modelWorldMatrix.mul(vec4(positionLocal,1)).z;
    shadowMat.positionNode = positionLocal.add(vec3(railOffset(shadowZ,'flowerGarden'),
      relief(positionLocal.x,shadowZ),0));
    root.add(petals);
    setQuality(tier);
  }

  return {
    root, setQuality,
    async load(q, onProgress) {
      if (started || disposed) throw new Error('Flower garden station unavailable');
      started = loading = true;
      setQuality(q);
      try {
        const maps = await loadTextures(['flower-garden-far-hills-day', 'sky-night', 'clouds-day', 'station-oak', 'station-stone', 'route-palace', 'near-roses', ...TREES], owned);
        if (disposed) throw new DOMException('Station disposed during load', 'AbortError');
        const petalsMap = petalCarpet();
        owned.add(petalsMap);
        build(maps[0], maps[1], maps[2], petalsMap, maps[3], maps[4], maps.slice(7));
        foothills(platform, petalsMap, daylight, -39, GROUND, 92, 35, 1.2);
        landmark(platform, maps[5], -47, 65, GROUND - .26, 'palace');
        foreground(platform, maps[6], [-1, 1].flatMap(side =>
          [0, 1, 2].map(i => [
            -12 - i * 4.5, -APPROACH + side * (5 + i * 2.8),
            side * (5.7 + .13 * i), GROUND - .18, -side * 1.02,
          ] as const)), .68);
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
    update(state, dt) {
      breeze.value += dt * (.6 + Math.min(state.windSpeed ?? 0, 12) * .08);
      const distance = state.progress * LOOP;
      opening?.(distance);
      platformZ.value = platform.position.z = LOOP / 2 - distance;
      if (palace) palace.rotation.y = Math.atan2(-palace.position.x, -platform.position.z - palace.position.z);
      flowerDetails.visible = Math.abs(platform.position.z) < 125;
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

import { bridgeTrim, distantArch, fasteners, tieCoverage } from './railway';
import { stationEntrance } from './architecture';
import { chime } from './chimes';
import { foreground, landmark } from './landmarks';
import { shelterLight, weathered, platformLamp, wetFloor } from './stationLight';
import { surfaces } from './surfaces';
import { fittings, shade } from './details';
import * as THREE from 'three/webgpu';
import {
  abs, attribute, cameraPosition, cos, dot, float, fract, length, mix, mx_noise_float, normalWorld, normalize, positionGeometry, positionLocal, positionWorld,
  sin, smoothstep, step, texture, time, uniform, uv, vec2, vec3,
} from 'three/tsl';
import type { Quality, StationScene } from '../../types';
import { CLOUD_DUSK, CLOUD_NIGHT, cloudCards, cloudMoonlight, rainbowMaterial } from '../../shaders/cloudSea';
import { U } from '../../shaders/env';
import { outdoorFog, skyMaterial } from '../../shaders/sky';
import { farTies, rgb, toon } from '../../shaders/toon';
import { LOOP, quality as currentQuality, setQuality as setEnvQuality, shared } from '../env';
import { disposeTree, gltfLoader, loadTexture, releaseDraco, texUrl, useDraco } from '../loader';
import { receiveHeadlamp, receiveTrainShadow } from '../trainLighting';
import bridgeUrl from './cloudViaduct.glb?url';
import lighthouseUrl from './cloudLighthouse.glb?url';

const BEAM_PITCH = .255;
const SPAN = 24;
const RAIL_Y = -.83;
const SLEEPER_GAP = .75;
const RAIN_SITES = [[-50, 10], [-72, 35], [-86, -41], [-123, -9], [63, 26]] as const;
const WAVE = 2 * Math.PI / LOOP;
const MAX_HEADING = 40 * Math.PI / 180;
const LATERAL = Math.sin(MAX_HEADING);
const SLOWDOWN = 1 - Math.cos(MAX_HEADING);
const ADVANCE = 1 - 10 / 32 * SLOWDOWN;
const SPANS = 2 * LOOP / SPAN;
const tangentX = (angle: number) => LATERAL * Math.sin(angle) ** 3;
const tangentZ = (angle: number) => 1 - SLOWDOWN * Math.sin(angle) ** 6;
const trackX = (angle: number) => LATERAL / WAVE * (2 / 3 - Math.cos(angle) + Math.cos(angle) ** 3 / 3);
// The linear advance keeps the railway open; this periodic term smooths its speed through curves.
const forwardRipple = (angle: number) => SLOWDOWN / WAVE *
  (15 / 64 * Math.sin(2 * angle) - 3 / 64 * Math.sin(4 * angle) + Math.sin(6 * angle) / 192);
export const skyYaw = (progress: number) => {
  const angle = (progress - .5) * LOOP * WAVE;
  return -Math.atan2(tangentX(angle), tangentZ(angle));
};
const { clamp: limit, smoothstep: ease, lerp } = THREE.MathUtils;
// Hide the geometry ends in the distance. Use train-relative distance so orbiting never moves the fade.
const trackVisibility = smoothstep(1280, 2070, length(positionWorld.xz)).oneMinus();

function trackMesh(source: THREE.BufferGeometry, material: THREE.Material, count: number, spacing: number, skip = 0) {
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.index = source.index;
  for (const name of Object.keys(source.attributes)) geometry.setAttribute(name, source.getAttribute(name));
  const offsets = Float32Array.from({ length: count }, (_, i) => (i - Math.floor(count / 2) + (i < count/2 ? -skip : skip)) * spacing);
  geometry.setAttribute('spanZ', new THREE.InstancedBufferAttribute(offsets, 1));
  geometry.instanceCount = count;
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  return mesh;
}

function rail(side: number, track: THREE.Node<'vec3'>, orbit: THREE.Node<'vec4'>) {
  const line = new THREE.LineCurve3(new THREE.Vector3(side * .72, RAIL_Y - .055, -LOOP),
    new THREE.Vector3(side * .72, RAIL_Y - .055, LOOP));
  const material = receiveHeadlamp(toon({ albedo: mix(rgb(0x61483a), rgb(0xb3b5b2), normalWorld.y.max(0)), continuous: true, gloss: .47, shininess: 52, glossColor: rgb(0xdfe6ff), outdoor: true, lamps: [] }));
  material.positionNode = trackPosition(track, orbit);
  material.alphaHash = true;
  material.opacityNode = trackVisibility;
  const mesh = new THREE.Mesh(new THREE.TubeGeometry(line, 1600, .055, 6), material);
  mesh.frustumCulled = false;
  return mesh;
}

// The cubed sine flattens the tangent at the platform. Evaluate the same curve for every span vertex.
function trackPosition(track: THREE.Node<'vec3'>, orbit: THREE.Node<'vec4'>, spacing?: number) {
  const p = positionLocal;
  const distance = spacing ? p.z.add(attribute('spanZ', 'float')).sub(fract(U.offset.div(spacing)).mul(spacing)) : p.z;
  const angle = track.x.add(distance.mul(WAVE));
  const s = sin(angle), c = cos(angle);
  const lateral = s.mul(s).mul(s).mul(LATERAL);
  const forward = float(1).sub(lateral.mul(lateral).mul(SLOWDOWN / (LATERAL * LATERAL)));
  const normal = normalize(vec2(forward, lateral.negate()));
  const x = c.mul(c).mul(c).div(3).sub(c).add(2 / 3).mul(LATERAL / WAVE).sub(track.y);
  const z = distance.mul(ADVANCE).add(sin(angle.mul(2)).mul(15 / 64).sub(sin(angle.mul(4)).mul(3 / 64))
    .add(sin(angle.mul(6)).div(192)).mul(SLOWDOWN / WAVE)).sub(track.z);
  const point = vec2(x, z).add(normal.mul(p.x));
  return vec3(point.x.mul(orbit.z).add(point.y.mul(orbit.w)), p.y, point.y.mul(orbit.z).sub(point.x.mul(orbit.w)));
}

function paintedLayer(image: THREE.Texture, radius: number, bottom: number, height: number, cloud = false) {
  image.wrapT = THREE.ClampToEdgeWrapping;
  const art = image.image as { width: number; height: number };
  const repeats = Math.max(1, Math.round(2 * Math.PI * radius * art.height / (height * art.width)));
  const coord = uv();
  const sample = texture(image, vec2(coord.x.mul(repeats).add(.23), coord.y));
  const night = sample.rgb.mul(cloud ? CLOUD_NIGHT : vec3(.15, .25, .48));
  const dusk = sample.rgb.mul(cloud ? CLOUD_DUSK : vec3(.98, .51, .41));
  let color = mix(mix(night, sample.rgb, U.day), dusk, U.dusk.mul(.73));
  if (cloud) color = color.add(cloudMoonlight(sample.rgb));
  color = mix(color, U.horizon, U.rain.mul(cloud ? .53 : .35));

  const material = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, alphaTest: .35 });
  material.colorNode = outdoorFog(color, .00012);
  material.opacityNode = sample.a;
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, height, 128, 1, true), material);
  mesh.position.y = bottom + height / 2;
  return mesh;
}

function createRain() {
  const count = 3900;
  const vertices: number[] = [];
  const seed = THREE.MathUtils.seededRandom;
  seed(409);
  for (let i = 0; i < count; i++) {
    const a = seed() * Math.PI * 2, r = 18 + Math.sqrt(seed()) * 140;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    const phase = seed();
    vertices.push(x, phase, z, x + .11, phase + 2, z);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  const clock = uniform(0), strength = uniform(0);
  const p = positionLocal;
  const tail = step(1, p.y).mul(1.45);
  // Both vertices share the phase; the second endpoint hangs below the first.
  const fall = fract(p.y.sub(clock));
  const mat = new THREE.LineBasicNodeMaterial({ transparent: true, depthWrite: false });
  mat.positionNode = vec3(p.x.add(fall.mul(U.wind).mul(.8)), fall.mul(64).sub(81).sub(tail), p.z);
  mat.colorNode = outdoorFog(mix(rgb(0x516991), rgb(0xaed9f7), U.day));
  mat.opacityNode = smoothstep(0, .12, fall).mul(smoothstep(1, .91, fall)).mul(strength);
  const lines = new THREE.LineSegments(geo, mat);
  lines.frustumCulled = false;

  const curtain = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide });
  curtain.colorNode = outdoorFog(mix(rgb(0x496889), rgb(0xa6d0ea), U.day), .0012);
  const st = uv(), x = st.x;
  const streak = mx_noise_float(vec3(x.mul(54), st.y.mul(2).add(time.mul(2.7)), positionWorld.z.mul(.04)));
  curtain.opacityNode = smoothstep(.0, .28, x).mul(smoothstep(1, .73, x))
    .mul(smoothstep(.0, .22, st.y)).mul(smoothstep(1, .83, st.y))
    .mul(streak.mul(.42).add(.32)).mul(strength);
  const curtains = new THREE.Group();
  const sheet = new THREE.PlaneGeometry(32, 66);
  for (const [x, z] of RAIN_SITES) {
    const squall = new THREE.Mesh(sheet, curtain);
    squall.position.set(x, -63, z);
    squall.rotation.y = Math.atan2(-x, -z);
    curtains.add(squall);
  }
  return { lines, curtains, clock, strength, count };
}

function createBolt() {
  const points: THREE.Vector3[] = [];
  for (let i = 0; i <= 12; i++) points.push(new THREE.Vector3(Math.sin(i * 7.5) * 2 + i * .5, -i * 5, Math.cos(i * 3.8) * 2.2));
  const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  const flash = uniform(0);
  mat.colorNode = rgb(0xb8d6ff).mul(flash.mul(3.2));
  mat.opacityNode = flash;
  const bolt = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 36, .19, 5), mat);
  bolt.position.set(-93, -16, -66);
  bolt.visible = false;
  return { bolt, flash };
}

// Lamp power is independent of camera direction. Fog reveals the beam but
// shortens its useful range. Diffuse daylight washes it out in clear weather.
export function beaconLight(day: number, fog: number, rain: number, distance: number) {
  const air = Math.max(fog, rain * .56);
  const power = Math.max(1 - day, air * .78) * (1 - ease(distance, 145, 310));
  return { power, scattering: power * (.12 + .16 * air), range: 122 - 48 * air };
}

export function createCloudSea(): StationScene {
  const root = new THREE.Group();
  const panorama = new THREE.Group();
  // Train position in the cloud field, then the cosine and sine of the inverse heading.
  const orbit = uniform(new THREE.Vector4(0, 0, 1, 0));
  const track = uniform(new THREE.Vector3());
  const localCamera = new THREE.Vector3();
  const owned = new Set<THREE.Texture>();
  let clouds: ReturnType<typeof cloudCards> | undefined;
  const rain = createRain();
  const rainbow = rainbowMaterial();
  const bow = new THREE.Mesh(new THREE.PlaneGeometry(82, 54).translate(0, 15, 0), rainbow.material);
  bow.position.set(-94, -46, -16);
  bow.rotation.y = 1.06;
  const { bolt, flash } = createBolt();
  const fade = uniform(0), beaconOpacity = uniform(0);
  const bank = uniform(0);
  const range = uniform(122), lens = uniform(0), lampPower = uniform(0);
  const viewer = new THREE.Vector3();
  let lighthouse: THREE.Group | undefined;
  let clock: ReturnType<typeof stationClock> | undefined;
  let beacon: THREE.Group | undefined;
  let glowSprite: THREE.Sprite | undefined;
  let sky: THREE.Mesh<THREE.SphereGeometry, THREE.MeshBasicNodeMaterial> | undefined;
  let skyTextures: Parameters<typeof skyMaterial>[1];
  let lowSky = false, started = false, disposed = false;
  let fresh = true;
  let elapsed = 0, flashAge = 8, drift = 0, cloudY = 0;

  panorama.add(rain.lines, rain.curtains, bow, bolt);
  root.add(panorama, rail(-1, track, orbit), rail(1, track, orbit));

  function mist(material: THREE.MeshBasicNodeMaterial) {
    const distance = length(positionWorld.sub(cameraPosition));
    const haze = smoothstep(7, 86, distance).mul(bank);
    const cloudLight = mix(rgb(0x546783), rgb(0xcbd5df), U.day);
    material.colorNode = mix(material.colorNode as THREE.Node<'vec3'>, cloudLight, haze);
    return material;
  }

  function setQuality(quality: Quality) {
    if (disposed) return;
    setEnvQuality(quality);
    const next = currentQuality.value;
    const low = next === 'low';
    clouds?.setQuality(next);
    rain.lines.geometry.setDrawRange(0, 2 * (low ? 1150 : rain.count));
    if (sky && low !== lowSky) {
      sky.material.dispose();
      sky.material = mist(skyMaterial(next, skyTextures));
      lowSky = low;
    }
  }

  function dispose() {
    disposed = true;
    root.traverse(o => { if (o instanceof THREE.InstancedMesh) o.dispose(); });
    disposeTree(root);
    root.clear();
    owned.forEach((t) => t.dispose());
    owned.clear();
    clock = undefined;
    glowSprite = undefined;
    clouds = lighthouse = beacon = sky = skyTextures = undefined;
  }

  return {
    root,
    skyYaw,
    async load(quality, onProgress) {
      if (started || disposed) throw new Error('Cloud Sea station cannot be loaded again');
      started = true;
      useDraco();
      let bridgeSource: THREE.Object3D | undefined;
      try {
        const assets = ['cloud-sea-sky-night', 'clouds-day',
          'cloud-sea-far-peaks-day-2', 'cloud-sea-islands-day-2', 'cloud-sea-day-2',
          'cloud-sea-rock-cliff', 'cloud-sea-rock-moss', 'cloud-sea-stone-viaduct', 'station-stone', 'station-oak', 'station-bronze', 'route-citadel', 'near-rock',
          ...Array.from({ length: 6 }, (_, i) => `cloud-sea-puff-${i + 1}`)];
        // The Draco lease must outlast both decodes, even after a sibling fails or the slot is discarded.
        const [bridge, stop, ...images] = await Promise.allSettled([
          gltfLoader.loadAsync(bridgeUrl),
          gltfLoader.loadAsync(lighthouseUrl),
          ...assets.map((name) => loadTexture(texUrl(name)!, true, owned)),
        ] as const);
        if (bridge.status === 'fulfilled') bridgeSource = bridge.value.scene;
        if (stop.status === 'fulfilled') root.add(stop.value.scene);
        if (disposed) throw new DOMException('Cloud Sea load was disposed', 'AbortError');
        if (bridge.status === 'rejected') throw bridge.reason;
        if (stop.status === 'rejected') throw stop.reason;
        const textures = images.map((result) => {
          if (result.status === 'rejected') throw result.reason;
          return result.value;
        });
        onProgress?.(.65);
        if (disposed) throw new DOMException('Cloud Sea load was disposed', 'AbortError');
        skyTextures = { night: textures[0], clouds: textures[1] };
        sky = new THREE.Mesh(new THREE.SphereGeometry(2800, 64, 32), skyMaterial('high', skyTextures));
        sky.renderOrder = 1000;
        sky.frustumCulled = false;
        panorama.add(sky);
        const [, , peaks, islands, cloudBank, cliff, moss, viaduct, facade, oakMap, bronzeMap, city, rock, ...puffs] = textures;
        for (const puff of puffs) puff.wrapS = puff.wrapT = THREE.ClampToEdgeWrapping;
        clouds = cloudCards(puffs, RAIN_SITES, orbit, ADVANCE * LOOP);
        root.add(clouds.root);
        panorama.add(paintedLayer(peaks, 1530, -151, 330));
        // The closer cloud cylinder hides the rock bases below the horizon.
        panorama.add(paintedLayer(islands, 680, -115, 211));
        panorama.add(paintedLayer(cloudBank, 485, -61, 59, true));

        const palette: Record<string, number> = {
          stone: 0xa3917c, trim: 0xbfa37e, rock: 0x7c5a43, moss: 0x637644, roof: 0x75483e, wood: 0x503429,
        };
        const across = positionGeometry.x.abs();
        const paving = texture(viaduct, positionGeometry.xz.div(2.4)).rgb.mul(vec3(.88,.82,.77));
        const gravel = texture(cliff, positionGeometry.xz.mul(1.5)).rgb.mul(.57).add(rgb(0x362d25));
        const surfaceColor = mix(gravel, paving, smoothstep(1.18,1.52,across));
        const timber = texture(oakMap, positionGeometry.xz.mul(vec2(.34,1.7))).rgb.mul(vec3(.52,.4,.32)).add(rgb(0x291e16));
        const iron = toon({ albedo: rgb(0x554b43), outdoor: true, lamps: [], continuous: true });
        iron.positionNode = trackPosition(track, orbit, SLEEPER_GAP);
        const wood = receiveTrainShadow(toon({ albedo: timber, continuous: true, outdoor: true, lamps: [] }));
        wood.positionNode = trackPosition(track, orbit, SLEEPER_GAP);
        const sleeperGeometry = new THREE.BoxGeometry(2.4, .09, .23).translate(0, RAIL_Y - .15, 0);
        const sleepers = trackMesh(sleeperGeometry, wood, 640, SLEEPER_GAP);
        const cover = farTies(toon({ albedo: mix(gravel, timber, tieCoverage(positionGeometry.z.div(SLEEPER_GAP))),
          continuous: true, outdoor: true, lamps: [] }));
        cover.opacityNode = trackVisibility.mul(cover.opacityNode as THREE.Node<'float'>);
        cover.positionNode = trackPosition(track, orbit, SPAN);
        const far = trackMesh(new THREE.PlaneGeometry(2.4, SPAN, 1, 12).rotateX(-Math.PI / 2).translate(0, RAIL_Y - .1, 0), cover, SPANS, SPAN);
        far.renderOrder = -1;
        root.add(sleepers, far, trackMesh(fasteners(RAIL_Y), iron, 160, SLEEPER_GAP));
        const archShade = smoothstep(-12,-1.4,positionGeometry.y).mul(.32).add(.68);
        const masonryBase = texture(viaduct,uv().mul(.44)).rgb.mul(.65).mul(archShade);
        const stone = receiveTrainShadow(toon({ albedo: masonryBase, outdoor: true, continuous: true, lamps: [] }));
        const top = smoothstep(.55,.92,normalWorld.y).mul(smoothstep(-1.3,-1.04,positionGeometry.y));
        const trim = receiveTrainShadow(toon({ albedo: mix(bridgeTrim(cliff).mul(archShade),surfaceColor,top),
          outdoor: true, continuous: true, lamps: [] }));
        stone.positionNode = trim.positionNode = trackPosition(track, orbit, SPAN);
        stone.alphaHash = trim.alphaHash = true;
        stone.opacityNode = trim.opacityNode = trackVisibility;
        const nearSpans = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches ? 26 : SPANS;
        if (nearSpans < SPANS) {
          const farCount = SPANS - nearSpans;
          const deck = new THREE.BoxGeometry(6,.44,SPAN,1,1,4).translate(0,-1.23,0);
          root.add(trackMesh(distantArch(),stone,farCount,SPAN,nearSpans/2),
            trackMesh(deck,trim,farCount,SPAN,nearSpans/2));
        }
        bridge.value.scene.traverse((o) => {
          if (!(o instanceof THREE.Mesh)) return;
          const material = (o.material as THREE.Material).name === 'trim' ? trim : stone;
          root.add(trackMesh(o.geometry, material, nearSpans, SPAN));
        });

        const stopMats = new Map<string, THREE.MeshBasicNodeMaterial>();
        const surface = surfaces();
        const masonry = weathered(surface.stone(facade), positionLocal, -.43);
        // 회전하는 섬에 맞춰 해 방향도 역의 로컬 좌표로 변환한다.
        const sun = vec3(U.sunDir.x.mul(orbit.z).sub(U.sunDir.z.mul(orbit.w)), U.sunDir.y,
          U.sunDir.x.mul(orbit.w).add(U.sunDir.z.mul(orbit.z)));
        const canopySun = shelterLight(positionLocal, sun, {
          x: -9.55, z: -3, y: 2.64, width: 3.12, length: 10.2,
          posts: [[-8.45, -7.9], [-8.45, -4.65], [-8.45, -1.35], [-8.45, 1.9]],
        });
        const windows = [-6, -3, 0].map(z => {
          const d = positionLocal.sub(vec3(-10.62, 1.03, z)).mul(vec3(.66, .86, 1.38));
          return smoothstep(.3, 3.6, d.length()).oneMinus().pow(2);
        });
        const spill = rgb(0xffa351).mul(windows.reduce((a, b) => a.add(b))).mul(platformLamp().pow(2));
        const stationLight = (color: THREE.Node<'vec3'>) => color.mul(canopySun).add(spill.mul(.24));
        // 역의 로컬 좌표라 곡선 선로를 따라 회전해도 처마 밑 음영이 벽에 고정된다.
        const underRoof = smoothstep(-11.45, -10.95, positionLocal.x)
          .mul(smoothstep(-8.4, -7.7, positionLocal.x).oneMinus())
          .mul(smoothstep(4.6, 5.25, positionLocal.z.add(3).abs()).oneMinus())
          .mul(smoothstep(2.5, 2.74, positionLocal.y).oneMinus());
        const occlusion = underRoof.mul(.3).add(underRoof.mul(smoothstep(.9, 2.5, positionLocal.y)).mul(.43)).oneMinus();
        for (const [name, color] of Object.entries(palette)) {
          let albedo = rgb(color);
          if (name === 'rock' || name === 'moss') albedo = texture(name === 'rock' ? cliff : moss, uv().mul(name === 'rock' ? .1 : .29)).rgb;
          if (name === 'stone') albedo = masonry.mul(vec3(.79, .87, .98));
          if (name === 'trim') albedo = mix(rgb(color), masonry, .55);
          if (name === 'roof') albedo = surface.bronze(bronzeMap);
          if (name === 'wood') albedo = weathered(surface.oak(oakMap), positionLocal, -.43).mul(.44);
          const material = toon({ albedo, ao: name === 'stone' || name === 'trim' ? occlusion : undefined, outdoor: true, continuous: true, gloss: name === 'roof' ? .22 : 0, lamps: [] });
          if (name === 'stone' || name === 'trim' || name === 'wood') {
            const lit = stationLight(material.colorNode as THREE.Node<'vec3'>);
            material.colorNode = name === 'stone' ? wetFloor(lit, masonry) : lit;
          }
          stopMats.set(name, name === 'wood' ? receiveTrainShadow(material) : material);
        }
        const lamp = new THREE.MeshBasicNodeMaterial();
        const glassLight = mix(rgb(0xe4aa68), rgb(0xffe0aa), fract(positionLocal.y.mul(.18)));
        const reflected = mix(U.horizon, U.zenith, smoothstep(.25, 2.16, positionLocal.y)).mul(vec3(.11, .19, .24));
        // 창살 옆과 아치 상단은 어둡게, 등대 광원은 기존 밝기를 유지한다.
        const pane = fract(positionLocal.z.add(1.5).div(3)).sub(.5).abs().mul(3);
        const edge = smoothstep(.32, .69, pane).mul(.38).oneMinus();
        const lower = edge.mul(smoothstep(1.22, 2.2, positionLocal.y).mul(.42).oneMinus()).mul(1.32);
        const fan = smoothstep(2.84, 4.5, positionLocal.y).mul(.74).oneMinus().mul(1.04);
        const platform = mix(lower, fan, step(2.6, positionLocal.y)).mul(platformLamp().pow(2));
        const fresnelRings = positionLocal.y.mul(48).cos().mul(.11).add(.89);
        const lantern = lampPower.mul(3.6).add(lens.mul(1.8)).mul(fresnelRings);
        const intensity = mix(platform, lantern, step(8, positionLocal.y));
        lamp.colorNode = outdoorFog(reflected.add(glassLight.mul(intensity)), .0018);
        stopMats.set('lamp', lamp);
        for (const mat of stopMats.values()) {
          mat.colorNode = mix(mat.colorNode as THREE.Node<'vec3'>, U.horizon, fade);
        }
        stop.value.scene.traverse((o) => {
          if (!(o instanceof THREE.Mesh)) return;
          const exported = o.material as THREE.Material;
          o.material = stopMats.get(exported.name) ?? stopMats.get('trim')!;
          exported.dispose();
        });
        lighthouse = stop.value.scene;
        landmark(lighthouse, city, -185, 268, 7, 'citadel');
        foreground(lighthouse, rock, [[-93, -251, 28, -10, -.28], [-81, -138, -23, -8, .29]]);
        clock = stationClock(lighthouse);
        const quay = fittings(lighthouse, owned, -.43, oakMap);
        quay.sign('구름바다', '#193e50', 'star', -8.27, 1.78, .26, 2.14, 2.43);
        quay.bar(quay.iron, -8.35, 2.84, .26, .28, .09, 1.72);
        quay.seat(-7.72, -5.8);
        quay.seat(-7.72, .1);
        quay.fence(-10.22, -13.8, -8.2);
        quay.fence(-10.22, 2.4, 11.8);
        for (const side of [-1, 1]) {
          const wall = -3 + side * 4.55;
          for (const x of [-15.78, -14, -12.22]) {
            quay.bar(quay.iron, x, 1.64, wall, 1.16, 1.88, .15);
            quay.bar(0x577882, x, 1.64, wall + side * .08, 1, 1.7, .04);
            quay.bar(quay.iron, x, 1.64, wall + side * .115, .065, 1.73, .05);
            for (const y of [1.36, 1.93]) quay.bar(quay.iron, x, y, wall + side * .115, 1, .055, .05);
            quay.bar(0xaf916d, x, .66, wall, 1.44, .14, .45);
          }
        }
        for (const z of [-7.9, -4.65, -1.35, 1.9]) {
          quay.contact(-8.45, z, .82, .82);
          quay.bar(quay.iron, -8.45, 2.75, z, .32, .18, .32);
          quay.bar(quay.gold, -8.45, 2.64, z, .26, .055, .26);
        }
        for (const z of [-6, -3, 0]) {
          for (const side of [-1, 1]) quay.bar(quay.iron, -10.64, 1.58, z + side * .32, .07, 1.71, .042);
          quay.bar(quay.iron, -10.64, 1.21, z, .07, .04, 1.24);
        }
        // 겹 아치, 돌출 창턱, 주철 캐노피
        for (const z of [-6, -3, 0]) {
          quay.arch(quay.iron, -10.61, 2.05, z, 1.34, .49, .055);
          quay.arch(quay.gold, -10.6, 2.05, z, 1.55, .62, .029);
          for (const side of [-1, 1]) {
            quay.bar(quay.iron, -10.61, 1.39, z + side * .67, .115, 1.33, .105);
            quay.bar(quay.gold, -10.6, 2.05, z + side * .67, .16, .08, .2);
          }
          if (z !== -3) quay.bar(0x967961, -10.62, .68, z, .44, .13, 1.87);
        }
        for (const z of [-6.275, -3, .275]) {
          quay.arch(quay.iron, -8.45, 2.17, z, 3.26, .62, .062);
          quay.arch(quay.gold, -8.45, 2.17, z, 3.24, .49, .019);
        }
        quay.bar(quay.iron, -8.45, 2.84, -3, .22, .12, 10.1);
        quay.arch(quay.iron, -10.49, 3.32, -3, 6.66, 1.61, .097);
        quay.arch(quay.gold, -10.45, 3.32, -3, 6.24, 1.42, .034);
        quay.arch(quay.iron, -10.47, 3.32, -3, 2.75, .87, .067);
        quay.bar(quay.iron, -10.49, 3.32, -3, .17, .13, 6.76);
        chime(lighthouse, 'cloudSea', -8.45, 2.36, -3);
        quay.trunk(-7.55, -1.52);
        stationEntrance(quay);
        quay.finish(stationLight);
        const awning = shade(4.2, 13, .63);
        awning.position.set(-8.74, -.415, -3);
        lighthouse.add(awning);

        beacon = new THREE.Group();
        beacon.position.copy(lighthouse.getObjectByName('Beacon')!.position);
        const beam = new THREE.MeshBasicNodeMaterial({
          transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
        });
        // The soft core is narrowest at the Fresnel lens. Drift is sampled in
        // world space so that the beam sweeps through haze instead of carrying it.
        const face = abs(dot(normalWorld, normalize(cameraPosition.sub(positionWorld))));
        const dust = mx_noise_float(positionWorld.mul(.135).add(vec3(U.drift.mul(.028),time.mul(.06),0)));
        const core = smoothstep(0, .96, face).pow(2);
        const falloff = smoothstep(0,1,positionLocal.x.div(range)).oneMinus().pow(2);
        beam.colorNode = mix(rgb(0xffb65f),rgb(0xffe6b7),core);
        beam.opacityNode = beaconOpacity.mul(falloff).mul(core).mul(dust.mul(.36).add(.95));
        const cone = new THREE.Mesh(new THREE.CylinderGeometry(.68, 21, 124, 36, 1, true)
          .rotateZ(Math.PI / 2).translate(62, 0, 0), beam);
        cone.rotation.z = -BEAM_PITCH;
        beacon.add(cone);

        const halo = new THREE.SpriteNodeMaterial({
          transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
        });
        const radius = uv().sub(.5).length().mul(2);
        const radial = radius.oneMinus().max(0);
        halo.colorNode = mix(rgb(0xff9947),rgb(0xffedc6),radial);
        halo.opacityNode = radial.pow(4).add(radial.pow(14).mul(2)).mul(lens);
        glowSprite = new THREE.Sprite(halo);
        glowSprite.scale.set(15,15,1);
        beacon.add(glowSprite);
        lighthouse.add(beacon);
        const materials = new Set<THREE.MeshBasicNodeMaterial>();
        root.traverse((o) => {
          if (o instanceof THREE.Mesh && o.material instanceof THREE.MeshBasicNodeMaterial) {
            materials.add(o.material);
          }
        });
        materials.forEach(mist);
        setQuality(quality);
        onProgress?.(1);
        if (disposed) throw new DOMException('Cloud Sea load was disposed', 'AbortError');
      } catch (error) {
        dispose();
        throw error;
      } finally {
        if (bridgeSource) disposeTree(bridgeSource);
        releaseDraco();
      }
    },
    setQuality,
    update(state, dt) {
      if (disposed) return;
      if (clock && lighthouse?.visible) clock(state.now);
      elapsed += dt;
      const offset = state.progress * LOOP;
      const z = LOOP / 2 - offset;
      const yaw = skyYaw(state.progress);
      panorama.rotation.y = yaw;
      const angle = -z * WAVE;
      const x = trackX(angle), ripple = forwardRipple(angle);
      const forward = ripple - z * ADVANCE;
      const c = Math.cos(yaw), s = Math.sin(yaw);
      track.value.set(angle, x, ripple);
      orbit.value.set(x, forward, c, s);
      if (lighthouse) {
        lighthouse.position.set(-x * c - forward * s, 0, x * s - forward * c);
        lighthouse.rotation.y = yaw;
        lighthouse.visible = Math.abs(z) < 720;
        fade.value = ease(Math.abs(z), 420, 710);
      }
      const cloudy = state.weather === 'cloudy';
      const storm = state.weather === 'storm';
      const wet = storm || state.weather === 'rain' || state.weather === 'snow';
      const amount = limit(state.intensity, 0, 1);
      const follow = fresh ? 1 : 1 - Math.exp(-dt / 12); // 날씨가 바뀌면 서서히. 역에 막 들어왔으면 바로
      fresh = false;
      bank.value = lerp(bank.value, cloudy ? .76 + .22 * amount : 0, follow);
      drift += dt * Math.max(0, state.windSpeed) * .52;
      cloudY = lerp(cloudY, cloudy ? 13 : wet ? -10 : 0, follow);
      if (clouds) {
        clouds.drift.value = drift;
        clouds.rise.value = cloudY;
      }
      U.fog.value = Math.max(U.fog.value, bank.value * .95);
      const pouring = Math.min(1, U.rain.value / .35) * (1 - U.snow.value); // 비는 서서히 오고 서서히 갠다 (scene/env.ts)
      rain.lines.visible = rain.curtains.visible = pouring > .01;
      rain.clock.value = (rain.clock.value + dt * (.65 + .73 * amount)) % 1;
      rain.strength.value = (.26 + amount * .36) * pouring;
      rainbow.opacity.value = (1 - ease(amount, .12, .56)) * U.day.value * .7 * pouring;
      bow.visible = rainbow.opacity.value > .005;
      if (bow.visible && shared.camera) {
        panorama.worldToLocal(localCamera.copy(shared.camera.position));
        bow.rotation.y = Math.atan2(localCamera.x - bow.position.x, localCamera.z - bow.position.z);
      }
      flashAge += dt;
      if (storm && flashAge > 3.4 && Math.random() < dt * (1.4 + amount)) {
        flashAge = 0;
        bolt.position.set(-60 - Math.random() * 80, -23, -20 - Math.random() * 104);
        bolt.rotation.y = Math.random() * Math.PI * 2;
      }
      flash.value = storm && flashAge < .54
        ? Math.exp(-flashAge * 7) * (.32 + .68 * Math.abs(Math.cos(flashAge * 26))) : 0;
      bolt.visible = flash.value > .1;
      if (clouds) clouds.stormLight.value = flash.value * .6;
      if (beacon && clouds) {
        const illumination = beaconLight(U.day.value, U.fog.value, U.rain.value, Math.abs(z));
        beacon.rotation.y = elapsed * .23 - 1.38;
        lampPower.value = illumination.power;
        beaconOpacity.value = illumination.scattering;
        lens.value = 0;
        range.value = illumination.range;
        beacon.visible = illumination.power > .002;
        clouds.strength.value = illumination.power * (1 - .58 * U.fog.value);
        if (beacon.visible) {
          const source = beacon.getWorldPosition(clouds.source.value);
          const direction = clouds.direction.value.set(Math.cos(BEAM_PITCH),-Math.sin(BEAM_PITCH),0)
            .applyAxisAngle(THREE.Object3D.DEFAULT_UP, yaw + beacon.rotation.y);
          viewer.copy(shared.camera?.position ?? root.position).sub(source).normalize();
          // Keep the halo on the near surface of the lantern even when it turns away.
          glowSprite?.position.copy(viewer).multiplyScalar(1.54)
            .applyAxisAngle(THREE.Object3D.DEFAULT_UP, -yaw - beacon.rotation.y);
          const focus = ease(direction.dot(viewer), .936, .998);
          lens.value = illumination.power * (.24 + focus * .94);
        }
      }
    },
    dispose,
  };
}


// Brass clock centred in the upper fanlight. The hands use the same simulation
// time as the cabin, including the preview time override.
function stationClock(parent: THREE.Object3D) {
  const clock = new THREE.Group();
  clock.position.set(-10.26, 3.47, -3);
  clock.rotation.y = Math.PI / 2;
  parent.add(clock);
  const rim = toon({ albedo: rgb(0xbd914f), lamps: [], outdoor: true, continuous: true });
  const dial = new THREE.MeshBasicNodeMaterial();
  dial.colorNode = outdoorFog(rgb(0xffe4af).mul(U.day.mul(.63).add(.29)));
  const ink = new THREE.MeshBasicNodeMaterial();
  ink.colorNode = outdoorFog(rgb(0x32271f));
  clock.add(new THREE.Mesh(new THREE.TorusGeometry(.51, .057, 8, 48), rim),
    new THREE.Mesh(new THREE.CircleGeometry(.5, 48), dial));
  const ticks = new THREE.InstancedMesh(new THREE.BoxGeometry(.023, .072, .018), ink, 12);
  for (let i = 0; i < 12; i++) {
    ticks.setMatrixAt(i, new THREE.Matrix4().makeRotationZ(i * Math.PI / 6)
      .multiply(new THREE.Matrix4().makeTranslation(0, .39, .02)));
  }
  clock.add(ticks);
  const hour = new THREE.Mesh(new THREE.BoxGeometry(.052, .31, .02).translate(0, .11, .04), ink);
  const minute = new THREE.Mesh(new THREE.BoxGeometry(.031, .43, .02).translate(0, .16, .065), ink);
  clock.add(hour, minute);
  return (now: Date) => {
    minute.rotation.z = -now.getMinutes() * Math.PI / 30;
    hour.rotation.z = -now.getHours() * Math.PI / 6 + minute.rotation.z / 12;
  };
}

import * as THREE from 'three/webgpu';
import {
  abs, attribute, cameraPosition, cos, dot, float, fract, length, mix, mx_noise_float, normalWorld, normalize, positionLocal, positionWorld,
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

function trackMesh(source: THREE.BufferGeometry, material: THREE.Material, count: number, spacing: number) {
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.index = source.index;
  for (const name of Object.keys(source.attributes)) geometry.setAttribute(name, source.getAttribute(name));
  const offsets = Float32Array.from({ length: count }, (_, i) => (i - Math.floor(count / 2)) * spacing);
  geometry.setAttribute('spanZ', new THREE.InstancedBufferAttribute(offsets, 1));
  geometry.instanceCount = count;
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  return mesh;
}

function rail(side: number, track: THREE.Node<'vec3'>, orbit: THREE.Node<'vec4'>) {
  const line = new THREE.LineCurve3(new THREE.Vector3(side * .72, RAIL_Y - .055, -LOOP),
    new THREE.Vector3(side * .72, RAIL_Y - .055, LOOP));
  const material = receiveHeadlamp(toon({ albedo: rgb(0xaaaab0), outdoor: true, lamps: [] }));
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
  const wood = receiveTrainShadow(toon({ albedo: rgb(0x493a30), outdoor: true, lamps: [] }));
  wood.positionNode = trackPosition(track, orbit, SLEEPER_GAP);
  const sleeperGeometry = new THREE.BoxGeometry(2.4, .09, .23).translate(0, RAIL_Y - .15, 0);
  const sleepers = trackMesh(sleeperGeometry, wood, 2400, SLEEPER_GAP);
  // 먼 쪽은 침목색 판으로 덮는다 (station.ts의 farTrack과 같은 것을 굽은 선로에 맞춰)
  const cover = farTies(new THREE.MeshBasicNodeMaterial());
  cover.colorNode = wood.colorNode;
  cover.opacityNode = trackVisibility.mul(cover.opacityNode as THREE.Node<'float'>);
  cover.positionNode = trackPosition(track, orbit, SPAN);
  const far = trackMesh(new THREE.PlaneGeometry(2.4, SPAN, 1, 12).rotateX(-Math.PI / 2).translate(0, RAIL_Y - .1, 0), cover, SPANS, SPAN);
  far.renderOrder = -1;
  const fade = uniform(0), beaconOpacity = uniform(0);
  const bank = uniform(0);
  let lighthouse: THREE.Group | undefined;
  let beacon: THREE.Group | undefined;
  let sky: THREE.Mesh<THREE.SphereGeometry, THREE.MeshBasicNodeMaterial> | undefined;
  let skyTextures: Parameters<typeof skyMaterial>[1];
  let lowSky = false, started = false, disposed = false;
  let fresh = true;
  let elapsed = 0, flashAge = 8, drift = 0, cloudY = 0;

  panorama.add(rain.lines, rain.curtains, bow, bolt);
  root.add(panorama, sleepers, far, rail(-1, track, orbit), rail(1, track, orbit));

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
    disposeTree(root);
    root.clear();
    owned.forEach((t) => t.dispose());
    owned.clear();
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
          'cloud-sea-rock-cliff', 'cloud-sea-rock-moss', 'cloud-sea-stone-viaduct', 'cloud-sea-facade',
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
        const [, , peaks, islands, cloudBank, cliff, moss, viaduct, facade, ...puffs] = textures;
        for (const puff of puffs) puff.wrapS = puff.wrapT = THREE.ClampToEdgeWrapping;
        clouds = cloudCards(puffs, RAIN_SITES, orbit, ADVANCE * LOOP);
        root.add(clouds.root);
        panorama.add(paintedLayer(peaks, 1530, -124, 194));
        // The closer cloud cylinder hides the rock bases below the horizon.
        panorama.add(paintedLayer(islands, 680, -83, 137));
        panorama.add(paintedLayer(cloudBank, 485, -61, 59, true));

        const palette: Record<string, number> = {
          stone: 0xa3917c, trim: 0xbfa37e, rock: 0x7c5a43, moss: 0x637644, roof: 0x75483e, wood: 0x503429,
        };
        const stone = receiveTrainShadow(toon({ albedo: texture(viaduct, uv().mul(.44)).rgb, outdoor: true, lamps: [] }));
        const trim = toon({ albedo: rgb(palette.trim), outdoor: true, lamps: [] });
        stone.positionNode = trim.positionNode = trackPosition(track, orbit, SPAN);
        stone.alphaHash = trim.alphaHash = true;
        stone.opacityNode = trim.opacityNode = trackVisibility;
        bridge.value.scene.traverse((o) => {
          if (!(o instanceof THREE.Mesh)) return;
          const material = (o.material as THREE.Material).name === 'trim' ? trim : stone;
          root.add(trackMesh(o.geometry, material, SPANS, SPAN));
        });

        const stopMats = new Map<string, THREE.MeshBasicNodeMaterial>();
        for (const [name, color] of Object.entries(palette)) {
          const image = name === 'rock' ? cliff : name === 'moss' ? moss : name === 'stone' ? facade : undefined;
          // 절벽은 커서 그림을 크게 깐다 (작으면 같은 무늬가 온 절벽에 깔린다). 외벽 그림은 밝아서 햇빛을 받으면 희게 날아간다
          let albedo = image ? texture(image, uv().mul(name === 'rock' ? .1 : .29)).rgb.mul(name === 'stone' ? .62 : 1) : rgb(color);
          if (name === 'roof') {
            const slopeLight = smoothstep(0, 1, normalWorld.y);
            albedo = mix(rgb(0x503039), rgb(0x9e6150), slopeLight);
          }
          const material = toon({ albedo, outdoor: true, lamps: [] });
          stopMats.set(name, name === 'wood' ? receiveTrainShadow(material) : material);
        }
        const lamp = new THREE.MeshBasicNodeMaterial();
        const glassLight = mix(rgb(0xe4aa68), rgb(0xffe0aa), fract(positionLocal.y.mul(.18)));
        lamp.colorNode = outdoorFog(glassLight.mul(U.lamp.mul(4).add(.16)), .0018);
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

        beacon = new THREE.Group();
        beacon.position.copy(lighthouse.getObjectByName('Beacon')!.position);
        const beam = new THREE.MeshBasicNodeMaterial({
          transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
        });
        beam.colorNode = rgb(0xffcf82);
        const face = abs(dot(normalWorld, normalize(cameraPosition.sub(positionWorld))));
        beam.opacityNode = beaconOpacity.mul(smoothstep(95, 0, positionLocal.x)).mul(smoothstep(0, .72, face));
        const cone = new THREE.Mesh(new THREE.CylinderGeometry(.55, 10.6, 96, 28, 1, true)
          .rotateZ(Math.PI / 2).translate(48, 0, 0), beam);
        cone.rotation.z = -.12;
        beacon.add(cone);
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
      const foggy = state.weather === 'fog';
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
      const pouring = Math.min(1, U.rain.value / .35); // 비는 서서히 오고 서서히 갠다 (scene/env.ts)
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
      if (beacon) {
        beacon.rotation.y = elapsed * .23 - 2.6;
        beaconOpacity.value = Math.max(1 - U.day.value, foggy ? .74 : 0) *
          (foggy ? .32 : .19) * (1 - fade.value);
        beacon.visible = beaconOpacity.value > .01;
      }
    },
    dispose,
  };
}

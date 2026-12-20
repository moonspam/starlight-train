import * as THREE from 'three/webgpu';
import {
  abs, dot, float, Fn, If, mix, normalWorld, positionWorld, reflectVector, roughness, shadow, smoothstep, uniform, vec3,
} from 'three/tsl';
import { U } from '../shaders/env';
import { rgb, sunAmount } from '../shaders/toon';
import type { Quality } from '../types';

type RGB = THREE.Node<'vec3'>;

export const trainSun = new THREE.DirectionalLight();
const center = new THREE.Vector3(0, 0, 4.5);
trainSun.target.position.copy(center);
trainSun.castShadow = true;
trainSun.shadow.mapSize.set(1024, 1024);
Object.assign(trainSun.shadow.camera, { left: -12, right: 12, top: 12, bottom: -12, near: 10, far: 38 });
trainSun.shadow.camera.updateProjectionMatrix();
trainSun.shadow.normalBias = 0.035;
trainSun.shadow.bias = -0.0006;
trainSun.shadow.autoUpdate = false;

const shadowEnabled = uniform(0);
const reflectionDetail = uniform(1);
export const trainExteriorView = uniform(0);
export const trainNightLight = uniform(0);
export const headlamp = new THREE.SpotLight(0xffe3ba, 0, 18, Math.PI / 8, 0.55);
const headDirection = uniform(new THREE.Vector3(0, 0, 1));
const headOrigin = uniform(headlamp.position);

export function aimHeadlamp() {
  headDirection.value.subVectors(headlamp.target.position, headlamp.position).normalize();
}
const sunShadow = shadow(trainSun);
const trainShadow = Fn(() => {
  const visibility = float(1).toVar();
  If(shadowEnabled.greaterThan(0), () => {
    visibility.assign(float(sunShadow as unknown as THREE.Node<'float'>));
  });
  return visibility;
})();
Object.assign(trainSun.shadow, { shadowNode: trainShadow });

const lastShadowDir = new THREE.Vector3();
export function updateTrainSun(tier: Quality, outside: boolean) {
  const dir = U.sunDir.value;
  const direct = U.day.value * (1 - U.tunnel.value) * (1 - U.cloud.value * 0.75) * (1 - U.rain.value * 0.9);
  trainSun.color.setRGB(1, 0.95 - U.dusk.value * 0.19, 0.85 - U.dusk.value * 0.31);
  trainSun.intensity = 3.8 * direct * THREE.MathUtils.smoothstep(dir.y, 0, 0.13);
  trainSun.position.copy(center).addScaledVector(dir, 24);
  const enabled = tier === 'high' && outside && dir.y > 0.025 && trainSun.intensity > 0.04;
  // 열차는 월드에 고정돼 있어 태양 방향이 바뀔 때만 맵을 다시 그린다.
  if (enabled && (!shadowEnabled.value || lastShadowDir.dot(dir) < 0.999999)) {
    trainSun.shadow.needsUpdate = true;
    lastShadowDir.copy(dir);
  }
  if (!enabled) trainSun.shadow.needsUpdate = false;
  shadowEnabled.value = Number(enabled);
  trainExteriorView.value = Number(outside);
  trainNightLight.value = outside ? Math.max(U.tunnel.value, 1 - THREE.MathUtils.smoothstep(U.day.value, 0.02, 0.35)) : 0;
  reflectionDetail.value = tier === 'low' ? 0 : 1;
}

export function disposeTrainShadow() {
  shadowEnabled.value = 0;
  trainExteriorView.value = 0;
  trainNightLight.value = 0;
  trainSun.shadow.needsUpdate = false;
  sunShadow.dispose();
}

export function invalidateTrainShadow() {
  if (shadowEnabled.value) trainSun.shadow.needsUpdate = true;
}

/** 역의 기존 색에 열차가 가린 햇빛만 감쇠한다. */
export function receiveTrainShadow(material: THREE.MeshBasicNodeMaterial, groundSpill?: number) {
  const factor = Fn(() => {
    const shade = float(1).toVar();
    If(shadowEnabled.greaterThan(0).and(abs(positionWorld.x).lessThan(13)).and(abs(positionWorld.z.sub(center.z)).lessThan(16)), () => {
      const facing = smoothstep(0.02, 0.4, dot(normalWorld, U.sunDir));
      const edge = smoothstep(13, 10, abs(positionWorld.x)).mul(smoothstep(16, 13, abs(positionWorld.z.sub(center.z))));
      shade.subAssign(trainShadow.oneMinus().mul(sunAmount()).mul(facing).mul(edge).mul(0.76));
    });
    return shade;
  })();
  material.colorNode = (material.colorNode as RGB).mul(factor);
  return receiveHeadlamp(material, groundSpill);
}

/** 월드에 고정된 헤드램프 원뿔과 가까운 선로 표면이 만나는 부분만 밝힌다. */
export function receiveHeadlamp(material: THREE.MeshBasicNodeMaterial, groundSpill?: number) {
  const spill = Fn(() => {
    const light = float(0).toVar();
    If(trainNightLight.greaterThan(0), () => {
      const ray = positionWorld.sub(headOrigin);
      const depth = dot(ray, headDirection);
      If(depth.greaterThan(0).and(depth.lessThan(headlamp.distance)), () => {
        const dist = ray.length().max(0.001);
        // 지면에서는 가로로 퍼지는 간접광을 더해 도상 가장자리에서 빛이 끊겨 보이지 않게 한다.
        const coneDistance = groundSpill === undefined ? dist : ray.mul(vec3(0.55, 1, 1)).length().max(0.001);
        const cone = smoothstep(Math.cos(headlamp.angle), Math.cos(headlamp.angle * (1 - headlamp.penumbra)), depth.div(coneDistance));
        const falloff = smoothstep(headlamp.distance, 3, dist);
        const facing = dot(normalWorld, ray.div(dist).negate()).max(0).sqrt();
        light.assign(cone.mul(falloff).mul(facing).mul(trainNightLight).mul(groundSpill ?? 0.34));
      });
    });
    return light;
  })();
  // 흐리거나 그림자 맵이 꺼진 경우에도 차대 아래로 들어갈수록 하늘빛이 가려진다.
  const contact = smoothstep(.48, 1.88, abs(positionWorld.x)).oneMinus()
    .mul(smoothstep(-4.4, -2.9, positionWorld.z))
    .mul(smoothstep(13.5, 15, positionWorld.z).oneMinus())
    .mul(smoothstep(-2.1, -1.1, positionWorld.y))
    .mul(smoothstep(-.77, -.35, positionWorld.y).oneMinus());
  material.colorNode = (material.colorNode as RGB).mul(contact.mul(.68).oneMinus()).add(rgb(0xffe3ba).mul(spill));
  return material;
}

class TrainSky extends THREE.LightingNode {
  override setup(builder: THREE.NodeBuilder) {
    const { iblIrradiance, radiance } = builder.context as { iblIrradiance: RGB; radiance: RGB };
    const outsideNight = U.day.oneMinus().mul(trainExteriorView);
    const sky = (height: THREE.Node<'float'>) => {
      const color = mix(U.horizon, U.zenith, smoothstep(0, 1, height));
      const neutral = vec3(dot(color, vec3(0.2126, 0.7152, 0.0722)));
      return mix(mix(neutral, color, mix(0.46, 0.25, outsideNight)), vec3(.12, .085, .061), U.tunnel).mul(mix(0.7, 1.15, U.day).add(outsideNight.mul(0.18)));
    };
    const fill = sky(normalWorld.y.mul(0.5).add(0.45));
    const up = normalWorld.y.toVar();
    If(reflectionDetail.greaterThan(0), () => {
      up.assign(mix(up, reflectVector.y, roughness.oneMinus()));
    });
    iblIrradiance.addAssign(fill.mul(mix(0.95, 2.55, U.day).add(outsideNight.mul(3.7))));
    // Blur the reflected skyline according to the finish of each surface.
    const blur = roughness.mul(.44).add(.035);
    const skyline = smoothstep(blur.negate(), blur, up);
    const ground = U.windowBounce.mul(.32).mul(U.tunnel.oneMinus()).add(sky(up).mul(.13));
    const reflected = mix(ground, sky(up), skyline);
    radiance.addAssign(reflected.mul(outsideNight.mul(0.5).add(1)).mul(mix(0.45, 1, reflectionDetail))
      .mul(skyline.mul(skyline.oneMinus()).mul(roughness.oneMinus()).mul(1.7).add(1)));
    return null;
  }
}

const skyLight = new TrainSky();
export class TrainMaterial extends THREE.MeshStandardNodeMaterial {
  override setupMaterialLightings(builder: THREE.NodeBuilder) {
    return [...super.setupMaterialLightings(builder), skyLight];
  }
}

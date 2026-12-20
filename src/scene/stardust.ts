import * as THREE from 'three/webgpu';
import { cos, float, hash, instanceIndex, mix, sin, smoothstep, texture, time, uv, vec3 } from 'three/tsl';
import { rgb } from '../shaders/toon';
import { U } from '../shaders/env';
import type { Quality } from '../types';
import { SPRITE_LAYER } from './cabinParts';

const LIFE = 8.5; // 빛가루 수명 (초)

interface StardustTextures {
  star: THREE.Texture;
  glow: THREE.Texture;
  small: THREE.Texture;
}

export interface Stardust {
  readonly group: THREE.Group;
  readonly arrival: THREE.Sprite;
  setQuality(quality: Quality): void;
  dispose(): void;
}

/**
 * 굴뚝 궤적 계산 (v3):
 * 1. 굴뚝 꼭대기에서 연속된 제트: age < 0.1 구간은 폭 0.2m 내외로 굴뚝 관경에 밀착
 * 2. 완만한 유선형 상승 (Streamline Arc): 위로 솟아오른 뒤 최대 3.5~4.0m에서 고도를 유지하여 16:9 프레임 상단 잘림 방지
 * 3. 후방 가속 (-Z): 열차 진행 반대 방향으로 가속되어 뒤로 갈수록 성기게 흩어짐
 * 4. 부채꼴 확산 (Fan Spread): 뒤로 갈수록 좌우 최대 ±7.2m 폭으로 넓게 전개
 */
function createPlumeTrajectory(
  instanceId: THREE.Node<'float'>,
  origin: THREE.Vector3,
  jitter: number,
  spreadFactor = 1.0,
) {
  const seed = hash(instanceId.add(17.3));
  const age = time.div(LIFE).add(seed).fract();

  // 1. 소용돌이 및 부채꼴 방사 방향 (-1.0 ~ 1.0)
  const fanDir = hash(instanceId.add(31.3)).sub(0.5).mul(2.0);
  const swirl = hash(instanceId.add(73)).mul(Math.PI * 2).add(age.mul(1.5));

  // 2. 부채꼴 확산: 굴뚝 직후는 극도로 좁고, 뒤로 가면서 pow(1.3)으로 서서히 넓어짐
  const spreadX = fanDir.mul(age.pow(1.3).mul(7.2 * spreadFactor))
    .add(cos(swirl).mul(age.pow(1.1).mul(1.2)));

  // 3. 높이: 굴뚝 위로 솟구친 뒤 완만한 호(Arc)를 그리며 열차 뒤로 흐름 (화면 상단 클리핑 완전 방지)
  // (1 - (1 - age)^3) * 3.4m + 완만한 부유 0.6m = 최대 고도 약 4.0m
  const easeRise = float(1.0).sub(float(1.0).sub(age).pow(3.0)).mul(3.4);
  const driftY = age.mul(0.6).add(sin(swirl).mul(age.mul(0.4)));
  const idle = U.rolling.oneMinus();
  const streamY = easeRise.add(driftY).add(idle.mul(age).mul(5));

  // 4. 전후 진행: 굴뚝 직후(+z)에서 뒤쪽(-z)으로 가속
  const streamZ = age.pow(1.35).mul(mix(-2.4, -48, U.rolling));

  // 5. 바람(U.wind) 및 미세 난류 (뒤쪽에서만 부드럽게 흔들림)
  // Shared curl follows the emitted particles, independent of their twinkle.
  const curl = time.sub(age.mul(LIFE)).mul(1.54).add(age.mul(3.1));
  const windDrift = U.wind.mul(.10).mul(age.pow(1.2))
    .add(sin(curl).mul(.53).mul(U.rolling));
  const turb = vec3(
    sin(age.mul(5.5).add(seed.mul(31.7))).mul(0.4).add(windDrift),
    sin(age.mul(4.2).add(seed.mul(23.3))).mul(0.3),
    cos(age.mul(4.8).add(seed.mul(19.9))).mul(0.3),
  ).mul(age.pow(1.2).mul(jitter));

  const p = vec3(origin.x, origin.y, origin.z).add(vec3(
    spreadX.mul(mix(.58, 1, U.rolling)).add(idle.mul(age).mul(swirl.mul(3).sin())),
    streamY.add(cos(curl).mul(age).mul(.48)),
    streamZ,
  )).add(turb);

  return { seed, age, p };
}

/**
 * 색상 분포: 금빛 40% / 연하늘 40% / 흰색 20%
 * 뒤로 갈수록 금빛도 점차 연하늘·흰색으로 변하며 밤하늘 별과 섞임
 */
function createParticleColor(seed: THREE.Node<'float'>, age: THREE.Node<'float'>) {
  const gold = rgb(0xffd57a);
  const cyan = rgb(0x9ee5ff);
  const white = rgb(0xffffff);

  // 시드 기반 3분할: [0..0.4: 금빛] / [0.4..0.8: 연하늘] / [0.8..1.0: 흰색]
  const cSeed = hash(seed.add(59.7));
  const isGoldBase = cSeed.lessThan(0.40);
  const isCyanBase = cSeed.greaterThanEqual(0.40).and(cSeed.lessThan(0.80));

  // 뒤로 갈수록(age 증가) 금빛도 점차 연하늘로 전이
  const goldTurnCyan = mix(gold, cyan, smoothstep(0.20, 0.70, age));
  const cyanTurnWhite = mix(cyan, white, smoothstep(0.55, 0.90, age));

  const baseCol = isGoldBase.select(
    goldTurnCyan,
    isCyanBase.select(cyanTurnWhite, white),
  );

  return baseCol;
}

export function createStardust(origin: THREE.Vector3, tex: StardustTextures, pulse: THREE.Node<'float'>): Stardust {
  const group = new THREE.Group();
  const sprites: THREE.Sprite[] = [];
  const materials: THREE.SpriteNodeMaterial[] = [];

  // 주간 시인성 보정 (U.day: 0 밤 ~ 1 낮)
  const settle = smoothstep(0, .4, U.arrivalAge).mul(smoothstep(1.7, 3.5, U.arrivalAge).oneMinus());
  const dayBright = mix(float(1.45), float(1.38), U.day).mul(mix(.46, 1, U.rolling)).mul(settle.mul(.56).oneMinus()).mul(U.veil.mul(.65).oneMinus()).mul(pulse);

  // ─────────────────────────────────────────────────────────────
  // 1. 큰 부드러운 빛 (glow-soft.png): 굴뚝 코어 및 중심부 아우라 (150개)
  // ─────────────────────────────────────────────────────────────
  {
    const m = new THREE.SpriteNodeMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    materials.push(m);

    const { seed, age, p } = createPlumeTrajectory(float(instanceIndex), origin, 1.2, 0.9);
    m.positionNode = p;

    // 굴뚝 입구에서는 집중된 코어(0.6m), 뒤로 가면서 부드러운 성운(2.4m)으로 팽창
    const baseScale = mix(float(0.6), float(2.4), age.pow(0.7));
    const scaleRand = hash(seed.add(3.1)).mul(0.5).add(0.75);
    const sizeDecay = float(1.0).sub(age.mul(0.4)); // 뒤로 가며 서서히 축소
    m.scaleNode = baseScale.mul(scaleRand).mul(sizeDecay).mul(mix(1, 0.35, U.day));

    const texAlpha = texture(tex.glow, uv()).r;
    // 굴뚝 꼭대기에서 틈 없이 바로 시작 (0.0 ~ 0.012)
    const fade = smoothstep(0.0, 0.012, age).mul(float(1.0).sub(age).pow(1.4));
    const col = createParticleColor(seed, age);

    // 굴뚝 직후 밝기 코어 부스트
    const jetCore = smoothstep(0, .18, age).oneMinus().mul(1.5).add(1.0);

    // Keep the daylight jet legible as separate sparkles.
    m.colorNode = col.mul(texAlpha).mul(fade).mul(jetCore).mul(mix(.13, .035, U.day).mul(mix(.45, 1, U.rolling))).mul(pulse);

    const s = new THREE.Sprite(m);
    s.count = 150;
    sprites.push(s);
    group.add(s);
  }

  // ─────────────────────────────────────────────────────────────
  // 2. 4갈래 별 반짝이 (sparkle-star.png): 정사각 1:1 비율 회전 + 5% 영웅 별 + 후방 소멸 (550개)
  // ─────────────────────────────────────────────────────────────
  {
    const m = new THREE.SpriteNodeMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    materials.push(m);

    const { seed, age, p } = createPlumeTrajectory(float(instanceIndex).add(1500.0), origin, 1.8, 1.1);
    m.positionNode = p;

    // 천천히 회전 (스케일 왜곡 없이 회전만 적용)
    const rotSpeed = hash(seed.add(19.7)).sub(0.5).mul(1.6);
    const initialRot = seed.mul(Math.PI * 2);
    m.rotationNode = initialRot.add(time.mul(rotSpeed));

    // 반짝임 강도 애니메이션
    const twRate = hash(seed.add(7.3)).mul(7.0).add(3.5);
    const twPhase = seed.mul(55.0);
    const tw = sin(time.mul(twRate).add(twPhase)).mul(0.5).add(0.5).pow(2.8);

    // 밝기: 최소 0.05 ~ 최대 2.2
    const afterglow = sin(time.mul(twRate).add(twPhase).sub(.76)).mul(.5).add(.5).pow(3);
    const twBright = tw.mul(1.78).add(afterglow.mul(.32)).add(.05);
    const twSize = tw.pow(1.2).mul(0.45).add(0.75); // 반짝일 때 20~30% 펄스

    // 크기 분류: 일반 별(95%) 0.32~0.58 / 영웅 별(5% 미만) .8~1.12 (정사각 1:1)
    const isHero = hash(seed.add(88.3)).greaterThan(0.95);
    const normalSize = hash(seed.add(5.9)).mul(0.26).add(0.32);
    const heroSize = hash(seed.add(5.9)).mul(.32).add(.8);
    const baseSize = isHero.select(heroSize, normalSize);

    // 뒤로 갈수록 작아져 밤하늘 별로 분해 소멸 (sizeDecay: 1.0 -> 0.45)
    const sizeDecay = float(1.0).sub(age.mul(0.55));

    // 단일 float 스케일로 정사각 1:1 비율 완벽 보장 (비대칭 늘어남 원천 방지)
    const nearChimney = smoothstep(0, .12, age).oneMinus().mul(U.day);
    m.scaleNode = baseSize.mul(twSize).mul(sizeDecay).mul(mix(1, 0.55, nearChimney));

    const texAlpha = texture(tex.star, uv()).r;
    // 굴뚝 꼭대기에서 바로 시작
    const fade = smoothstep(0.0, 0.012, age).mul(float(1.0).sub(age).pow(1.25));
    const col = createParticleColor(seed, age);

    // 굴뚝 근처 집중도 부스트
    const jetCore = smoothstep(0, .18, age).oneMinus().mul(1.6).add(1.0);

    m.colorNode = col.mul(texAlpha).mul(twBright).mul(fade).mul(jetCore).mul(dayBright).mul(2.9).mul(mix(1, 0.28, nearChimney));

    const s = new THREE.Sprite(m);
    s.count = 550;
    sprites.push(s);
    group.add(s);
  }

  // ─────────────────────────────────────────────────────────────
  // 3. 작은 반짝 점 (sparkle-small.png): 굴뚝 근처를 빽빽하게 채우는 미세 별가루 (1200개)
  // ─────────────────────────────────────────────────────────────
  {
    const m = new THREE.SpriteNodeMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    materials.push(m);

    const { seed, age, p } = createPlumeTrajectory(float(instanceIndex).add(3500.0), origin, 2.0, 1.15);
    m.positionNode = p;

    // 빠르고 반짝이는 점
    const twRate = hash(seed.add(13.1)).mul(10.0).add(5.0);
    const twPhase = seed.mul(77.0);
    const tw = sin(time.mul(twRate).add(twPhase)).mul(0.5).add(0.5).pow(2.2);
    const twBright = tw.mul(1.9).add(0.1);
    const twSize = tw.mul(0.5).add(0.5);

    const baseSize = hash(seed.add(9.4)).mul(0.14).add(0.07);
    const sizeDecay = float(1.0).sub(age.mul(0.50));
    m.scaleNode = baseSize.mul(twSize).mul(sizeDecay);

    const texAlpha = texture(tex.small, uv()).r;
    // 굴뚝 틈 없이 즉시 발생
    const fade = smoothstep(0.0, 0.010, age).mul(float(1.0).sub(age).pow(1.15));
    const col = createParticleColor(seed, age);

    const jetCore = smoothstep(0, .20, age).oneMinus().mul(1.8).add(1.0);

    const nearChimney = smoothstep(0, .12, age).oneMinus().mul(U.day);
    m.colorNode = col.mul(texAlpha).mul(twBright).mul(fade).mul(jetCore).mul(dayBright).mul(2.4).mul(mix(1, 0.4, nearChimney));

    const s = new THREE.Sprite(m);
    s.count = 1200;
    sprites.push(s);
    group.add(s);
  }

  // A single fan of gold stars on the stop cue. No opaque smoke.
  const burst = new THREE.SpriteNodeMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  const id = float(instanceIndex);
  const seed = hash(id.add(93));
  const angle = hash(id.add(42)).mul(2 * Math.PI);
  const life = U.arrivalAge.sub(seed.mul(.48)).div(3.4).clamp(0, 1);
  // At dusk a pair of winding gold streams opens into the arrival fan.
  const turn = life.mul(5.4).add(seed.mul(.41)).add(id.mod(2).mul(Math.PI));
  const spiral = U.dusk.mul(U.rain.oneMinus()).mul(smoothstep(.22,.65,life).oneMinus());
  const bearing = mix(angle,turn,spiral);
  const radius = life.mul(5).negate().exp().oneMinus().mul(hash(id.add(57)).mul(2.7).add(1.45));
  const lift = life.mul(hash(id.add(113)).mul(9).add(5)).sub(life.pow(2).mul(4));
  burst.positionNode = vec3(origin.x, origin.y, origin.z).add(vec3(
    cos(bearing).mul(radius).add(U.wind.mul(.06).mul(life)),
    lift, sin(bearing).mul(radius).sub(life)));
  burst.scaleNode = seed.mul(.43).add(.33).mul(life.mul(.56).oneMinus());
  const envelope = smoothstep(0, .09, life).mul(life.oneMinus().pow(1.5));
  burst.colorNode = mix(rgb(0xff810e), rgb(0xffce56), seed).mul(4.8);
  burst.opacityNode = texture(tex.star, uv()).r.add(texture(tex.glow, uv()).r.mul(.095)).mul(envelope);
  const fan = new THREE.Sprite(burst);
  materials.push(burst);
  group.add(fan);

  group.traverse((o) => {
    o.frustumCulled = false;
    o.layers.set(SPRITE_LAYER);
  });

  const self: Stardust = {
    group, arrival: fan,
    setQuality(quality: Quality) {
      const fraction = { high: 1, medium: 0.65, low: 0.4 }[quality];
      fan.count = Math.round(72 * fraction);
      sprites[0].count = Math.round(150 * fraction);
      sprites[1].count = Math.floor(550 * fraction);
      sprites[2].count = Math.round(1200 * fraction);
    },
    dispose() {
      materials.forEach((m) => m.dispose());
      group.clear();
    },
  };

  return self;
}

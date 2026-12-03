// 후처리 (RenderPipeline, TSL): 먹선(깊이·법선) → 블룸 → 비네팅 → 톤 매핑 → FXAA → 그레인. 구름 속 통과와 화면 넘김의 암전도 여기서 덮는다.
// 품질이 바뀌면 해당 단계의 패스를 다시 만든다.
import * as THREE from 'three/webgpu';
import {
  abs, dot, float, max, mix, pow, vec3, mrt, normalView, output, packNormalToRGB, pass, perspectiveDepthToViewZ, rand, renderOutput, rtt,
  exp, Fn, getViewPosition, If, mx_noise_float, screenSize, smoothstep, step, uniform, uv, vec2, vec4,
} from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { fxaa } from 'three/addons/tsl/display/FXAANode.js';
import type { Quality } from '../types';
import { U } from '../shaders/env';
import { INK, tiesClear } from '../shaders/toon';
import { cameraEffects, env, quality, setQuality as setEnvQuality } from './env';

const DPR_MAX: Record<Quality, number> = { low: 1, medium: 1.5, high: 2 };

export function createPost(renderer: THREE.WebGPURenderer, scene: THREE.Scene, camera: THREE.Camera) {
  const cam = camera as THREE.PerspectiveCamera;
  console.info('[post] backend', (renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend ? 'webgpu' : 'webgl2');

  const near = uniform(cam.near), far = uniform(cam.far);
  const cloud = uniform(0), outside = uniform(0), fade = uniform(0);
  const cloudTime = uniform(0);
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const invProjection = uniform(cam.projectionMatrixInverse), worldMatrix = uniform(cam.matrixWorld);
  const lineW = uniform(1); // 1 CSS px = DPR 픽셀 떨어진 이웃 → 약 2 CSS px 선
  // 시간대별 노출·채도·대비 (env 값으로 매 프레임)
  const gSat = uniform(1), gCon = uniform(1), gExp = uniform(1), gTint = uniform(new THREE.Color(1, 1, 1));
  const finish = (c: THREE.Node<'vec3'>, aa: boolean) => {
    const lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
    let g: THREE.Node<'vec3'> = mix(vec3(lum, lum, lum), c, gSat);
    g = g.mul(pow(max(lum, 1e-4).div(0.18), gCon.sub(1))).mul(gExp).mul(gTint);
    const d = uv().sub(0.5).mul(vec2(1, 0.85)).length();
    const v = g.mul(float(1).sub(smoothstep(0.3, 0.85, d).mul(0.28)));
    const mapped = renderOutput(vec4(v, 1), THREE.NeutralToneMapping, THREE.SRGBColorSpace);
    // FXAA 입력 RTT를 직접 만들어 두고 품질을 바꿀 때 함께 해제한다 (fxaa()가 내부에서 만들면 누수)
    const fxaaInput = aa ? rtt(mapped) : undefined;
    const rgb = fxaaInput ? (fxaa(fxaaInput) as unknown as THREE.Node<'vec4'>).rgb : mapped.rgb;
    const finalNode = vec4(rgb.add(rand(uv().mul(screenSize)).sub(0.5).mul(0.006)), 1);
    return { finalNode, fxaaInput };
  };
  function build(quality: Quality) {
    const scenePass = pass(scene, camera, { samples: 0 });
    const col = scenePass.getTextureNode("output");
    const dep = scenePass.getTextureNode('depth');
    const viewZ = (o: THREE.Node<'vec2'>) => perspectiveDepthToViewZ(dep.sample(uv().add(o)).x, near, far);
    let color: THREE.Node<"vec3"> = col.rgb;
    let glowNode: ReturnType<typeof bloom> | undefined;
    if (quality !== "low") {
      scenePass.setMRT(mrt({ output, normal: packNormalToRGB(normalView) }));
      const nrm = scenePass.getTextureNode('normal');

      // 애니풍 먹선: 1/viewZ의 2차 미분(평면에선 0)과 법선 차이. 30m 밖(하늘·호수·원경)엔 긋지 않는다.
      const px = vec2(lineW).div(screenSize);
      const invZ = (o: THREE.Node<'vec2'>) => float(1).div(viewZ(o));
      const nAt = (o: THREE.Node<'vec2'>) => nrm.sample(uv().add(o)).xyz.mul(2).sub(1);
      const dx = vec2(px.x, 0), dy = vec2(0, px.y);
      const w0 = invZ(vec2(0, 0));
      const lap = abs(invZ(dx).add(invZ(dx.negate())).sub(w0.mul(2))).add(abs(invZ(dy).add(invZ(dy.negate())).sub(w0.mul(2)))).div(abs(w0));
      const n0 = nAt(vec2(0, 0));
      const n1 = nAt(dx), n2 = nAt(dy);
      // 가산 혼합 스프라이트(비·빛가루·별자리)는 법선 버퍼에 값이 더해져 길이가 1에서 벗어난다 → 그런 픽셀은 법선 먹선을 건너뛴다
      const unit = (n: THREE.Node<'vec3'>) => smoothstep(0.25, 0.1, abs(n.length().sub(1)));
      const nd = max(n0.sub(n1).length(), n0.sub(n2).length()).mul(unit(n0)).mul(unit(n1)).mul(unit(n2));
      const distFade = smoothstep(32, 14, viewZ(vec2(0, 0)).negate());
      // 잎·풀 카드(noInk)는 색 버퍼 알파에 음수를 쓴다 → 그 픽셀과 이웃에는 먹선을 긋지 않는다
      const solid = (o: THREE.Node<'vec2'>) => step(0, col.sample(uv().add(o)).a);
      const offCard = solid(vec2(0, 0)).mul(solid(dx)).mul(solid(dx.negate())).mul(solid(dy)).mul(solid(dy.negate()));
      // 선로 높이의 먹선은 침목 간격이 몇 px로 좁아지면 옅어진다 (달릴 때 깜빡인다)
      const point = worldMatrix.mul(vec4(getViewPosition(uv(), dep.sample(uv()).x, invProjection), 1)).xyz;
      const calm = max(smoothstep(-0.8, -0.7, point.y), tiesClear(worldMatrix.mul(vec4(0, 0, 0, 1)).xyz.sub(point)));
      const edge = max(smoothstep(0.03, 0.12, lap), smoothstep(0.35, 0.75, nd)).mul(0.25).mul(distFade).mul(offCard).mul(calm);
      const inked = vec4(mix(col.rgb, INK, edge), 1);

      glowNode = bloom(inked, 0.3, 0.25, 0.9);
      color = inked.rgb.add(glowNode.rgb);
    }
    const { finalNode, fxaaInput } = finish(color, quality !== "low");
    const weather = Fn(() => {
      const c = finalNode.rgb.toVar();
      If(cloud.greaterThan(0), () => {
        // Glass leaves the depth of the world behind it intact, even for water close to the window.
        const view = getViewPosition(uv(), dep.sample(uv()).x, invProjection);
        const p = worldMatrix.mul(vec4(view, 1)).xyz.toVar();
        const beyondWalls = max(smoothstep(1.54, 1.68, abs(p.x)), smoothstep(3.12, 3.35, abs(p.z)));
        const belowFloor = smoothstep(0.45, 0.85, p.y.negate());
        const mask = max(outside, max(beyondWalls, belowFloor));
        // 화면 좌표 대신 시선 방향(월드)의 3D 잡음이라 시점을 돌리면 풍경처럼 밀리고, 열차가 달리는 +z의 반대로 흐른다
        const heading = worldMatrix.mul(vec4(view.normalize(), 0)).xyz;
        const flow = heading.mul(vec3(2.3, 6.2, 2.3)).add(vec3(0, cloudTime.mul(0.13), cloudTime.mul(0.65)));
        const broad = mx_noise_float(flow);
        const billow = quality === 'low' ? broad : broad.add(mx_noise_float(flow.mul(2.3)).mul(0.22));
        const density = billow.add(cloud.mul(2.2)).sub(1.07);
        const body = smoothstep(-0.44, 0.32, density);
        const rim = smoothstep(-0.35, -0.06, density).mul(float(1).sub(smoothstep(-0.06, 0.24, density)));
        const whiteout = smoothstep(0.74, 0.9, cloud);
        const mist = mix(vec3(0.83, 0.88, 0.94), vec3(1.0, 0.995, 0.98), max(rim, whiteout));
        // 구름도 그때의 빛을 받는다: 밤엔 달빛 어린 남회색, 노을엔 붉게 (늘 하얗게 두면 밤에 눈이 부셨다)
        const lit = mist.mul(mix(mix(vec3(0.13, 0.17, 0.3), vec3(1), U.day), vec3(0.98, 0.72, 0.62), U.dusk.mul(0.75)));
        // 가까운 것은 옅게, 먼 것은 짙게. 역을 바꾸는 순간(whiteout)에는 거리와 상관없이 다 가린다
        // 안개가 보이는 거리(m)는 구름이 짙어질수록 줄어든다 → 막을 씌우듯 하얘지지 않고 다가와 덮는다
        const reach = mix(40, 4, smoothstep(0.5, 0.9, cloud));
        const depth = float(1).sub(exp(view.length().div(reach).negate()));
        const coverage = mix(max(body.mul(0.96), cloud.mul(0.4)).mul(depth), float(1), whiteout);
        c.assign(mix(c, lit, mask.mul(coverage).mul(smoothstep(0, 0.16, cloud))));
      });
      return vec4(c.mul(float(1).sub(fade)), 1);
    })();
    const pipeline = new THREE.RenderPipeline(renderer, weather);
    pipeline.outputColorTransform = false; // 톤 매핑·sRGB 변환은 위에서 직접
    return { pipeline, scenePass, glowNode, fxaaInput };
  }

  renderer.toneMappingExposure = 1.0;
  let built = quality.value;
  renderer.setPixelRatio(Math.min(devicePixelRatio, DPR_MAX[built]));
  let active = build(built);
  const self = {
    setQuality(q: Quality) {
      setEnvQuality(q);
      const next = quality.value;
      if (next === built) return;
      const previous = active;
      active = build(next);
      built = next;
      renderer.setPixelRatio(Math.min(devicePixelRatio, DPR_MAX[next]));
      previous.pipeline.dispose();
      previous.scenePass.dispose();
      previous.glowNode?.dispose();
      previous.fxaaInput?.dispose();
    },
    render() {
      lineW.value = renderer.getPixelRatio();
      near.value = cam.near;
      far.value = cam.far;
      cloud.value = cameraEffects.cloud;
      cloudTime.value = reducedMotion.matches ? 0 : env.time;
      outside.value = Number(cameraEffects.outside);
      fade.value = cameraEffects.fade;
      // 낮: 채도 낮추고 대비 올림 / 노을: 따뜻하게 / 밤: 그대로
      gSat.value = 1 - 0.14 * env.day + 0.08 * env.dusk;
      gCon.value = 1 + 0.14 * env.day;
      gExp.value = 1 - 0.05 * env.day;
      gTint.value.setRGB(1 + 0.06 * env.dusk, 1, 1 - 0.07 * env.dusk);
      // 낮엔 밝은 하늘이 번지지 않게 블룸을 줄인다
      if (active.glowNode) {
        active.glowNode.threshold.value = 0.9 + env.day * 0.6;
        active.glowNode.strength.value = 0.32 - env.day * 0.14;
      }
      active.pipeline.render();
    },
  };
  // 숨겨진 별자리도 현재 패스에서 컴파일한다. 슬롯의 불투명도는 아직 0이다.
  const hidden: THREE.Object3D[] = [];
  const layers = camera.layers.mask;
  camera.layers.enable(1);
  scene.traverse((object) => {
    if (object.visible || !object.layers.isEnabled(1)) return;
    hidden.push(object);
    object.visible = true;
    if (object instanceof THREE.Sprite) object.count = 1;
  });
  try {
    self.render();
  } finally {
    camera.layers.mask = layers;
    for (const object of hidden) {
      object.visible = false;
      if (object instanceof THREE.Sprite) object.count = 0;
    }
  }
  return self;
}

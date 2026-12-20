// 객실용 "구운 조명" 툰 재질. 런타임 라이트 없이 램프 몇 개를 셰이더 안에서 계산하고,
// Blender에서 구운 AO(접촉 그림자) 라이트맵을 곱한다. WebGPU·WebGL2 결과가 같다.
import * as THREE from 'three/webgpu';
import {
  abs, bitangentLocal, bitangentWorld, cameraPosition, clamp, dot, float, max, mix, normalLocal, normalWorld, normalize, reflect,
  positionLocal, positionWorld, pow, smoothstep, tangentLocal, tangentWorld, uniform, vec3,
} from 'three/tsl';
import { U } from './env';
import { outdoorFog } from './sky';

type N = THREE.Node<'vec3'>;
type F = THREE.Node<'float'>;

/** sRGB hex → 선형 vec3 */
export function rgb(hex: number): N {
  const c = new THREE.Color(hex);
  return vec3(c.r, c.g, c.b);
}

interface Lamp { pos: THREE.Vector3; range: number; power: number }

const LIT = vec3(1.12, 0.93, 0.74);    // 램프 빛이 닿은 면: 고유색을 살짝 데운다
const SHADOW = vec3(0.075, 0.07, 0.2); // 보랏빛 남색 그림자 (밤)
const MOON = rgb(0x3d6cc4);            // 창에서 들어오는 푸른 밤빛
const HOT = rgb(0xffb070);
const SUN = vec3(1.0, 0.88, 0.68).mul(6.5); // 창으로 들어온 햇빛 (하늘빛보다 훨씬 밝게)

// ── 낮: 창이 주 광원 ──
// 객실 창 (scene/cabin.ts·blender/build_cabin.py와 같은 자리). 옆벽 x=±1.5: [z0, z1, y0, y1, 가운데 창살?]
const SIDE_RECTS: [number, number, number, number, boolean][] = [
  [-0.85, 0.85, 0.78, 1.95, false], [-2.5, -1.75, 1.0, 1.85, true], [1.75, 2.5, 1.0, 1.85, true],
];
// 뒷벽 z=-3.05: [x0, x1, y0, y1]
const REAR_RECTS: [number, number, number, number][] = [[-1.12, -0.68, 1.05, 1.75], [0.68, 1.12, 1.05, 1.75]];
const WINDOW_CENTERS = [[-1.47, 1.36, 0], [1.47, 1.36, 0], [-1.47, 1.42, -2.12], [-1.47, 1.42, 2.12], [1.47, 1.42, -2.12],
  [1.47, 1.42, 2.12], [-0.9, 1.4, -3.05], [0.9, 1.4, -3.05]];

const box2 = (a: F, b: F, a0: number, a1: number, b0: number, b1: number, e = 0.025) =>
  smoothstep(a0 - e, a0 + e, a).mul(smoothstep(a1 + e, a1 - e, a)).mul(smoothstep(b0 - e, b0 + e, b)).mul(smoothstep(b1 + e, b1 - e, b));

/** 점 P에서 해 쪽으로 쏜 빛이 창을 지나는가 (0..1). 창 모양 햇빛 자국·햇빛 줄기·먼지에 쓴다. */
export function sunPatch(P: N): F {
  const S = U.sunDir;
  let side: F = float(0);
  for (const sgn of [-1, 1]) {
    const t = float(sgn * 1.5).sub(P.x).div(S.x);
    const hz = P.z.add(S.z.mul(t)), hy = P.y.add(S.y.mul(t));
    const ok = smoothstep(0.02, 0.08, S.x.mul(sgn));
    for (const [z0, z1, y0, y1, bar] of SIDE_RECTS) {
      let r = box2(hz, hy, z0, z1, y0, y1);
      if (bar) r = r.mul(float(1).sub(box2(hz, hy, z0, z1, (y0 + y1) / 2 - 0.03, (y0 + y1) / 2 + 0.03, 0.01))); // 창살 그림자
      side = max(side, r.mul(ok));
    }
  }
  const tr = float(-3.05).sub(P.z).div(S.z);
  const hx = P.x.add(S.x.mul(tr)), hy2 = P.y.add(S.y.mul(tr));
  let rear: F = float(0);
  for (const [x0, x1, y0, y1] of REAR_RECTS) rear = max(rear, box2(hx, hy2, x0, x1, y0, y1));
  rear = rear.mul(smoothstep(0.02, 0.08, S.z.negate()));
  return max(side, rear).mul(smoothstep(0.0, 0.06, S.y));
}

/** 햇빛 세기 (낮·구름·비) */
export const sunAmount = () => U.day.mul(float(1).sub(U.cloud.mul(0.75))).mul(float(1).sub(U.rain.mul(0.9)));

interface ToonOpts {
  continuous?: boolean;  // 열차만 연속 명암·광택, 역은 기존 셀 스타일 유지
  albedo: N;
  lamps: Lamp[];
  ao?: F;                // 구운 AO 0..1
  lampMap?: N;           // UV1에 구운 선형 RGB 램프 광량
  normal?: N;            // 탄젠트 공간 법선 맵 0..1 (continuous 전용)
  surfaceNormal?: N;      // 투영 좌표에서 직접 계산한 월드 법선
  normalScale?: number;  // 법선 흔들림 세기
  roughness?: F;         // 선형 거칠기 맵 0..1 (continuous 전용)
  metal?: boolean;
  gloss?: number;        // 램프 하이라이트 세기
  shininess?: number;
  glossColor?: N;
  rim?: number;          // 가장자리 광택 (가죽)
  local?: boolean;       // 램프 위치를 오브젝트 로컬 좌표로 (움직이는 정자)
  lampsZ?: F;            // 램프가 선로를 따라 움직이는 만큼 (승강장의 z)
  outdoor?: boolean;     // 바깥: 하늘·해·달빛을 받고 거리 안개
  interior?: boolean;    // 객실 안: 낮엔 창 모양 햇빛 자국과 창에서 멀수록 어두운 하늘빛
}

interface ToonNodes { high: N; low: N }

/** low 품질에서는 법선 맵을 뺀 colorNode로 전환한다 (continuous PBR 재질 전용). */
export function setToonLow(material: THREE.MeshBasicNodeMaterial, low: boolean) {
  const nodes = (material.userData as { toonNodes?: ToonNodes }).toonNodes;
  if (!nodes) return;
  const target = low ? nodes.low : nodes.high;
  if (material.colorNode !== target) {
    material.colorNode = target;
    material.needsUpdate = true;
  }
}

export function toon({
  albedo, lamps, ao, lampMap, normal, surfaceNormal, normalScale = 1, roughness, metal = false, gloss = 0, shininess = 24, glossColor = HOT, rim = 0,
  local = false, lampsZ, outdoor = false, interior = false, continuous = false,
}: ToonOpts) {
  const P = local ? positionLocal : positionWorld;
  const baseNw = surfaceNormal ?? normalize(local ? normalLocal : normalWorld);
  const V = normalize(cameraPosition.sub(positionWorld));
  const smooth = continuous && roughness ? clamp(float(1).sub(roughness), 0, 1) : undefined;
  const shine: F = smooth ? mix(float(4), float(shininess * 2.2), pow(smooth, 2)) : float(shininess);
  const glossVal: F = smooth ? float(gloss).mul(pow(smooth, 2.2).mul(2.4)) : float(gloss);
  const rimVal: F = smooth ? float(rim).mul(mix(float(0.4), float(1.2), smooth)) : float(rim);
  const baked = continuous && lampMap ? lampMap.mul(U.lamp) : undefined;

  const shade = (Nw: N): N => {
    const terms = lamps.map((l) => {
      const d = vec3(l.pos.x, l.pos.y, lampsZ ? lampsZ.add(l.pos.z) : l.pos.z).sub(P);
      const L = normalize(d);
      const att: F = pow(clamp(float(1).sub(d.length().div(l.range)), 0, 1), 2.0); // 램프 둘레만 밝게
      const wrap: F = continuous ? clamp(dot(Nw, L).mul(0.75).add(0.25), 0, 1) : dot(Nw, L).mul(0.5).add(0.5); // half-lambert: 부드러운 셀 경계
      const sp: F = pow(max(dot(Nw, normalize(L.add(V))), 0), shine).mul(att);
      return { e: wrap.mul(att).mul(l.power).mul(U.lamp) as F, sp: sp.mul(U.lamp).mul(continuous ? max(dot(Nw, L), 0).mul(l.power) : 1) };
    });
    const zero = float(0) as F;
    const e = baked ? baked.r : terms.map((t) => t.e).reduce((a, b) => a.add(b), zero);
    const spec = terms.map((t) => t.sp).reduce((a, b) => a.add(b), zero);

    // 셀 단계 2개 + 약한 그라데이션, 램프 가까이는 더 뜨겁게
    const band = continuous ? clamp(e.mul(1.1), 0, 1) : smoothstep(0.16, 0.24, e).mul(0.3).add(smoothstep(0.5, 0.58, e).mul(0.3)).add(clamp(e, 0, 1).mul(0.4));
    // 창으로 들어오는 하늘빛: 창(앞 -z, 옆 ±x)을 향한 면이 더 받는다. 낮의 주 조명.
    const facing = max(Nw.z.negate(), 0).mul(0.45).add(abs(Nw.x).mul(0.3)).add(max(Nw.y, 0).mul(0.15)).add(0.35);
    let skyFill: N = U.sky.mul(facing).mul(U.day.mul(1.35).add(1.35)); // 낮엔 창빛이 주 조명
    let sunLit: F = float(0);
    if (interior) {
      // 창에서 멀수록 어둡게 (낮에만 크게 작용)
      let prox: F = float(0);
      for (const c of WINDOW_CENTERS) prox = max(prox, smoothstep(.4, 2.8, P.sub(vec3(c[0], c[1], c[2])).length()).oneMinus());
      const towardGlass = Nw.x.mul(P.x).mul(.55).sub(Nw.y.mul(.32)).add(.64).clamp(.15, 1);
      const bounce = towardGlass.mul(.34).add(.055).mul(prox.mul(prox));
      skyFill = skyFill.mul(mix(float(1), prox.mul(.83).add(.32), U.day))
        .add(U.windowBounce.mul(bounce));
      sunLit = sunPatch(P).mul(U.tunnel.oneMinus()).mul(continuous ? max(dot(Nw, U.sunDir), 0) : smoothstep(0.0, 0.12, dot(Nw, U.sunDir))).mul(sunAmount());
    }
    let base: N = SHADOW.mul(float(1).sub(U.day)).add(skyFill);
    let moon: N = MOON.mul(max(Nw.z.negate(), 0).mul(0.22).add(0.03).mul(float(1).sub(U.day)));
    if (outdoor) {
      // 하늘빛 + 해(낮) + 달빛(밤), 셀 단계로
      const sunB = (continuous ? max(dot(Nw, U.sunDir), 0) : smoothstep(0.0, 0.08, dot(Nw, U.sunDir))).mul(0.7).add(0.3).mul(continuous ? sunAmount() : U.day);
      const moonB = (continuous ? max(dot(Nw, U.moonDir), 0) : smoothstep(0.0, 0.1, dot(Nw, U.moonDir))).mul(U.moonIllum).mul(float(1).sub(U.day));
      base = U.horizon.mul(0.55).add(U.zenith.mul(max(Nw.y, 0).mul(0.35))).add(vec3(1.0, 0.92, 0.8).mul(sunB).mul(0.9));
      moon = vec3(0.25, 0.32, 0.55).mul(moonB.mul(0.5).add(0.15));
    }
    let light: N = baked ? base.add(baked) : mix(base, LIT, clamp(band, 0, 1)).add(HOT.mul(max(e.sub(0.85), 0).mul(0.35)));
    light = light.add(moon);
    if (interior) light = light.add(SUN.mul(sunLit)); // 창 모양 햇빛 자국 (셀처럼 또렷하게)
    if (ao) light = mix(light.mul(continuous ? vec3(0.17, 0.15, 0.13) : vec3(0.3, 0.3, 0.45)), light, continuous ? clamp(ao, 0, 1) : smoothstep(0.08, 0.85, ao));
    let out: N = albedo.mul(light).mul(metal ? 0.22 : 1);
    if (interior && gloss > 0 && smooth) {
      // 반사 방향이 양쪽 창 벽과 만나는 위치. 거친 표면에서는 창 모양이 넓게 흐려진다.
      const R = reflect(V.negate(), Nw);
      const t = float(1.47).sub(P.x.mul(R.x.sign())).div(max(abs(R.x), 0.001));
      const hit = P.add(R.mul(t));
      const blur = smooth.oneMinus().pow(2).mul(1.6).add(0.06);
      const window = (z: F, width: number, height: number) =>
        smoothstep(blur.negate(), blur, float(width).sub(abs(z)))
          .mul(smoothstep(blur.negate(), blur, float(height).sub(abs(hit.y.sub(1.38)))));
      const pane = max(window(hit.z, 0.85, 0.58), window(abs(hit.z).sub(2.12), 0.37, 0.42))
        .mul(smoothstep(0.02, 0.22, abs(R.x)));
      const grazing = pow(clamp(dot(Nw, V), 0, 1).oneMinus(), 5);
      const f0 = metal ? albedo : vec3(0.045);
      const fresnel = mix(f0, vec3(1), grazing);
      const ceiling = smoothstep(0.2, 0.78, R.y);
      const room = vec3(0.26, 0.155, 0.085).mul(ceiling.mul(2).add(0.25)).mul(U.day.add(U.lamp));
      const reflected = room.add(U.sky.mul(pane).mul(3.15))
        .add(vec3(1, .56, .24).mul(ceiling).mul(U.lamp).mul(.19));
      out = out.add(reflected.mul(fresnel).mul(smooth.mul(0.8).add(0.2)).mul(ao ?? 1));
    }
    if (gloss > 0) out = out.add(glossColor.mul((continuous ? clamp(spec, 0, 1) : smoothstep(0.3, 0.42, spec)).mul(glossVal)));
    if (continuous && gloss > 0 && (interior || outdoor)) {
      // 태양 반사도 빛을 향한 면에서만, 구름·비·밤에는 함께 약해진다.
      const direct = interior ? sunLit : max(dot(Nw, U.sunDir), 0).mul(sunAmount());
      const glint = pow(max(dot(Nw, normalize(U.sunDir.add(V))), 0), shine).mul(direct);
      out = out.add(glossColor.mul(glint).mul(glossVal.mul(0.8)));
    } else if (interior && gloss > 0.5) { // 기존 셀 스타일의 놋쇠 반짝임
      const glint = smoothstep(0.55, 0.7, pow(max(dot(Nw, normalize(U.sunDir.add(V))), 0), 60)).mul(sunLit);
      out = out.add(vec3(1, 0.97, 0.88).mul(glint).mul(gloss * 2.5));
    }
    if (rim > 0) {
      const fresnel = float(1).sub(max(dot(Nw, V), 0));
      const r = (continuous ? pow(fresnel, 3) : smoothstep(0.55, 0.75, fresnel)).mul(clamp(e, 0, 1));
      out = out.add(HOT.mul(r.mul(rimVal)));
    }
    return outdoor ? outdoorFog(out) : out;
  };

  const m = new THREE.MeshBasicNodeMaterial();
  const flatColor = shade(baseNw);
  if (continuous && normal) {
    const T = (local ? tangentLocal : tangentWorld) as unknown as N;
    const B = (local ? bitangentLocal : bitangentWorld) as unknown as N;
    const nt = normal.mul(2).sub(1);
    const bumpedNw = normalize(baseNw.mul(max(nt.z, 0.2)).add(T.mul(nt.x.mul(normalScale))).add(B.mul(nt.y.mul(normalScale))));
    const highColor = shade(bumpedNw);
    (m.userData as { toonNodes: ToonNodes }).toonNodes = { high: highColor, low: flatColor };
    m.colorNode = highColor;
  } else {
    m.colorNode = flatColor;
  }
  return m;
}

/** 스스로 빛나는 면. 1보다 크게 줘서 블룸이 잡게 한다. */
export function glow(hex: number, strength: number) {
  const m = new THREE.MeshBasicNodeMaterial();
  m.colorNode = rgb(hex).mul(strength);
  return m;
}

/** 거리 1m에서 화면 1px의 월드 길이. 카메라 FOV·화면 높이가 바뀌면 갱신한다. */
export const pixelAngle = uniform(0.002);

/** 그 점에서 침목 간격(0.75m)이 화면에서 몇 px로 보이는가 (toEye: 그 점에서 카메라까지). 선로를 따라 멀리 볼수록 좁아지고, 몇 px 아래면 침목이 달릴 때 깜빡인다 */
const tieGapPx = (toEye: N): F => toEye.xy.length().mul(0.75).div(dot(toEye, toEye).mul(pixelAngle));
/** 침목이 또렷이 보일 만큼 넓은가 (0: 너무 좁다, 1: 넓다) */
export const tiesClear = (toEye: N): F => smoothstep(6, 15, tieGapPx(toEye));

/** 선로의 먼 쪽을 덮는 침목색 판의 재질: 간격이 좁아지는 만큼 침목 위에 겹쳐 한 색으로 잇는다 */
export function farTies<T extends THREE.NodeMaterial>(m: T): T {
  m.transparent = true;
  m.depthWrite = false;
  m.opacityNode = tiesClear(cameraPosition.sub(positionWorld)).oneMinus();
  return m;
}


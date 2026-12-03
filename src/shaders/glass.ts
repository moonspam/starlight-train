// 창유리 (TSL): 김 서림(닦인 자국 포함), 풍경이 비치는 빗방울, 밖에서 보면 따뜻하게 빛나는 창. 출입문 간유리.
import * as THREE from 'three/webgpu';
import {
  abs, cameraPosition, clamp, faceDirection, float, floor, Fn, fract, hash, length, max, mix, modelViewMatrix, mrt, mx_noise_float,
  normalWorldGeometry, output, positionLocal, positionWorld,
  screenUV, smoothstep, texture, time, uniform, uv, vec2, vec3, vec4, viewportTexture,
} from 'three/tsl';
import { U } from './env';
import { rgb } from './toon';

type F = THREE.Node<'float'>;

/** 김 서림 정도: 0.22(좌석) … 1(창 클로즈업) */
export const fogMode = uniform(0.22);
/** 닦인 자국이 다시 서린 정도 0..1 (시간 기반, cabin.ts가 쓴다). 김 마스크 텍스처는 끝날 때 한 번만 리셋한다. */
export const fogRegrow = uniform(0);

/**
 * 유리에 맺힌 물의 두께 0..1 (유리 로컬 좌표 m). 맺혀 있는 방울 두 크기 + 흘러내리는 방울과 그 뒤에 남는 물길·잔방울.
 * 방울은 rain이 셀수록 많아진다.
 */
const waterHeight = Fn(([p, rain]: [THREE.Node<'vec2'>, F]) => {
  const beads = (cells: number, seed: number, most: number) => {
    const g = p.mul(cells);
    const id = floor(g).add(500); // 음수 seed 방지
    const n = id.x.add(id.y.mul(1013)).add(seed);
    const at = vec2(hash(n), hash(n.add(1.3))).mul(0.5).add(0.25);
    const r = hash(n.add(2.9)).mul(0.14).add(0.1);
    const life = fract(time.mul(0.05).add(hash(n.add(7.7)))); // 맺혀서 서서히 마른다
    const d = length(fract(g).sub(at).mul(vec2(1, 0.88))).div(r);
    const dome = float(1).sub(d.mul(d)).max(0).sqrt();
    return dome.mul(r.mul(4)).mul(smoothstep(0, 0.08, life)).mul(smoothstep(1, 0.7, life)).mul(step01(rain.mul(most).sub(hash(n.add(4.4)))));
  };
  // 흘러내리는 방울: 칸마다 하나. 멈칫거리며 내려가고, 지나온 자리에 물길과 잔방울을 남긴다
  const cell = vec2(0.075, 0.42);
  const column = floor(p.x.div(cell.x)).add(500);
  const shift = hash(column.mul(3.1)).add(time.mul(hash(column.add(91)).mul(0.04).add(0.03)));
  const q = vec2(p.x.div(cell.x), p.y.div(cell.y).add(shift));
  const id = floor(q).add(500);
  const n = id.x.add(id.y.mul(707));
  const f = fract(q);
  const t = fract(time.mul(0.11).add(hash(n)));
  const fall = t.add(t.mul(Math.PI * 4).sin().mul(0.07)); // 멈칫
  const headY = float(0.9).sub(fall.mul(0.78));
  const sway = p.y.mul(38).add(hash(n.add(5)).mul(6)).sin().mul(0.07);
  const headX = hash(n.add(2)).mul(0.5).add(0.25).add(sway);
  const on = step01(rain.mul(0.95).sub(hash(n.add(9)))).mul(smoothstep(0, 0.06, t)).mul(smoothstep(1, 0.92, t));
  const toHead = vec2(f.x.sub(headX).mul(cell.x), f.y.sub(headY).mul(cell.y)); // m
  const stretch = vec2(toHead.x, toHead.y.mul(toHead.y.greaterThan(0).select(float(0.6), float(1)))); // 위쪽이 갸름하다
  const hd = length(stretch).div(0.0078);
  const head = float(1).sub(hd.mul(hd)).max(0).sqrt();
  const behind = smoothstep(0, 0.02, f.y.sub(headY)).mul(smoothstep(0.98, 0.8, f.y));
  const path = float(1).sub(abs(toHead.x).div(0.0036)).max(0).mul(behind).mul(0.35).mul(smoothstep(0.55, 0.05, f.y.sub(headY)));
  const bead = vec2(toHead.x.div(0.0034), fract(p.y.mul(52)).sub(0.5).div(52).div(0.0036));
  const drops = float(1).sub(bead.dot(bead)).max(0).sqrt().mul(behind).mul(0.5);
  return max(max(beads(38, 0, 0.6), beads(95, 37, 0.75)), max(max(head, drops), path).mul(on)).clamp(0, 1);
});

function step01(x: F) {
  return smoothstep(0.0, 0.02, x);
}

/**
 * 창에 맺힌 빗방울: 뒤에 그려진 화면을 물방울 렌즈로 뒤집어 비춘다. 화면을 한 번 베끼므로 비가 올 때, 객실 안에서 볼 때만 켠다 (cabin.ts).
 * 김 서린 유리 다음에 그린다.
 */
export function raindropMaterial(rain: F) {
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
  const p = positionLocal.xy;
  const e = 0.0009;
  const h = waterHeight(p, rain).toVar();
  const slope = vec2(waterHeight(p.add(vec2(e, 0)), rain).sub(h), waterHeight(p.add(vec2(0, e)), rain).sub(h)).div(e * 260).clamp(-1, 1).toVar();
  // 유리 면의 기울기를 화면 방향으로 옮긴다. 물방울은 볼록 렌즈라 가장자리가 반대편 풍경을 비춘다
  const tilt = modelViewMatrix.mul(vec4(slope.x, slope.y, 0, 0)).xy.toVar();
  const behind = viewportTexture(screenUV.add(vec2(tilt.x.mul(0.07), tilt.y.mul(-0.11))).clamp(0.002, 0.998)).rgb;
  const rim = smoothstep(0.35, 1, length(slope));
  const glint = smoothstep(0.55, 0.9, tilt.dot(vec2(0.45, -0.89))).mul(mix(float(0.1), float(0.3), U.day).add(U.lamp.mul(0.08)));
  m.colorNode = behind.mul(float(1).sub(rim.mul(0.28))).add(glint);
  m.opacityNode = smoothstep(0.04, 0.22, h);
  m.mrtNode = mrt({ output, normal: vec4(0, 0, 0, 0) });
  return m;
}

/**
 * 창유리 재질. wipe(김 마스크 텍스처, 1=김, 0=닦임)가 있으면 그 창만 그림이 된다.
 * 법선 MRT에는 투명(알파 0)으로 써서 먹선 검출을 흐트러뜨리지 않는다.
 */
export function glassMaterial(wipe?: THREE.Texture) {
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide });
  const q = uv();
  const edge = smoothstep(0.0, 0.3, max(abs(q.x.sub(0.5)).mul(2).oneMinus().min(1), 0).min(q.y.mul(2.2)).min(q.y.oneMinus().mul(3)));
  const mottle = mx_noise_float(vec3(positionLocal.xy.mul(6), 0)).mul(0.15);
  // 따뜻한 낮에도 창 그림을 그릴 때는 닦인 자리가 풍경과 구분될 만큼 김을 남긴다.
  const drawing = wipe ? smoothstep(0.22, 1, fogMode) : float(0);
  const density = mix(U.breath.mul(0.36), mix(U.breath, float(1.35), U.day), drawing);
  let fog: F = mix(float(0.85), float(0.6), edge).add(mottle).mul(wipe ? fogMode : float(0.22));
  if (wipe) fog = fog.mul(mix(texture(wipe, q).r, float(1), fogRegrow));
  const inside = faceDirection.greaterThan(0);
  // 김: 램프 빛을 받은 흐린 흰빛
  const fogCol = mix(vec3(0.55, 0.6, 0.75), vec3(0.95, 0.85, 0.72), U.lamp.mul(0.6)).mul(U.sky.mul(mix(float(0.6), float(0.3), U.day)).add(U.lamp.mul(0.35)).add(0.08)); // 낮엔 하늘빛을 덜 받아 하얗게 날지 않게
  const fogAlpha = clamp(fog.mul(density).mul(0.82), 0, 0.95);
  const view = cameraPosition.sub(positionWorld).normalize();
  const normal = normalWorldGeometry.normalize();
  const facing = abs(normal.dot(view)).clamp(0, 1);
  const reflected = view.negate().reflect(normal);
  const fresnel = facing.oneMinus().pow(5).mul(0.96).add(0.04);
  const sky = mix(U.horizon.mul(0.68), U.zenith, smoothstep(-0.18, 0.8, reflected.y));
  // 객실 쪽에서 천장과 벽 쪽을 비추는 시야에는 따뜻한 램프 반사가 남는다.
  const lamp = rgb(0xffcb90).mul(U.lamp).mul(smoothstep(-0.32, 0.55, reflected.y).mul(0.65).add(0.30));
  const reflectedInside = mix(lamp, sky, U.day);
  const insideReflection = fresnel.mul(mix(0.36, 0.27, U.day)).mul(fogAlpha.oneMinus());
  const insideAlpha = fogAlpha.add(insideReflection);
  const insideColor = fogCol.mul(fogAlpha).add(reflectedInside.mul(insideReflection)).div(max(insideAlpha, 0.001));

  // 정면에서는 객실이 비치고, 옆으로 갈수록 하늘 반사가 따뜻한 투과광을 덮는다.
  const outsideReflection = fresnel.mul(0.70);
  const transmitted = mix(0.22, 0.48, U.lamp).mul(outsideReflection.oneMinus());
  const warm = rgb(0xffc27a).mul(U.lamp.mul(1.85).add(0.28));
  const outsideAlpha = transmitted.add(outsideReflection);
  const outsideColor = warm.mul(transmitted).add(sky.mul(outsideReflection)).div(outsideAlpha);
  m.colorNode = inside.select(insideColor, outsideColor);
  // 밖에서 창으로 날아 들어올 때: 유리에 가까워질수록 따뜻한 판을 걷어, 유리를 지나는 순간 화면이 확 바뀌지 않게 한다
  const approach = smoothstep(0.3, 2.6, cameraPosition.distance(positionWorld));
  m.opacityNode = inside.select(insideAlpha, outsideAlpha.mul(approach));
  m.mrtNode = mrt({ output, normal: vec4(0, 0, 0, 0) });
  return m;
}

/** 출입문 간유리: 복도의 은은한 불빛이 위에서 비치는 반투명 */
export function frostedDoor() {
  const m = new THREE.MeshBasicNodeMaterial();
  const p = positionLocal;
  const frost = mx_noise_float(vec3(p.x.mul(40), p.y.mul(40), p.z.mul(40))).mul(0.08).add(1);
  const grad = smoothstep(0.9, 2.0, p.y).mul(0.6).add(0.4);
  m.colorNode = rgb(0xe8b882).mul(grad).mul(frost).mul(U.lamp.mul(0.6).add(0.25)).mul(1.1);
  return m;
}

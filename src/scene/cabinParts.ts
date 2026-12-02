// 객실의 부품: 객실의 상태를 쥐지 않는 도우미들 (모양 만들기, 외곽선, 햇빛 줄기·먼지·빗줄기, 별자리 한 칸).
import * as THREE from 'three/webgpu';
import {
  abs, cos, float, hash, instanceIndex, instancedBufferAttribute, length, mix, mrt, mx_noise_float, output, positionLocal, positionWorld, sin, smoothstep,
  time, uniform, uv, vec2, vec3, vec4,
} from 'three/tsl';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { U } from '../shaders/env';
import { rgb, sunAmount, sunPatch } from '../shaders/toon';

export function sampleTrip(curve: THREE.CatmullRomCurve3, u: number) {
  // Validate the arc-length mapping before CatmullRom uses it to index control points.
  const t = curve.getUtoTmapping(u, 0);
  if (!(t >= 0 && t <= 1)) return;
  const p = curve.getPoint(t);
  if (Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z)) return p;
}

export function roundedRect(x0: number, y0: number, x1: number, y1: number, r = 0.06) {
  const s = new THREE.Shape();
  s.moveTo(x0 + r, y0);
  s.lineTo(x1 - r, y0); s.quadraticCurveTo(x1, y0, x1, y0 + r);
  s.lineTo(x1, y1 - r); s.quadraticCurveTo(x1, y1, x1 - r, y1);
  s.lineTo(x0 + r, y1); s.quadraticCurveTo(x0, y1, x0, y1 - r);
  s.lineTo(x0, y0 + r); s.quadraticCurveTo(x0, y0, x0 + r, y0);
  const g = new THREE.ShapeGeometry(s, 8);
  const p = g.attributes.position, t = g.attributes.uv;
  for (let i = 0; i < p.count; i++) t.setXY(i, (p.getX(i) - x0) / (x1 - x0), (p.getY(i) - y0) / (y1 - y0));
  return g;
}

export function meshesOf(root: THREE.Object3D) {
  const out: THREE.Mesh[] = [];
  root.traverse((o) => { if (o instanceof THREE.Mesh) out.push(o); });
  return out;
}

/** ink_ 메시에 inverted-hull 외곽선을 붙인다 */
export function addHull(m: THREE.Mesh, hull: THREE.Material) {
  const g = m.geometry.clone();
  for (const k of Object.keys(g.attributes)) if (k !== 'position') g.deleteAttribute(k);
  const smooth = mergeVertices(g, 1e-4);
  smooth.computeVertexNormals();
  const h = new THREE.Mesh(smooth, hull);
  h.name = 'hull';
  m.add(h);
}

/** 낮 햇빛 줄기 (high): 부스 큰 창 모양 그대로 해 반대 방향으로 늘인 가산 기둥 */
export function sunBeams() {
  const g = new THREE.Group();
  const geo = new THREE.BoxGeometry(1, 1, 1).translate(0.5, 0.5, 0.5);
  for (const side of [-1, 1]) {
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    const p = positionLocal;
    const start = vec3(side * 1.46, float(0.8).add(p.y.mul(1.13)), float(-0.82).add(p.x.mul(1.64)));
    m.positionNode = start.sub(U.sunDir.mul(p.z.mul(3.4)));
    const vis = smoothstep(0.03, 0.15, U.sunDir.x.mul(side)).mul(smoothstep(0.02, 0.1, U.sunDir.y)).mul(sunAmount());
    const edge = smoothstep(0, 0.2, p.x).mul(smoothstep(1, 0.8, p.x)).mul(smoothstep(0, 0.2, p.y)).mul(smoothstep(1, 0.8, p.y));
    const drift = mx_noise_float(positionWorld.mul(1.3).add(vec3(0, time.mul(0.08), 0))).mul(0.35).add(0.65);
    m.colorNode = vec3(1.0, 0.86, 0.6).mul(float(1).sub(p.z).pow(1.6)).mul(edge).mul(drift).mul(vis).mul(0.15);
    m.mrtNode = mrt({ output, normal: vec4(0, 0, 0, 0) });
    const mesh = new THREE.Mesh(geo, m);
    mesh.frustumCulled = false;
    mesh.layers.set(SPRITE_LAYER);
    mesh.renderOrder = 6;
    g.add(mesh);
  }
  return g;
}

/** 햇빛 속 먼지 (high): 부스 안을 천천히 떠다니다 햇빛 자국 안에 들어오면 반짝인다 */
export function dust(count: number) {
  const m = new THREE.SpriteNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  const i = float(instanceIndex);
  const h = (k: number) => hash(i.add(k));
  const t = time.mul(0.15);
  const P = vec3(h(1).mul(2.8).sub(1.4), h(2).mul(1.8).add(0.4), h(3).mul(2.6).sub(1.3))
    .add(vec3(sin(t.add(h(4).mul(20))).mul(0.15), sin(t.mul(0.7).add(h(5).mul(20))).mul(0.1), cos(t.add(h(6).mul(20))).mul(0.15)));
  m.positionNode = P;
  m.scaleNode = h(7).mul(0.006).add(0.004);
  const q = uv().sub(0.5);
  const tw = sin(time.mul(h(8).mul(3).add(1)).add(h(9).mul(40))).mul(0.4).add(0.6);
  m.colorNode = vec3(1.0, 0.92, 0.75).mul(smoothstep(0.5, 0.0, length(q))).mul(sunPatch(P)).mul(sunAmount()).mul(tw).mul(1.6);
  m.mrtNode = mrt({ output, normal: vec4(0, 0, 0, 0) });
  const s = new THREE.Sprite(m);
  s.count = count;
  s.frustumCulled = false;
  s.layers.set(SPRITE_LAYER);
  return s;
}

/** 빗줄기: 테라스 차양 밖·열차 뒤쪽 공간에 떨어지는 가는 빛줄기 (비 계열일 때만) */
export function rainStreaks(count: number, snow: THREE.UniformNode<'float', number>) {
  const m = new THREE.SpriteNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  const i = float(instanceIndex);
  const h = hash(i.add(3));
  const fall = time.mul(hash(i.add(5)).mul(0.6).add(1.4)).mul(mix(1, 0.16, snow)).add(h).fract();
  m.positionNode = vec3(
    hash(i.add(7)).mul(mix(16, 32, snow)).sub(mix(8, 16, snow)).add(fall.mul(U.wind).mul(0.12)),
    mix(6.5, 10, snow).sub(fall.mul(mix(8.5, 12, snow))),
    mix(hash(i.add(11)).mul(-14).sub(4.9), hash(i.add(11)).mul(28).sub(14), snow),
  );
  m.scaleNode = mix(vec2(0.012, 0.42), vec2(hash(i.add(17)).mul(0.044).add(0.031)), snow);
  const q = uv().sub(0.5);
  const streak = smoothstep(0.5, 0.0, abs(q.x).mul(2)).mul(smoothstep(0.5, 0.1, abs(q.y)));
  const flake = smoothstep(0.5, 0.17, length(q));
  m.colorNode = mix(vec3(0.7, 0.8, 1.0).mul(streak).mul(0.55), vec3(0.88, 0.94, 1).mul(flake), snow).mul(U.rain);
  m.mrtNode = mrt({ output, normal: vec4(0, 0, 0, 0) });
  const s = new THREE.Sprite(m);
  s.count = count;
  s.frustumCulled = false;
  s.layers.set(SPRITE_LAYER);
  return s;
}

/**
 * 스프라이트·선·창유리(mrtNode를 쓰는 투명 재질)는 레이어 1에만 둔다.
 * three r187에서 mrtNode 재질은 MRT 없는 패스(수면 반사, main의 compileAsync)에서 빈 출력 구조체 셰이더 오류가 난다.
 * - 수면 반사: stations/mirrorLake.ts가 반사 가상 카메라를 레이어 0으로 고정
 * - 미리 컴파일: post.ts가 생성 직후 레이어 1을 켜고 한 프레임 그린 뒤 다시 끈다.
 *   그래서 compileAsync는 이 재질들을 건너뛰고, 본 카메라는 첫 update에서 레이어 1을 켠다.
 */
export const SPRITE_LAYER = 1;

export const MAX_STARS = 64; // 별자리 하나의 별 수 상한

/** 별자리 한 칸: 별은 인스턴스 스프라이트 하나(드로콜 1), 선은 LineSegments 하나. 재질·버퍼는 처음 한 번만 만든다. */
export interface Slot {
  stars: THREE.Sprite;
  pos: THREE.InstancedBufferAttribute;
  size: THREE.InstancedBufferAttribute;
  line: THREE.LineSegments;
  opacity: THREE.UniformNode<'float', number>;
  from: THREE.Vector3[];  // 유리 위 위치
  to: THREE.Vector3[];    // 하늘의 최종 방향 (작게 모인 별자리)
  cam: THREE.Vector3;
  n: number;
  t: number;              // < 0 이면 빈 칸
}
export function makeSlot(): Slot {
  const opacity = uniform(0);
  const pos = new THREE.InstancedBufferAttribute(new Float32Array(MAX_STARS * 3), 3);
  const size = new THREE.InstancedBufferAttribute(new Float32Array(MAX_STARS), 1);
  pos.setUsage(THREE.DynamicDrawUsage);
  size.setUsage(THREE.DynamicDrawUsage);
  const m = new THREE.SpriteNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  m.positionNode = instancedBufferAttribute(pos);
  m.scaleNode = instancedBufferAttribute(size);
  const q = uv().sub(0.5);
  const core = smoothstep(0.5, 0.0, length(q)).pow(2.5);
  const cross = smoothstep(0.04, 0.0, abs(q.x)).mul(smoothstep(0.5, 0.0, abs(q.y))).max(
    smoothstep(0.04, 0.0, abs(q.y)).mul(smoothstep(0.5, 0.0, abs(q.x))));
  const tw = sin(time.mul(4).add(hash(float(instanceIndex)).mul(30))).mul(0.15).add(0.85);
  m.colorNode = rgb(0xfff0c0).mul(core.add(cross.mul(0.7))).mul(opacity).mul(tw).mul(5);
  m.mrtNode = mrt({ output, normal: vec4(0, 0, 0, 0) });
  const stars = new THREE.Sprite(m);
  stars.count = 0;
  stars.frustumCulled = false;
  stars.layers.set(SPRITE_LAYER);
  const lm = new THREE.LineBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  lm.colorNode = rgb(0xffd890).mul(opacity).mul(2.2);
  lm.mrtNode = mrt({ output, normal: vec4(0, 0, 0, 0) });
  const lg = new THREE.BufferGeometry();
  lg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAX_STARS * 3), 3).setUsage(THREE.DynamicDrawUsage));
  lg.setIndex(new THREE.BufferAttribute(new Uint16Array(MAX_STARS * 4), 1));
  const line = new THREE.LineSegments(lg, lm);
  line.frustumCulled = false;
  line.layers.set(SPRITE_LAYER);
  stars.visible = line.visible = false;
  return { stars, pos, size, line, opacity, from: [], to: [], cam: new THREE.Vector3(), n: 0, t: -1 };
}

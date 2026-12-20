import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mix, normalWorld, positionWorld, smoothstep, texture, vec2, vec3 } from 'three/tsl';
import { U } from '../../shaders/env';
import { outdoorFog } from '../../shaders/sky';
import { rgb } from '../../shaders/toon';
import { lampSpacing, tunnelHalf, tunnelCenter } from '../tunnel';

// One continuous barrel vault. The portal faces and the lining share the same opening.
export function alpineTunnel(stone: THREE.Texture, snow: THREE.Texture, daylight: THREE.Node<'vec3'>) {
  const group = new THREE.Group();
  group.name = 'alpine-tunnel';
  const half = tunnelHalf;
  const wall = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
  const p = positionWorld;
  const z = p.z.add(U.offset).sub(tunnelCenter);
  const portal = normalWorld.z.abs().greaterThan(.5);
  const wallUV = vec2(z, p.y);
  const vaultUV = vec2(z, p.x);
  const mapping = portal.select(vec2(p.x, p.y), normalWorld.y.abs().greaterThan(.7).select(vaultUV, wallUV));
  const grain = texture(stone, mapping.div(2.65)).rgb;
  const end = smoothstep(half - 8, half + .3, z.abs());
  const lit = mix(vec3(.054, .073, .115), daylight, end);
  const delta = z.div(lampSpacing).fract().sub(.5).mul(lampSpacing);
  const pool = vec3(p.x.abs().sub(3.46), p.y.sub(1.48), delta).length();
  const amber = rgb(0xffac54).mul(pool.mul(1.28).add(1).pow(-2)).mul(3.8);
  const rib = lampSpacing / 2;
  const seam = smoothstep(rib - .6, rib - .1, delta.abs()).mul(-.46).add(1);
  const foot = smoothstep(-1.1, -.24, p.y).mul(.64).add(.36);
  wall.colorNode = outdoorFog(grain.mul(lit.add(amber)).mul(seam).mul(foot));
  const masonry: THREE.BufferGeometry[] = [];
  const iron: THREE.BufferGeometry[] = [];
  const lamps: THREE.BufferGeometry[] = [];
  const cuboid = (parts: THREE.BufferGeometry[], x: number, y: number, z: number, w: number, h: number, d: number) =>
    parts.push(new THREE.BoxGeometry(w,h,d).translate(x,y,z));
  const tunnel = new THREE.Shape();
  tunnel.moveTo(-3.8,-1.2);
  tunnel.lineTo(-3.8,1.6);
  tunnel.absarc(0,1.6,3.8,Math.PI,0,true);
  tunnel.lineTo(3.8,-1.2);
  tunnel.lineTo(8,-1.2);
  tunnel.lineTo(5.2,5.4);
  tunnel.lineTo(4.6,6.15);
  tunnel.lineTo(-4.6,6.15);
  tunnel.lineTo(-5.2,5.4);
  tunnel.lineTo(-8,-1.2);
  tunnel.closePath();
  masonry.push(new THREE.ExtrudeGeometry(tunnel, { depth: 2*half, bevelEnabled: false, curveSegments: 24 }).translate(0,0,-half));
  for (let i = -half; i <= half; i += lampSpacing) {
    const rim = Math.abs(i) === half;
    const thickness = rim ? .58 : .22;
    const arch = new THREE.Shape();
    arch.absarc(0,1.6,3.56,0,Math.PI,false);
    arch.absarc(0,1.6,rim ? 4.23 : 3.85,Math.PI,0,true);
    arch.closePath();
    masonry.push(new THREE.ExtrudeGeometry(arch, {depth: thickness, bevelEnabled: true, bevelSize: .025, bevelThickness: .025, bevelSegments: 1}).translate(0,0,i-thickness/2));
    for (const s of [-1,1]) {
      cuboid(masonry,s * 3.89,.22,i,.66,2.76,thickness);
      cuboid(masonry,s * 3.85,1.57,i,.83,.19,thickness+.19);
      if (i === half) continue;
      const l = i + lampSpacing/2;
      cuboid(iron,s*3.74,1.48,l,.17,.68,.26);
      cuboid(lamps,s*3.57,1.48,l,.19,.39,.18);
      for (const h of [1.25,1.71]) cuboid(iron,s*3.57,h,l,.29,.075,.29);
      for (const k of [-1,1]) cuboid(iron,s*3.47,1.48,l+k*.086,.018,.42,.018);
    }
  }
  const brass = new THREE.MeshBasicNodeMaterial();
  brass.colorNode = rgb(0x543728).mul(normalWorld.y.mul(.36).add(.58));
  const glass = new THREE.MeshBasicNodeMaterial();
  glass.colorNode = rgb(0xffcd87).mul(3.4);
  for (const [parts, mat] of [[masonry, wall], [iron, brass], [lamps, glass]] as const) {
    const geometry = mergeGeometries(parts.map(g => g.index ? g.toNonIndexed() : g));
    group.add(new THREE.Mesh(geometry, mat));
  }
  // A snow ridge wraps the vault. Its ends recede behind the masonry so
  // the crest never cuts across the opening, even on the last triangle row.
  const cap = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
  const facing = normalWorld.dot(U.sunDir).max(0).mul(.44).add(.67);
  cap.colorNode = outdoorFog(texture(snow, vec2(p.x,z).div(8)).rgb.mul(daylight).mul(facing));
  const ridge = new THREE.PlaneGeometry(1, 1, 112, 64);
  const v = ridge.attributes.position;
  for (let i = 0; i < v.count; i++) {
    const x = v.getX(i) * 92, t = v.getY(i) * 2;
    const span = Math.abs(x);
    const wing = THREE.MathUtils.smoothstep(span, 5, 22);
    const along = t * (half - .12 + wing * (9 + 4 * Math.sin(x * .47)));
    const flank = 1 - THREE.MathUtils.smoothstep(span, 5, 44 + 3 * Math.sin(along * .22));
    const crest = 1 - THREE.MathUtils.smoothstep(Math.abs(t), .61, 1);
    const relief = 2.1 * Math.sin(x * .17 + t * 3) + 1.3 * Math.cos(x * .29 - t * 4)
      + .53 * Math.sin(x * .8 + along * .56) + .23 * Math.cos(x * 1.8 - along);
    const y = -1.65 + flank * (7.98 * (1 - wing) + crest * (5.8 + relief + wing * 7));
    v.setXYZ(i, x, y, along);
  }
  ridge.computeVertexNormals();
  group.add(new THREE.Mesh(ridge, cap));
  return group;
}

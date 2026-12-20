import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { attribute, cameraPosition, mix, normalWorld, positionLocal, positionWorld, smoothstep, time, vec3 } from 'three/tsl';
import { U } from '../../shaders/env';
import { outdoorFog } from '../../shaders/sky';
import { rgb, sunAmount } from '../../shaders/toon';
import { platformLamp } from './stationLight';

const enamel = { wheat: 0x9e5625, frostForest: 0x99cee3, flowerGarden: 0xe49eac, cloudSea: 0x466997, mirrorLake: 0x39968f };

// One merged mesh per suspension point. Origin is the eye screwed into the beam.
export function chime(parent: THREE.Object3D, kind: keyof typeof enamel, x: number, y: number, z: number) {
  const parts: THREE.BufferGeometry[] = [];
  const brass = 0xbb8544, edge = 0xf1c785, bronze = 0x563c29;
  function add(g: THREE.BufferGeometry, color: number) {
    const piece = g.index ? g.toNonIndexed() : g;
    const tint = new THREE.Color(color);
    const buffer = new THREE.BufferAttribute(new Float32Array(piece.attributes.position.count * 3), 3);
    for (let i = 0; i < buffer.count; i++) buffer.setXYZ(i, tint.r, tint.g, tint.b);
    piece.setAttribute('patina', buffer);
    parts.push(piece);
  }
  function wire(top: number, bottom: number, offset = 0) {
    add(new THREE.CylinderGeometry(.006, .006, bottom - top, 6).translate(0, -(top + bottom) / 2, offset), bronze);
  }
  function hoop(radius: number, depth: number, angle = 0) {
    add(new THREE.TorusGeometry(radius, .009, 6, 40).rotateY(Math.PI / 2 + angle).translate(0, -depth, 0), edge);
  }
  hoop(.027, .022);
  wire(.04, .21);
  if (kind === 'wheat' || kind === 'mirrorLake') {
    const profile = [[.134,-.418],[.148,-.407],[.146,-.39],[.12,-.36],[.1,-.27],[.082,-.235],[.045,-.215],[.02,-.21],[0,-.21]];
    add(new THREE.LatheGeometry(profile.map(([r,h]) => new THREE.Vector2(r,h)), 32), brass);
    for (const [r,h] of [[.142,.4],[.104,.29],[.088,.246]]) {
      add(new THREE.TorusGeometry(r,.006,6,32).rotateX(Math.PI / 2).translate(0,-h,0), edge);
    }
    wire(.21,.49);
    add(new THREE.SphereGeometry(.034,16,10).translate(0,-.445,0), bronze);
    add(new THREE.OctahedronGeometry(.055).scale(1,1.8,1).translate(0,-.575,0), enamel[kind]);
  } else if (kind === 'cloudSea') {
    hoop(.208,.41);
    hoop(.184,.41,1.02);
    add(new THREE.TorusGeometry(.202,.011,6,48).rotateX(1.2).translate(0,-.41,0), brass);
    wire(.21,.62);
    add(new THREE.SphereGeometry(.083,24,16).translate(0,-.41,0), enamel[kind]);
  } else {
    add(new THREE.CylinderGeometry(.036,.142,.062,24).translate(0,-.235,0), brass);
    for (let i = -2; i <= 2; i++) {
      const end = .67 - Math.abs(i) * .079 + i * .014;
      wire(.26,end,i*.054);
      if (kind === 'frostForest') {
        add(new THREE.CylinderGeometry(.016,.016,end-.37,10).translate(0,-(end+.37)/2,i*.054),0xc4bdb0);
      }
      add(new THREE.OctahedronGeometry(.026).scale(1,2,1).translate(0,-end,i*.054),enamel[kind]);
    }
  }
  const geometry = mergeGeometries(parts);
  const mat = new THREE.MeshBasicNodeMaterial({side: THREE.DoubleSide});
  const gust = time.mul(2.7).add(z).sin().add(U.drift.mul(.36).sin().mul(.47));
  const angle = gust.mul(U.wind.min(12).mul(.006).add(.013));
  const p = positionLocal;
  mat.positionNode = vec3(p.x, p.y.mul(angle.cos()).sub(p.z.mul(angle.sin())), p.y.mul(angle.sin()).add(p.z.mul(angle.cos())));
  const n = normalWorld.normalize();
  const view = cameraPosition.sub(positionWorld).normalize();
  const sky = n.y.mul(.35).add(.55).mul(U.day);
  const direct = n.dot(U.sunDir).max(0).mul(sunAmount());
  const shine = n.dot(view.add(U.sunDir).normalize()).max(0).pow(45).mul(direct);
  const light = platformLamp().mul(.46).add(.085);
  // Polished edges pick up the bright strip of sky above the dark deck.
  const reflection = n.mul(n.dot(view).mul(2)).sub(view);
  const band = smoothstep(.03, .32, reflection.y).mul(smoothstep(.35, .8, reflection.y).oneMinus());
  const patina = attribute('patina', 'vec3');
  const base = patina.mul(vec3(1,.69,.4).mul(light).add(sky).add(direct.mul(.45)));
  const sweep = smoothstep(0,.09,p.y.add(U.arrivalAge.mul(.54)).add(z*.012).abs()).oneMinus();
  const rim = n.dot(view).abs().oneMinus().pow(3);
  const glint = mix(rgb(0xffcb83),rgb(enamel[kind]),.32).mul(sweep.mul(rim.add(.28)).mul(2.5));
  const reflected = patina.mul(band).mul(U.day.mul(.85).add(.22));
  mat.colorNode = outdoorFog(base.mul(.72).add(reflected).add(glint).add(shine.mul(2)).add(rim.mul(.17)));
  const mesh = new THREE.Mesh(geometry,mat);
  mesh.position.set(x,y,z);
  mesh.name = 'chime-' + kind;
  parent.add(mesh);
  return mesh;
}

import type { WorldState } from '../types';
import { platformStar } from '../systems/stationStars';
import * as THREE from 'three/webgpu';
import { texture } from 'three/tsl';
import { rgb, toon } from '../shaders/toon';

type Lamps = Parameters<typeof toon>[0]['lamps'];
const tau = Math.PI * 2;
const table = .7075;
const watchX = -.946, watchZ = .035;

function print(width: number, height: number, owned: Set<THREE.Texture>, draw: (c: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  draw(canvas.getContext('2d')!);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  owned.add(map);
  return map;
}

function chart(c: CanvasRenderingContext2D, paths: DOMPoint[][]) {
  let seed = 148;
  const rand = () => (seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296;
  const paper = c.createRadialGradient(380, 440, 60, 380, 440, 660);
  paper.addColorStop(0, '#f1dfb6');
  paper.addColorStop(1, '#ba905d');
  c.fillStyle = paper;
  c.fillRect(0, 0, 768, 1024);
  for (let i = 0; i < 23000; i++) {
    c.fillStyle = i % 2 ? '#7e411321' : '#fff9cf38';
    c.fillRect(768 * rand(), 1024 * rand(), 1 + rand() * 3, 1);
  }
  c.strokeStyle = '#825831';
  c.lineWidth = 3;
  c.strokeRect(20, 20, 728, 984);
  c.lineWidth = 1;
  c.strokeRect(27, 27, 714, 970);
  c.fillStyle = '#503824';
  c.textAlign = 'center';
  c.font = '26px Georgia, serif';
  c.fillText('A T L A S   C A E L E S T I S', 384, 71);
  function circle(r: number) {
    c.beginPath(); c.arc(0, 0, r, 0, tau); c.stroke();
  }
  for (const [x, y, r] of [[315, 366, 231], [474, 759, 178], [148, 736, 81], [628, 196, 62]]) {
    c.save();
    c.translate(x, y);
    c.strokeStyle = '#754b27';
    circle(r + 14);
    circle(r + 5);
    c.fillStyle = '#182f42';
    circle(r); c.fill();
    c.strokeStyle = '#cead72';
    for (let i = 0; i < 96; i++) {
      c.rotate(tau / 96);
      c.beginPath(); c.moveTo(0, r); c.lineTo(0, i % 4 ? r - 5 : r - 11); c.stroke();
    }
    c.beginPath(); c.arc(0, 0, r, 0, tau); c.clip();
    c.strokeStyle = '#baac8066';
    for (let i = 1; i <= 6; i++) circle(i * r / 7);
    for (let i = 0; i < 12; i++) {
      c.rotate(tau / 12);
      c.beginPath(); c.moveTo(0, 0); c.lineTo(0, r); c.stroke();
    }
    c.fillStyle = '#ffeecc';
    for (let i = 0; i < r * 3; i++) {
      c.beginPath(); c.arc((rand() * 2 - 1) * r, (rand() * 2 - 1) * r, .5 + rand() * 1.4, 0, tau); c.fill();
    }
    c.strokeStyle = '#f2c981';
    c.lineWidth = 1.6;
    for (let j = 0; j < 6; j++) {
      c.rotate(tau / 6);
      const transform = c.getTransform();
      const path: DOMPoint[] = [];
      paths.push(path);
      c.beginPath();
      for (let i = 0; i < 6; i++) {
        const u = (rand() - .5) * r * .39, v = (.23 + i * .12) * r;
        path.push(transform.transformPoint({ x: u, y: v }));
        c.lineTo(u, v); c.fillRect(u - 2.4, v - 2.4, 4.8, 4.8);
      }
      c.stroke();
    }
    c.restore();
  }
  // Contact shadows under the existing cup, book and pocket watch.
  c.save();
  c.scale(768 / .43, 1024 / .56);
  c.translate(1.32, .29);
  c.shadowColor = '#170c06df'; c.shadowBlur = 16; c.shadowOffsetY = 6;
  c.fillStyle = '#664429';
  c.fillRect(-1.157, .013, .154, .214);
  for (const [x, z, radius] of [[-1.04, -.16, .058], [watchX, watchZ, .034]]) {
    c.beginPath(); c.arc(x, z, radius, 0, tau); c.fill();
  }
  c.restore();
}

function dial(c: CanvasRenderingContext2D) {
  c.fillStyle = '#fae6b7'; c.fillRect(0, 0, 256, 256);
  c.translate(128, 128);
  c.fillStyle = '#281c18';
  c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = 'bold 23px Georgia, serif';
  for (let i = 0; i < 60; i++) {
    c.fillRect(-1, -121, 2, i % 5 ? 6 : 13);
    if (!(i % 5)) c.fillText(['XII','I','II','III','IV','V','VI','VII','VIII','IX','X','XI'][i / 5], 0, -90);
    c.rotate(tau / 60);
  }
  c.strokeStyle = '#b68b4e'; c.beginPath(); c.arc(0, 0, 69, 0, tau); c.stroke();
}

export function watchAngles(now: Date) {
  const minute = now.getMinutes() + now.getSeconds() / 60;
  return { minute: -tau * minute / 60, hour: -tau * ((now.getHours() % 12) + minute / 60) / 12 };
}

export function travelProps(lamps: Lamps, owned: Set<THREE.Texture>) {
  const group = new THREE.Group();
  const lighting = { lamps, continuous: true, interior: true };
  const paths: DOMPoint[][] = [];
  const sheet = new THREE.Mesh(new THREE.PlaneGeometry(.43, .56).rotateX(-Math.PI / 2),
    toon({ ...lighting, albedo: texture(print(768, 1024, owned, c => chart(c, paths))).rgb.mul(.67) }));
  sheet.position.set(-1.105, table + .0007, -.01);
  group.add(sheet);
  const face = new THREE.Mesh(new THREE.CircleGeometry(.031, 48).rotateX(-Math.PI / 2),
    toon({ ...lighting, albedo: texture(print(256, 256, owned, dial)).rgb.mul(.71), gloss: .15 }));
  face.position.set(watchX, table + .012, watchZ);
  group.add(face);
  const ink = toon({ ...lighting, albedo: rgb(0x1b2230) });
  const hand = (length: number, width: number, height: number) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(width, .0007, length).translate(0, 0, -.35 * length), ink);
    mesh.position.set(watchX, table + height, watchZ);
    group.add(mesh);
    return mesh;
  };
  const minute = hand(.029, .0013, .013);
  const hour = hand(.021, .0021, .014);
  let last = -1;
  const light = print(768, 1024, owned, () => {});
  const stars = new THREE.Mesh(sheet.geometry, new THREE.MeshBasicMaterial({
    map: light, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  stars.position.copy(sheet.position);
  stars.position.y += .0002;
  stars.visible = false;
  group.add(stars);
  let age = 5;
  const point = new THREE.Vector3();
  const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -sheet.position.y);
  function tap(ray: THREE.Ray) {
    if (ray.direction.y >= 0 || !ray.intersectPlane(plane, point)) return;
    const { x, z } = point;
    if (Math.hypot(x - watchX, z - watchZ) < .054) return 'watch';
    if (Math.abs(x - sheet.position.x) > .215 || Math.abs(z - sheet.position.z) > .28 ||
        (x > -1.16 && x < -1 && z > .01 && z < .23) || Math.hypot(x + 1.04, z + .16) < .07) return;
    const px = (x + 1.32) * 768 / .43, py = (z + .29) * 1024 / .56;
    let nearest = Infinity, chosen = paths[0];
    for (const path of paths) for (const star of path) {
      const distance = Math.hypot(star.x - px, star.y - py);
      if (distance < nearest) { nearest = distance; chosen = path; }
    }
    illuminate(chosen, '#ffce78');
    age = 0;
  }
  function illuminate(chosen: { x: number; y: number }[], color: string) {
    const c = light.image.getContext('2d')!;
    c.clearRect(0, 0, 768, 1024);
    c.strokeStyle = color;
    c.lineWidth = 3;
    c.beginPath();
    for (const p of chosen) c.lineTo(p.x, p.y);
    c.stroke();
    for (const p of chosen) {
      const halo = c.createRadialGradient(p.x, p.y, 1, p.x, p.y, 40);
      halo.addColorStop(0, '#fffde3');
      halo.addColorStop(.15, color);
      halo.addColorStop(1, color + '00');
      c.fillStyle = halo;
      c.fillRect(p.x - 40, p.y - 40, 80, 80);
      c.fillStyle = '#ffffee';
      c.fillRect(p.x - 2, p.y - 14, 4, 28);
      c.fillRect(p.x - 12, p.y - 2, 24, 4);
    }
    light.needsUpdate = true;
  }
  let active: ReturnType<typeof platformStar>;
  let strength = 0, phase = 0;
  function update(state: WorldState, dt: number) {
    const { now } = state;
    age += dt;
    if (age < 5) {
      active = undefined;
      strength = 0;
      stars.material.opacity = Math.min(age * 4, 1, (5 - age) / 2) * (.9 + .1 * Math.sin(age * 5));
    } else {
      const target = platformStar(state);
      if (target && target !== active) {
        illuminate(target.points.map(([x, y]) => ({ x: 287 + (x - 50) * 3.4, y: 348 + (y - 30) * 3.4 })), target.color);
        active = target;
        phase = 0;
      }
      phase += dt;
      strength = THREE.MathUtils.clamp(strength + (target ? dt / 2 : -dt), 0, 1);
      stars.material.opacity = strength * (.75 + .14 * Math.sin(phase * 2));
    }
    stars.visible = stars.material.opacity > 0;
    const second = Math.floor(now.getTime() / 1000);
    if (second === last) return;
    last = second;
    const angles = watchAngles(now);
    minute.rotation.y = angles.minute;
    hour.rotation.y = angles.hour;
  }
  return { group, update, tap };
}

export function travelHardware(brass: THREE.BufferGeometry[], leather: THREE.BufferGeometry[]) {
  const gold = (w: number, h: number, d: number, x: number, y: number, z: number) =>
    brass.push(new THREE.BoxGeometry(w, h, d).translate(x, y, z));
  brass.push(new THREE.CylinderGeometry(.036, .035, .01, 48).translate(watchX, table + .006, watchZ));
  brass.push(new THREE.TorusGeometry(.033, .0032, 8, 48).rotateX(Math.PI / 2).translate(watchX, table + .012, watchZ));
  brass.push(new THREE.SphereGeometry(.0024, 8, 6).translate(watchX, table + .015, watchZ));
  brass.push(new THREE.CylinderGeometry(.005, .005, .01, 12).rotateX(Math.PI / 2).translate(watchX, table + .008, watchZ - .039));
  const chain = new THREE.CatmullRomCurve3([
    new THREE.Vector3(watchX, table + .008, watchZ - .044), new THREE.Vector3(-.923, .711, -.064),
    new THREE.Vector3(-.94, .711, -.134), new THREE.Vector3(-.916, .711, -.213),
  ]);
  for (let i = 0; i <= 32; i++) {
    const point = chain.getPointAt(i / 32), dir = chain.getTangentAt(i / 32);
    brass.push(new THREE.TorusGeometry(.0033, .0008, 4, 10).scale(1, 1.55, 1)
      .rotateX(Math.PI / 2).rotateZ(i % 2 ? .7 : -.7).rotateY(Math.atan2(dir.x, dir.z))
      .translate(point.x, point.y, point.z));
  }
  // The luggage rack starts at y=2.0. The suitcase faces the aisle (+X).
  for (const z of [.3, .6]) {
    leather.push(new THREE.BoxGeometry(.011, .207, .048).translate(-1.045, 2.13, z));
    gold(.014, .072, .059, -1.036, 2.144, z);
    gold(.018, .022, .034, -1.024, 2.153, z);
    for (const y of [2.117, 2.172]) gold(.019, .006, .006, -1.033, y, z);
  }
  leather.push(new THREE.BoxGeometry(.009, .012, .512).translate(-1.048, 2.145, .45));
  const grip = new THREE.CatmullRomCurve3([.37, .39, .51, .53].map((z, i) =>
    new THREE.Vector3(i === 0 || i === 3 ? -1.036 : -.991, 2.133, z)));
  leather.push(new THREE.TubeGeometry(grip, 18, .011, 8));
  for (const z of [.37, .53]) gold(.024, .045, .035, -1.037, 2.133, z);
  for (const z of [.218, .682]) for (const y of [2.05, 2.21]) {
    leather.push(new THREE.BoxGeometry(.012, .046, .058).translate(-1.049, y, z));
    brass.push(new THREE.SphereGeometry(.006, 8, 5).translate(-1.041, y, z));
  }
  for (const [x, z, h] of [[-1.08, .12, .7375], [1.1, .1, .7475]]) {
    for (const side of [-1, 1]) {
      for (const end of [-1, 1]) {
        const w = x < 0 ? .08 : .075, l = x < 0 ? .11 : .1;
        gold(.026, .002, .005, x + side * (w - .018), h, z + end * (l - .007));
        gold(.005, .002, .026, x + side * (w - .007), h, z + end * (l - .018));
      }
    }
  }
}

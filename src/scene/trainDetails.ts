import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

/** build_train.py의 객차 지붕 곡률과 환기구 위치를 따라가는 판금 부속. */
export function roofDetails() {
  const pieces: THREE.BufferGeometry[] = [];
  const radius = 3.48, arc = Math.asin(1.64 / radius);
  for (const z of [-3.19, -2.1, -.7, .7, 2.1, 3.19]) {
    pieces.push(new THREE.TorusGeometry(radius, .024, 6, 32, arc * 2)
      .rotateZ(Math.PI / 2 - arc).translate(0, -.7, z));
    for (let i = -6; i <= 6; i++) {
      const a = arc * i / 6;
      pieces.push(new THREE.SphereGeometry(.029, 6, 4)
        .translate(3.495 * Math.sin(a), 3.495 * Math.cos(a) - .7, z));
    }
  }
  for (const z of [-1.4, 0, 1.4]) {
    pieces.push(new RoundedBoxGeometry(.47, .052, .47, 1, .018).translate(0, 2.795, z));
    for (let i = 0; i < 3; i++) {
      pieces.push(new RoundedBoxGeometry(.43, .031, .43, 1, .012).translate(0, 2.85 + i * .058, z));
    }
    pieces.push(new THREE.CylinderGeometry(.11, .25, .073, 16).translate(0, 3.014, z));
  }
  const flat = pieces.map(g => g.index ? g.toNonIndexed() : g);
  const geometry = mergeGeometries(flat);
  for (const g of new Set([...pieces, ...flat])) g.dispose();
  return geometry;
}

// Boiler spans z=9.1..13.3 in build_train.py. Keep the return pipes above the moving rods.
export function boilerDetails() {
  const parts: THREE.BufferGeometry[] = [];
  for (const side of [-1, 1]) {
    const line = new THREE.CatmullRomCurve3([
      new THREE.Vector3(.62 * side, 1.28, 9.13),
      new THREE.Vector3(.85 * side, 1.24, 9.4),
      new THREE.Vector3(.85 * side, 1.18, 12.68),
      new THREE.Vector3(.86 * side, 1.05, 13.03),
      new THREE.Vector3(.87 * side, .63, 13.11),
    ]);
    parts.push(new THREE.TubeGeometry(line, 36, .038, 10));
    for (const t of [.18, .39, .6, .81]) {
      const joint = new THREE.CylinderGeometry(.061, .061, .084, 12);
      joint.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), line.getTangentAt(t)));
      const v = line.getPointAt(t);
      parts.push(joint.translate(v.x, v.y, v.z));
    }
  }
  for (const z of [9.44, 10.74, 12.04, 12.9]) {
    for (let i = -7; i <= 7; i++) {
      const a = i * Math.PI / 12;
      parts.push(new THREE.SphereGeometry(.023, 7, 5).translate(.8 * Math.sin(a), 1.2 + .8 * Math.cos(a), z));
    }
  }
  // The smokebox door crown ends at z=14.165. Seat the handwheel on
  // the existing brass boss and leave clearance for both hinge straps.
  parts.push(new THREE.TorusGeometry(.224, .018, 8, 40).translate(0, 1.2, 14.202));
  for (let i = 0; i < 3; i++) {
    parts.push(new THREE.CylinderGeometry(.013, .013, .447, 8)
      .rotateZ(i * Math.PI / 3).translate(0, 1.2, 14.202));
  }
  for (const i of [0, 1, 2, 3, 5, 6, 7]) {
    const a = i * Math.PI / 4;
    const x = Math.cos(a), y = Math.sin(a);
    parts.push(new THREE.BoxGeometry(.164, .049, .042).rotateZ(a)
      .translate(x * .653, 1.2 + y * .653, 14.116));
    parts.push(new THREE.CylinderGeometry(.034, .034, .085, 6).rotateX(Math.PI / 2)
      .translate(x * .714, 1.2 + y * .714, 14.108));
  }
  const geo = mergeGeometries(parts);
  for (const part of parts) part.dispose();
  return geo;
}

// Machined tyre faces and hub studs share one geometry on the three driver axles.
// In axle space the tread radius is .60 and the coupling rods start at |x|=.823.
export function driverDetails(train: THREE.Object3D, material: THREE.Material) {
  const parts: THREE.BufferGeometry[] = [];
  for (const side of [-1, 1]) {
    const profile = [[.536, .742], [.542, .747], [.586, .747], [.6, .738], [.61, .727]];
    parts.push(new THREE.LatheGeometry(profile.reverse().map(([r, x]) => new THREE.Vector2(r, x)), 64)
      .rotateZ(-side * Math.PI / 2));
    parts.push(new THREE.TorusGeometry(.12, .008, 6, 32).rotateY(Math.PI / 2).translate(.794 * side, 0, 0));
    for (let k = 0; k < 8; k++) {
      const a = k * Math.PI / 4;
      parts.push(new THREE.CylinderGeometry(.016, .016, .018, 6).rotateZ(Math.PI / 2)
        .translate(.802 * side, .094 * Math.cos(a), .094 * Math.sin(a)));
    }
  }
  const geometry = mergeGeometries(parts);
  parts.forEach(g => g.dispose());
  for (let i = 0; i < 3; i++) {
    const axle = train.getObjectByName('gear_dw' + i);
    if (!axle) continue;
    const trim = new THREE.Mesh(geometry, material);
    trim.name = 'driver-trim-' + i;
    trim.receiveShadow = true;
    axle.add(trim);
  }
}

// Local origin is the end of the canopy arm. The cage swings with the glass.
export function lanternCage() {
  const parts: THREE.BufferGeometry[] = [
    new THREE.CylinderGeometry(.011,.019,.042,16).translate(0,-.014,0),
    new THREE.SphereGeometry(.016,16,8),
    new THREE.CylinderGeometry(.022,.031,.014,16).translate(0,-.026,0),
  ];
  for (const [y,r] of [[-.057,.086],[-.079,.067],[-.266,.071],[-.289,.068]]) {
    parts.push(new THREE.TorusGeometry(r,.004,6,32).rotateX(Math.PI/2).translate(0,y,0));
  }
  for (let i=0;i<6;i++) {
    const a = Math.PI*i/3;
    const wire = new THREE.CatmullRomCurve3([[-.049,.073],[-.08,.067],[-.17,.079],[-.267,.071],[-.302,.066]]
      .map(([y,r])=>new THREE.Vector3(Math.cos(a)*r,y,Math.sin(a)*r)));
    parts.push(new THREE.TubeGeometry(wire,12,.0034,6,false));
  }
  return mergeGeometries(parts);
}

// Raised coach mouldings below the waist rail, aligned with the three window bays.
export function coachPanels() {
  const parts: THREE.BufferGeometry[] = [];
  for (const side of [-1, 1]) {
    for (const [center, width] of [[-2.02,1.86],[0,1.91],[2.02,1.86]]) {
      const corner = .087, half = width / 2;
      const outline = new THREE.Shape();
      outline.moveTo(-half + corner, -.094);
      outline.lineTo(half - corner, -.094);
      outline.absarc(half - corner, -.007, corner, -Math.PI/2, 0, false);
      outline.lineTo(half, .456);
      outline.absarc(half - corner, .456, corner, 0, Math.PI/2, false);
      outline.lineTo(-half + corner, .543);
      outline.absarc(-half + corner, .456, corner, Math.PI/2, Math.PI, false);
      outline.lineTo(-half, -.007);
      outline.absarc(-half + corner, -.007, corner, Math.PI, 1.5*Math.PI, false);
      const points = outline.getPoints(4).slice(0,-1).map(p => new THREE.Vector3(side*1.562,p.y,center+p.x));
      const path = new THREE.CatmullRomCurve3(points,true);
      parts.push(new THREE.TubeGeometry(path,96,.013,6,true));
    }
  }
  const geometry = mergeGeometries(parts);
  for (const part of parts) part.dispose();
  return geometry;
}

// Fixed hardware in build_train.py coordinates. Keep the rotating axles clear.
export function chassisDetails() {
  const parts: THREE.BufferGeometry[] = [];
  for (const side of [-1, 1]) {
    const x = side * .85;
    parts.push(new THREE.CylinderGeometry(.185,.18,.054,24).rotateX(Math.PI/2).translate(x,-.05,14.707));
    parts.push(new THREE.TorusGeometry(.132,.012,6,24).translate(x,-.05,14.49));
    for (const dz of [-2.8,-1.8,1.8,2.8]) {
      parts.push(new THREE.BoxGeometry(.13,.215,.245).translate(side*.91,-.45,dz));
      parts.push(new THREE.CylinderGeometry(.08,.096,.048,16).rotateZ(-side*Math.PI/2)
        .translate(side*.992,-.49,dz));
      for (const offset of [-.083,.083]) {
        parts.push(new THREE.CylinderGeometry(.019,.019,.032,6).rotateZ(Math.PI/2)
          .translate(side*.984,-.389,dz+offset));
      }
    }
    const tankX = side*.89;
    parts.push(new THREE.CylinderGeometry(.15,.15,1.76,20).rotateX(Math.PI/2).translate(tankX,-.463,0));
    for (const z of [-.88,-.56,.56,.88]) {
      parts.push(new THREE.TorusGeometry(.15,.015,6,20).translate(tankX,-.463,z));
      if (Math.abs(z)<.8) parts.push(new THREE.BoxGeometry(.36,.055,.068).translate(tankX,-.315,z));
    }
  }
  const geometry = mergeGeometries(parts);
  for (const part of parts) part.dispose();
  return geometry;
}

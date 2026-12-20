import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import * as THREE from 'three/webgpu';
import { float, fwidth, positionGeometry, mix, modelWorldMatrix, normalWorld, positionLocal, positionWorld, smoothstep, texture, vec2, vec3, vec4 } from 'three/tsl';
import { U } from '../../shaders/env';
import { farTies, rgb, toon } from '../../shaders/toon';
import { LOOP } from '../env';
import { tunnelCenter, tunnelHalf } from '../tunnel';
import { receiveHeadlamp, receiveTrainShadow } from '../trainLighting';

// Project onto the unbent span so the grain stays attached through curves.
// Only the coping needs mortar joints. Arch wedges already have physical gaps.
export function bridgeTrim(rock: THREE.Texture) {
  const p = positionGeometry;
  const grain = texture(rock, vec2(p.z, p.y.add(p.x.abs().mul(.63))).div(2.4)).rgb;
  const course = smoothstep(-2.5, -1.5, p.y);
  const joint = p.z.div(1.5).add(.5).fract().sub(.5).abs();
  const seam = smoothstep(.002, .014, joint).oneMinus()
    .mul(smoothstep(.012, .055, fwidth(p.z)).oneMinus()).mul(course);
  const lip = smoothstep(-1.45, -1.34, p.y).mul(.24).add(.76);
  return grain.mul(.56).add(rgb(0x62594e)).mul(seam.mul(.44).oneMinus()).mul(lip);
}

type Route = 'wheat' | 'mirrorLake' | 'frostForest' | 'flowerGarden';
const reach = { wheat: 20, mirrorLake: 28, frostForest: -16, flowerGarden: -18 };
const RAIL_TOP = -.83;
const GAP = .75;

// Lateral displacement in the train frame. The wheelbase, platform and tunnel
// have straight tangents. Both phase terms repeat exactly at the route seam.
export function railOffset(z: THREE.Node<'float'>, route: Route) {
  const along = z.add(U.offset);
  const platform = smoothstep(28, 184, along.sub(LOOP / 2).abs());
  const approach = route === 'frostForest'
    ? platform.mul(smoothstep(tunnelHalf + 9, 155, along.sub(tunnelCenter).abs())) : platform;
  const turn = U.offset.add(z.mul(.52)).mul(4 * Math.PI / LOOP).cos();
  return smoothstep(17, 169, z.abs()).mul(approach).mul(turn).mul(reach[route]);
}

// Instancing is applied before positionNode. These meshes have only translation
// in their world matrix, so all spans, fasteners and foliage share one bend.
export function curveRailway(group: THREE.Object3D, route: Route) {
  const seen = new Set<THREE.NodeMaterial>();
  group.traverse(object => {
    if (!(object instanceof THREE.Mesh)) return;
    const mat = object.material;
    if (!(mat instanceof THREE.NodeMaterial) || seen.has(mat)) return;
    seen.add(mat);
    const vertex = (mat.positionNode ?? positionLocal) as THREE.Node<'vec3'>;
    const z = modelWorldMatrix.mul(vec4(vertex,1)).z;
    mat.positionNode = vertex.add(vec3(railOffset(z,route),0,0));
  });
}

export function railway(root: THREE.Group, route: Route, deckMap: THREE.Texture, rock: THREE.Texture) {
  const track = new THREE.Group(), sleepers = new THREE.Group();
  track.name = 'curved-railway';
  const localX = positionWorld.x.sub(railOffset(positionWorld.z,route));
  const xz = vec2(localX, positionWorld.z.add(U.offset));
  const worn = texture(deckMap,xz.mul(vec2(.34,1.7))).rgb;
  const edge = smoothstep(.019,.036,localX.abs().sub(.72).abs());
  const steel = receiveHeadlamp(toon({ albedo: mix(rgb(0x61483a),mix(rgb(0xb3b5b2),rgb(0x747775),edge),
    normalWorld.y.max(0)), lamps: [], gloss: .47, shininess: 52, glossColor: rgb(0xdfe6ff), outdoor: true, continuous: true }));
  const railSection = new THREE.BoxGeometry(.07,.12,3600,1,1,1800);
  for (const x of [-.72,.72]) {
    const rail = new THREE.Mesh(railSection,steel);
    rail.position.set(x, RAIL_TOP-.06, 0);
    track.add(rail);
  }
  const timber = worn.mul(vec3(.58,.46,.37)).add(rgb(0x291e16));
  const wood = receiveTrainShadow(toon({ albedo: timber, lamps: [], outdoor: true, continuous: true }));
  const gravel = texture(rock,xz.mul(1.45)).rgb;
  const shoulder = smoothstep(.94,1.55,localX.abs());
  const grit = texture(rock,xz.mul(3.8)).g;
  const ballastTone = gravel.r.mul(1.15).add(grit.mul(.64)).clamp(0,1);
  const bed = mix(rgb(0x282423),rgb(0x938679),ballastTone).mul(shoulder.mul(.43).add(.57));
  const ballast = receiveTrainShadow(toon({ albedo: bed, lamps: [], outdoor: true, continuous: true }));
  const foundation = new THREE.Mesh(new THREE.BoxGeometry(3.1,.32,3600,1,1,1800),ballast);
  foundation.position.y = -1.168;
  track.add(foundation);
  const sl = new THREE.InstancedMesh(new THREE.BoxGeometry(2.3,.08,.22),wood,640);
  const mtx = new THREE.Matrix4();
  for (let i=0; i<sl.count; i++) sl.setMatrixAt(i,mtx.makeTranslation(0,RAIL_TOP-.16,(i-sl.count/2)*GAP));
  sleepers.add(sl);
  track.add(sleepers);
  const cycle = xz.y.div(GAP);
  const coverage = tieCoverage(cycle);
  const distant = receiveTrainShadow(toon({albedo: mix(bed,timber,coverage), lamps: [], outdoor: true, continuous:true}));
  const cover = new THREE.Mesh(new THREE.PlaneGeometry(2.3,3600,1,1800).rotateX(-Math.PI/2),farTies(distant));
  cover.position.y = RAIL_TOP-.115;
  cover.renderOrder = -1;
  track.add(cover);
  const iron = toon({albedo:rgb(0x554b43),lamps:[],outdoor:true,continuous:true});
  const clips = new THREE.InstancedMesh(fasteners(RAIL_TOP),iron,160);
  for (let i=0; i<clips.count; i++) clips.setMatrixAt(i,mtx.makeTranslation(0,0,(i-80)*GAP));
  sleepers.add(clips);
  curveRailway(track, route);
  root.add(track);
  return sleepers;
}

export function tieCoverage(cycle: THREE.Node<'float'>) {
  const aa = fwidth(cycle).max(.001);
  const stripe = smoothstep(float(.147).sub(aa.mul(.5)),float(.147).add(aa.mul(.5)),
    cycle.add(.5).fract().sub(.5).abs()).oneMinus();
  return mix(stripe,.293,smoothstep(.25,.85,aa));
}

export function fasteners(top: number) {
  const parts: THREE.BufferGeometry[] = [];
  for (const x of [-.72,.72]) {
    parts.push(new THREE.BoxGeometry(.27,.024,.17).translate(x,top-.11,0));
    for (const dx of [-.096,.096]) {
      parts.push(new THREE.CylinderGeometry(.023,.029,.04,6).translate(x+dx,top-.083,0));
    }
  }
  const geometry = mergeGeometries(parts);
  for (const part of parts) part.dispose();
  return geometry;
}

// Match the abutments in blender/build_cloudsea.py. Beyond 300 m the
// bevels and individual arch blocks project below a pixel on small screens.
export function distantArch() {
  const wall = new THREE.Shape();
  wall.moveTo(-12,-1.15);
  wall.lineTo(-12,-105);
  wall.lineTo(-9.15,-105);
  for (let i=0;i<=12;i++) {
    const a = i*Math.PI/12;
    wall.lineTo(-9.15*Math.cos(a), -12.5+9.15*Math.sin(a));
  }
  wall.lineTo(9.15,-105);
  wall.lineTo(12,-105);
  wall.lineTo(12,-1.15);
  wall.closePath();
  return new THREE.ExtrudeGeometry(wall,{depth:5.52,bevelEnabled:false})
    .translate(0,0,-2.76).rotateY(Math.PI/2);
}

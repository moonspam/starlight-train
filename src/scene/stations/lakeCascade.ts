import { bridgeTrim, distantArch, railOffset } from './railway';
import { SimplexNoise } from 'three/addons/math/SimplexNoise.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import * as THREE from 'three/webgpu';
import { mix, mx_noise_float, normalWorld, positionLocal, positionWorld, smoothstep, texture, time, uniform, uv, vec2, vec3 } from 'three/tsl';
import { U } from '../../shaders/env';
import { outdoorFog } from '../../shaders/sky';
import { rgb, toon } from '../../shaders/toon';
import { SPRITE_LAYER } from '../cabinParts';
import { receiveTrainShadow } from '../trainLighting';

export function viaduct(model: THREE.Group, masonry: THREE.Texture, rock = masonry) {
  const group = new THREE.Group();
  const damp = smoothstep(-17,-12,positionWorld.y).mul(.41).add(.59);
  const across = positionWorld.x.sub(railOffset(positionWorld.z, 'mirrorLake'));
  const recess = smoothstep(1.65, 2.35, across.abs()).mul(.48).add(.52);
  const shade = mix(recess, normalWorld.y.mul(.32).add(.68), smoothstep(-3,-1,positionWorld.y));
  const blocks = texture(masonry, uv().mul(.44)).rgb.mul(.64).mul(shade).mul(damp);
  const stone = receiveTrainShadow(toon({ albedo: blocks, outdoor: true, continuous: true, lamps: [] }));
  const along = positionWorld.z.add(U.offset);
  const lateral = across.abs();
  const coping = texture(masonry, vec2(across,along).div(2.35)).rgb;
  const edge = smoothstep(2.24,2.65,lateral).mul(.49).oneMinus();
  const stain = smoothstep(.96,1.62,lateral).mul(.54).add(.46);
  const slabs = smoothstep(.0,.017,along.div(1.5).fract().sub(.5).abs()).mul(.33).add(.67);
  const paving = coping.mul(vec3(.88,.82,.77)).mul(edge).mul(stain).mul(slabs);
  const trim = receiveTrainShadow(toon({ albedo: mix(bridgeTrim(rock).mul(shade).mul(damp),paving,
    smoothstep(.5,.92,normalWorld.y).mul(smoothstep(-1.3,-1.04,positionWorld.y))),
    outdoor: true, continuous: true, lamps: [] }));
  const transform = new THREE.Matrix4();
  const compact = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches;
  const detailCount = compact ? 17 : 49;
  const spans: THREE.InstancedMesh[] = [], distant: THREE.InstancedMesh[] = [];
  model.traverse(o => {
    if (!(o instanceof THREE.Mesh)) return;
    spans.push(new THREE.InstancedMesh(o.geometry, o.material.name === 'trim' ? trim : stone, detailCount));
    o.material.dispose();
  });
  if (compact) {
    distant.push(new THREE.InstancedMesh(distantArch(),stone,49-detailCount),
      new THREE.InstancedMesh(new THREE.BoxGeometry(6,.44,24,1,1,4).translate(0,-1.23,0),trim,49-detailCount));
  }
  group.add(...spans,...distant);
  // Exchange detail only when crossing a span boundary, never at a fixed point on the bridge.
  let previous = -1;
  function setSpanDetail(z: number) {
    const start = THREE.MathUtils.clamp(Math.round(24-z/24)-Math.floor(detailCount/2),0,49-detailCount);
    if (previous === start) return;
    previous = start;
    for (const mesh of [...spans,...distant]) {
      const near = spans.includes(mesh);
      for (let i=0;i<mesh.count;i++) {
        const index = near ? start+i : i < start ? i : i+detailCount;
        mesh.setMatrixAt(i,transform.makeTranslation(0,0,(index-24)*24));
      }
      mesh.instanceMatrix.needsUpdate = true;
      mesh.boundingSphere = null;
    }
  }
  setSpanDetail(0);
  // Low brass marker lamps are attached to the parapets at the piers.
  const lantern = new THREE.MeshBasicNodeMaterial();
  lantern.colorNode = rgb(0xffbf72).mul(U.day.oneMinus().pow(2).mul(3.8).add(.52));
  const bronze = toon({albedo: rgb(0x554636), lamps: [], outdoor: true, continuous: true, gloss: .32});
  const fitting = mergeGeometries([
    new THREE.CylinderGeometry(.12,.175,.19,12).translate(0,-.06,0),
    new THREE.CylinderGeometry(.18,.19,.045,12).translate(0,-.14,0),
    new THREE.CylinderGeometry(.16,.14,.04,16).translate(0,.035,0),
    new THREE.CylinderGeometry(.058,.155,.083,16).translate(0,.285,0),
    ...Array.from({length:4},(_,i)=>new THREE.CylinderGeometry(.011,.011,.22,6)
      .translate(.124*Math.cos(i*Math.PI/2),.15,.124*Math.sin(i*Math.PI/2))),
  ]);
  const mounts = new THREE.InstancedMesh(fitting,bronze,48);
  const bulbs = new THREE.InstancedMesh(new THREE.CylinderGeometry(.107,.115,.2,16),lantern,48);
  for (let i=0; i<48; i++) {
    const x = i%2 ? -2.77 : 2.77, z = (Math.floor(i/2)-11.5)*24;
    mounts.setMatrixAt(i,transform.makeTranslation(x,-.425,z));
    bulbs.setMatrixAt(i,transform.makeTranslation(x,-.275,z));
  }
  group.add(mounts,bulbs);
  group.name = 'lake-viaduct';
  return Object.assign(group,{setSpanDetail});
}

// All vertical coordinates here are relative to the reflecting surface.
export function lakeCascade(rock: THREE.Texture, moss: THREE.Texture, trees: THREE.Texture) {
  const group = new THREE.Group();
  group.name = 'mirror-falls';
  const spray = uniform(0);
  const light = mix(vec3(.072,.135,.26), vec3(1,.99,.94), U.day)
    .mul(mix(vec3(1),vec3(1.25,.75,.54),U.dusk)).mul(U.rain.mul(-.3).add(1));
  const cliff = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
  // Sample in metres so the bedding wraps around the rock instead of stretching
  // over the shoulders. Dark seepage follows the channels below the lip.
  const p = positionLocal;
  const bedding = p.y.add(p.z.mul(.14)).add(p.x.mul(.25));
  const st = vec2(p.z.add(p.x.mul(.5)), bedding).div(10);
  const vein = mx_noise_float(vec3(st.mul(vec2(1.9,.87)), 7));
  const joint = mx_noise_float(vec3(st.mul(vec2(2,9)), 14));
  const green = smoothstep(.02,.69,vein.add(normalWorld.y.mul(.9)).add(joint.mul(.18)));
  const grain = texture(rock,st.yx.mul(3.7)).g;
  const splash = smoothstep(.04,1.35,p.y.add(joint.mul(.34))).oneMinus();
  const surface = mix(texture(rock,st).rgb, texture(moss,st.mul(.83)).rgb,green)
    .mul(grain.mul(.35).add(.92)).mul(mix(vec3(1),vec3(.49,.6,.63),splash));
  const direct = normalWorld.dot(U.sunDir).max(0).mul(.74).add(.41);
  const wet = smoothstep(6,13,p.z.abs().add(vein.mul(3))).mul(.49).add(.51);
  const relief = smoothstep(-.62,.36,joint).mul(.39).add(.61);
  cliff.colorNode = outdoorFog(surface.mul(direct).mul(light).mul(wet).mul(relief)
    .mul(smoothstep(0,5,p.y).mul(.45).add(.55)));

  let seed = 735;
  const random = () => (seed = Math.imul(seed,1664525) + 1013904223 >>> 0) / 4294967296;
  const simplex = new SimplexNoise({ random });
  const noise = (x:number,y:number) => simplex.noise(x,y);
  const ease = THREE.MathUtils.smoothstep;
  const shoulder = (z:number) => ease(Math.abs(z), 14, 68);
  const height = (z:number) => (46 + ease(Math.abs(z),6,13) *
    (1 + 5*noise(z*.042,3) + 1.75*noise(z*.18,1) + .65*noise(z*.68,9))) * (1-shoulder(z)) - 3;
  const profile = (z:number, y:number) => {
    const layer = y + z*.14 + .67*noise(z*.12,y*.08);
    const notch = 1 - Math.abs(noise(z*.105,layer*.063));
    const step = Math.tanh(4*noise(z*.045,layer*.26));
    const grain = .46*noise(z*.41,y*.24)+.22*noise(z*1.14,y*1.19);
    const flank = ease(Math.abs(z),6,12);
    const shelf = (1-ease(y,12,17)) * 6 * (1-ease(Math.abs(z-11),1,6));
    return -47 + shelf - shoulder(z)*33 + 4*(1-ease(y,0,20)) + grain
      + flank*(4.2*notch + 1.65*step + 2.3*noise(z*.12,y*.025));
  };
  const face = new THREE.PlaneGeometry(1,1,216,96);
  const v = face.attributes.position;
  for (let i=0; i<v.count; i++) {
    const z = -v.getX(i)*142, t = v.getY(i)+.5;
    const y = -3 + t*(height(z)+3);
    v.setXYZ(i,profile(z,y),y,z);
  }
  face.computeVertexNormals();
  group.add(new THREE.Mesh(face,cliff));

  // Sink the bases into the ridge, using different stretches of the lakeside forest.
  const canopy = new THREE.MeshBasicNodeMaterial({side: THREE.DoubleSide,alphaTest:.47});
  const leaves = texture(trees);
  canopy.colorNode = outdoorFog(leaves.rgb.mul(light).mul(.89));
  canopy.opacityNode = leaves.a;
  const stands: THREE.BufferGeometry[] = [];
  for (const side of [-1,1]) for (let row=0;row<2;row++) {
    const bank = new THREE.PlaneGeometry(1,1,86,1);
    const a = bank.attributes.position;
    for (let i=0;i<a.count;i++) {
      const u = a.getX(i)+.5;
      const z = side*(8+u*51);
      const top = height(z);
      const crown = (6+row*2+noise(z*.24,row)*1.6)*(1-ease(Math.abs(z),40,58));
      a.setXYZ(i,profile(z,top)-.6-row*1.4,top-2.1+(a.getY(i)+.5)*crown,z);
      bank.attributes.uv.setX(i,u*.49+row*.37+side*.08);
    }
    stands.push(bank);
  }
  // Wrap the waterfall in overlapping wooded headlands. Both the rock and
  // the tree line sample the same crest so their reflections meet at the shore.
  const hills: THREE.BufferGeometry[] = [];
  for (const [cx,cz,rx,rz,rise,lean] of [
    [-106,-12,51,154,35,.21], [-86,-73,43,73,16,-.28],
    [-67,-59,30,36,7,.38], [-99,91,44,102,23,-.36],
    [139,63,43,92,14,.35], [104,102,36,57,8,-.17],
  ]) {
    const crest = (t:number) => {
      const z = cz + t*rz;
      const x = cx + lean*t*rz + 6*noise(z*.033,cx);
      const y = (1-t*t) * (rise + 3*noise(z*.05,cz)) - 2;
      return {x,y,z};
    };
    const slope = new THREE.PlaneGeometry(1,1,20,84);
    const pos = slope.attributes.position;
    for (let i=0;i<pos.count;i++) {
      const u = pos.getX(i)*2;
      const {x,y,z} = crest(pos.getY(i)*2);
      const h = y - (rise+4)*u*u + Math.abs(u)*4*noise(u*4,z*.09);
      pos.setXYZ(i,x+rx*u,h,z);
    }
    slope.computeVertexNormals();
    hills.push(slope);
    const forest = new THREE.PlaneGeometry(1,1,84,1);
    const a = forest.attributes.position;
    for (let i=0;i<a.count;i++) {
      const t = a.getX(i)*2;
      const {x,y,z} = crest(t);
      const crown = (8+noise(z*.15,cx)*2)*(1-ease(Math.abs(t),.7,1));
      a.setXYZ(i,x,y-1.3+(a.getY(i)+.5)*crown,z);
    }
    stands.push(forest);
  }
  group.add(new THREE.Mesh(mergeGeometries(hills),cliff));
  group.add(new THREE.Mesh(mergeGeometries(stands),canopy));

  // Faceted fragments gather on ledges and at the foot of the cliff.
  const fragments: THREE.BufferGeometry[] = [];
  const pose = new THREE.Object3D();
  for (let i=0;i<185;i++) {
    const shore = i<95;
    const z = (i%2 ? -1 : 1)*(7+random()*42);
    const y = shore ? -.35 : random()*height(z)*.89;
    const radius = shore ? .55+random()**2*3.6 : 1.15+random()*3.3;
    const chunk = new THREE.IcosahedronGeometry(1,1);
    const a = chunk.attributes.position;
    for (let j=0;j<a.count;j++) {
      const x=a.getX(j), h=a.getY(j), depth=a.getZ(j);
      const cut = .94 + .21*noise(x*2+depth+i,h*1.7);
      a.setXYZ(j,x*cut,Math.min(.54,h*cut),depth*cut);
    }
    pose.position.set(profile(z,y)+(shore ? random()*7 : -.8),y,z);
    pose.rotation.set(-.18+random()*.35,random()*Math.PI,.35*random()-.17);
    pose.scale.set(radius,radius*(.55+random()*.76),radius*(.68+random()*.77));
    pose.updateMatrix();
    chunk.applyMatrix4(pose.matrix);
    chunk.computeVertexNormals();
    fragments.push(chunk);
  }
  group.add(new THREE.Mesh(mergeGeometries(fragments),cliff));
  const foam = mix(vec3(.18,.34,.55),vec3(.9,.97,1),U.day).mul(U.rain.mul(-.24).add(1));
  const curtain = new THREE.MeshBasicNodeMaterial({transparent:true,depthWrite:false,side:THREE.DoubleSide});
  const x = uv().x, y = uv().y;
  // Equal time steps cover more distance lower down the fall.
  const down = y.oneMinus();
  const age = down.add(.009).sqrt();
  const travel = age.sub(time.mul(.326));
  const drift = mx_noise_float(vec3(positionLocal.z.mul(.48),travel.mul(6),1));
  const across = positionLocal.z.add(drift.mul(down.mul(1.23).add(.13)));
  const turbulence = mx_noise_float(vec3(across.mul(1.7),travel.mul(26),time.mul(.52)));
  const stream = mx_noise_float(vec3(across.mul(3.5),travel.mul(6),positionLocal.x.mul(.12)));
  const thread = mx_noise_float(vec3(across.mul(17),travel.mul(24),3));
  const split = mx_noise_float(vec3(across.mul(1.15),travel.mul(2.8),8));
  const veil = stream.mul(.44).add(thread.mul(.29)).add(split.mul(.55)).add(.58);
  const edge = smoothstep(.12,.5,x.sub(.5).abs().add(drift.mul(.24)).add(turbulence.mul(.13))).oneMinus();
  const broken = smoothstep(-.16,.78,veil.add(turbulence.mul(down).mul(.55)).sub(down.mul(.27)));
  curtain.opacityNode = edge.mul(broken).mul(smoothstep(0,.1,y)).mul(.88);
  const tint = mix(vec3(.52,.76,.8),vec3(1),smoothstep(.15,.92,veil.add(age.mul(.26))));
  curtain.colorNode = outdoorFog(foam.mul(tint).mul(veil.mul(.36).add(.65)));
  const ribbons: THREE.BufferGeometry[] = [];
  // Each channel leaves the rock at its own speed, then fans out in free fall.
  for (const [z0,width,reach,bend] of [
    [-14,2.4,10,-2.2],[-7,1.4,8.7,-1],[-5.1,3.7,9.8,-1.3],[-2.4,3,7.6,-.3],
    [.6,5.1,9.2,.8],[3.6,2.7,8.6,1.3],[6.4,1.75,10.1,.6],[10,2.1,8.9,1.6],
    [-4.3,1.8,11.1,-.5],[1.3,2.3,11,1.2],
  ]) {
    const sheet = new THREE.PlaneGeometry(1,1,10,36);
    const a = sheet.attributes.position;
    for(let i=0;i<a.count;i++){
      const u=a.getX(i), t=a.getY(i)+.5;
      const lip = z0 + u*width;
      const top = height(lip);
      const air = Math.sqrt(1-t);
      const flow = reach + noise(lip*1.6,5)*1.2;
      const impact = ease(1-t,.61,.74);
      const fan = u * width * (1.05 + noise(lip,8)*.61);
      const ledge = z0>9 ? impact : 0;
      a.setXYZ(i,profile(lip,top)-.18+air*flow+ledge*(3.5+u*2),top*t,
        lip+(bend+fan)*(1-t)+ledge*fan);
    }
    ribbons.push(sheet);
  }
  const water = new THREE.Mesh(mergeGeometries(ribbons),curtain);
  water.renderOrder=1;
  group.add(water);
  const cloud = new THREE.MeshBasicNodeMaterial({transparent:true,depthWrite:false,side:THREE.DoubleSide});
  const puff = mx_noise_float(vec3(uv().mul(vec2(6,3)).sub(vec2(time.mul(.16),time.mul(.23))),positionLocal.x.mul(.1)));
  const density = smoothstep(.08,.51,uv().sub(.5).length().add(puff.mul(.11))).oneMinus();
  cloud.colorNode = outdoorFog(foam);
  cloud.opacityNode = density.mul(puff.mul(.25).add(.27)).mul(spray.mul(.45).add(.55));
  for(let i=0;i<6;i++){
    const mist = new THREE.Mesh(new THREE.PlaneGeometry(34+i*2,15+i*2),cloud);
    mist.position.set(-39+i*3.6,1+i*.82,Math.sin(i*4)*6);
    mist.rotation.y = Math.PI/2 + .35*Math.sin(i);
    mist.layers.set(SPRITE_LAYER);
    mist.renderOrder=2;
    group.add(mist);
  }
  const sprayCloud = new THREE.Mesh(new THREE.PlaneGeometry(11,8),cloud);
  sprayCloud.position.set(-37,14.7,11);
  sprayCloud.rotation.y = Math.PI/2;
  sprayCloud.layers.set(SPRITE_LAYER);
  sprayCloud.renderOrder = 2;
  group.add(sprayCloud);
  const froth = new THREE.MeshBasicNodeMaterial({transparent:true, depthWrite:false});
  const ring = uv().sub(.5).length();
  const churn = mx_noise_float(vec3(uv().mul(15),time.mul(.87)));
  const wake = ring.mul(95).sub(time.mul(4)).add(churn.mul(3)).sin();
  froth.colorNode = foam;
  froth.opacityNode = smoothstep(.06,.48,ring.add(churn.mul(.082))).oneMinus().mul(wake.mul(.19).add(.53));
  const basin = new THREE.Mesh(new THREE.PlaneGeometry(26,39),froth);
  basin.layers.set(SPRITE_LAYER);
  basin.rotation.x = -Math.PI/2;
  basin.position.set(-37,.035,0);
  group.add(basin);
  return { group, spray };
}

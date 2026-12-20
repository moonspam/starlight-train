import { surfaces } from './surfaces';
import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { attribute, mix, positionLocal, smoothstep, texture, uv, vec2 } from 'three/tsl';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { FONT } from '../../font';
import { rgb, toon } from '../../shaders/toon';

// 같은 재질의 작은 부재는 한 번에 그린다.
export function fittings(parent: THREE.Object3D, owned: Set<THREE.Texture>, floor: number, oakMap?: THREE.Texture) {
  // Batch the soft footprints separately from the opaque furniture.
  const contacts: THREE.BufferGeometry[] = [];
  function contact(x: number, z: number, width: number, depth: number, strength = .74) {
    const patch = new THREE.PlaneGeometry(width, depth).rotateX(-Math.PI / 2).translate(x, floor + .006, z);
    patch.setAttribute('density', new THREE.Float32BufferAttribute([strength, strength, strength, strength], 1));
    contacts.push(patch);
  }
  const pieces = new Map<number, THREE.BufferGeometry[]>();
  const iron = 0x273838, oak = 0x875337, gold = 0xc49454;
  // X축을 바라보는 처마 장식과 창살. 직선 부재와 같은 재질끼리 병합한다.
  function arch(color: number, x: number, y: number, z: number, width: number, rise: number, radius: number) {
    const points = Array.from({ length: 25 }, (_, i) => {
      const a = Math.PI * i / 24;
      return new THREE.Vector3(x, floor + y + rise * Math.sin(a), z + width * .5 * Math.cos(a));
    });
    rib(color, points, radius);
  }
  // Curved members use station coordinates, including the actual roof height.
  function rib(color: number, points: THREE.Vector3[], radius: number) {
    if (!pieces.has(color)) pieces.set(color, []);
    const curve = points.length === 2 ? new THREE.LineCurve3(points[0], points[1]) : new THREE.CatmullRomCurve3(points);
    const tube = new THREE.TubeGeometry(curve, points.length - 1, radius, 8);
    pieces.get(color)!.push(color === oak ? tube.toNonIndexed() : tube);
  }
  function bar(color: number, x: number, y: number, z: number, w: number, h: number, d: number, roll = 0, pitch = 0) {
    if (!pieces.has(color)) pieces.set(color, []);
    const part = color === oak || color === 0x643323
      ? new RoundedBoxGeometry(w, h, d, 1, .009)
      : new THREE.BoxGeometry(w, h, d);
    pieces.get(color)!.push(part.rotateZ(roll).rotateX(pitch).translate(x, floor + y, z));
  }
  // 객실 쪽으로만 글자를 새긴 법랑판. y는 정차장 모델의 높이, railY는 처마 아래쪽.
  function sign(name: string, color: string, motif: 'snow' | 'star' | 'flower' | 'wheat',
    x: number, y: number, z: number, width: number, railY?: number) {
    if (typeof document === 'undefined') return;
    const canvas = document.createElement('canvas');
    canvas.width = 1024;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const enamel = ctx.createLinearGradient(0, 0, 0, 256);
    enamel.addColorStop(0, '#161613');
    enamel.addColorStop(.28, color);
    enamel.addColorStop(.65, color);
    enamel.addColorStop(1, '#110f0c');
    ctx.fillStyle = enamel;
    ctx.fillRect(0, 0, 1024, 256);
    ctx.strokeStyle = '#dcb574';
    for (const inset of [11, 24]) {
      ctx.lineWidth = inset === 11 ? 6 : 2;
      ctx.beginPath();
      ctx.roundRect(inset, inset, 1024 - 2 * inset, 256 - 2 * inset, 38);
      ctx.stroke();
    }
    for (const cx of [122, 902]) {
      ctx.save();
      ctx.translate(cx, 128);
      ctx.fillStyle = '#e5bf80';
      ctx.lineWidth = 5;
      const count = { snow: 6, star: 8, flower: 5, wheat: 1 }[motif];
      for (let i = 0; i < count; i++) {
        ctx.beginPath();
        if (motif === 'wheat') {
          ctx.rotate(cx < 512 ? .35 : -.35);
          ctx.fillRect(-2, -45, 4, 105);
          for (const side of [-1, 1]) {
            for (let row = 0; row < 4; row++) {
              ctx.beginPath();
              ctx.ellipse(side * 11, row * 20 - 35, 7, 14, side * .66, 0, 2 * Math.PI);
              ctx.fill();
            }
          }
        } else if (motif === 'flower') {
          ctx.ellipse(0, -29, 13, 21, 0, 0, 2 * Math.PI);
          ctx.fill();
        } else if (motif === 'snow') {
          ctx.moveTo(0, 0);
          ctx.lineTo(0, -53);
          ctx.moveTo(-14, -40);
          ctx.lineTo(0, -26);
          ctx.lineTo(14, -40);
          ctx.stroke();
        } else {
          ctx.moveTo(-10, 0);
          ctx.lineTo(0, i % 2 ? -32 : -56);
          ctx.lineTo(10, 0);
          ctx.fill();
        }
        ctx.rotate(2 * Math.PI / count);
      }
      ctx.restore();
    }
    ctx.fillStyle = '#ffebbb';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '700 144px ' + FONT;
    ctx.fillText(name, 512, 134, 610);
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 4;
    owned.add(map);
    const height = width / 4;
    const face = toon({ albedo: texture(map).rgb, lamps: [], outdoor: true, continuous: true });
    const plaque = new THREE.Mesh(new THREE.PlaneGeometry(width, height), face);
    plaque.position.set(x + .033, y, z);
    plaque.rotation.y = Math.PI / 2;
    parent.add(plaque);
    bar(iron, x, y - floor, z, .06, height + .024, width + .024);
    if (railY !== undefined) {
      const bottom = y + height / 2;
      for (const side of [-1, 1]) {
        bar(gold, x, (bottom + railY) / 2 - floor, z + side * width * .36, .018, railY - bottom, .018);
      }
    }
  }
  function seat(x: number, z: number) {
    contact(x, z, 1.34, 2.62, .48);
    for (let i = 0; i < 5; i++) bar(oak, x + i * .1 - .2, .45, z, .088, .055, 1.95);
    for (let i = 0; i < 3; i++) bar(oak, x - .23, .64 + i * .115, z, .055, .096, 1.95);
    for (const s of [-.75, .75]) {
      for (const leg of [-.26, .18]) contact(x + leg, z + s, .27, .29);
      for (let i = 0; i < 3; i++) bar(gold, x - .2, .64 + i * .115, z + s, .009, .017, .017);
      bar(iron, x, .4, z + s, .52, .055, .06);
      bar(iron, x - .26, .46, z + s, .055, .92, .055);
      bar(iron, x + .18, .2, z + s, .055, .4, .055);
    }
  }
  function fence(x: number, start: number, end: number) {
    const n = Math.ceil((end - start) / 1.55);
    for (let i = 0; i <= n; i++) {
      const z = start + (end - start) * i / n;
      bar(iron, x, .52, z, .065, 1.04, .065);
      bar(gold, x, 1.05, z, .09, .07, .09);
    }
    for (const y of [.35, .65, .99]) bar(y === .99 ? oak : iron, x, y, (start + end) / 2, .08, .05, end - start);
  }
  function lanternFrame(x: number, y: number, z: number, width: number, height: number) {
    const edge = width / 2;
    for (const side of [-1, 1]) {
      const cap = y - floor + side * height / 2;
      bar(iron, x, cap, z, width + .068, .038, width + .068);
      bar(gold, x, cap + side * .026, z, width + .026, .015, width + .026);
      for (const corner of [-1, 1]) bar(iron, x + side * edge, y - floor, z + corner * edge, .022, height, .022);
    }
    bar(iron, x, y - floor - height / 2 - .061, z, .062, .068, .062);
  }
  function trunk(x: number, z: number) {
    contact(x, z, 1.02, 1.49, .84);
    contact(x, z, .68, 1.02, .88);
    bar(0x643323, x, .21, z, .44, .41, .75);
    bar(iron, x, .31, z, .46, .032, .77);
    for (const side of [-1, 1]) {
      bar(iron, x, .215, z + side * .24, .47, .43, .052);
      bar(gold, x + .24, .3, z + side * .24, .018, .085, .075);
      bar(gold, x, .46, z + side * .085, .03, .084, .024);
    }
    bar(iron, x, .5, z, .041, .04, .2);
  }
  function finish(light?: (color: THREE.Node<'vec3'>) => THREE.Node<'vec3'>) {
    if (contacts.length) {
      const shadow = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
      const q = uv().sub(.5).abs().mul(2);
      const radius = q.x.pow(4).add(q.y.pow(4));
      shadow.opacityNode = smoothstep(.32, 1, radius.pow(.25)).oneMinus().mul(attribute('density', 'float'));
      shadow.colorNode = rgb(0x110e16);
      const patch = new THREE.Mesh(mergeGeometries(contacts), shadow);
      patch.name = 'platform-contacts';
      parent.add(patch);
      contacts.forEach(g => g.dispose());
    }
    for (const [color, parts] of pieces) {
      const metal = color === iron || color === gold;
      let albedo = rgb(color);
      if (oakMap && (color === oak || color === 0x643323)) {
        const grain = texture(oakMap, positionLocal.yx.add(positionLocal.xz.mul(.48)).div(vec2(.86, 1.52))).rgb;
        albedo = color === oak ? grain.mul(.86) : mix(rgb(color), grain.mul(rgb(0xbb6846)), .68);
      }
      albedo = albedo.mul(surfaces().foot(floor));
      const material = toon({ albedo, continuous: true, lamps: [], outdoor: true, gloss: metal ? .32 : .075, shininess: metal ? 42 : 18 });
      if (light) material.colorNode = light(material.colorNode as THREE.Node<'vec3'>);
      parent.add(new THREE.Mesh(mergeGeometries(parts), material));
      parts.forEach(g => g.dispose());
    }
  }
  return { arch, rib, bar, contact, trunk, sign, seat, fence, lanternFrame, finish, iron, oak, gold };
}

export function shade(width: number, depth: number, opacity: number) {
  const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
  mat.colorNode = rgb(0x101321);
  mat.opacityNode = smoothstep(.03, .5, uv().sub(.5).length()).oneMinus().mul(opacity);
  return new THREE.Mesh(new THREE.PlaneGeometry(width, depth).rotateX(-Math.PI / 2), mat);
}

// Follow the same instance ordering as the photo cards, including quality changes.
export function treeShade(trees: THREE.InstancedMesh[], y: number, size: number) {
  const patch = shade(size, size * .87, .45);
  const shadows = new THREE.InstancedMesh(patch.geometry, patch.material, trees.length * trees[0].count);
  const m = new THREE.Matrix4(), scale = new THREE.Vector3(), origin = new THREE.Vector3();
  for (let i = 0; i < trees[0].count; i++) trees.forEach((tree, j) => {
    tree.getMatrixAt(i, m);
    scale.setFromMatrixScale(m);
    origin.setFromMatrixPosition(m);
    m.makeScale(scale.x, 1, scale.z).setPosition(origin.x, y + .012, origin.z);
    shadows.setMatrixAt(i * trees.length + j, m);
  });
  return shadows;
}

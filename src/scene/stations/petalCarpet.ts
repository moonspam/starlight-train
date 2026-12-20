import * as THREE from 'three/webgpu';

// Bake overlapping petals once per garden. Wrap each stroke across the tile
// boundaries before mip generation so distant flowers blend without seams.
export function petalCarpet() {
  const size = 1024, mask = size-1;
  const pixels = new Uint8ClampedArray(size*size*4);
  let seed = 7403;
  const random = () => (seed = (Math.imul(seed,1664525)+1013904223)>>>0)/4294967296;
  for (let i=0;i<pixels.length;i+=4) {
    pixels[i]=139; pixels[i+1]=77; pixels[i+2]=85; pixels[i+3]=255;
  }
  for (let i=0;i<6200;i++) {
    const cx = Math.floor(random()*size), cy = Math.floor(random()*size);
    const angle = random()*Math.PI*2, length = 10+random()*13;
    const width = length*(.44+random()*.36), lean = random()*.36-.18;
    const dx = Math.cos(angle), dy = Math.sin(angle);
    const tint = random(), value = 201+random()*55;
    const limit = Math.ceil(length)+4;
    for (let y=-limit;y<=limit;y++) for (let x=-limit;x<=limit;x++) {
      const v = (x*dx+y*dy)/length;
      const u = (y*dx-x*dy)/width - lean*v*v;
      const edge = u*u + v*v + (v>.68 ? Math.max(0,.32-Math.abs(u)*1.6) : 0);
      if (edge>1.45) continue;
      const k = (((cy+y)&mask)*size+((cx+x)&mask))*4;
      if (edge>1) {
        const occlusion = .78+(edge-1)*.49;
        pixels[k]*=occlusion; pixels[k+1]*=occlusion; pixels[k+2]*=occlusion;
        continue;
      }
      const ridge = Math.max(0,1-Math.abs(u)*14);
      const light = value*(.98+.095*v+.055*u+.07*ridge-.06*edge);
      const blush = (1-v)*.065;
      pixels[k]=light;
      pixels[k+1]=light*(.68+tint*.27-blush);
      pixels[k+2]=light*(.76+tint*.21-blush*.72);
    }
  }
  const map = new THREE.DataTexture(new Uint8Array(pixels.buffer),size,size);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.generateMipmaps = true;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.magFilter = THREE.LinearFilter;
  map.anisotropy = 8;
  map.needsUpdate = true;
  return map;
}

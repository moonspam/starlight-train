import { expect, test, vi } from 'vitest';
import * as THREE from 'three/webgpu';
import { disposeTree } from '../loader';

test('mobile bridge swaps near spans without gaps or duplicate piers', async () => {
  vi.stubGlobal('location', { search: '' });
  vi.stubGlobal('matchMedia', () => ({matches:true}));
  try {
    const { viaduct } = await import('./lakeCascade');
    const input = new THREE.Group();
    for (const name of ['stone','trim']) {
      const mat = new THREE.MeshBasicMaterial();
      mat.name = name;
      input.add(new THREE.Mesh(new THREE.BoxGeometry(),mat));
    }
    const map = new THREE.Texture();
    const bridge = viaduct(input,map);
    const expected = Array.from({length:49},(_,i)=>(i-24)*24);
    const matrix = new THREE.Matrix4();
    const offsets = (mesh: THREE.InstancedMesh) => Array.from({length:mesh.count},(_,i)=>{
      mesh.getMatrixAt(i,matrix);
      return matrix.elements[14];
    });
    for (let z=-648;z<=648;z+=12) {
      bridge.setSpanDetail(z);
      for (const j of [0,1]) {
        const near = offsets(bridge.children[j] as THREE.InstancedMesh);
        const far = offsets(bridge.children[j+2] as THREE.InstancedMesh);
        expect(near.length).toBe(17);
        expect([...near,...far].sort((a,b)=>a-b)).toEqual(expected);
        expect(near.some(p=>Math.abs(p+z)<=12)).toBe(Math.abs(z)<=588);
      }
    }
    disposeTree(bridge);
    map.dispose();
  } finally {
    vi.unstubAllGlobals();
  }
});

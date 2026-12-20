import { expect, test, vi } from 'vitest';
import * as THREE from 'three/webgpu';
import type { WorldState } from '../../types';

test('frost forest aligns the platform at the scheduled stop and releases its assets', async () => {
  vi.stubGlobal('location', { search: '' });
  const maps = Array.from({ length: 16 }, () => new THREE.Texture({ width: 1536, height: 614 } as HTMLImageElement));
  const disposals = maps.map(map => vi.spyOn(map, 'dispose'));
  const load = vi.spyOn(THREE.TextureLoader.prototype, 'loadAsync');
  maps.forEach(map => load.mockResolvedValueOnce(map));
  try {
    const { createStation } = await import('../index');
    const station = createStation('frostForest');
    await station.load('high');
    const [sky, platform] = station.root.children;
    const grove = station.root.children.find(child => child instanceof THREE.InstancedMesh)!;
    const shadows = station.root.children.find(child => child instanceof THREE.InstancedMesh &&
      child.material instanceof THREE.MeshBasicNodeMaterial && child.material.transparent) as THREE.InstancedMesh;
    expect(shadows.count).toBe(grove.count * 4);
    const highCount = grove.count;
    station.setQuality('low');
    expect(grove.count).toBeLessThan(highCount);
    expect(shadows.count).toBe(grove.count * 4);
    station.update({ progress: .395 } as WorldState, 0);
    expect(station.root.getObjectByName('alpine-tunnel')?.position.z).toBeCloseTo(0);
    station.update({ progress: 0.49 } as WorldState, 0);
    expect(platform.position.z).toBeCloseTo(24);
    expect(shadows.position.z).toBe(grove.position.z);
    station.update({ progress: 0.5 } as WorldState, 0);
    expect(platform.position.z).toBe(0);
    const releaseSky = vi.spyOn((sky as THREE.Mesh).geometry, 'dispose');
    station.dispose();
    station.dispose();
    expect(station.root.children).toHaveLength(0);
    expect(releaseSky).toHaveBeenCalledOnce();
    disposals.forEach(dispose => expect(dispose).toHaveBeenCalledOnce());
  } finally {
    load.mockRestore();
    vi.unstubAllGlobals();
  }
});

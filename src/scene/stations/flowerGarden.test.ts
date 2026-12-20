import { expect, test, vi } from 'vitest';
import { InstancedMesh, Texture, TextureLoader } from 'three/webgpu';
import type { WorldState } from '../../types';

test('flower garden fits the scheduled stop, changes density and releases its textures', async () => {
  vi.stubGlobal('location', { search: '' });
  const textures = Array.from({ length: 11 }, () => new Texture({ width: 2048, height: 819 } as HTMLImageElement));
  const disposal = textures.map(map => vi.spyOn(map, 'dispose'));
  const loader = vi.spyOn(TextureLoader.prototype, 'loadAsync');
  for (const map of textures) loader.mockResolvedValueOnce(map);
  // 그 밖에 불러오는 그림(가까운 띠)은 이 그림으로 답한다
  loader.mockResolvedValue(new Texture({ width: 4096, height: 1024 } as HTMLImageElement));
  try {
    const { createStation } = await import('../index');
    const station = createStation('flowerGarden');
    await station.load('low');
    const [, platform, beds] = station.root.children;
    const flowerTile = beds.children[0] as InstancedMesh;
    const lowCount = flowerTile.count;
    station.setQuality('high');
    expect(flowerTile.count).toBeGreaterThan(lowCount);
    station.update({ progress: .5 } as WorldState, 0);
    expect(platform.position.z).toBe(0);
    station.update({ progress: .51 } as WorldState, 0);
    expect(platform.position.z).toBeCloseTo(-24);
    station.dispose();
    station.dispose();
    expect(station.root.children).toHaveLength(0);
    for (const dispose of disposal) expect(dispose).toHaveBeenCalledTimes(1);
  } finally {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  }
});

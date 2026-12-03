import { describe, expect, it } from 'vitest';
import { float, vec3 } from 'three/tsl';
import { rgb, setToonLow, toon } from '../shaders/toon';

describe('toon PBR options', () => {
  it('toggles normal node on low quality only for continuous materials', () => {
    const lampMap = vec3(0.8, 0.5, 0.2);
    const continuousMat = toon({
      continuous: true,
      albedo: rgb(0x884422),
      lamps: [],
      lampMap,
      normal: vec3(0.5, 0.5, 1),
      roughness: float(0.4),
      gloss: 0.2,
    });
    const highNode = continuousMat.colorNode;
    setToonLow(continuousMat, true);
    expect(continuousMat.colorNode).not.toBe(highNode);
    const lowNodes = new Set();
    continuousMat.colorNode?.traverse((node) => lowNodes.add(node));
    expect(lowNodes.has(lampMap)).toBe(true);
    setToonLow(continuousMat, false);
    expect(continuousMat.colorNode).toBe(highNode);

    const stationMat = toon({
      albedo: rgb(0x884422),
      lamps: [],
      normal: vec3(0.5, 0.5, 1),
      roughness: float(0.4),
    });
    const stationNode = stationMat.colorNode;
    setToonLow(stationMat, true);
    expect(stationMat.colorNode).toBe(stationNode);
  });
});

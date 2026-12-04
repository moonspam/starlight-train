import { expect, test } from 'vitest';
import { setCompactTextures, texUrl } from './loader';

test('compact mode prefers a compact texture and falls back to the original', () => {
  const original = texUrl('pbr-leather-basecolor');
  const fallback = texUrl('pbr-brass-basecolor');
  try {
    setCompactTextures(true);
    expect(original).toBeDefined();
    expect(texUrl('pbr-leather-basecolor')).toBe(texUrl('pbr-leather-basecolor-compact'));
    expect(texUrl('pbr-leather-basecolor')).not.toBe(original);
    expect(fallback).toBeDefined();
    expect(texUrl('pbr-brass-basecolor')).toBe(fallback);
  } finally {
    setCompactTextures(false);
  }
});

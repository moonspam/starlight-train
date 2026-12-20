import { expect, test } from 'vitest';
import { fingerWidth } from './finger';

test('slow strokes and firmer pressure widen a stroke gradually', () => {
  expect(fingerWidth(.1, .5, 1)).toBeGreaterThan(fingerWidth(1.5, .5, 1));
  expect(fingerWidth(.4, .8, 1)).toBeGreaterThan(fingerWidth(.4, .2, 1));
  let width = 1;
  for (let i = 0; i < 100; i++) {
    width = fingerWidth(i % 2 ? 0 : 5, i % 2, width);
    expect(width).toBeGreaterThan(.5);
    expect(width).toBeLessThan(1.5);
  }
});

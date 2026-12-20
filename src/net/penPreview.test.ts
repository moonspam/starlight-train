import { expect, test } from 'vitest';
import { packPreview, readPreview } from './penPreview';
import { readPen } from './stroke';

test('previews stay separate from finished lines on both panes', () => {
  for (const right of [false, true]) {
    const value = packPreview([[0, .12345], [1, .9]], right, .8456);
    expect(readPreview(value)).toEqual({ stroke: [[0, .123], [1, .9]], right, width: .85 });
    expect(readPen(value)).toBeUndefined();
  }
});

test('rejects invalid preview widths, coordinates and oversized batches', () => {
  for (const width of [0, NaN, Infinity, 1.51, '1', undefined]) {
    expect(readPreview({live:[[0,0]],width})).toBeUndefined();
  }
  for (const live of [[], {r:[[0,2]]}, Array(33).fill([0,0]), null]) {
    expect(readPreview({live,width:1})).toBeUndefined();
  }
});

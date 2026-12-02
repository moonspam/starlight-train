import { expect, test } from 'vitest';
import type { Stroke } from '../types';
import { packPen, packStroke, readPen, readStroke, STROKE_POINTS } from './stroke';

test('thins a long stroke to the point limit, keeps both ends and rounds', () => {
  expect(packStroke([])).toEqual([]); // 그리기 시작
  expect(packStroke([[0.12345, 0.98765]])).toEqual([[0.123, 0.988]]);
  for (const n of [255, 256, 257, 512, 1600]) {
    const long: Stroke = Array.from({ length: n }, (_, i) => [i / n, 1 - i / n]);
    const packed = packStroke(long);
    expect(packed.length).toBeLessThanOrEqual(STROKE_POINTS);
    expect(packed.length).toBeGreaterThan(STROKE_POINTS / 3); // 필요 이상으로 솎지 않는다
    expect(packed[0]).toEqual([0, 1]);
    expect(packed.at(-1)).toEqual(packStroke([long[n - 1]])[0]);
    expect(readStroke(packed)).toBe(packed); // 보낸 것은 받는 쪽 검사를 통과한다
  }
});

test('accepts only a bounded list of points inside the window', () => {
  expect(readStroke([])).toEqual([]);
  expect(readStroke([[0, 1], [0.5, 0.5]])).toEqual([[0, 1], [0.5, 0.5]]);
  const tooMany = Array.from({ length: STROKE_POINTS + 1 }, () => [0.5, 0.5]);
  for (const bad of [null, 'x', {}, [[0.5]], [[0.5, 0.5, 0.5]], [[0.5, '0.5']], [[-0.01, 0.5]], [[0.5, 1.01]], [[NaN, 0]], [[0.5, Infinity]], [0.5, 0.5], tooMany]) {
    expect(readStroke(bad)).toBeUndefined();
  }
});

test('carries which big window a stroke was drawn on, and old tabs still read the left one', () => {
  const line: Stroke = [[0.25, 0.5], [0.75, 0.5]];
  expect(readPen(packPen(line, false))).toEqual({ stroke: line, right: false });
  expect(readPen(packPen(line, true))).toEqual({ stroke: line, right: true });
  expect(readPen(packPen([], true))).toEqual({ stroke: [], right: true }); // 그리기 시작
  expect(readStroke(packPen(line, false))).toEqual(line);                  // 예전 화면: 왼쪽 창 획은 그대로 읽는다
  expect(readStroke(packPen(line, true))).toBeUndefined();                 // 예전 화면: 오른쪽 창 획은 버린다
  for (const bad of [null, {}, { r: 'x' }, { r: [[2, 2]] }, { l: line }]) expect(readPen(bad)).toBeUndefined();
});

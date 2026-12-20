import type { Stroke } from '../types';
import { packPen, readPen, type Pen } from './stroke';

// 구버전은 미리보기 객체를 무시하고 마지막에 기존 형식의 완성된 획을 받는다.
export type Preview = { live: Pen; width: number };
export function packPreview(points: Stroke, right: boolean, width: number): Preview {
  return { live: packPen(points, right), width: Math.round(width * 100) / 100 };
}
export function readPreview(value: unknown) {
  if (!value || typeof value !== 'object' || !('live' in value) || !('width' in value)) return;
  const { live, width } = value;
  if (typeof width !== 'number' || !(width >= .5 && width <= 1.5)) return;
  const pen = readPen(live);
  if (!pen || !pen.stroke.length || pen.stroke.length > 32) return;
  return { ...pen, width };
}

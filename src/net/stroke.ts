// 창 그림 한 획을 친구에게 보내고 받는 모양. 연결 라이브러리와 떨어진 순수 로직이라 그대로 시험한다.
import type { Stroke } from '../types';

export const STROKE_POINTS = 256;
/** 친구에게 가는 모양: 왼쪽 큰 창의 획은 점 목록 그대로 (예전 화면도 읽는다), 오른쪽 큰 창의 획은 { r: 점 목록 }. */
export type Pen = Stroke | { r: Stroke };

/** 보낼 획: 점이 많으면 고르게 솎아 STROKE_POINTS개 이하로 줄이고 (끝점은 지킨다) 소수 셋째 자리로 맞춘다. */
export function packStroke(points: Stroke): Stroke {
  const step = Math.ceil(points.length / (STROKE_POINTS - 1));
  return points
    .filter((_, i) => i % step === 0 || i === points.length - 1)
    .map(([x, y]) => [Math.round(x * 1000) / 1000, Math.round(y * 1000) / 1000]);
}

/** 친구가 보낸 획은 바깥 입력이다: 0..1 안의 점 목록이어야 한다 (빈 목록은 '그리기 시작'). 틀린 값이면 undefined. */
export function readStroke(value: unknown): Stroke | undefined {
  if (!Array.isArray(value) || value.length > STROKE_POINTS) return;
  const inside = (n: unknown) => typeof n === 'number' && n >= 0 && n <= 1;
  return value.every((p) => Array.isArray(p) && p.length === 2 && p.every(inside)) ? (value as Stroke) : undefined;
}

/** 보낼 획과 그 획을 그은 창. */
export const packPen = (points: Stroke, right: boolean): Pen => (right ? { r: packStroke(points) } : packStroke(points));

/** 친구가 보낸 것을 획과 창으로. 틀린 값이면 undefined. */
export function readPen(value: unknown): { stroke: Stroke; right: boolean } | undefined {
  const right = typeof value === 'object' && value !== null && !Array.isArray(value);
  const stroke = readStroke(right ? (value as { r?: unknown }).r : value);
  return stroke && { stroke, right };
}

/** 24×24 선 그림 아이콘 (선 모양은 hud.css의 `.train-hud svg`). d에는 코드에 적어 둔 경로만 넣는다. */
export const MOON = 'M20 13.5A8.5 8.5 0 1 1 10.5 4 6.5 6.5 0 0 0 20 13.5z';
export const icon = (d: string) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;

import { expect, test } from 'vitest';
import { fitView, type ViewState } from './viewport';

const rest: ViewState = { full: 780, layout: 780, gap: 0, height: 780, top: 0, scale: 1, typing: false, touch: true };
const typing = { ...rest, typing: true };

test('fills the screen when no keyboard is up', () => {
  expect(fitView(rest)).toMatchObject({ keyboard: false, top: 0, height: undefined, unpan: false });
  expect(fitView(typing)).toMatchObject({ keyboard: false, top: 0, height: undefined });
  expect(fitView({ ...typing, height: 740, layout: 740 })).toMatchObject({ keyboard: false, top: 0, height: undefined }); // 도구막대가 나왔다
});

test('moves the scene and the HUD into the visible area when only that shrinks and pans (iPhone, Android Chrome)', () => {
  expect(fitView({ ...typing, height: 440 })).toEqual({ keyboard: true, top: 0, height: 440, follow: true });
  expect(fitView({ ...typing, height: 440, top: 170 })).toEqual({ keyboard: true, top: 170, height: 440, follow: true });
  expect(fitView({ ...typing, height: 440, top: 900 })).toEqual({ keyboard: true, top: 340, height: 440, follow: true });
  expect(fitView({ ...typing, height: 725 })).toEqual({ keyboard: true, top: 0, height: 725, follow: true }); // 입력 보조 막대
});

// 안드로이드 카카오톡 실기기에서 받은 값
test('keeps the HUD inside the visible area, fills the layout with the scene and undoes the pan in KakaoTalk', () => {
  const kakao: ViewState = { ...rest, full: 734, layout: 734, gap: 41, height: 693 };
  expect(fitView(kakao)).toMatchObject({ keyboard: false, top: 0, height: undefined, unpan: false }); // 시작
  const open = { ...kakao, full: 783, layout: 440, height: 399, typing: true };
  expect(fitView(open)).toMatchObject({ keyboard: true, top: 0, height: 399, unpan: false });
  for (const top of [26, 41]) {
    const at = fitView({ ...open, top });
    expect(at).toMatchObject({ keyboard: true, top, height: 399, unpan: true });
    expect(at.follow).toBeUndefined();              // 장면은 레이아웃(0~440)을 그대로 채운다
    expect(at.top + at.height!).toBeLessThanOrEqual(440); // HUD가 레이아웃 밖(예전의 481)으로 나가지 않는다
  }
  expect(fitView({ ...kakao, full: 783, layout: 783, height: 743 })).toMatchObject({ keyboard: false, top: 0, height: undefined }); // 닫는 중
  expect(fitView({ ...kakao, full: 783, typing: true })).toMatchObject({ keyboard: false, top: 0 }); // 초점은 남고 키보드만 닫혔다
  expect(fitView({ ...kakao, top: 41 })).toMatchObject({ keyboard: false, unpan: true }); // 닫힌 뒤에도 밀려 있으면 되돌린다
});

test('trusts the layout when the app subtracts the keyboard twice', () => {
  expect(fitView({ ...typing, layout: 440, height: 440 })).toMatchObject({ keyboard: true, top: 0, height: undefined });
  expect(fitView({ ...typing, layout: 440, height: 100 })).toMatchObject({ keyboard: true, top: 0 });
  expect(fitView({ ...typing, layout: 440, height: 100 }).height).toBeUndefined();
});

test('undoes a small pan, but not one that a keyboard still needs or a stale value', () => {
  expect(fitView({ ...rest, height: 700, top: 80 }).unpan).toBe(true);
  expect(fitView({ ...rest, height: 440, top: 300 })).toMatchObject({ keyboard: false, top: 300, height: 440, unpan: false }); // 초점을 잃고 키보드가 닫히는 중
  expect(fitView({ ...rest, height: 780, top: 24 })).toMatchObject({ top: 0, unpan: false }); // 높이는 다 돌아왔는데 밀린 값만 남았다
  expect(fitView({ ...rest, top: -12 })).toMatchObject({ top: 0, unpan: false });
});

test('leaves pinch zoom and mouse-only screens alone', () => {
  expect(fitView({ ...rest, height: 390, top: 200, scale: 2 })).toMatchObject({ keyboard: false, top: 0, height: undefined, unpan: false });
  expect(fitView({ ...typing, height: 390, top: 200, scale: 2 })).toMatchObject({ keyboard: false, top: 0, unpan: false });
  expect(fitView({ ...typing, touch: false, layout: 500, height: 500 })).toMatchObject({ keyboard: false, top: 0, height: undefined });
});

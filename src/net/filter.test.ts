import { expect, test } from 'vitest';
import { CHAT_MAX, clean, letters, mask } from './filter';

test('masks swear words and sexual words, including variants with digits or symbols wedged in', () => {
  expect(mask('씨발')).toBe('✦✦');
  expect(mask('아 씨1발 뭐야')).toBe('아 ✦✦ 뭐야');
  expect(mask('씨.발')).toBe('✦✦');
  expect(mask('씨이이발')).toBe('✦✦✦✦');
  expect(mask('시발 진짜')).toBe('✦✦ 진짜');
  expect(mask('아시발')).toBe('✦✦✦');
  expect(mask('ㅅㅂ')).toBe('✦✦');
  expect(mask('개새끼야')).toBe('✦✦✦야');
  expect(mask('병신')).toBe('✦✦');
  expect(mask('지랄하네')).toBe('✦✦하네');
  expect(mask('좆같네')).toBe('✦같네');
  expect(mask('존나 웃겨')).toBe('✦✦ 웃겨');
  expect(mask('FUCK you')).toBe('✦✦✦✦ you');
  expect(mask('섹스')).toBe('✦✦');
  expect(mask('야동 봤냐')).toBe('✦✦ 봤냐');
});

test('leaves ordinary words alone', () => {
  for (const fine of [
    '시발점에서 만나', '다시 발표할게', '다시발생했어', '아저씨 바보야', '보지 않았어', '잠을 자지 않고',
    '껌을 씹다가', '곱씹어 봤어', '시바견 귀엽다', '뒤를 좇다', '새끼 고양이', '졸라맨 그려 줘',
    '지금 부산은 비 온대', 'shift key', 'class 18', '별빛 열차 ✦',
  ]) expect(mask(fine)).toBe(fine);
});

test('prepares outside text for the screen: one line, cut to length, masked', () => {
  expect(clean('  안녕\n\n하세요  ', 200)).toBe('안녕 하세요');
  expect(clean('가나다라마바사아자차카', 10)).toBe('가나다라마바사아자차');
  expect(clean('씨발 뭐야', 200)).toBe('✦✦ 뭐야');
  expect(clean('   ', 10)).toBe('');
});

test('counts what the reader will see, and the longest message fits the receive limit', () => {
  expect(letters('  안녕\n\n  별빛   열차 😀 ')).toHaveLength(10);
  // 받는 쪽은 4096바이트를 넘는 대화를 버린다 (room.ts). 글자당 가장 큰 경우로 잰다: 이모지 4바이트, JSON으로 적힌 제어 문자 6바이트
  for (const worst of ['😀', '한', '"', '\\', '\u0001']) {
    const longest = clean(worst.repeat(CHAT_MAX * 2), CHAT_MAX);
    expect([...longest]).toHaveLength(CHAT_MAX);
    expect(new TextEncoder().encode(JSON.stringify(longest)).length).toBeLessThanOrEqual(4096);
  }
});

test('catches letters spaced out one by one and common respellings, without touching look-alikes', () => {
  expect(mask('시 발')).toBe('✦✦');
  expect(mask('병 신 아')).toBe('✦✦ 아');
  expect(mask('f u c k')).toBe('✦✦✦✦');
  for (const bad of ['시벌', '씨부랄', '좃같네', '존내 웃겨', '미췬', 'ㅁㅊ', 'ㅄ', '닥쳐', '닥쳐라', '이새끼가', '후레자식', '등신아', '뻐큐', 'fxxk', 'f*ck', 'ㅗ']) expect(mask(bad)).not.toBe(bad);
  for (const fine of [
    '아저씨 발 조심하세요', '1시 발차 열차', '나 는 집 에 가', '병신년에 태어났어', '지랄탄이 뭐야', '닥쳐올 겨울', '팔등신',
    '꺼져 가는 불빛', '개같이 벌어서 정승같이 쓴다', '고양이가 새끼를 낳았어', '미친 듯이 달렸어', 'shiitake 버섯',
    '9시 발 열차', '오후 3시 발 기차', 'Fukuoka 여행', '후레쉬 민트', '닥쳐서야 알았어', '닥쳐야 하지', '고양이새끼 귀여워', '세 시 발 열차',
  ]) expect(mask(fine)).toBe(fine);
});

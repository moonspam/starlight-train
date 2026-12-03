import { expect, test } from 'vitest';
import { clean } from '../net/filter';
import { NAME_MAX } from '../net/riders';
import { firstName, FRIEND_COLORS, friendColor, NAMES, suggest } from './names';

test('offers thirty words that pass the name limit and filter unchanged', () => {
  expect(new Set(NAMES).size).toBe(30);
  for (const name of NAMES) expect(clean(name, NAME_MAX)).toBe(name);
});

test('prefers the name the passenger typed, and otherwise suggests any of the words', () => {
  expect(firstName('나그네', null, 0)).toEqual({ name: '나그네', suggested: false });
  expect(firstName('은하', null, 0)).toEqual({ name: '은하', suggested: false }); // 직접 쓴 이름이 추천 단어와 같아도 지킨다
  for (const none of [null, '', '  ']) {
    expect(firstName(none, null, 0)).toEqual({ name: '별빛', suggested: true });
    expect(firstName(none, null, 0.9999)).toEqual({ name: '바람결', suggested: true });
  }
});

test('keeps an old saved name, unless it was only a suggestion', () => {
  expect(firstName(null, '나그네', 0)).toEqual({ name: '나그네', suggested: false });
  expect(firstName(null, '은하', 0)).toEqual({ name: '별빛', suggested: true });
});

test('suggests a different word than the ones on the ticket', () => {
  for (let i = 0; i < 30; i++) {
    const next = suggest(i / 30, '별빛', '나그네', '은하');
    expect(NAMES).toContain(next);
    expect(['별빛', '은하']).not.toContain(next);
  }
});

test('gives each friend a chat colour that others in the cabin are not using, the same one for the same id', () => {
  expect(friendColor('abc', [])).toBe(friendColor('abc', []));
  const colors: string[] = [];
  for (const id of ['a', 'b', 'c', 'd', 'e', 'f', 'g']) colors.push(friendColor(id, colors));
  expect(new Set(colors).size).toBe(7); // 일곱 명까지는 겹치지 않는다
  expect(FRIEND_COLORS).toContain(friendColor('h', colors)); // 여덟째부터는 겹쳐도 색은 있다
});

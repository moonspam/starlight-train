import { expect, test } from 'vitest';
import type { Rider } from '../types';
import { host, numbered, readRider, seated, settle } from './riders';

const rider = (id: string, seat: number, since = 100, name = id): Rider => ({ id, name, look: 0, seat, since });

test('accepts only well-formed peer state and cleans the name', () => {
  expect(readRider('a', { name: '  달빛  ', seat: 3, since: 5 })).toEqual({ id: 'a', name: '달빛', look: 0, seat: 3, since: 5 });
  expect(readRider('a', { name: '달빛', look: 1, seat: 3, since: 5 })?.look).toBe(1);
  for (const look of [2, -1, 0.5, '1', null]) expect(readRider('a', { name: '달빛', look, seat: 3, since: 5 })).toBeUndefined();
  expect(readRider('a', { name: '가나다라마바사아자차카타', seat: -1, since: 5 })?.name).toBe('가나다라마바사아자차');
  expect(readRider('a', { name: '씨발', seat: 0, since: 5 })?.name).toBe('✦✦');
  expect(readRider('a', { name: '   ', seat: 0, since: 5 })?.name).toBe('손님');
  for (const bad of [null, 'x', {}, { name: 1, seat: 0, since: 1 }, { name: 'a', seat: 8, since: 1 }, { name: 'a', seat: 1.5, since: 1 },
    { name: 'a', seat: -2, since: 1 }, { name: 'a', seat: 0, since: Infinity }, { name: 'a', seat: '0', since: 1 }]) {
    expect(readRider('a', bad)).toBeUndefined();
  }
});

test('reads where a friend is away and their local sky, and drops a sky that makes no sense', () => {
  const base = { name: '달빛', look: 0, seat: 3, since: 5 };
  expect(readRider('a', { ...base, away: true, sky: { weather: 'rain', temperature: 12.4, night: true, city: '부산' } }))
    .toEqual({ id: 'a', ...base, away: true, sky: { weather: 'rain', temperature: 12, night: true } });
  for (const sky of [null, 'rain', {}, { weather: '<b>', temperature: 1 }, { weather: 'rain', temperature: NaN }, { weather: 'rain', temperature: 999 }, { weather: 'rain' }]) {
    expect(readRider('a', { ...base, away: 'yes', sky })).toEqual({ id: 'a', ...base });
  }
});

test('gives each seat to whoever sat first, then to the lower id, the same way on every screen', () => {
  const riders = [rider('b', 2, 50), rider('a', 2, 80), rider('c', 4, 10), rider('d', 4, 10), rider('e', -1)];
  const seats = seated(riders);
  expect(seats.get(2)?.id).toBe('b'); // 먼저 앉은 사람
  expect(seats.get(4)?.id).toBe('c'); // 동시에 골랐으면 id 순
  expect(seats.size).toBe(2);
  expect([...seated([...riders].reverse())].map(([seat, r]) => [seat, r.id]).sort()).toEqual([...seats].map(([seat, r]) => [seat, r.id]).sort());
});

test('keeps my seat when I hold it and otherwise seats me facing whoever boarded first', () => {
  expect(settle([rider('new', -1)], 'new')).toBe(0); // 빈 객실: 창가 첫 자리
  expect(settle([rider('a', 0, 10), rider('new', -1)], 'new')).toBe(2); // 옆자리(1)가 아니라 맞은편(2)
  expect(settle([rider('a', 5, 10), rider('new', -1)], 'new')).toBe(7); // 어느 자리에 있든 그 맞은편
  const riders = [rider('a', 0, 10), rider('b', 0, 20), rider('c', 1, 5), rider('new', -1)];
  expect(settle(riders, 'a')).toBe(0); // 지킨다
  expect(settle(riders, 'b')).toBe(3); // 밀렸다 → 가장 먼저 탄 c(1번)의 맞은편
  expect(settle(riders, 'new')).toBe(3); // 아직 자리가 없다
  expect(settle([rider('a', 0, 10), rider('b', 2, 20), rider('new', -1)], 'new')).toBe(1); // 마주 볼 자리가 다 찼으면 창가·통로 순서대로
  const full = Array.from({ length: 8 }, (_, seat) => rider(`r${seat}`, seat));
  expect(settle([...full, rider('late', -1)], 'late')).toBe(-1);
});

test('numbers riders who share a name, the same way on every screen and for as long as they stay', () => {
  const show = (riders: Rider[]) => Object.fromEntries(numbered(riders).map(({ id, name }) => [id, name]));
  const one = (id: string, no: number | undefined, since = 100, name = '여명'): Rider => ({ ...rider(id, 0, since, name), ...(no && { no }) });
  const three = [one('c', 1), one('a', 2), one('b', 3), one('d', 1, 5, '윤슬')];
  expect(show(three)).toEqual({ c: '여명', a: '여명 (2)', b: '여명 (3)', d: '윤슬' });
  expect(show([...three].reverse())).toEqual(show(three));
  expect(numbered(three).map(({ id, no }) => id + no)).toEqual(['c1', 'a2', 'b3', 'd1']); // 순서와 id는 그대로
  expect(show([three[1], one('new', undefined)])).toEqual({ a: '여명 (2)', new: '여명 (3)' }); // 첫 사람이 내려도 남은 번호는 그대로, 새 사람은 그다음
  expect(show([one('a', 1, 9), one('b', 1, 5)])).toEqual({ b: '여명', a: '여명 (2)' }); // 같은 번호면 먼저 앉은 사람
  expect(show([one('b', 1), one('a', 1)])).toEqual({ a: '여명', b: '여명 (2)' }); // 같은 때면 id 순
  expect(show([one('a', 1), one('x', 1, 1, '여명 (2)'), one('b', undefined)])).toEqual({ a: '여명', x: '여명 (2)', b: '여명 (3)' });
  for (const no of [0, -1, 1.5, '2', 100, null]) expect(readRider('a', { name: '달빛', seat: 3, since: 5, no })).not.toHaveProperty('no');
  expect(readRider('a', { name: '달빛', seat: 3, since: 5, no: 2 })).toMatchObject({ name: '달빛', no: 2 });
});

test('the host is whoever sat first besides me, so a guest who just boarded knows whom to look at', () => {
  expect(host([rider('me', 2, 900), rider('b', 5, 300), rider('a', 0, 100)], 'me')?.id).toBe('a');
  expect(host([rider('me', 0, 10), rider('b', 1, 50)], 'me')?.id).toBe('b'); // 내가 먼저 탔어도 나는 빼고
  expect(host([rider('me', 0), rider('x', -1)], 'me')).toBeUndefined(); // 아직 자리가 없는 사람은 볼 수 없다
});

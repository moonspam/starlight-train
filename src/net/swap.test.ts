import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { Rider } from '../types';
import { ANSWER_MS, COOLDOWN_MS, createSwap, readSwap, type SwapNote } from './swap';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

/** 세 사람이 탄 객실. 소식은 deliver()를 부를 때 도착한다. 자리는 room처럼 모두에게 바로 알려진다. */
function cabin(spots: Record<string, number> = { a: 0, b: 2, c: 5 }) {
  const riders = Object.entries(spots).map(([id, seat], i): Rider => ({ id, name: id, look: 0, seat, since: i + 1 }));
  const post: { to: string; from: string; note: SwapNote }[] = [];
  const log: Record<string, string[]> = {};
  const cards: Record<string, string | undefined> = {};
  const people = Object.fromEntries(Object.keys(spots).map((id) => {
    log[id] = [];
    return [id, createSwap(id, {
      riders: () => riders,
      send: (to, note) => { post.push({ to, from: id, note }); },
      swap(partner, seat, since) {
        log[id].push(`swap ${partner} ${seat}`);
        Object.assign(riders.find((rider) => rider.id === id)!, { seat, since });
      },
      card: (from) => { cards[id] = from?.id; },
      notice: (kind, name) => { log[id].push(`${kind} ${name}`); },
      asked: () => undefined,
    })];
  }));
  return {
    people, log, cards, riders,
    seat: (id: string) => riders.find((rider) => rider.id === id)!.seat,
    deliver() { while (post.length) { const { to, from, note } = post.shift()!; people[to]?.receive(from, note); } },
    sync() { for (const person of Object.values(people)) person.sync(); },
  };
}

test('accepts only well-formed notes from a friend', () => {
  expect(readSwap({ kind: 'ask', mine: 0, yours: 7 })).toEqual({ kind: 'ask', mine: 0, yours: 7 });
  expect(readSwap({ kind: 'yes', extra: 1 })).toEqual({ kind: 'yes' });
  for (const bad of [null, 'yes', {}, { kind: 'maybe' }, { kind: 'ask' }, { kind: 'ask', mine: 0, yours: 8 }, { kind: 'ask', mine: -1, yours: 2 },
    { kind: 'ask', mine: 1.5, yours: 2 }, { kind: 'ask', mine: 3, yours: 3 }, { kind: 'ask', mine: '0', yours: 1 }]) expect(readSwap(bad)).toBeUndefined();
});

test('swaps both seats, and keeps how long each has been held, once the friend accepts', () => {
  const { people, cards, log, seat, riders, deliver } = cabin();
  people.a.ask('b');
  expect(log.a).toEqual(['sent b']);
  deliver();
  expect(cards.b).toBe('a');
  expect([seat('a'), seat('b')]).toEqual([0, 2]); // 수락하기 전에는 아무도 옮기지 않는다
  people.b.answer(true);
  deliver();
  expect([seat('a'), seat('b'), seat('c')]).toEqual([2, 0, 5]);
  expect(riders.map((rider) => rider.since)).toEqual([2, 1, 3]);
  expect(cards.b).toBeUndefined();
});

test('still swaps when the friend’s move arrives before the acceptance', () => {
  const { people, log, seat, deliver, sync } = cabin();
  people.a.ask('b');
  deliver();
  people.b.answer(true); // 자리 소식은 이미 왔고, yes는 아직이다
  sync();
  expect([seat('a'), seat('b')]).toEqual([2, 0]);
  deliver(); // 뒤늦은 yes는 아무 일도 하지 않는다
  expect(log.a).toEqual(['sent b', 'swap b 2']);
});

test('tells only the asker about a refusal, and cools down for thirty seconds', () => {
  const { people, log, seat, deliver } = cabin();
  people.a.ask('b');
  deliver();
  people.b.answer(false);
  deliver();
  expect(log).toEqual({ a: ['sent b', 'declined b'], b: [], c: [] });
  people.a.ask('b');
  expect(log.a.at(-1)).toBe('cooldown b');
  people.a.ask('c'); // 다른 사람에게는 청할 수 있다
  expect(log.a.at(-1)).toBe('sent c');
  people.a.ask('c');
  expect(log.a.at(-1)).toBe('cancelled c');
  vi.advanceTimersByTime(COOLDOWN_MS);
  people.a.ask('b');
  expect(log.a.at(-1)).toBe('sent b');
  expect(seat('a')).toBe(0);
});

test('treats fifteen seconds of silence as a refusal, counted from when the card shows', () => {
  const { people, log, cards, deliver } = cabin();
  people.b.setReady(false); // 창 그림·밖에서 보기·사진 미리보기 중
  people.a.ask('b');
  deliver();
  vi.advanceTimersByTime(ANSWER_MS * 3);
  deliver();
  expect(cards.b).toBeUndefined();
  expect(log.a).toEqual(['sent b']);
  people.b.setReady(true);
  expect(cards.b).toBe('a');
  vi.advanceTimersByTime(ANSWER_MS - 1);
  expect(cards.b).toBe('a');
  vi.advanceTimersByTime(1);
  deliver();
  expect(cards.b).toBeUndefined();
  expect(log.a).toEqual(['sent b', 'declined b']);
});

test('swaps at once when two friends ask each other at the same time', () => {
  const { people, cards, log, seat, deliver } = cabin();
  people.a.ask('b');
  people.b.ask('a');
  deliver();
  expect([seat('a'), seat('b')]).toEqual([2, 0]);
  expect([cards.a, cards.b]).toEqual([undefined, undefined]);
  expect(log.a).toEqual(['sent b', 'swap b 2']);
  expect(log.b).toEqual(['sent a', 'swap a 0']);
});

test('treats pressing the seat of someone who asked me as accepting', () => {
  const { people, seat, deliver } = cabin();
  people.a.ask('b');
  deliver();
  people.b.ask('a');
  deliver();
  expect([seat('a'), seat('b')]).toEqual([2, 0]);
});

test('holds one request each way, and never asks a friend who stepped away', () => {
  const { people, log, cards, riders, deliver } = cabin();
  people.a.ask('b');
  people.a.ask('c');
  expect(log.a.at(-1)).toBe('busy b');
  deliver();
  people.c.ask('b'); // b는 이미 a의 카드를 보고 있다
  deliver();
  expect(cards.b).toBe('a');
  expect(log.c).toEqual(['sent b', 'declined b']);
  people.b.answer(false);
  deliver();
  riders.find((rider) => rider.id === 'c')!.away = true;
  people.a.ask('c');
  expect(log.a.at(-1)).toBe('declined b');
});

test('drops the request when either friend moves or leaves', () => {
  const { people, log, cards, riders, deliver, sync, seat } = cabin();
  people.a.ask('b');
  deliver();
  riders.find((rider) => rider.id === 'a')!.seat = 7; // a가 빈자리로 옮겼다
  sync();
  deliver();
  expect(cards.b).toBeUndefined();
  people.b.answer(true);
  expect([seat('a'), seat('b')]).toEqual([7, 2]);

  people.c.ask('b');
  deliver();
  riders.splice(riders.findIndex((rider) => rider.id === 'b'), 1);
  sync();
  expect(log.c.at(-1)).toBe('declined 친구');
});

test('does not swap if a seat changed while the answer was on its way', () => {
  const { people, seat, riders, deliver } = cabin();
  people.a.ask('b');
  deliver();
  people.b.answer(true);
  riders.find((rider) => rider.id === 'a')!.seat = 7;
  deliver();
  expect(seat('a')).toBe(7);
});

import { afterEach, expect, test, vi } from 'vitest';
import { joinRoom } from 'trystero';
import { chatLimit, deliveryTracker } from './chat';
import { enterRoom } from './room';

vi.mock('trystero', () => ({ joinRoom: vi.fn() }));
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test('limits bursts in a rolling five-second window independently per sender', () => {
  const allow = chatLimit();
  for (let i = 0; i < 5; i++) expect(allow(i * 100)).toBe(true);
  expect(allow(4999)).toBe(false);
  expect(chatLimit()(4999)).toBe(true);
  expect(allow(5000)).toBe(true);
  expect(allow(5099)).toBe(false);
});

async function connect() {
  vi.useFakeTimers();
  vi.stubGlobal('document', new EventTarget());
  vi.stubGlobal('navigator', { onLine: true });
  const send = vi.fn(async (_: string) => {});
  const chat = vi.fn();
  let receive!: (text: unknown, meta: { userId: string }) => void;
  const state = { onChange: vi.fn(), getAll: () => ({ friend: { name: '별', seat: 2, since: 1 } }) };
  const peer = { userId: 'friend', direct: true, connection: { connectionState: 'connected' } };
  const transport = {
    getPeers: () => ({ other: peer }),
    getSelf: () => ({ userId: 'me' }), getUsers: () => ({ friend: {} }),
    makeUserState: () => state,
    makeAction: (kind: string) => ({
      send, onReceive: vi.fn(), onMessage(fn: typeof receive) { if (kind === 'chat') receive = fn; },
    }),
    onUserJoin: vi.fn(), onUserLeave: vi.fn(), onError: vi.fn(), leave: vi.fn(),
  };
  vi.mocked(joinRoom).mockReturnValue(transport as unknown as ReturnType<typeof joinRoom>);
  const room = await enterRoom('a'.repeat(32), { name: '달', look: 0 }, 0, {
    chat, riders: vi.fn(), pen: vi.fn(), card: vi.fn(), swapNotice: vi.fn(), asked: vi.fn(), error: vi.fn(),
  });
  return { room, send, chat, receive, peer };
}

test('does not echo a rejected send and shows normalized text after success', async () => {
  const { room, send, chat } = await connect();
  send.mockRejectedValueOnce(new Error('offline'));
  await expect(room.say('실패')).rejects.toThrow('offline');
  expect(chat).not.toHaveBeenCalled();
  await room.say('  안녕  ');
  expect(chat).toHaveBeenCalledWith(expect.objectContaining({ id: 'me' }), '안녕', true, expect.objectContaining({ total: 1, received: 0 }));
});

test('ignores late messages and pending sends after leaving', async () => {
  const { room, chat, receive } = await connect();
  const pending = room.say('이전 방');
  room.leave();
  await pending;
  receive('안녕', { userId: 'friend' });
  vi.advanceTimersByTime(2000);
  expect(chat).not.toHaveBeenCalled();
});

test('ignores strangers and throttles a known rider before notifying', async () => {
  const { receive, chat } = await connect();
  receive('안녕', { userId: 'unknown' });
  for (let i = 0; i < 10; i++) receive('가'.repeat(510), { userId: 'friend' });
  expect(chat).toHaveBeenCalledTimes(5);
  expect(chat.mock.calls[0][1]).toHaveLength(500);
});

test('blocks a stale roster send during disconnect and allows sending after recovery', async () => {
  const { room, send, chat, peer } = await connect();
  peer.connection.connectionState = 'closed';
  await expect(room.say('끊김')).rejects.toThrow();
  peer.connection.connectionState = 'connected';
  vi.stubGlobal('navigator', { onLine: false });
  await expect(room.say('오프라인')).rejects.toThrow();
  expect(send).not.toHaveBeenCalled();
  expect(chat).not.toHaveBeenCalled();
  vi.stubGlobal('navigator', { onLine: true });
  await room.say('다시 연결');
  expect(send).toHaveBeenCalledOnce();
});

test('counts only distinct intended recipients and retains partial results on timeout', () => {
  vi.useFakeTimers();
  const tracker = deliveryTracker();
  const status = tracker.begin('one', ['a', 'b', 'b']);
  tracker.confirm('one', 'a');
  tracker.confirm('one', 'a');
  tracker.confirm('one', 'c');
  tracker.confirm('other', 'b');
  expect(status).toMatchObject({ total: 2, received: 1, expired: false });
  vi.advanceTimersByTime(15000);
  tracker.confirm('one', 'b');
  expect(status).toMatchObject({ received: 1, expired: true });
});

test('completed, cancelled and abandoned deliveries release timers', () => {
  vi.useFakeTimers();
  const tracker = deliveryTracker();
  const done = tracker.begin('one', ['a']);
  tracker.confirm('one', 'a');
  tracker.begin('two', ['b']);
  tracker.remove('two');
  tracker.begin('three', ['c']);
  tracker.clear();
  expect(vi.getTimerCount()).toBe(0);
  expect(done).toMatchObject({ received: 1, expired: false });
});

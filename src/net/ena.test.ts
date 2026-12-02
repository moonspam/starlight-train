import { afterEach, expect, test, vi } from 'vitest';
import { createEna, enaKey, prompt, reply, restFor, sleepy, typing } from './ena';

afterEach(() => vi.unstubAllGlobals());

function page(hash: string) {
  const store = new Map<string, string>();
  const url = { pathname: '/starlight-train/', search: '', hash };
  vi.stubGlobal('location', url);
  vi.stubGlobal('history', { replaceState: (_: unknown, __: string, next: string) => { url.hash = next.includes('#') ? next.slice(next.indexOf('#')) : ''; } });
  vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) });
  return { url, store };
}

test('asks for the key once when #ena has none saved, and never takes it from the address', () => {
  const key = 'AQ.Ab8RN6Kx-y_z.1234567890abcdefghij';
  const { url, store } = page('#ena');
  const asked = vi.fn().mockReturnValueOnce(null).mockReturnValueOnce(` ${key} `);
  vi.stubGlobal('prompt', asked);
  expect(enaKey()).toBeUndefined(); // 취소하면 혼자 탄다
  expect(enaKey()).toBe(key);
  expect([...store.values()]).toEqual([key]);
  expect(enaKey()).toBe(key); // 저장했으니 다시 묻지 않는다
  expect(asked).toHaveBeenCalledTimes(2);
  url.hash = '';
  expect(enaKey()).toBeUndefined(); // #ena를 붙이지 않으면 타지 않는다
  // 예전 방식의 #gemini=키는 받지 않고, 저장된 키를 지우고 주소에서 뗀다
  url.hash = `#room=abc&gemini=${key}`;
  expect(enaKey()).toBeUndefined();
  expect(store.size).toBe(0);
  expect(url.hash).toBe('#room=abc');
  store.set('starlight-gemini', key);
  url.hash = '#ena=bye'; // 공용 PC에서 나올 때
  expect(enaKey()).toBeUndefined();
  expect(store.size).toBe(0);
  expect(url.hash).toBe('');
});

test('sends the scene and recent lines, and takes only the model text back', () => {
  expect(prompt('밀밭역, 13:00, 맑음', [{ who: '노을', text: '안녕   에나!' }])).toBe('[지금 창밖] 밀밭역, 13:00, 맑음\n[대화]\n노을: 안녕 에나!');
  expect(prompt('밀밭역', [])).toContain('인사');
  expect(reply({ steps: [{ type: 'user_input', content: [{ type: 'text', text: '질문' }] },
    { type: 'model_output', content: [{ type: 'thought' }, { type: 'text', text: '에나: 안녕! ' }, { type: 'text', text: '반가워 ✨' }] }] })).toBe('안녕! 반가워 ✨');
  expect(reply({})).toBe('');
  expect(reply(null)).toBe('');
});

test('when the free quota runs out, Ena says once that she is resting and does not ask again until the wait is over', async () => {
  vi.useFakeTimers();
  const answers = [
    new Response('{"error":{"code":429,"details":[{"retryDelay":"45s"}]}}', { status: 429 }),
    new Response(JSON.stringify({ steps: [{ type: 'model_output', content: [{ type: 'text', text: '다시 왔어!' }] }] }), { status: 200 }),
  ];
  const fetch = vi.fn(async () => answers.shift()!);
  vi.stubGlobal('fetch', fetch);
  const said: string[] = [];
  const ena = createEna('k', '노을', () => '밀밭역', { reply: (text) => said.push(text), error: () => said.push('error') });
  ena.say('안녕');
  await vi.advanceTimersByTimeAsync(5000); // 답은 조금 기다렸다 뜬다
  expect(said).toEqual([sleepy(45_000)]);
  ena.say('자?');
  ena.say('일어나');
  await Promise.resolve();
  expect(fetch).toHaveBeenCalledTimes(1); // 쉬는 동안은 묻지 않고, 졸린 말도 되풀이하지 않는다
  vi.advanceTimersByTime(46_000);
  ena.say('이제 괜찮아?');
  await vi.advanceTimersByTimeAsync(5000);
  expect(said.at(-1)).toBe('다시 왔어!');
  expect(JSON.parse((fetch.mock.calls[1] as unknown as [string, { body: string }])[1].body).input).toContain('노을: 자?'); // 쉬는 동안 한 말도 함께 보낸다
  vi.useRealTimers();
});

test('reads how long to rest, and tells a long rest from a short one', () => {
  expect(restFor('{"retryDelay": "12.5s"}')).toBe(30_000); // 너무 짧으면 30초는 쉰다
  expect(restFor('{"retryDelay":"90s"}')).toBe(90_000);
  expect(restFor('quota exceeded')).toBe(60_000);
  expect(sleepy(60_000)).toContain('조금 이따');
  expect(sleepy(5 * 3_600_000)).toContain('내일');
});

test('waits a moment before answering, longer for longer answers', async () => {
  expect(typing('응!')).toBe(1090);
  expect(typing('가'.repeat(200))).toBe(4000);
  vi.useFakeTimers();
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ steps: [{ type: 'model_output', content: [{ type: 'text', text: '안녕!' }] }] }), { status: 200 })));
  const said: string[] = [];
  createEna('k', '노을', () => '밀밭역', { reply: (text) => said.push(text), error: () => said.push('error') }).say('안녕');
  await vi.advanceTimersByTimeAsync(900);
  expect(said).toEqual([]); // 아직
  await vi.advanceTimersByTimeAsync(300);
  expect(said).toEqual(['안녕!']);
  vi.useRealTimers();
});

test('remembers passenger words across rides and forgets only an unambiguous target', async () => {
  page('#ena');
  const {memoryCommand: command, memories} = await import('./enaMemory');
  expect(command('노을', '저장하지 마', '')).toBeUndefined();
  expect(command('노을', '“기억해 줘”라고 말했어', '')).toBeUndefined();
  expect(command('노을', '내 이름 기억해?', '')).toBeUndefined();
  expect(command('노을', '이건 안 기억해', '')).toBeUndefined();
  command('노을', '나 지도책 좋아해. 다음에도 기억해 줘', '');
  command('노을', '이거 잊지 마', '지도책을 샀어');
  expect(memories('노을')).toEqual(['나 지도책 좋아해','지도책을 샀어']);
  expect(command('노을', '무엇을 기억하고있어?', '')?.reply).toContain('지도책 좋아해');
  expect(command('윤슬', '무엇을 기억하고있어?', '')?.reply).toContain('아직 저장한 기억이 없어');
  for (const query of ['기억 리스트 보여줘', '내 기억 리스트를 좀 보여줄래?', '기억리스트']) {
    expect(command('노을', query, '')?.reply).toBe('1. 나 지도책 좋아해\n2. 지도책을 샀어');
    expect(command('윤슬', query, '')?.reply).toBe('아직 저장한 기억이 없어.');
  }
  expect(memories('윤슬')).toEqual([]);
  command('윤슬', '기억 전부 지워줘', '');
  command('노을', '지도책 얘기 지워줘', '');
  expect(memories('노을')).toHaveLength(2);
  command('노을', '2번 지워줘', '');
  expect(command('노을', '뭘 기억하고 있어?', '')?.reply).toContain('지도책 좋아해');
  command('노을', '그건 잊어줘', '');
  expect(memories('노을')).toEqual([]);
});

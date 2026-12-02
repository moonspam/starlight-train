import { afterEach, expect, test, vi } from 'vitest';
import { enaKey, prompt, reply } from './ena';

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

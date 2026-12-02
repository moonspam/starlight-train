import { afterEach, expect, test, vi } from 'vitest';
import { enaKey, prompt, reply } from './ena';

afterEach(() => vi.unstubAllGlobals());

function page(hash: string) {
  const store = new Map<string, string>();
  const url = { pathname: '/starlight-train/', search: '', hash };
  vi.stubGlobal('location', url);
  vi.stubGlobal('history', { replaceState: (_: unknown, __: string, next: string) => { url.hash = next.slice(next.indexOf('#')); } });
  vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) });
  return { url, store };
}

test('keeps a given key in this browser only and takes it out of the address bar', () => {
  const key = 'AIza' + 'x'.repeat(35);
  const { url, store } = page(`#gemini=${key}`);
  expect(enaKey()).toBe(key);
  expect(url.hash).toBe('#ena');
  expect([...store.values()]).toEqual([key]);
  url.hash = '#gemini=AQ.Ab8RN6Kx-y_z.1234567890abcdefghij';
  expect(enaKey()).toBe('AQ.Ab8RN6Kx-y_z.1234567890abcdefghij'); // 점이 든 새 모양의 키도 받는다
  url.hash = `#gemini=${key}`;
  enaKey();
  url.hash = '#ena';
  expect(enaKey()).toBe(key); // 다음부터는 #ena만으로
  url.hash = '';
  expect(enaKey()).toBeUndefined(); // 붙이지 않으면 타지 않는다
  url.hash = '#room=abc&gemini=off';
  expect(enaKey()).toBeUndefined();
  expect(store.size).toBe(0);
  expect(url.hash).toBe('#room=abc&ena');
});

test('sends the scene and recent lines, and takes only the model text back', () => {
  expect(prompt('밀밭역, 13:00, 맑음', [{ who: '노을', text: '안녕   에나!' }])).toBe('[지금 창밖] 밀밭역, 13:00, 맑음\n[대화]\n노을: 안녕 에나!');
  expect(prompt('밀밭역', [])).toContain('인사');
  expect(reply({ steps: [{ type: 'user_input', content: [{ type: 'text', text: '질문' }] },
    { type: 'model_output', content: [{ type: 'thought' }, { type: 'text', text: '에나: 안녕! ' }, { type: 'text', text: '반가워 ✨' }] }] })).toBe('안녕! 반가워 ✨');
  expect(reply({})).toBe('');
  expect(reply(null)).toBe('');
});

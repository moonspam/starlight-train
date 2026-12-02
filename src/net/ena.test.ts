import { expect, test } from 'vitest';
import { prompt, reply } from '../../worker/ena';

test('the worker only forwards well-formed short chats', () => {
  const ok = prompt({ scene: '밀밭역, 13:00, 맑음', lines: [{ who: '노을', text: '안녕   에나!' }] });
  expect(ok).toBe('[지금 창밖] 밀밭역, 13:00, 맑음\n[대화]\n노을: 안녕 에나!');
  expect(prompt({ scene: '밀밭역', lines: [] })).toContain('인사');
  for (const bad of [null, 'hi', { scene: 1, lines: [] }, { scene: 'x', lines: 'hi' },
    { scene: 'x', lines: [{ who: '', text: 'hi' }] }, { scene: 'x', lines: [{ who: 'a', text: 'x'.repeat(201) }] },
    { scene: 'x', lines: Array.from({ length: 17 }, () => ({ who: 'a', text: 'b' })) }]) {
    expect(prompt(bad)).toBeUndefined();
  }
});

test('the worker takes only the model text from the answer', () => {
  expect(reply({ steps: [{ type: 'user_input', content: [{ type: 'text', text: '질문' }] },
    { type: 'model_output', content: [{ type: 'thought' }, { type: 'text', text: '에나: 안녕! ' }, { type: 'text', text: '반가워 ✨' }] }] })).toBe('안녕! 반가워 ✨');
  expect(reply({})).toBe('');
  expect(reply(null)).toBe('');
});

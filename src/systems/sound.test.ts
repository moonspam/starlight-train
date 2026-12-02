import { beforeEach, expect, it, vi } from 'vitest';

const KEY = 'starlight-sound';
let saved: Record<string, string>;
beforeEach(() => {
  saved = {};
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => saved[key] ?? null,
    setItem: (key: string, value: string) => { saved[key] = value; },
  });
  vi.resetModules();
});

it('mutes without touching the two levels, and remembers both', async () => {
  const sound = await import('./sound');
  expect(sound.muted).toBe(false);
  sound.setLevel('music', 0.6);
  sound.setMuted(true);
  expect(sound.muted).toBe(true);
  expect(sound.levels).toEqual({ ambient: 1, music: 0.6 });
  expect(JSON.parse(saved[KEY])).toEqual({ ambient: 1, music: 0.6, muted: true });

  vi.resetModules(); // 다음에 다시 왔을 때
  const again = await import('./sound');
  expect(again.muted).toBe(true);
  expect(again.levels).toEqual({ ambient: 1, music: 0.6 });
});

it('starts with sound on when the saved value is missing or broken', async () => {
  saved[KEY] = '{"ambient":7,"muted":"yes"}';
  const sound = await import('./sound');
  expect(sound.muted).toBe(false);
  expect(sound.levels).toEqual({ ambient: 1, music: 0.3 });
});

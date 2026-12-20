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

it('plays each station cue once while moving through a stop', async () => {
  const { stationSound } = await import('./sound');
  const samples = [0.47, 0.486, 0.486, 0.497, 0.5, 0.5, 0.50001, 0.502, 0.52]
    .map(progress => ({ station: 'wheat' as const, progress }));

  expect(samples.map((current, i) => stationSound(samples[i - 1], current))).toEqual([
    undefined, 'brake', undefined, undefined, 'hiss', undefined, 'departure', undefined, undefined,
  ]);
  expect(stationSound(samples[1], { station: 'flowerGarden', progress: 0.5 })).toBeUndefined();
  expect(stationSound(samples[4], samples[8])).toBeUndefined();
});

it('plays only one chat chime for a burst of incoming messages', async () => {
  const { chatChimeReady } = await import('./sound');
  let last = -Infinity;
  const played = [0, 0, 0.12, 0.34, 0.35, 0.5, 0.71].filter(now => {
    if (!chatChimeReady(now, last)) return false;
    last = now;
    return true;
  });
  expect(played).toEqual([0, 0.35, 0.71]);
});

it('fades wheel echoes and rain with the same portal cover, then restores open air', async () => {
  const { tunnelAudio } = await import('./sound');
  const node = () => ({
    connect: vi.fn((target: unknown) => target),
    gain: { value: 1, setTargetAtTime: vi.fn() },
    delayTime: {}, frequency: {}, Q: {}, pan: {},
  });
  const wheels = node(), ambient = node();
  const context = {
    createGain: vi.fn(node), createDelay: node, createStereoPanner: node, createBiquadFilter: node,
  };
  const fx = tunnelAudio(context as unknown as BaseAudioContext, wheels as unknown as AudioNode, ambient as unknown as AudioNode);
  const send = context.createGain.mock.results[0].value.gain;
  expect(send.value).toBe(0);
  fx.update(1, 'cabin', 3);
  expect(fx.weather.gain.setTargetAtTime).toHaveBeenLastCalledWith(expect.closeTo(.1), 3, expect.any(Number));
  const cabin = send.setTargetAtTime.mock.lastCall[0];
  expect(cabin).toBeGreaterThan(0);
  fx.update(1, 'cabin', 4);
  expect(send.setTargetAtTime).toHaveBeenCalledTimes(1);
  fx.update(1, 'terrace', 5);
  expect(send.setTargetAtTime.mock.lastCall[0]).toBeGreaterThan(cabin);
  fx.update(0, 'terrace', 9);
  expect(send.setTargetAtTime).toHaveBeenLastCalledWith(0, 9, expect.any(Number));
  expect(fx.weather.gain.setTargetAtTime).toHaveBeenLastCalledWith(1, 9, expect.any(Number));
});

import type { Sound } from '../types';

// The shutter uses the train's unlocked audio context and existing noise buffer.
export let playShutter = () => {};

// 배경 음악 (3분 10초, 끝이 잦아들며 끝나는 곡). 통째로 풀면 64MB라 <audio>로 흘려 듣는다
const MUSIC_URL = new URL('../../assets/audio/starlight-train.mp3', import.meta.url).href;
const LEVEL_KEY = 'starlight-sound';
/** 소리 크기 0..1. 환경음(선로·비·바람·셔터)과 음악을 따로 둔다. 음악은 환경음이 들리게 낮게 시작한다. 기기에 기억한다. */
export const levels = { ambient: 1, music: 0.3 };
/** 음소거. 크기(levels)는 건드리지 않고 전체만 끈다 → 풀면 환경음과 음악이 각자 크기로 돌아온다. 기기에 기억한다. */
export let muted = false;
try {
  const saved = JSON.parse(localStorage.getItem(LEVEL_KEY) ?? '{}') as Record<string, unknown>;
  for (const kind of ['ambient', 'music'] as const) {
    const value = saved[kind];
    if (typeof value === 'number' && value >= 0 && value <= 1) levels[kind] = value;
  }
  muted = saved.muted === true;
} catch { /* 저장소를 못 쓰거나 값이 깨졌으면 기본값 */ }
let applyLevels = () => {};
function changed() {
  try { localStorage.setItem(LEVEL_KEY, JSON.stringify({ ...levels, muted })); } catch { /* 기억하지 못해도 소리는 바뀐다 */ }
  applyLevels();
}
export function setLevel(kind: 'ambient' | 'music', value: number) {
  levels[kind] = Math.min(1, Math.max(0, value));
  changed();
}
/** 누른 순간(사용자 입력 안)에 불러야 한다: 음소거를 풀 때 음악 재생을 여기서 시작한다. */
export function setMuted(on: boolean) {
  muted = on;
  changed();
}

export function createSound(): Sound {
  let audio: AudioContext | undefined;
  let wheels: GainNode;
  let rain: GainNode;
  let wind: GainNode;

  return {
    start() {
      if (audio || !globalThis.AudioContext) return;
      const context = new AudioContext();
      audio = context;
      void context.resume().catch(() => undefined);
      const resumeWhenVisible = () => {
        if (!document.hidden && context.state !== 'running' && context.state !== 'closed') {
          void context.resume().catch(() => undefined);
        }
      };
      context.addEventListener('statechange', resumeWhenVisible);
      document.addEventListener('visibilitychange', resumeWhenVisible);

      // 환경음과 음악은 따로 묶어 크기를 따로 조절한다. 음악은 날씨와 무관하게 이어진다 (update가 건드리지 않는다)
      const ambient = context.createGain(), music = context.createGain(), master = context.createGain();
      master.gain.value = muted ? 0 : 1; // 음소거로 탔으면 처음부터 0이다 (켰다가 줄이면 그 사이에 소리가 샌다)
      master.connect(context.destination);
      ambient.connect(master);
      music.connect(master);
      const tune = new Audio(MUSIC_URL);
      tune.loop = true; // 곡이 잦아들며 끝나고 처음부터 다시 시작한다 (이어 붙인 자리에서 튀는 소리는 없다)
      context.createMediaElementSource(tune).connect(music); // 아이폰은 <audio>의 volume을 못 바꿔서 여기서 조절한다
      applyLevels = () => {
        master.gain.setTargetAtTime(muted ? 0 : 1, context.currentTime, 0.03);
        ambient.gain.setTargetAtTime(levels.ambient, context.currentTime, 0.05);
        music.gain.setTargetAtTime(levels.music, context.currentTime, 0.05);
        if (muted || levels.music === 0) tune.pause(); // 음소거 중에는 음악을 멈춰 둔다 (풀면 그 자리에서 이어진다)
        else if (tune.paused) void tune.play().catch(() => undefined);
      };
      ambient.gain.value = levels.ambient;
      music.gain.value = levels.music;
      applyLevels();

      const rate = context.sampleRate;
      const noise = context.createBuffer(1, 4 * rate, rate);
      const clatter = context.createBuffer(1, 4 * rate, rate);
      const hiss = noise.getChannelData(0);
      const track = clatter.getChannelData(0);
      for (let i = 0; i < hiss.length; i++) {
        const time = i / rate;
        const beat = time % 0.5;
        const envelope = Math.exp(-beat * 55) + 0.65 * Math.exp(-Math.abs(beat - 0.13) * 90);
        hiss[i] = Math.random() * 2 - 1;
        track[i] = envelope * (0.55 * Math.sin(2 * Math.PI * 74 * time) + 0.45 * hiss[i]);
      }

      function play(buffer: AudioBuffer, type: BiquadFilterType, frequency: number, volume: number) {
        const source = context.createBufferSource();
        source.buffer = buffer;
        source.loop = true;
        const filter = context.createBiquadFilter();
        filter.type = type;
        filter.frequency.value = frequency;
        const gain = context.createGain();
        gain.gain.value = volume;
        source.connect(filter).connect(gain).connect(ambient);
        source.start();
        return gain;
      }

      wheels = play(clatter, 'lowpass', 800, 0.17);
      rain = play(noise, 'highpass', 1400, 0);
      wind = play(noise, 'lowpass', 360, 0);
      playShutter = () => {
        const source = context.createBufferSource();
        source.buffer = noise;
        const filter = context.createBiquadFilter();
        filter.type = 'bandpass';
        filter.frequency.value = 1700;
        const gain = context.createGain();
        const now = context.currentTime;
        gain.gain.setValueAtTime(0.28, now);
        gain.gain.exponentialRampToValueAtTime(0.01, now + 0.023);
        gain.gain.setValueAtTime(0.14, now + 0.034);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
        source.connect(filter).connect(gain).connect(ambient);
        source.start(now, 0, 0.09);
      };
    },
    update(state) {
      if (!audio) return;
      const rolling = Math.min(1, Math.sqrt(Math.abs(state.progress - 0.5) / 0.015));
      wheels.gain.setTargetAtTime(0.17 * rolling, audio.currentTime, 0.35);
      const wet = state.weather === 'rain' || state.weather === 'storm' || state.weather === 'snow';
      rain.gain.setTargetAtTime(wet ? state.intensity * 0.12 : 0, audio.currentTime, 6); // 화면의 비처럼 서서히
      wind.gain.setTargetAtTime(Math.min(1, state.windSpeed / 16) * 0.16, audio.currentTime, 6);
    },
  };
}

import { waterfallSound } from './lakePass';
import type { Sound, WorldState } from '../types';

// The shutter uses the train's unlocked audio context and existing noise buffer.
export let playShutter = () => {};
export let rubGlass = (_speed: number) => {};
export let playChatChime = () => {};

export function chatChimeReady(now: number, last: number) {
  return now - last >= 0.35;
}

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

type TrainPosition = Pick<WorldState, 'station' | 'progress'>;
/** 듣는 자리: 객실 안, 맨 뒤 테라스, 열차 밖(밖에서 보기·멍 모드의 바깥 장면) */
export type Listener = 'cabin' | 'terrace' | 'outside';
/**
 * 바깥 소리(정차·출발 묶음, 풀벌레, 천둥)는 바깥에서 녹음했으니, 객실 안에서는 창과 벽 너머로 먹먹하게 줄인다.
 * 밖에 나가면 그대로 열리고 기관차 쪽 소리가 커진다. 테라스는 열린 데지만 기관차와 멀다.
 * wheels: 객실 녹음인 바퀴 소리의 배율 (밖에서는 덜컹임이 더 크게 들린다)
 */
export const LISTEN: Record<Listener, { shelf: number; outdoor: number; wheels: number }> = {
  cabin: { shelf: -8, outdoor: 1, wheels: 1 }, // 2.5kHz 위를 8dB 깎는다 (아예 막으면 증기·풀벌레가 사라졌다)
  terrace: { shelf: -3, outdoor: 1.1, wheels: 1.5 },
  outside: { shelf: 0, outdoor: 1.3, wheels: 1.3 },
};
const BRAKING = 0.485;
const STOP = 0.5;

export function stationSound(previous: TrainPosition | undefined, current: TrainPosition) {
  if (!previous || previous.station !== current.station || previous.progress >= current.progress) return;
  if (previous.progress === STOP && current.progress <= 1 - BRAKING) return 'departure';
  if (previous.progress < STOP && current.progress === STOP) return 'hiss';
  if (previous.progress <= BRAKING && current.progress > BRAKING && current.progress < STOP) return 'brake';
}

const recordings = ['wheels', 'idle', 'rain', 'crickets', 'brake', 'hiss', 'whistle', 'departure', 'thunder-roll', 'thunder-clap'] as const;
type Recording = typeof recordings[number];
/**
 * 게임 안 크기(배율). 기준은 음악 기본값(0.3배, 약 -30 LUFS)이다.
 * 달리는 바퀴는 음악보다 3dB 아래(-33), 출발음도 바퀴와 같게, 브레이크 -32,
 * 먼 기적 -36, 센 비 -34, 천둥 -31, 정차 중 풀벌레 -42, 정차 중 기관차 숨소리 -37, 증기 푸슉 -37 LUFS가 되도록 음원의 실측 크기에서 역산했다.
 * 바깥 소리는 객실의 먹먹함(LISTEN.cabin)을 거친 크기다. 밖에서는 약 3~10dB 커진다 (증기 푸슉 -27, 브레이크 -29, 풀벌레 -34).
 */
export const MIX: Record<Recording, number> = {
  wheels: 0.53, departure: 0.62, brake: 1.1, hiss: 1.6, whistle: 0.83,
  rain: 0.52, 'thunder-clap': 0.63, 'thunder-roll': 0.83, crickets: 1.4, idle: 0.65,
};

// A separate wet path leaves the direct wheel recording and music untouched.
// Short asymmetric reflections from the vault walls, then softer low-pass repeats.
export function tunnelAudio(context: BaseAudioContext, wheels: AudioNode, ambient: AudioNode) {
  const send = context.createGain();
  send.gain.value = 0;
  wheels.connect(send);
  const weather = context.createGain();
  weather.connect(ambient);
  for (const [seconds, pan] of [[.023, -.52], [.037, .52]]) {
    const delay = context.createDelay(.1);
    delay.delayTime.value = seconds;
    const stone = context.createBiquadFilter();
    stone.type = 'lowpass';
    stone.frequency.value = 2900;
    stone.Q.value = -.5;
    const feedback = context.createGain();
    feedback.gain.value = .43;
    const side = context.createStereoPanner();
    side.pan.value = pan;
    send.connect(delay).connect(stone).connect(side).connect(ambient);
    stone.connect(feedback).connect(delay);
  }
  let lastCover = -1, lastWhere: Listener | undefined;
  function update(cover: number, where: Listener, now: number) {
    if (lastCover === cover && lastWhere === where) return;
    lastCover = cover;
    lastWhere = where;
    send.gain.setTargetAtTime(cover * (where === 'cabin' ? .26 : .34), now, .09);
    weather.gain.setTargetAtTime(1 - .9 * cover, now, .13);
  }
  return { weather, update };
}

export function createSound(): Sound {
  let audio: AudioContext | undefined;
  let ambient: GainNode;
  let tunnel: ReturnType<typeof tunnelAudio>;
  let wheels: GainNode;
  let wheelSource: AudioBufferSourceNode | undefined;
  let rain: GainNode;
  let crickets: GainNode;
  let idle: GainNode;
  let wind: GainNode;
  let waterfall: GainNode;
  let outdoor: GainNode;
  let outdoorTone: BiquadFilterNode;
  const OUTDOOR = new Set<Recording>(['brake', 'hiss', 'whistle', 'departure', 'thunder-roll', 'thunder-clap']);
  let previous: TrainPosition | undefined;
  let departureEnd = 0;
  let thunderAt = 0;
  let thunder: 'thunder-roll' | 'thunder-clap' = Math.random() < 0.5 ? 'thunder-roll' : 'thunder-clap';
  const decoded: Partial<Record<Recording, AudioBuffer>> = {};

  function playRecording(name: Recording, when: number, loop?: GainNode) {
    const buffer = decoded[name];
    if (!audio || !buffer) return;
    const source = audio.createBufferSource();
    source.buffer = buffer;
    source.loop = !!loop;
    if (loop) source.connect(loop);
    else {
      const gain = audio.createGain();
      gain.gain.value = MIX[name];
      source.connect(gain).connect(OUTDOOR.has(name) ? outdoor : ambient);
    }
    source.start(when);
    return source;
  }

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
      ambient = context.createGain();
      const music = context.createGain(), master = context.createGain();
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
      const hiss = noise.getChannelData(0);
      for (let i = 0; i < hiss.length; i++) hiss[i] = Math.random() * 2 - 1;

      wheels = context.createGain();
      tunnel = tunnelAudio(context, wheels, ambient);
      rain = context.createGain();
      crickets = context.createGain();
      idle = context.createGain();
      wind = context.createGain();
      outdoor = context.createGain();
      outdoorTone = context.createBiquadFilter();
      outdoorTone.type = 'highshelf';
      outdoorTone.frequency.value = 2500;
      outdoorTone.gain.value = LISTEN.cabin.shelf;
      outdoor.gain.value = LISTEN.cabin.outdoor;
      outdoor.connect(outdoorTone).connect(ambient);
      for (const gain of [wheels, idle, rain, crickets, wind]) {
        gain.gain.value = 0;
        gain.connect(gain === wheels ? ambient : gain === idle || gain === crickets ? outdoor : tunnel.weather);
      }
      const windSource = context.createBufferSource();
      windSource.buffer = noise;
      windSource.loop = true;
      const windFilter = context.createBiquadFilter();
      windFilter.type = 'lowpass';
      windFilter.frequency.value = 360;
      windSource.connect(windFilter).connect(wind);
      // Broad, low spray and a thinner high band share the existing noise source.
      waterfall = context.createGain();
      waterfall.gain.value = 0;
      const cascade = context.createStereoPanner();
      cascade.pan.value = -.42;
      waterfall.connect(cascade).connect(outdoor);
      for (const [frequency, level] of [[215, .24], [1450, .047]]) {
        const band = context.createBiquadFilter();
        band.type = 'bandpass';
        band.frequency.value = frequency;
        band.Q.value = .58;
        const gain = context.createGain();
        gain.gain.value = level;
        windSource.connect(band).connect(gain).connect(waterfall);
      }
      windSource.start();

      for (const name of recordings) {
        const url = new URL(`../../assets/audio/sfx/${name}.mp3`, import.meta.url);
        void fetch(url).then(response => {
          if (!response.ok) throw new Error(`SFX ${name}: ${response.status}`);
          return response.arrayBuffer();
        }).then(data => context.decodeAudioData(data)).then(buffer => {
          decoded[name] = buffer;
          if (name === 'wheels') wheelSource = playRecording(name, context.currentTime, wheels);
          if (name === 'rain') playRecording(name, context.currentTime, rain);
          if (name === 'crickets') playRecording(name, context.currentTime, crickets);
          if (name === 'idle') playRecording(name, context.currentTime, idle);
        }).catch(error => console.warn('Could not load train sound', name, error));
      }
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
      // 창을 문지를 때만 기존 바람 소리의 좁은 주파수 대역을 잠깐 연다.
      const friction = context.createBiquadFilter();
      friction.type = 'bandpass';
      friction.Q.value = 2.6;
      const rub = context.createGain();
      rub.gain.value = 0;
      windSource.connect(friction).connect(rub).connect(ambient);
      rubGlass = speed => {
        if (muted || !levels.ambient || context.state !== 'running') return;
        const now = context.currentTime;
        const motion = Math.min(1, speed * .85);
        friction.frequency.setTargetAtTime(840 + 1050 * motion, now, .04);
        rub.gain.cancelScheduledValues(now);
        rub.gain.setTargetAtTime(.038 * motion, now, .018);
        rub.gain.setTargetAtTime(0, now + .045, .035);
      };
      let lastChime = -Infinity;
      playChatChime = () => {
        const now = context.currentTime;
        if (muted || levels.ambient === 0 || context.state !== 'running' || !chatChimeReady(now, lastChime)) return;
        lastChime = now;
        const tone = context.createOscillator();
        const gain = context.createGain();
        tone.frequency.setValueAtTime(640, now);
        tone.frequency.exponentialRampToValueAtTime(490, now + 0.11);
        gain.gain.setValueAtTime(0, now);
        gain.gain.linearRampToValueAtTime(0.045, now + 0.006);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.11);
        tone.connect(gain).connect(ambient);
        tone.start(now);
        tone.stop(now + 0.11);
      };
    },
    update(state, _dt, where = 'cabin', tunnelCover = 0) {
      if (!audio) return;
      const now = audio.currentTime;
      const ear = LISTEN[where];
      tunnel.update(tunnelCover, where, now);
      waterfall.gain.setTargetAtTime(waterfallSound(state), now, .18);
      // 창을 지나 들고 날 때 0.4초쯤에 걸쳐 열리고 닫힌다
      outdoorTone.gain.setTargetAtTime(ear.shelf - 9 * tunnelCover, now, 0.15);
      outdoor.gain.setTargetAtTime(ear.outdoor * (1 - .73 * tunnelCover), now, 0.15);
      const cue = stationSound(previous, state);
      previous = state;
      if (cue === 'departure') {
        playRecording('whistle', now);
        const start = now + 0.8;
        const source = playRecording(cue, start);
        if (source?.buffer) departureEnd = start + source.buffer.duration;
      } else if (cue) playRecording(cue, now);

      const rolling = Math.min(1, Math.sqrt(Math.abs(state.progress - STOP) / (STOP - BRAKING)));
      const wheelMix = 1 - 0.4 * Math.min(1, Math.max(0, (departureEnd - now) / 3));
      wheels.gain.setTargetAtTime(MIX.wheels * ear.wheels * rolling ** 0.4 * wheelMix, now, 0.35);
      wheelSource?.playbackRate.setTargetAtTime(0.6 + 0.4 * rolling, now, 0.3);
      const storm = state.weather === 'storm';
      const wet = state.weather === 'rain' || storm;
      rain.gain.setTargetAtTime(wet ? state.intensity * MIX.rain : 0, now, state.weather === 'snow' ? 0.18 : 6);
      const insects = !wet && state.weather !== 'snow' && (state.station === 'wheat' || state.station === 'flowerGarden');
      const night = Math.min(1, Math.max(0, (-state.sun.altitude - 0.06) / 0.12));
      // 서 있는 동안: 증기가 새고 보일러가 낮게 웅웅대는 기관차. 바퀴가 잦아드는 만큼 올라온다
      idle.gain.setTargetAtTime(MIX.idle * (1 - rolling) ** 2, now, 0.6);
      crickets.gain.setTargetAtTime(insects ? MIX.crickets * night * (0.2 + 0.8 * (1 - rolling)) : 0, now, 3);
      wind.gain.setTargetAtTime(Math.min(1, state.windSpeed / 16) * 0.16, now, 6);

      if (!storm) thunderAt = 0;
      else if (!thunderAt || now >= thunderAt) {
        if (thunderAt && playRecording(thunder, now)) {
          thunder = thunder === 'thunder-roll' ? 'thunder-clap' : 'thunder-roll';
        }
        thunderAt = now + 15 + Math.random() * 30;
      }
    },
  };
}

import { FONT, fontReady } from '../font';
import { getLocationLabel } from '../systems/world';
import type { WorldState } from '../types';
import { icon } from './icon';
import { weatherSign, weatherText } from './weather';

export function createAmbient(root: HTMLElement, onBack: () => void) {
  const panel = document.createElement('section');
  panel.className = 'train-ambient';
  panel.hidden = true;
  panel.tabIndex = 0;
  panel.setAttribute('aria-label', '멍 모드. Enter 키로 돌아가기 버튼을 표시하고 Escape 키로 나갈 수 있습니다.');
  panel.innerHTML = `
    <div class="train-ambient-info">
      <time></time>
      <p class="train-ambient-weather"></p>
    </div>
    <button type="button" hidden>돌아가기</button>
  `;
  root.append(panel);
  const clock = panel.querySelector('time')!;
  const weather = panel.querySelector('.train-ambient-weather')!;
  let shown: string | undefined;

  // 유리 시계: CSS만으로는 글자 모양대로 뒤 풍경을 흐릴 수 없다 → 글자를 캔버스에 그려 마스크로 쓴다
  // (SVG 마스크는 받아 온 서체를 못 쓴다. 캔버스는 쓴다)
  const etching = document.createElement('canvas');
  async function etch(time: string) {
    await fontReady(time);
    if (clock.dateTime !== time) return; // 서체를 기다리는 사이 분이 바뀌었다
    const size = 256; // 가장 큰 화면 글자(8rem)의 두 배
    const ctx = etching.getContext('2d')!;
    const font = ctx.font = `700 ${size}px ${FONT}`;
    const box = ctx.measureText(time);
    etching.width = Math.ceil(box.width);
    etching.height = size;
    ctx.font = font; // 캔버스 크기를 바꾸면 설정이 지워진다
    // 줄 높이 1인 상자 안에서 화면 글자와 같은 기준선에 그린다
    ctx.fillText(time, 0, (size + box.fontBoundingBoxAscent - box.fontBoundingBoxDescent) / 2);
    clock.style.setProperty('--clock-glass', `url(${etching.toDataURL()})`);
  }
  const back = panel.querySelector('button')!;
  back.onclick = onBack;
  let hideBack: ReturnType<typeof setTimeout> | undefined;
  let lastUpdate = -Infinity;
  let wakeLock: WakeLockSentinel | undefined;
  let requesting = false;

  function revealBack(fromKeyboard: boolean) {
    clearTimeout(hideBack);
    back.hidden = false;
    back.focus();
    hideBack = setTimeout(() => {
      hideBack = undefined;
      if (fromKeyboard && document.activeElement === back) return;
      if (document.activeElement === back) panel.focus();
      back.hidden = true;
    }, 3000);
  }

  back.onblur = () => { if (hideBack === undefined) back.hidden = true; };
  panel.onclick = (event) => { if (event.target !== back) revealBack(false); };
  panel.onkeydown = (event) => {
    if (event.target !== panel || (event.key !== 'Enter' && event.key !== ' ')) return;
    event.preventDefault();
    revealBack(true);
  };
  document.addEventListener('keydown', (event) => {
    if (!panel.hidden && event.key === 'Escape' && !event.defaultPrevented) {
      event.preventDefault();
      onBack();
    }
  });

  const release = (lock: WakeLockSentinel) => { void lock.release().catch(() => undefined); };
  function stopKeepingAwake() {
    if (wakeLock) release(wakeLock);
    wakeLock = undefined;
  }
  async function keepAwake() {
    if (panel.hidden || document.hidden || !navigator.wakeLock || requesting || (wakeLock && !wakeLock.released)) return;
    requesting = true;
    try {
      const lock = await navigator.wakeLock.request('screen');
      if (panel.hidden || document.hidden) release(lock);
      else wakeLock = lock;
    } catch {
      // Screen wake lock is optional.
    } finally {
      requesting = false;
    }
  }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stopKeepingAwake();
    else void keepAwake();
  });

  return {
    setVisible(visible: boolean) {
      if (panel.hidden === !visible) return;
      panel.hidden = !visible;
      if (visible) {
        panel.focus();
        lastUpdate = -Infinity;
        void keepAwake();
      } else {
        clearTimeout(hideBack);
        hideBack = undefined;
        back.hidden = true;
        stopKeepingAwake();
      }
    },
    tick(state: WorldState) {
      if (panel.hidden) return;
      const now = performance.now();
      if (now - lastUpdate < 1000) return;
      lastUpdate = now;
      const hours = String(state.now.getHours()).padStart(2, '0');
      const minutes = String(state.now.getMinutes()).padStart(2, '0');
      const time = `${hours}:${minutes}`;
      if (clock.dateTime !== time) {
        clock.textContent = clock.dateTime = time;
        void etch(time);
      }
      const night = state.sun.altitude < 0;
      const label = weatherText[state.weather][1];
      const locationLabel = getLocationLabel(state);
      // 넣는 값은 모두 정해진 문구와 숫자다 (사용자 입력 없음)
      const row = locationLabel
        ? `${icon(weatherSign(state.weather, night))}<b>${Math.round(state.temperature)}°</b> ${label} <span>${locationLabel}</span>`
        : '<span>날씨 불러오는 중</span>';
      if (row !== shown) weather.innerHTML = shown = row;
      panel.classList.toggle('train-ambient-night', night);
    },
  };
}

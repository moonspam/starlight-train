import { FONT, fontReady } from '../font';
import { getLocationLabel } from '../systems/world';
import { stationStars } from '../systems/stationStars';
import type { AmbientView, StationId, WorldState } from '../types';
import { icon } from './icon';
import { weatherSign, weatherText } from './weather';

export function createAmbient(root: HTMLElement, onBack: () => void, select: (view: AmbientView) => void, names: Record<StationId, string>) {
  const panel = document.createElement('section');
  panel.className = 'train-ambient';
  panel.hidden = true;
  panel.tabIndex = 0;
  panel.setAttribute('aria-label', '멍 모드. Enter 키로 시점과 시계 설정을 표시하고 Escape 키로 나갈 수 있습니다.');
  panel.innerHTML = `
    <div class="train-ambient-info">
      <div class="train-ambient-route"><svg viewBox="0 0 100 60" aria-hidden="true"></svg><b></b><span></span></div>
      <time></time>
      <p class="train-ambient-weather"></p>
    </div>
    <div class="train-ambient-tools" hidden>
      <div role="group" aria-label="카메라 시점">
        <button type="button" data-view="auto" aria-pressed="true">자동</button>
        <button type="button" data-view="seat" aria-pressed="false">창가</button>
        <button type="button" data-view="terrace" aria-pressed="false">테라스</button>
        <button type="button" data-view="exterior" aria-pressed="false">열차 밖</button>
      </div>
      <div>
        <button type="button" class="train-scenery" aria-pressed="false">풍경만</button>
        <button type="button" class="train-ambient-back">돌아가기</button>
      </div>
    </div>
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
  const route = panel.querySelector<HTMLElement>('.train-ambient-route')!;
  const emblem = route.querySelector('svg')!;
  const station = route.querySelector('b')!;
  const arrival = route.querySelector('span')!;
  const tools = panel.querySelector<HTMLElement>('.train-ambient-tools')!;
  const views = tools.querySelectorAll<HTMLButtonElement>('[data-view]');
  const scenery = tools.querySelector<HTMLButtonElement>('.train-scenery')!;
  let hideTimer: ReturnType<typeof setTimeout> | undefined;
  let lastUpdate = -Infinity;
  let wakeLock: WakeLockSentinel | undefined;
  let requesting = false;

  function hideTools() {
    clearTimeout(hideTimer);
    if (tools.contains(document.activeElement)) panel.focus({ preventScroll: true });
    tools.hidden = true;
  }
  function showTools(keyboard: boolean) {
    clearTimeout(hideTimer);
    tools.hidden = false;
    if (keyboard) tools.querySelector<HTMLButtonElement>('[data-view][aria-pressed=true]')!.focus();
    else hideTimer = setTimeout(hideTools, 5000);
  }
  function mark(view: AmbientView) {
    for (const btn of views) btn.setAttribute('aria-pressed', String(btn.dataset.view === view));
  }
  for (const button of views) button.onclick = () => {
    const view = button.dataset.view as AmbientView;
    mark(view);
    select(view);
  };
  panel.querySelector<HTMLButtonElement>('.train-ambient-back')!.onclick = onBack;
  scenery.onclick = () => {
    const hidden = root.classList.toggle('scenery-only');
    scenery.setAttribute('aria-pressed', String(hidden));
    if (hidden) hideTools();
  };
  panel.onclick = event => {
    if (tools.contains(event.target as Node)) {
      if (!tools.hidden) showTools(event.detail === 0);
    } else if (tools.hidden) showTools(false);
    else hideTools();
  };
  panel.onkeydown = event => {
    clearTimeout(hideTimer);
    if (event.target !== panel || (event.key !== 'Enter' && event.key !== ' ')) return;
    event.preventDefault();
    showTools(true);
  };
  document.addEventListener('keydown', event => {
    if (!panel.hidden && event.key === 'Escape' && !event.defaultPrevented && panel.contains(event.target as Node)) {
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
        mark('auto');
        panel.focus();
        showTools(false);
        lastUpdate = -Infinity;
        void keepAwake();
      } else {
        hideTools();
        root.classList.remove('scenery-only');
        scenery.setAttribute('aria-pressed', 'false');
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
      const id = state.progress > .5 ? state.nextStation : state.station;
      const secs = state.arrivalSeconds;
      if (station.textContent !== names[id]) {
        station.textContent = names[id];
        const { points, color } = stationStars[id];
        emblem.style.color = color;
        emblem.innerHTML = `<polyline points="${points.join(' ')}" stroke-width="2"/>` +
          points.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="3.4" fill="currentColor"/>`).join('');
      }
      const eta = state.progress === .5 ? '정차 중' : secs === undefined ? '' :
        secs <= 30 ? '곧 도착' : `약 ${Math.ceil(secs / 60)}분 후`;
      if (arrival.textContent !== eta) arrival.textContent = eta;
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

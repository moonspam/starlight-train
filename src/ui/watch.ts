import { stationStars } from '../systems/stationStars';
import type { WorldState, StationId } from '../types';
import './watch.css';

export function createWatch(names: Record<StationId, string>) {
  const dialog = document.createElement('dialog');
  dialog.className = 'pocket-watch';
  dialog.setAttribute('aria-label', '회중시계');
  dialog.innerHTML = `<svg viewBox="0 0 100 60" aria-hidden="true"></svg><small></small><strong></strong><time></time>
    <button type="button" aria-label="회중시계 닫기">닫기</button>`;
  const emblem = dialog.querySelector('svg')!;
  const label = dialog.querySelector('small')!;
  const station = dialog.querySelector('strong')!;
  const dial = dialog.querySelector('time')!;
  dialog.querySelector('button')!.onclick = () => dialog.close();
  dialog.onclick = e => {
    const r = dialog.getBoundingClientRect();
    if (Math.hypot(e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2) > r.width / 2) dialog.close();
  };
  document.body.append(dialog);
  function update(state: WorldState) {
    if (!dialog.open) return;
    const seconds = state.arrivalSeconds;
    const stopped = state.progress === .5;
    const destination = state.progress > .5 ? state.nextStation : state.station;
    const name = names[destination];
    const value = stopped ? '정차 중' : seconds === undefined ? '––:––' :
      String(Math.floor(seconds / 60)).padStart(2, '0') + ':' + String(seconds % 60).padStart(2, '0');
    if (station.textContent === name && dial.textContent === value) return;
    if (station.textContent !== name) {
      const { points, color } = stationStars[destination];
      emblem.style.color = color;
      emblem.innerHTML = `<polyline points="${points.join(' ')}" fill="none" stroke="currentColor" stroke-width="1.6"/>
        ${points.map(([x,y]) => `<circle cx="${x}" cy="${y}" r="2.8" fill="#fff5d9"/>`).join('')}`;
    }
    label.textContent = stopped ? '현재 정차역' : '다음 정차역';
    station.textContent = name;
    dial.textContent = value;
  }
  return { update, open(state: WorldState) { dialog.showModal(); update(state); } };
}

import type { CameraMode, Hud, HudHandlers, StationId } from '../types';
import { levels, muted, playShutter, setLevel, setMuted } from '../systems/sound';
import { parseOverrides, routeAt } from '../systems/world';
import { stampPhoto } from './photo';
import { createAmbient } from './ambient';
import { loadFont } from '../font';
import { icon } from './icon';
import { NAME_MAX } from '../net/riders';
import { letters } from '../net/filter';
import { firstName, suggest } from './names';
import { createRoomUi, ENA_NOTICE, ROOM_NOTICE } from './room';
import { createGuide } from './guide';
import './hud.css';

export const stationNames: Record<StationId, string> = {
  wheat: '밀밭역',
  mirrorLake: '거울호수역',
  frostForest: '서리숲역',
  cloudSea: '구름바다역',
  flowerGarden: '벚꽃정원역',
};

const NAME_KEY = 'starlight-name-typed'; // 직접 쓴 이름
const OLD_NAME_KEY = 'starlight-name';   // 추천 이름까지 저장하던 때의 열쇠
const ENA_NAME_KEY = 'starlight-ena-last-name';
const LOOK_KEY = 'starlight-look';
function remembered(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null; // 저장소를 못 쓰는 브라우저
  }
}

/** invited: 초대 주소로 들어왔는가, ena: 에나가 타는 비밀 주소인가 (승차권에 안내를 보인다). */
export function createHud(handlers: HudHandlers, invited: boolean, ena = false): Hud {
  const enaRide = ena && !invited;
  void loadFont();
  const root = document.createElement('div');
  root.className = 'train-hud';
  root.innerHTML = `
    <section class="train-loading" aria-label="승차권">
      <div class="train-ticket-links">
        <button type="button" class="train-guide-open">${icon('M5 4.5h11a3 3 0 0 1 3 3V20H8a3 3 0 0 1-3-3zM5 17a3 3 0 0 1 3-3h11M9 8.5h6M9 11h4')}설명서</button>
        <button type="button" class="train-patches-open">${icon('M6 3.5h9l4 4v13H6zM15 3.5v4h4M9 11h7M9 14h7M9 17h5')}패치 노트</button>
      </div>
      ${invited ? `<p class="train-notice">${ROOM_NOTICE}</p>` : ''}
      ${ena ? `<p class="train-notice">${ENA_NOTICE}</p>` : ''}
      <div class="train-ticket">
        <div class="train-ticket-face">
          <p class="train-ticket-kind">STARLIGHT EXPRESS</p>
          <h1>별빛 열차</h1>
          <p class="train-ticket-to">목적지 <b class="train-destination"></b></p>
        </div>
        <form class="train-ticket-desk">
          <div class="train-passenger">
            <div class="train-name">
              <label for="train-name">승객 이름</label>
              ${enaRide ? '' : `<button type="button">${icon('M20 10a8 8 0 1 0-1 6M20 4v6h-6')}다시 추천</button>`}
              <input id="train-name" type="text" name="name" required maxlength="${NAME_MAX}" autocomplete="nickname" enterkeyhint="done">
            </div>
            <fieldset class="train-choice">
              <legend>내 모습</legend>
              <div>
                <label><input type="radio" name="look" value="0" checked><span>여자</span></label>
                <label><input type="radio" name="look" value="1"><span>남자</span></label>
              </div>
            </fieldset>
          </div>
          <div class="train-ticket-ready">
            <div class="train-loading-status">
              <label for="train-progress">탑승 준비</label>
              <progress id="train-progress" max="1" value="0"></progress>
              <span>0%</span>
            </div>
            <div class="train-ticket-actions">
              <button type="button" class="train-ticket-mute" aria-label="음소거" aria-pressed="false"></button>
              <button type="submit" class="train-board" disabled>탑승하기${icon('M4 12h16m-6-6 6 6-6 6')}</button>
            </div>
          </div>
        </form>
      </div>
      <footer class="train-credit">
        <div class="train-credit-row">
        <details>
          <summary>고양이 모델 · DreamNoms · CC BY 4.0</summary>
          <p>Somali Cat Animated ver 1.2 © DreamNoms (수정함)<br>털 무늬 대신 별빛으로 칠하고, 눈을 그리지 않고, 꼬리를 짧은 방울 꼬리로 바꿨어요. 초록 모자와 별 배지, 뛰기와 도장 찍기, 앞발 핥기 동작을 더하고 바닥 판을 뺐어요.<br>
            <a href="https://sketchfab.com/3d-models/somali-cat-animated-ver-12-e185c3fd92b64c32b4515a32b29252fc" target="_blank" rel="noopener noreferrer">원본</a> ·
            <a href="https://sketchfab.com/DreamNoms" target="_blank" rel="noopener noreferrer">만든이</a> ·
            <a href="https://creativecommons.org/licenses/by/4.0/deed.ko" target="_blank" rel="noopener noreferrer">CC BY 4.0</a> ·
            <a href="https://github.com/moonspam/starlight-train/blob/main/docs/CREDITS.md" target="_blank" rel="noopener noreferrer">모든 출처</a></p>
        </details>
        <a class="train-credit-link" href="https://github.com/moonspam/starlight-train" target="_blank" rel="noopener noreferrer">GitHub</a>
        </div>
      </footer>
    </section>
    <nav aria-label="열차 둘러보기" class="train-controls" hidden>
      <button type="button">${icon('M4 20l1-4L16.5 4.5a2.1 2.1 0 0 1 3 3L8 19zM14.5 6.5l3 3')}창 그림</button>
      <button type="button">${icon('M7 4h10a3 3 0 0 1 3 3v7a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3zM4 11h16M8.5 17L7 20M15.5 17l1.5 3M8.5 14v.01M15.5 14v.01')}밖에서 보기</button>
      <button type="button">${icon('M3 9h18M3 20h18M6 9v11M10 9v11M14 9v11M18 9v11M12 3v2.5')}테라스</button>
      <button type="button">${icon('M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17zM12 7.5V12l3 2')}멍 모드</button>
      <button type="button" class="train-back">${icon('M20 12H4m6-6-6 6 6 6')}돌아가기</button>
      <button type="button" class="train-shutter" aria-label="사진 찍기"></button>
    </nav>
    <div class="train-sound" hidden>
      <button type="button" class="train-mute" aria-pressed="false" aria-label="음소거"></button>
      <button type="button" class="train-levels" aria-expanded="false" aria-label="소리 크기">${icon('M5 7h14M5 12h14M5 17h14M9 5v4M15 10v4M8 15v4')}</button>
      <div hidden>
        <label>환경음<input type="range" min="0" max="100" step="5" data-kind="ambient"></label>
        <label>음악<input type="range" min="0" max="100" step="5" data-kind="music"></label>
      </div>
    </div>
    <div class="train-flash" aria-hidden="true"></div>
    <p class="train-photo-status" role="status"></p>
    <div class="train-stamp" role="status" hidden>
      <p></p>
      <svg viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="21"/><circle cx="24" cy="24" r="17.5"/><path d="M24 23c-5 0-9 4.4-9 8.2 0 2.6 2 3.8 4.2 3.8 1.9 0 3-.9 4.8-.9s2.9.9 4.8.9c2.2 0 4.2-1.2 4.2-3.8 0-3.800-4-8.200-9-8.200z"/><ellipse cx="14.500" cy="21.500" rx="2.800" ry="3.800"/><ellipse cx="20.500" cy="15.500" rx="2.800" ry="4"/><ellipse cx="27.500" cy="15.500" rx="2.800" ry="4"/><ellipse cx="33.500" cy="21.500" rx="2.800" ry="3.800"/></svg>
    </div>
    <dialog class="train-preview" aria-label="사진 미리보기">
      <img alt="">
      <div class="train-preview-actions">
        <button type="button" class="train-close" autofocus>닫기</button>
        <button type="button" class="train-share" hidden>공유</button>
        <a class="train-download" download="별빛-열차.png">PNG 저장</a>
      </div>
      <p class="train-share-error" role="status" hidden>공유에 실패했습니다. PNG 파일을 저장할 수 있습니다.</p>
    </dialog>
  `;
  document.body.append(root);

  const loading = root.querySelector<HTMLElement>('.train-loading')!;
  const destination = loading.querySelector('.train-destination')!;
  const overrides = parseOverrides(new URLSearchParams(location.search));
  const updateDestination = () => {
    const station = routeAt(new Date(), overrides).station;
    destination.textContent = stationNames[station];
  };
  updateDestination();
  const destinationTimer = setInterval(updateDestination, 1000);
  const status = root.querySelector<HTMLElement>('.train-loading-status')!;
  const percentage = status.querySelector('span')!;
  const progress = root.querySelector('progress')!;
  const board = root.querySelector<HTMLButtonElement>('.train-board')!;
  // 이름과 모습: 직접 쓴 이름과 지난번 모습을 채워 두고, 없으면 감성 단어 하나를 추천한다
  const desk = loading.querySelector('form')!;
  const nameInput = desk.querySelector<HTMLInputElement>('[name=name]')!;
  const lookInputs = [...desk.querySelectorAll<HTMLInputElement>('[name=look]')]; // 순서가 곧 Rider.look
  let first = enaRide ? { name: remembered(ENA_NAME_KEY) ?? '', suggested: false } : firstName(remembered(NAME_KEY), remembered(OLD_NAME_KEY));
  nameInput.value = letters(first.name).slice(0, NAME_MAX).join('');
  lookInputs[remembered(LOOK_KEY) === '1' ? 1 : 0].checked = true;
  nameInput.oninput = () => nameInput.setCustomValidity(!nameInput.value || nameInput.value.trim() ? '' : '이름을 적어 주세요.');
  // 이름 다시 추천: 저장한 이름을 잊고 새 추천을 채운다 (그대로 타면 저장하지 않는다)
  const again = desk.querySelector<HTMLButtonElement>('.train-name button');
  if (again) again.onmousedown = (event) => event.preventDefault(); // 이름을 쓰던 중이면 키보드는 그대로
  if (again) again.onclick = () => {
    try {
      localStorage.removeItem(NAME_KEY);
      localStorage.removeItem(OLD_NAME_KEY);
    } catch { /* 저장소를 못 쓰는 브라우저 */ }
    first = { name: suggest(Math.random(), first.name, nameInput.value.trim()), suggested: true };
    nameInput.value = first.name;
    nameInput.setCustomValidity('');
    again.setAttribute('aria-label', `이름 다시 추천, 지금은 ${first.name}`);
  };
  // 휴대폰 키보드의 '완료'는 키보드만 닫는다 (모습을 고르고 안내를 읽기 전에 타지 않게)
  nameInput.onkeydown = (event) => {
    if (event.key !== 'Enter' || !document.documentElement.hasAttribute('data-keyboard')) return;
    event.preventDefault();
    nameInput.blur();
  };
  desk.onsubmit = (event) => event.preventDefault();
  const controls = root.querySelector('nav')!;
  const [draw, outside, terrace, ambientEntry, back, shutter] = controls.querySelectorAll('button');
  const ambient = createAmbient(root, handlers.onAmbient, handlers.onAmbientView, stationNames);
  const { guide, patches } = createGuide(root);
  root.querySelector<HTMLButtonElement>('.train-guide-open')!.onclick = guide;
  root.querySelector<HTMLButtonElement>('.train-patches-open')!.onclick = patches;
const room = createRoomUi(root, { invite: handlers.onInvite, fresh: handlers.onNewRoom, say: handlers.onSay, seat: handlers.onSeat, swap: handlers.onSwap });
  let lastMode: CameraMode | null = null;
  let focusBeforeTransition: HTMLElement | undefined;
  const flash = root.querySelector('.train-flash')!;
  const photoStatus = root.querySelector('.train-photo-status')!;
  const stampBox = root.querySelector<HTMLElement>('.train-stamp')!;
  const stampText = stampBox.querySelector('p')!;
  let stampTimer: ReturnType<typeof setTimeout> | undefined;
  let photoStatusTimer: ReturnType<typeof setTimeout> | undefined;
  const preview = root.querySelector('dialog')!;
  const image = preview.querySelector('img')!;
  const share = preview.querySelector<HTMLButtonElement>('.train-share')!;
  const download = preview.querySelector('a')!;
  const shareError = preview.querySelector<HTMLElement>('.train-share-error')!;
  // 소리: 환경음과 음악을 따로 조절한다 (0이면 끈다). 값은 systems/sound가 기억한다
  const soundBox = root.querySelector<HTMLElement>('.train-sound')!;
  const soundToggle = soundBox.querySelector<HTMLButtonElement>('.train-levels')!;
  // 음소거: 승차권에서 고르고, 탄 뒤에는 스피커 버튼 한 번으로 바꾼다 (같은 값이다)
  const muteButtons = root.querySelectorAll<HTMLButtonElement>('.train-mute, .train-ticket-mute');
  const showMuted = () => {
    const speaker = icon(`M4 10v4h3l4 3.5v-11L7 10z${muted ? 'M15.5 9.5l5 5M20.5 9.5l-5 5' : 'M15 9.5a3.5 3.5 0 0 1 0 5M17.5 7a7 7 0 0 1 0 10'}`);
    for (const button of muteButtons) {
      button.setAttribute('aria-pressed', String(muted));
      button.title = muted ? '소리 켜기' : '음소거';
      button.innerHTML = speaker;
    }
  };
  showMuted();
  for (const button of muteButtons) {
    button.onclick = () => { setMuted(!muted); showMuted(); };
  }
  const soundPanel = soundBox.querySelector<HTMLElement>('div')!;
  soundToggle.onclick = () => {
    soundPanel.hidden = !soundPanel.hidden;
    soundToggle.setAttribute('aria-expanded', String(!soundPanel.hidden));
  };
  for (const slider of soundPanel.querySelectorAll('input')) {
    const kind = slider.dataset.kind as 'ambient' | 'music';
    slider.value = String(Math.round(levels[kind] * 100));
    slider.oninput = () => setLevel(kind, Number(slider.value) / 100);
  }
  draw.onclick = handlers.onDraw;
  outside.onclick = handlers.onOutside;
  terrace.onclick = handlers.onTerrace;
  ambientEntry.onclick = handlers.onAmbient;
  shutter.onclick = () => {
    clearTimeout(photoStatusTimer);
    photoStatus.textContent = '';
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
      flash.animate([{ opacity: 0.42 }, { opacity: 0 }], { duration: 140, easing: 'ease-out' });
    }
    playShutter();
    handlers.onShutter();
  };
  preview.querySelector<HTMLButtonElement>('.train-close')!.onclick = () => preview.close();

  return {
    setProgress(fraction) {
      progress.value = fraction;
      percentage.textContent = `${Math.round(progress.value * 100)}%`;
    },
    waitForBoard() {
      return new Promise((resolve) => {
        progress.value = 1;
        status.hidden = true;
        loading.dataset.ready = ''; // hud.css: 뒤를 가리던 막을 걷어 달리는 열차를 비춘다
        board.disabled = false;
        if (!loading.contains(document.activeElement)) board.focus(); // 키보드로는 바로 Enter. 소리를 고르던 중이면 초점을 뺏지 않는다
        desk.onsubmit = (event) => { // 이름이 비었으면 브라우저가 알리고 여기까지 오지 않는다
          event.preventDefault();
          if (board.disabled) return; // 사라지는 동안 두 번 눌리지 않게
          const name = nameInput.value.trim(), look = Math.max(0, lookInputs.findIndex((radio) => radio.checked));
          try {
            if (enaRide) localStorage.setItem(ENA_NAME_KEY, name);
            else if (!first.suggested || name !== first.name) localStorage.setItem(NAME_KEY, name); // 추천 이름 그대로면 다음에 새로 추천한다
            localStorage.setItem(LOOK_KEY, String(look));
          } catch { /* 기억하지 못해도 탄다 */ }
          clearInterval(destinationTimer);
          board.disabled = true;
          nameInput.blur(); // 휴대폰 키보드를 닫는다
          const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
          loading.animate({ opacity: 0 }, { duration: still ? 0 : 400, fill: 'forwards' }).onfinish = () => loading.remove();
          resolve({ name, look });
        };
      });
    },
    setMode(mode) {
      if (mode === null) {
        const active = document.activeElement;
        focusBeforeTransition = active instanceof HTMLElement && controls.contains(active) ? active : undefined;
      }
      const canTakePhoto = mode === 'exterior' || mode === 'terrace';
      controls.hidden = mode === null || mode === 'ambient';
      ambient.setVisible(mode === 'ambient');
      controls.dataset.mode = root.dataset.mode = mode ?? ''; // hud.css가 화면마다 대화창을 달리 둔다
      draw.hidden = outside.hidden = terrace.hidden = ambientEntry.hidden = mode !== 'seat';
      back.hidden = mode !== 'window' && !canTakePhoto;
      back.onclick = mode === 'window' ? handlers.onDraw : mode === 'terrace' ? handlers.onTerrace : handlers.onOutside;
      shutter.hidden = !canTakePhoto;
      soundBox.hidden = mode !== 'seat';
      if (mode !== 'seat') { soundPanel.hidden = true; soundToggle.setAttribute('aria-expanded', 'false'); }
      if (mode === 'seat') {
        const entry = lastMode === 'exterior' ? outside : lastMode === 'terrace' ? terrace :
          lastMode === 'ambient' ? ambientEntry : draw;
        (lastMode === 'seat' ? focusBeforeTransition ?? draw : entry).focus();
      } else if (mode && mode !== 'ambient') {
        (mode === lastMode ? focusBeforeTransition ?? (canTakePhoto ? shutter : back) : back).focus();
      }
      if (mode !== 'seat') stampBox.hidden = true;
      if (mode) lastMode = mode;
      room.setMode(mode); // 대화를 쓰던 중이었다면 위에서 옮긴 초점을 입력창으로 되돌린다
    },
    tick: ambient.tick,
    askOpen: room.askOpen,
    setRiders: room.setRiders,
    setSeats: room.setSeats,
    showSwap: room.showSwap,
    addChat: room.addChat,
    note: room.note,
    notify: room.notify,
    stamp(state) {
      clearTimeout(stampTimer);
      stampText.textContent = `${stationNames[state.station]} · ${String(state.now.getHours()).padStart(2, '0')}:${String(state.now.getMinutes()).padStart(2, '0')} 검표`;
      stampBox.hidden = false;
      stampTimer = setTimeout(() => { stampBox.hidden = true; }, 6000);
    },
    showError(message) {
      clearInterval(destinationTimer);
      const error = document.createElement('p');
      error.className = 'train-loading-error';
      error.setAttribute('role', 'alert');
      status.hidden = false;
      status.replaceChildren(error);
      error.textContent = message;
      board.textContent = '다시 시도';
      board.type = 'button'; // 이름이 비어 있어도 눌린다
      board.onclick = () => location.reload();
      board.disabled = false;
      board.focus();
    },
    async showPhoto(blob, state) {
      let url: string | undefined;
      try {
        const station = stationNames[state.station];
        const png = await stampPhoto(blob, state.now, station);
        image.alt = `${station}을 지나는 별빛 열차 사진`;
        url = URL.createObjectURL(png);
        await showPreview(png, url);
      } catch {
        clearTimeout(photoStatusTimer);
        photoStatus.textContent = '사진 미리보기를 열지 못했어요. 다시 찍어 주세요.';
        photoStatusTimer = setTimeout(() => { photoStatus.textContent = ''; }, 4000);
      } finally {
        image.removeAttribute('src');
        download.removeAttribute('href');
        share.onclick = null;
        if (url) URL.revokeObjectURL(url);
        // main restores the controls after this promise resolves.
        focusBeforeTransition = shutter;
        if (!controls.hidden && !shutter.hidden) shutter.focus();
      }
    },
  };

  async function showPreview(png: Blob, url: string) {
    const data = { files: [new File([png], '별빛-열차.png', { type: 'image/png' })] };
    const canShare = typeof navigator.share === 'function' && Boolean(navigator.canShare?.(data));
    image.src = url;
    await image.decode();
    download.href = url;
    share.hidden = !canShare;
    download.hidden = canShare;
    shareError.hidden = true;
    share.onclick = async () => {
      try {
        await navigator.share(data);
      } catch (error) {
        if (preview.open && image.getAttribute('src') === url &&
            !(error instanceof DOMException && error.name === 'AbortError')) {
          download.hidden = false;
          shareError.hidden = false;
        }
      }
    };
    preview.showModal();
    await new Promise<void>((resolve) => preview.addEventListener('close', () => resolve(), { once: true }));
  }
}

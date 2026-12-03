import type { CameraMode, Hud, Rider } from '../types';
import { CHAT_MAX, letters } from '../net/filter';
import { playChatChime } from '../systems/sound';
import { icon } from './icon';
import { friendColor } from './names';
import { followView } from './viewport';
import { weatherSign, weatherText } from './weather';

/** 객실에 들어가기 전에 반드시 보이는 안내 (초대받은 사람은 승차권에서, 초대하는 사람은 객실을 열 때). */
export const ROOM_NOTICE = '초대 주소는 친구에게만 보내세요. 주소를 가진 사람은 누구나 탈 수 있고, 같은 객실에 탄 사람끼리는 서로의 접속 주소(IP)를 알 수 있어요.';
/** 에나가 타는 비밀 주소로 들어왔을 때 승차권에 보이는 안내. */
export const ENA_NOTICE = 'AI 승객 에나가 함께 타요. 에나에게 한 말은 넣어 둔 키로 Google Gemini에 보내지고, Google 직원이 읽을 수 있어요. 개인 정보는 말하지 마세요. 키는 이 브라우저에만 저장돼요.';
const KEEP = 200; // 화면에 남겨 두는 대화 수 (그 탭 안에서만. 넘으면 오래된 것부터 지운다)
// 좌석표 배치 (위에서 본 객실): 창 | 0 1 | 통로 | 5 4 | 창, 그 아래 줄이 맞은편 2 3 | 7 6
const SEAT_ORDER = [0, 1, 5, 4, 2, 3, 7, 6];

/**
 * 친구 객실 화면: 오른쪽 위에 자리(인원수)·초대 버튼, 누르면 좌석표와 그 아래 함께 탄 사람 목록(한 줄에 한 명)이 펼쳐진다.
 * 대화는 어느 화면에서나 보인다 (넓은 화면은 왼쪽 아래, 좁은 화면은 버튼 줄 위에 가로로). 화면이 넘어가는 동안만 다른 버튼과 함께 숨는다.
 * 이름과 대화는 바깥에서 온 글이다 → 반드시 textContent로만 넣는다 (HTML로 조립하지 않는다).
 */
export function createRoomUi(root: HTMLElement, on: { invite(): void; fresh(): void; say(text: string): void; seat(seat: number): void; swap(yes: boolean): void }) {
  const box = document.createElement('div');
  box.className = 'train-room';
  box.innerHTML = `
    <div class="train-riders" hidden>
      <button type="button" hidden>${icon('M6 16v-5a6 6 0 0 1 12 0v5l1.5 2h-15zM10 20.5a2 2 0 0 0 4 0')}알림</button>
      <button type="button" aria-expanded="false">${icon('M7 4v9h10V4M5 13h14v4H5zM7 17v3M17 17v3')}<span>자리</span></button>
      <button type="button">${icon('M15 19v-1.5a4 4 0 0 0-4-4H6.5a4 4 0 0 0-4 4V19M8.7 4.5a3.3 3.3 0 1 0 0 6.6 3.3 3.3 0 0 0 0-6.6zM18.5 8v6M15.5 11h6')}친구 초대</button>
    </div>
    <div class="train-people" hidden>
      <div class="train-seats" role="group" aria-label="좌석표. 빈자리를 누르면 옮겨 앉고, 친구 자리를 누르면 자리를 바꾸자고 청합니다.">
        ${SEAT_ORDER.map((seat) => `<button type="button" data-seat="${seat}"></button>`).join('')}
      </div>
      <ul aria-label="함께 탄 사람" tabindex="0"></ul>
      <button type="button" class="train-new-room" hidden>새 객실 열기</button>
    </div>
    <div class="train-chat" hidden>
      <ol aria-label="대화" aria-live="polite" tabindex="0"></ol>
      <p class="train-chat-count" role="status"></p>
      <form>
        <input type="text" placeholder="친구에게 한마디" aria-label="대화 입력" autocomplete="off" enterkeyhint="send">
        <button type="submit">보내기</button>
      </form>
    </div>
    <p class="train-room-note" role="status"></p>
    <div class="train-swap" role="group" aria-label="자리 바꾸기 요청" hidden>
      <p role="status"></p>
      <i></i>
      <div><button type="button">수락</button><button type="button">다음에</button></div>
    </div>
  `;
  const consent = document.createElement('dialog');
  consent.className = 'train-consent';
  consent.setAttribute('aria-label', '친구 초대');
  consent.innerHTML = `
    <form method="dialog">
      <p>${ROOM_NOTICE}</p>
      <div class="train-preview-actions">
        <button value="ok">객실 열기</button>
        <button value="">취소</button>
      </div>
    </form>
  `;
  root.append(box, consent);
  const bar = box.querySelector<HTMLElement>('.train-riders')!;
  const list = box.querySelector('ul')!;
  const [bell, seatToggle, invite] = box.querySelectorAll<HTMLButtonElement>('.train-riders button');
  const count = seatToggle.querySelector('span')!;
  const seatMap = box.querySelector<HTMLElement>('.train-people')!;
  const seatButtons = [...seatMap.querySelectorAll<HTMLButtonElement>('.train-seats button')];
  const fresh = seatMap.querySelector<HTMLButtonElement>('.train-new-room')!;
  const chat = box.querySelector<HTMLElement>('.train-chat')!;
  const lines = chat.querySelector('ol')!;
  const form = chat.querySelector('form')!;
  const input = form.querySelector('input')!;
  const counter = chat.querySelector<HTMLElement>('.train-chat-count')!;
  const note = box.querySelector<HTMLElement>('.train-room-note')!;
  let noteTimer: ReturnType<typeof setTimeout> | undefined;
  let typing = false; // 숨기기 직전에 대화를 쓰고 있었는가

  function showSeats(open: boolean) {
    seatMap.hidden = !open;
    seatToggle.setAttribute('aria-expanded', String(open));
  }
  const setSeats: Hud['setSeats'] = (mine, friends) => {
    for (const button of seatButtons) {
      const seat = Number(button.dataset.seat);
      const friend = seat === mine ? undefined : friends[seat];
      // 친구 이름은 바깥에서 온 글 → textContent. 긴 이름은 이름만 줄이고 같은 이름 번호 (2)는 남긴다
      const [, name, no = ''] = /^(.*?)( \(\d+\))?$/s.exec(seat === mine ? '나' : friend?.name ?? '빈자리')!;
      const label = document.createElement('span'), cut = document.createElement('span');
      cut.textContent = name;
      label.append(cut, no);
      button.replaceChildren(label);
      const state = friend?.away ? '자리 비움' : friend?.asked ? '답 기다림' : friend ? '바꾸기' : '';
      if (state) {
        const small = document.createElement('small');
        small.textContent = state;
        button.append(' ', small);
      }
      button.disabled = seat === mine || Boolean(friend?.away);
      button.classList.toggle('train-seat-mine', seat === mine);
      button.classList.toggle('train-seat-asked', Boolean(friend?.asked));
    }
  };
  // 자리 바꾸기 카드. 초점은 뺏지 않는다 (대화를 쓰는 중일 수 있다)
  const card = box.querySelector<HTMLElement>('.train-swap')!;
  const cardText = card.querySelector('p')!, cardBar = card.querySelector('i')!;
  const [yes, later] = card.querySelectorAll('button');
  yes.onmousedown = later.onmousedown = (event) => event.preventDefault();
  yes.onclick = () => on.swap(true);
  later.onclick = () => on.swap(false);
  const showSwap: Hud['showSwap'] = (from, ms = 0) => {
    card.hidden = from === null;
    cardText.textContent = from === null ? '' : `${from}님이 자리를 바꾸자고 해요.`; // 이름은 바깥에서 온 글 → textContent
    for (const running of cardBar.getAnimations()) running.cancel();
    if (from === null) return;
    showSeats(false);
    cardBar.animate([{ transform: 'scaleX(1)' }, { transform: 'scaleX(0)' }], { duration: ms, fill: 'forwards' });
  };

  /** 잠깐 보이는 안내 한 줄. 빈 글이면 지운다. */
  function showNote(text: string, ms = 6000) {
    clearTimeout(noteTimer);
    note.textContent = text;
    if (text) noteTimer = setTimeout(() => { note.textContent = ''; }, ms);
  }
  // 알림 (서버 없이): 이 탭을 열어 둔 채 다른 창이나 앱을 보고 있을 때만 뜬다. 탭을 닫거나 휴대폰이 뒤로 간 탭을 재우면 오지 않는다.
  // 안드로이드 크롬은 탭에서 알림을 만들면 오류를 낸다 → 권한을 묻기 전에 한 번 만들어 보고 (권한 전이라 화면에는 안 뜬다) 안 되면 버튼을 숨긴다
  let alerts = false;
  try {
    alerts = 'Notification' in window && (Notification.permission !== 'default' || Boolean(new Notification('')));
  } catch { /* 탭 알림을 지원하지 않는 브라우저 */ }
  bell.onclick = async () => {
    const answer = await Notification.requestPermission();
    bell.hidden = true;
    showNote(answer === 'granted' ? '이 탭을 열어 둔 동안, 다른 창을 보고 있을 때 친구가 타거나 말하면 알려 드려요.'
      : '알림이 꺼져 있어요. 브라우저의 사이트 설정에서 켤 수 있어요.', 10_000);
  };
  invite.onclick = on.invite;
  // 초대 주소는 무효로 만들 수 없다. 대신 나만 새 주소의 객실로 옮긴다 (남은 친구들은 지금 객실에서 그대로 이야기한다)
  fresh.onclick = () => {
    if (!confirm('지금 객실에서 나와 새 객실을 열까요?\n친구들은 지금 객실에 남고, 새 초대 주소가 복사돼요.')) return;
    showSeats(false);
    on.fresh();
  };
  seatToggle.onclick = () => showSeats(Boolean(seatMap.hidden));
  seatMap.onclick = (event) => {
    const button = (event.target as HTMLElement).closest('button');
    if (!button || button.disabled || button === fresh) return;
    showSeats(false);
    on.seat(Number(button.dataset.seat));
  };
  const fit = followView(); // 휴대폰 키보드가 열리면 장면과 화면 요소를 실제로 보이는 영역에 맞춘다
  form.querySelector('button')!.onmousedown = (event) => event.preventDefault(); // 보내도 초점과 키보드는 그대로
  // 글자 수는 maxlength로 막지 않는다 (붙여 넣은 글이 말없이 잘린다). 한도에 가까워지면 세어 보여 주고, 넘으면 보내지 않는다
  function typed() {
    const n = letters(input.value).length;
    counter.textContent = n > CHAT_MAX ? `${n} / ${CHAT_MAX}자 · ${CHAT_MAX}자까지 보낼 수 있어요` : n > CHAT_MAX * 0.8 ? `${n} / ${CHAT_MAX}자` : '';
    counter.classList.toggle('train-chat-over', n > CHAT_MAX);
    return n;
  }
  input.oninput = typed;
  form.onsubmit = (event) => {
    event.preventDefault();
    if (typed() > CHAT_MAX) return; // 쓴 글은 그대로 두고 위 안내만 보인다
    if (input.value.trim()) on.say(input.value);
    input.value = '';
    typed();
  };
  // 맨 아래(최신)를 보고 있을 때만 새 말을 따라 내려간다. 위로 올려 읽는 중이면 그 자리를 지킨다
  let follow = true;
  const colors = new Map<string, string>(); // 친구 id → 이름 색 (한 번 정하면 이 탭에서는 그대로)
  let held: { line: HTMLElement; gap: number } | undefined; // 올려 읽는 중일 때 맨 위에 보이는 줄과 그 위치
  lines.onscroll = () => {
    follow = lines.scrollHeight - lines.scrollTop - lines.clientHeight < 8;
    const line = follow ? undefined : ([...lines.children] as HTMLElement[]).find((item) => item.offsetTop >= lines.scrollTop);
    held = line && { line, gap: line.offsetTop - lines.scrollTop };
  };
  new ResizeObserver(() => { if (follow) lines.scrollTop = lines.scrollHeight; }).observe(lines); // 화면이 바뀌어 높이가 달라질 때
  setSeats(0, {});

  return {
    /**
     * 화면이 바뀌었다. 넘어가는 동안(null)은 다른 버튼처럼 모두 숨기고, 도착하면 다시 보인다 (쓰던 글, 읽던 자리, 초점 그대로).
     * 자리·초대 버튼은 좌석 화면에서만 (다른 화면에선 그 자리에 돌아가기 버튼).
     */
    setMode(mode: CameraMode | null) {
      if (!mode) typing ||= document.activeElement === input;
      box.style.visibility = mode ? '' : 'hidden'; // display로 끄면 대화 목록의 스크롤 자리가 사라진다
      bar.hidden = mode !== 'seat';
      if (mode !== 'seat') showSeats(false);
      if (mode && typing) input.focus();
      if (mode) typing = false;
      fit();
    },
    /** 객실을 열기 전에 안내를 보이고 묻는다. */
    askOpen(): Promise<boolean> {
      return new Promise((resolve) => {
        consent.returnValue = '';
        consent.onclose = () => resolve(consent.returnValue === 'ok');
        consent.showModal();
      });
    },
    /** 함께 탄 사람 (나 포함). 방에 없으면 null. 대화창은 친구가 한 명이라도 있을 때만 보인다. */
    setRiders(riders: Rider[] | null, self?: string) {
      list.replaceChildren(...(riders ?? []).map((rider) => {
        const item = document.createElement('li');
        item.textContent = rider.id === self ? `${rider.name} (나)` : rider.name;
        if (rider.id === self) item.className = 'train-rider-me';
        if (rider.sky) { // 그 사람 동네의 하늘: 그림은 정해진 것이고, 기온은 확인한 숫자다 (net/riders.ts)
          const sky = document.createElement('span');
          sky.className = 'train-rider-sky';
          sky.innerHTML = icon(weatherSign(rider.sky.weather, rider.sky.night));
          sky.append(`${rider.sky.temperature}°`);
          sky.title = weatherText[rider.sky.weather][1];
          sky.setAttribute('role', 'img');
          sky.setAttribute('aria-label', `${weatherText[rider.sky.weather][1]} ${rider.sky.temperature}도`);
          item.append(sky);
        }
        return item;
      }));
      count.textContent = riders ? `자리 · ${riders.length}명` : '자리';
      fresh.hidden = !riders;
      if (!riders) lines.replaceChildren(); // 객실을 나왔다: 그 객실의 대화는 따라오지 않는다
      bell.hidden = !riders || !alerts || Notification.permission !== 'default'; // 객실 안에서, 아직 답하지 않은 사람에게만 묻는다
      chat.hidden = !riders || riders.length < 2;
    },
    setSeats,
    showSwap,
    addChat(name: string, text: string, mine: boolean, from?: string) {
      const item = document.createElement('li');
      const who = document.createElement('b');
      who.textContent = mine ? `${name} (나)` : name; // 같은 이름을 쓰는 친구가 있어도 내 말은 표시로 가린다
      if (!mine && from) { // 친구마다 다른 색 (에나는 from이 없어 금색 그대로)
        const color = colors.get(from) ?? friendColor(from, colors.values());
        colors.set(from, color);
        who.style.color = color;
      }
      item.append(who, ` ${text}`);
      if (mine) item.className = 'train-chat-mine';
      if (mine) follow = true; // 내가 말하면 최신으로 돌아온다
      lines.append(item);
      if (!mine) playChatChime();
      while (lines.children.length > KEEP) lines.firstElementChild!.remove();
      if (follow) lines.scrollTop = lines.scrollHeight;
      else if (held?.line.isConnected) lines.scrollTop = held.line.offsetTop - held.gap; // 오래된 줄이 지워져도 읽던 줄은 제자리
    },
    note: showNote,
    /** 이 탭이 뒤에 있을 때만, 알림을 허용한 사람에게 브라우저 알림을 띄운다. 같은 tag의 알림은 새것으로 바뀐다. */
    notify(body: string, tag: string) {
      if (!alerts || !document.hidden || Notification.permission !== 'granted') return;
      try {
        const card = new Notification('별빛 열차', { body, tag });
        card.onclick = () => { window.focus(); card.close(); };
        document.addEventListener('visibilitychange', () => card.close(), { once: true }); // 탭으로 돌아오면 지운다
      } catch { /* 탭 알림을 만들지 못하는 브라우저 */ }
    },
  };
}

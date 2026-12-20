import type { HudHandlers, Rider } from '../types';
import { chatLimit, type Delivery } from '../net/chat';
import { CHAT_MAX, letters } from '../net/filter';
import { playChatChime } from '../systems/sound';
import { icon } from './icon';
import { friendColor } from './names';

const KEEP = 200;
const PREVIEW_MS = 12_000;

export function createChat(parent: HTMLElement, say: HudHandlers['onSay']) {
  const chat = document.createElement('div');
  chat.className = 'train-chat';
  chat.hidden = true;
  chat.innerHTML = `
    <ol id="train-log" aria-label="대화" aria-live="polite" tabindex="0"></ol>
    <p class="train-chat-link" role="status"></p>
    <p class="train-chat-count" role="status"></p>
    <form>
      <button type="button" class="train-chat-toggle" aria-controls="train-log" aria-expanded="false">
        ${icon('M4 4h16v13H9l-5 4zM8 9h8M8 13h5')}<span>대화</span><strong hidden></strong>
      </button>
      <input type="text" placeholder="친구에게 한마디" aria-label="대화 입력" autocomplete="off" enterkeyhint="send" hidden>
      <button type="submit" aria-label="보내기" hidden>${icon('M3 10 21 3l-7 18-3-8-8-3zM11 13 21 3')}</button>
    </form>`;
  parent.append(chat);
  const lines = chat.querySelector('ol')!;
  const form = chat.querySelector('form')!;
  const input = form.querySelector('input')!;
  const [toggle, send] = form.querySelectorAll('button');
  const label = toggle.querySelector('span')!;
  const badge = toggle.querySelector('strong')!;
  const counter = chat.querySelector<HTMLElement>('.train-chat-count')!;
  const link = chat.querySelector<HTMLElement>('.train-chat-link')!;
  const colors = new Map<string, string>();
  let allow = chatLimit();
  let generation = 0, unread = 0;
  let alone = false, sending = false;
  let friends = new Map<string, string>();
  const missing = new Map<string, { name: string; timer: ReturnType<typeof setTimeout> }>();
  let notice = '';
  let noticeTimer: ReturnType<typeof setTimeout> | undefined;
  let inRoom = false;
  function announce(message: string, duration: number) {
    notice = message;
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => { notice = ''; connection(); }, duration);
  }
  function connection() {
    const offline = navigator.onLine === false;
    send.disabled = sending || alone || offline;
    chat.hidden = !inRoom || (alone && !input.value && !missing.size && !notice && !lines.childElementCount);
    const names = [...missing.values()].map(entry => entry.name);
    const waiting = names.length > 1 ? names[0] + ' 외 ' + (names.length - 1) + '명' : names[0];
    link.textContent = offline ? '오프라인 · 연결을 기다리고 있어요'
      : waiting ? waiting + ' · 재연결 대기 중'
      : notice || (alone ? '함께 탄 승객이 없어요' : '');
  }
  window.addEventListener('offline', connection);
  window.addEventListener('online', connection);
  let open = false, follow = true;
  let previous = '', lastTime = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  function mark(n: number) {
    unread = Math.min(n, KEEP);
    label.textContent = open ? (unread ? '최신' : '접기') : '대화';
    badge.hidden = !unread;
    badge.textContent = unread ? String(unread) : '';
  }
  function bottom() {
    follow = true;
    lines.scrollTop = lines.scrollHeight;
    if (open && !document.hidden) mark(0);
  }
  function expand(value: boolean) {
    clearTimeout(timer);
    open = value;
    chat.classList.toggle('is-open', open);
    chat.classList.remove('is-preview');
    toggle.setAttribute('aria-expanded', String(open));
    label.textContent = open ? '접기' : '대화';
    input.hidden = send.hidden = counter.hidden = !open;
    lines.tabIndex = open ? 0 : -1;
    bottom();
  }
  expand(false);
  toggle.onclick = () => {
    if (open && unread) { bottom(); return; }
    expand(!open);
    if (open) input.focus({ preventScroll: true });
  };
  chat.onkeydown = event => {
    if (open && !event.isComposing && event.key === 'Escape') {
      expand(false);
      toggle.focus();
    }
  };
  lines.onscroll = () => {
    if (!open || !lines.clientHeight) return;
    follow = lines.scrollHeight - lines.scrollTop - lines.clientHeight < 8;
    if (follow && !document.hidden) mark(0);
  };
  document.addEventListener('visibilitychange', () => {
    if (open && follow && !document.hidden) mark(0);
  });
  new ResizeObserver(() => { if (follow) bottom(); }).observe(lines);

  function status(message: string, error = false) {
    counter.textContent = message;
    counter.classList.toggle('train-chat-over', error);
  }
  function typed() {
    const n = letters(input.value).length;
    status(n > CHAT_MAX ? `${n} / ${CHAT_MAX}자 · 글을 줄여 주세요` : n > CHAT_MAX * .8 ? `${n} / ${CHAT_MAX}자` : '', n > CHAT_MAX);
    return n;
  }
  input.oninput = typed;
  send.onmousedown = event => event.preventDefault();
  form.onsubmit = async event => {
    event.preventDefault();
    if (!open || send.disabled || !input.value.trim() || typed() > CHAT_MAX) return;
    if (!allow()) { status('잠시 후 다시 보내 주세요.', true); return; }
    const session = generation;
    const draft = input.value;
    sending = send.disabled = true;
    status('보내는 중…');
    try {
      await say(draft);
      if (session !== generation) return;
      if (input.value === draft) input.value = '';
      typed();
    } catch {
      if (session !== generation) return;
      status('전송에 실패했어요. 연결을 확인해 주세요.', true);
    } finally {
      if (session === generation) { sending = false; connection(); }
    }
  };

  // 실제 줄바꿈을 기준으로 더보기를 표시한다. 화면 회전 때도 다시 측정한다.
  const measure = new ResizeObserver(entries => {
    if (!open) return;
    for (const { target } of entries) {
      const text = target as HTMLElement;
      const button = text.nextElementSibling as HTMLButtonElement;
      if (button && text.clientHeight) button.hidden = text.scrollHeight <= text.clientHeight + 1 && !text.classList.contains('full');
    }
    if (follow) bottom();
  });

  function addChat(name: string, text: string, mine: boolean, from?: string, delivery?: Delivery) {
    const item = document.createElement('li');
    const body = document.createElement('div');
    const who = document.createElement('b');
    who.textContent = mine ? `${name} (나)` : name;
    if (!mine && from) {
      if (!colors.has(from)) colors.set(from, friendColor(from, colors.values()));
      who.style.color = colors.get(from)!;
    }
    const sender = JSON.stringify([mine, from, name]);
    const now = performance.now();
    item.classList.toggle('continued', sender === previous && now - lastTime < 60_000);
    previous = sender;
    lastTime = now;
    body.append(who, ' ' + text);
    const more = document.createElement('button');
    more.hidden = true;
    more.textContent = '더보기';
    more.setAttribute('aria-expanded', 'false');
    more.onclick = () => {
      const full = body.classList.toggle('full');
      more.setAttribute('aria-expanded', String(full));
      more.textContent = full ? '줄이기' : '더보기';
      follow = false;
      lines.scrollTop = item.offsetTop;
    };
    item.classList.toggle('train-chat-mine', mine);
    item.append(body, more);
    if (mine && delivery) {
      const receipt = document.createElement('small');
      receipt.className = 'train-delivery';
      delivery.changed = () => {
        const { received, total, expired } = delivery;
        receipt.textContent = received === total ? '✓ ' + total + '명 도착'
          : expired ? received + '/' + total + '명 도착 · ' + (total - received) + '명 미확인'
          : received ? received + '/' + total + '명 도착' : '도착 확인 중';
      };
      delivery.changed();
      item.append(receipt);
    }
    lines.append(item);
    measure.observe(body);
    if (lines.childElementCount > KEEP) {
      const first = lines.firstElementChild!;
      const anchor = first.nextElementSibling as HTMLElement;
      const gap = anchor.offsetTop - lines.scrollTop;
      measure.unobserve(first.firstElementChild!);
      first.remove();
      if (open && !follow) lines.scrollTop = anchor.offsetTop - gap;
    }
    if (!mine) {
      playChatChime();
      if (!open || !follow || document.hidden) mark(unread + 1);
    }
    if (!open) {
      clearTimeout(timer);
      chat.classList.add('is-preview');
      timer = setTimeout(() => chat.classList.remove('is-preview'), PREVIEW_MS);
    }
    if (!open || mine || follow) bottom();
  }

  return {
    input, addChat,
    setRiders(riders: Rider[] | null, self?: string) {
      inRoom = !!riders;
      alone = !riders || riders.length < 2;
      const next = new Map((riders ?? []).filter(r => r.id !== self).map(r => [r.id, r.name]));
      // 퇴장과 일시 단절을 구분할 수 없어, 사라진 승객은 잠시 재연결을 기다린다.
      for (const [id, name] of friends) {
        if (next.has(id)) continue;
        notice = '';
        const timer = setTimeout(() => {
          missing.delete(id);
          announce(name + ' · 아직 연결되지 않았어요', 8000);
          connection();
        }, 90_000);
        missing.set(id, { name, timer });
      }
      for (const [id, name] of next) {
        const entry = missing.get(id);
        if (!entry) continue;
        clearTimeout(entry.timer);
        missing.delete(id);
        announce(name + ' · 다시 연결됐어요', 4000);
      }
      friends = next;
      connection();
      for (const id of colors.keys()) if (!riders?.some(r => r.id === id)) colors.delete(id);
    },
    reset() {
      generation++;
      measure.disconnect();
      lines.replaceChildren();
      colors.clear();
      previous = input.value = '';
      sending = false;
      inRoom = false;
      friends.clear();
      for (const entry of missing.values()) clearTimeout(entry.timer);
      missing.clear();
      clearTimeout(noticeTimer);
      notice = '';
      connection();
      allow = chatLimit();
      status('');
      mark(0);
      expand(false);
    },
  };
}

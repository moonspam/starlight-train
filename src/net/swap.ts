// 자리 바꾸기 요청. 연결 라이브러리와 떨어진 로직이라 그대로 시험한다.
// 원칙: 누구도 자기 자리에서 밀려나지 않는다. 바꾸기는 상대가 수락했을 때만 일어나고, 거절은 청한 사람에게만 조용히 알린다.
import type { Rider } from '../types';
import { SEATS } from './riders';

/** 친구에게 보내는 소식. ask의 mine·yours는 청한 순간의 내 자리와 상대 자리 (그사이 누가 옮겼으면 바꾸지 않는다). */
export type SwapNote = { kind: 'ask'; mine: number; yours: number } | { kind: 'yes' | 'no' | 'cancel' };
/** 청한 사람에게 보이는 안내 */
export type SwapNotice = 'sent' | 'declined' | 'cooldown' | 'busy' | 'cancelled';

export const ANSWER_MS = 15_000;   // 카드가 뜬 뒤 이만큼 답이 없으면 거절로 친다
export const COOLDOWN_MS = 30_000; // 거절당한 상대에게 다시 청하기까지
const GIVE_UP_MS = 180_000;        // 상대가 좌석으로 돌아오지 않으면 청한 것을 거둔다

/** 친구가 보낸 소식은 바깥 입력이다: 모양을 확인한다. */
export function readSwap(value: unknown): SwapNote | undefined {
  if (typeof value !== 'object' || value === null) return;
  const { kind, mine, yours } = value as Record<string, unknown>;
  if (kind === 'yes' || kind === 'no' || kind === 'cancel') return { kind };
  const seat = (n: unknown): n is number => Number.isInteger(n) && (n as number) >= 0 && (n as number) < SEATS;
  if (kind === 'ask' && seat(mine) && seat(yours) && mine !== yours) return { kind, mine, yours };
}

export function createSwap(self: string, on: {
  riders(): Rider[];
  send(to: string, note: SwapNote): void;
  /** 이 사람과 자리를 바꿔 seat에 앉는다 (둘의 화면에서 각각 한 번씩 불린다). since는 그 자리에 상대가 앉은 시각. */
  swap(partner: string, seat: number, since: number): void;
  /** 받은 요청 카드를 띄우거나(from) 거둔다(null). */
  card(from: Rider | null): void;
  /** 청한 사람에게 보이는 안내. asked는 지금 답을 기다리는 상대 (없으면 undefined). */
  notice(kind: SwapNotice, name: string): void;
  asked(id: string | undefined): void;
}) {
  type Ask = { id: string; mine: number; yours: number; since: number; timer: ReturnType<typeof setTimeout> | undefined };
  let sent: Ask | undefined;     // 내가 청한 것 (하나까지)
  let received: Ask | undefined; // 내가 받은 것 (하나까지)
  let ready = true;              // 좌석 화면을 보고 있는가 (아니면 카드를 미룬다)
  const until = new Map<string, number>(); // 다시 청할 수 있는 때
  const find = (id: string) => on.riders().find((rider) => rider.id === id);
  const name = (id: string) => find(id)?.name ?? '친구';
  /** 청한 순간의 자리 그대로인가 */
  const still = (id: string, theirs: number, mine: number) => find(id)?.seat === theirs && find(self)?.seat === mine;

  function dropSent() {
    if (!sent) return;
    clearTimeout(sent.timer);
    sent = undefined;
    on.asked(undefined);
  }
  function dropReceived() {
    if (!received) return;
    clearTimeout(received.timer);
    received = undefined;
    on.card(null);
  }
  /** 거절당했거나 답이 없다 */
  function turnedDown() {
    if (!sent) return;
    const { id } = sent;
    until.set(id, Date.now() + COOLDOWN_MS);
    dropSent();
    on.notice('declined', name(id));
  }
  /** 상대가 받아들였다. 내가 청한 순간의 자리 그대로일 때만 바꾼다 */
  function accepted() {
    if (!sent) return;
    const { id, mine, yours, since } = sent;
    dropSent();
    if (find(self)?.seat === mine) on.swap(id, yours, since);
  }
  function answer(yes: boolean) {
    if (!received) return;
    const { id, mine, yours, since } = received;
    dropReceived();
    if (!yes || !still(id, yours, mine)) return on.send(id, { kind: 'no' });
    dropSent(); // 다른 사람에게 청해 둔 것은 거둔다 (연쇄 교환은 없다)
    on.send(id, { kind: 'yes' });
    on.swap(id, yours, since);
  }
  /** 좌석 화면이면 카드를 띄우고, 15초는 그때부터 센다 */
  function show() {
    if (!received || received.timer !== undefined || !ready) return;
    const from = find(received.id);
    if (!from) return dropReceived();
    received.timer = setTimeout(() => answer(false), ANSWER_MS);
    on.card(from);
  }

  return {
    /** 친구 자리를 눌렀다: 청한다. 이미 청한 상대면 거둔다. */
    ask(id: string) {
      const friend = find(id), me = find(self);
      if (!friend || !me || me.seat < 0 || friend.seat < 0 || friend.away) return;
      if (received?.id === id) return answer(true); // 나에게 청한 사람의 자리를 눌렀다 = 수락
      if (sent) {
        const { id: waiting } = sent;
        if (waiting !== id) return on.notice('busy', name(waiting));
        dropSent();
        on.send(id, { kind: 'cancel' });
        return on.notice('cancelled', friend.name);
      }
      if (Date.now() < (until.get(id) ?? 0)) return on.notice('cooldown', friend.name);
      sent = { id, mine: me.seat, yours: friend.seat, since: friend.since, timer: setTimeout(() => { on.send(id, { kind: 'cancel' }); turnedDown(); }, GIVE_UP_MS) };
      on.send(id, { kind: 'ask', mine: me.seat, yours: friend.seat });
      on.asked(id);
      on.notice('sent', friend.name);
    },
    answer,
    receive(id: string, note: SwapNote) {
      const from = find(id);
      if (!from) return;
      if (note.kind === 'ask') {
        // 서로 동시에 청했다: 카드 없이 바로 바꾼다 (양쪽에서 같은 일이 일어난다)
        if (sent?.id === id && sent.mine === note.yours && sent.yours === note.mine && (from.seat === sent.yours || from.seat === sent.mine)) {
          return accepted();
        }
        if (received || sent?.id === id || find(self)?.seat !== note.yours) return on.send(id, { kind: 'no' });
        received = { id, mine: note.yours, yours: note.mine, since: from.since, timer: undefined };
        show();
      } else if (note.kind === 'cancel') {
        if (received?.id === id) dropReceived();
      } else if (sent?.id === id) {
        if (note.kind === 'no') return turnedDown();
        accepted();
      }
    },
    /** 좌석 화면으로 돌아왔거나 떠났다. 이미 뜬 카드는 그대로 세고 (화면만 가려진다), 미뤄 둔 카드는 돌아오면 띄운다. */
    setReady(next: boolean) {
      ready = next;
      show();
    },
    /** 함께 탄 사람이 바뀌었다: 떠났거나 자리를 옮긴 사람과의 요청을 거둔다. */
    sync() {
      // 수락했다는 말보다 옮겨 앉았다는 소식이 먼저 올 수 있다: 내 자리로 옮겨 왔으면 수락한 것이다
      if (sent && find(sent.id)?.seat === sent.mine) accepted();
      if (sent && (!find(sent.id) || find(sent.id)!.away || !still(sent.id, sent.yours, sent.mine))) {
        const { id } = sent;
        const gone = find(id);
        dropSent();
        if (gone) on.send(id, { kind: 'cancel' });
        on.notice('declined', gone?.name ?? '친구');
      }
      if (received && !still(received.id, received.yours, received.mine)) dropReceived();
    },
    stop() {
      dropSent();
      dropReceived();
    },
  };
}

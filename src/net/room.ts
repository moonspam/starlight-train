// 친구 객실 연결. 친구와 탈 때만 쓴다: main.ts가 이 파일을 dynamic import로 불러와서, 혼자 탈 때는 연결 라이브러리가 내려오지 않는다.
import { joinRoom } from 'trystero';
import type { Rider, Sky, Stroke } from '../types';
import { chatLimit, deliveryTracker, type Delivery } from './chat';
import { CHAT_MAX, clean } from './filter';
import { NAME_MAX, numbered, readRider, seated, SEATS, settle } from './riders';
import { packPreview, readPreview, type Preview } from './penPreview';
import { packPen, readPen, type Pen } from './stroke';
import { createSwap, readSwap, type SwapNote, type SwapNotice } from './swap';

// 공개 중계망에서 다른 앱과 겹치지 않게 하는 이름 (개인 정보가 아닌 임의의 값)
const APP = 'starlight-train-7q2m9x';

type RoomEvents = {
  /** 함께 탄 사람이 바뀌었다 (나 포함, 자리 순). */
  riders(list: Rider[], self: string): void;
  chat(from: Rider, text: string, mine: boolean, delivery?: Delivery): void;
  /** 친구의 창 그림: 빈 획은 그리기 시작, 아니면 다 그린 획. right는 오른쪽 큰 창인가. */
  pen(from: string, stroke: Stroke, right: boolean, width?: number): void;
  /** 자리 바꾸기: 받은 요청 카드를 띄우거나(이름) 거둔다(null). */
  card(from: string | null): void;
  /** 자리 바꾸기를 청한 사람에게 보이는 안내. */
  swapNotice(kind: SwapNotice, name: string): void;
  /** 내가 바꾸자고 청해 답을 기다리는 사람 (없으면 undefined). */
  asked(id: string | undefined): void;
  /** 연결 문제. 'room-full'이면 8자리가 모두 찼다. */
  error(kind: string): void;
};

/**
 * 방에 들어간다. code는 초대 주소의 방 번호 32자다. 앞 12자로 방을 찾고, 뒤 20자로 서로를 찾는 정보를 암호화한다.
 * 둘을 나누는 까닭: 중계망은 방 찾기용 번호의 해시를 본다. 같은 값을 암호로도 쓰면 그 해시를 맞혀서 암호까지 알아낼 수 있다.
 * 대화와 자리 정보는 브라우저끼리 직접 오간다. 방 정보는 어디에도 저장되지 않는다.
 * seat는 지금 앉아 있는 자리: 비어 있으면 그대로 앉고, 누가 앉아 있으면 먼저 탄 사람과 마주 보는 자리부터 찾는다.
 * who는 이름과 실루엣 모습 (Rider.look).
 */
export async function enterRoom(code: string, who: { name: string; look: number }, seat: number, on: RoomEvents) {
  const room = joinRoom({ appId: APP, password: code.slice(12), maxUsers: SEATS, maxReceiveBytes: 16_384 }, code.slice(0, 12));
  const self = (await room.getSelf()).userId;
  let mine: Omit<Rider, 'id'> = { name: clean(who.name, NAME_MAX) || '손님', look: who.look, seat: -1, since: 0, away: document.hidden };
  // 사람마다 자기 칸에만 쓸 수 있다. 남의 칸은 받을 때 모양을 확인한다 (바깥 입력)
  const state = room.makeUserState('rider', mine, { maxBytes: 320, validate: (next) => readRider('', next) !== undefined });
  const chat = room.makeAction<string>('chat');
  const receipts = room.makeAction<string>('chat-ack');
  const deliveries = deliveryTracker();
  const drawn = room.makeAction<Pen | Preview>('pen');
  const swapping = room.makeAction<SwapNote>('swap');
  let riders: Rider[] = [];
  let left = false;
  const incoming = new Map<string, ReturnType<typeof chatLimit>>();
  // 막 자리를 바꾼 상대: 상대가 옮겼다는 소식이 올 때까지 그 사람이 이미 내 옛자리(to)에 있는 것으로 본다.
  // 그러지 않으면 잠깐 한 자리에 둘이 겹쳐 보여, 자리 다툼 규칙이 한쪽을 다른 자리로 밀어낸다
  let trade: { id: string; from: number; to: number; since: number; back: Omit<Rider, 'id'> } | undefined;
  let seating = false; // 먼저 탄 사람들의 자리를 받은 뒤에 내 자리를 고른다 (남의 자리를 건드리지 않게)
  let unheard = true, entered = 0; // 같은 이름의 친구를 아직 못 보았다, 내가 자리를 고른 시각

  /** 내 상태를 모두에게 (빈 칸은 빼고, 같은 값이어도 새로 보낸다). */
  const share = () => !left && void state.set(JSON.parse(JSON.stringify(mine)) as typeof mine).catch(() => undefined);
  const swap = createSwap(self, {
    riders: () => riders,
    send: (to, note) => void swapping.send(note, { target: to }).catch(() => undefined),
    swap(id, seat, since) {
      trade = { id, from: seat, to: mine.seat, since: mine.since, back: mine };
      // 그 자리에 앉아 있던 시간을 이어받는다 → 바꾸는 사이에 끼어든 사람이 이기지 못한다. 1ms 늦추면 상대가 아직 거기 있을 때는 상대가 이긴다
      mine = { ...mine, seat, since: since + 1 };
      share();
      sync();
      setTimeout(() => { // 상대가 끝내 옮기지 않았다 (연결이 끊겼거나 그사이 거두었다): 내 자리로 돌아온다
        if (trade?.id !== id) return;
        const stayed = trade.back;
        trade = undefined;
        mine = { ...mine, seat: stayed.seat, since: stayed.since };
        share();
        sync();
      }, 6000);
    },
    card: (from) => on.card(from?.name ?? null),
    notice: on.swapNotice,
    asked: on.asked,
  });

  function sync() {
    if (left) return;
    const present = room.getUsers();
    const others = Object.entries(state.getAll() as Record<string, unknown>)
      .filter(([id]) => id !== self && id in present)
      .flatMap(([id, value]) => readRider(id, value) ?? [])
      .map((rider) => {
        if (trade?.id !== rider.id) return rider;
        if (rider.seat === trade.from) return { ...rider, seat: trade.to, since: trade.since };
        trade = undefined; // 옮겼다는 소식이 왔다
        return rider;
      });
    const me = (): Rider => ({ id: self, ...mine });
    riders = numbered([...others, me()]);
    const before = mine;
    swap.sync();
    if (mine !== before) return; // 자리를 바꾸며 다시 맞췄다
    if (seating) {
      const seat = settle([...others, me()], self);
      // 연결이 늦어 먼저 탄 사람을 못 보고 번호를 정했으면, 처음 그 사람을 보았을 때 그 뒤로 다시 정한다
      const same = others.filter((rider) => rider.no && rider.name === mine.name);
      if (unheard && same.length) {
        unheard = false;
        if (same.some((rider) => rider.since < entered)) mine = { ...mine, no: undefined };
      }
      // 같은 이름 가운데 몇 번째인가: 이미 번호를 정한 사람들 다음이다 (아직 못 정한 사람은 나를 보고 정한다)
      const no = numbered([...others.filter((rider) => rider.no), me()]).at(-1)!.no;
      if (seat !== mine.seat || no !== mine.no) {
        mine = { ...mine, seat, no, since: seat === mine.seat ? mine.since : Date.now() };
        share();
      }
    }
    riders = numbered([...others, me()]).sort((a, b) => a.seat - b.seat || (a.id < b.id ? -1 : 1));
    for (const id of incoming.keys()) if (!riders.some(r => r.id === id)) incoming.delete(id);
    on.riders(riders, self);
  }

  state.onChange(sync);
  room.onUserJoin(() => {
    sync();
    // 막 연결된 친구에게는 그 직후에 보낸 내 자리가 가지 않을 때가 있다 (라이브러리가 15초 주기로 다시 맞출 때까지
    // 친구 화면에 이름만 뜨고 자리가 비어 실루엣이 안 보였다). 잠시 뒤에 지금 상태를 다시 보낸다
    for (const ms of [1000, 4000]) setTimeout(share, ms);
  });
  room.onUserLeave(sync);
  room.onError((error) => on.error(error.code));
  chat.onReceive(({ byteLength }) => byteLength <= 4096); // CHAT_MAX자가 가장 클 때도 들어온다 (filter.test.ts)
  receipts.onReceive(({ byteLength }) => byteLength <= 64);
  receipts.onMessage((id, { userId }) => {
    if (typeof id === 'string') deliveries.confirm(id, userId);
  });
  chat.onMessage((text, { userId, peerId, metadata }) => {
    const from = riders.find((rider) => rider.id === userId);
    if (left || !from || userId === self) return;
    const allow = incoming.get(userId) ?? chatLimit();
    incoming.set(userId, allow);
    if (!allow()) return;
    const line = typeof text === 'string' ? clean(text, CHAT_MAX) : '';
    if (!line) return;
    on.chat(from, line, false);
    if (typeof metadata === 'string' && /^[a-f0-9-]{36}$/.test(metadata)) {
      void receipts.send(metadata, { target: peerId }).catch(() => undefined);
    }
  });
  swapping.onReceive(({ byteLength }) => byteLength <= 256);
  swapping.onMessage((value, { userId }) => {
    const note = readSwap(value);
    if (note) swap.receive(userId, note);
  });
  const awayChanged = () => {
    mine = { ...mine, away: document.hidden };
    share();
    sync();
  };
  document.addEventListener('visibilitychange', awayChanged);
  drawn.onReceive(({ byteLength }) => byteLength <= 8192);
  drawn.onMessage((value, { userId }) => {
    if (left || !riders.some(r => r.id === userId)) return;
    const preview = readPreview(value);
    if (preview) return on.pen(userId, preview.stroke, preview.right, preview.width);
    const pen = readPen(value);
    if (pen) on.pen(userId, pen.stroke, pen.right);
  });
  sync();
  setTimeout(() => {
    if (left) return;
    seating = true;
    entered = Date.now();
    // 지금 자리가 비어 있을 때만 그 자리를 고른다. 자리 다툼은 각자 기기의 시계로 가리므로,
    // 누가 앉아 있는 자리를 새 손님이 넘보면 시계가 느린 쪽이 먼저 탄 사람을 밀어낼 수 있다
    const free = !seated(riders.filter((rider) => rider.id !== self)).has(seat);
    mine = { ...mine, seat: free ? seat : -1, since: Date.now() };
    share();
    sync();
  }, 1500);

  return {
    async say(text: string) {
      const line = clean(text, CHAT_MAX);
      const me = riders.find((rider) => rider.id === self);
      // 연결이 닫힌 직후에는 명단 갱신보다 먼저 send가 성공으로 끝날 수 있다.
      if (left || !line || !me || riders.length < 2 || navigator.onLine === false) {
        throw new Error('No chat recipient');
      }
      const reachable = Object.values(room.getPeers()).some(peer =>
        peer.userId !== self && riders.some(r => r.id === peer.userId) &&
        (!peer.direct || peer.connection?.connectionState === 'connected'));
      if (!reachable) throw new Error('Chat disconnected');
      const id = crypto.randomUUID();
      const target = riders.filter(r => r.id !== self).map(r => r.id);
      const delivery = deliveries.begin(id, target);
      try {
        await chat.send(line, { metadata: id, target });
      } catch (error) {
        deliveries.remove(id);
        throw error;
      }
      if (!left) on.chat(me, line, true, delivery);
    },
    /** 빈자리로 옮겨 앉는다. 누가 앉아 있으면 아무 일도 없다. */
    sit(seat: number) {
      if (!Number.isInteger(seat) || seat < 0 || seat >= SEATS || seated(riders).has(seat)) return;
      mine = { ...mine, seat, since: Date.now() };
      share();
      sync();
    },
    /** 이 자리의 친구에게 자리를 바꾸자고 청한다 (이미 청했으면 거둔다). */
    ask(seat: number) {
      const friend = seated(riders).get(seat);
      if (friend && friend.id !== self) swap.ask(friend.id);
    },
    answer: swap.answer,
    /** 좌석 화면을 보고 있는가. 아니면 받은 요청 카드를 미룬다. */
    setReady: swap.setReady,
    /** 내 동네의 하늘을 친구에게 알린다 (위치를 허용했을 때만. 위치는 보내지 않는다). */
    setSky(sky: Sky | undefined) {
      mine = { ...mine, sky };
      share();
      sync();
    },
    /** 내 창 그림을 친구에게: 빈 획은 그리기 시작, 아니면 다 그린 획. */
    pen(stroke: Stroke, right: boolean, width?: number) {
      void drawn.send(width === undefined ? packPen(stroke, right) : packPreview(stroke, right, width)).catch(() => undefined);
    },
    leave() {
      left = true;
      deliveries.clear();
      document.removeEventListener('visibilitychange', awayChanged);
      swap.stop();
      return room.leave();
    },
  };
}

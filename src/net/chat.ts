// 한 사람이 짧게 여러 번 나눠 쓰는 것은 허용하되, 연속 전송은 제한한다.
export function chatLimit() {
  const times: number[] = [];
  return (now = performance.now()) => {
    while (times.length && now - times[0] >= 5000) times.shift();
    if (times.length >= 5) return false;
    times.push(now);
    return true;
  };
}

// 한 사용자가 여러 탭으로 접속해도 한 번만 센다. 전송 중 도착한 응답도 보존한다.
export interface Delivery {
  total: number;
  received: number;
  expired: boolean;
  changed?: () => void;
}

export function deliveryTracker() {
  const pending = new Map<string, { waiting: Set<string>; delivery: Delivery; timer: ReturnType<typeof setTimeout> }>();
  function remove(id: string) {
    const entry = pending.get(id);
    if (!entry) return;
    clearTimeout(entry.timer);
    pending.delete(id);
  }
  return {
    begin(id: string, users: string[]) {
      const waiting = new Set(users);
      const delivery: Delivery = { total: waiting.size, received: 0, expired: false };
      const timer = setTimeout(() => {
        remove(id);
        delivery.expired = true;
        delivery.changed?.();
      }, 15_000);
      pending.set(id, { waiting, delivery, timer });
      return delivery;
    },
    confirm(id: string, user: string) {
      const entry = pending.get(id);
      if (!entry?.waiting.delete(user)) return;
      entry.delivery.received++;
      if (!entry.waiting.size) remove(id);
      entry.delivery.changed?.();
    },
    remove,
    clear() { for (const id of pending.keys()) remove(id); },
  };
}

// 에나와 이야기하기: 비밀 주소(#ena=열쇠)로 혼자 탔을 때만, AI 승객 에나가 맞은편에 앉는다.
// 말은 Cloudflare Worker(worker/ena.ts)를 거쳐 Gemini로 간다. 한 번에 한 번만 묻고, 기다리는 사이에 온 말은 답이 오면 이어서 묻는다.
import { clean } from './filter';

/** 배포한 Worker 주소. 비어 있으면 에나는 타지 않는다. */
export const ENA_URL = '';
export const ENA_NAME = '에나';
const LINES = 16, TEXT = 200; // worker/ena.ts가 받는 상한과 같다

/** 주소의 # 뒤에서 에나의 열쇠를 꺼낸다. Worker 주소가 없거나 모양이 틀리면 undefined. */
export function enaKey(hash: string): string | undefined {
  const key = new URLSearchParams(hash.slice(1)).get('ena') ?? '';
  return ENA_URL && /^[A-Za-z0-9_-]{16,64}$/.test(key) ? key : undefined;
}

export function createEna(key: string, scene: () => string, on: { reply(text: string): void; error(kind: 'busy' | 'off'): void }) {
  const lines: { who: string; text: string }[] = [];
  let busy = false, pending = false;

  async function ask() {
    if (busy) { pending = true; return; }
    busy = true;
    try {
      const res = await fetch(ENA_URL, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ key, scene: scene(), lines: lines.slice(-LINES) }),
      });
      const data = await res.json().catch(() => ({})) as { text?: unknown };
      const text = typeof data.text === 'string' ? clean(data.text, TEXT) : '';
      if (res.ok && text) {
        lines.push({ who: ENA_NAME, text });
        on.reply(text);
      } else on.error(res.status === 429 ? 'busy' : 'off');
    } catch {
      on.error('off');
    } finally {
      busy = false;
      if (pending) { pending = false; void ask(); }
    }
  }

  return {
    /** 내가 한 말. 에나가 답한다. */
    say(who: string, text: string) {
      lines.push({ who: who.slice(0, 24), text: text.slice(0, TEXT) });
      lines.splice(0, Math.max(0, lines.length - LINES));
      void ask();
    },
    /** 탑승했을 때 먼저 인사한다. */
    greet: () => void ask(),
  };
}

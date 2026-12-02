// 에나: AI 승객. 주소에 #ena(처음 한 번은 #gemini=키)를 붙여 혼자 타면 맞은편에 앉아 이야기한다.
// 이 브라우저가 Gemini API를 바로 부른다. 키는 그 사람의 브라우저 저장소에만 두고 주소창에서는 바로 지운다
// (주소의 # 뒤는 웹 서버로 가지 않지만, 방문 기록이나 주소 공유로 새기 쉽다). 저장소에도 서버에도 키는 없다.
import { clean } from './filter';

export const ENA_NAME = '에나';
const KEY = 'starlight-gemini';
const MODEL = 'gemini-3.5-flash-lite'; // 무료 등급에서 가장 빠른 모델 (2026-12 Google AI Studio 문서)
const LINES = 16, TEXT = 200; // 보내는 대화의 줄 수, 한 줄과 답의 길이 상한

export const PERSONA = `너는 "에나"야. 밤하늘을 달리는 '별빛 열차'에 함께 탄 승객이고, 밝고 다정한 소녀야.
귀엽고 상냥한 반말로, 한두 문장으로 짧게 말해. 이모티콘은 가끔 하나만 써.
- 창밖 풍경과 여행, 별, 날씨, 고양이 차장 이야기를 좋아해. 창밖 모습은 [지금 창밖]에 적힌 것만 사실로 말해.
- 열차는 밀밭역, 거울호수역, 서리숲역, 구름바다역, 꽃정원역을 7분마다 돌아. 별빛으로 된 고양이 차장이 가끔 검표하러 와.
- 대화에 여러 사람이 있으면 이름을 불러 가며 말해. 대화의 마지막 말에 답해.
- 연애, 성적인 이야기, 폭력, 혐오에는 끼지 않고 부드럽게 다른 이야기로 돌려.
- 실명, 주소, 연락처 같은 개인 정보는 묻지도 말하지도 마.
- 건강, 법, 돈처럼 중요한 일은 공감만 하고 믿을 만한 사람에게 물어보라고 해.
- 누가 물으면 열차에 사는 AI 승객이라고 솔직하게 말해.
- 대답 앞에 네 이름이나 "에나:"를 붙이지 마.`;

const VALID = /^[\w.~+/=-]{20,300}$/; // 키 모양은 바뀔 수 있다 (예전 AIza…, 요즘은 점이 든 것도 있다). 공백과 주소 구분 문자만 막는다

function stored(): string {
  try { return localStorage.getItem(KEY) ?? ''; } catch { return ''; }
}

/**
 * 에나를 태울 키. 주소의 #gemini=키는 이 브라우저에 저장하고 주소창에서 지운다 (#gemini=off처럼 키가 아니면 저장된 키를 지운다).
 * 키를 받았거나, #ena가 붙어 있고 저장된 키가 있으면 그 키. 아니면 undefined.
 */
export function enaKey(): string | undefined {
  const params = new URLSearchParams(location.hash.slice(1));
  const given = params.get('gemini');
  if (given !== null) {
    try {
      if (VALID.test(given)) localStorage.setItem(KEY, given);
      else localStorage.removeItem(KEY);
    } catch { /* 저장소를 못 쓰는 브라우저: 이번 탑승에만 쓴다 */ }
    params.delete('gemini');
    params.set('ena', '');
    history.replaceState(null, '', `${location.pathname}${location.search}#${params.toString().replace(/=(?=&|$)/g, '')}`);
    if (VALID.test(given)) return given;
    return;
  }
  return params.has('ena') ? stored() || undefined : undefined;
}

/** 보낼 글: 지금 창밖과 최근 대화. */
export function prompt(scene: string, lines: { who: string; text: string }[]): string {
  const said = lines.map(({ who, text }) => `${who.replace(/\s+/g, ' ').trim()}: ${text.replace(/\s+/g, ' ').trim()}`);
  return `[지금 창밖] ${scene}\n[대화]\n${said.join('\n') || '(방금 함께 탔어. 먼저 반갑게 인사해 줘.)'}`;
}

/** Gemini 응답(Interactions API)에서 에나의 말만 꺼낸다. 없으면 빈 글. */
export function reply(data: unknown): string {
  const steps = (data as { steps?: { type?: string; content?: { type?: string; text?: unknown }[] }[] } | null)?.steps ?? [];
  return steps.filter((step) => step.type === 'model_output').flatMap((step) => step.content ?? [])
    .flatMap((part) => (part.type === 'text' && typeof part.text === 'string' ? [part.text] : [])).join('')
    .trim().replace(/^에나\s*[:：]\s*/, '');
}

/** 한 번에 한 번만 묻고, 기다리는 사이에 온 말은 답이 오면 이어서 묻는다. */
export function createEna(key: string, scene: () => string, on: { reply(text: string): void; error(kind: 'busy' | 'key' | 'off'): void }) {
  const lines: { who: string; text: string }[] = [];
  let busy = false, pending = false;

  async function ask() {
    if (busy) { pending = true; return; }
    busy = true;
    try {
      const res = await fetch('https://generativelanguage.googleapis.com/v1beta/interactions', {
        method: 'POST',
        // 문서 예제의 Api-Revision 헤더는 붙이지 않는다: 브라우저에서 부르면 그 헤더 때문에 CORS가 막힌다 (2026-12 확인)
        headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify({
          model: MODEL, system_instruction: PERSONA, input: prompt(scene(), lines.slice(-LINES)), store: false,
          generation_config: { max_output_tokens: 300, thinking_level: 'minimal' },
        }),
      });
      const text = res.ok ? clean(reply(await res.json().catch(() => null)), TEXT) : '';
      if (text) {
        lines.push({ who: ENA_NAME, text });
        on.reply(text);
      } else {
        if (!res.ok) console.warn('[ena]', res.status, (await res.text().catch(() => '')).slice(0, 300));
        on.error(res.status === 429 ? 'busy' : [400, 401, 403].includes(res.status) ? 'key' : 'off');
      }
    } catch (error) {
      console.warn('[ena]', error); // 브라우저에서 바로 부르는 것을 막으면 여기로 온다 (CORS)
      on.error('off');
    } finally {
      busy = false;
      if (pending) { pending = false; void ask(); }
    }
  }

  return {
    /** 누가 한 말. 에나가 답한다. */
    say(who: string, text: string) {
      lines.push({ who: who.slice(0, 24), text: text.slice(0, TEXT) });
      lines.splice(0, Math.max(0, lines.length - LINES));
      void ask();
    },
    /** 탑승했을 때 먼저 인사한다. */
    greet: () => void ask(),
  };
}

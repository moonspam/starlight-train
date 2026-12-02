// 에나: 별빛 열차의 AI 승객. 이 Cloudflare Worker가 Gemini API 키를 숨기고, 별빛 열차 사이트에서 온 짧은 대화만 Gemini로 넘긴다.
// 비밀 주소(#ena=열쇠)로 탄 사람만 쓴다: 열쇠가 맞지 않으면 거절한다.
//
// 배포 (worker 폴더에서):
//   npx wrangler login
//   npx wrangler secret put GEMINI_API_KEY   ← Google AI Studio에서 받은 키
//   npx wrangler secret put ENA_KEY          ← 비밀 주소에 넣을 열쇠 (영문·숫자 16~64자)
//   npx wrangler deploy                      ← 나온 주소를 src/net/ena.ts의 ENA_URL에 적는다

export interface Env { GEMINI_API_KEY: string; ENA_KEY: string }
export type Line = { who: string; text: string };

const MODEL = 'gemini-3.5-flash-lite'; // 무료 등급에서 가장 빠른 모델 (2026-12 Google AI Studio 문서)
const ORIGINS = ['https://moonspam.github.io', 'http://localhost:5173'];
const LINES = 16, TEXT = 200, WHO = 24, SCENE = 120; // 받는 대화의 줄 수와 길이 상한 (src/net/ena.ts와 같다)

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

/** 받은 몸을 확인하고 Gemini에 보낼 글로 만든다. 모양이 틀리면 undefined (바깥 입력이다). */
export function prompt(body: unknown): string | undefined {
  if (!body || typeof body !== 'object') return;
  const { lines, scene } = body as { lines?: unknown; scene?: unknown };
  if (!Array.isArray(lines) || lines.length > LINES || typeof scene !== 'string' || scene.length > SCENE) return;
  const said: string[] = [];
  for (const line of lines) {
    if (!line || typeof line !== 'object') return;
    const { who, text } = line as Partial<Line>;
    if (typeof who !== 'string' || typeof text !== 'string' || !who.trim() || !text.trim() || who.length > WHO || text.length > TEXT) return;
    said.push(`${who.replace(/\s+/g, ' ').trim()}: ${text.replace(/\s+/g, ' ').trim()}`);
  }
  return `[지금 창밖] ${scene.replace(/\s+/g, ' ')}\n[대화]\n${said.join('\n') || '(방금 함께 탔어. 먼저 반갑게 인사해 줘.)'}`;
}

/** Gemini 응답(Interactions API)에서 에나의 말만 꺼낸다. 없으면 빈 글. */
export function reply(data: unknown): string {
  const steps = (data as { steps?: { type?: string; content?: { type?: string; text?: unknown }[] }[] } | null)?.steps ?? [];
  return steps.filter((step) => step.type === 'model_output').flatMap((step) => step.content ?? [])
    .flatMap((part) => (part.type === 'text' && typeof part.text === 'string' ? [part.text] : [])).join('')
    .trim().replace(/^에나\s*[:：]\s*/, '').slice(0, TEXT);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const origin = request.headers.get('Origin') ?? '';
    const allowed = ORIGINS.includes(origin);
    const headers = { 'Access-Control-Allow-Origin': allowed ? origin : ORIGINS[0], 'Access-Control-Allow-Methods': 'POST', 'Access-Control-Allow-Headers': 'content-type', Vary: 'Origin' };
    const answer = (status: number, body: object) => new Response(JSON.stringify(body), { status, headers: { ...headers, 'content-type': 'application/json' } });
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
    if (request.method !== 'POST' || !allowed) return answer(403, { error: 'forbidden' });
    const body = await request.json().catch(() => undefined) as { key?: unknown } | undefined;
    if (!env.ENA_KEY || body?.key !== env.ENA_KEY) return answer(403, { error: 'forbidden' });
    const input = prompt(body);
    if (!input) return answer(400, { error: 'bad-request' });
    const res = await fetch('https://generativelanguage.googleapis.com/v1beta/interactions', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY, 'Api-Revision': '2026-05-20' },
      body: JSON.stringify({ model: MODEL, system_instruction: PERSONA, input, store: false, generation_config: { max_output_tokens: 300, thinking_level: 'minimal' } }),
    });
    if (res.status === 429) return answer(429, { error: 'busy' }); // 무료 한도를 다 썼다
    if (!res.ok) {
      console.log('gemini', res.status, (await res.text()).slice(0, 500)); // wrangler tail로 본다
      return answer(502, { error: 'upstream' });
    }
    const text = reply(await res.json());
    return text ? answer(200, { text }) : answer(502, { error: 'empty' });
  },
};

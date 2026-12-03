// 승차권의 이름 칸에 미리 채워 두는 감성 단어 (2026-12-02 Moonspam)
export const NAMES = ['별빛', '달빛', '윤슬', '여운', '노을', '새벽', '여명', '물결', '잔물결', '산들', '솔바람', '이슬', '서리', '눈꽃', '흰구름',
  '달무리', '별무리', '물안개', '은하', '반딧불', '잔향', '온기', '초승달', '은빛', '꽃잎', '풀잎', '여울', '달그림자', '별가루', '바람결'];

/** 추천할 감성 단어 하나. except에 있는 말은 빼고 고른다. */
export function suggest(random = Math.random(), ...except: string[]): string {
  const rest = NAMES.filter((name) => !except.includes(name));
  return rest[Math.floor(random * rest.length)];
}

// 대화창 친구 이름 색: 어두운 유리 위에서 읽히고, 서로·나(하늘색)·에나(금색, hud.css)와 헷갈리지 않는 밝은 색 일곱 (객실은 8자리)
export const FRIEND_COLORS = ['#ff9f8f', '#86dcc0', '#c9a8ff', '#bde28a', '#ff9fcf', '#f0e07a', '#9fb2ff'];

/** 친구 이름 색: id로 골라 다른 화면에서도 대개 같고, 이미 다른 친구가 쓰는 색이면 다음 빈 색. 일곱이 다 차면 겹친다. */
export function friendColor(id: string, taken: Iterable<string>): string {
  const used = new Set(taken);
  let hash = 0;
  for (const char of id) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  const order = FRIEND_COLORS.map((_, i) => FRIEND_COLORS[(hash + i) % FRIEND_COLORS.length]);
  return order.find((color) => !used.has(color)) ?? order[0];
}

/** 이름 칸에 채울 이름: 직접 써서 저장한 이름이 있으면 그것, 없으면 새로 추천하는 감성 단어. old는 추천 이름까지 저장하던 때의 값이다. */
export function firstName(typed: string | null, old: string | null = null, random = Math.random()): { name: string; suggested: boolean } {
  const saved = typed?.trim() || (NAMES.includes(old?.trim() ?? '') ? '' : old?.trim());
  return saved ? { name: saved, suggested: false } : { name: suggest(random), suggested: true };
}

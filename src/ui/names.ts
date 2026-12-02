// 승차권의 이름 칸에 미리 채워 두는 감성 단어 (2026-12-02 Moonspam)
export const NAMES = ['별빛', '달빛', '윤슬', '여운', '노을', '새벽', '여명', '물결', '잔물결', '산들', '솔바람', '이슬', '서리', '눈꽃', '흰구름',
  '달무리', '별무리', '물안개', '은하', '반딧불', '잔향', '온기', '초승달', '은빛', '꽃잎', '풀잎', '여울', '달그림자', '별가루', '바람결'];

/** 추천할 감성 단어 하나. except에 있는 말은 빼고 고른다. */
export function suggest(random = Math.random(), ...except: string[]): string {
  const rest = NAMES.filter((name) => !except.includes(name));
  return rest[Math.floor(random * rest.length)];
}

/** 이름 칸에 채울 이름: 직접 써서 저장한 이름이 있으면 그것, 없으면 새로 추천하는 감성 단어. old는 추천 이름까지 저장하던 때의 값이다. */
export function firstName(typed: string | null, old: string | null = null, random = Math.random()): { name: string; suggested: boolean } {
  const saved = typed?.trim() || (NAMES.includes(old?.trim() ?? '') ? '' : old?.trim());
  return saved ? { name: saved, suggested: false } : { name: suggest(random), suggested: true };
}

/**
 * 욕설·음란한 말 가리기. 대화와 이름에 쓰고, 보낼 때와 받을 때 모두 거친다.
 * 작은 목록으로 가리는 방식이다. 멀쩡한 말이 걸리는 것보다 놓치는 쪽을 택해 목록을 좁게 잡았다.
 * 낱말 속에 숫자·기호를 끼워 넣은 변형(씨1발, 씨.발)과 한 글자씩 띄어 쓴 변형(시 발, 병 신 아)은 잡는다.
 * 그 밖의 띄어쓰기는 넘지 않는다 ("다시 발표", "아저씨 발 조심"이 걸리지 않게).
 * 일부러 넣지 않은 말: 멀쩡한 문장에 흔한 것 (보지 못했다, 자지 않고, 꺼져 가는 불빛, 새끼 고양이).
 */
const STAR = '✦';

/** 대화 한 마디의 글자 수. 받는 쪽 크기 한도(room.ts, 4096바이트) 안에 들어온다: 한글은 글자당 3바이트, 이모지는 4바이트. */
export const CHAT_MAX = 500;

// 어느 자리에 있든 가린다
const ANYWHERE = new RegExp([
  '씨[이ㅣ]*[발빨팔벌불]', '씨[이ㅣ]*바', 'ㅆㅣ*ㅂ', 'ㅅㅂ', '[씌싀][발빨]', '쓰[발벌]', '[씨시]부[랄럴]',
  '[좆좃졷]', '좇[같까]', 'ㅈ같', '[지쥐]랄(?!탄)', '지럴', 'ㅈㄹ', '[병븅빙]신(?!년[에생은의])', 'ㅂㅅ', 'ㅄ',
  '개새[끼기]', '개색[기끼]', '개세[끼기]', '개쉐[이끼]', '개쉑', 'ㄱㅅㄲ', '개같은',
  '새끼야', '색히', '새꺄', '샛기', 'ㅅㄲ', '씹(?:새|할|년|놈|창|쌔)', '호로(?:새끼|자식|놈)', '후레(?:자식|새끼|아들)',
  '썅', '쌍[년놈]', '느금', '니애미', '니앰', '미친[놈년넘새]', '미[틴췬칀]', 'ㅁㅊ', '창녀', '화냥', '걸레년', '엿먹',
  '염병', '또라이', '입닥쳐', 'ㄲㅈ', '죽여버', '강간', '[뻐빠]큐', '뻑큐',
  '섹스', '쎅스', '섹쓰', '야동', '포르노', '따먹', '딸딸이', '사까시', '젖탱', '빨통',
  'f+u+c+k', 'fx+c?k', 'shit', 'bitch', 'asshole', 'cunt', 'pussy', 'nigg(?:a|er)', 'faggot', 'porn',
  'tlqkf', 'qudtls', 'wlfkf', // 한글 자판으로 친 욕을 영문 자판 그대로 둔 것
].join('|'), 'g');

// 낱말 첫머리에서만 가린다: 다른 말 속에 우연히 들어가는 것들 (다시발생, 시발점, 시바견, 졸라맨)
const AT_START = new RegExp(`^(?:${[
  '(?:개|아|야|에이|에라이|이런|저런)?시[이ㅣ]*[발빨벌팔](?!점|역|택시|자동차)',
  '(?:개|아|야)?시바(?!견|이누|타)',
  '존나', '존내', '조낸', '졸라(?!맨)', 'ㅈㄴ', '니미',
  '닥쳐(?:라|요|줘|봐)?$', '[이저그]새끼', '등신(?!대|불)', 'sht$', 'fck$', 'ㅗ+$', // 닥쳐: 낱말 전체일 때만 (닥쳐서야, 닥쳐올은 다른 말)
].join('|')})`);

const LETTER = /[a-z가-힣ㄱ-ㅎㅏ-ㅣ]/;

/** 글자가 하나뿐인 토막인가 ("시", "발."). 이런 토막이 빈칸을 두고 이어지면 한 글자씩 띄어 쓴 말이다 */
const lone = (word: string) => !/\d/.test(word) && [...word].filter((c) => LETTER.test(c.toLowerCase())).length === 1; // "9시 발 열차"의 9시는 토막이 아니다

export function mask(text: string): string {
  // 빈칸으로 나누되, 한 글자짜리 토막이 이어지면("시 발", "병 신 아", "f u c k") 빈칸째 한 낱말로 붙여서 본다
  const words: string[] = [];
  let run = false; // 바로 앞 낱말이 한 글자짜리 토막(들)인가
  text.split(/(\s+)/).forEach((part, i, parts) => {
    const single = i % 2 === 0 && lone(part);
    if (single && run) words[words.length - 1] += parts[i - 1] + part;
    else if (i % 2 === 0) words.push(...(i ? [parts[i - 1]] : []), part);
    if (i % 2 === 0) run = single;
  });
  return words.map((word) => {
    // 글자만 남긴 뼈대로 찾는다. at[b] = 뼈대의 b번째 글자가 원문에서 있던 자리
    let bones = '';
    const at: number[] = [];
    for (let i = 0; i < word.length; i++) {
      const c = word[i].toLowerCase();
      if (LETTER.test(c)) { bones += c; at.push(i); }
    }
    const hit = new Array<boolean>(bones.length).fill(false);
    for (const m of [...bones.matchAll(ANYWHERE), bones.match(AT_START)]) {
      if (m) hit.fill(true, m.index, m.index! + m[0].length);
    }
    if (!hit.includes(true)) return word;
    let out = '';
    for (let i = 0, b = 0; i < word.length; i++) {
      if (at[b] === i) out += hit[b++] ? STAR : word[i];
      else if (!(b > 0 && hit[b - 1] && hit[b])) out += word[i]; // 가린 글자 사이에 끼워 넣은 기호는 버린다
    }
    return out;
  }).join('');
}

/** 글자 수를 세는 기준: 줄바꿈과 이어진 빈칸은 빈칸 하나로, 앞뒤 빈칸은 뺀 글자 목록 (이모지도 한 글자). */
export const letters = (text: string) => [...text.replace(/\s+/g, ' ').trim()];

/** 바깥에서 온 글(대화, 이름)을 화면에 쓸 수 있게: 줄바꿈 없이, 길이를 자르고, 가린다. */
export function clean(text: string, max: number): string {
  return mask(letters(text).slice(0, max).join(''));
}

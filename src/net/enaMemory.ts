// Only an explicit passenger command can change this browser's memories.
const key = (name: string) => 'starlight-ena-memories:' + name.trim().normalize('NFC');
const save = /(?:기억(?:해|해\s*둬|해\s*놔|해\s*둬\s*줘)|저장해|메모해|잊지\s*마)(?:\s*(?:줘|줘요|주세요|줄래|줄래요))?$/;
const forget = /(?:잊어|지워|삭제해)(?:\s*(?:줘|줘요|주세요|줄래|줄래요))?$/;
const pointer = /^(?:이거|그거|그건|이건|그걸|이걸|방금\s*한\s*말|그\s*얘기|그\s*이야기)?$/;
const list = /^(?:(?:뭘|뭐를?|무엇을?)\s*기억(?:하고\s*있어|해)|(?:내\s*)?(?:저장한\s*)?기억\s*(?:목록|리스트)(?:을|를)?(?:\s*(?:좀\s*)?보여\s*(?:줘|주세요|줄래))?|저장한\s*(?:기억|내용)(?:을)?\s*보여\s*줘)(?:요)?$/;

export function memories(name: string): string[] {
  const items: unknown = JSON.parse(localStorage.getItem(key(name)) || '[]');
  if (!Array.isArray(items) || !items.every(i => typeof i === 'string')) throw Error('Invalid memory list');
  return items;
}

export function memoryCommand(name: string, message: string, previous: string) {
  const text = message.trim().replace(/[.!?~。]+$/, '').trim();
  const listing = list.test(text);
  const removal = forget.exec(text);
  const saving = save.exec(text);
  if (!listing && !removal && !saving) return;
  if (!listing && /[?？]$/.test(message.trim()) && !/줄래(?:요)?$/.test(text)) return;
  if (/["'“”‘’「」]|(?:라고|라는\s*말|말고|대신|하지\s*말|하지\s*마|안\s*$)/.test(text.slice(0, (removal || saving)?.index))) return;
  try {
    const items = memories(name);
    if (listing && items.length && !/목록|리스트|보여/.test(text)) {
      return { reply: items.map(item => `“${item}”`).join(', ') + ' — 이렇게 기억해 달라고 했어.' };
    }
    if (listing) return { reply: items.length ? items.map((v,i) => `${i+1}. ${v}`).join('\n') : '아직 저장한 기억이 없어.' };
    const command = (removal || saving)!;
    let target = text.slice(0, command.index).replace(/(?:다음에도|앞으로도|꼭|좀)\s*$/, '').trim().replace(/[,.!~]+$/, '').trim();
    if (removal) {
      const all = /^(?:(?:저장한\s*)?기억(?:을)?\s*)?(?:모두|전부|다)$/.test(target);
      const index = /^(\d+)번$/.exec(target);
      target = target.replace(/\s*(?:얘기|이야기|관련 기억)(?:는|은|를|을)?$/, '').trim();
      const matches = items.filter((item,i) => all || (index ? i+1 === Number(index[1]) : pointer.test(target) ? items.length === 1 : item.includes(target)));
      if (!all && matches.length !== 1) return { reply: '어느 기억일까? “기억 목록”으로 보고 “2번 지워줘”처럼 말해 줘.' };
      localStorage.setItem(key(name), JSON.stringify(items.filter(item => !matches.includes(item))));
      return { reply: all ? '저장된 기억을 모두 비웠어.' : '그 기억을 지웠어.', forgotten: true };
    }
    if (pointer.test(target)) target = previous;
    if (!target) return { reply: '어떤 말을 기억할까? 그 문장 뒤에 “기억해 줘”를 붙여 줘.' };
    if (!items.includes(target)) localStorage.setItem(key(name), JSON.stringify([...items,target]));
    return { reply: '응, 다음에 만나도 기억할게.' };
  } catch {
    return { reply: '지금은 이 브라우저의 기억 보관함을 쓸 수 없어.' };
  }
}

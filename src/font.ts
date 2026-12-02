/** 화면 글자·사진 도장·역 간판이 함께 쓰는 서체. */
export const FONT = '"Pretendard Variable", Pretendard, system-ui, sans-serif';

// shortcut: 서체를 jsDelivr에서 받는다 (외부 서버 의존), 자체 호스팅이 필요해지면 npm pretendard 패키지로 옮긴다
const SHEET = 'https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/pretendardvariable-dynamic-subset.min.css';
let sheet: Promise<unknown> | undefined;

/** 서체 목록을 화면을 막지 않고 받는다. 여러 번 불러도 한 번만 받고, 실패해도 시스템 서체로 계속 간다. */
export const loadFont = () => sheet ??= new Promise((done) => {
  document.head.append(Object.assign(document.createElement('link'), { rel: 'stylesheet', href: SHEET, onload: done, onerror: done }));
});

/** 캔버스는 이미 받아 둔 서체로만 그린다 → 그릴 글자를 먼저 받는다. 서체 서버가 느리거나 막혀도 2초 뒤에는 시스템 서체로 그린다. */
export const fontReady = (text: string) => Promise.race([
  loadFont().then(() => document.fonts.load(`16px ${FONT}`, text)).catch(() => undefined),
  new Promise((done) => setTimeout(done, 2000)),
]);

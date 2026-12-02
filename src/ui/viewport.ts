// 실제로 보이는 영역에 장면과 화면 요소를 맞춘다. 휴대폰 키보드가 열리면 브라우저마다 다른 일이 일어난다:
// - 보이는 영역(visualViewport)만 줄고, 입력창이 보이게 위로 밀린다 (아이폰, 안드로이드 크롬)
// - 화면 전체(레이아웃)가 줄어든다 (앱 안의 브라우저 일부)
// - 화면 전체가 줄면서, 늘 visualViewport를 레이아웃보다 조금 적게 알려 준다 (안드로이드 카카오톡: 키보드와 무관하게 41px).
//   그만큼 밀릴 수 있어, 아래쪽 입력창에 초점이 가면 화면이 밀려 위가 잘리고 아래에 레이아웃 바깥(바탕색)이 드러났다.
//   레이아웃 바깥에는 무엇을 놓아도 그려지지 않는다 → 밀린 것을 따라가지 말고, 밀리지 않게 하고 밀렸으면 되돌린다

export interface ViewState {
  full: number;      // 키보드가 없을 때의 레이아웃 높이
  layout: number;    // 지금의 레이아웃 높이 (position: fixed가 차지하는 높이)
  gap: number;       // 키보드가 없을 때 레이아웃과 보이는 높이의 차이 (대개 0)
  height: number;    // visualViewport.height
  top: number;       // visualViewport.offsetTop
  scale: number;     // visualViewport.scale (손가락 확대)
  typing: boolean;   // 글(대화, 승차권의 이름)을 쓰는 중인가
  touch: boolean;    // 손가락으로 쓰는 기기인가 (마우스만 쓰는 화면에서 창을 줄인 것을 키보드로 보지 않게)
}

interface ViewFit {
  keyboard: boolean;
  top: number;       // HUD를 놓을 자리
  height?: number;   // HUD의 높이. 없으면 레이아웃 높이 그대로
  follow?: boolean;  // 장면도 HUD와 같은 자리에 놓는가. 아니면 레이아웃 전체를 채운다
  unpan?: boolean;   // 밀린 화면을 되돌려야 하는가
}

const SHRUNK = 120; // 레이아웃이 이만큼 줄면 키보드가 화면 전체를 줄인 것으로 본다 (도구막대가 들고 나는 것은 이보다 작다: 카카오톡 49px)
const COVERED = 50; // 보이는 영역이 이만큼 가려지면 키보드로 본다 (키보드 대신 뜨는 입력 보조 막대가 55px쯤이다)
const SMALL = 100;  // 이보다 적게 가려진 것은 키보드가 아니다 → 밀려 있으면 되돌려도 된다

export function fitView({ full, layout, gap, height, top, scale, typing, touch }: ViewState): ViewFit {
  const level = Math.abs(scale - 1) < 0.02; // 확대하면 밀리는 것이 당연하다
  const visible = Math.round(height * scale);
  const lacking = Math.max(0, layout - visible);
  // 높이는 다 돌아왔는데 밀린 값만 남은 것은 낡은 값이라 따르지 않는다
  const pushed = level ? Math.round(Math.max(0, Math.min(top, lacking))) : 0;
  const unpan = level && pushed > 0 && lacking <= SMALL;
  if (typing && touch) {
    if (full - layout > SHRUNK) {
      // 화면 전체가 줄었다. HUD는 보이는 영역 안에만 둔다 (걸치면 브라우저가 글자를 칠 때마다 민다). 장면은 레이아웃을 다 채운다
      // 키보드를 두 번 뺀 듯 터무니없이 적게 알려 주면 레이아웃을 믿는다
      if (lacking > gap + SMALL) return { keyboard: true, top: 0, unpan: level && pushed > 0 };
      return { keyboard: true, top: pushed, height: lacking > 0 ? visible : undefined, unpan };
    }
    if (lacking > gap + COVERED) return { keyboard: true, top: pushed, height: visible, follow: true };
  }
  return { keyboard: false, top: pushed, height: pushed > 0 ? visible : undefined, unpan };
}

const isField = (target: unknown) => target instanceof HTMLInputElement && target.type === 'text';

/** 글을 쓰는 동안(대화, 승차권의 이름)과 그 뒤에 화면을 맞춘다. 돌려주는 함수는 다른 까닭으로 화면이 바뀌었을 때 부른다. */
export function followView() {
  const view = window.visualViewport;
  const page = document.documentElement;
  const touch = matchMedia('(any-pointer: coarse)');
  // 우리가 옮긴 요소로는 레이아웃 높이를 잴 수 없다 → 늘 화면 전체인 빈 요소로 잰다
  const probe = document.createElement('div');
  probe.style.cssText = 'position:fixed;inset:0;visibility:hidden;pointer-events:none';
  // 맨 위에 붙은 요소. 이것을 보이게 하라고 시키면 밀린 화면이 되돌아온다 (window.scrollTo로는 돌아오지 않는다)
  const anchor = document.createElement('div');
  anchor.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px;visibility:hidden;pointer-events:none';
  document.body.append(probe, anchor);
  let width = 0, full = 0, gap = 0;
  let last = '';

  function fit(why = '') {
    if (!view) return;
    const typing = isField(document.activeElement);
    const layout = probe.clientHeight;
    if (probe.clientWidth !== width) { // 돌렸다
      width = probe.clientWidth;
      full = layout;
    }
    // 글을 쓰지 않을 때의 높이가 기준이다. 쓰는 중이라도 더 커졌으면 (도구막대가 숨었다) 그쪽이 맞다
    if (!typing || layout > full) full = layout;
    const lacking = layout - Math.round(view.height * view.scale);
    if (!typing && Math.abs(view.scale - 1) < 0.02 && lacking >= 0 && lacking <= SMALL) gap = lacking;
    const measure = () => fitView({ full, layout, gap, height: view.height, top: view.offsetTop, scale: view.scale, typing, touch: touch.matches });
    let at = measure();
    if (at.unpan) {
      anchor.scrollIntoView({ block: 'start', inline: 'nearest' });
      at = measure(); // 되돌린 뒤의 값으로 놓는다 (밀린 자리에 놓았다 되돌리면 한 번 튄다)
    }
    const next = `${at.keyboard} ${at.top} ${at.height} ${at.follow}`;
    if (next !== last) {
      last = next;
      page.toggleAttribute('data-keyboard', at.keyboard);
      page.style.setProperty('--view-top', at.top ? `${at.top}px` : null);
      page.style.setProperty('--view-height', at.height === undefined ? null : `${at.height}px`);
      page.style.setProperty('--scene-top', at.follow ? `${at.top}px` : null);
      page.style.setProperty('--scene-height', at.follow ? `${at.height}px` : null);
    }
    // 키보드가 문서를 스크롤해 놓았으면 되돌린다 (움직일 내용이 없는 한 화면짜리라 스크롤은 늘 0이어야 한다)
    if (!typing && (window.scrollY || page.scrollTop || document.body.scrollTop)) {
      window.scrollTo(0, 0);
      page.scrollTop = document.body.scrollTop = 0;
    }
    report?.(why, { full, layout, at, typing });
  }
  // 앱 안의 브라우저는 이벤트를 빠뜨리거나, 이벤트 때 아직 옛 값을 준다 → 잠시 동안 몇 번 더 잰다
  let timers: ReturnType<typeof setTimeout>[] = [];
  function settle(why: string, delays = [0, 100, 300, 700, 1500]) {
    for (const timer of timers) clearTimeout(timer);
    timers = delays.map((ms) => setTimeout(() => fit(`${why}+${ms}`), ms));
  }
  const now = (why: string) => { fit(why); settle(why); };
  view?.addEventListener('resize', () => now('vv-resize'));
  view?.addEventListener('scroll', () => now('vv-scroll'));
  addEventListener('resize', () => now('resize'));
  let typingTimer: ReturnType<typeof setInterval> | undefined;
  document.addEventListener('focusin', (event) => {
    if (!isField(event.target)) return;
    settle('focus');
    clearInterval(typingTimer);
    typingTimer = setInterval(() => fit('typing'), 500); // 쓰는 동안에는 계속 본다 (초점을 둔 채 키보드만 닫기도 한다)
  });
  document.addEventListener('focusout', (event) => {
    if (!isField(event.target)) return;
    clearInterval(typingTimer);
    settle('blur', [300, 700, 1500]); // 바로 되돌리면 누르던 버튼이 손가락 밑에서 달아난다
  });

  // 진단: 주소에 &viewport를 붙이면 지금 값과 바뀐 기록을 화면에 보인다 (직접 열어 볼 수 없는 앱 안의 브라우저에서 화면을 찍어 보내게)
  let report: ((why: string, state: { full: number; layout: number; at: ReturnType<typeof fitView>; typing: boolean }) => void) | undefined;
  if (view && new URLSearchParams(location.search).has('viewport')) {
    const panel = document.createElement('pre');
    panel.style.cssText = 'position:fixed;left:4px;top:calc(var(--view-top, 0px) + 120px);z-index:9;margin:0;padding:6px;max-width:calc(100vw - 20px);overflow:hidden;background:#000c;color:#9f9;font:11px/1.35 monospace;pointer-events:none;white-space:pre-wrap';
    document.body.append(panel);
    const log: string[] = [];
    const start = performance.now();
    let seen = '';
    const box = (query: string) => {
      const r = document.querySelector(query)?.getBoundingClientRect();
      return r ? `${Math.round(r.top)}~${Math.round(r.bottom)}` : '-';
    };
    report = (why, { full, layout, at, typing }) => {
      const line = `in${innerHeight} out${outerHeight} lay${layout}/${full} gap${gap} vv${Math.round(view.height)}+${Math.round(view.offsetTop)} x${view.scale.toFixed(2)} pg${Math.round(view.pageTop)} sc${Math.round(scrollY)} cv${box('canvas')} hud${box('.train-hud')} in${box('.train-chat input')} ${typing ? 'T' : '-'}${at.keyboard ? 'K' : '-'} top${at.top} h${at.height ?? '-'}${at.unpan ? ' unpan' : ''}`;
      if (line !== seen) {
        seen = line;
        log.push(`${((performance.now() - start) / 1000).toFixed(1)} ${why} ${line}`);
        if (log.length > 9) log.splice(1, 1); // 맨 처음 값은 남긴다
      }
      panel.textContent = `${navigator.userAgent.replace(/^Mozilla\/5.0 /, '')}\n${log.join('\n')}`;
    };
  }
  now('start');
  return () => settle('mode');
}

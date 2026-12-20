// 설명서: 승차권 아래 '설명서'를 누르면 양피지 한 장에 타는 법을 펼친다. 내용은 README.md의 사용법과 같다 (고치면 둘 다 고친다).
import { patchNotes } from './patchNotes';

const SITE = 'https://moonspam.github.io/starlight-train/';

const PAGE = `
    <section>
      <h3>타는 법</h3>
      <ol>
        <li>승차권에서 이름(비워 두면 추천 이름)과 모습을 고르고 <b>탑승하기</b>를 누릅니다.</li>
        <li>위치를 물으면 허용해 주세요. 내 동네의 시간과 날씨로 달립니다. 허용하지 않으면 서울의 하늘로 달립니다.</li>
        <li>자리에 앉으면 화면을 끌어 둘러봅니다. 아래 버튼으로 시점을 바꿉니다.
          <ul>
            <li><b>창 그림</b>: 김 서린 창을 천천히 문지르면 넓게, 빠르게 그으면 가늘게 닦입니다. 같은 창에 있는 친구도 그리는 과정을 볼 수 있어요. 모두 손을 떼고 2초가 지나면 그림이 별자리로 떠오릅니다.</li>
            <li><b>밖에서 보기</b>: 창밖으로 나가 열차를 둘러봅니다. 끌어서 돌리고, 셔터로 사진을 찍습니다.</li>
            <li><b>테라스</b>: 뒷문으로 나가 맨 뒤 데크에 섭니다.</li>
            <li><b>멍 모드</b>: 화면을 눌러 자동 순환이나 창가·테라스·열차 밖 시점을 고릅니다. ‘풍경만’을 누르면 시계와 대화창이 숨겨지고, 다시 누르면 돌아옵니다.</li>
          </ul>
        </li>
        <li>창가 탁자의 회중시계를 누르면 다음 역까지 남은 시간이 보입니다. 천문도를 누르면 별자리가 빛나고, 도착 30초 전부터는 시계와 같은 역의 별자리가 떠오릅니다.</li>
        <li>왼쪽 위에서 소리를 끄거나, 환경음과 음악의 크기를 따로 맞춥니다.</li>
      </ol>
      <p>열차는 밀밭, 거울호수, 서리숲, 구름바다, 벚꽃정원을 7분마다 돌고, 별빛으로 된 고양이 차장이 가끔 검표하러 옵니다.</p>
    </section>

    <section>
      <h3>친구와 함께 타기</h3>
      <ol>
        <li>오른쪽 위 <b>친구 초대</b>를 누르고 <b>객실 열기</b>를 누르면 초대 주소가 복사됩니다 (휴대폰에서는 공유 창이 열립니다).</li>
        <li>그 주소를 친구에게 보내세요. 친구는 승차권에서 탑승하면 같은 객실에 앉습니다. 최대 8명까지 탑니다.</li>
        <li><b>자리</b>를 누르면 좌석표와 함께 탄 사람이 보입니다. 빈자리를 누르면 옮기고, 친구 자리를 누르면 자리를 바꾸자고 청합니다.</li>
        <li>아래 <b>대화</b>를 누르면 대화창이 열립니다. 보낸 말과 창 그림은 연결된 친구들에게 보입니다.</li>
        <li>말풍선 아래의 도착 인원은 메시지를 받은 기기에서 응답이 온 친구 수입니다. 미확인은 응답이 없었다는 뜻입니다. 연결이 끊긴 동안 오간 대화는 나중에 자동으로 전달되지 않습니다.</li>
        <li>주소가 너무 퍼졌으면 <b>자리 → 새 객실 열기</b>로 나만 새 객실로 옮깁니다.</li>
      </ol>
      <p class="train-guide-note">대화는 브라우저끼리 직접 오가고 어디에도 저장되지 않습니다. 같은 객실에 탄 사람끼리는 서로의 접속 주소(IP)를 알 수 있으니, 초대 주소는 친구에게만 보내 주세요. 직접 연결을 막는 네트워크에서는 친구와 이어지지 않을 수 있습니다.</p>
    </section>

    <section>
      <h3>AI 승객 에나와 이야기하기</h3>
      <p>혼자 탈 때 말벗이 필요하면, 내 Gemini API 키로 AI 승객 에나를 태울 수 있습니다.</p>
      <ol>
        <li><a href="https://aistudio.google.com/" target="_blank" rel="noopener noreferrer">Google AI Studio</a>에서 API 키를 만듭니다. 그 프로젝트가 <b>무료 등급</b>인지 확인하세요.</li>
        <li><a href="${SITE}#ena"><b>에나와 타기</b></a>로 들어와, 키를 묻는 창에 붙여 넣습니다.</li>
        <li>탑승하면 에나가 맞은편에 앉아 먼저 인사합니다. 다음부터는 같은 링크로 들어오면 됩니다.</li>
        <li>키를 지우려면 <a href="${SITE}#ena=bye"><b>에나와 작별하기</b></a>로 한 번 들어옵니다.</li>
      </ol>
      <p class="train-guide-note">키는 이 브라우저에만 남으니 <b>공용 PC에서는 넣지 마세요.</b> 에나에게 한 말은 Google Gemini로 보내지고, 무료 등급에서는 Google 직원이 읽을 수 있으니 개인 정보는 말하지 마세요. 에나는 혼자 탈 때만 탑니다.</p>
    </section>

`;

/** 승객 안내서와 패치 노트는 같은 양피지 창을 쓴다. */
export function createGuide(root: HTMLElement) {
  const dialog = document.createElement('dialog');
  dialog.className = 'train-guide';
  dialog.setAttribute('aria-labelledby', 'train-guide-title');
  dialog.onclick = (event) => { if (event.target === dialog) dialog.close(); }; // 바깥을 누르면 닫는다
  root.append(dialog);
  const show = (title: string, content: string) => {
    dialog.innerHTML = `
      <form method="dialog">
        <header>
          <p class="train-guide-kind">별빛 열차</p>
          <h2 id="train-guide-title" tabindex="-1" autofocus>${title}</h2>
        </header>
        ${content}
        <footer><button value="">닫기</button></footer>
      </form>`;
    dialog.showModal(); // 초점은 제목에 (안쪽 링크에 가면 그만큼 내려간 채로 열린다)
  };
  return { guide: () => show('승객 안내서', PAGE), patches: () => show('패치 노트', patchNotes) };
}

# 피클 합동 비서실 · 협업 데스크 🥒

여러 피클(Pickle)이 같은 책상에서 함께 일하는 **실시간 협업 웹페이지**입니다.
설치도, 회원가입도 필요 없어요. 주소만 열면 바로 쓸 수 있어요.

- **라이브 주소**: https://jinhwankwon08-dotcom.github.io/Pickle-desk/ (저장소 Settings → Pages → Deploy from a branch: `main` / `/ (root)` 를 켜면 열려요)
- **저장소**: https://github.com/jinhwankwon08-dotcom/Pickle-desk

## 주요 기능

| 기능 | 설명 |
| --- | --- |
| 🪑 **오늘의 협업 데스크** | 책상 위에 모인 피클들의 받침(ㅈ·ㅁ·ㄱ…) 캐릭터 아바타와 상태 말풍선 |
| 👤 **내 프로필** | 이름 · 받침 캐릭터(14종) · 색(8종) · 상태(작업 중/회의 중/휴식/대기) — 바꾸면 바로 반영 |
| 📋 **실시간 작업 보드 (Kanban)** | `대기` · `진행 중` · `완료` 3열. 작업 추가(제목·담당·태그·진행률·상태), 1클릭 이동, 진행률 수정, 삭제 |
| 🗒 **공용 메모 & 링크 패드** | 색을 고른 스티키 메모/URL 붙이기. 링크는 자동으로 클릭 가능하게 표시 |
| 💬 **실시간 협업 채팅** | 메시지 전송 + 작업 추가·이동·수정·삭제 알림이 자동으로 흐름 |
| 🔗 **초대 링크 복사** | `?room=방이름` 링크로 같은 방 공유 |
| 🤖 **AI 도우미 (Gemini / Claude)** | 내 API 키로 보드·메모·채팅을 읽히고 답변을 채팅에 올리거나 작업/메모로 저장 |

## 실시간 동기화 ("무료 실시간 DB")

별도 가입이나 서버 없이 동작해요.

1. **기본 — MQTT over WSS (무료 공개 브로커)**
   - `wss://broker.emqx.io:8084/mqtt` → `wss://broker.hivemq.com:8884/mqtt` → `wss://test.mosquitto.org:8081/mqtt` 순서로 자동 연결
   - 토픽: `pickle-desk/<방>/state` (retained, 보드·메모·채팅 기록) · `pickle-desk/<방>/chat` · `pickle-desk/<방>/presence`
   - 연결이 끊기면 자동 재연결, 모두 실패하면 **로컬 모드**(localStorage + BroadcastChannel로 같은 브라우저 탭끼리 공유)로 전환 후 20초마다 재시도
2. **선택 — Firebase Realtime Database**
   - `⚙ 설정`에서 Realtime Database 주소(`https://…firebaseio.com`)를 넣으면 REST + SSE로 그곳에 저장/동기화
   - 테스트용 규칙(read/write 허용) DB만 사용하세요

> ⚠️ 기본 모드는 공개 브로커를 쓰므로 **방 링크를 아는 사람은 내용을 볼 수 있어요.** 비밀번호·개인정보 같은 민감한 내용은 올리지 마세요.

## 🤖 AI 도우미 (Gemini / Claude)

- 헤더의 **🤖 AI 설정**에서 키를 입력해요. 키는 **이 브라우저의 localStorage에만** 저장되며 저장소(깃허브)에는 올라가지 않아요.
- **Gemini** — Google AI Studio 무료 키: https://aistudio.google.com/app/apikey
  - `POST https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=…`
- **Claude** — Anthropic API 키: https://console.anthropic.com/settings/keys
  - `POST https://api.anthropic.com/v1/messages` (`x-api-key`, `anthropic-version: 2023-06-01`, `anthropic-dangerous-direct-browser-access: true`)
- 채팅 영역의 **✨ AI에게 물어보기** 또는 **✨ 보드 요약**을 누르면 현재 보드·메모·최근 채팅을 함께 보내 답을 받아요.
  - 답변은 협업 채팅에 바로 올라가고(원하면 끌 수 있어요), **＋ 작업으로 추가** / **🗒 메모로 붙이기**도 가능해요.
  - 키가 없으면 무료 Gemini 키 발급 안내가 인라인으로 표시돼요.
- 모델 이름은 AI 설정에서 직접 바꿀 수 있어요(기본: `gemini-2.0-flash`, `claude-sonnet-4-5`).
- 응답에 실패하면(키 오류·한도 초과·네트워크) 모달 안에 친절한 안내가 표시돼요.

## 파일 구성

```
index.html      화면 구조
styles.css      따뜻한 협업 스튜디오 테마
app.js          실시간 동기화 · 칸반 · 메모 · 채팅 · AI 도우미
mqtt.min.js     MQTT.js 5.10.1 브라우저 번들 (로컬 포함)
```

## 로컬에서 열기

정적 페이지라 `index.html`을 브라우저로 열면 되지만, 정상 동작을 위해 간단한 정적 서버를 권장해요.

```bash
python3 -m http.server 8000
# http://localhost:8000/?room=main
```

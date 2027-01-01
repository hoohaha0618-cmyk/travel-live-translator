# 🌐 여행 실시간 통역 · Travel Live Translator (v4)

**0원(완전 무료) 실시간 여행 통역 웹앱(PWA)** — Rocket Office signature demo

라이브: https://hoohaha0618-cmyk.github.io/travel-live-translator/

## 무엇이 새로워졌나 (v4 — Gemini 동시 자동 감지 · BYOK)

v3의 초심플 단일 대화 화면은 **그대로** 두고, 무료 브라우저 음성 인식(Web Speech)이 한 번에 한 언어만 듣던 한계를 **Gemini 무료 API 키(내 키)** 로 해결했습니다.

- **진짜 동시 자동 감지** — 마이크를 한 번 누르면 계속 듣습니다. 한국어로 말하면 오른쪽(내 말) 말풍선, 일본어로 말하면 왼쪽(상대 말) 말풍선. **한·일을 섞어 말해도** Gemini가 실제 말한 언어를 스스로 판별합니다. 수동 언어 전환 0회.
- **스마트 자동 전송(VAD)** — Web Audio `AnalyserNode` RMS로 무음(약 0.9초)을 감지해 말이 끝나면 클립을 잘라 즉시 전송합니다. 말하는 중 **마이크 버튼을 한 번 더 탭하면 즉시 전송**. 0.35초 미만의 짧은 소리·무음은 API를 쓰지 않고 스킵합니다.
- **단일 호출 JSON** — 오디오 클립 하나를 `generateContent` 한 번에 보내고 `{lang, original, translation, pron}` 을 한 번에 받습니다(`responseMimeType: application/json` + `responseSchema`). 일본어 번역일 때만 한글 발음(`pron`)을 채워요.
- **응답 속도 표시** — 녹음이 끝난 순간부터 응답 수신까지 실측 **`⚡ {ms}ms · Gemini`** 배지.
- **모델 & 안전 폴백** — `gemini-3.8-flash`(기본 · 무료 티어) / `gemini-3.5-flash-lite`(초고속) / `gemini-2.5-flash`(호환). 404/400 모델 오류면 **다음 후보 모델로 1회 자동 폴백**. 잘못된 키(401/403)·한도 초과(429)·네트워크 오류는 말풍선+토스트에 **한국어**로 분명하게 안내합니다.
- **TTS 자동 읽기** — 번역문의 대상 언어(`ja-JP`/`ko-KR`/`en-US`)로 기존 iOS Safari 안전 TTS를 실행하고, 재생 중에는 마이크를 잠시 멈춰 되울림을 막습니다.
- **키가 없으면 v3와 똑같은 0원 무료 모드** — Web Speech 자동 핑퐁 + 무료 공개 번역(Google → MyMemory → 내장 사전 71문장). 마이크 아래 **`🔑 Gemini 무료 키 넣기 (동시 자동 감지)`** 칩을 누르면 설정의 API 키 입력칸이 바로 열립니다.
- **⚙️ 설정 맨 위 `✨ Gemini 동시 자동 감지 (무료 키)` 카드** — 비밀번호 타입 키 입력칸 + `보기/숨기기` + `저장` / `연결 테스트`(가벼운 텍스트 호출로 키 유효성 검증 → `✅ 연결 성공!`) / `삭제` + 모델 드롭다운 + `Google AI Studio에서 무료 키 발급 →` 링크.
- **상태 표시** — Gemini 키가 연결돼 있으면 상단에 초록빛 **`● AI 자동`** 뱃지, 칩은 **`✨ 한·일 자동 감지 대기 중`**(한⇄영이면 `한·영`), 녹음 중에는 **`🎙️ 듣는 중… (멈추면 자동 번역)`** + 파형 애니메이션.

```
[ 한⇄일 | 한⇄영 ] [● AI 자동]            [↻ 180°] [🔊] [🕘] [⚙️]   ← 상단 슬림 헤더 1줄
┌──────────────────────────────────────────────────────────────┐
│                             🇰🇷 내가 한 말       이거 얼마예요?  │  ← 오른쪽: 한국어 원문 + 일본어/영어 번역(+한글 발음)
│                                 これはいくらですか？           │
│                                 🔤 고레와 이쿠라데스카         │
│                                 ⚡ 812ms · Gemini  🔊 다시 듣기 │
│  🇯🇵 상대가 한 말  予約を確認させていただきます。               │  ← 왼쪽: 상대 원문 + 한국어 번역
│                    예약을 확인해 드리겠습니다.                  │
│                    ⚡ 640ms · Gemini  🔊 다시 듣기              │
└──────────────────────────────────────────────────────────────┘
                          🎤  ← 큰 마이크 버튼 1개 (자동 감지 중)
        [ ✨ 한·일 자동 감지 대기 중 ]  ← Gemini 모드 (녹음 중: 🎙️ 듣는 중… (멈추면 자동 번역))
        [ 🔑 Gemini 무료 키 넣기 (동시 자동 감지) ]  ← 키가 없을 때만 (무료 모드)
```

## 🔐 API 키 보안 (BYOK · 절대 원칙)

- API 키는 **절대 코드·저장소에 들어가지 않습니다.** 키는 사용자의 폰 브라우저 **`localStorage`의 `tlt-gemini-key-v4`** 에만 저장되고, Gemini API(`generativelanguage.googleapis.com`) 호출에만 쓰입니다. 우리 서버·GitHub·다른 곳으로 전송하지 않아요.
- 저장소 전체를 `AIza[0-9A-Za-z_-]+` 정규식으로 검사해 **실제 키 0건**을 확인했습니다.
- 키를 지우면(`삭제`) 즉시 0원 무료 모드로 돌아갑니다.

### 무료 키 받기 (30초)

1. [Google AI Studio → API keys](https://aistudio.google.com/apikey) 열기 (앱 설정의 `Google AI Studio에서 무료 키 발급 →` 링크와 같은 곳)
2. `Create API key` → 생성된 키 복사
3. 앱 `⚙️ 설정` → `✨ Gemini 동시 자동 감지 (무료 키)` 입력칸에 붙여넣기 → `저장`

## Gemini 호출 명세

| 항목 | 값 |
| --- | --- |
| 엔드포인트 | `POST https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={API_KEY}` |
| 모델 | `gemini-3.8-flash` (기본 · 무료 티어) / `gemini-3.5-flash-lite` / `gemini-2.5-flash` |
| 오디오 | `MediaRecorder` 클립 → `inlineData` (`audio/mp4` [iPhone Safari] → `audio/webm;codecs=opus` → `audio/webm` 자동 선택) |
| 응답 | `responseMimeType: "application/json"` + `responseSchema` → `{"lang":"ko"\|"ja"\|"en","original":"…","translation":"…","pron":"…"}` |
| 프롬프트 | 실제 말한 언어 자동 판별(섞여 있으면 핵심 의도 기준 주 언어) · 원문은 들린 그대로 · 번역은 여행 현장 말투 · 일본어 번역일 때만 한글 발음(`pron`) |
| VAD | RMS 무음 문턱 `0.012` · 침묵 `0.9초` 자동 전송 · 최소 클립 `0.35초` · 최소 발화 `0.18초` · 최대 `15초` |
| 폴백 | 404/400 모델 오류 → 다음 후보 모델 1회 자동 재시도 |
| 오류 안내 | 401/403 → 키 오류 · 429 → 무료 한도 초과 · 네트워크/시간초과/서버 → 한국어 안내 말풍선 + 토스트 |

## 무료 폴백 모드 (키 없음 · 0원 · v3 그대로)

| 순서 | 제공자 | 비고 |
| --- | --- | --- |
| 1 | Google 공개 번역 (`translate.googleapis.com`, `client=gtx`) | 키 불필요·CORS 허용, 보통 수십 ms |
| 2 | MyMemory (`api.mymemory.translated.net`) | `langpair` 를 항상 BCP-47 로 정규화 (`ja-JP\|ko-KR`), 하루 익명 한도 있음 |
| 3 | 내장 여행 사전 (71문장 · 일본어/영어 한글 발음 포함) | 오프라인·한도 초과·이상 응답 시 |
| 4 | 명확한 실패 표시 | 말풍선 `⚠ 번역 실패 · 원문만 표시해요` |

- Web Speech API(`ko-KR` 기본) 한 문장이 끝나면 자동으로 `ja-JP`/`en-US` 로 핑퐁, 모든 말풍선에 원문+번역(+한글 발음).
- `↻ 180°` — 상대가 읽을 외국어(일본어/영어) 텍스트만 뒤집기.
- `🕘` 기록 시트 — 지연 통계(평균·최소 ms), 대화 목록, 상황별 데모 5종, `요약 카드 PNG (2×)` 저장·복사·초기화.
- 대화 기록은 `tlt-history-v3` 키를 그대로 이어받습니다(이전 v3 기록·깨진 기록은 `🕘 → 초기화`로 정리).

## 아이폰(Safari)에서 마이크가 안 될 때

1. iPhone **설정 → 일반 → 키보드 → 받아쓰기 활성화 ON** (무료 모드 음성 인식)
2. iPhone **설정 → 개인정보 보호 및 보안 → 음성 인식 → Safari ON**
3. 마이크 권한 허용 (Gemini 자동 감지도 같은 마이크 권한을 씁니다)

## 실행

```bash
python3 -m http.server 8000
# http://localhost:8000/
```

정적 파일만으로 동작합니다(빌드 도구 없음).

## 파일 구성

```
index.html            화면 마크업 (상단 헤더 · 단일 대화 · 마이크 1개 · 설정의 Gemini 카드 · 모달)
css/app.css           디자인 시스템 (Pretendard 5웨이트, 다크 고대비, AI 자동 뱃지·키 칩·오류 말풍선·Gemini 카드)
js/gemini.js          ★ v4 Gemini 동시 자동 감지 엔진 (BYOK 저장 · MediaRecorder · RMS VAD · generateContent JSON · 모델 폴백)
js/phrases.js         의도 분류·추천 문장 DB(EN/JA)·시나리오 5종·내장 폴백 사전(발음 포함 71문장)
js/japron.js          일본어 → 한글 발음 가이드 (오프라인)
js/engines.js         번역 엔진 어댑터 (Gemini 엔진 메타데이터 + 무료 모드: Google → MyMemory → 내장 사전 + 확장 슬롯)
js/app.js             UI·자동 감지 세션·무료 자동 핑퐁(폴백)·TTS·데모·기록·요약 카드 PNG·설정
manifest.webmanifest  PWA 매니페스트
sw.js                 오프라인 셸 서비스 워커 (CACHE: tlt-shell-v4 · 네트워크 우선 · 새 버전 시 1회 자동 새로고침)
icons/                앱 아이콘
fonts/                Pretendard woff2 5웨이트
```

## 저장 키 · 개인정보

- `tlt-gemini-key-v4`: **내 Gemini API 키** (이 브라우저에만 · BYOK). `tlt-gemini-model-v4`: 고른 Gemini 모델.
- `tlt-prefs-v3`: 언어 쌍(`한⇄일`/`한⇄영`), 180°, 자동 읽기, 발음 가이드 설정.
- `tlt-history-v3`: 대화 기록(원문·번역·ms·엔진). v1/v2 테스트 기록(`tlt-history-v1/v2`)은 읽지 않습니다.
- 서버·계정이 없습니다. 개인 식별 정보(이름·주소·전화번호·이메일)를 수집하거나 포함하지 않습니다.
- Gemini 모드에서는 **내 키로** 녹음한 짧은 오디오 클립이 Gemini API로만 전송됩니다. 무료 모드에서는 문장만 무료 공개 번역 서버(Google·MyMemory)로 전송됩니다.

---

Rocket Office · 무료 실시간 여행 통역 v4 · 개인정보 0건 · 내 API 키는 내 폰에만

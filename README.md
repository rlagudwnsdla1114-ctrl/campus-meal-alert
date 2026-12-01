# 오늘의 학식 — PC 웹 버전

충남도립대학교 공식 식단을 자동 수집하고 회원 취향에 맞는 메뉴를 추천하는 PBL 프로젝트입니다. **최종 시연 대상은 PC 브라우저입니다.** Chrome/Edge에서 이용하며 모바일 앱이나 Expo 실행은 필요하지 않습니다.

## 실제 서비스 실행·배포

운영 사이트: **https://campus-meal-web-production.up.railway.app**

Google 계정으로 로그인하여 음식 취향을 저장합니다. 개인 PC를 꺼도 Railway 서버에서 실행되며, 같은 Google 계정은 같은 데이터를 불러옵니다. Google 로그인은 실제 계정으로 확인했고 외부 사용자용 프로덕션으로 게시했습니다. [배포 안내](docs/DEPLOYMENT.md)에 무료 범위, 영구 저장소와 관리 방법을 정리했습니다.

```powershell
npm ci
npm --prefix ai-recommendation ci
npm start
```

## 개발용 로컬 기능 확인

Node.js 24.12 이상에서 프로젝트 루트의 `START-DEMO.cmd`를 실행합니다. 또는:

```powershell
npm ci
npm --prefix ai-recommendation ci
npm run demo
```

**http://localhost:3100** 을 열고 `시연 계정으로 시작`을 선택합니다. 서버 터미널은 열어 두고 종료할 때 Ctrl+C를 누릅니다.

시연은 로컬 PC에만 열리는 별도 계정과 `.runtime/demo.db`를 사용합니다. 초기 자료는 날짜를 보존한 과거 공식 식단이며, 학교 연결 성공 시 최신 식단이 추가됩니다. Google 로그인이나 AI 답변을 가짜로 만들지 않습니다.

## 팀원 및 역할

| 팀원 | 담당 브랜치 | 담당 |
|---|---|---|
| 강영웅 | `yeongung` | 식단·선호·비선호 DB와 CRUD, 사용자 데이터 분리, **선호 음식과 학식 메뉴 비교·추천 기준 조정·비선호 추천 제외**, 데이터 모듈 테스트 |
| 강서원 | `seowon` | **AI 음식 유사도 비교와 유사 메뉴 추천**, AI 응답 파싱·검증·오류 처리, AI 모듈 테스트 |
| 김형준 | `hyeongjun` | **PC 웹 화면**, Google 로그인, 서버 API, 학교 식단 자동 수집 연결, 취향·싫어요 UI, PC 알림, 전체 통합·시연·검증 및 `main` 병합 |

기본 비교·추천 기준·비선호 제외는 서원에서 영웅으로 이동한 역할입니다. 형준이 두 모듈을 서버와 PC 화면에 연결합니다. 서원의 AI 호출 코드는 그대로 사용합니다. 실제 브랜치명은 `yeongung`이며 `youngwoong`이 아닙니다.

## 구현한 기능

- 학교 공식 HTML/PDF 수집, 서버 시작 시 및 15분마다 확인, SQLite 저장, 실패 시 기존 자료 유지
- 주간 날짜 선택, 이전·다음 주, 오늘, 날짜 입력, 끼니 필터, 식단 인쇄
- 휴무·미확인·미등록 구분, 공식 출처와 확인 시각 표시
- 고기·육류 고기·조류 고기·해산물·채소·달걀·두부/콩·면·밥 등 큰 분류 다중 선택
- 불고기·해물파전 같은 구체적인 음식 검색 및 목록에 없는 음식 직접 등록
- 큰 분류와 구체적인 음식을 함께 저장·수정·삭제, 비선호 분류와 개별 음식 모두 제외 우선
- 음식 검색과 회원별 선호·비선호 등록·수정·삭제, 이유·메모 저장
- 기본 비교 → AI 후보 비교 → 최종 검증·정렬 → 실제 foodId와 함께 표시
- 추천 메뉴에 싫어요 저장 후 추천에서 제외; 전체 식단 목록 유지
- Google Identity Services 웹 로그인, 서버 토큰 검증, HttpOnly 쿠키, 세션 복원·로그아웃
- PC 알림 시간 저장, 미리보기, 브라우저 알림 권한, 해당 날짜 화면 이동
- 키 없이 사용할 수 있는 로컬 시연 계정; 일반 운영 모드에서는 시연 로그인 차단

PC 알림은 **사이트를 열어 둔 상태**에서 동작합니다. 브라우저/서버 종료 상태의 Web Push는 구현 범위가 아닙니다. 한국 시간의 지정 시각부터 15분 안에 당일 추천을 확인해 같은 브라우저·회원에게 하루 한 번 알립니다. PC 알림 권한이 없으면 사이트 안에서 표시합니다.

## 실제 Google 로그인과 AI 연결

`.env.example`을 `.env`로 복사해 값을 설정한 뒤 `npm start`를 실행합니다. 기존 `.env`가 있으면 덮어쓰지 말고 필요한 항목만 수정합니다.

- **Google OAuth 웹 클라이언트 ID**는 Google에 이 웹사이트의 로그인 사용을 등록해서 받는 공개 식별번호입니다. `GOOGLE_WEB_CLIENT_ID`에 넣습니다. 승인된 JavaScript 원본에 실제 HTTPS 사이트 주소를 등록합니다. 로컬 개발 주소는 `http://localhost`와 `http://localhost:3100`입니다.
- **Gemini API 키**는 서원 코드가 Gemini에 요청할 때 쓰는 비밀키입니다. 서버 `.env`의 `GEMINI_API_KEY`에만 넣습니다.
- `GEMINI_MODEL`이 비어 있으면 서원 모듈 기본 모델을 사용합니다. 계정에서 사용 가능한 모델로 지정할 수 있습니다.
- AI 키 없음·오류·시간 초과 때 기본 비교로 동작하며 화면에서 구분합니다.

운영 사이트의 실제 Google 로그인은 연결·검증했습니다. **사용자 요청에 따라 Gemini API 키를 만들지 않았으며 AI 호출은 비활성화했습니다.** 운영 추천은 큰 분류와 음식 이름 비교를 사용합니다. 서원의 AI 모듈은 보존되어 있으나 현재 사용 중인 기능으로 표시하지 않습니다. [외부 서비스 설정 안내](docs/SETUP_GOOGLE_AI.md)를 참고하세요.

## 큰 분류와 음식 이름 선택

고기는 육류(소·돼지·양)와 조류(닭·오리)를 포함합니다. 예를 들어 고기를 좋아하고 조류를 제외하면 닭·오리 메뉴는 추천에서 빠집니다. 불고기를 따로 좋아하면 구체적인 음식 이름 일치를 먼저 표시하고 같은 메뉴를 중복 추천하지 않습니다. 분류 규칙은 메뉴 이름을 이용하며 알 수 없는 메뉴를 억지로 분류하지 않습니다. 재료·채식·알레르기 안전성 판정은 아닙니다.

직접 등록한 음식은 취향용 사전에 저장되며 학교의 공식 식단을 추가하거나 변경하지 않습니다. 기존 영웅 CRUD와 기본 비교, 서원 AI 코드를 유지하고 형준의 `server/food-catalog.ts`, `server/group-recommendations.ts`에서 분류와 취향 입력을 연결했습니다.

## 데이터 흐름

```text
학교 공식 HTML/PDF → server/cnsu.ts 자동 수집
→ 영웅의 SQLite 저장·조회
→ prepareComparison: 기본 비교·비선호 제외 (영웅)
→ GeminiProvider + parseResponse: 남은 후보 AI 비교 (서원)
→ finalizeRecommendations: 정책·검증·정렬 (영웅)
→ server/app.ts: 회원 확인, HTTP 응답, foodId 연결 (형준)
→ web/: PC 화면·취향·싫어요·알림 (형준)
```

브라우저는 SQLite나 AI 키에 직접 접근하지 않습니다. 회원 ID는 서버가 검증한 세션으로 결정합니다. 운영 시 HTTPS와 `SECURE_COOKIES=true`를 사용합니다. 시연 모드는 외부에 열지 않습니다.

## 브랜치와 이전 업로드 점검

2026-12-01 작업 시작 시 원격 5개 브랜치:

| 브랜치 | 시작 커밋 | 확인 결과 |
|---|---|---|
| `integration/features` | `94cbc60` | 지난 업로드 이후 변경 없음 |
| `hyeongjun` | `e1d2a95` | 2주차 이후 변경 없음 |
| `yeongung` | `556453e` | 지난 통합에 포함됨. meal-data 전체가 통합본과 동일 |
| `seowon` | `d30e177` | AI 호출·파서 그대로 사용 |
| `main` | `985fcfa` | 과거 모바일 되돌리기 이력을 통합 기능 보존하며 병합 |

최종 PC 소스는 `main`과 형준 브랜치에서 확인합니다. 영웅 브랜치는 데이터 코드와 역할 문서 기준을 유지하고, 서원 브랜치는 변경하지 않습니다. 자세한 비교는 [브랜치 점검](docs/BRANCH_AUDIT.md)을 참고하세요.

## 주요 파일

| 경로 | 역할 |
|---|---|
| `web/src/app.ts` | PC 화면, API, 취향 CRUD, Google 버튼, PC 알림 |
| `web/styles.css`, `web/index.html` | PC 레이아웃·웹 진입점 |
| `server/app.ts`, `server/web.ts`, `server/auth.ts` | HTTP API, 정적 파일, 인증·세션 |
| `server/cnsu.ts`, `server/recommendations.ts` | 학교 자동 수집·추천 통합 |
| `meal-data/db/`, `meal-data/recommendation/` | 영웅 데이터 및 기본 비교 모듈 |
| `ai-recommendation/src/ai/` | 서원 AI 호출·파서 |
| `mobile/` | 이전 Expo 개발 이력 보존. 현재 PC 실행 경로에서 사용하지 않음 |
| `docs/archive/` | 이전 문서 원문 보존 |

## 검증 및 시연

```powershell
npm test
npm run test:data
npm run test:ai
npm run typecheck
npm --prefix ai-recommendation run typecheck
npm run lint:web
npm run build
```

서버·PC 테스트는 운영 설정·계정 데이터 유지·알레르기 주의 기능을 포함합니다. 데이터 모듈 40개와 AI 모듈 42개 테스트도 별도로 유지합니다.

[검증 결과](docs/INTEGRATION_STATUS.md) · [교수님 시연 순서](docs/DEMO_GUIDE.md) · [형준 연결 설명](HYEONGJUN_NEXT_STEPS.md)

## 데이터 제한

학교가 게시하지 않은 날짜를 가짜 식단으로 채우지 않습니다. 음식명 검토 완료는 원문 구조를 해석했다는 의미이며 성분 검증이 아닙니다. **내 음식 취향 → 알레르기 주의 항목**에서 등록·변경·해제할 수 있습니다. 관련 이름이 보이는 식단과 추천에는 ‘포함될 수 있어요’라는 주의를 표시하고, 표시가 없는 메뉴에도 안전을 보장하지 않는다고 안내합니다. 영웅 원본의 알레르기 저장 구조를 활용하지만 공식 메뉴별 성분 자료가 없어 **알레르기 안전 추천은 제공하지 않습니다.** [알레르기 기능과 판단 범위](docs/ALLERGY_WARNINGS.md)를 참고하세요.

## 작업 기록

- 2026-10-19: 프로젝트 구조 및 서원 AI 모듈 작성
- 2026-10-27~11-03: 형준 모바일 1·2주차 화면 작성
- 2026-11-21: 영웅 모듈, 학교 수집, Google 인증, 추천·모바일 통합
- 2026-12-01: 전체 브랜치 점검, PC 웹 전환, 쿠키 인증, 로컬 시연, PC 알림, 역할 MD와 통합 문서 갱신

# 학식 선호 반찬 맞춤 알림 앱

충남도립대학교 공식 식단을 자동 수집하고, 구글 로그인한 회원의 선호·비선호를 기준으로 추천하는 Expo 모바일 앱입니다.

## 팀원 및 현재 역할

| 팀원   | 브랜치    | 담당                                                                                          |
| ------ | --------- | --------------------------------------------------------------------------------------------- |
| 강영웅 | yeongung  | 식단·선호·비선호 DB, 선호 음식과 학식 메뉴 비교, 추천 기준 조정, 비선호 추천 제외             |
| 강서원 | seowon    | AI 유사 음식 비교, AI 응답 파싱·오류 처리, AI 모듈 테스트                                     |
| 김형준 | hyeongjun | 앱 화면, 구글 연동 로그인, 서버 HTTP API, 실제 식단 자동 수집 연결, 알림, 전체 모듈 통합·검증 |

기존 서원 담당이었던 **기본 메뉴 비교·추천 기준·비선호 제외**는 영웅 담당으로 이동했습니다. 형준은 두 담당자의 기존 코드를 가져와 최종 앱에 결합합니다. 카카오·자체 비밀번호 로그인은 구현하지 않습니다.

## 로컬 통합 상태

2026-11-21 기준 원격 hyeongjun·yeongung의 구현과 seowon의 AI 명세를 가져와 로컬 통합했습니다. GitHub push, 원격 main 병합, 배포는 수행하지 않았습니다.

- 실제 학교 HTML과 최근 PDF 식단 자동 수집, 날짜/끼니별 SQLite 저장
- 서버 시작 시 및 15분마다 재확인, 변경 때만 반영, 실패 시 이전 자료 유지
- 공식 HTML과 PDF 날짜가 겹치면 현재 홈페이지 HTML 우선
- 식단 화면: 날짜 이동, 끼니 필터, 휴무/미확인/미등록 구분, 출처·확인 시각
- 구글 토큰 검증 → 앱 회원 연결 → 세션 발급/복원/로그아웃
- 회원별 음식 검색, 선호·비선호 조회/저장/변경/삭제
- 기본 비교 → 남은 메뉴 AI 비교 → 응답 검증 → 영웅 모듈 최종 필터·정렬
- 추천 메뉴의 실제 foodId를 전달하여 싫어요 저장 후 재조회에 반영
- AI 키 없음/오류/시간 초과 때 기본 비교 결과와 fallback 상태 반환
- 동일 AI 입력 중복 호출 병합 및 정상 결과 5분 캐시
- 모바일 알림 권한/기기 등록/시간 설정, 서버 추천 알림 처리, 알림 탭 시 날짜 이동

**코드 구현과 실제 외부 서비스 검증은 다릅니다.** 실제 Google OAuth 로그인, Gemini 응답 품질, 실기기 푸시 수신은 아래 설정 및 실기기 검증이 남아 있습니다. 테스트용 응답은 자동 테스트에서만 사용하며 앱에 가짜 로그인이나 가짜 AI 결과를 넣지 않았습니다.

## 실행

Node.js 24.12 이상을 사용합니다. 프로젝트 루트에서:

```powershell
npm ci
npm --prefix ai-recommendation ci
npm --prefix mobile ci
Copy-Item .env.example .env
Copy-Item mobile/.env.example mobile/.env
npm start
```

별도 터미널에서:

```powershell
cd mobile
npm run web
```

웹은 식단 조회와 화면 검토용입니다. 구글 로그인·푸시 알림은 Android/iOS 개발 빌드에서 사용합니다. Expo Go만으로 네이티브 구글 로그인을 시험할 수 없습니다.

### 외부 설정

- 루트 `.env`의 `GOOGLE_CLIENT_IDS`: Google Cloud에서 발급받은 웹 OAuth 클라이언트 ID
- 모바일 `.env`의 `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID`: 같은 웹 클라이언트 ID
- Android Google Cloud 앱 설정: 패키지 `com.campus.mealalert`와 개발 빌드 서명 SHA 등록
- iOS: `EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID`, 역순 클라이언트 ID인 `GOOGLE_IOS_URL_SCHEME` 설정
- `GEMINI_API_KEY`: 서버에만 저장. 모바일에 포함하지 않음. `GEMINI_MODEL`로 모델 선택 가능
- 푸시: Expo 프로젝트 ID와 플랫폼 푸시 자격 설정 후 `EXPO_PUBLIC_EAS_PROJECT_ID` 지정
- Google OAuth ID는 비밀키가 아니지만 OAuth 비밀키·Gemini 키·세션 토큰은 저장소에 커밋하지 않음

실기기에서는 `EXPO_PUBLIC_API_URL`을 개발 PC의 LAN 주소로 바꾸고 서버의 `HOST=0.0.0.0`을 설정합니다. 기본값은 로컬 PC에만 열리는 `127.0.0.1`입니다. 외부 서비스 운영 시 HTTPS가 필요합니다.

알림은 한국 시간 기준이며 서버가 켜져 있어야 합니다. 설정 시각부터 15분 안에 당일 추천이 있으면 기기별 하루 한 번 요청합니다. 발송 기록의 accepted는 Expo 접수이며 실기기 수신 확인은 아닙니다. 로그아웃한 세션의 기기 등록은 제거됩니다. 네트워크 결과가 불확실한 발송은 중복 방지를 위해 자동 재발송하지 않습니다.

## 데이터 흐름

```text
학교 공식 HTML / PDF
  → server/cnsu.ts (구조·날짜 검증, 자동 수집)
  → 영웅 SQLite 스키마
  → getDailyMeals / getRecommendationInput
  → prepareComparison (영웅: 완전·부분 일치, 비선호 제외)
  → GeminiProvider + parseResponse (서원: 나머지 후보 유사 비교)
  → finalizeRecommendations (영웅: 정책·검증·정렬)
  → HTTP 응답 + 실제 foodId
  → 형준 모바일 화면 / 싫어요 / 알림
```

모바일은 node:sqlite를 직접 import하지 않습니다. DB 함수는 서버에서만 실행합니다. 회원 ID는 클라이언트 입력을 신뢰하지 않고 서버가 검증한 세션에서 얻습니다.

## 학교 자료 처리 기준

[충남도립대학교 금주의 식단](https://www.cnsu.ac.kr/univ/unilife/facilities/menu.do)의 실제 HTML 구조와 PDF 표를 분석했습니다. 당주 HTML과 최근 두 식단 PDF를 확인합니다. PDF는 날짜 제목과 표 셀 경계로 열·끼니를 판별하고, 구조를 해석하지 못하면 추측해서 저장하지 않습니다.

- 학교가 게시하지 않은 날짜는 임의 식단으로 채우지 않습니다.
- 빈 셀·누락 날짜는 휴무로 단정하지 않습니다.
- 원문에 같이 적힌 `우유&커피` 같은 항목은 임의로 분리하지 않습니다.
- 수집 음식의 confirmed는 공식 표에서 날짜·음식명을 구조적으로 추출했다는 의미입니다. 알레르기 성분 검증을 뜻하지 않습니다.
- 기존 미검토 음식은 자동으로 검토 완료 처리하지 않습니다.
- 새 주차는 수집 시 보관되며 기존 날짜의 식단도 조회할 수 있습니다.
- 학교의 게시 시점에 따라 최신성에 차이가 있으며 실시간 이벤트 API는 제공되지 않아 15분 간격으로 확인합니다.

## 남은 원본 기능과 검증 범위

영웅 모듈의 알레르기 저장/조회는 연결했지만 **알레르기 성분 사전 데이터, 회원 전체 알레르기 변경·해제, 메뉴 성분 기반 추천 제외는 원본에도 미완성**입니다. 성분 목록이 없으면 UI에서 알레르기 사유 저장을 완료할 수 없습니다. 음식명 기반 비선호 제외를 알레르기 안전 추천으로 표시하지 않습니다.

관리자 식단 편집 함수는 유지하되 일반 사용자 API로 노출하지 않았습니다. 자동 수집이 기본 데이터 입력 방식입니다. 배포와 원격 저장소 반영은 이번 작업 범위에서 제외합니다.

## 검사

```powershell
npm test
npm run typecheck
npm --prefix meal-data test
npm --prefix ai-recommendation test
npm --prefix ai-recommendation run typecheck
npm --prefix mobile run typecheck
npm --prefix mobile run lint
```

통합 테스트는 실제 수집 HTML/PDF fixture를 사용합니다. 구글 검증과 AI/푸시 외부 응답만 테스트에서 대체하여 회원 격리, foodId 연결, 비선호 제외, fallback, 세션 만료·로그아웃을 검증합니다. 실제 AI 품질 검증을 했다는 뜻은 아닙니다.

## 주요 파일

- `server/`: 인증, HTTP API, 자동 수집, 추천 통합, 알림
- `mobile/src/app/`: 식단·취향·계정/알림 화면
- `mobile/src/lib/`: API 클라이언트, 세션, 구글 로그인, 알림
- `meal-data/db/`: 영웅의 데이터 모듈
- `meal-data/recommendation/core.ts`: 영웅의 기본 비교·추천 정책
- `ai-recommendation/src/ai/`: 서원의 AI 호출과 응답 파서
- `docs/INTEGRATION_STATUS.md`: 구현과 검증 결과

## 작업 기록

- 2026-10-19 / 김형준 / 프로젝트 기본 구조 작성
- 2026-10-19 / 강서원 / AI 추천 모듈과 명세 작성
- 2026-11-21 / 김형준 통합 작업 / 역할 변경 반영, 구글 로그인·서버 API·학교 자동 수집·추천·알림 코드 연결 및 로컬 검증

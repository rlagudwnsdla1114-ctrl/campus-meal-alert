# 형준 PC 웹 통합 안내

2026-12-01 기준입니다. 이 문서는 최종 PC 버전의 연결 상태를 설명합니다. `yeongung` 등 모듈 브랜치에서 읽고 있다면 전체 실행 소스는 `main` 또는 `hyeongjun` 브랜치를 선택하세요. 이전 상세 함수 설명 원문은 [main의 이전 문서](https://github.com/rlagudwnsdla1114-ctrl/campus-meal-alert/blob/main/docs/archive/HYEONGJUN_NEXT_STEPS-2026-11-21.md)에 보존했습니다.

## 역할

- 영웅: 데이터 관리, 기본 메뉴 비교, 추천 정책·정렬, 비선호 제외
- 서원: AI 유사 비교, 응답 파싱·검증·오류 처리
- 형준: PC 웹 화면, 구글 로그인, HTTP API, 학교 자동 수집 연결, 취향·싫어요·PC 알림, 전체 통합

## 이미 연결한 흐름

| 화면 또는 동작 | PC 파일 | 서버·모듈 연결 |
|---|---|---|
| 학교 식단 | web/src/app.ts | GET /meals → getDailyMeals |
| 날짜·끼니 필터 | web/src/app.ts | date 상태와 mealStatus, 해당 날짜 HTTP 조회 |
| 음식 검색 | web/src/app.ts | GET /foods → 분류·음식 이름·학교 메뉴 검색 |
| 큰 분류·직접 음식 등록 | web/src/app.ts | GET /food-groups, POST /foods → food-catalog.ts |
| 분류 추천·제외 | server/group-recommendations.ts | 큰 분류를 실제 식단에 비교, 제외 우선·중복 제거 |
| 취향 조회·등록·삭제 | web/src/app.ts | /preferences → listPreferences/savePreference/removePreference |
| 선호 음식 변경 | web/src/app.ts | PUT /preferences/replace → updateLikedFood |
| Google 로그인 | web/src/app.ts | GIS ID token → /auth/google → 서버 검증 → HttpOnly 쿠키 |
| 로그인 복원·로그아웃 | web/src/app.ts | /me, /auth/logout |
| 개인 추천 | web/src/app.ts | /recommendations → prepareComparison → GeminiProvider/parseResponse → finalizeRecommendations |
| 싫어요 | web/src/app.ts | 실제 추천 메뉴 foodId로 비선호 저장, 추천 다시 조회 |
| PC 알림 | web/src/app.ts | /notifications 설정 저장, 열린 브라우저에서 한국 시간 기준 확인 |
| 실제 식단 수집 | server/index.ts | server/cnsu.ts → 학교 HTML/PDF → SQLite |

브라우저가 보낸 임의 userId를 신뢰하지 않습니다. 서버가 쿠키/기존 Bearer 세션에서 사용자 ID를 결정합니다. DB 접근은 Node 서버에서만 실행합니다.

## 시연 방식

`START-DEMO.cmd` 또는 `npm run demo`로 실행하고 http://localhost:3100 에 접속합니다. 시연 모드의 계정은 Google 계정과 별도로 생성됩니다. 회원별 취향과 설정은 SQLite에 저장됩니다. 페이지 새로고침과 서버 재시작 후에도 세션 만료 전까지 복원됩니다.

실제 Google ID와 Gemini 키가 없으므로 현재는 기본 비교를 실제 데이터로 시연합니다. AI 호출 모듈과 웹 Google 로그인 연결은 구현돼 있지만, 외부 계정·키를 통한 실서비스 검증은 남아 있습니다. 단계는 [설정 안내](https://github.com/rlagudwnsdla1114-ctrl/campus-meal-alert/blob/main/docs/SETUP_GOOGLE_AI.md)를 참고하세요.

## 정확히 설명해야 할 범위

- 기본 일치/부분 일치가 영웅 담당이며 AI 유사 판단은 서원 담당입니다.
- AI 키가 없으면 임의 점수·이유를 만들어 AI 결과라고 표시하지 않습니다.
- 싫어요는 matchedFood가 아니라 추천 menu의 foodId로 저장합니다.
- 비선호로 바뀐 음식은 추천에서 제외되지만 학교 식단 자체는 사라지지 않습니다.
- 미등록·운영 미확인·음식 검토 필요 상태는 휴무와 구분합니다.
- 음식 분류와 원문 이름 검토는 알레르기 성분 검증이 아닙니다.
- 공식 메뉴별 성분 자료가 없어 알레르기 안전 필터를 제공하지 않습니다.
- PC 알림은 웹사이트와 서버가 켜져 있을 때만 동작합니다.
- 이전 Expo 앱 코드는 개발 이력으로 남아 있으며 지금 실행 경로는 web/입니다.

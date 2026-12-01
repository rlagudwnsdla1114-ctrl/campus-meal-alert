# 영웅 데이터·기본 추천 모듈

2026-12-01 문서 정리. 최종 제품은 **PC 웹 버전**입니다. 이 디렉터리의 함수는 Node 서버에서 실행하며, PC 브라우저는 형준의 HTTP API를 통해 결과를 받습니다. 전체 실행은 main/hyeongjun 브랜치 루트 README를 참고하세요.

## 현재 담당

- 회원별 선호·비선호 음식 등록·조회·수정·삭제와 저장
- 날짜별 조식·중식·석식 및 휴무·미확인·미등록 상태 관리
- 식단 수동 등록·수정·삭제, 변경 이력 보존
- 음식 검토 상태 및 추천 입력 검증
- **선호 음식과 학식 메뉴 비교, 추천 기준 조정, 비선호 음식 추천 제외**
- 기본 추천과 AI 후보의 검증·중복 제거·정렬

AI 유사도 판단·응답 파싱은 서원 담당이고, PC 화면·Google 로그인·학교 자동 수집·HTTP API·알림·전체 통합은 형준 담당입니다.

## 실제 통합에 사용하는 코드

| 경로 | 기능 |
|---|---|
| db/schema.sql, db/002_allergies.sql | SQLite 스키마·마이그레이션 |
| db/preferences.ts | listPreferences, savePreference, updateLikedFood, removePreference, getAllergyProfile |
| db/meals.ts | getDailyMeals, 날짜별 상태·식단 |
| db/meals-write.ts | saveManualMeal, deleteManualMeal, 변경 이력 |
| db/recommendation-input.ts | getRecommendationInput, 회원 취향과 식단 입력 구성 |
| recommendation/core.ts | prepareComparison, finalizeRecommendations, 기본 정책 |
| design/contracts.ts | 함수 입출력 자료형 |

원격 yeongung의 확인 커밋은 `556453e`입니다. 작업 시작 시 이 브랜치의 meal-data 전체가 이전 통합본 94cbc60과 동일했습니다. 이번 문서 정리에서 영웅 작성 코드는 변경하지 않았습니다.

## 연결 계약

- 기본 반환은 `{ ok: true, data }` 또는 `{ ok: false, error }`입니다.
- 서버가 확인한 회원 ID를 ctx.userId에 전달합니다.
- 음식 저장은 문자열 이름이 아닌 실제 foodId를 사용합니다.
- getDailyMeals는 표시용, getRecommendationInput은 추천 입력용입니다.
- 미등록·미확인 끼니 또는 미검토 음식은 REVIEW_REQUIRED로 추천을 막을 수 있습니다.
- prepareComparison으로 기본 추천과 AI 입력을 분리한 뒤, 서원의 AI 응답을 finalizeRecommendations로 검증합니다.
- 기본 유사도 하한 0.7, 끼니 후 점수 정렬, 비선호는 이름 완전 일치 또는 포함 관계 제외입니다.
- 관리자 식단 쓰기 함수는 일반 회원 API에 노출하지 않습니다.

## 알레르기·이전 코드

알레르기 사유와 성분 ID의 저장·조회는 구현돼 있습니다. 메뉴별 성분 사전·출처 및 성분 기반 안전 판정은 갖춰져 있지 않으며 알레르기 안전 추천으로 설명하지 않습니다.

초기 index.ts/FileStorage/MemoryStorage와 prototype은 이전 단계의 파일 기반 모듈·화면 참고 자료입니다. 최종 통합 저장소는 SQLite이며 prototype의 localStorage는 사용하지 않습니다. 초기 문서 원문은 최종 main의 docs/archive/MEAL_DATA_README-2026-11-21.md에 보존했습니다.

## 검사

프로젝트 루트에서 `npm --prefix meal-data test`를 실행합니다. 현재 데이터 모듈 테스트는 40개입니다. 서버/PC/AI 전체 검증은 최종 main의 docs/INTEGRATION_STATUS.md를 참고하세요.

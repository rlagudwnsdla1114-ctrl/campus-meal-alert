# 학식 알림 — 영웅 데이터·기본 추천 브랜치

최종 제품은 **PC 웹 버전**입니다. 이 `yeongung` 브랜치는 영웅의 데이터·기본 추천 모듈을 관리합니다. PC 화면, 서버, 로그인과 실행 파일은 [main 최종 통합본](https://github.com/rlagudwnsdla1114-ctrl/campus-meal-alert/tree/main) 또는 [hyeongjun](https://github.com/rlagudwnsdla1114-ctrl/campus-meal-alert/tree/hyeongjun)을 받으세요.

## 팀 역할

| 팀원 | 담당 |
|---|---|
| 강영웅 | 식단·선호·비선호 DB와 CRUD, 회원 데이터 분리, **선호 음식과 학식 메뉴 비교·추천 기준 조정·비선호 추천 제외**, 데이터 테스트 |
| 강서원 | **AI 음식 유사도 비교와 유사 메뉴 추천**, AI 응답 파싱·검증·오류 처리 |
| 김형준 | **PC 웹 화면**, Google 로그인, 서버 API, 학교 식단 자동 수집 연결, 취향·싫어요 UI, PC 알림, 전체 통합·시연 |

기본 비교·추천 기준·비선호 제외는 서원에서 영웅으로 이동한 역할입니다. 서원의 AI 호출 모듈은 기존 코드를 사용하며 형준이 두 모듈을 PC 웹에 연결합니다.

## 완료된 데이터 모듈

- SQLite 회원별 취향 등록·조회·수정·삭제
- 날짜별 조식·중식·석식, 휴무·미확인·미등록 상태
- 식단 수동 쓰기·삭제와 변경 이력
- 음식 검토 상태와 추천 입력 검증
- 기본 비교, AI 후보 구성, 추천 정책·정렬·중복 제거, 비선호 제외
- 알레르기 사유·성분 ID 저장·조회. 공식 메뉴 성분 자료가 없어 안전 판정은 제공하지 않음

구현 경로와 함수 계약은 [meal-data 설명](meal-data/README.md)을 확인하세요. 데이터 모듈 테스트는 40개입니다.

## PC 통합 상태

2026-12-01 원격 확인에서 영웅 최신 코드 `556453e`는 지난 통합본 `94cbc60`의 meal-data와 동일했습니다. 영웅 코드는 변경하지 않고 역할과 PC 연결 문서를 갱신했습니다.

전체 버전에서 식단 조회, 취향 CRUD, 기본 추천, 싫어요 제외, 쿠키 세션 복원, PC 알림 설정·미리보기를 연결하고 검증했습니다. Google 실계정 로그인과 Gemini 실응답은 외부 ID·키 설정 후 확인해야 합니다. 키가 없는 경우 로컬 시연 계정과 실제 기본 비교를 사용합니다.

- [PC 실행 및 전체 README](https://github.com/rlagudwnsdla1114-ctrl/campus-meal-alert/blob/main/README.md)
- [형준 연결 계약](HYEONGJUN_NEXT_STEPS.md)
- [교수님 시연 순서](https://github.com/rlagudwnsdla1114-ctrl/campus-meal-alert/blob/main/docs/DEMO_GUIDE.md)
- [전체 통합 테스트 및 브라우저 검증 결과](https://github.com/rlagudwnsdla1114-ctrl/campus-meal-alert/blob/main/docs/INTEGRATION_STATUS.md)

이전 README 원문은 [보존 문서](docs/archive/YEONGUNG_README-before-PC.md)에 남겼습니다.

큰 음식 분류(고기·육류·조류·채소 등)와 구체적인 음식 이름을 함께 고르는 기능은 main/hyeongjun의 형준 서버·PC 화면에 추가했습니다. 기존 데이터 CRUD를 재사용하며 영웅 모듈 소스는 유지합니다.

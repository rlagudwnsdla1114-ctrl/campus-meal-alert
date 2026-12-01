# Google 로그인과 AI 연결 — 처음 설정하는 순서

운영 사이트 **https://campus-meal-web-production.up.railway.app** 에 실제 Google 로그인이 연결되어 있습니다. Google 앱은 외부 사용자용 프로덕션 단계이며, 아래는 유지보수 또는 별도 환경을 만들 때의 설정 안내입니다. 사용자 요청에 따라 **Gemini API 키는 만들지 않았습니다.**

## Google 웹 클라이언트 ID

“우리 학식 웹사이트에서 Google 로그인을 사용한다”는 공개 식별번호입니다. Google 계정 비밀번호와 다릅니다.

1. Google Cloud Console에서 프로젝트를 선택하거나 만듭니다.
2. Google Auth Platform의 브랜딩/동의 화면 정보를 설정합니다.
3. 클라이언트에서 웹 애플리케이션 유형의 OAuth 클라이언트를 만듭니다.
4. 승인된 JavaScript 원본에 실제 배포한 HTTPS 사이트 주소를 추가합니다. 로컬 개발을 함께 사용할 때는 `http://localhost`와 `http://localhost:3100`도 추가합니다.
5. 발급된 `…apps.googleusercontent.com` 형태의 클라이언트 ID를 복사합니다.
6. 루트 `.env.example`을 `.env`로 복사하고 `GOOGLE_WEB_CLIENT_ID=` 뒤에 넣습니다. 이 값으로 웹 버튼과 서버 검증을 함께 설정합니다. 기존 `.env`가 있다면 덮어쓰지 마세요.
7. 브랜딩의 홈페이지·개인정보처리방침·이용 안내 링크를 등록하고 외부 사용자용 앱을 게시합니다. 현재 운영 프로젝트는 이 설정을 완료했습니다.
8. 서버를 재시작하고 등록한 HTTPS 사이트 주소에서 Google 로그인 버튼을 확인합니다. 로컬 개발에서는 `npm start`로 실행하고 http://localhost:3100 에 접속합니다.

Google 로그인에는 Gemini API 키가 필요하지 않습니다. `GOOGLE_WEB_CLIENT_ID`만 설정해도 본인 Google 계정으로 로그인하고 기본 추천을 사용할 수 있습니다. 여러 클라이언트를 허용할 때는 `GOOGLE_CLIENT_IDS`에 추가 ID를 쉼표로 구분해 넣습니다.

이 구현은 JavaScript 콜백으로 ID 토큰을 받아 서버에서 검증합니다. 웹 클라이언트의 보안 비밀(client secret)은 이 흐름에 필요하지 않습니다. 원본 등록과 사용 계정 조건은 [Google 공식 설정 안내](https://developers.google.com/identity/gsi/web/guides/get-google-api-clientid)를 따릅니다.

## Gemini API 키

이번 운영에서는 생성하거나 설정하지 않습니다. 아래 절차는 추후 사용자가 AI 연결을 별도로 요청했을 때만 적용합니다.

서원의 코드가 Gemini AI에 음식 유사도 판단을 요청할 때 쓰는 비밀키입니다.

1. [Google AI Studio API 키 화면](https://aistudio.google.com/apikey)을 엽니다.
2. 본인의 프로젝트에서 Gemini API 키를 만듭니다. 필요한 계정 설정·약관·이용 한도는 화면에서 직접 확인합니다.
3. 루트 `.env`의 `GEMINI_API_KEY=` 뒤에 값을 넣습니다.
4. 필요하면 계정에서 지원하는 모델 이름을 `GEMINI_MODEL=`에 설정합니다.
5. 서버를 재시작한 뒤 선호 음식과 이름은 다르지만 비슷한 실제 메뉴로 확인합니다.
6. 화면의 `AI 유사 추천`과 서버 응답을 확인하고, 오류 시 기본 비교로 돌아가는지도 확인합니다.

키는 서버 설정에만 보관하며 웹 코드·GitHub·공개 채팅에 넣지 않습니다. 키 발급과 사용 조건은 [Gemini 공식 안내](https://aistudio.google.com/docs/api-key)를 참고하세요. 유료 이용을 원하지 않으면 결제 설정과 한도를 먼저 확인합니다.

## Google 설정 후 실행 (AI 설정은 선택)

```powershell
npm start
```

운영 실행에는 시연 계정 버튼이 없습니다. Google 로그인이 성공하면 본인 회원의 취향을 저장합니다. 이미 실행한 시연 서버는 먼저 종료합니다.

## 현재 검증 상태

공개 HTTPS 사이트에서 Google 로그인 버튼, 실제 계정 선택 및 동의, 서버 토큰 검증, 로그인된 회원 화면과 취향 저장을 확인했습니다. Google 클라이언트 보안 비밀은 이 방식에 필요하지 않으며 서버에 저장하지 않았습니다. 운영 환경은 `demoMode=false`, `aiEnabled=false`입니다. AI 제공자·응답 파서는 보존했지만 실제 Gemini 응답은 이번 운영 범위에 포함하지 않습니다.

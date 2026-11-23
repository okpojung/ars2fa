# 다른 앱 적용용 프롬프트: 발신 ARS 휴대폰 번호 인증

아래 코드블록 전체를 **인증을 붙일 대상 앱의 개발 AI**에게 전달하세요. 빈칸은 아는 만큼만 채우고, 모르는 값은 대상 저장소·기존 설정에서 먼저 조사하게 두세요. 비밀 API Key·비밀번호·개인 전화번호는 프롬프트/채팅에 넣지 마세요. 구현 기준과 API 예시는 [적용 가이드](./README.md)에 있습니다.

```text
당신은 아래 '대상 앱'에 ARS2FA 발신 ARS 휴대폰 번호 인증을 안전하게 통합하는 개발자입니다. 결과는 실제 코드·테스트·설정 예시·배포 확인까지 완성하고 한국어로 보고하세요. 가이드만 제시하고 끝내지 마세요.

[대상 앱]
- 저장소/작업 위치: <현재 열려 있는 대상 앱 저장소를 확인. 모르면 조사>
- 프런트엔드·백엔드 스택: <모르면 코드에서 조사>
- 가입 화면/가입 API, 회원 설정 화면/수정 API: <모르면 라우트·서비스를 조사>
- 가입 중 인증 정책: 기본은 '지금 인증' 또는 '나중에 인증' 선택 가능. 기존 서비스 정책이 다르면 기존 정책 유지.
- 가입 후 인증 정책: 로그인한 회원이 나중에 인증 가능. 전화번호 변경도 같은 보안 경로 사용.
- 허용할 웹 Origin / Android 패키지 / iOS Bundle ID: <기존 배포 설정에서 조사. 확인 불가하면 미설정으로 표시>
- ARS2FA 신청 상태·공개 사이트 키·비밀 키 저장 위치: <확인 가능한 범위에서만 조사. 비밀값은 읽거나 출력하지 말 것>

[기준 자료]
- https://github.com/okpojung/ars2fa/blob/feature/ars-engine-v1/docs/integrations/phone-verification/README.md
- 웹 위젯 코드: https://github.com/okpojung/ars2fa/blob/feature/ars-engine-v1/apps/frontend/public/widget.js
- 서버 검증: https://github.com/okpojung/ars2fa/blob/feature/ars-engine-v1/apps/backend/src/modules/ars-engine/widget.service.ts
- Flutter SDK 2.x: https://github.com/okpojung/ars_auth/blob/f8c85b4ce84e30ea1eec74198eab5c2e3131a01e/README.md (`main`은 구 1.x이므로 사용 금지)
- 기준 자료와 실제 현재 코드가 다르면 현재 구현·배포 상태를 다시 확인하고 차이를 보고할 것. 설치/회원가입 SDK의 다른 목적 API를 휴대폰 인증 결과로 오인하지 말 것.

[작업]
1. 먼저 대상 앱의 가입/로그인/회원 프로필/전화번호 저장 구조와 테스트·배포 방식을 읽는다. 변경 전 코드·스키마·운영 상태를 보존한다. 기존 전화번호가 '입력값'인지 '검증된 값'인지 식별한다. 기존 회원과 설정을 파괴하거나 임의로 모두 인증 완료 처리하지 않는다.
2. 웹이면 공개 siteKey + https://ars2fa.baro.me/widget.js를 사용한다. 버튼 클릭 중 ARS2FA.verify({siteKey,phone,purpose})를 바로 호출하고, VERIFIED 결과의 sessionId를 폼/요청에 포함한다. 번호를 변경하면 이전 sessionId를 버린다. 화면의 성공 표시만으로 회원 상태를 바꾸지 않는다. Flutter면 현재 ars_login SDK를 적용하고 성공 결과의 sessionId만 대상 서버에 넘긴다. 그 밖의 네이티브는 현재 API/SDK 적합성을 확인한 뒤 별도 통합한다.
3. 웹 서버에는 POST https://ars2fa.baro.me/v1/widget/verify (Authorization: Bearer <서버 비밀 API Key>, JSON {session_id,consume:true})를 호출하는 공통 함수를 만든다. HTTP 성공뿐 아니라 verified=true, status=VERIFIED, 응답 phone과 입력 번호 일치, verified_at 최근 15분 이내, 응답 origin과 해당 사이트의 예상 Origin 일치를 검사한다. API 오류, false, 만료, 이미 사용함, 다른 번호/Origin이면 무조건 실패한다. purpose는 클라이언트 표시값이므로 권한 근거가 아니다. 서버 비밀값을 브라우저·모바일 앱·로그·URL·Git에 넣지 않는다.
4. Flutter 서버는 등록된 mobile_app_name/client_platform/package_name 또는 bundle_id와 세션 생성에 사용한 동일한 API Key로 POST /v1/ars/sessions/status를 호출한다. status=VERIFIED, 서버 응답 phone/finished_at(최근 15분 이내)/세션 ID를 확인하고, 대상 앱 DB에서 providerSessionId 고유 제약 및 로컬 인증 시도·회원 바인딩으로 재사용을 막는다. 이 API에는 consume 기능이 없고 원래 하위 앱 ID도 응답하지 않으므로 앱별 전용 신청·키 또는 로컬 바인딩을 갖춘다. SDK 직결 키는 앱에서 추출될 수 있으니 위험을 숨기지 말고, 높은 보안 요구 시 백엔드 프록시 설계를 별도로 제안한다. 단말 결과 phone/success는 신뢰하지 않는다.
5. 가입 시 '지금 인증'을 택한 경우에만 서버 최종 검증 후 전화번호와 phoneVerifiedAt을 저장한다. '나중에 인증'은 가입을 완료하되 phoneVerifiedAt=null, UNVERIFIED 상태를 유지하고 프로필에 [휴대폰 인증] 진입점을 제공한다. 인증이 필요한 기능만 기존 정책대로 제한한다. 가입 후에는 로그인한 현재 회원, CSRF, 필요하면 최근 로그인/재인증을 확인한 후 새 번호를 검증하고 갱신한다. 기존 인증 번호는 새 인증 성공 전까지 유지한다. 중복 번호/계정 복구/탈퇴·재가입 정책은 대상 앱의 기존 규칙과 호환되게 한다.
6. ARS2FA 검증 결과가 소비된 뒤 로컬 DB 저장에 실패하면 재인증이 필요할 수 있음을 처리한다. 타임아웃·429·503·팝업 차단·권한 거부의 사용자 메시지와 재시도 UX를 만든다. 전화번호와 인증 세션 ID는 로그에 남기지 않거나 마스킹하고 보유 기간을 검토한다. 발신번호 확인을 법적 실명 인증 또는 발신번호 위조 불가능의 증거로 표현하지 않는다.
7. 테스트를 추가한다: 가입 즉시 성공/나중에 선택, 가입 후 성공/실패, 번호 변경·불일치, 다른 Origin/다른 회원, 만료/취소/반복 사용, 앱 결과 위조, 동시 제출, DB 실패 뒤 재시도, 키 누락/교체. 외부 ARS2FA는 테스트에서 모킹하고, 실제 통화는 테스트 계정·번호로 별도 확인한다. 기존 테스트·빌드를 실행한다.
8. 배포가 허용된 작업이라면 사전 백업·롤백을 확보하고 변경 범위만 반영한다. 실제 자격증명이 없으면 자리표시자 설정 파일만 만들고 '[blocked] 운영 사이트 키/서버 비밀 키 등록 및 실통화 검증'으로 정확히 표시한다. 질문은 필요한 입력이나 불가역적인 결정에 한정한다. 최종 보고에는 변경 파일/라우트/테스트 결과/운영 반영 여부/미검증 범위/롤백 경로를 분리한다.

[콘솔 준비]
ARS2FA 콘솔의 'API 신청·앱 설정'에서 WEB 사이트의 Origin을 등록·승인하고 공개 siteKey와 비밀 API Key를 준비한다. Flutter는 등록한 앱 이름·패키지/Bundle ID를 일치시킨다. 값 자체를 이 채팅에 적지 말고 비밀 관리 경로를 사용한다. 이 준비가 안 됐어도 대상 앱 코드·테스트·설정 템플릿은 먼저 완성한다.
```

## 사용법

1. 이 문서와 [적용 가이드](./README.md)의 GitHub 링크를 대상 앱 작업 대화에 붙여 넣습니다.
2. 대상 앱의 저장소를 열고 위 코드블록을 전달합니다. 웹/Flutter를 모르면 빈칸으로 두어도 됩니다.
3. 완료 보고에서 **가입 즉시 / 나중에 / 가입 후** 세 경로의 실제 테스트, 서버 재검증, 비밀 키 보관 위치(값 제외), 운영 미검증 항목을 확인합니다.

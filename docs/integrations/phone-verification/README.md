# 다른 앱에 발신 ARS 휴대폰 번호 인증 적용하기

이 문서는 **회원가입 중 인증**과 **가입 후 나중에 인증**을 다른 서비스에 붙이기 위한 재사용 가이드입니다. 대상 앱의 개발 AI에게 맡길 때는 [적용 프롬프트](./PROMPT.md)를 함께 전달하세요. 기준 구현: `ars2fa` 브랜치 `feature/ars-engine-v1`, 2026-11-20 확인. 실제 적용 전 현재 API·SDK·콘솔 화면을 다시 확인하세요.

## 1. 먼저 결정할 것

| 대상 | 인증 시작 | 최종 판정 | 권장 경로 |
| --- | --- | --- | --- |
| 웹사이트/모바일 웹 | 브라우저의 `ARS2FA.verify()` 팝업 | **대상 앱 서버**가 `POST /v1/widget/verify` 호출 | 아래 웹 통합 |
| Flutter Android/iOS | `ars_login` SDK가 전화 발신 | **대상 앱 서버**가 `POST /v1/ars/sessions/status` 호출 | 아래 Flutter 통합 |
| 그 밖의 네이티브 앱 | 플랫폼별 별도 통합 설계 | 서버에서 API 결과 재조회 | SDK를 그대로 쓸 수 있다고 가정하지 말 것 |

ARS2FA는 사용자가 **자신의 휴대폰으로 직접 전화를 걸게** 하고 통신사 기록으로 발신번호를 확인합니다. 이름·주민번호 등 법적 실명 확인이 아닙니다. 발신번호 조작이나 피싱 중계까지 완전히 막는다고 주장하지 마세요.

### 회원 상태 설계

- 회원가입 시 인증을 마쳤으면: **서버 검증 완료 후** 정규화한 번호와 `phoneVerifiedAt`(또는 기존 스키마의 동등한 필드)을 저장합니다.
- `나중에 인증`을 선택했으면: 가입은 허용하되 `phoneVerifiedAt = null`, 상태는 `UNVERIFIED`로 둡니다. 입력한 번호를 보관해야 한다면 `pendingPhone`처럼 인증된 번호와 구분합니다. 전화번호가 필수인 기능만 기존 정책에 따라 제한합니다.
- 가입 후 설정의 `[휴대폰 인증]`은 **로그인한 현재 회원만** 변경합니다. 기존 인증 번호가 있다면 새 인증이 성공하기 전까지 유지합니다. 실패·닫기·취소·시간 초과는 회원 정보를 변경하지 않습니다.
- 전화번호 변경은 인증과 별개의 민감 작업일 수 있습니다. 기존 로그인/재인증, CSRF, 중복 번호, 계정 복구 정책을 유지하세요.
- `verifiedPhone`과 `phoneVerifiedAt`을 브라우저/앱 요청값으로 직접 설정하지 마세요. ARS2FA의 서버 응답으로만 결정합니다.

## 2. 웹 앱: 준비

1. [ars2fa.baro.me](https://ars2fa.baro.me/)에서 회원으로 로그인하고 **API 신청·앱 설정 → 신규 API 신청**을 엽니다. 플랫폼은 **웹사이트 (팝업 위젯)**, 사이트의 실제 Origin(예: `https://www.example.com`)을 등록합니다. `www` 유무와 포트가 다르면 각각 등록합니다. 로컬 개발은 `http://localhost`/`http://127.0.0.1`만 허용됩니다.
2. 신청·웹 앱이 승인된 뒤 상세 화면의 웹 앱 설정에서 **허용 사이트**를 확인하고 공개 **사이트 키**(`pk_…`)를 발급합니다. 같은 신청의 **API Key** 섹션에서 비밀 API Key를 확인/발급합니다. 키 조회·재발급에는 콘솔의 휴대폰 인증 절차가 적용될 수 있습니다.
3. 사이트 키만 웹 코드에 넣습니다. **비밀 API Key는 대상 앱 서버의 비밀 저장소/환경 변수에만 보관**하고 프런트엔드, 저장소, 로그, URL에 넣지 않습니다. 키를 재발급하면 서버 설정도 함께 교체합니다. 앱별 전용 신청과 활성 키 1개 운영을 권장합니다. 위젯 세션은 시작할 때 선택된 키에 묶여 다른 활성 키로 조회하면 찾지 못할 수 있습니다.
4. 가입 폼과 로그인한 회원의 설정 화면 모두에 인증 시작 버튼을 마련합니다. 아래 두 흐름이 같은 서버 검증 함수를 재사용하도록 합니다.

### 기존 휴대폰 입력란을 사용하는 예시

`<script>`는 실제 사이트의 화면 하단에 한 번만 로드하세요. `verify()`는 클릭 처리 안에서 **바로** 호출해야 팝업 차단을 피할 수 있습니다. 아래 `SITE_KEY`는 공개 키의 자리표시자입니다.

```html
<input id="phone" type="tel" autocomplete="tel" placeholder="010-1234-5678">
<button id="verify-phone" type="button">휴대폰 인증</button>
<input id="ars2fa-session" name="ars2fa_session" type="hidden">
<p id="phone-status" role="status"></p>
<script src="https://ars2fa.baro.me/widget.js"></script>
<script>
  const phone = document.getElementById('phone');
  const session = document.getElementById('ars2fa-session');
  const status = document.getElementById('phone-status');
  const normalize = (s) => String(s).replace(/\D/g, '');
  phone.addEventListener('input', () => { session.value = ''; status.textContent = '번호가 바뀌었습니다. 다시 인증해 주세요.'; });
  document.getElementById('verify-phone').addEventListener('click', async () => {
    session.value = '';
    const requestedPhone = normalize(phone.value);
    // 가입 화면은 '회원가입', 가입 후 화면은 '휴대폰 번호 등록' 등으로 구분합니다.
    const result = await ARS2FA.verify({ siteKey: 'SITE_KEY', phone: phone.value, purpose: '회원가입' });
    if (result.status === 'VERIFIED' && result.sessionId && requestedPhone && requestedPhone === normalize(phone.value)) {
      session.value = result.sessionId;
      status.textContent = '통화 인증이 완료되었습니다. 저장 시 서버에서 최종 확인합니다.';
    } else {
      status.textContent = result.message || '인증되지 않았습니다. 다시 시도해 주세요.';
    }
  });
</script>
```

- 팝업 성공은 **화면 표시일 뿐 최종 인증 아님**. `ars2fa_session`과 입력 번호를 대상 앱 서버로 보내세요. 성공한 번호를 바꾸면 세션 ID를 지우고 다시 인증합니다. 위 예시는 가입 화면용이며 가입 후 화면은 목적 문구와 서버 엔드포인트를 바꾸어 재사용합니다.
- 위젯이 입력란과 버튼을 직접 그리도록 하려면 `ARS2FA.render('#target', {siteKey, onVerified, onReset})`도 가능합니다. 다만 기존 회원 전화번호 필드와의 일치·변경 감시를 설계하기 쉬운 방식은 위 예시입니다.
- PC에서는 QR → 휴대폰 통화 → PC에 표시된 코드를 휴대폰 키패드로 입력합니다. 휴대폰 브라우저의 같은 기기 흐름은 팝업에서 통화 버튼으로 진행합니다. 팝업 결과 `FAILED`, `EXPIRED`, `CLOSED`, `ERROR`는 모두 인증 실패로 취급합니다.

## 3. 웹 앱: 서버 최종 검증 (필수)

대상 앱 서버에서만 다음 요청을 보냅니다. **실제 비밀 키 값을 문서·코드·채팅에 넣지 마세요.**

```http
POST https://ars2fa.baro.me/v1/widget/verify
Authorization: Bearer <서버 전용 ARS2FA_API_KEY>
Content-Type: application/json

{"session_id":"ars_...","consume":true}
```

성공 시 응답의 주요 필드: `verified`, `status`, `phone`, `phone_masked`, `verified_at`, `origin`, `purpose`, `reason`. `verified=false`도 HTTP 200으로 올 수 있고, 재사용된 세션은 `reason=already_used`가 됩니다. 요청 오류·연결 실패도 모두 실패로 처리합니다.

서버 검증 함수의 필수 조건:

1. 대상 앱 입력 번호를 한국 휴대폰 형식으로 정규화·검증하고, **응답의 `phone`과 정확히 비교**합니다. `phone_masked`로 비교하지 않습니다.
2. `verified === true`, `status === 'VERIFIED'`, 유효한 `verified_at`, 허용한 시간(예: 최근 15분 이내), **예상한 Origin과 응답의 `origin` 일치**를 모두 확인합니다. 시간·Origin이 다르면 실패로 처리합니다. ARS2FA가 수신한 Origin은 등록된 사이트에 한정되지만, 결과 확인 API는 개별 Origin을 강제하지 않으므로 대상 앱 서버가 비교해야 합니다.
3. `purpose`는 표시용 클라이언트 입력값입니다. 가입/변경 권한을 판정하는 보안 근거로 사용하지 말고 대상 앱의 서버 세션/인증 상태를 사용합니다.
4. `consume: true`를 사용합니다. 호출 성공은 ARS2FA 측에서 **즉시 소비**되므로, 이후 대상 DB 저장이 실패하면 재시도에 새 ARS 인증이 필요할 수 있습니다. 로컬 작업의 검증/중복 확인을 먼저 하고, 재시도 UX를 준비합니다. 소비 후에도 대상 앱 DB에 세션 ID의 고유성·사용 기록을 남겨 이중 반영을 막습니다.
5. 가입 요청은 대상 앱의 기존 폼 검증·봇 방지·CSRF/가입 세션 정책을, 가입 후 요청은 로그인 확인·CSRF·현재 회원 ID·필요한 재인증을 적용합니다. 세션 ID를 단순히 입력받아 **다른 회원의 전화번호를 갱신하지 않습니다**.

언어 독립적인 의사코드:

```text
verifyPhone(sessionId, submittedPhone, expectedOrigin):
  assert validSignupOrAuthenticatedAccountContext()
  phone = normalizeAndValidateKoreanMobile(submittedPhone)
  assert sessionId matches /^ars_[A-Za-z0-9_-]{10,40}$/
  response = POST ARS2FA /v1/widget/verify with SERVER_SECRET and consume=true
  assert HTTP 200 && response.verified === true && response.status === 'VERIFIED'
  assert response.phone === phone && response.origin === expectedOrigin
  assert response.verified_at is valid, not future, and no older than 15 minutes
  assert sessionId was not applied to a different local request/account
  return { phone, verifiedAt: response.verified_at, providerSessionId: sessionId }
```

예시 라우트:

| 대상 앱의 라우트 | 처리 |
| --- | --- |
| `POST /signup` + `verify_now=true` | 기존 가입 검증 → 위 서버 검증 → 회원 생성과 인증 상태 저장. 실패 시 가입을 인증된 상태로 만들지 않음 |
| `POST /signup` + `verify_now=false` | 인증 세션을 사용하지 않고 회원 생성. `phoneVerifiedAt=null`; 휴대폰 의존 기능만 제한 |
| `POST /me/phone-verifications` | 로그인한 회원만 → 위 서버 검증 → **현재 회원**의 인증 번호·시각 갱신. 기존 번호는 성공 전 유지 |

대상 서비스의 DB에는 예를 들어 `verifiedPhone`, `phoneVerifiedAt`, `pendingPhone`(필요할 때만), `providerSessionId`(고유 인덱스 또는 인증 시도 이력)를 둡니다. 이미 쓰는 필드가 있으면 중복 생성하지 말고 기존 의미를 확인하세요. 번호 중복 허용/금지와 미인증 계정의 접근 범위는 서비스 정책에 따라 결정합니다.

## 4. Flutter 앱: SDK 경로

Flutter라면 [ars_auth 2.x SDK 설명서](https://github.com/okpojung/ars_auth/blob/f8c85b4ce84e30ea1eec74198eab5c2e3131a01e/README.md)를 먼저 읽습니다. **주의:** 2026-11-20 현재 `ars_auth`의 `main`은 구 1.x이며 이 API와 호환되지 않습니다. 아래처럼 2.x 커밋을 고정합니다. 새로운 버전으로 올릴 때는 API 호환성을 다시 검증하세요. 예시 의존성:

```yaml
dependencies:
  ars_login:
    git:
      url: https://github.com/okpojung/ars_auth.git
      ref: f8c85b4ce84e30ea1eec74198eab5c2e3131a01e
```

Android의 전화 권한·다이얼러, iOS의 `tel` 설정은 SDK 설명서대로 적용하세요. 가입 화면에서 번호를 **미리 입력받았다면** `expectedPhone`에 그 번호를 넣어 통화 발신번호와 비교할 수 있습니다. 번호 입력 없이 발신번호를 받는 방식이면 생략합니다. 어느 경우든 대상 앱 서버가 응답 번호를 최종 확인해야 합니다. 인증 버튼의 결과는 아래처럼 **세션 ID만** 대상 앱 서버에 전달합니다.

```dart
import 'package:ars_login/ars_login.dart';

final config = Ars2faConfig(
  apiKey: const String.fromEnvironment('ARS2FA_API_KEY'), // 앱에 포함되므로 추출 위험이 있습니다
  mobileAppName: '<신청 때 등록한 앱 이름>',
  packageName: '<Android 패키지명>',
  bundleId: '<iOS Bundle ID>',
  purpose: '회원가입',
  // expectedPhone: enteredPhone, // 가입 화면에서 번호를 먼저 입력받은 경우만
);
final result = await Ars2fa.authenticate(context, config);
if (result != null && result.success && result.sessionId != null) {
  // 대상 앱의 가입 또는 로그인 후 인증 API로 sessionId를 보냅니다.
  // result.phone / result.success 자체를 서버의 인증 판정으로 사용하지 않습니다.
}
```

대상 앱 서버는 **세션 생성에 사용한 것과 동일한 API Key**와 등록된 앱 식별값으로 아래를 호출합니다. 이 API는 웹 `widget/verify`와 달리 **소비(consume) 기능이 없습니다**. 따라서 대상 앱의 인증 시도/회원과 세션 ID를 결합하고 DB 고유 제약으로 재사용을 막아야 합니다. API 응답은 키에 속한 세션인지 검사하지만 원래 어떤 하위 앱에서 시작했는지 별도로 되돌려 주지 않으므로, 앱별 전용 신청·키 또는 신뢰할 수 있는 로컬 인증 시도 바인딩이 필요합니다.

```http
POST https://ars2fa.baro.me/v1/ars/sessions/status
Authorization: Bearer <세션 생성에 사용한 동일한 ARS2FA_API_KEY>
Content-Type: application/json

{"mobile_app_name":"<등록된 앱 이름>","client_platform":"ANDROID","package_name":"<등록된 패키지명>","session_id":"ars_..."}
```

iOS는 `client_platform: "IOS"`와 `bundle_id`를 사용합니다. 서버 응답의 `status === 'VERIFIED'`, `phone`, 최근 15분 이내의 유효한 `finished_at`, 세션 ID와 로컬 인증 시도 바인딩을 확인하고 가입 또는 현재 회원의 번호에만 반영하세요. 단말에서 보낸 `phone`/`success`는 신뢰하지 않습니다. `expectedPhone`을 썼다면 응답 번호와도 비교합니다.

**키 보안 한계:** 현재 SDK는 앱에서 ARS2FA API를 직접 호출하므로 앱 빌드에 들어간 키는 추출될 수 있습니다. `String.fromEnvironment`는 소스 노출을 줄일 뿐 런타임 비밀 보관 수단이 아닙니다. 높은 보안이 필요하면 대상 앱 서버가 세션 생성·조회까지 맡는 별도 백엔드 프록시 설계를 검토하고, 앱 위조 방지(Play Integrity/App Attest)·한도·모니터링을 함께 적용하세요. 이 문서는 그 프록시가 이미 구현됐다고 가정하지 않습니다.

## 5. 완료 기준과 문제 해결

실통화는 테스트 계정·테스트 전화번호로 수행하고, 운영 회원 데이터에 무단 변경을 만들지 않습니다.

- 가입 중 성공, 가입 중 `나중에` 선택, 가입 후 성공, 번호 변경 실패 시 기존 번호 유지.
- 잘못된/변경된 번호, 다른 Origin, 만료·취소·팝업 닫힘, 1회용 세션 재사용, 임의 세션 ID, 다른 계정의 세션을 모두 거부.
- 동시 가입/동시 번호 변경, DB 실패 뒤 재시도, 네트워크 오류·429·503, API Key 교체를 시험.
- Flutter는 앱 결과 위조와 동일 세션 재사용이 서버에서 거부되는지 시험.

| 증상 | 확인할 것 |
| --- | --- |
| 팝업이 열리지 않음 | `verify()`가 클릭 핸들러에서 바로 호출되는지, 브라우저 팝업 차단 여부 |
| `ORIGIN_NOT_ALLOWED` | 등록한 Origin의 `https`, `www`, 포트가 실제 페이지와 같은지 |
| `INVALID_SITE_KEY` / `SITE_NOT_APPROVED` | 공개 사이트 키, 웹 앱·신청 승인 상태 |
| `UNAUTHORIZED_API_KEY` / `API_KEY_DISABLED` | 서버 비밀 키의 승인·활성 상태, 재발급 후 교체 여부 |
| `verified=false`, `already_used` | 실패/미완료 세션 또는 이미 소비한 결과. 새 인증 시작 |
| `phone_mismatch` | 실제 발신번호와 입력 번호가 다른지, 번호 정규화가 같은지 |
| `429` / `503` | 요청 한도 또는 회선 준비 실패. 사용자에게 재시도 안내, 무한 재시도 금지 |

원본 구현: [웹 위젯](../../../apps/frontend/public/widget.js), [웹 API](../../../apps/backend/src/modules/ars-engine/widget.controller.ts), [검증 로직](../../../apps/backend/src/modules/ars-engine/widget.service.ts), [앱 세션 API](../../../apps/backend/src/modules/ars-engine/ars-engine.controller.ts), [앱 인증 서비스](../../../apps/backend/src/modules/ars-engine/ars-session.service.ts). 실제 운영 화면의 자세한 API 예시는 [ARS2FA 개발자 가이드](https://ars2fa.baro.me/docs)에서도 확인할 수 있습니다(로그인 필요).

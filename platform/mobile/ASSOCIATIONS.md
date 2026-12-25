# COJAM 스테이징 앱과 패스키 연결

스테이징 주소는 `https://cojam-daily-qa-6h.onrender.com`, 두 앱의 ID는 `app.cojam.daily.qa`다. 서버는 이 호스트와 앱 ID 조합만 허용한다. 각 플랫폼의 서명 정보가 없거나 형식이 맞지 않으면 해당 경로는 404를 반환한다. 웹 로그인과 예측 기능은 계속 사용할 수 있다.

## 배포 전 설정

아래 값은 스테이징 웹 서비스의 **런타임 환경 변수**로 설정한다. 모바일 앱에 서명하는 개인 키나 비밀번호는 서버에 넣지 않는다.

| 환경 변수 | 필요한 값 | 공개할 경로 |
| --- | --- | --- |
| `QA_IOS_TEAM_ID` | 서명된 앱의 `application-identifier`에서 첫 점 앞의 영문 대문자와 숫자 10자리. 보통 Apple Team ID와 같다. | `/.well-known/apple-app-site-association` |
| `QA_ANDROID_SHA256_CERT_FINGERPRINTS` | 실제 배포본에 서명한 인증서의 SHA-256 지문. 두 자리 16진수 32개를 콜론으로 구분한다. 인증서 교체 기간에는 승인한 지문을 쉼표로 구분할 수 있다. | `/.well-known/assetlinks.json` |

- **iOS**에서 Associated Domains 권한을 활성화하고 서명된 앱에 `webcredentials:cojam-daily-qa-6h.onrender.com`이 포함됐는지 확인한다. 앱 ID 앞부분과 서버의 값이 정확히 같아야 한다. 구형 Apple 계정의 App ID 접두사는 Team ID와 다를 수 있다.
- **Android**에서 Play 앱 서명을 사용하면 Play Console의 앱 서명 인증서 지문을 사용한다. 업로드 키와 앱 서명 키가 다를 수 있다. 직접 배포한 QA APK는 `apksigner verify --print-certs`로 최종 서명 인증서를 확인한다. 임의의 개발용 인증서를 추가하면 그 인증서로 서명한 앱도 로그인 자격 증명에 접근할 수 있으므로 신뢰하는 QA 서명만 승인한다.
- **Privy**에서 같은 프로젝트의 패스키와 허용된 웹 출처를 확인한다. 해당 서비스의 RP ID와 앱에서 실제로 여는 호스트가 일치해야 한다. 등록 시 웹과 앱이 같은 계정에 연결되는지 확인한다. 운영 도메인으로 바뀌면 QA 전용 패스키를 그대로 사용할 수 있다고 가정하지 않는다.

## 검증 절차

1. 저장소 루트에서 `node --test platform/staging/mobile-associations.test.mjs platform/staging/security.test.mjs platform/staging/hardening.test.mjs`를 실행한다.
2. 설정을 반영한 뒤 위 두 URL을 HTTPS GET으로 조회한다. 인증과 리디렉션 없이 HTTP 200과 `application/json`이 와야 한다. 미설정 플랫폼은 404가 정상이다. Apple의 `webcredentials.apps`와 Android의 `delegate_permission/common.get_login_creds` 값이 서명된 앱과 일치하는지 확인한다. 다른 링크 처리 권한은 요청하지 않는다.
3. Apple과 Google의 연결 정보 캐시가 갱신된 뒤 서명된 앱을 실기기에 새로 설치한다. 동일한 QA 계정에서 기존 로그인, 패스키 추가, 로그아웃, 패스키 재로그인을 차례로 확인한다. 기존 계정의 기록이 유지되고, 취소하거나 지원되지 않는 기기에서도 기존 로그인 수단을 쓸 수 있어야 한다.
4. 브라우저와 앱 내 웹뷰는 별도의 세션을 사용한다. 브라우저에서 로그인한 결과가 앱으로 자동 전달된다고 가정하지 않는다. 앱의 생체 인증이나 서명 정보만으로 서버 인증을 생략하지 않는다.

운영 전환 시에는 별도의 운영 호스트, 앱 ID, 운영 서명과 계정 복구 절차를 검토한다. 이 QA 설정을 운영에 복사하지 않는다.

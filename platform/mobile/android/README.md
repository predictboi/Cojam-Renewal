# COJAM Android QA

앱 ID는 `app.cojam.daily.qa`, 표시 버전은 `1.6.0-qa`다. Android 9(API 28) 이상에서 스테이징을 사용한다. 이 프로젝트에는 운영 빌드와 운영 서명 설정이 없다.

## 실행과 테스트

JDK 21, Android SDK Platform 36, Build Tools 35.0.0과 Android Platform Tools가 있는 환경에서 이 폴더를 Android Studio로 열거나 아래 명령을 실행한다. SDK 위치는 `ANDROID_HOME` 또는 로컬 `local.properties`로 설정한다.

```sh
./gradlew :app:testDebugUnitTest :app:lintDebug :app:assembleDebug :app:bundleRelease
adb install -r app/build/outputs/apk/debug/app-debug.apk
```

- `app/build/outputs/apk/debug/app-debug.apk`는 QA 기기에 설치하는 디버그 서명본이다.
- `app/build/outputs/bundle/release/app-release.aab`는 서명하지 않은 QA 번들이다. 기기에 직접 설치하거나 운영 스토어에 제출하지 않는다.
- `COJAM_PUBLIC_TEST_FEED`에 스테이징의 공개 `/topics/round.json` 파일 경로를 지정하면 실데이터 형식 테스트도 실행한다. 일반 단위 테스트는 오프라인에서 실행할 수 있다.

## 사용 방법

앱은 `https://cojam-daily-qa-6h.onrender.com/login?topics=1`로 시작한다. 기존 웹 로그인을 이용하고 로그인 후 `/?topics=1`로 이동한다. 뒤로 가기는 웹 기록이 있을 때 이전 페이지로 이동한다. 로그인 정보는 WebView의 사이트 저장소에 남는다. 기기 기본 브라우저와는 세션이 분리된다.

상단 **오늘의 문제**를 누르면 별도 Android 화면에서 다섯 문제를 옆으로 넘겨 읽을 수 있다. 첫 조회에 성공하면 최신 다섯 문제를 오프라인으로 읽을 수 있다. **저장함**은 이 기기에 100개까지 저장한다. 저장함이 가득 찬 경우 기존 문제를 직접 해제한 뒤 새 문제를 저장한다. 일부 자료를 읽을 수 없는 경우 원본을 덮어쓰지 않고 읽기 전용으로 전환한다. 앱을 쓰는 계정이 바뀌어도 공개 문제는 기기에 남는다. 저장함에서 새로고침하면 현재 카드와 날짜가 같은 저장 문제의 확정 결과와 공개된 AI 브리핑을 갱신한다. 공유는 Android 공유 시트를 열고 공개 문제와 링크만 전달한다. 실제 예측은 코잼으로 돌아가서 한다.

기본 언어는 Android 설정을 따르며 한국어, 영어, 일본어, 베트남어를 지원한다. Android 13부터 앱별 언어를 설정할 수 있다. 웹의 언어 선택은 별도로 유지된다.

## 패스키와 권한

- WebView의 최상위 이동은 같은 HTTPS 호스트로 제한한다. 외부 링크는 사용자 동작과 확인을 거쳐 브라우저로 연다. 임의의 JavaScript 브리지를 설치하지 않는다.
- 스테이징이 실제 QA 서명 인증서의 SHA-256 지문을 `/.well-known/assetlinks.json`에 게시해야 한다. 서버 설정은 `QA_ANDROID_SHA256_CERT_FINGERPRINTS`이고 관계는 `delegate_permission/common.get_login_creds`다. 서명 키는 서버에 보내지 않는다. Play App Signing 사용 시 설치본의 앱 서명 인증서를 쓴다.
- 패스키가 지원되고 패키지, 지문, 관계가 일치할 때만 WebKit의 앱용 WebAuthn을 켜고 `CojamPasskeys/1`을 전달한다. 웹과 Privy의 동일 도메인 패스키 설정도 필요하다. 검증 실패나 지연 시 상단 지구본을 탭해 기본 브라우저에서 별도로 로그인할 수 있다. 앱에 브라우저의 로그인 정보가 전달되지 않는다.
- QR 카메라는 코잼 출처에서 영상만 요청할 때만 Android 런타임 권한을 확인한다. 파일 선택은 기기에서 사용자가 고른 이미지 한 장만 허용한다. 마이크와 전체 사진 접근 권한을 요구하지 않는다.
- 네이티브 푸시, 외부 지갑 앱으로의 전환과 복귀, 운영 배포, 스토어 등록은 이 QA 빌드의 범위에 포함되지 않는다.

## 실기기 확인 항목

1. 서명 지문을 연결한 QA 기기에서 패스키 등록, 로그아웃, 재로그인, 취소 후 이메일 로그인을 확인한다. 지문이 다른 기기에서 브라우저 대체 경로를 확인한다.
2. 로그인 후 오늘의 문제와 앱 사이를 이동하며 세션 유지, 화면 회전, 폴더블 펼침, 글자 크기 확대, 키보드와 뒤로 가기를 확인한다.
3. 저장한 문제를 비행기 모드에서 읽고, 네트워크를 복구한 뒤 해당 문제의 결과를 갱신한다.
4. QR 촬영 권한 거부와 허용, 사진 한 장 선택 후 취소, 외부 링크 열기 및 앱 복귀를 확인한다.

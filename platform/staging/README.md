# COJAM · OKX 스테이징

이 브랜치는 1회성 테스트만 실행한다. 웹 요청으로는 Claude를 호출하거나 지급을 시작할 수 없다. VITE_QA_ROUND=1과 모의 지갑을 사용하는 웹 앱, 테스트용 EVM, OKX 공개 시세, Claude Messages API를 연결한다. 사용자 지갑이나 운영 DB는 연결하지 않는다.

## 실행 순서

1. 전용 서비스에서 QA_RUN_ID(예시 okx-trial-01), QA_START_BEFORE(시작 허용 기한, 밀리초, 24시간 이내), QA_KV_HOST(같은 리전의 내부 Key Value 호스트), AI_MODEL(claude-opus-5-5)과 서버 비밀값 ANTHROPIC_API_KEY를 설정한다. 다른 서비스 ID로는 실행을 거부한다. 기존 QA_SNAPSHOT은 사용하지 않는다.
2. Redis의 SET NX 잠금으로 한 실행만 허용한다. 각 시점의 검증 자료와 테스트 지급 내역을 7일간 저장한다. 무료 Key Value는 영구 보관용이 아니다. 재시작 시 완료된 결과를 복구한다. 진행 중 EVM 자체가 사라지면 중복 지급 방지를 위해 재발행하지 않는다.
3. OKX BTC·ETH·SOL·XRP·DOGE 현물 USDT의 최근 확정 1분봉으로 3개 후보 가격을 만든다. Claude가 종목별 기준가를 선택하고 3개 언어로 질문을 작성한다. 종목과 숫자, 질문 방향, 구조를 검사한 뒤 계약에 게시한다.
4. 게시 후 약 4~5분간 참여를 받는다. 지갑 30개가 150건에 서명한다. 마감 시각에 시작하는 OKX 1분봉이 닫히면 원본 시작 시각·확정 플래그·가격 범위·거래량을 검사한다. history-candles 응답을 사용할 수 없으면 동일 거래소 candles에서 정확히 같은 분을 확인한다. 다른 분의 가격, 진행 중 봉, 수동 가격 입력은 허용하지 않는다.
5. Claude가 실제 종가와 정답을 반환한다. 서버는 소수점 이하 12자리 정수 연산으로 독립 검증한다. 종가가 기준가를 초과해야 예, 동률은 아니요다. 불일치 시 지급하지 않는다.
6. Hardhat 31337에서 CojamPredict와 CojamToken의 정산·초대·주간 상금 지급을 실행한다. 출제·마감·관측은 현실 시각이며 계약 내부의 하루 단위 경계, 최소 판정 간격, 이의 기간, 주간 정산 대기는 가속한다. 브라우저의 방문자 선택은 모의 잔액에만 반영한다.
7. /status.json은 진행 단계, /round.json은 게시된 문항, /audit.json은 완료 후 테스트 계정별 영수증과 판정 근거를 제공한다. 테스트 키는 저장하지 않는다. 정산 보류 시 원인 확인 없이 같은 실행을 재처리하지 않는다.

## 개발 검사

저장소 루트에서 Node 24로 실행한다. 테스트는 가상의 AI 응답과 로컬 EVM을 사용한다.

```sh
npm --prefix platform/staging ci --ignore-scripts
npm --prefix contracts ci --ignore-scripts
(cd contracts && npx hardhat compile --config hardhat.staging.config.js)
node --test platform/staging/automation.test.mjs
npm --prefix platform/app ci --ignore-scripts
VITE_QA_ROUND=1 VITE_API_MOCK=1 VITE_WALLET_MOCK=1 VITE_NETWORK=local npm --prefix platform/app run build:mock
```

기존 6시간 리허설의 prices.py, feed.py, evm/audit.py와 round.json은 이전 검증 재현용이며 자동화 서버가 읽지 않는다.

## 분리된 출제 서비스로 통합 검증

웹 서비스에 Claude 환경 그룹이 없을 때에만 별도 출제 서비스와 연결하는 테스트 어댑터를 사용한다. QA_RELAY_PUBLIC_KEY는 해당 실행 전용 Ed25519 공개키다. 테스트 실행기가 /qa/model-input에서 대기 중인 요청을 읽고 Claude가 연결된 Render 테스트 빌드에서 모델을 호출한다. 실행기에서 자동 서명한 응답은 /qa/model-result로 한 번만 전송한다. 실행 번호, 단계, 난수, 제한 시간, 서명과 모델을 검사한다. 결과 가격과 정답은 서버에서 별도로 검산한다. 이 경로는 내부 실행기의 도움이 필요하며 운영에 사용하지 않는다. 직접 연결된 경우 서버가 Claude Messages API를 호출하고 서명 수신 경로는 활성화되지 않는다.

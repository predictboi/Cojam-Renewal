# COJAM 데일리 스테이징

이 브랜치에서만 쓰는 2026년 12월 18일 테스트다. 운영 앱에 이 날짜나 시간을 적용하지 않는다.

- 한국 시간 오전 6시 16분 51초부터 낮 12시 16분 51초까지 6시간이다. 화면의 남은 시간은 테스트 시작 시점부터 계산한다. 배포 후 추가로 6시간을 주지 않는다.
- 최초 기준가는 요청 직전 완료된 오전 6시 15분 바이낸스 USDT 현물 1분봉 종가다. 낮 12시 17분부터 12시 18분 직전까지 거래된 1분봉 종가가 기준가를 초과하면 예, 같거나 낮으면 아니요다. OKX 같은 분의 종가와 0.5% 넘게 차이가 나거나 자료가 없다면 보류한다.
- 화면은 30개 테스트 지갑의 투표 분포를 읽는다. 방문자가 누른 답은 해당 브라우저에만 저장된다. 실제 지갑, 입금, 사용자 가입, 지급 API를 연결하지 않는다. 접속용 웹 서비스에는 Claude 키를 제공하지 않는다.
- 출제 검증은 별도 Render 테스트 서비스에서 진행한다. 운영용 24시간 검사는 그대로 유지한다. 이 라운드의 숫자와 판정 방법은 투표 전에 고정되고, AI 문구 검수는 별개다. 최종 가격은 두 거래소에서 확인한다.
- 지갑 테스트는 체인 31337에서만 실행한다. UTC 자정 마감에 맞추기 위해 체인 시각에 -11,811초를 적용했다. 정정 대기, 주간 정산과 스테이킹은 테스트 체인에서 시간을 가속한다. 네트워크 배포나 실제 자산 이전은 하지 않는다.

## 웹 앱 빌드

Node.js 24에서 저장소 루트 기준으로 실행한다. 자동 배포는 꺼둔다.

```sh
npm --prefix platform/app ci --ignore-scripts --no-audit --no-fund
VITE_API_MOCK=1 VITE_WALLET_MOCK=1 VITE_QA_ROUND=1 VITE_NETWORK=local npm --prefix platform/app run build:mock
QA_PRICE_FEED=1 node platform/staging/serve.mjs platform/app/dist
```

공개 응답은 앱 정적 파일과 읽기 전용 /round.json, /healthz뿐이다. 실제 데이터베이스, 블록체인 RPC, 키 관리 경로는 제공하지 않는다. 시세 조회가 실패하면 마감 상태를 유지하고 재시도한다.

## 격리된 테스트

```sh
cd contracts
npm ci
npx hardhat compile --config hardhat.staging.config.js
node scenarios/round.cjs dry
```

dry 모드는 임의의 정답으로 전체 흐름을 확인한다. watch 모드는 이 라운드의 투표 시간에만 실행할 수 있다. 위 테스트는 실제 토큰이나 유료 API에 연결하지 않는다. API 통합 테스트에는 별도 임시 PostgreSQL과 컴파일한 계약이 필요하다. 프로덕션 데이터베이스를 사용하면 안 된다.

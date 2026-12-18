# COJAM · 국제 이슈 데일리 스테이징

## 현재 실행 경로

`QA_SCHEDULE=daily-v1` 서비스에서 기존 OKX 라운드가 열려 있으면 해당 정산만 기존 DB에서 마친다. 12월 18일의 별도 주제 검수판은 `/?topics=1&lang=ko`로 연다. 19일 00시 한국 시간부터 `/round.json`도 매일 새 세계 이슈 5문제를 제공한다. 별도 엔진은 `/var/data/world-v1.sqlite`를 쓴다. KST 자정마다 새 세트를 준비하며 참여는 당일 23시 59분까지다. 다음 날 결과를 기다리는 동안에도 새 라운드는 열린다.

1. 서버는 허용된 도메인에서 일정과 기준 자료를 받아 5개 분야별 후보를 만든다. Claude는 경기, 통화, 기준치와 관측 시점 후보 중에서 선택하고 3개 언어로 주제 문구를 쓴다. 날짜, 출처, 수치, 방향 및 동률 조건은 서버가 고정한 문형으로 렌더링한다. 투표가 시작되면 조건은 변경하지 않는다.
2. 스포츠는 ESPN 경기 ID와 최종 상태를 검사한다. NHL은 리그 공식 점수와 ESPN이 일치해야 한다. EPL은 무승부 시 아니요다. 경제는 연준 공식 회의 일정과 성명 또는 ECB 고시와 Frankfurter의 같은 날짜 ECB 전재 값을 사용한다. 전재 값은 같은 원자료다.
3. 정치 문항은 영국 하원 기록 표결 건수나 백악관 Presidential Actions 발행 건을 기준으로 한다. 빈 피드만으로 아니요를 확정하지 않는다. 글로벌 분야는 NOAA의 확정 관측 자료, 또는 국제 이슈 관련 영어 위키백과 문서의 비봇 조회 수를 사용한다. 기술·문화·스포츠·경제·정치 관심도도 Wikimedia 조회 수라고 명시한다. 조회 수는 여론조사나 실제 사건의 결과와 다르다. 암호화폐는 OKX 확정봉을 쓰며 한 세트에 최대 한 문제다.
4. 판정은 문항별 확인 예정 시각부터 자료를 모으고 다섯 결과가 준비되면 Claude가 일괄 판정한다. 서버 검산과 일치할 때만 Hardhat 테스트 정산을 실행한다. 자료 지연 시 15분마다 최대 48시간 재확인하며 출처 충돌이나 모델 판정 불일치는 보류한다. 장기 보류 라운드는 수동 검토가 필요하다. 각 라운드를 격리된 테스트 EVM에서 재구성하고 게시 해시, 투표 해시와 영수증을 대조한다. 테스트 지갑과 앱 방문자의 브라우저 데모 잔액은 별도다.
5. `/topics/history.json`과 `/topics/{round,status,audit}/world-YYYY-MM-DD.json`에서 기록을 볼 수 있다. 이전 날짜의 판정은 `/?round=world-YYYY-MM-DD&lang=ko`로 연다. 검수용 과거 재연은 12월 16일 공개 기록을 사용한다. `/topics/replay.json`에는 실제 처리 시각이 기록되며 해당 날짜에 실시간으로 참여한 기록이 아니다. QA 시드와 Claude 키는 공개하지 않는다.
6. `node --test platform/staging/*.test.mjs`로 회귀 검사를 실행한다. `render.daily-staging.yaml`의 배포는 수동이며 서비스가 재시작되는 동안 잠시 접근이 중단될 수 있다.

---

## 이전 버전의 검증 경로

# COJAM · OKX 스테이징

## 매일 자동 실행

`render.daily-staging.yaml`은 COJAM Staging의 cojam-daily-qa-6h 한 곳에만 적용한다. QA_SCHEDULE=daily-v1일 때 웹 프로세스가 독립적으로 실행되며 외부 호출과 서명 릴레이는 필요 없다. cojam-ai-staging에서 ANTHROPIC_API_KEY를 가져온다. 서비스 ID, staging 브랜치, 모델, 디스크 마운트 확인에 실패하면 기동하지 않는다. 예약을 중단하려면 Render에서 이 테스트 서비스를 일시 중지한다. 재시작할 때 디스크를 유지한다.

- 디스크 최초 기동 때만 1~2분간 실시간 예비 라운드를 실행한다. 정산 후 20초를 기다려 한국 날짜별 정규 라운드를 시작한다. 매일 23시 59분에 마감하고 자정 이후 해당 1분봉을 확인한다. 당일 마감까지 6분 미만이면 다음 날짜를 기다린다.
- 서버가 OKX 확정봉을 확인하고 Claude가 3개 언어로 출제한다. 참여 마감 후 Claude가 판정하면 서버가 별도로 검산한다. Claude 호출은 정상 시 라운드당 두 번이며 실패 시 출제와 판정 각각 최대 세 번까지 시도한다. 불일치한 판정은 즉시 보류한다. 보류된 건은 지급하지 않으며 다음 날짜는 독립적으로 진행한다.
- /var/data/cojam-qa.sqlite에 단계, 호출 횟수, 투표 및 영수증을 기록한다. 중단되면 실행 중인 테스트 전용 지갑을 복원하고 격리된 Hardhat 계약을 재구성한다. 게시 및 투표 기록 일치를 확인한 뒤 이어서 실행한다. 종료 시 지갑 생성용 시드는 행에서 제거한다. 디스크를 삭제하면 기록과 중복 방지 정보도 사라진다.
- 매회 새 테스트 지갑 30개, 서명 투표 150건, 가속된 테스트 주간 상금을 검증한다. 이월 잔액은 없다. 앱 방문자의 선택은 브라우저 데모에만 반영된다.
- /history.json은 최근 31회 상태, /status.json은 현재 처리 단계, /round.json은 화면에 보이는 라운드, /audit.json은 마지막 지급 영수증이다. 모두 조회 전용이다. 앱은 기존 라운드 정산 후 새 라운드가 열리면 자동으로 갱신한다.
- 로컬 회귀 검사 명령은 `node --test platform/staging/*.test.mjs`다. 외부 API는 고정 응답으로 대체하고 실제 Hardhat 계약을 검증한다.

## 이전 단발성 테스트 모드

QA_SCHEDULE이 없는 이전 검증 환경의 동작이다. 웹 요청으로는 Claude를 호출하거나 지급을 시작할 수 없다. VITE_QA_ROUND=1과 모의 지갑을 사용하는 웹 앱, 테스트용 EVM, OKX 공개 시세, Claude Messages API를 연결한다. 사용자 지갑이나 운영 DB는 연결하지 않는다.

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

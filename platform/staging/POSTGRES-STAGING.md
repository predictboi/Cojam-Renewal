# COJAM 스테이징 원장 전환

대상은 싱가포르의 COJAM / Staging 환경이다. 기존 공개 주소와 패스키의 출처, 원본 디스크를 유지한다. 운영 서비스에는 적용하지 않는다.

## 전환 순서

1. GitHub staging의 `render.pg-staging.yaml`을 별도 Blueprint로 검토한다. 자동 동기화와 자동 배포는 끈다. 추가 대상은 외부 접속을 차단한 PostgreSQL 17 1GB, 내부 API, 정산 워커 1개씩이다. 기존 리소스 수정·교체·삭제가 있으면 적용하지 않는다. 비용 승인 후 새 리소스를 생성한다.
2. API는 새 DB가 비어 있는 동안 내부 포트에서 503으로 대기한다. 워커는 검증 완료와 활성화 전까지 원장을 변경하지 않는다. 기존 주소가 정상이고 새 API와 워커의 빌드가 완료되었는지 확인한다. API가 기존 운영자 설정과 웹 검증 변수를 참조할 수 있어야 한다. 비밀값을 복사하거나 로그에 기록하지 않는다.
3. 최초 전환에 앞서 현재 정산과 진행 중인 플래시 거래가 없는 시간대를 고른다. 원본 볼륨의 복구 지점, 기존 배포 버전과 공개 원장 집계를 기록한다. 설정 전까지 기존 서비스의 자동 배포를 계속 끈다. 기존 디스크를 그대로 보존한다. 최초 한 번은 Render가 기존 인스턴스를 먼저 중지하고 디스크를 다시 연결하므로 일시적인 접속 중단이 생길 수 있다.
4. 새 리소스의 실제 이름을 대조하고 기존 `render.daily-staging.yaml`의 기존 서비스 envVars에 아래 항목을 추가한다. 원본 서비스 ID와 디스크가 그대로인 변경 계획만 적용한다. 빌드 중에는 기존 unset 목록에 DATABASE_URL과 QA_PROXY_KEY를 추가한다. 시작 명령은 기존 serve.mjs를 사용한다.

```yaml
- key: COJAM_ROLE
  value: gateway
- key: QA_MIGRATE
  value: once
- key: DATABASE_URL
  fromDatabase:
    name: cojam-ledger-staging
    property: connectionString
- key: QA_API_TARGET
  fromService:
    type: pserv
    name: cojam-api-staging
    property: hostport
- key: QA_PROXY_KEY
  fromService:
    type: pserv
    name: cojam-api-staging
    envVarKey: QA_PROXY_KEY
```

5. 새 게이트웨이가 원본 SQLite 4개를 읽기 전용으로 열어 무결성, 테이블, 열, 행별 해시, 건수와 자동 증가 키를 대조한다. 전체 트랜잭션을 한 번 취소한 뒤 디스크에 전환 표식을 남기고 같은 검증으로 다시 가져온다. 기존 지급 트리거는 복사 이후에 설치한다. API가 정상 응답한 후에만 정산을 활성화한다. 같은 원본과 DB로 재시작하면 이전을 반복하지 않는다.
6. 공개 `/healthz`, `/qa/release.json`, `/qa/extra/status`, `/topics/history.json`, 운영자 알림을 확인한다. storage가 postgresql이고 settlement.healthy가 true여야 한다. 전환 전과 비교할 때 진행 중이던 정상 정산은 분리한다. 데일리 제출, 완료 보너스, 적중 지급, 문제별 영수증과 중복 여부를 대조한다. 배포 중 요청을 연속 조회하고 API의 engine과 정산의 build가 각각 전환되는지 확인한다.
7. 이후 백엔드 배포는 새 API와 워커를 각각 교체한다. 게이트웨이와 원본 디스크는 재배포하지 않는다. 워커는 직접 PostgreSQL 세션의 advisory lock을 사용한다. 트랜잭션 풀러를 앞에 두지 않는다. 이전 리더가 작업을 마치고 연결을 닫아야 대기 워커가 지급한다. API는 기존 연결을 비우고 종료한다. 롤링 배포 중에는 양쪽 버전에서 호환되는 스키마만 사용한다.
8. 다음 점검 때 게이트웨이의 일회성 이전 옵션과 DB 접속 권한을 제거하고 새 API의 빈 DB 대기 옵션도 해제한다. Render에서 Blueprint 항목을 생략해도 기존 환경 변수가 남을 수 있으므로 삭제를 확인한다. 게이트웨이 자체나 단일 DB 장애에는 별도 복구가 필요하다.

## 중단 시 복구

- 디스크 표식 생성 전 검증 실패 시 PostgreSQL 변경은 취소된다. 이전 서비스를 그대로 재개하기 전에 DB에 활성화 기록이 없는지 확인한다.
- 디스크 표식과 DB 원본 식별자가 일치하지 않으면 자동으로 중단한다. 표식을 지우거나 구버전 SQLite 서비스로 되돌리지 않는다. 원본과 새 DB의 커밋 상태부터 확인한다.
- 활성화 후에는 PostgreSQL이 기준 원장이다. API와 워커는 직전 호환 버전으로만 되돌린다. SQLite의 오래된 잔액을 다시 승인하거나 지급을 수동으로 반복하지 않는다. 세션 단절 시 워커는 종료하고 새 세션에서 영수증을 재검증한다.
- 첫 이전은 원본 전체를 메모리로 읽는다. 검증 대상이 큰 경우 전환 전 메모리 및 디스크 여유 공간을 확인한다. 현재 동기식 DB 호환 계층은 프로세스당 연결 1개로 거래 경계를 유지한다. 대규모 동시 접속 성능, DB 고가용성, 외부 가격 공급자와 새 AI 판정은 로컬 교체 시험의 범위에 포함되지 않는다.

## 로컬 교체 시험

Node 24, 준비된 스테이징 의존성 및 앱 빌드, 테스트 전용 PostgreSQL 17의 로컬 소켓이 필요하다. 테스트 계정에 임시 DB 생성 권한이 있어야 한다. 공유 DB 주소는 사용하지 않는다. 실행할 때마다 격리된 임시 DB를 생성한다. 클러스터는 시험 전용으로 사용하고 종료 후 폐기한다.

```sh
cd platform/staging
node --test --test-concurrency=2 *.test.mjs
COJAM_TEST_DATABASE_URL='postgresql://localhost/postgres?host=%2Ftmp%2Fpg-socket' node pg/verify.mjs
```

모의 원장에 손상 데이터를 넣어 가져오기 전체 취소를 확인한 뒤 실제 게이트웨이, API 2개, 정산 프로세스 2개와 로컬 라우터를 실행한다. 원장 이전, 대기 서버 쓰기 차단, 재이전 거부, 순차 종료, 연속 HTTP 응답과 거래별 금액·시각의 동일성을 검증한다. 외부 로그인이나 실제 사용자 투표·지급을 실행하지 않는다.

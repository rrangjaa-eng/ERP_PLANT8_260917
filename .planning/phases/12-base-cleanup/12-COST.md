# Phase 12 — 서버 두 벌 월 비용과 운영 서버 결정 (BASE-03)

> 작성일 2026-12-06 · 금액 표시 규칙: 금액마다 실측(청구 보고서, 사용자가 읽음) / 환산(실측 일평균 × 30) / 추정(저장소 설정 + 제3자 단가) / 목표(D-06) 중 하나를 같은 줄에 붙인다 · 프로젝트 ID·청구 계정 id는 적지 않는다(D-03, 공개 저장소) · 세션은 GCP 자원을 만들거나 바꾸거나 멈추거나 지우지 않는다. 페이즈 PR을 main에 머지하면 스테이징 배포 스크립트 전체가 돈다(`.github/workflows/deploy.yml:121` → `scripts/deploy.sh` — 없는 자원 생성 가능 `:203`·`:207`, 마이그레이션·시드 `:945-946`). 그래서 페이즈 PR은 §6 결정 줄 뒤에만 머지하고, 그 배포 결과는 §6 「머지 뒤 자동 스테이징 배포」 줄에 머지 뒤 적는다. 운영 배포는 `workflow_dispatch`뿐이라 머지로는 닿지 않는다.

## 1. 자원 목록(저장소 설정 기준)

| 자원 | 설정(출처) | 환경별 | 비용 성격 |
|---|---|---|---|
| Cloud SQL | `db-f1-micro`, POSTGRES_16, HDD 10GB(자동 증가 상한 20GB), ZONAL, 백업 7개 보관, 사설 IP만, 삭제 보호(`infra/names.sh:16-19`, `scripts/deploy.sh:209-214`) | 2대(`plant8-staging-db`·`plant8-prod-db`) | 유휴여도 상시 과금(`docs/OPERATIONS.md:33`) |
| Cloud Run 서비스 | `min-instances=0`, `MAX_INSTANCES=3`, cpu 1, 512Mi(`scripts/deploy.sh:648`, `infra/names.sh:20`) | 2개(`plant8-staging`·`plant8-prod`) | 요청 기반, 유휴 0에 가까움 |
| Cloud Run Job | migrate·db-bootstrap·seed·account·purge-certs 등(`infra/names.sh:35`) | 환경별 | 실행 때만 |
| Cloud Scheduler | notify-tick(매일 09:00 KST), purge-certs-monthly(매월 1일 03:00 KST)(`infra/names.sh:32-33`) | 환경당 2개 | 잡당 소액 |
| GCS 버킷 | 서명 버킷·증빙 버킷(`infra/names.sh:43-44`) | 환경당 2개 | 저장량 소액 |
| Secret Manager | better-auth-secret·app-data-key-v1·db-admin-password·smtp 등 | 환경당 약 7개 | 시크릿 버전당 소액 |
| Artifact Registry | 저장소 `plant8`(`infra/names.sh:14`) | 공유 1개 | 이미지 누적(`docs/OPERATIONS.md:35-36`) |
| Monitoring 경보 | 5xx 비율·백업 실패·tick 정체(`infra/monitoring` 템플릿 3개) | 환경당 3개 | 소액 |
| VPC·사설 서비스 접속 | 네트워크 `default`, `google-managed-services-default`(`infra/names.sh:21-22`) | 공유 | 별도 NAT·커넥터 없음(`scripts/deploy.sh:649` 비공개 대역만 우회) |

## 2. 추정(청구 실측 전)

- `db-f1-micro` 서울 단가: 제3자 두 곳이 서로 다르다 — 월 약 $10(추정, 출처 bytebase.com, LOW)과 시간당 $0.0234(월 약 $17, 추정, 출처 sparecores.com, LOW). 공식 가격 페이지는 서울 열을 가져오지 못했다.
- 두 대 인스턴스 요금: 월 $20~34 범위(추정) — 여기에 HDD 10GB·백업·Cloud Run·소액 항목이 더해진다(추정).
- 저장소 목표: 두 환경 합계 월 $30 안팎(목표(D-06), `docs/OPERATIONS.md:29`) — 추정 범위와 같은 자릿수다.
- 운영만 내릴 때 빠지는 비용 구조(추정): Cloud SQL 한 대 몫이 거의 전부이고, 공유 자원(Artifact Registry·네트워크)은 그대로다.

결정 근거는 이제 §4-1 공개 요금표 추정이다(사용자 지시 2026-12-07 23:26 KST 「추정값으로 해」) — 청구 실측은 후속(TODOS BASE-03 후속).

## 3. 청구 실측

| 항목 | 금액 | 표시 |
|---|---|---|
| 프로젝트 필터 | 측정 대기 | 후속 — 첫 완결 월 청구(TODOS BASE-03 후속) |
| 기간 시작·종료일 | 측정 대기 | 후속 — 첫 완결 월 청구(TODOS BASE-03 후속) |
| 통화 | 측정 대기 | 후속 — 첫 완결 월 청구(TODOS BASE-03 후속) |
| 크레딧 전 합계 | 측정 대기 | 후속 — 첫 완결 월 청구(TODOS BASE-03 후속) |
| 크레딧 | 측정 대기 | 후속 — 첫 완결 월 청구(TODOS BASE-03 후속) |
| Cloud SQL | 측정 대기 | 후속 — 첫 완결 월 청구(TODOS BASE-03 후속) |
| Cloud Run | 측정 대기 | 후속 — 첫 완결 월 청구(TODOS BASE-03 후속) |
| Cloud Storage | 측정 대기 | 후속 — 첫 완결 월 청구(TODOS BASE-03 후속) |
| Artifact Registry | 측정 대기 | 후속 — 첫 완결 월 청구(TODOS BASE-03 후속) |
| Secret Manager | 측정 대기 | 후속 — 첫 완결 월 청구(TODOS BASE-03 후속) |
| Logging·Monitoring | 측정 대기 | 후속 — 첫 완결 월 청구(TODOS BASE-03 후속) |
| Scheduler | 측정 대기 | 후속 — 첫 완결 월 청구(TODOS BASE-03 후속) |
| 그 밖 | 측정 대기 | 후속 — 첫 완결 월 청구(TODOS BASE-03 후속) |

필수 값: 프로젝트 필터 「예」(보고서 「프로젝트」 필터 = 개인 프로젝트 하나, `12-RESEARCH.md:337`)·기간·통화·크레딧 전 합계·Cloud SQL(두 벌 분해 근거). Cloud SQL 외 서비스는 선택이다.

청구 실측 없음 — 사용자 지시(2026-12-07 23:26 KST 「추정값으로 해」): 결정 자료는 청구 보고서 숫자 대신 §4-1 공개 요금표 추정이다. 이 줄이 앞선 멈춤(2026-12-07 00:22 KST 카드 「지금은 못 봄」)을 대체한다.

## 4. 월 환산과 두 벌 분해

- 환산 = 기간 금액 ÷ 기간 일수 × 30(환산). 완결 월이 없으면 기간 일수와 상관없이 「환산(부분 기간 N일 실측 일평균 × 30 — 월 실측 아님)」으로 쓰고, §4의 금액 줄마다 「월 실측 아님」을 같은 줄에 붙인다.
- 완결 월 기준: 개인 GCP 이동일(2026-11-25) 뒤 달력 한 달 전체(1일~말일) 청구가 마감된 달. 11월은 이동 달이라 아니고 첫 후보는 2026-12(2027-01 초 마감)다. 부분 기간 여부는 이 기준 하나로 정한다.
- 완결 월 청구가 있으면 그 달 합계를 「실측(월 합계)」로 따로 적는다. 없으면 「완결 월 실측: 없음 — 미완료」 줄을 둔다.
- 운영 Cloud SQL 1대 월 추정 = 기간 Cloud SQL 금액 ÷ 기간 일수 × 30 ÷ 2(두 대가 같은 사양이라 반씩 — 추정).
- 운영 전용 소액 월 추정 = (Cloud Run + Cloud Storage + Secret Manager + Logging·Monitoring + Scheduler 기간 금액) ÷ 기간 일수 × 30 ÷ 2(추정).
- 산출 불가 규칙: 위 다섯 서비스 중 하나라도 「사용자가 읽지 않음」이면 운영 전용 소액은 산출 불가(서비스별 금액 없음)로 적고, 운영 몫은 운영 Cloud SQL 월 추정만 숫자로 보인다(나머지 운영 몫 산출 불가(서비스별 금액 없음)). 보고서에 줄이 없는 서비스를 사용자가 「없음(0)」이라 답하면 0으로 실측한다.
- 공유 자원(Artifact Registry·그 밖·네트워크)은 운영을 내려도 남는다.

### 4-1. 공개 요금표 추정(청구 실측 아님 — 사용자 지시 2026-12-07 23:26 KST 「추정값으로 해」)

- 기준: 한 달 = 30일(720시간, 위 ×30과 같음). 단가는 공개 정가이며 크레딧·할인 적용 전이다. 크레딧(무료 체험 등)이 있는지는 모른다.
- 설정은 §1: `db-f1-micro`, HDD 10GB, 두 대가 같은 사양.
- 가정: 서울(asia-northeast3)이 아이오와(us-central1)보다 싸지 않다 — 그래서 아이오와 단가가 낮은 쪽, 제3자 서울 시간당 단가가 높은 쪽이다(가정, 추정).
- 출처 1(공식, 2026-12-07 읽음, https://cloud.google.com/sql/pricing): 저장한 페이지는 기본 지역 아이오와만 담고 있다 — 지역별 표는 페이지 스크립트로 그려져 서울 열을 읽지 못했다. `db-f1-micro` 시간당 $0.0105, HDD 용량 GiB·시간당 $0.000123288, 백업(사용량) GiB·시간당 $0.000109589 — 공식 단가(아이오와), 실측 아님.
- 출처 2(제3자 서울, §2와 같은 곳, LOW·서로 다름): bytebase.com 월 약 $10(컴퓨팅만), sparecores.com 시간당 $0.0234 — 추정, 실측 아님.
- 컴퓨팅 1대: 아이오와 $0.0105 × 720 = $7.56(낮은 쪽), sparecores $0.0234 × 720 = $16.85(높은 쪽) — 월 $7.56~16.85, 추정, 실측 아님.
- HDD 10GiB: $0.000123288 × 10 × 720 = $0.89 — 아이오와 단가라 서울은 더 높을 수 있음, 추정, 실측 아님.
- 백업: 쓴 양을 몰라 금액 없음(산출 불가). 단가는 약 $0.08 / GiB·월(아이오와) — 추정, 실측 아님.
- 운영 전용 소액(Cloud Run·Cloud Storage·Secret Manager·Logging·Monitoring·Scheduler)은 쓴 양을 몰라 추정하지 않는다.

완결 월 실측: 없음 — 미완료(이동일 뒤 완결 월 청구가 아직 없음, 첫 후보 2026-12 · 2027-01 초 마감)
운영 Cloud SQL 월 추정: $8.45~17.74(1대 컴퓨팅 + HDD 10GiB, 백업 제외) — 추정, 실측 아님
운영 전용 소액 월 추정: 산출 불가(서비스별 금액 없음) — 추정하지 않은 항목: Cloud Run·Cloud Storage·Secret Manager·Logging·Monitoring·Scheduler(쓴 양 모름)
운영 몫 월 추정: 운영 Cloud SQL 월 추정만 $8.45~17.74 + 나머지 운영 몫 산출 불가(서비스별 금액 없음) — 추정, 실측 아님
두 대 합계 월 추정: $16.90~35.48(컴퓨팅 2대 + HDD 10GiB 2개, 백업 제외) — 추정, 실측 아님
목표 비교: 두 환경 합계 월 $30 안팎은 목표(D-06)이고, 위 두 대 합계 추정 $16.90~35.48은 그 목표와 같은 자릿수다 — 추정, 실측 아님

## 5. 운영 서버만 내릴 때 영향 자원

- 운영 전용: Cloud Run `plant8-prod`, Cloud SQL `plant8-prod-db`(삭제 보호 켜짐, `scripts/deploy.sh:214` — 내리려면 먼저 보호 해제 필요), Cloud Run Job·Scheduler 잡·버킷·시크릿의 `-prod` 접미사 자원, 경보 3개, 서비스 계정 `plant8-prod-runtime`·`plant8-prod-scheduler`·`plant8-prod-purge-sched`(`scripts/bootstrap-gcp.sh:115-125`).
- 공유(운영을 내려도 남음): 스테이징 전부, Artifact Registry, 네트워크, WIF 풀·`gha-deployer`.
- 운영 배포는 수동 `workflow_dispatch`뿐이라 운영을 내려도 스테이징 자동 배포는 영향 없다(`.github/workflows/deploy.yml:10-11, 126-127`).
- 내리는 방식(운영 Cloud SQL 정지 / 운영 전체 삭제)은 사용자 결정 몫이며 이 페이즈가 실행하지 않는다.

## 6. 결정

사용자 결정: B 운영 서버 내리기로 정함 — 실행은 따로 지시 (2026-12-08, 결정 카드 — 밤 위임 추천안 기록 뒤 사용자가 카드로 확인)
세션이 직접 바꾼 GCP 자원: 없음(gcloud·bq·배포 명령 0회)
머지 뒤 자동 스테이징 배포: #407 머지 70111556 → deploy 실행 https://github.com/rrangjaa-eng/ERP_PLANT8_260917/actions/runs/47951545238 성공(tested·staging 성공, production 건너뜀, 2026-12-08 09:18 KST 끝남) — 운영은 workflow_dispatch뿐이라 닿지 않음
완결 월 정책: 부분 기간 허용(사용자 카드 2026-12-06 14:04 KST)
결정 근거는 공개 요금표 추정(실측 아님, 사용자 지시 2026-12-07 23:26 KST 「추정값으로 해」) — 청구 실측·완결 월 실측은 미완료(후속)
추천 근거: v2.0 써 보기 장소 후보가 스테이징·로컬뿐(.planning/ROADMAP.md:117)이라 운영 서버 쓰임이 정해지지 않음 — 운영 몫 월 $8.45~17.74(추정, 실측 아님)를 줄일 수 있고, 이 결정은 기록만 하며 자원은 그대로다

## 7. 확인 못 함

- 운영 DB에 실데이터가 있는지(`docs/CUTOVER.md:27`은 작성 시점 서술) — 내리기 실행 전 확인 항목.
- 인스턴스별 비용을 라벨·BigQuery 내보내기 없이 가를 수 있는지(A2).
- `db-f1-micro` 서울 단가(A3, 제3자 두 곳이 서로 다름).
- GitHub 변수 `GCP_PROJECT_ID`가 가리키는 프로젝트가 개인 프로젝트인지.
- 개인 GCP 이동일 2026-11-25(`PROJECT.md:95`, 프로젝트 스레드 기록 기준).
- 회사 GCP 쪽 옛 자원이 남아 있는지(이 페이즈 범위 밖).

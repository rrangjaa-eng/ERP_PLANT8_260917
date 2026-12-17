# OPERATIONS

> 300줄 상한(테스트로 고정: `test/unit/docs-limits.test.ts`). 실제 프로젝트 ID·이메일·
> 시크릿 값은 여기 적지 않는다 — 변수명(`GCP_PROJECT_ID` 등)만 쓴다(D-03). 이후 페이즈가
> 항목을 추가한다.

## 1. 환경

| | staging | production |
|---|---|---|
| Cloud Run 서비스 | `plant8-staging` | `plant8-prod` |
| Cloud SQL 인스턴스 | `plant8-staging-db` | `plant8-prod-db` |
| 시크릿 접미사 | `-staging` | `-prod` |
| 서명 버킷(서울·비공개·소프트 삭제 0·버전 관리 끔·부트스트랩이 만든다) | `<프로젝트>-plant8-staging-cert-signatures` | `<프로젝트>-plant8-prod-cert-signatures` |
| 접속 주소 | `gcloud run services describe plant8-staging --format='value(status.url)'` | 같은 명령, `plant8-prod` |

접속 주소는 **`status.url` 실측값**만 쓴다. 프로젝트 번호로 만든 "결정적" 형식
(`https://plant8-<env>-<프로젝트 번호>.asia-northeast3.run.app`)은 이 프로젝트에서
실제 주소가 아니었다 — 2026-09-18 스테이징 첫 배포에서 확인했고, 그 형식으로 열면
404가 난다(01-07-DEPLOY-LOG). 실제 주소는 `plant8-staging-<해시>-du.a.run.app` 형태다.
`deploy.sh`는 **기존 서비스라면 배포 전에** `status.url`을 읽어 그 값으로 배포하므로
(`note: using actual status.url` 줄) 배포당 리비전이 하나만 생긴다. 서비스가 아직 없는
최초 배포만 주소를 미리 알 수 없어 배포 후 교정이 일어난다(`note: computed url differs`
줄, 리비전 2개). 어느 쪽이든 배포 로그 마지막의 `SERVICE_URL=` 줄이 정본이다. 다른 주소(태그 리비전 URL 등)로 열면 화면은 떠도 로그인 POST가
better-auth의 Origin 검사에 걸려 403이 난다 — 북마크·안내는 항상 `status.url`로.

## 2. 월 비용 목표

두 환경 합계 **$30** 안팎이 상한(D-06). 초과하면 스테이징을 먼저 줄인다(중지 스케줄은
아직 없음). 과금 항목:

- Cloud Run 요청·CPU — `min-instances=0`이라 유휴 시 0에 가깝다
- Cloud SQL `db-f1-micro` 2대 — **유휴여도 상시 과금**(스케일-투-제로 아님, 착각 주의)
- 스토리지(HDD 10GB 시작, 자동 증가 상한 20GB) + 자동 백업
- Artifact Registry 이미지 — 정리 정책(최근 20버전 유지, 60일 지난 나머지 삭제) 없으면
  SHA 태그 이미지(~300MB)가 push마다 쌓여 상한을 잠식한다
- Secret Manager 접근, Cloud Logging 수집

**첫 청구서 확인(D-06):** 프로덕션은 2026-09-18에 올라갔다 — 이 날부터 Cloud SQL이
**2대** 상시 과금된다. 매월 초 GCP 콘솔 → Billing → Reports에서 다음을 본다.

1. 두 환경 합계가 $30 안팎인가 — 넘으면 스테이징 Cloud SQL부터 줄인다(중지/축소)
2. 비용의 대부분이 Cloud SQL인가 — 아니라면 예상 밖 항목이 있다는 뜻이다
   (Artifact Registry 누적, Logging 수집량 등)
3. 비용 추정과 운영 서버 결정(BASE-03): `.planning/phases/12-base-cleanup/12-COST.md` — 청구 실측은 첫 완결 월(2026-12) 마감 뒤 덧붙인다

**배포자 SA 권한 축소(01-08):** `gha-deployer`는 부트스트랩이 8개 admin 역할을
넓게 부여한 상태다(`run.admin` `cloudsql.admin` `secretmanager.admin`
`artifactregistry.admin` `monitoring.editor` `logging.admin`
`serviceusage.serviceUsageAdmin` `compute.networkAdmin`). 실제 배포가 쓰는 권한으로
좁힐 때의 근거:

- **`compute.networkAdmin`은 뺄 수 있다.** `deploy.sh`의 `ensure_network()`는 VPC
  피어링을 **조회만** 하고, 없으면 "run scripts/bootstrap-gcp.sh first"로 중단한다 —
  네트워크 생성은 Owner가 실행하는 부트스트랩의 몫이다. 조회 권한만 남기면 된다.
- **`serviceusage.serviceUsageAdmin`은 지금 구조에서는 뺄 수 없다.** `ensure_apis()`가
  매 배포마다 `gcloud services enable`을 호출한다. 빼려면 그 단계를 "이미 켜져 있으면
  건너뛰기"로 바꾸는 코드 변경이 먼저다.
- 나머지 6개는 배포가 매번 실제로 쓴다(서비스·Job 배포, SQL 인스턴스/DB/사용자,
  시크릿 생성·IAM, 이미지 push·정리 정책, 경보 정책·채널, 로그 메트릭).
- 참고: 배포자 SA에는 `orgpolicy.policy.get`이 **없다**(01-07 실측, `PERMISSION_DENIED`).
  조직 정책 원문 확인은 Owner 계정으로 한다.

**GitHub Actions 분 예산:** 무료 플랜 비공개 저장소는 월 **2,000**분. CI 1회 ≈ 8~10분,
스테이징 배포 1회 ≈ 8~10분 — 월 100회 안팎이 사실상 상한이다. 소진되면 GitHub이 월말까지
워크플로를 아예 시작하지 않아 배포가 조용히 멈춘다(GitHub 청구 메일이 유일한 신호) —
매월 초 Settings → Billing 사용량을 확인한다. 초과 시 유료 분 결제 또는 다음 달 대기.

## 3. 로컬 개발

`scripts/dev-db.sh`가 Docker 있으면 컨테이너, 없으면(클라우드 세션) apt로 Postgres 16을
설치해 127.0.0.1:5432에 `erp`·`erp_test` DB를 준비한다. `.env.local`에 로컬 값을 두고
`pnpm db:dev && pnpm db:migrate && pnpm db:seed && pnpm dev` 순서로 띄운다(Phase 3부터:
`db:seed`가 계급·권한표·정보 노출표·프로젝트 상태 코드표를 멱등하게 채운다 —
빠뜨리면 권한표가 빈 상태라 모든 메뉴 판정이 거부된다).

**D-01(로드맵 기준 1의 "로컬 개발은 Auth Proxy" 문구 대체):** 로컬은 `dev-db.sh`의
Docker/apt Postgres이지 Cloud SQL **Auth Proxy**가 아니다 — Cloud SQL은 프라이빗 IP뿐이라
PC에서 Auth Proxy로 직접 붙을 수조차 없다. `db/client.ts`의 `DATABASE_URL` 경로는 Auth
Proxy와도 호환되므로, 나중에 정말 필요해지면(예: 운영 DB 조사) 프록시를 127.0.0.1에 띄우고
같은 변수로 붙이면 된다 — 지금은 그 경로를 쓰지 않는다.

## 4. 배포 런북

**트리거:** main 병합(자동, staging) 또는 GitHub Actions "Run workflow"(수동, 대상 선택).

**단계:** CI(quality → integration-e2e) → 이미지 빌드(SHA 태그, 이미 있으면 생략) →
db-bootstrap Job → migrate Job(16A 커넥션 검사, 위반이면 exit 3으로 중단) → 신규·기존
서비스 모두 바로 100% 트래픽으로 배포 → 스모크(`/api/health`, `/login`, 가짜 자격 로그인
Origin 검사) → 경보 3개 upsert. (`/healthz`가 아니라 `/api/health`인 이유: `/healthz`는
Cloud Run/구글 엣지가 예약 경로로 취급해 컨테이너까지 도달하지 못하고 404를
돌려줬다 — 2026-09-18 실제 스테이징에서 확인.)
`ensure_cert_bucket`은 서명 버킷을 만들지 않는다 — 확인·설정 맞춤·런타임 바인딩만, 없으면 §8 부트스트랩을 먼저. 증빙 버킷(`ensure_evidence_bucket`)도 같다 — [`docs/EVIDENCE-STORAGE.md`](EVIDENCE-STORAGE.md).

**승격(스테이징 → **production**):** 스테이징에서 확인 → GitHub Actions "Run workflow" →
target=production, sha 입력(비우면 스테이징이 서빙 중인 SHA) → 가드가 그 SHA 이미지가
Artifact Registry에 있고 스테이징이 실제로 서빙 중인지 확인 → 통과 시 같은 이미지로 배포.
GitHub Environments·승인 버튼은 없다(D-05, 무료 플랜 비공개 저장소) — 실행 권한은 저장소
쓰기 협업자로 제한한다. 첫 운영 승격 순서는 [`docs/CUTOVER.md`](CUTOVER.md)(전환은 PLANT8 미도입으로 없다).

**실패 시:** 카나리(0% → 검증 → 승격) 단계는 없다 — 새 리비전은 스모크 **전에** 이미
100% 트래픽을 받는다. 그래서 스모크 실패는 나쁜 리비전이 서빙 중이라는 뜻이고,
`deploy.sh`가 **이전 배포로 한 번 자동 롤백한 뒤 실패로 끝낸다**(2026-09-19 SC6 재정의).
로그에서 볼 것:

- `SmokeFailed: <이유>` — 무엇이 실패했는지
- `rolling back to the previous deployment (once, then failing)` — 되돌리기 시작
- `rolled back …` 또는 `rollback FAILED …` — 되돌리기 결과
- 최초 배포면 `not rolling back: first deploy …`(되돌릴 배포가 없다)

**자동 롤백은 한 번뿐이다.** 재시도하지 않는다 — 반복은 진짜 원인을 가린다. 롤백이
실패했다는 줄이 보이면 나쁜 리비전이 아직 서빙 중일 수 있으니 `pnpm rollback`(§5)을
직접 돌리고 원인을 본다. 실패 단계 이름은 로그 마지막 줄의 `deploy failed at <stage>`.
(카나리를 뺀 이유: 태그 전용 리비전 URL이 4회 연속 15분 넘게 라우팅되지 않았다 —
01-07-DEPLOY-LOG.)

## 5. 롤백

`pnpm rollback` = `scripts/rollback.sh --env … --project … --region …` — **현재 100%
서빙 중인 리비전보다 오래된 최신 리비전**으로 되돌린다(`status.traffic`에서 percent 100인
리비전을 찾아 그보다 오래된 것 중 가장 최신을 고른다. percent가 없는 태그 전용 항목은
후보가 아니다).

**스키마 하한(E2-04, 04-50).** 트래픽 롤백은 DB를 되돌리지 않는다 — 후보가 스키마 하한
(체크아웃의 `db/migrations/*.sql` 중 가장 최신 `-- rollback-floor:` 표시 파일을 더한
커밋)보다 오래되면 스크립트가 `update-traffic`을 부르지 않고 거부한다(APP_GIT_SHA가
없거나 로컬 이력에 없어도 같다 — 이력이 없는 경우는 최신 main을 fetch한 체크아웃에서
다시 실행). 복구는 `docs/design/DECISIONS.md` 04-50 항목의 절차(전진 수정이 먼저 —
불가피하면 쓰기를 멈추고 역 SQL 적용 후 수동 `update-traffic`)를 따른다. 데이터 손상은
여전히 백업 복원(§14, `docs/RESTORE.md`)으로 대응한다. **스냅샷 이후 하한.** `project_pnl_snapshots`에 행이 생긴 뒤에는 마이그레이션 0053 · 0054(#414) 이전 버전으로 되돌리지 않는다 — 되돌리면 스냅샷 표와 불변 트리거가 사라진다(사용자 결정 2026-12-10, 문서에만 기록).

## 6. 경보 3개

| 경보 | 대응 |
|---|---|
| 5xx > 5% | 최근 배포를 의심 → `rollback.sh` 검토, Cloud Logging에서 오류 확인 |
| Cloud SQL 백업 실패 | Cloud SQL 콘솔에서 확인, 수동 백업 실행. 정책→채널→메일 경로는 스테이징 합성 로그로 검증됨(2026-09-24, §7 끝의 방법). 실제 백업 실패 로그가 이 필터에 맞는지는 실패 없이는 검증 불가 — 미검증인 동안은 상태 화면 "마지막 백업"을 주 1회 눈으로 확인 |
| notify tick 25h 미성공 | 스케줄러 잡(`plant8-{env}-notify-tick`) 실행 기록과 Cloud Logging `notify.tick` 확인 → 401이면 `NOTIFY_TICK_SCHEDULER_SA`·잡의 OIDC 계정·audience 대조, 409면 다른 실행 중(다음 날 자동) · 새 환경·첫 배포 뒤에는 잡을 한 번 수동 실행해 첫 성공을 확인한다(성공이 한 번도 없으면 이 경보가 울리지 않는다) · 옛 `…stale 23h30m` 비활성 정책은 콘솔에서 지워도 된다 |

알림 채널은 환경 변수 **`ALERT_EMAIL`** 하나 — 스테이징·프로덕션 모두 같은 주소, 정책
이름·제목에 환경을 표시해 구분한다(D-16). 배포 자체의 실패는 GitHub Actions 워크플로
실패 알림(GitHub 기본)으로 받는다.

### 알림 발송 스케줄러

- 잡 `plant8-{env}-notify-tick`: 매일 09:00 KST에 `POST /internal/notify-tick`(OIDC, 재시도 0, 시도 마감 180초). 비영업일에는 앱이 보내지 않고 `비영업일`로 기록한다.
- 수동 실행: `gcloud scheduler jobs run plant8-{env}-notify-tick --location=asia-northeast3 --project="$PROJECT"`. 결과는 `gcloud logging read 'resource.type="cloud_run_revision" AND resource.labels.service_name="plant8-{env}" AND jsonPayload.event="notify.tick" AND jsonPayload.ok=true' --project="$PROJECT" --freshness=1h --limit=1 --format='value(timestamp,jsonPayload.remaining)'` — 빈 출력이면 실패, `remaining`이 0보다 크면 같은 날 한 번 더 실행해 잇는다(이미 메일을 받은 사람은 다음 영업일로 미뤄진다). 환경마다 첫 배포 뒤 이 둘을 한 번 해 첫 성공을 확인한다. 조건 종류 평가 실패 날(`notify.condition_failed` 또는 `notify.condition_budget` 로그 · 실행 기록 `evaluation_failed`)은 그날 이메일 전원이 보류된다(04.2 규칙 — 누가 덜 받았는지 모름). 지급 예정일 임박(D-701) 메일도 같이 멈추므로: ① `gcloud logging read 'resource.type="cloud_run_revision" AND jsonPayload.event="notify.condition_failed"' --project="$PROJECT" --freshness=1d`로 실패 종류와 메시지를 확인한다. ② 원인(데이터·설정)을 고치거나 그 종류 규칙을 규칙 화면에서 끈다. ③ **같은 날** 위 수동 실행 명령으로 tick을 다시 돌린다 — 새 실행 기록이 성공이면 보류가 풀리고 알림함 행은 dedup으로 중복되지 않는다. ④ 다음 날로 넘기면 임박 알림의 창(alertDate ~ 마감 날)이 지나 메일 없이 알림함만 남을 수 있다.
- 스케줄러 SA `plant8-{env}-scheduler`는 bootstrap이 만든다 — 이 권한이 생긴 뒤(Phase 04.2) 소유자가 bootstrap을 1회 다시 실행해야 배포가 잡을 만든다. 서울 리전을 스케줄러가 거부하면(`INVALID_ARGUMENT`) 가장 가까운 지원 리전으로 바꾸고 여기에 적는다.
- 배포 셸에 `NOTIFY_TICK_OIDC_DISABLED`가 있으면 배포가 거부된다(exit 2). 배포 스모크는 토큰 없는 POST가 401인지 본다 — 404는 엣지가 경로를 먹은 것이다.

## 7. 계정 운영

로컬 3종 CLI: `pnpm account:create --email … --name … [--role <계급 식별자>]` / `pnpm
account:reset --email …` / `pnpm account:unlock --email …`. 운영에서는 같은 컨테이너
이미지의 Cloud Run Job `plant8-{env}-**account**`를 GitHub Actions `account.yml`로
실행한다(입력: env·action·email·name·role).

임시 비밀번호는 워크플로 로그와 Cloud Logging에 한 번 남으므로 전달받는 즉시 변경을
안내한다(D-13). 워크플로가 로그를 최대 2분(10초 간격 12회) 재조회하므로, 출력이 바로
안 보여도 `reset`을 다시 돌리지 말고 완료를 기다린다 — 재실행하면 전 세션이 다시 만료되고
새 임시 비밀번호가 또 발급된다.

**Claude 검증 계정(2026-09-22 사용자 승인).** Claude Code 클라우드 세션이 스테이징·
프로덕션 화면을 직접 확인해야 할 때는 `account.yml`(action=create, role=role-sysadmin)로
`claude-verify-<YYYYMMDD>@<도메인>` 관리자 계정을 만들어 쓰고, 검증이 끝나면 같은
워크플로의 `reset`으로 세션을 만료시킨 뒤 `/admin/people`에서 보관한다. 실계정 비밀번호를
세션에 넘기지 않는다. GCP 쪽 점검(조직 정책·SA 역할 원문)은
세션이 gcloud를 직접 쓰지 않고 `verify.yml`(workflow_dispatch, WIF)을 띄워 로그를 읽는다 —
조직 정책 `iam.disableServiceAccountKeyCreation`이 SA 키 생성을 막기 때문이다. gha-deployer에
읽기 전용 두 역할 `roles/orgpolicy.policyViewer`(조직 수준)·`roles/iam.securityReviewer`만
준다(쓰기 권한 없음, 2026-09-22 결정). `verify.yml`의 `notify-tick` 점검(스테이징 스케줄러 잡·실행 기록·앱 로그)은
부트스트랩이 이미 준 `cloudscheduler.admin`·`logging.admin`으로 조회만 한다.

백업 실패 경보 테스트: 이메일 채널에는 콘솔 "테스트 알림 보내기"가 없다. Owner 계정의
Cloud Shell에서 경보 필터의 `jsonPayload.message` 분기에 맞는 합성 ERROR 로그 한 줄을
쓴다(DB·백업은 건드리지 않는다). 이것은 정책→채널→메일 경로만 확인한다 — 실제 실패 로그가
필터에 맞는지는 확인하지 않는다. `P`에는 GitHub 변수 `GCP_PROJECT_ID` 값을 넣는다. `{}`는
로그가 써졌다는 뜻일 뿐이고, 판정은 몇 분 안에 `[staging] Cloud SQL backup failed` 메일이
오는지로 한다. 정책의 `notificationRateLimit`이 3600s라 테스트 뒤 한 시간 안의 실제 실패는
메일이 안 온다 — 백업 시간대를 피하고, 열린 사건(incident)은 콘솔에서 닫는다. 메일이 그룹
주소를 거치면 Gmail이 **포럼** 탭으로 분류할 수 있으니 필터로 받은편지함에 고정한다(2026-09-24 실측).

```bash
P=<GCP_PROJECT_ID 값>; curl -sS -X POST https://logging.googleapis.com/v2/entries:write \
  -H "Authorization: Bearer $(gcloud auth print-access-token)" -H "Content-Type: application/json" \
  -d '{"entries":[{"logName":"projects/'"$P"'/logs/plant8-alert-test","resource":{"type":"cloudsql_database","labels":{"project_id":"'"$P"'","database_id":"'"$P"':plant8-staging-db","region":"asia-northeast3"}},"severity":"ERROR","jsonPayload":{"message":"backup failed - SYNTHETIC alert test"}}]}'
```

## 8. 최초 1회 부트스트랩 (D-02)

사용자가 Cloud Shell에서 **`scripts/bootstrap-gcp.sh`**를 1회 실행한다 — 단일 파일이라
비공개 리포를 클론하지 않고 파일 하나만 붙여넣어 실행할 수 있다. 만드는 것: API 활성화,
WIF 풀·프로바이더, 서비스 계정 5개(배포자 + 환경별 런타임·스케줄러 각 2개), VPC 프라이빗 서비스
접근, 조직 정책 확인. 저장소 수준 GitHub Actions 변수 4개를 설정한다: `GCP_PROJECT_ID`,
`GCP_PROJECT_NUMBER`, `GCP_REGION`, `ALERT_EMAIL`(Secrets 탭은 비워 둔다 — WIF라 키
파일이 없다. GitHub Environments도 만들지 않는다).
(d-2)가 환경별 서명 버킷(`…-cert-signatures`)을 만들고 배포자에게 그 버킷에만 `roles/storage.admin`을 준다 — 이미 부트스트랩된 프로젝트는 PR 머지 전에 PR 브랜치의 `scripts/bootstrap-gcp.sh`를 소유자가 한 번 다시 돌린다(멱등 · 머지 = 스테이징 자동 배포라 머지 뒤에는 늦다).

## 9. 시크릿 목록

접미사 규칙(`{base}-{env}`), 생성 주체는 `deploy.sh`(없으면 생성, 있으면 재사용). SMTP
4개(`SMTP_HOST`·`SMTP_USER`·`SMTP_PASSWORD`·`SMTP_FROM`)는 정의만 하고 값은 센티널
(`__unset__`) — 발송 계정(미정)이 정해지면 그 확인 결과를 이 절에 추가한다(TODOS.md 참고, 확인
전).

**시크릿 버전은 삭제·비활성화하지 않는다.** `app-data-key-v1-{env}`를 잃으면 Phase 3
이후 암호화된 데이터를 복구할 수 없다. `db-admin-password-{env}`는 인스턴스를 다시 만들
때 `deploy.sh`가 재설정하지 않으므로, 그때는 `gcloud sql users set-password postgres`를
손으로 맞춘다.

**`app-data-key-v1`은 base64로 인코딩된 정확히 32바이트여야 한다**(`lib/crypto.ts`
`APP_DATA_KEY_BYTES`, aes-256-gcm 키 길이). 길이가 다르면 `lib/env.ts`가 **부팅 시점에**
거부해 그 리비전은 뜨지 않고 `deploy.sh` 스모크가 실패한다(값이 없으면 통과 — Job은
이 키를 받지 않는다). `keyFor()`의 같은 검사는 두 번째 방어선이다. `_ensure_secret`은
ENABLED 버전이 이미 있으면 새로 만들지 않으므로, 이 계약이 생기기 전(03-06 이전)에 배포된 환경은 `deploy.sh`를 다시 돌려도
고쳐지지 않는다 — 실제로 01-07·01-08에서 만든 `app-data-key-v1-staging`·
`app-data-key-v1-prod`가 옛 코드(`openssl rand -base64 48`, 48바이트)로 생성돼 이
상태였다 — **2026-09-22 실측으로 두 환경 모두 `latest`가 32바이트임을 확인했다**
(`gcloud secrets versions access latest … | base64 -d | wc -c`). 길이가 틀린 키로는
`encrypt()`/`decrypt()`가 애초에 실행되지 않으므로(fail-closed) 옛 버전으로 암호화에
성공한 데이터는 존재할 수 없다. 다시 틀어지면 고치는 법(추가만 하고 옛 버전은 지우지
않는다):

```bash
openssl rand -base64 32 | gcloud secrets versions add app-data-key-v1-staging --project="$PROJECT" --data-file=-
openssl rand -base64 32 | gcloud secrets versions add app-data-key-v1-prod    --project="$PROJECT" --data-file=-
```

새 버전이 최신(`latest`)이 되고 앱은 `--set-secrets=...:latest`로 그 버전만 읽으므로
다음 리비전 배포부터 바로 적용된다. 옛 48바이트 버전을 지우지 않아도 무해하다 —
아무 데이터도 그 키로 암호화되지 않았고, `_ensure_secret`은 ENABLED 버전이 하나라도
있으면 건드리지 않는다.

**키 회전 절차(03-06):** `app-data-key-v2-{env}` 시크릿을 새로 만들고 두 키(v1·v2)를
함께 둔 상태에서 `pnpm db:rotate-key`를 돌린다 — 옛 버전 암호문을 복호화해 새 버전으로
다시 쓴다(중단·재실행 안전, 이미 최신 버전인 행은 건너뛴다). **회전 완료 후에만** 옛
키(`app-data-key-v1-{env}`)를 지운다 — 먼저 지우면 아직 재암호화되지 않은 행이 영구히
읽히지 않는다. 배포(`deploy.sh`)는 아직 `APP_DATA_KEY_v2`를 붙이지 않는다 — 붙이는 변경 전에는 회전하지 않는다.

### 이메일(SMTP) 확인 경로

발송 계정을 정할 때 확인할 네 가지: 발송 주소(`SMTP_FROM`) · 인증 방식(앱 비밀번호 또는 SMTP 릴레이) · 사용자별 일 발송 한도 · 호스트·포트(587, STARTTLS). 확인된 값은 기존 비밀 네 개(`smtp-host-{env}`·`smtp-user-{env}`·`smtp-password-{env}`·`smtp-from-{env}`)에 새 버전으로 넣는다 — 값은 문서·명령줄에 적지 않고 표준 입력으로 붙여넣는다(Ctrl-D로 끝):
`gcloud secrets versions add smtp-password-{env} --project="$PROJECT" --data-file=-`
네 값이 모두 채워지기 전(하나라도 `__unset__`)에는 앱이 이메일을 보내지 않고 시스템 상태 「이메일」이 `미설정`이다(D-711). 첫 설정 뒤 스테이징에서 본인에게 1통 받아 확인한다.

## 10. 상태 화면

`/admin/system-status`(권한표의 시스템 상태 보기 권한이 있는 계급만, 권한이 없으면 404) — 배포 버전(git SHA + 배포 시각), DB
커넥션 수/한도, 마지막 백업(ok/none/확인 불가), 복원 리허설(결과·원본·일시·백업 id·소요, 기록 없음/확인 불가). 커넥션 비율이 80% 이상이면 배너.
로컬처럼 GCP 조회가 안 되면 "확인 불가"로 표시한다(D-18).

## 11. 로그·IP 규칙

JSON 구조화 로그(`severity`·`message`·`event`·필드), Cloud Logging에서
`jsonPayload.event`로 검색한다. 클라이언트 IP는 `x-forwarded-for`의 마지막 항목 하나만
신뢰 — `proxy.ts`가 그 값을 **`x-client-ip`** 헤더로 고정하고, better-auth·잠금 훅은
`x-forwarded-for`를 직접 읽지 않는다(위조 방지, Eng Issue 1). Phase 2~3에서 로드밸런서를
앞에 두면 `lib/client-ip.ts` 한 곳만 "마지막에서 두 번째"로 바꾼다. `login_attempts`·
`rate_limits` 행 정리는 Phase 7 tick에 붙인다. 로그인 IP 한도 기본 IP당 분당 60(D-723) — 계정별 잠금은 한 IP가 여러 이메일에 같은 비밀번호를 뿌리는 시도(스프레이)를 막지 못하므로 그 여유가 10일 때보다 6배다. 이상 징후(`auth.lockout` 급증 · 같은 IP 여러 이메일)가 보이면 배포 환경 변수 `RATE_LIMIT_LOGIN_MAX`를 낮춘다.

## 12. 설정 가져오기 (ADMN-06)

내보내기는 화면(관리자 > 설정)에서 JSON 다운로드로 하지만, 가져오기는 파일 업로드
화면이 없다 — `db:rotate-key`와 같은 결로 로컬 전용 CLI 하나뿐이다: `pnpm
settings:import --file <내보낸 JSON 경로>`. Cloud Run Job이 아니다(migrate·seed·
account·db-bootstrap·restore 다섯만 Job으로 존재한다) — `.env.local`에
대상 환경 `DATABASE_URL`을 맞춘 로컬에서 운영자가 손으로 돌린다.

`importSettings`는 파일의 모든 키를 먼저 검증하고 하나라도 스키마를 만족하지 않으면
**아무것도 쓰지 않는다**(단일 트랜잭션). 부분적으로만 유효한 파일을 넣으면 CLI가 실패한
항목을 한 줄씩 나열하고 종료 코드 1로 끝난다 — 상태는 가져오기 전 그대로다. 파일이
없거나 JSON이 아니거나 `settings` 필드가 없으면 사용법 오류(종료 코드 2)다.

지난 연도 이력(연차 일수처럼 1월 1일 적용 키)은 대상 환경이 **새 환경**일 때만 그대로 받는다 —
그 키 이력이 배포 시드 행(2000-01-01 = 기본값)뿐이고, 올해 전 업무 기록(연차 신청 · 조정, 매출,
리저브, 고객 승인 견적)이 한 건도 없을 때다. 실제 운영된 환경에는 그날 유효값과 같은 무변화 행만
통과한다(소급 변경 금지). 그래서 이관 순서는 **설정 가져오기 → 업무 데이터 적재**다.
게이트가 꺼진 환경(`CERT_FEATURE_ALLOWED`가 없는 프로덕션)은 게이트가 켜진 환경(스테이징)에서 내보낸 파일의 `cert.enabled`를
`등록되지 않은 키: cert.enabled`로 거부하고 아무것도 쓰지 않는다 — 의도한 동작이다(꺼진 기능의 스위치가 프로덕션에 들어가지 않는다) · 그 키를 파일에서 지우고 다시 가져온다.

## 13. Codex 디자인·계획 검토

Codex는 디자인 검토(`/design-review`·`/plan-design-review`)에서 `scripts/codex-design-review.sh`로, 계획 검토(`/plan-ceo-review`·
`/plan-eng-review`·`/gsd-plan-phase` 플랜 체커)에서 `codex exec`를 직접 불러 쓴다(그 밖의 gstack 리뷰는 `codex_reviews disabled`). 설치는 `scripts/install-codex.sh`(pnpm 전역, SessionStart 훅이
승인 전이면 손으로 실행). CLI 버전과 모델은 박지 않는다 — 설치 때 레지스트리 최신 버전을 쓰고(조회 실패면 설치된 것 유지, 없으면 0.174.0), 디자인 검토는 실행 때 `scripts/codex-model.sh`가 서버 모델 목록에서 최신 모델(추론 medium 지원)을 골라 쓴다(조회 실패면 CLI 기본값, 보고서에 쓴 모델을 남긴다). 인증은 ChatGPT 구독만 — API 키는 쓰지 않는다. 자격 옮기기: 1) PC에서
`codex login`(브라우저) → `~/.codex/auth.json` 2) base64 한 줄 변환:
```bash
base64 -w0 ~/.codex/auth.json                                            # Linux
base64 -i ~/.codex/auth.json | tr -d '\n'                                # macOS
[Convert]::ToBase64String([IO.File]::ReadAllBytes("$env:USERPROFILE\.codex\auth.json"))  # PowerShell
```
3) claude.ai 환경(plant8) 변수 `CODEX_AUTH_JSON_B64`에 붙여넣기 4) `api.openai.com`·`chatgpt.com`·
`auth.openai.com`은 클라우드 세션 프록시를 통과한다 — 다른 환경에서 막히면 그 환경 허용 목록에 추가
5) 갱신: refresh 토큰은 갱신마다 바뀌고 한 번만 쓸 수 있다. 그래서 공유 사본 `/mnt/project-files/.codex-auth/auth.json`이 살아있는 원본이고(`scripts/codex-auth-sync.sh`), `codex`는 래퍼(`scripts/codex-wrapper.sh`)가 실행 전 pull · 실행 중/후 push 한다. env 값은 처음 시드일 뿐이다. 갱신이 임박한 세션(마지막 갱신 7.5일 이상)은 `refresh.lock`으로 서로 기다려 동시에 갱신하지 않는다. 그래도 로그인이 풀리면: PC에서 `codex logout` 후 `codex login`을 다시 한다(새 로그인이 가장 새것이라 이긴다) → 새 env 값을 붙여 넣고 → 새 세션을 연다. 또는 `/mnt/project-files/.codex-auth/auth.json`을 지운다. 공유 사본에는 살아있는 토큰이 들어 있으니 비밀번호처럼 다루고(폴더는 프로젝트 소유자만 본다), PC와 같은 로그인을 클라우드에서 같이 쓰면 한쪽 갱신이 다른 쪽을 무효로 만들 수 있으니 클라우드용은 따로 로그인한다(`codex login --device-auth`) 6) 토큰은 리포·커밋·문서에 절대 넣지 않는다.

## 14. 백업·복원 (OPS-03)

자동 백업은 `deploy.sh`가 켠다(`--backup-start-time=18:00` UTC · `--retained-backups-count=7`, 확인: `gcloud sql instances describe plant8-{env}-db --format='value(settings.backupConfiguration)'`). PITR을 켤지는 운영 서버 결정(BASE-03) 뒤 따로 정한다(TODOS.md 「PITR 켜기 사용자 결정 (CEO-8)」, 켜는 절차는 [`CUTOVER.md`](CUTOVER.md) §1) — 켠 뒤 특정 시점 복원(클론)은 RESTORE §3, 자동 백업 복원은 하루 1회 단위라 그 뒤 입력은 사라진다.
리허설: Actions `restore-rehearsal.yml`을 main에서 실행(production은 `confirm_production`에 `plant8-prod-db`) → 임시 `plant8-{env}-rehearsal-<실행 id>-<시도>`에 최신 백업 복원 → `plant8-{env}-restore` Job 확인 → 삭제 → 그 환경 DB에 기록.
결과는 `/admin/system-status` 「복원 리허설」과 Actions 요약 — 기록 단계 전 이른 실패(WIF 인증 등)는 화면에 남지 않아 이전 결과가 최신처럼 보인다, Actions 실행 결과를 먼저 본다. 남은 임시 인스턴스 정리와 실제 사고 복원은 [`docs/RESTORE.md`](RESTORE.md). 확인증 파기(CERT-02)는 Cloud Scheduler가 월 1회 자동 실행한다(처음은 dry-run, 그동안 월 1회 수동 `--apply`는 계속 · 모드 파일 `infra/purge-certs-auto.mode` · 적용 전환은 사용자 머지 PR) — 절차 · 35일 감시 · 백업 복원 뒤 `--apply`는 [`docs/CERT-PURGE.md`](CERT-PURGE.md).

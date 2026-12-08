---
phase: 13-project-pnl
plan: 02
subsystem: database
tags: [pnl, snapshot, drizzle, postgres, migration, trigger, cutover, append-only]

requires:
  - phase: 13-project-pnl
    provides: "13-01 PnlResult 모양(kind ok | no_revision · basisKind · 굳기 세 금액 · uncomputable · lines/orphanDocs 트레이스 · PNL_FORMULA_VERSION 1)"
  - phase: 08-cutover
    provides: "전환 표 분류(domain/cutover/tables.ts) · deleteAll · cutover-tables 가드"
provides:
  - "표 project_pnl_snapshots(0053) — 승인 차수마다 한 행, 유일 (settlement_approval_id, round), 금액 bigint 여덟 칸, 수익률 칸 없음"
  - "불변 트리거 project_pnl_snapshots_immutable()(0054) — UPDATE · TRUNCATE 늘 거부, DELETE는 tx 설정 app.pnl_snapshot_purge = on일 때만"
  - "PURGE_FLAG_TABLES(domain/cutover/tables.ts) — 전환 apply(deleteAll) · 견본 purge만 삭제 허용 설정을 켠다"
affects: [13-10]

actuals:
  tokens: 148141
  tasks: 2
  commits: 2
plan_head_before: 82fddb3f42c3ba0f5c1fb535dcef86df6bca45ab

tech-stack:
  added: []
  patterns:
    - "불변 표의 허용 삭제 = 같은 tx에서만 사는 set_config(이름, 'on', true) — 표 이름 → 설정 이름은 PURGE_FLAG_TABLES 한 곳"
    - "자동 FK 이름이 63바이트를 넘으면 drizzle foreignKey({ name })로 짧은 이름을 붙인다(squawk identifier-too-long)"

key-files:
  created:
    - db/schema/project-pnl-snapshots.ts
    - db/migrations/0053_phase13_pnl_snapshots.sql
    - db/migrations/0054_phase13_pnl_snapshots_immutable.sql
    - db/migrations/meta/0053_snapshot.json
    - db/migrations/meta/0054_snapshot.json
    - test/integration/schema/pnl-snapshots-immutable.test.ts
  modified:
    - db/schema/index.ts
    - db/migrations/meta/_journal.json
    - domain/cutover/tables.ts
    - repositories/cutover.ts
    - scripts/demo-data.ts
    - test/integration/cutover-demo-delete.test.ts
    - test/integration/demo-data.test.ts

key-decisions:
  - "Task 1 = option-b 「표 + 불변 트리거」(사용자 2026-12-08 22:28 KST). 칸 목록 수정 없음"
  - "basis_kind는 NULL 허용 + ok일 때만 NOT NULL — 플랜의 「no_revision이면 NULL」을 허용으로 읽었다(13-01 no_revision 결과도 basisKind 값을 갖는다 — 13-10이 어느 쪽으로 써도 들어간다)"
  - "수익금 = 기준 − 확정 비용도 ok 행 CHECK에 넣었다(success_criteria 「수익금 식 … 칸 관계로 지켜진다」, 13-01 computeProjectPnl과 같은 식)"
  - "round >= 1 CHECK — 첫 제출이 current_round 1(domain/approvals/index.ts:342), 재제출은 +1(:886)"
  - "rollback.sh 스키마 하한을 올리지 않는다 — 더하기만이고 옛 리비전은 이 표를 읽지도 쓰지도 않는다"

patterns-established:
  - "불변 표를 전환 · 견본 삭제 분류에 넣을 때: DELETE_ORDER 순서 + PURGE_FLAG_TABLES 설정, FK 유지, replica 모드 금지"

requirements-completed: []

coverage:
  - id: D1
    description: "스냅샷 표 · 유일 · CHECK(금액 NOT NULL · 확정 = 증빙 · 예상 = 세 금액 합 · 수익금 = 기준 − 확정) · no_revision 삽입"
    requirement: PL-04
    verification:
      - kind: integration
        ref: "test/integration/schema/pnl-snapshots-immutable.test.ts"
        status: pass
    human_judgment: false
  - id: D2
    description: "불변 트리거 — UPDATE · TRUNCATE · 설정 없는 DELETE 거부, 설정 켠 DELETE 통과 · 같은 tx UPDATE 거부 · 다음 tx 다시 거부"
    requirement: PL-04
    verification:
      - kind: integration
        ref: "test/integration/schema/pnl-snapshots-immutable.test.ts#project_pnl_snapshots 불변 트리거"
        status: pass
    human_judgment: false
  - id: D3
    description: "전환 분류 · 전환 apply · 견본 purge가 스냅샷 행이 있어도 FK 위반 없이 끝난다"
    verification:
      - kind: integration
        ref: "test/integration/cutover-tables.test.ts · cutover-demo-delete.test.ts · demo-data.test.ts · cutover-concurrency.test.ts"
        status: pass
    human_judgment: false
  - id: D4
    description: "스키마 PR(위험 경로) — /review · /cso · Opus 독립 검토 뒤 사용자 머지"
    verification: []
    human_judgment: true
    rationale: "위험 경로(db/schema · db/migrations) PR은 사용자가 GitHub에서 머지한다. 이 실행은 푸시 금지 지시라 PR을 열지 않았다"

duration: 25min
completed: 2026-12-08
status: complete
---

# Phase 13 Plan 02: 정산 스냅샷 표 Summary

> **사용자 알림:** 스키마 브랜치 `claude/13-pnl-snapshot-schema`(커밋 `71194dd2` · `d41d134d`)는 아직 푸시 · PR 전이다. 게이트(`/review` · `/cso` · Opus 독립 검토)를 거쳐 PR을 연 뒤, **위험 경로라 사용자가 GitHub에서 머지**한다. 13-10은 그 머지 뒤 시작한다.

**append-only 표 project_pnl_snapshots(0053)와 불변 트리거(0054, DELETE는 tx 설정 app.pnl_snapshot_purge = on일 때만). 전환 apply와 견본 purge가 그 설정을 켜고 스냅샷 행을 정산 문서보다 먼저 지운다.**

## Performance

- **Duration:** 약 25분
- **Completed:** 2026-12-08
- **Tasks:** 2/3(Task 1 결정은 사용자 답으로 넘김, Task 2 완료, Task 3 PR · 게이트는 열린 일)
- **Files modified:** 13

## Accomplishments
- 새 표 `project_pnl_snapshots`: id · project_id → projects · settlement_approval_id → settlement_approvals · round · result_kind('ok'|'no_revision') · basis_kind · bigint 금액 여덟(basis · quote · expected_cost · confirmed_cost · cost_proven · cost_approved · cost_estimated · profit) · uncomputable_count · excluded_krw · trace jsonb · formula_version · taken_at · taken_by → users. 유일 (settlement_approval_id, round), 인덱스 project_id. 수익률 칸 없음.
- 불변 트리거 셋(BEFORE UPDATE 행 · BEFORE DELETE 행 · BEFORE TRUNCATE 문장). 함수 search_path는 pg_catalog, pg_temp. 거부는 P0001 'project_pnl_snapshots is append-only'.
- 전환 표 분류: `DELETE_ORDER`에서 `settlement_approvals` 바로 앞. `PURGE_FLAG_TABLES = { project_pnl_snapshots: "app.pnl_snapshot_purge" }`. `deleteAll`과 `purgeDemoData`가 같은 tx에서 `set_config(…, 'on', true)`를 켠다.

## Task Commits

스키마 브랜치 `claude/13-pnl-snapshot-schema`(base origin/main `82fddb3f`), 페이즈 브랜치에는 코드가 없다:
1. **Task 1: 표 모양 결정** — 사용자 답 option-b(2026-12-08 22:28 KST), 커밋 없음
2. **Task 2a: 표 + 불변 트리거 + 분류 + 시험** — `71194dd2` (feat: add project pnl snapshot table with append-only trigger)
3. **Task 2b: 전환 apply · 견본 purge 맞춤 + 시험** — `d41d134d` (feat: let cutover apply and demo purge clear pnl snapshots)

마이그레이션 번호: `0053_phase13_pnl_snapshots`(generate) · `0054_phase13_pnl_snapshots_immutable`(generate --custom). 예상 번호와 같다.

## 확인 결과
- `current_round` 시작 값: 첫 제출이 1(`domain/approvals/index.ts:342`), 재제출은 +1(`:886`) → CHECK `round >= 1`. 줄 상한은 RESEARCH Open Q3대로 300.
- 로컬 dev DB(`erp`)에 `pnpm db:migrate` 적용 성공. 트리거 셋과 제약 열 개 존재를 확인했다. 통합 시험 DB(`erp_test`)에는 globalSetup이 적용했다.
- 시험(스키마 워크트리): `pnpm lint:sql` 0 issues(55 files) · migration-journal 7/7 · pnl-snapshots-immutable 16/16 · cutover-tables 6/6 · cutover-demo-delete 19/19 · demo-data 29/29 · cutover-concurrency 4/4 · `pnpm typecheck` 0 · `pnpm lint` 0 error · 단위 전체 6855 passed / 6 skipped(427 files).
- acceptance grep: 기존 표 ALTER 0 · `profit_rate` 0 · PL-07 금지어 0(새 파일 셋 · tables.ts · cutover.ts/demo-data.ts 추가 9줄) · `pnl_snapshot_purge` 문자열은 `domain/cutover/tables.ts` 한 파일뿐(cutover.ts · demo-data.ts는 상수 `PURGE_FLAG_TABLES`로 읽는다 — 플랜의 「세 파일뿐」보다 좁다).

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] settlement_approval_id FK 자동 이름이 63바이트를 넘었다**
- **Found during:** Task 2(lint:sql)
- **Issue:** drizzle 자동 이름 `project_pnl_snapshots_settlement_approval_id_settlement_approvals_id_fk`(72바이트)를 squawk identifier-too-long이 잡았다. PostgreSQL이 잘라 내면 스냅샷 JSON 이름과 DB 이름이 어긋난다.
- **Fix:** `foreignKey({ name: "project_pnl_snapshots_settlement_approval_id_fk" })`로 이름을 붙였다. 첫 generate 산출물(0053/0054 · 스냅샷 · 저널 항목)은 지우고 다시 generate했다. 이미 적용한 로컬 dev DB는 내 두 마이그레이션 행 · 표 · 함수를 한 tx에서 되돌리고 다시 적용했다(로컬 dev DB만 해당, 운영 무관).
- **Commit:** `71194dd2`

**2. [Rule 3 - Blocking] 0053에 lock_timeout · statement_timeout**
- **Issue:** squawk require-lock-timeout · require-statement-timeout. FK 셋이 부모 표에 SHARE ROW EXCLUSIVE를 잡는다.
- **Fix:** 0050 · 0030 선례대로 generate 산출물 머리에 주석과 `SET LOCAL lock_timeout = '1s'` · `statement_timeout = '5s'`를 넣었다(저널 · 스냅샷 JSON은 손대지 않음).

**3. [판단] CHECK 해석**
- basis_kind는 NULL 허용(ok면 NOT NULL). 수익금 = 기준 − 확정 비용 CHECK를 더했고, uncomputable_count >= 0도 넣었다. 근거는 key-decisions에 있다.

## Issues Encountered
- 시험 픽스처가 `projects.pre_estimate_amount_krw`(NOT NULL)를 빠뜨려 처음에 16건 모두 23502였다 → 픽스처에 0을 넣어 해결.

## 열린 일 (Task 3 — 이 실행 범위 밖)
- 푸시 · PR 열기 · `/review` · `/cso` · Opus 독립 검토 1명은 아직 하지 않았다(오케스트레이터가 푸시 금지). 기록 경로는 그때 이 SUMMARY에 더한다.
- 푸시 전에 `git fetch origin && git merge origin/main`으로 번호 충돌을 본다. 겹치면 0053/0054 · 스냅샷 · 저널을 지우고 다시 generate한다(0054 본문은 손으로 다시 채운다).
- 로컬 공유 DB `erp` · `erp_test`에 0053/0054가 적용돼 있다. 이 표가 없는 브랜치(페이즈 브랜치 등)에서 `cutover-tables.test.ts`를 돌리면 「분류 밖 표」로 붉다. 스키마 PR이 머지되고 main을 받으면 풀린다(또는 `pnpm db:reset:test`).
- PL-04는 쓰기(승인 훅) · 읽기(고정 판정)가 13-10 몫이라 requirements 완료 표시를 하지 않았다.

## Next Phase Readiness
- 13-10: 사용자가 스키마 PR을 머지한 뒤 페이즈 브랜치에서 `git merge origin/main` → `projectPnlSnapshots`에 insert · select만 한다. no_revision이면 금액 칸을 비우고, ok면 CHECK 항등식을 만족하는 값(13-01 computeProjectPnl 결과)을 그대로 쓴다.

## Self-Check: PASSED
- 파일 넷(스키마 · 0053 · 0054 · 시험) 존재, 커밋 71194dd2 · d41d134d 존재(스키마 브랜치).

## 독립 검토 SHOULD-FIX 반영 (2026-12-08, 스키마 브랜치 `claude/13-pnl-snapshot-schema`, 미푸시)
- 근거: `/mnt/project-files/13-review/exec-02/independent-review.md` SF-1 · SF-2. 각 수정은 실패 시험을 먼저 보고(RED) 고쳤다.
- **SF-1 `44688f6f`** — CHECK `project_pnl_snapshots_non_ok_amounts_check` 추가: `result_kind = 'ok'`가 아니면(no_revision) 금액 여덟 칸이 모두 NULL. 13-01 `PnlNoRevisionResult`가 여덟 칸을 null로 정한다. basis_kind는 DTO가 값을 실어 묶지 않고, uncomputable_count · excluded_krw는 NOT NULL 그대로다.
  - PR 미머지라 ALTER를 더하지 않고 `drizzle-kit drop`으로 0054 · 0053을 지운 뒤 `pnpm db:generate`(0053_phase13_pnl_snapshots) · `--custom`(0054_phase13_pnl_snapshots_immutable, 트리거 SQL 동일)으로 다시 만들었다. FK 이름 · SET LOCAL · 머리 주석 유지.
  - 로컬 `erp` · `erp_test`: 옛 표 · 함수 · 마이그레이션 행 둘을 DB마다 한 tx로 되돌리고 다시 적용, 트리거 셋 · CHECK 여섯 확인.
- **SF-2 `bf1c38bc`** — purge가 스냅샷을 `project_id IN 견본 프로젝트 OR settlement_approval_id IN 견본 정산 문서`로 지운다. 어긋난 행 시험이 수정 전 23503으로 실패하고 수정 뒤 통과.
- 시험: lint:sql 0 issues · typecheck · lint 통과, migration-journal 7/7, 단위 6855 통과(6 skip), 통합 pnl-snapshots-immutable 25 · cutover-tables 6 · cutover-demo-delete 19 · demo-data 30 · cutover-concurrency 4 모두 통과.

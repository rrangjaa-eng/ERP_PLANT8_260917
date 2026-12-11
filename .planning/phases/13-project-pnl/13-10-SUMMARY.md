---
phase: 13-project-pnl
plan: 10
subsystem: pnl-snapshot
status: complete
tags: [pnl, snapshot, settlement, approvals, money, evidence, risk-money, risk-approvals]
requires: [13-01 손익 계산 · 트레이스, 13-02 표 project_pnl_snapshots(#414 — 불변 트리거 · 삭제 플래그 · (결재, 차수) 유일), 13-03 basisLine · changeLine, 13-05 근거 화면, 13-07 · 13-08 /pnl 목록]
provides: [정산 최종 승인 tx 안 손익 스냅샷(takePnlSnapshot), 고정 읽기(frozen · notFrozen · changedSinceFrozen), 고정 근거 화면(트레이스 숫자 · 당시 증빙 id), 고정 인쇄 · 목록 합계, #414 /review 후속(삭제 플래그 off 복귀 · 불변 표 시험)]
affects: [정산 최종 승인 트랜잭션(스냅샷이 던지면 승인 전체 롤백), 상세 · 근거 · 인쇄 · 목록 손익 값, cutover deleteAll · demo purge(플래그), 페이즈 PR 게이트(/review + /cso — domain/settlements는 훅 목록 밖이라 직접 호출)]
tech-stack:
  added: []
  patterns: [스냅샷 project_id는 입력이 아니라 settlement_approvals 행에서, 원천 행 FOR SHARE를 어떤 손익 읽기보다 먼저(지출결의 → 견적 줄 → 카드 사용 → 원 구매 요청, 표마다 id 순), 최신 차수 = alias + max 서브쿼리(DbOrTx에 selectDistinctOn 없음), 고정 근거 화면의 줄 번호 · 이름 · 문서 번호는 라이브 결과에서 id로, 당시 증빙 id는 주인별(자기 붙임 · 원 구매 요청 붙임)로 따로]
key-files:
  created:
    - domain/pnl/snapshot.ts
    - domain/pnl/trace.ts
    - repositories/pnl-snapshots.ts
    - test/unit/pnl/snapshot-trace.test.ts
    - test/integration/fixtures/pnl-snapshot.ts
    - test/integration/pnl-snapshot.test.ts
  modified:
    - domain/settlements/index.ts
    - domain/pnl/access.ts
    - domain/pnl/load.ts
    - domain/pnl/evidence.ts
    - domain/evidence-records/linked.ts
    - repositories/evidence-record-links.ts
    - repositories/cutover.ts
    - scripts/demo-data.ts
    - test/unit/row-scope-disposition.test.ts
    - test/unit/pnl/list-cells.test.ts
    - test/integration/pnl-evidence.test.ts
    - test/integration/print-settlement.test.ts
    - test/integration/cutover-demo-delete.test.ts
    - test/integration/demo-data.test.ts
    - test/integration/schema/pnl-snapshots-immutable.test.ts
    - test/integration/fixtures/payments.ts
    - test/e2e/project-pnl.spec.ts
key-decisions:
  - "같은 (정산 결재, 차수)가 두 번 승인되면 ON CONFLICT 없이 평범한 insert — 유일 키 위반이 승인 전체를 롤백한다(플랜이 오류 · 롤백으로 정함, #414 /review 4)"
  - "스냅샷 project_id는 settlement_approvals 행에서 읽고 입력으로 받지 않는다(#414 /review 2) — findSettlementSnapshotTarget 추가"
  - "taken_by는 실제 사람만 — SYSTEM_VIEWER면 PnlSnapshotError로 거부(#414 /review 3)"
  - "cutover deleteAll · demo purgeDemoData는 삭제 직후 app.pnl_snapshot_purge를 'off'로 되돌린다(#414 /review 1)"
  - "고정 근거 화면의 증빙 하위 행은 승인 당시 증빙 기록 id로 다시 읽되 내용 · 권한은 지금 값, 지금 없는 기록은 missingEvidence(결정 U5 · R2-1)"
requirements-completed: [PL-04]
duration: 61m+ (원장 생성 03:56Z → 04:57Z; 압축 이전 작업 일부는 원장 생성 전)
completed: 2026-12-10
plan_head_before: 95338683d8a614d999046d13e6e03f81ea75e3d3
actuals:
  tokens: 39352
  tasks: 3
  commits: 6
---

# Phase 13 Plan 10: 정산 승인 손익 스냅샷 Summary

정산 결재가 최종 승인되는 트랜잭션 안에서 원천 행을 FOR SHARE로 잠근 뒤 손익을 계산해 `project_pnl_snapshots`에 한 행(차수별, 트레이스 포함)으로 굳히고, 상세 · 목록 · 인쇄 · 근거 화면이 그 값을 읽으며 승인 뒤 변화는 `승인 이후 변경 있음`(C에게만 지금 확정 비용 금액)으로만 알린다.

## Commits (95338683..394509d7, 6개)

| Hash | 내용 |
|------|------|
| 14146e0a | feat — Task 1: 최종 승인 훅에서 takePnlSnapshot(잠금 → 계산 → insert), trace.ts 분리, 스냅샷 저장소 |
| 08f36455 | fix — #414 후속 1: cutover · demo 삭제 직후 purge 플래그 off |
| 554300e6 | test — #414 후속 5: 금액 칸 8개 NULL → 23514, TRUNCATE settlement_approvals CASCADE 거부 |
| 7af6f7e6 | test — demo-data 시험의 불필요한 캐스트 제거(lint) |
| 3626c708 | feat — Task 2: frozen · changedSinceFrozen DTO, 되돌리기 · 재승인 · 범위 · 롤백 · 고정 근거 화면 숫자 · 인쇄 |
| 394509d7 | feat — Task 3: 고정 근거 화면 당시 증빙(결정 U5), E2E 고정 사례 |

## 검증 (실제 실행)

- `pnpm test:unit` 전체: 432 files passed · 1 skipped, 6955 tests passed · 6 skipped
- `pnpm lint` 0 · `pnpm typecheck` 0
- 통합: pnl-snapshot · pnl-evidence · print-settlement 61 passed(마지막 픽스처 변경 뒤), pnl-evidence + evidence-attach 71 passed, leak-scan · pnl-access · pnl-list-detail · evidence-records 6961 passed, Task 2 13파일 묶음 7119 passed, cutover-demo-delete + demo-data 51, pnl-snapshots-immutable 34
- E2E `CI=true`(프로덕션 빌드): project-pnl · settlement-approval · settlement-reopen · pm-settlement-flow · print-settlement → desktop 38 passed, visual 프로젝트 18 skipped(이 스펙들의 [visual] 사본 — 기존 동작)
- CLI: `pnpm build:cli` 성공, cutover-cli · demo-data 번들이 로드되어 사용법으로 끝남(exit 2 / 1)
- 수용 grep: domain/pnl에 recordAction · appendActionLog 없음, load.ts profitRatePctOf 3회, linked.ts projectLinkedSupplyRows 3회, evidence.ts listFrozenEvidenceByOwners 2회, 13-10 커밋에 app/ · ui/ 경로 없음
- 경합 사례 변이 확인: 구매 요청 잠금을 빼면 「떼기 먼저」가 waitForLockWaiter 시간 초과로 빨개짐(되돌림)

## 잠금 순서 (repositories/pnl-snapshots.ts lockPnlSourcesForShare)

정산 결재 행(승인 경로) → 지출결의(삭제 안 됨) → 견적 줄(모든 차수, `FOR SHARE OF quote_lines`) → 그 줄의 카드 사용(보관 안 됨) → 그 카드의 원 구매 요청. 표마다 질의 하나 · id 순. 어떤 손익 읽기보다 먼저 잡는다(domain/pnl/snapshot.ts).

## Deviations from Plan

### Auto-fixed / 설계 조정

1. **[Rule 2 - 보안] projectId를 입력으로 받지 않음** — takePnlSnapshot은 `{ documentId, takenBy }`만 받고 project_id · 차수는 `findSettlementSnapshotTarget`(새 저장소 함수)로 settlement_approvals 행에서 읽는다(#414 /review 2). 커밋 14146e0a.
2. **[Rule 2 - 보안] SYSTEM_VIEWER 거부** — taken_by가 시스템이면 PnlSnapshotError(#414 /review 3). 14146e0a.
3. **[설계] trace.ts 분리** — 트레이스 타입 · 파서를 domain/pnl/trace.ts로 떼어 import 순환을 피함(import-cycles 시험 통과). 14146e0a.
4. **[결정 기록] ON CONFLICT 없음** — 같은 (결재, 차수) 재승인은 유일 키 위반으로 승인 전체 롤백(#414 /review 4).
5. **[Rule 3] selectDistinctOn 대신 alias + max 서브쿼리** — DbOrTx 타입에 selectDistinctOn이 없음.
6. **[Rule 3] row-scope-disposition 처분표에 frozenOf용 ByProject 원시 두 줄 exempt 추가**, list-cells 단위 픽스처에서 changedSinceFrozen 줄 제거(목록 DTO에 그 키 없음 — 결정 Q8).
7. **[Rule 1 - 시험 전제] 「범위 무관」** — 경영관리 본부장이 그 프로젝트를 볼 수 있어 전제가 틀렸음. `loadProjectPnl(mgmtHead)`가 null임을 단언하는 꼴로 바꾸고 설정 복원은 finally에 둠.
8. **[Rule 1 - 시험 전제] 「부분 집행」 금액** — 플랜 1,000,000 · 600,000 · 1,200,000 대신 픽스처 분할 줄 실제 값 10,000,000 · 6,000,000 · 12,000,000(남은 실행가 4,000,000)으로 통합 · E2E 모두 검증.
9. **[설계] 고정 근거 화면의 줄 번호 · 이름 · 문서 번호는 라이브 결과에서 id로** 가져온다(트레이스에 자유 글자 키 없음 — 플랜 트레이스 타입 그대로). 금액 · 굳기 · 실행가는 트레이스.
10. **[Rule 3] 스냅샷 픽스처에서 vitest import 제거** — E2E(Playwright)가 같은 픽스처를 쓰므로 자동 정산 확인을 throw로 바꿈. 394509d7.
11. **[Rule 1] E2E 공유 DB ③단** — 다른 스펙이 경영관리본부 책임자를 세우면 지출결의 ③단이 살아나 분할 결재가 대표 승인에서 「지금 담당이 아님」으로 막힘. payments 픽스처의 `approveMgmtStepIfHeld`를 export해 같은 길로 넘김(payments.ts는 export 한 단어만 변경). 394509d7.
12. **[Rule 1 - 시험 전제] E2E 기준 줄** — 픽스처가 발행 1,000,000을 넣어 기준 줄은 `발행 합계 1,000,000`(견적 합계 아님). 기대값을 고침.
13. **leak-scan.test.ts** — 플랜은 「확인만」. 새 DTO는 이미 import되는 domain/pnl/access에 등록되어 변경 없이 통과.

### #414 /review 후속 처리

1 플래그 off 복귀(08f36455, RED 확인 후) · 2 project_id 출처 · 3 SYSTEM_VIEWER 거부 · 4 ON CONFLICT 없음 · 5 불변 표 시험(554300e6 — 특성화 시험이라 처음부터 초록) · 6 롤백 바닥(아래).

## 롤백 바닥 (주의)

이 플랜은 마이그레이션을 더하지 않았다. 그러나 #414(0053 · 0054) 아래로 되돌릴 때는 조심해야 한다 — 스냅샷 행이 생긴 뒤에는 project_pnl_snapshots의 FK가 13 이전 리비전의 cutover · demo 삭제(그 코드는 스냅샷 표와 purge 플래그를 모른다)를 막는다. 13 이전 코드로 롤백하려면 스냅샷 행을 먼저 플래그와 함께 지우거나 스키마 롤백을 같이 해야 한다.

## 처음부터 초록이었던 시험 (특성화)

- pnl-snapshots-immutable 추가 사례(NULL 8칸 · TRUNCATE CASCADE) — 트리거 · 제약이 #414에 이미 있음
- Task 3 「당시 증빙 지금 내용」 · 「당시 증빙 비공개」 — 지금 내용 · 지금 권한은 기존 투영이 이미 보장(나머지 3사례는 RED 확인 뒤 GREEN)

## 확인하지 못한 것

- 전체 통합 · 전체 E2E 스위트는 돌리지 않았다(§5 — PR ready 뒤 CI가 한 번). 손댄 파일 관련 묶음만 실행.
- 모바일(375) 손익 스펙(mobile-project-pnl · mobile-pnl-evidence)은 이 플랜이 바꾸지 않아 돌리지 않음.
- 프로덕션 규모의 잠금 대기 시간은 측정하지 않음(경합 사례는 기능 순서만 확인).
- `next build`가 간헐적으로 Next.js 보안 권고 안내를 띄우고 멈췄다(재시도하면 통과). 지시대로 `next upgrade`는 실행하지 않았다 — 판단은 사용자 몫.

## Known Stubs

없음.

## Threat Flags

없음 — 새 엔드포인트 · 인증 경로 없음. 새 읽기 경로(listLinksWithRecordsByOwnerRecords)는 구매 요청 주인을 범위로 거른 뒤 기존 projectLinkedSupplyRows 투영을 거친다.

## Self-Check: PASSED

- 파일 존재: domain/pnl/snapshot.ts · domain/pnl/trace.ts · repositories/pnl-snapshots.ts · test/integration/pnl-snapshot.test.ts · test/integration/fixtures/pnl-snapshot.ts · test/unit/pnl/snapshot-trace.test.ts
- 커밋 존재: 14146e0a · 08f36455 · 554300e6 · 7af6f7e6 · 3626c708 · 394509d7

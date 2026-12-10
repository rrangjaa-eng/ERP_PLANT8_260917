---
phase: 13-project-pnl
verified: 2026-12-10T07:30:00Z
status: passed
score: 7/7 roadmap success criteria verified (10/10 plans' must-haves spot-checked, 0 failed)
covered_files:
  - .planning/REQUIREMENTS.md
  - .planning/phases/13-project-pnl/13-01-PLAN.md
  - .planning/phases/13-project-pnl/13-01-SUMMARY.md
  - .planning/phases/13-project-pnl/13-02-PLAN.md
  - .planning/phases/13-project-pnl/13-02-SUMMARY.md
  - .planning/phases/13-project-pnl/13-03-PLAN.md
  - .planning/phases/13-project-pnl/13-03-SUMMARY.md
  - .planning/phases/13-project-pnl/13-04-PLAN.md
  - .planning/phases/13-project-pnl/13-04-SUMMARY.md
  - .planning/phases/13-project-pnl/13-05-PLAN.md
  - .planning/phases/13-project-pnl/13-05-SUMMARY.md
  - .planning/phases/13-project-pnl/13-06-PLAN.md
  - .planning/phases/13-project-pnl/13-06-SUMMARY.md
  - .planning/phases/13-project-pnl/13-07-PLAN.md
  - .planning/phases/13-project-pnl/13-07-SUMMARY.md
  - .planning/phases/13-project-pnl/13-08-PLAN.md
  - .planning/phases/13-project-pnl/13-08-SUMMARY.md
  - .planning/phases/13-project-pnl/13-09-PLAN.md
  - .planning/phases/13-project-pnl/13-09-SUMMARY.md
  - .planning/phases/13-project-pnl/13-10-PLAN.md
  - .planning/phases/13-project-pnl/13-10-SUMMARY.md
  - app/(app)/layout.tsx
  - app/(app)/pnl/(list)/page.tsx
  - app/(app)/pnl/[projectId]/page.tsx
  - app/(app)/pnl/_components/pnl-lines.ts
  - app/(app)/pnl/_components/pnl-numbers.tsx
  - app/(app)/projects/[id]/page.tsx
  - app/print/settlements/[id]/page.tsx
  - db/schema/project-pnl-snapshots.ts
  - domain/pnl/access.ts
  - domain/pnl/cost.ts
  - domain/pnl/evidence.ts
  - domain/pnl/load.ts
  - domain/pnl/snapshot.ts
  - domain/pnl/trace.ts
  - domain/settlements/index.ts
  - repositories/pnl-reads.ts
  - repositories/pnl-snapshots.ts
  - test/unit/pnl/no-company-names.test.ts
  - ui/shell/role-menu.ts
covered_digest: "v1:sha256:bf404e508cfa527455dbc76ab3cf4e02407279c42a45c6d32156f60e881175f3"
behavior_unverified: 0
overrides_applied: 0
---

# Phase 13: 프로젝트 손익 Verification Report

**Phase Goal:** 손익을 볼 수 있는 사람이 프로젝트 상세와 `/pnl`에서 견적·예상 비용·확정 비용·수익을 한 계산식으로 보고(근거 권한이 있으면 근거 줄까지 내려가고), 정산 결재가 승인된 프로젝트의 손익은 그 순간 값으로 남는다 — 써 보기 흐름이 손익에서 끊기지 않는다
**Verified:** 2026-12-10 (branch `claude/project-thread-nq3qa9`, head `70368da4`, 13-02 schema #414 merged in)
**Status:** passed
**Re-verification:** No — initial verification

## Goal Achievement

### Observable Truths (ROADMAP Success Criteria)

| # | Truth | Status | Evidence |
|---|-------|--------|----------|
| 1 | 상세에 견적/예상/확정/수익금·수익률, 계산 불가는 합계 제외 + 「계산 불가(이유)」·건수 (PL-01) | ✓ VERIFIED | `domain/pnl/cost.ts` `computeProjectPnl` (uncomputable: NO_BASIS/ORPHAN_DOC/MISSING_AMOUNT/NO_CURRENT_REVISION, 0으로 채우지 않음); `app/(app)/projects/[id]/page.tsx:179-187,340-345` → `PnlNumbers`; `pnl-lines.ts` 줄 글자. unit `test/unit/pnl/cost.test.ts`·`pnl-lines.test.ts` 통과 |
| 2 | 줄마다 가장 굳은 값 하나, 목록·상세 한 식, 「목록 합계 = 상세 합계」 시험 (PL-02) | ✓ VERIFIED | 문서 있으면 문서 공급가(증빙 붙음 → proven, 아니면 approved — `expenseCostBasis`), 없으면 실행가(estimated); 목록·상세·인쇄·스냅샷 모두 `resolvePnl`/`resolvePnlLive` → `computeProjectPnl`. 통합 `pnl-list-detail.test.ts:179` 「목록 합계 = 상세 합계」 로컬 실행 통과 |
| 3 | `/pnl` 목록(손익 보기), 근거 권한은 견적 줄·지출결의·증빙까지, 권한 없으면 목록 없음, 근거 없으면 숫자만 (PL-03) | ✓ VERIFIED | `pnlAccess` (can pnl.view ∧ quote.amount ∧ revenue.issued_amount; C = +pnl.amount) `domain/pnl/access.ts:26`; `(list)/layout.tsx:11` notFound; 메뉴 `app/(app)/layout.tsx:58` 같은 함수; `/pnl/[projectId]` `loadPnlEvidence`; `drillable` 있을 때만 링크(`projects/[id]/page.tsx:345`). 통합 `pnl-access.test.ts`(A/B/C 계급), `pnl-evidence*.test.ts`, `leak-scan.test.ts` 통과 |
| 4 | 정산 승인 프로젝트는 설정을 바꿔도 손익 그대로 (PL-04) | ✓ VERIFIED | `domain/settlements/index.ts:581` 최종 승인 같은 tx에서 `takePnlSnapshot`; `project_pnl_snapshots` (마이그 0053·0054, append-only trigger); `frozenOf` 판정 `load.ts`. 통합 `pnl-snapshot.test.ts:455` 「설정 변경(수익률 기준선)에도 숫자 칸 그대로」, :402 증빙 무효 후 불변, :345 롤백 — 통과 |
| 5 | 매출 기준 표시(정산·완료 + 발행 줄 → 발행 합계, 아니면 견적), 공급가액 기준 (PL-05) | ✓ VERIFIED | `profitBasisFor` 재사용 `cost.ts:153`; `pnl-lines.ts:29` `공급가액 · 매출 기준 {견적 합계|발행 합계 N}`; 통합 「기준 섞임 합계」·「자동 정산 순서」 통과 |
| 6 | 숫자마다 굳기(증빙 확정/승인됨/실행가 추정) 구분, 누르면 구분별 금액·근거 줄 (PL-06) | ✓ VERIFIED | `costByTier`·`weakestTier`·트레이스 행 굳기는 `computeProjectPnl`에서만; S1 줄 2 `승인됨`/`실행가 추정`, 확정 비용 = 증빙 확정; `pnl-numbers.tsx:17-45` 숫자 → `/pnl/{id}` 또는 `?tier=proven`; 근거 화면 tier 거름 |
| 7 | 손익 새 코드에 PLANT8·조직 이름 없음 시험 통과, 권한은 키로 (PL-07) | ✓ VERIFIED | `test/unit/pnl/no-company-names.test.ts` (범위: domain/pnl, repositories/pnl-*, 스키마, 마이그, app/(app)/pnl(리저브 제외), settlements/index.ts, cutover/tables.ts) 로컬 통과; access.ts는 `can`·`visible`만 |

**Score:** 7/7 truths verified (0 present-behavior-unverified)

### Plan must-haves (10 plans)

모든 PLAN `must_haves.truths`를 코드에 대조해 spot-check했다(전부 읽은 것은 아님 — 핵심 경로: 계산식·접근·로더·스냅샷 훅·화면 배선). 실패 0. 대표 확인:
- 13-01: `profitRatePctOf` 단일, `weakestTier` 행 존재 기준·트레이스 없으면 null, 구매 요청 증빙 P14(`load.ts` requestEvidence), `PNL_READ_CHUNK` 조각 합계·`RangeError`(`accumulatePnlTotals`), cso F-1 거르개 차단(`load.ts` `projectFilters`).
- 13-02: `project_pnl_snapshots` 스키마·마이그 0053/0054가 main(#414)에서 이 브랜치로 들어옴.
- 13-04: 옛 `domain/projects/profit-summary.ts` 없음, `/projects` 머리글 `수익금(실행가)`·`수익률(실행가)`(`app/(app)/projects/list-columns.ts:14-15`), 인쇄는 `loadProjectPnl`.
- 13-09: 메뉴 노출 = `pnlAccess(viewer).view` (`app/(app)/layout.tsx:58`, `ui/shell/role-menu.ts:67`).
- 13-10: 같은 tx·`PnlSnapshotError`·FOR SHARE 잠금(`lockPnlSourcesForShare`) — 잠금 순서는 PR 본문의 정본(project FOR UPDATE → quote lines FOR SHARE → 그 줄 지출결의 → 카드 사용 → 구매 요청)을 기준으로 봄; 13-10-SUMMARY 표는 낡았다(알려진 사항, 갭 아님).

### Prohibitions

test-tier 금지 항목은 대응 시험이 있다(누수 스캔 `leak-scan.test.ts`, `pnl-access.test.ts` 키 부재, `no-company-names.test.ts`, `pnl-evidence*.test.ts` 숨김 금액 역산 방지). judgment-tier(13-01 「domain/permissions/ 수정 없음」, 13-02 FK·백필·사용자 머지): 이 브랜치에 `domain/permissions/` 변경 없음은 SUMMARY/리뷰 기록 기준, 스키마 PR은 #414로 사용자 머지 — 플래그 없음.

### Required Artifacts

| Artifact | Status | Details |
|----------|--------|---------|
| `domain/pnl/cost.ts` (267) | ✓ VERIFIED | 한 식, 순수 함수 |
| `domain/pnl/load.ts` (345) | ✓ VERIFIED | 상세·목록·라이브 입구 |
| `domain/pnl/access.ts` (217) | ✓ VERIFIED | B/C 판정·DTO 투영·registerDto |
| `domain/pnl/evidence.ts` (412) | ✓ VERIFIED | 근거 화면 로더 |
| `domain/pnl/snapshot.ts`·`trace.ts` | ✓ VERIFIED | 스냅샷 쓰기·트레이스 가드 |
| `repositories/pnl-reads.ts`·`pnl-snapshots.ts` | ✓ VERIFIED | 배치 읽기·잠금·insert |
| `app/(app)/pnl/(list)/*`, `[projectId]/*`, `_components/*` | ✓ VERIFIED | 목록·근거·S1 |
| `db/schema/project-pnl-snapshots.ts` + migrations 0053/0054 | ✓ VERIFIED | |

### Key Link Verification

| From | To | Via | Status |
|------|----|-----|--------|
| 프로젝트 상세 page | `loadProjectPnl` | `projects/[id]/page.tsx:181` | WIRED |
| `/pnl` page | `loadPnlList` | `(list)/page.tsx:26` | WIRED |
| `/pnl/[projectId]` | `loadPnlEvidence` | `[projectId]/page.tsx:32` | WIRED |
| 정산서 인쇄 | `loadProjectPnl` | `print/settlements/[id]/page.tsx:45` | WIRED |
| 정산 최종 승인 훅 | `takePnlSnapshot` | `domain/settlements/index.ts:581` (같은 tx) | WIRED |
| 레일 메뉴 | `pnlAccess().view` | `app/(app)/layout.tsx:58` | WIRED |
| 로더(상세·목록) | 스냅샷 고정 값 | `resolvePnl` → `frozenOf` | WIRED |

### Data-Flow Trace (Level 4)

| Artifact | Data | Source | Real Data | Status |
|----------|------|--------|-----------|--------|
| `PnlNumbers` (S1) | `PnlSummaryDto` | `readPnlBatch` DB 배치 → `computeProjectPnl` / 스냅샷 행 | Yes | ✓ FLOWING |
| `/pnl` 표·합계 | rows/totals | `listFilteredProjectIds` + `resolvePnl` 조각 | Yes | ✓ FLOWING |

### Behavioral Spot-Checks

| Behavior | Command | Result | Status |
|----------|---------|--------|--------|
| 계산식·줄 글자·목록 칸·트레이스·이름 금지 | `pnpm vitest run --project unit test/unit/pnl` | 5 files, 87 passed | ✓ PASS |
| 메뉴·로딩·인쇄 칸·SYSTEM 준수·토큰 | `vitest --project unit` role-menu, pnl-loading, profit-cells, system-md-compliance, tokens, side-rail | 6 files, 342 passed | ✓ PASS |
| 목록=상세 합계, 스냅샷 불변·롤백, A/B/C 접근 | `vitest --project integration` pnl-list-detail, pnl-snapshot, pnl-access (로컬 erp_test) | 3 files, 49 passed | ✓ PASS |
| 근거 화면·조각·잠금·누수 스캔 | `vitest --project integration` pnl-evidence, pnl-evidence-chunk, pnl-snapshot-locks, leak-scan | 4 files, 6925 passed | ✓ PASS |

E2E 스펙(`test/e2e/project-pnl*.spec.ts`, `pnl*.spec.ts`, `mobile-*pnl*.spec.ts`)은 이 검증에서 돌리지 않았다.

### Probe Execution

Step 7c: SKIPPED (no probes declared for this phase).

### Requirements Coverage

| Requirement | Source Plan | Status | Evidence |
|-------------|-------------|--------|----------|
| PL-01 | 13-01, 13-03 | ✓ SATISFIED | SC1 (REQUIREMENTS.md 표기만 아직 `Pending` — 추적 표 갱신 필요, 코드 갭 아님) |
| PL-02 | 13-01, 13-04 | ✓ SATISFIED | SC2 |
| PL-03 | 13-01, 13-05~09 | ✓ SATISFIED | SC3 |
| PL-04 | 13-02, 13-10 | ✓ SATISFIED | SC4 |
| PL-05 | 13-01, 13-03 | ✓ SATISFIED | SC5 |
| PL-06 | 13-01, 13-03, 13-05, 13-06 | ✓ SATISFIED | SC6 |
| PL-07 | 13-01 | ✓ SATISFIED | SC7 |

Orphaned requirements: none.

### Anti-Patterns Found

| File | Line | Pattern | Severity | Impact |
|------|------|---------|----------|--------|
| domain/pnl, repositories/pnl-*, app/(app)/pnl, app/print/settlements | — | TBD/FIXME/XXX | none found | — |

### Notes (informational, not gaps)

1. **CI 범위:** PR #413은 draft라 `70368da4`를 포함한 이 브랜치의 모든 커밋에서 CI `integration`·`e2e` 잡이 **skipped**였다(quality·보안 잡만 초록). 그래서 위 통합 시험은 이 검증에서 로컬로 직접 돌렸다. E2E는 이 브랜치 CI에서 한 번도 돌지 않았다 — PR을 ready로 바꾸면 전체 CI가 돈다. 머지 규칙(최신 커밋 CI 초록)이 이것을 막아 주므로 갭으로 두지 않는다. 화면 동작 근거는 페이즈 게이트 `/qa`(23개 흐름 × 4폭 × 5계급, 버그 0)와 `/design-review`(D1 고침)다.
2. **PL-02 해석:** 「증빙액 > 지출결의 승인액 > 견적 실행가」는 문서 공급가액 하나 + 굳기(살아 있는 증빙 → 증빙 확정, 아니면 승인됨)로 구현됐다 — 사용자 카드 2026-12-08 14:34·14:35 결정대로.
3. 알려진 후속(범위 밖, PR 본문): F-a~F-f 성능, `/projects` q/status/teamId 노출, 팀 범위 C 정산서 인쇄 404, U3a 수익 열.
4. `.planning/REQUIREMENTS.md` PL-01 체크박스·추적 표가 `Pending` — 페이즈 완료 때 갱신 대상.

### Human Verification Required

None.

### Gaps Summary

갭 없음. 한 식(`computeProjectPnl`)이 상세·목록·인쇄·근거·스냅샷 모두에 배선되어 있고, 권한 판정은 키로만, 정산 최종 승인 같은 tx에서 스냅샷이 쓰이며 이후 변경·설정 변경에도 고정 값이 보인다는 것이 로컬 통합 시험으로 확인됐다.

---

_Verified: 2026-12-10_
_Verifier: Claude (gsd-verifier)_

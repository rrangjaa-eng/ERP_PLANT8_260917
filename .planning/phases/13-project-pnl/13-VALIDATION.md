---
phase: "13"
slug: "project-pnl"
# status lifecycle: draft (seeded by plan-phase) → validated (set by validate-phase §6)
# audit-milestone §5.5 distinguishes NOT-VALIDATED (draft) from PARTIAL (validated + nyquist_compliant: false) (#2117)
status: draft
nyquist_compliant: false
wave_0_complete: false
created: "2026-12-08"
---

# Phase 13 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution.
> 출처: `13-RESEARCH.md` §Validation Architecture. 태스크별 표는 플랜이 정해지면 플래너가 채운다.

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | Vitest(프로젝트 `unit` · `integration`), Playwright E2E |
| **Config file** | `vitest.config.ts`, `playwright.config.ts` |
| **Quick run command** | `pnpm vitest run --project unit test/unit/pnl` |
| **Full suite command** | `pnpm test` — 작업 중에는 쓰지 않는다(CLAUDE.md §5: 바뀐 파일 관련 단위·통합 + 건드린 화면 E2E만, 전체는 CI) |
| **Estimated runtime** | 단위 ~30초, 관련 통합 ~3분(테스트 DB 하나, 한 번에 하나) |

---

## Sampling Rate

- **After every task commit:** `pnpm lint` + `pnpm typecheck` + 바뀐 파일의 단위 시험
- **After every plan wave:** 위 + 통합 `pnl-*.test.ts`·`settlement-*.test.ts`·`projects-list.test.ts`(한 번에 하나)
- **Before `/gsd-verify-work`:** CI 전체 초록(PR ready 뒤 한 번)
- **Max feedback latency:** 180 seconds

---

## Per-Task Verification Map

| Task ID | Plan | Wave | Requirement | Threat Ref | Secure Behavior | Test Type | Automated Command | File Exists | Status |
|---------|------|------|-------------|------------|-----------------|-----------|-------------------|-------------|--------|
| 13-01-01 | 13-01 | 1 | PL-01 · PL-02 | T-13-03 | `resolvePnl`은 범위 판정 뒤에만 불린다(행 범위 처분표) · 수익금 = 매출 기준 − 확정 비용 | integration + unit | `pnpm vitest run --project integration test/integration/pnl-list-detail.test.ts && pnpm vitest run --project unit test/unit/row-scope-disposition.test.ts` | ❌ W0 | ⬜ pending |
| 13-01-02 | 13-01 | 1 | PL-02 · PL-05 · PL-07 | T-13-04 · T-13-05 · T-13-07 | 수익금 = 매출 기준 − 확정 비용(증빙 확정 금액, 사용자 카드 2026-12-08 14:34) · 예상 비용은 따로 같은 식 · 줄 없는 문서 합계 제외 · 공급가액만 · 분모 차이 둘(P4) 고정 · 회사 이름 판정 없음 | unit | `pnpm vitest run --project unit test/unit/pnl/cost.test.ts test/unit/pnl/no-company-names.test.ts` | ❌ W0 | ⬜ pending |
| 13-01-03 | 13-01 | 1 | PL-02 목록=상세 · PL-03 · PL-06 | T-13-01 · T-13-02 · T-13-06 | A~D 계급 · 범위 밖 · 없는 · UUID 아닌 id → null · B는 근거 키 부재 · 쿼리 수가 프로젝트 수와 무관 · 기준선 설정 없음 폴백 | integration + unit | `pnpm vitest run --project integration test/integration/pnl-list-detail.test.ts test/integration/pnl-access.test.ts && pnpm vitest run --project integration test/integration/leak-scan.test.ts && pnpm vitest run --project unit test/unit/row-scope-guards.test.ts test/unit/row-scope-disposition.test.ts` | ❌ W0 | ⬜ pending |
| 13-02-01 | 13-02 | 1 | PL-04 | T-13-08 | 스냅샷 표 모양(되돌리기 어려운 결정) — 사용자 선택 | checkpoint:decision | 자동 명령 없음 — 사용자 답(option-a · option-b) | N/A | ⬜ pending |
| 13-02-02 | 13-02 | 1 | PL-04 | T-13-08 · T-13-10 · T-13-11 | 유일 (문서, 차수) · ok 행 금액 NOT NULL · 확정 = 증빙 확정 · 예상 = 세 금액 합 CHECK · (option-b) UPDATE/DELETE/TRUNCATE 거부 · 잠금 시간 제한 | unit + integration | `pnpm lint:sql && pnpm vitest run --project unit test/unit/db/migration-journal.test.ts` · `pnpm db:migrate && pnpm vitest run --project integration test/integration/schema/pnl-snapshots-immutable.test.ts` | ✅ 저널 · ❌ W0 불변 | ⬜ pending |
| 13-02-03 | 13-02 | 1 | PL-04 | T-13-12 | 스키마 PR은 별도 브랜치 · 사용자 머지(세션 머지 없음) | gh | `gh pr list --head claude/13-pnl-snapshot-schema --state open …`(13-02 Task 3 verify 그대로) | N/A | ⬜ pending |
| 13-03-01 | 13-03 | 2 | PL-01 · PL-06 | T-13-13 | A 계급은 상세에 손익 블록 DOM 없음 | e2e | `pnpm lint && pnpm typecheck && pnpm build` · `CI=true pnpm test:e2e test/e2e/project-pnl.spec.ts test/e2e/project-info-panel.spec.ts` | ❌ W0 · ✅ 정보 면 | ⬜ pending |
| 13-03-02 | 13-03 | 2 | PL-01 · PL-02 · PL-05 | T-13-14 | 수익금 · 수익률 칸 = 매출 기준 − 확정 비용 · B 이유 줄에 금액 없음 · 굳기 낱말 색 + 글자 | unit + e2e | `pnpm vitest run --project unit test/unit/pnl/pnl-lines.test.ts test/unit/ui/status-map.test.ts test/unit/design-system-docs.test.ts test/unit/design-principles.test.ts` · `CI=true pnpm test:e2e test/e2e/project-pnl.spec.ts test/e2e/mobile-project-pnl.spec.ts` | ❌ W0 | ⬜ pending |
| 13-03-03 | 13-03 | 2 | PL-02 · PL-05 | T-13-15 · T-13-16 | 상세 · 인쇄 같은 로더 · `/projects` 수익 열 값 · SQL 불변(머리글만, 사용자 카드 14:35) | integration + unit + e2e | `pnpm vitest run --project integration test/integration/print-settlement.test.ts && pnpm vitest run --project integration test/integration/projects-list.test.ts` · 13-03 Task 3 verify 둘째 · 셋째 명령 | ✅ 고칠 기존 | ⬜ pending |
| 13-04-01 | 13-04 | 3 | PL-03 · PL-06 | T-13-17 · T-13-20 | `/pnl/{id}` 범위 밖 · 없는 · UUID 아닌 · B → 404, 서버 액션 없음 | integration + unit + e2e | `pnpm vitest run --project integration test/integration/pnl-evidence.test.ts && pnpm vitest run --project unit test/unit/row-scope-disposition.test.ts` · `CI=true pnpm test:e2e test/e2e/pnl-evidence.spec.ts` | ❌ W0 | ⬜ pending |
| 13-04-02 | 13-04 | 3 | PL-03 · PL-06 | T-13-18 · T-13-19 · T-13-21 | 숨긴 문서 · 증빙은 건수만(키 부재) · 숨긴 문서 있는 줄 비용 `—` · tier/page 값 묶음 | integration + e2e | `pnpm vitest run --project integration test/integration/pnl-evidence.test.ts && pnpm vitest run --project integration test/integration/leak-scan.test.ts` · `CI=true pnpm test:e2e test/e2e/pnl-evidence.spec.ts test/e2e/mobile-pnl-evidence.spec.ts test/e2e/mobile-320-no-overflow.spec.ts` | ❌ W0 | ⬜ pending |
| 13-04-03 | 13-04 | 3 | PL-06 | T-13-22 | B 계급 본문에 `/pnl/` 링크 0 | unit + e2e | `pnpm vitest run --project unit test/unit/pnl/pnl-lines.test.ts && CI=true pnpm test:e2e test/e2e/project-pnl.spec.ts test/e2e/pnl-evidence.spec.ts` | ✅ (13-03이 만듦) | ⬜ pending |
| 13-05-01 | 13-05 | 3 | PL-03 | T-13-23 · T-13-24 · T-13-26 · T-13-29 | A → `/pnl` 404 · 범위 밖 프로젝트 이름 없음 · B 행 링크 `/projects/{id}` · 서버 액션 없음 | e2e | `pnpm lint && pnpm typecheck && pnpm build && CI=true pnpm test:e2e test/e2e/pnl.spec.ts test/e2e/reserves.spec.ts test/e2e/page-chrome.spec.ts test/e2e/w5-review-fixes.spec.ts test/e2e/mobile-w5-review-fixes.spec.ts` | ❌ W0 · ✅ 고칠 기존 | ⬜ pending |
| 13-05-02 | 13-05 | 3 | PL-02 목록=상세 · PL-03 | T-13-27 · T-13-28 | 목록 수익금 = 상세 값 · 합계 수익률 = Σ수익금 ÷ Σ매출 기준 · 필터 값 묶음 · 정렬 단추 없음 | unit + e2e | `pnpm vitest run --project unit test/unit/pnl/list-cells.test.ts` · `CI=true pnpm test:e2e test/e2e/pnl.spec.ts test/e2e/mobile-pnl.spec.ts test/e2e/projects-list.spec.ts` | ❌ W0 | ⬜ pending |
| 13-05-03 | 13-05 | 3 | PL-03 | T-13-25 | 메뉴 노출 = 404 문턱(한 함수) · 하단 탭 불변(사용자 카드 14:34) | unit + e2e | `pnpm vitest run --project unit test/unit/ui/role-menu.test.ts test/unit/ui/side-rail.test.ts && pnpm typecheck` · `CI=true pnpm test:e2e test/e2e/pnl.spec.ts test/e2e/mobile-pnl.spec.ts test/e2e/mobile-shell.spec.ts test/e2e/tablet-shell.spec.ts test/e2e/keyboard-nav.spec.ts` | ✅ 고칠 기존 · ❌ W0 | ⬜ pending |
| 13-06-01 | 13-06 | 4 | PL-04 | T-13-30 · T-13-37 | 최종 승인 tx 안에서 스냅샷 한 행 · 훅 안 풀 읽기 없음 · 앱에 UPDATE/DELETE 길 없음 · 승인 뒤 증빙 무효에도 숫자 불변 | integration + unit | `pnpm vitest run --project integration test/integration/pnl-snapshot.test.ts && pnpm vitest run --project unit test/unit/row-scope-disposition.test.ts` | ❌ W0 | ⬜ pending |
| 13-06-02 | 13-06 | 4 | PL-04 | T-13-31 · T-13-32 · T-13-33 · T-13-34 · T-13-35 | 승인자 범위 무관 · 되돌리면 라이브 · 재승인 새 차수 · 같은 차수 두 번이면 승인 롤백 · B에게 지금 확정 비용 키 없음 · 스냅샷 칸 = 수익금(기준 − 확정 비용) | integration | `pnpm vitest run --project integration test/integration/pnl-snapshot.test.ts test/integration/pnl-evidence.test.ts test/integration/print-settlement.test.ts test/integration/leak-scan.test.ts` · 정산 회귀 `… settlement-approval settlement-reopen pre-settle-check print-current-round pnl-list-detail` | ❌ W0 | ⬜ pending |
| 13-06-03 | 13-06 | 4 | PL-04 | T-13-36 | 고정 줄 · 변경 줄 계급별(B 금액 없음 · C 지금 확정 비용) · 목록에 변경 표시 없음 | e2e | `pnpm lint && pnpm typecheck && pnpm build && CI=true pnpm test:e2e test/e2e/project-pnl.spec.ts test/e2e/settlement-approval.spec.ts test/e2e/settlement-reopen.spec.ts test/e2e/pm-settlement-flow.spec.ts test/e2e/print-settlement.spec.ts` | ✅ (13-03이 만듦) | ⬜ pending |
| 회귀 | 13-01 · 13-03 | 1 · 2 | PL-05 | — | `/projects` 매출 기준 규칙(`profitBasisFor`) 불변 | unit | `pnpm vitest run --project unit test/unit/domain/project-list-view.test.ts`(웨이브 끝) | ✅ | ⬜ pending |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

---

## Wave 0 Requirements

각 플랜이 첫 태스크에서 붉게 만들고(TDD) 같은 플랜 안에서 초록으로 만든다.

- [ ] 단위: `test/unit/pnl/cost.test.ts` · `no-company-names.test.ts`(13-01), `pnl-lines.test.ts`(13-03), `list-cells.test.ts`(13-05)
- [ ] 통합: `test/integration/pnl-list-detail.test.ts` · `pnl-access.test.ts`(13-01), `schema/pnl-snapshots-immutable.test.ts`(13-02), `pnl-evidence.test.ts`(13-04), `pnl-snapshot.test.ts`(13-06)
- [ ] E2E: `test/e2e/project-pnl.spec.ts` · `mobile-project-pnl.spec.ts`(13-03), `pnl-evidence.spec.ts` · `mobile-pnl-evidence.spec.ts`(13-04), `pnl.spec.ts` · `mobile-pnl.spec.ts`(13-05)
- [ ] 고칠 기존 시험:
  - 13-01: `test/unit/row-scope-guards.test.ts`(ROW_SCOPE_TAKERS) · `test/unit/row-scope-disposition.test.ts`(처분표) · `test/integration/leak-scan.test.ts`(import 목록)
  - 13-03: `test/integration/print-settlement.test.ts:75-81` · `test/integration/projects-list.test.ts:915-990` · `test/unit/domain/project-profit-summary.test.ts`(대상 함수와 함께 삭제) · `test/unit/app/project-detail-card-facts.test.ts` · `test/e2e/project-info-panel.spec.ts:565-690` · `test/e2e/projects-list.spec.ts` · `test/e2e/print-settlement.spec.ts`
  - 13-04: `test/e2e/mobile-320-no-overflow.spec.ts`(`/pnl/{id}`) · 처분표 · 누수 스캔
  - 13-05: `test/unit/ui/role-menu.test.ts:127` · `test/unit/ui/side-rail.test.ts` · `test/e2e/mobile-shell.spec.ts:158` · `test/e2e/reserves.spec.ts:219-228 · 724-737` · `test/e2e/w5-review-fixes.spec.ts:140-150` · `test/e2e/mobile-w5-review-fixes.spec.ts:98-110` · `test/e2e/page-chrome.spec.ts:235 · 251`
  - 13-06: 처분표 · `test/integration/pnl-evidence.test.ts` · `print-settlement.test.ts`(고정 값 사례)

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| 화면 4폭 캡처 비교 + Codex 디자인 검토(화면 플랜마다) | PL-01 · PL-03 · PL-06 | 프로젝트 지침 10번(실측 판정은 DOM, 캡처는 증거) | 13-03 · 13-04 · 13-05 마지막 태스크: `/design-review` 안 `bash scripts/codex-design-review.sh … --out test-results/13-0N-design-review.md --base origin/main` → `.planning/phases/13-project-pnl/13-0N-DESIGN-REVIEW.md` |
| 독립 DOM 감사(4폭 × 계정 A~D) | PL-01 · PL-03 · PL-06 | 실행자가 아닌 별도 에이전트가 `CI=true` 빌드에서 잰다(CLAUDE.md §6) | UI-SPEC 「DOM 실측 기준」 1~10 — 결과 표를 각 화면 플랜 SUMMARY에 |
| 스냅샷 표 모양 결정 | PL-04 | 되돌리기 어려운 스키마(one-way) — 사용자 결정 | 13-02 Task 1 `checkpoint:decision` |
| 스키마 PR 머지 | PL-04 | 위험 경로(`db/schema` · `db/migrations`)는 사용자가 GitHub에서 머지 | 13-02 PR 머지 → 페이즈 브랜치에 origin/main 머지 → 13-06 시작 |

---

## Validation Sign-Off

- [ ] All tasks have `<automated>` verify or Wave 0 dependencies
- [ ] Sampling continuity: no 3 consecutive tasks without automated verify
- [ ] Wave 0 covers all MISSING references
- [ ] No watch-mode flags
- [ ] Feedback latency < 180s
- [ ] `nyquist_compliant: true` set in frontmatter

**Approval:** pending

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
| 13-xx | (플래너가 채움) | — | PL-02 · PL-01 | — | N/A | unit | `pnpm vitest run --project unit test/unit/pnl/cost.test.ts` | ❌ W0 | ⬜ pending |
| 13-xx | (플래너가 채움) | — | PL-05 | — | N/A | unit | `pnpm vitest run --project unit test/unit/domain/project-list-view.test.ts` | ✅ | ⬜ pending |
| 13-xx | (플래너가 채움) | — | PL-02 목록=상세 | — | N/A | integration | `pnpm vitest run --project integration test/integration/pnl-list-detail.test.ts` | ❌ W0 | ⬜ pending |
| 13-xx | (플래너가 채움) | — | PL-04 | T-13 스냅샷 변조 | 승인 뒤 값 불변·훅 실패 시 승인 롤백 | integration | `pnpm vitest run --project integration test/integration/pnl-snapshot.test.ts` | ❌ W0 | ⬜ pending |
| 13-xx | (플래너가 채움) | — | PL-03 | T-13 IDOR·노출 | 권한·범위 밖 프로젝트 id → 없음, 근거 권한 없으면 줄 키 부재 | integration | `pnpm vitest run --project integration test/integration/pnl-access.test.ts test/integration/leak-scan.test.ts` | ❌ W0 | ⬜ pending |
| 13-xx | (플래너가 채움) | — | PL-03 · PL-06 | — | N/A | e2e | `CI=true pnpm test:e2e test/e2e/pnl.spec.ts` | ❌ W0 | ⬜ pending |
| 13-xx | (플래너가 채움) | — | PL-07 | — | N/A | unit | `pnpm vitest run --project unit test/unit/pnl/no-company-names.test.ts` | ❌ W0 | ⬜ pending |
| 13-xx | (플래너가 채움) | — | 회귀(스키마) | — | N/A | unit | `pnpm vitest run --project unit test/unit/db/migration-journal.test.ts` | ✅ | ⬜ pending |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

---

## Wave 0 Requirements

- [ ] `test/unit/pnl/cost.test.ts` · `test/unit/pnl/no-company-names.test.ts`
- [ ] `test/integration/pnl-list-detail.test.ts` · `pnl-snapshot.test.ts` · `pnl-access.test.ts`
- [ ] `test/e2e/pnl.spec.ts`(+ 폰 375 `mobile-pnl.spec.ts`)
- [ ] 고칠 기존 시험: `test/integration/print-settlement.test.ts:75-81`, `test/unit/domain/project-profit-summary.test.ts`, 누수 스캔 import 목록(새 DTO 모듈)

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| 화면 4폭 캡처 비교 + Codex 디자인 검토 | PL-03 · PL-06 | 프로젝트 지침 10번(실측 판정은 DOM, 캡처는 증거) | `/design-review` 안 `bash scripts/codex-design-review.sh` |

---

## Validation Sign-Off

- [ ] All tasks have `<automated>` verify or Wave 0 dependencies
- [ ] Sampling continuity: no 3 consecutive tasks without automated verify
- [ ] Wave 0 covers all MISSING references
- [ ] No watch-mode flags
- [ ] Feedback latency < 180s
- [ ] `nyquist_compliant: true` set in frontmatter

**Approval:** pending

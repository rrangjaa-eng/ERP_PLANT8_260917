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
- **DB를 쓰는 검증은 한 번에 하나 — 이 페이즈는 웨이브마다 플랜 하나다**(/plan-eng-review E4 · R2-c): 통합 · E2E · 디자인 검토 캡처(`codex-design-review.sh`)는 테스트 DB 하나를 같이 쓴다. 실행기(`execute-phase`)는 이 문서를 읽지 않고 `parallelization: true`면 같은 웨이브의 플랜을 나란히 돌리므로, 차례는 플랜 frontmatter `wave` · `depends_on`이 고정한다 — 13-01(1) → 13-03(2) → 13-04(3) → 13-05(4) → 13-06(5) → 13-07(6) → 13-08(7) → 13-09(8) → 13-02(9, 스키마 PR — 결정 체크포인트가 13-10만 막게 바로 앞) → 13-10(10). 한 플랜 안에서도 통합 · E2E는 한 번에 하나. lint · typecheck · 단위 시험은 나란히 돌려도 된다(`.claude/rules/tests.md`)
- **폰 375 전용 스펙**(`mobile-*.spec.ts`)은 `--project=mobile-375 --no-deps`로 따로 돌린다 — 그 프로젝트가 데스크톱 프로젝트에 기대어 있어 한 명령에 섞으면 데스크톱 스펙이 다시 돈다
- **Before `/gsd-verify-work`:** CI 전체 초록(PR ready 뒤 한 번)
- **Max feedback latency:** 180 seconds

---

## Per-Task Verification Map

| Task ID | Plan | Wave | Requirement | Threat Ref | Secure Behavior | Test Type | Automated Command | File Exists | Status |
|---------|------|------|-------------|------------|-----------------|-----------|-------------------|-------------|--------|
| 13-01-01 | 13-01 | 1 | PL-01 · PL-02 | T-13-03 · T-13-38 | `resolvePnl`은 범위 판정 뒤에만 불린다(행 범위 처분표) · 보관 문턱 · 수익금 = 매출 기준 − 확정 비용 | integration + unit | `pnpm vitest run --project integration test/integration/pnl-list-detail.test.ts && pnpm vitest run --project unit test/unit/row-scope-disposition.test.ts` · `pnpm typecheck && pnpm lint` | ❌ W0 | ⬜ pending |
| 13-01-02 | 13-01 | 1 | PL-02 · PL-05 · PL-07 | T-13-04 · T-13-05 · T-13-07 | 수익금 = 매출 기준 − 확정 비용(증빙 확정 금액, 사용자 카드 2026-12-08 14:34) · 예상 비용은 따로 같은 식 · 줄 없는 문서 합계 제외 · 공급가액만 · 수익률 백분율 한 단위(P12) · 굳기는 트레이스 행으로만 · 비용 행이 없으면 `weakestTier` null(P17 · /plan-ceo-review CEO-4) · 회사 이름 판정 없음 | unit | `pnpm vitest run --project unit test/unit/pnl/cost.test.ts test/unit/pnl/no-company-names.test.ts` | ❌ W0 | ⬜ pending |
| 13-01-03 | 13-01 | 1 | PL-02 목록=상세 · PL-03 · PL-06 | T-13-01 · T-13-02 · T-13-06 · T-13-39 · T-13-40 · T-13-41 · T-13-56 · T-13-59 | 나눠 읽기(`PNL_READ_CHUNK` 조각 2로 5개 = 한 번에 센 값, P11) · 빈 화면 세 갈래(`emptyKind` none · filtered · default-view) · 기준 섞임 합계(합계 DTO `basisKrw` · 수익률 = Σ수익금 ÷ Σ매출 기준) · 기준선 설정 없음 폴백 · A~D 계급 · 범위 밖 · 없는 · UUID 아닌 · 보관 id → null · B는 근거 키 부재 · 줄 없는 문서 금액은 모두 보일 때만 · 목록도 자동 정산 뒤 읽기(P2) · 쿼리 수가 프로젝트 수와 무관 · 「프로젝트 정보 숨김」(`project.value`만 숨긴 B · C) 목록 행의 프로젝트 칸 여섯 키 부재 · 숫자 · 합계 그대로 · 직렬화에 id · 이름 없음(Codex r3 #2) | integration + unit | `pnpm vitest run --project integration test/integration/pnl-list-detail.test.ts test/integration/pnl-access.test.ts` · `pnpm vitest run --project integration test/integration/leak-scan.test.ts && pnpm vitest run --project unit test/unit/row-scope-guards.test.ts test/unit/row-scope-disposition.test.ts` | ❌ W0 | ⬜ pending |
| 13-02-01 | 13-02 | 9 | PL-04 | T-13-08 | 스냅샷 표 모양(되돌리기 어려운 결정) — 사용자 선택 | checkpoint:decision | 자동 명령 없음 — 사용자 답(option-a · option-b) | N/A | ⬜ pending |
| 13-02-02 | 13-02 | 9 | PL-04 | T-13-08 · T-13-10 · T-13-11 · T-13-58 | 유일 (문서, 차수) · ok 행 금액 NOT NULL · 확정 = 증빙 확정 · 예상 = 세 금액 합 CHECK · (option-b) UPDATE/DELETE/TRUNCATE 거부 · 잠금 시간 제한 · 새 표가 전환 표 분류 · 삭제 순서에 들고 전환 apply · 견본 purge가 스냅샷 행을 함께 지운다(FK로 멈추지 않음 — /plan-eng-review E1) | unit + integration | `pnpm lint:sql && pnpm vitest run --project unit test/unit/db/migration-journal.test.ts` · `pnpm db:migrate && pnpm vitest run --project integration test/integration/schema/pnl-snapshots-immutable.test.ts` · `pnpm vitest run --project integration test/integration/cutover-tables.test.ts && pnpm vitest run --project integration test/integration/cutover-demo-delete.test.ts && pnpm vitest run --project integration test/integration/demo-data.test.ts` · `pnpm typecheck` | ✅ 저널 · 전환 · 견본 · ❌ W0 불변 | ⬜ pending |
| 13-02-03 | 13-02 | 9 | PL-04 | T-13-12 | 스키마 PR은 별도 브랜치 · ready · 스키마 경로만 · 사용자 머지(세션 머지 없음) — 어기면 0이 아닌 종료 | gh | `gh pr list --head claude/13-pnl-snapshot-schema --state open --json number,isDraft,files \| jq -e '…'`(13-02 Task 3 verify 그대로) | N/A | ⬜ pending |
| 13-03-01 | 13-03 | 2 | PL-01 · PL-06 | T-13-13 · T-13-16 | A 계급은 상세에 손익 블록 DOM 없음 · 정보 면 손익 섹션 제거 | e2e | `pnpm lint && pnpm typecheck && pnpm build` · `pnpm vitest run --project unit test/unit/app/project-detail-card-facts.test.ts && CI=true pnpm test:e2e test/e2e/project-pnl.spec.ts test/e2e/project-info-panel.spec.ts` | ❌ W0 · ✅ 정보 면 | ⬜ pending |
| 13-03-02 | 13-03 | 2 | PL-01 · PL-02 · PL-05 | T-13-14 · T-13-47 | 줄 1 순서 `견적 · 확정 비용 · 수익금 · 예상 비용`(P18) · 수익금 = 매출 기준 − 확정 비용(DOM 파싱 항등식) · B 이유 줄에 금액 없음 · 굳기 낱말 색 + 글자 · 기준선 경계는 단위((25,30) 위험 · (30,30) 아님), E2E는 공용 설정을 바꾸지 않고 기본 15에서 10.0% 위험색 · 25.0% 기본색(÷100은 `rateBelowThreshold` 한 곳 — /plan-eng-review N7) · 오류 `손익 불러오지 못함` + `다시 시도` | unit + e2e | `pnpm vitest run --project unit test/unit/pnl/pnl-lines.test.ts test/unit/ui/status-map.test.ts test/unit/design-system-docs.test.ts test/unit/design-principles.test.ts` · `pnpm lint && pnpm typecheck && pnpm build && CI=true pnpm test:e2e test/e2e/project-pnl.spec.ts` · `CI=true pnpm test:e2e --project=mobile-375 --no-deps test/e2e/mobile-project-pnl.spec.ts` · 전 화면 쓸기 `CI=true pnpm test:e2e test/e2e/a11y.spec.ts --grep "화면 표 project-detail " && CI=true pnpm test:e2e test/e2e/type-hierarchy.spec.ts test/e2e/design-principles.spec.ts --grep "전 화면"` | ❌ W0 | ⬜ pending |
| 13-04-01 | 13-04 | 3 | PL-02 | T-13-15 · T-13-48 | 인쇄 손익 칸 = 상세 S1(같은 로더) · 확정 실행가 칸 = 확정 비용 · A 계급 응답 원문에 수익금 없음 | unit + integration + e2e | `pnpm vitest run --project unit test/unit/print/profit-cells.test.ts && pnpm vitest run --project integration test/integration/print-settlement.test.ts` · `pnpm lint && pnpm typecheck && pnpm build && CI=true pnpm test:e2e test/e2e/print-settlement.spec.ts` | ✅ 고칠 기존 | ⬜ pending |
| 13-04-02 | 13-04 | 3 | PL-02 · PL-05 | T-13-15 | `/projects` 머리글 `수익금(실행가)` · `수익률(실행가)`(U3 · U3a), 값 · SQL 불변 · 옛 상세 손익 계산 제거 | unit + integration + e2e | `pnpm lint && pnpm typecheck && pnpm vitest run --project unit test/unit/row-scope-guards.test.ts test/unit/app/projects-loading.test.ts` · `pnpm vitest run --project integration test/integration/projects-list.test.ts && CI=true pnpm test:e2e test/e2e/projects-list.spec.ts` | ✅ 고칠 기존 | ⬜ pending |
| 13-04-03 | 13-04 | 3 | PL-02 · PL-05 | T-13-48 | 정산서 인쇄 · `/projects` 독립 DOM 감사 · Codex 보고서 | e2e + 파일 | `CI=true pnpm test:e2e test/e2e/print-settlement.spec.ts test/e2e/projects-list.spec.ts` · `test -s .planning/phases/13-project-pnl/13-04-DESIGN-REVIEW.md && grep -qE '1280\|건너뜀' …` | N/A | ⬜ pending |
| 13-05-01 | 13-05 | 4 | PL-03 · PL-06 | T-13-17 · T-13-20 · T-13-51 | `/pnl/{id}` 범위 밖 · 없는 · UUID 아닌 · 보관 · B → 404, 근거 판정 전에는 자동 정산 없음, 서버 액션 없음 | integration + unit + e2e | `pnpm vitest run --project integration test/integration/pnl-evidence.test.ts && pnpm vitest run --project unit test/unit/row-scope-disposition.test.ts` · `pnpm lint && pnpm typecheck && pnpm build && CI=true pnpm test:e2e test/e2e/pnl-evidence.spec.ts` | ❌ W0 | ⬜ pending |
| 13-05-02 | 13-05 | 4 | PL-03 · PL-06 | T-13-18 · T-13-19 · T-13-21 · T-13-42 · T-13-43 · T-13-44 · T-13-46 · T-13-53 · T-13-54 · T-13-57 | 숨긴 문서는 건수만 · 숨긴 증빙은 0/1 표시만(비공개 2건 → 1, 범위 밖 구매 요청 → 0) · 05 파일 건수는 보이는 파일만 · 숨긴 파일은 같은 0/1 표시에 합침(결재자 0 · 1, 기안자 1 · 1, 전사 범위 2 · 0 — Codex r3 #1) · 증빙 하위 항목 금액 = 공급가액 `supplyKrw`(공급가 100,000 · 부가세 10,000 → 100000, `totalKrw` 키 없음 — Codex r3 #3) · 숨긴 문서 있는 줄 비용 `—` · 남은 실행가 키 부재 · `evidence.value` 숨김 계급은 금액만 · 확인 낱말 = 확인 기록(`resolveEvidenceStatus`, 확인 기록만 다른 두 문서) · 문서 금액만 허용 계정은 식별 키 부재(지출결의 · 카드) · 구매 요청 증빙 · 굳기 합 = S1 · tier/page 값 묶음 | integration | `pnpm vitest run --project integration test/integration/pnl-evidence.test.ts && pnpm vitest run --project integration test/integration/leak-scan.test.ts` · `pnpm typecheck && pnpm lint` | ❌ W0 | ⬜ pending |
| 13-05-03 | 13-05 | 4 | PL-03 · PL-06 | T-13-18 · T-13-54 · T-13-57 | 근거 화면 그리기 — 숨김 행(`열람할 수 없는 문서 N건` · `비공개 증빙 있음`, 숫자 없음 · 숨긴 05 파일만 있는 문서도 같은 한 줄 · `증빙 파일` 글자 없음) · 증빙 하위 행 금액 `100,000`(부가세 포함 `110,000` 아님) · 확인 낱말 `확인됨` · `확인 전` · 계산 불가 그룹(`#pnl-uncomputable`) · 빈/로딩/오류(`손익 불러오지 못함` + `다시 시도` — `reset`) · DTO `missingEvidence` 1이면 `지금 없는 증빙 있음` 한 줄(결정 U5 — 13-10 고정 갈래만 싣는다) · 폰 | e2e | `pnpm lint && pnpm typecheck && pnpm build && CI=true pnpm test:e2e test/e2e/pnl-evidence.spec.ts && CI=true pnpm test:e2e --project=mobile-375 --no-deps test/e2e/mobile-pnl-evidence.spec.ts` | ❌ W0 | ⬜ pending |
| 13-07-01 | 13-07 | 6 | PL-03 | T-13-23 · T-13-24 · T-13-26 · T-13-29 · T-13-46 · T-13-56 | A → `/pnl` 404 · 범위 밖 프로젝트 이름 없음 · B 행 링크 `/projects/{id}` · 서버 액션 없음 · 굳기 칸은 DTO `weakestTier` · 「프로젝트 정보 숨김」(G · G+C) 수익금 보임 · 프로젝트명 `—` · 표 링크 0 · 응답 HTML에 id · 이름 없음(Codex r3 #2) · 바뀐 화면 표 행(`pnl` · `reserves`) 접근성 · 글자 위계 · 디자인 원칙 쓸기 | e2e | `pnpm lint && pnpm typecheck && pnpm build && CI=true pnpm test:e2e test/e2e/pnl.spec.ts test/e2e/reserves.spec.ts` · `CI=true pnpm test:e2e test/e2e/a11y.spec.ts --grep "화면 표 (pnl\|reserves) " && CI=true pnpm test:e2e test/e2e/type-hierarchy.spec.ts test/e2e/design-principles.spec.ts --grep "전 화면"` | ❌ W0 · ✅ 고칠 기존 | ⬜ pending |
| 13-07-02 | 13-07 | 6 | PL-03 | — | 옛 빈 화면에 기댄 기존 시험 정리 | e2e | `CI=true pnpm test:e2e test/e2e/pnl.spec.ts test/e2e/page-chrome.spec.ts test/e2e/w5-review-fixes.spec.ts && CI=true pnpm test:e2e --project=mobile-375 --no-deps test/e2e/mobile-w5-review-fixes.spec.ts` | ✅ 고칠 기존 | ⬜ pending |
| 13-06-01 | 13-06 | 5 | PL-06 | T-13-22 | C 계급 `확정 비용` → `?tier=proven`(`수익금` 링크도 같은 곳 — 13-06-02, P19 · CEO-2) · B 계급 본문 `/pnl/` 링크 0 | e2e | `pnpm lint && pnpm typecheck && pnpm build && CI=true pnpm test:e2e test/e2e/project-pnl.spec.ts` | ✅ (13-03이 만듦) | ⬜ pending |
| 13-06-02 | 13-06 | 5 | PL-03 · PL-06 | T-13-22 · T-13-52 | 네 숫자 링크 — `견적` · `예상 비용` → `/pnl/{id}`, `확정 비용` · `수익금` → `/pnl/{id}?tier=proven`(수익금을 움직이는 문서로 — P19 · /plan-ceo-review CEO-2) · 근거 화면 머리 링크도 같은 규칙 · `문서 보기`는 줄 없는 문서를 모두 볼 때만 | unit + e2e | `pnpm vitest run --project unit test/unit/pnl/pnl-lines.test.ts` · `pnpm lint && pnpm typecheck && CI=true pnpm test:e2e test/e2e/project-pnl.spec.ts test/e2e/pnl-evidence.spec.ts` | ✅ (13-03 · 13-05가 만듦) | ⬜ pending |
| 13-06-03 | 13-06 | 5 | PL-03 · PL-06 | — | 320 폭 근거 화면 · S1 · S3 독립 DOM 감사(1~11 — 11은 S1 수익금 = 매출 기준 − 확정 비용) · Codex 보고서 | e2e + 파일 | `CI=true pnpm test:e2e test/e2e/project-pnl.spec.ts test/e2e/pnl-evidence.spec.ts && CI=true pnpm test:e2e --project=mobile-375 --no-deps test/e2e/mobile-320-no-overflow.spec.ts test/e2e/mobile-pnl-evidence.spec.ts` · `test -s .planning/phases/13-project-pnl/13-06-DESIGN-REVIEW.md && grep -qE '1280\|건너뜀' …` | ✅ 고칠 기존 | ⬜ pending |
| 13-08-01 | 13-08 | 7 | PL-02 목록=상세 · PL-03 | T-13-47 · T-13-49 · T-13-56 | 열 순서 `견적 · 확정 비용 · 수익금 · 수익률 · 예상 비용`(P18) · 목록 수익금 = 상세 값 · 자동 정산 순서(목록 먼저 → 상세 같은 값) · 합계 수익률 = Σ수익금 ÷ Σ매출 기준, Σ매출 기준 ≠ Σ견적이면 합계 줄에 `매출 기준`(`basisTotalLabel`) · 기준선은 공용 설정을 바꾸지 않고 기본 15에서 10.0% 위험색 · 25.0% 기본색(N7) · 비용 행 없는 새 프로젝트 굳기 `—`(P17 · CEO-4) · `id` 없는 행은 `pnlRowHref` null(링크 없음) · 담당 PM · 상태 `—` | unit + e2e | `pnpm vitest run --project unit test/unit/pnl/list-cells.test.ts` · `pnpm lint && pnpm typecheck && pnpm build && CI=true pnpm test:e2e test/e2e/pnl.spec.ts` | ❌ W0 | ⬜ pending |
| 13-08-02 | 13-08 | 7 | PL-03 | T-13-27 · T-13-28 | 필터 · 쪽 값 묶음 · 빈 화면 세 갈래(다른 해에만 있으면 `전체 연도 보기` → `/pnl?year=all`) · 로딩 · 오류(`손익 불러오지 못함` + `다시 시도`) · 폰 접기 줄 순서 `{계산 불가 N건} · 담당 PM · 수익률 · 상태` · `/projects` 필터 회귀 없음 · `pnl` 화면 표 행 쓸기 | e2e | `pnpm lint && pnpm typecheck && pnpm build && CI=true pnpm test:e2e test/e2e/pnl.spec.ts test/e2e/projects-list.spec.ts && CI=true pnpm test:e2e --project=mobile-375 --no-deps test/e2e/mobile-pnl.spec.ts` · `CI=true pnpm test:e2e test/e2e/a11y.spec.ts --grep "화면 표 pnl " && CI=true pnpm test:e2e test/e2e/type-hierarchy.spec.ts test/e2e/design-principles.spec.ts --grep "전 화면"` | ❌ W0 · ✅ 회귀 | ⬜ pending |
| 13-09-01 | 13-09 | 8 | PL-03 | T-13-25 | 메뉴 노출 = 404 문턱(한 함수) · 하단 탭 불변(사용자 카드 14:34) · 메뉴 · 레이아웃 변경 줄에 회사 · 조직 이름 · 계급 id 없음(`git diff` 더한 줄 grep 0 — CEO-5) · `docs/CUTOVER.md` §0 손익 문장을 U2 · 메뉴 복귀 · 써 보기 준비로 같은 자리 한 줄 바꿈(줄 수 불변 — CEO-6 · CEO-9) | unit + e2e | `pnpm vitest run --project unit test/unit/ui/role-menu.test.ts test/unit/ui/side-rail.test.ts test/unit/design-system-docs.test.ts test/unit/docs-limits.test.ts test/unit/deploy/cutover-workflow.test.ts && pnpm typecheck` · `pnpm lint && pnpm build && CI=true pnpm test:e2e test/e2e/pnl.spec.ts test/e2e/tablet-shell.spec.ts test/e2e/keyboard-nav.spec.ts && CI=true pnpm test:e2e --project=mobile-375 --no-deps test/e2e/mobile-pnl.spec.ts test/e2e/mobile-shell.spec.ts` | ✅ 고칠 기존 | ⬜ pending |
| 13-09-02 | 13-09 | 8 | PL-03 | T-13-50 | `/pnl` 독립 DOM 감사(1~11 중 S2 해당 항목) · Codex 보고서(실제 이름 · 금액 없음) | e2e + 파일 | `CI=true pnpm test:e2e test/e2e/pnl.spec.ts && CI=true pnpm test:e2e --project=mobile-375 --no-deps test/e2e/mobile-pnl.spec.ts` · `test -s .planning/phases/13-project-pnl/13-09-DESIGN-REVIEW.md && grep -qE '1280\|건너뜀' …` | N/A | ⬜ pending |
| 13-10-01 | 13-10 | 10 | PL-04 | T-13-30 · T-13-37 · T-13-45 · T-13-55 · T-13-60 | 최종 승인 tx 안에서 스냅샷 한 행(넘겨받은 tx 사용 — 커밋 전 카드 · 증빙) · 풀 0회(`pool.connect` · `pool.query` — 견적 · 발행 · 정산 차수 · 카드 · 증빙 읽기 전체) · 읽기 전 원천 행 FOR SHARE — 「경합 — 붙이기 먼저」(붙이기를 `afterLock`에서 멈추고 `waitForLockWaiter`로 승인 대기 확인 → 붙인 뒤 값으로 굳음, /plan-eng-review E2) · 트레이스 문서에 당시 증빙 id(결정 U5) · 앱에 UPDATE/DELETE 길 없음 · 트레이스 256KB 안(당시 증빙 id 포함) · 줄마다 `executionAmountKrw` · 읽기 가드가 `weakestTier` null 받음 · 승인 뒤 증빙 무효에도 숫자 불변 | integration + unit | `pnpm vitest run --project integration test/integration/pnl-snapshot.test.ts && pnpm vitest run --project unit test/unit/row-scope-disposition.test.ts test/unit/pnl/snapshot-trace.test.ts` · `pnpm typecheck && pnpm lint` | ❌ W0 | ⬜ pending |
| 13-10-02 | 13-10 | 10 | PL-04 | T-13-31 · T-13-32 · T-13-33 · T-13-34 · T-13-35 · T-13-46 · T-13-55 · T-13-61 | 승인자 범위 무관 · 되돌리면 라이브 · 재승인 새 차수 · 같은 차수 두 번이면 승인 롤백(로그 reason `PnlSnapshotError` — CEO-8) · B에게 지금 확정 비용 키 없음 · C도 확정 비용이 같고 다른 굳기만 바뀌면 `changedSinceFrozen` `{}`(P8) · 비용 행 없음 승인 → `weakestTier` null 고정(CEO-4) · 고정 값도 `profitRatePctOf` · 고정 근거 화면 굳기 = 트레이스 · 고정 부분 집행 남은 실행가 400,000(승인 뒤 지금 실행가를 바꿔도) · 라이브 확정 비용이 바뀐 뒤 목록 합계 = 고정 행 합(≠ 라이브 합 — Codex r3 참고) | integration | `pnpm vitest run --project integration test/integration/pnl-snapshot.test.ts test/integration/pnl-evidence.test.ts test/integration/print-settlement.test.ts test/integration/leak-scan.test.ts` · 정산 · 결재 엔진 회귀 `pnpm vitest run --project integration test/integration/settlement-approval.test.ts test/integration/settlement-reopen.test.ts test/integration/pre-settle-check.test.ts test/integration/print-current-round.test.ts test/integration/pnl-list-detail.test.ts test/integration/tx-safety.test.ts test/integration/approvals-batch.test.ts test/integration/approvals-lifecycle.test.ts`(N4) | ❌ W0 | ⬜ pending |
| 13-10-03 | 13-10 | 10 | PL-04 | T-13-36 · T-13-55 · T-13-62 | 고정 근거 화면의 증빙 하위 행 = 승인 당시 증빙(A를 떼고 B를 붙여도 A · B 없음, 내용은 지금 값) · 지금 없는 기록 → `missingEvidence` 1 · 당시 증빙도 지금 권한(비공개 → `hiddenEvidence` 1, 범위 밖 구매 요청 → 표시 없음) — 결정 U5 · 고정 줄 · 변경 줄 계급별(B 금액 없음 · C 지금 확정 비용) · 근거 화면 고정 남은 실행가 400,000 · 목록 행을 먼저 확인한 뒤 변경 표시 없음 | integration + e2e | `pnpm vitest run --project integration test/integration/pnl-evidence.test.ts test/integration/evidence-attach.test.ts` · `pnpm lint && pnpm typecheck && pnpm build && CI=true pnpm test:e2e test/e2e/project-pnl.spec.ts test/e2e/settlement-approval.spec.ts test/e2e/settlement-reopen.spec.ts test/e2e/pm-settlement-flow.spec.ts test/e2e/print-settlement.spec.ts` | ✅ (13-03 · 13-05가 만듦) | ⬜ pending |
| 회귀 | 13-01 · 13-04 | 1 · 3 | PL-05 | — | `/projects` 매출 기준 규칙(`profitBasisFor`) · 기준선 판정(`isProfitRateBelowThreshold`) 불변 | unit | `pnpm vitest run --project unit test/unit/domain/project-list-view.test.ts`(웨이브 끝) | ✅ | ⬜ pending |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

---

## Wave 0 Requirements

각 플랜이 첫 태스크에서 붉게 만들고(TDD) 같은 플랜 안에서 초록으로 만든다.

- [ ] 단위: `test/unit/pnl/cost.test.ts` · `no-company-names.test.ts`(13-01), `pnl-lines.test.ts`(13-03), `list-cells.test.ts`(13-08), `snapshot-trace.test.ts`(13-10)
- [ ] 통합: `test/integration/pnl-list-detail.test.ts` · `pnl-access.test.ts`(13-01), `schema/pnl-snapshots-immutable.test.ts`(13-02), `pnl-evidence.test.ts`(13-05), `pnl-snapshot.test.ts`(13-10)
- [ ] E2E: `test/e2e/project-pnl.spec.ts` · `mobile-project-pnl.spec.ts`(13-03), `pnl-evidence.spec.ts` · `mobile-pnl-evidence.spec.ts`(13-05), `pnl.spec.ts`(13-07) · `mobile-pnl.spec.ts`(13-08)
- [ ] 고칠 기존 시험:
  - 13-01: `test/unit/row-scope-guards.test.ts`(ROW_SCOPE_TAKERS) · `test/unit/row-scope-disposition.test.ts`(처분표) · `test/integration/leak-scan.test.ts`(import 목록)
  - 13-03: `test/unit/app/project-detail-card-facts.test.ts`(새 로더 목 · 옛 로더 키 제거) · `test/unit/ui/status-map.test.ts` · `test/e2e/project-info-panel.spec.ts:565-690`
  - 13-04: `test/unit/print/profit-cells.test.ts` · `test/integration/print-settlement.test.ts:40-115` · `test/e2e/print-settlement.spec.ts`(13-03 뒤 13-04 전까지 붉을 수 있음 — 13-04가 「인쇄 = S1」로) · `test/integration/projects-list.test.ts:915-990` · `test/unit/domain/project-profit-summary.test.ts`(대상 모듈과 함께 삭제) · `test/unit/row-scope-guards.test.ts` · `test/unit/app/projects-loading.test.ts` · `test/e2e/projects-list.spec.ts`
  - 13-05: 처분표 · 누수 스캔
  - 13-06: `test/e2e/mobile-320-no-overflow.spec.ts`(`/pnl/{id}`) · `test/unit/pnl/pnl-lines.test.ts` · `test/e2e/project-pnl.spec.ts`(링크 사례)
  - 13-07: `test/e2e/reserves.spec.ts:219-228 · 724-737` · `test/e2e/w5-review-fixes.spec.ts:140-150` · `test/e2e/mobile-w5-review-fixes.spec.ts:98-110` · `test/e2e/page-chrome.spec.ts:235 · 251`
  - 13-09: `test/unit/ui/role-menu.test.ts:127` · `test/unit/ui/side-rail.test.ts` · `test/e2e/mobile-shell.spec.ts:158`
  - 13-02: `test/integration/cutover-tables.test.ts`(분류 · 삭제 순서) · `test/integration/cutover-demo-delete.test.ts` · `test/integration/demo-data.test.ts`(스냅샷 행 함께 삭제 — E1)
  - 13-09(문서): `test/unit/docs-limits.test.ts` · `test/unit/deploy/cutover-workflow.test.ts`(`docs/CUTOVER.md` 한 줄 바꿈 — CEO-6)
  - 13-10: 처분표 · `test/integration/pnl-evidence.test.ts`(고정 갈래 · 당시 증빙 — U5) · `print-settlement.test.ts`(고정 값 사례) · 누수 스캔

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| 화면 4폭 캡처 비교 + Codex 디자인 검토(화면 묶음마다 한 번) | PL-01 · PL-02 · PL-03 · PL-05 · PL-06 | 프로젝트 지침 10번(실측 판정은 DOM, 캡처는 증거) | 정산서 인쇄 · `/projects` = 13-04 Task 3, S1 · S3 = 13-06 Task 3, `/pnl` = 13-09 Task 2: `/design-review` 안 `bash scripts/codex-design-review.sh … --out test-results/13-0N-design-review.md --base origin/main` → `.planning/phases/13-project-pnl/13-0N-DESIGN-REVIEW.md` |
| 독립 DOM 감사(4폭 × 계정) | PL-01 · PL-02 · PL-03 · PL-05 · PL-06 | 실행자가 아닌 별도 에이전트가 `CI=true` 빌드에서 잰다(CLAUDE.md §6) | UI-SPEC 「DOM 실측 기준」 1~11(11 = S1 `수익금` = 매출 기준 − `확정 비용`, U2) — 인쇄 · `/projects`(A · B, 13-04), S1 · S3(A~E, 13-06), `/pnl`(A · B · C, 13-09). 결과 표를 각 플랜 SUMMARY에 |
| 스냅샷 표 모양 결정 | PL-04 | 되돌리기 어려운 스키마(one-way) — 사용자 결정 | 13-02 Task 1 `checkpoint:decision` |
| 스키마 PR 머지 | PL-04 | 위험 경로(`db/schema` · `db/migrations`)는 사용자가 GitHub에서 머지 | 13-02 PR 머지 → 페이즈 브랜치에 origin/main 머지 → 13-10 시작 |
| 써 보기 준비(UAT 전) | PL-03 · PL-06 | 시드 기본은 손익 메뉴 허용 없음 · `pnl.amount` 숨김이라 사람이 켜야 화면이 보인다(누가 보나 = 회사 규칙 — 사용자 몫) | `/gsd-verify-work` 전에 사용자가 권한표에서 쓸 계급에 손익 보기를 켜고 정보 노출표에서 `quote.amount` · `revenue.issued_amount`를 연다(목록 · 상세용 셋 — 팀장 · 본부 책임자는 `revenue.issued_amount`가 기본 숨김이라 열지 않으면 손익이 안 보인다, `domain/seed/role-defaults.ts` 96-100줄 부근), 근거 화면까지 볼 계급은 `pnl.amount`도 연다(/plan-ceo-review R2-6) — 13-09 SUMMARY 「써 보기 준비」 · `docs/CUTOVER.md` §0 같은 문장(/plan-ceo-review CEO-9) |

---

## Validation Sign-Off

- [ ] All tasks have `<automated>` verify or Wave 0 dependencies
- [ ] Sampling continuity: no 3 consecutive tasks without automated verify
- [ ] Wave 0 covers all MISSING references
- [ ] No watch-mode flags
- [ ] Feedback latency < 180s
- [ ] `nyquist_compliant: true` set in frontmatter

**Approval:** pending

---
phase: 13-project-pnl
plan: 04
subsystem: pnl-print
status: complete
tags: [pnl, print, projects-list, money]
requires: [13-01 loadProjectPnl · PnlSummaryDto, 13-03 상세 S1 블록(인쇄 = S1 대조 대상)]
provides: [profitCells(dto: PnlSummaryDto), 정산서 인쇄 손익 절 = loadProjectPnl, /projects 머리글 `수익금(실행가)` · `수익률(실행가)`, 옛 상세 손익 계산 제거]
affects: [13-05 근거 화면, 13-06 DOM 감사(인쇄 · /projects 4폭), 13-10 고정 값(로더에 더하면 인쇄도 자동으로 따른다)]
tech-stack:
  added: []
  patterns: [인쇄는 로더 DTO를 글자로만 바꾼다(다시 세지 않음), null 칸 「—」 · 0은 「0」]
key-files:
  created:
    - docs/design/checks/2026-12-08-13-04-print-projects.md
    - .planning/phases/13-project-pnl/13-04-DESIGN-REVIEW.md
  modified:
    - app/print/settlements/[id]/page.tsx
    - app/print/settlements/[id]/profit-cells.ts
    - app/(app)/projects/list-columns.ts
    - app/(app)/projects/[id]/page.tsx
    - domain/projects/index.ts
    - repositories/projects.ts
    - test/unit/print/profit-cells.test.ts
    - test/unit/app/projects-loading.test.ts
    - test/unit/app/project-detail-card-facts.test.ts
    - test/unit/row-scope-guards.test.ts
    - test/integration/print-settlement.test.ts
    - test/integration/projects-list.test.ts
    - test/integration/pnl-list-detail.test.ts
    - test/e2e/print-settlement.spec.ts
    - test/e2e/projects-list.spec.ts
    - test/e2e/mobile-project-pnl.spec.ts
  deleted:
    - domain/projects/profit-summary.ts
    - test/unit/domain/project-profit-summary.test.ts
key-decisions:
  - "인쇄 `확정 실행가` 칸 = DTO confirmedCostKrw(결정 P1) — 라벨 넷 · 순서 · 레이아웃 불변, 인쇄는 다시 세지 않는다"
  - "no_revision 숫자 칸은 「—」, 기준 ≤ 0이면 수익금은 값 · 수익률만 「계산 불가 · {NO_BASIS 사유}」(S1 이유 줄과 같은 판정)"
  - "인쇄 손익 절 문턱은 로더 하나(손익 보기 · 행 범위 · 보관) — page의 quote.amount · pnl.view 조건 삭제"
  - "/projects 머리글만 `(실행가)` — 값 · SQL(rowMoneyExpressions origin/main과 diff 0) · 정렬 키 · 합계 줄 라벨 불변(U3 · U3a)"
requirements-completed: [PL-02, PL-05]
actuals:
  tokens: 10572
  tasks: 3
  commits: 5
plan_head_before: 64feb0f7f1284862777cfd73097b2ae8ef639638
metrics:
  duration: 50m
  completed: 2026-12-08
---

# Phase 13 Plan 04: 정산서 인쇄 손익 = 상세 S1 로더 · /projects 머리글 `(실행가)` Summary

**정산서 인쇄 손익 네 칸이 상세 S1과 같은 `loadProjectPnl` DTO를 글자로만 옮기고(`확정 실행가` = 확정 비용), `/projects` 수익 두 열은 `수익금(실행가)` · `수익률(실행가)`로 구분되며, 옛 상세 손익 계산(로더 · 행 질의 · 요약 모듈)은 사라졌다.**

## Performance
- Duration: 약 50분(14:42 → 15:30 UTC)
- Tasks: 3 + 13-03 검토 고침 2건
- Files: 19 변경(추가 314 · 삭제 230), 2 삭제

## Accomplishments
- 인쇄 `profitCells(dto)` — behavior 6사례 + 「확정 실행가 ≠ 예상 비용」 사례, 단위 7건.
- 인쇄 page는 `loadProjectPnl(viewer, id)` 하나, null이면 손익 절 없음. E2E 「인쇄 = S1」(상세 블록 `data-pnl-value='profit'` · `'rate'` 글자와 인쇄 칸 글자 대조), F-S2(A 계급 응답 원문에 수익금 숫자 없음) 유지.
- 통합: 「확정 실행가 칸 = 증빙 확정 지출결의 공급가만」(증빙 없는 승인 지출결의는 빠짐 · approved 묶음 > 0 확인), 매출 기준 − 확정 실행가 = 수익금(칸 글자끼리), 범위 밖 결재 관련자 null.
- `/projects` 머리글 두 열 변경 + E2E에 1280 · 1100 머리글 한 줄 · 문서 넘침 0 단언(글자 노드 줄 상자로 잼 — 머리글을 40px로 강제한 임시 실행에서 실패함을 확인).
- 옛 `loadProjectProfit` · `getProjectProfitRow` · `ProjectProfitRow` · `profit-summary.ts`(+단위 시험) 삭제, acceptance grep 0건.

## Task Commits
| # | 커밋 | 내용 |
|---|---|---|
| 0a | abab698c | fix(13-03): 상세 손익 오류 자리 문턱 pnlAccess.view (SF-1) |
| 0b | 41bded90 | fix(13-03): 폰 E2E 묶음 맞음 판정을 getBoundingClientRect로 (SF-2) |
| 1 | 0126ab7f | feat(13-04): 인쇄 손익 칸 = loadProjectPnl |
| 2 | 1b655d72 | feat(13-04): /projects 머리글 + 옛 상세 손익 제거 |
| 3 | afd90c5c | docs(13-04): 점검표 캡처 증거 갱신 |

## 검증 (이 실행에서 직접 돌린 것)
- 단위 전체 `pnpm test:unit`: 429 파일 · 6920 통과 · 6 skip(기존), 실패 0.
- 통합: `print-settlement.test.ts` + `projects-list.test.ts` 53/53.
- E2E `CI=true`(프로덕션 빌드): `print-settlement.spec.ts` 8/8(단독), `projects-list.spec.ts` 36/36, `mobile-project-pnl.spec.ts` 4/4(`--project=mobile-375 --no-deps`).
- `pnpm typecheck` · `pnpm lint` 0 오류. build는 CI=true E2E webServer 안에서 매번 성공.
- Task 2 acceptance: 옛 이름 grep 0 · 두 파일 없음 · `"수익금(실행가)"` · `"수익률(실행가)"` 각 1 · `rowMoneyExpressions` origin/main diff 0.

## Deviations from Plan

### 추가 고침 (오케스트레이터 지시 — 13-03 독립 검토 SHOULD-FIX)
**1. [SF-1] 상세 손익 오류 자리 문턱** — `app/(app)/projects/[id]/page.tsx` catch에서 `can(pnl, view)` → `(await pnlAccess(viewer)).view`. 단위 시험 2건(A 계급 → `pnlNumbers` null, 손익 보기 → 오류 자리)을 `project-detail-card-facts.test.ts`에 더했고 고치기 전 A 계급 사례가 붉음을 확인. 커밋 abab698c.
**2. [SF-2] 폰 E2E 빈 단언** — `test/e2e/mobile-project-pnl.spec.ts` inline span scrollWidth 비교를 `getBoundingClientRect().right ≤ min(블록 right, innerWidth)`로. 블록 `overflow:hidden` + 묶음 2000px 밀기 임시 실행에서 새 단언이 실패(문서 넘침 검사는 통과)함을 확인 후 되돌림, CI=true 4/4. 커밋 41bded90.

### Auto-fixed / 판단
**3. [Rule 3] Codex 시드** — 플랜 예시 `--seed pre-settle-evidence-pending`은 정산 문서가 없어 인쇄가 404일 수 있다. 정산서 인쇄 전용 시드 `print-settlement`(정산 결재 중 프로젝트 + pnl 보기 · 전 항목 보임 계정)를 썼다. 경로: `/print/settlements/{projectId}` · `/projects/{projectId}` · `/projects`.
**4. 시험 파일 정리** — `test/integration/pnl-list-detail.test.ts` 머리 주석의 옛 로더 이름 한 낱말을 지움(acceptance grep이 test/ 전체를 본다).
**5. projects-loading 단위** — 뼈대 열에 수익 열이 없어 고칠 낱말이 없었다. 대신 두 라벨 값과 표가 공유 낱말을 쓰는지 단언을 더했다(RED 확인).

## 독립 DOM 감사 (Task 3 step 2) — PASS · 범위 결함 0
별도 에이전트(실행자 아님)가 `CI=true` 프로덕션 빌드(head `e1ed5cf7`)에서 DOM 실측으로 판정했다(스크린샷 육안 판정 없음). 보고서: `/mnt/project-files/13-review/exec-04/dom-audit.md`. 계정 A = 인쇄는 `pnl` 보기 없음, `/projects`는 `revenue.issued_amount` 숨김(목록 수익 열 문턱), B = `pnl` 보기 · 전 항목 보임.

| 화면 | 375 | 320 | 768 | 1280 |
|---|---|---|---|---|
| 정산서 인쇄 · A | PASS — 손익 절 · 네 라벨 원문 0 | PASS | PASS | PASS |
| 정산서 인쇄 · B | PASS — 손익 칸 4/4 nowrap · tabular · sw=cw, 글자 = S1 | PASS | PASS | PASS |
| /projects · A | PASS — 넘침 0, 수익 열 · 합계 쌍 · RSC 키 0 | PASS | PASS | PASS |
| /projects · B | PASS — 넘침 0, 금액 칸 1/1 맞음 | PASS | PASS | PASS — 머리글 1줄(1024 · 1100도), 표 1064 ≤ main 1104 |

- 인쇄 문서 넘침(375 +419 · 320 +474 · 768 +26)은 A4 `.sheet { width: 210mm }` 기존 예외(SYSTEM §6-6 · DECISIONS ⓜ), 13-04가 CSS를 바꾸지 않았다. 안쪽 넘침 상자 0.
- 점검 11항목: PASS 9 · 부분 PASS 1(#10 시드 값이 모두 양수 · 기준선 이상이라 위험색 0만 확인 — 기준선 미만은 기존 E2E `projects-list.spec.ts`가 덮음) · 범위 PASS 1(#11 폰 탭 대상 44 미달은 13-04가 바꾸지 않은 기존 요소).
- 상세 S1(SF-2) 4폭 × 2시드: 넘침 0, 묶음 7/7 nowrap · 칸 안, A는 `data-pnl-*` 0.
- Codex 후보 9건: 1차 분류(#1-3 인쇄 기존 예외 · #4-9 이 플랜 밖 상세 섹션) 실측 확인. #8-9는 실제 시스템 이탈(아래 후속 E1).

## 독립 검토 (Opus, risk: money)
보고서: `/mnt/project-files/13-review/exec-04/independent-review.md` — **BLOCKING 0 · SHOULD-FIX 1 · NOTE 7**. SHOULD-FIX 1(SF-1 독립 DOM 감사 미실시)은 위 감사로 해소. NOTE: 돈 숫자 일치 · 권한 누수 없음 · 옛 경로 참조 0 확인(N-1~N-5), 인쇄 page가 로더 예외를 가두지 않음(N-6, 회귀 아님 · 후속 판단거리), 인쇄 한 장의 「실행가 합」 · 「확정 실행가」 공존과 E2E 2 워커 픽스처 실패 관찰(N-7).

## Codex 디자인 검토
- 보고서: `.planning/phases/13-project-pnl/13-04-DESIGN-REVIEW.md`(원본 `test-results/13-04-design-review.md`), 캡처 · 실측: `test-results/codex-design-review/20261208-151723-8968/`. Codex 실행 완료, 후보 9건.
- 실행자 1차 분류(결함 판정은 DOM 실측으로만 — 독립 감사가 확정): #1-3 인쇄 미리보기 794px 넘침은 A4 고정 폭 기존 계약(인쇄 영구 예외). #4-9는 상세의 정산 전 점검 · 매출 섹션(이 플랜이 건드리지 않음). `/projects` 머리글 · 합계 줄 라벨 지적 없음 → 「사용자 결정 거리」 없음.

## 사용자 결정 거리
없음(합계 줄 라벨에 대한 Codex 지적 없음).

## 가정 · 관찰
- 보관 프로젝트 정산서: 새 로더의 보관 문턱(P13) 때문에 보관 열람권이 없으면 인쇄 손익 절이 빠진다(인쇄 layout은 보관을 따로 보지 않음). 빠지는 쪽이 안전해서 그대로 둔다.
- E2E 두 스펙을 한 번에(2 워커) 돌리면 `print-settlement.spec.ts` beforeAll의 픽스처가 「자동 정산이 되지 않았습니다」로 1회 실패했다. 단독 실행은 8/8. 원인 후보는 공유 `erp_test`에서 projects-list의 목록 자동 정산(SKIP LOCKED)과 겹침 — 픽스처 · 자동 정산 코드는 이 플랜이 바꾸지 않았다. CI 샤드에서 재현되면 따로 본다.
- Next.js dev/build가 실행마다 한 번 「보안 업그레이드 권고」로 멈추고 재시도하면 진행했다. 업그레이드는 하지 않았다(의존성 변경은 사용자 지시 사항).

## 260907 대조 (PR 본문용 — 플랜 인용 그대로)
- 인쇄가 매번 다시 셈: `O:settlement.ts:8-16` ↔ 옛 `N:app/print/settlements/[id]/page.tsx:44-46`(옛 상세 로더) → 이제 상세와 같은 `loadProjectPnl`(13-10 고정 값도 로더를 따라 인쇄에 반영).
- 목록 열: `O:pages/Projects.tsx:518-629` → `N:app/(app)/projects/projects-table.tsx:51-101` — 13열 유지, 머리글만 `(실행가)`(U3 · U3a).

## Known Stubs
없음.

## 후속 (범위 밖 · 기존 동작, 별건 백로그 후보 — DOM 감사)
- E1: 폰(375 · 320)에서 매출 합계 행 부제 「(공급가액 · N줄)」이 보임 — `app/(app)/projects/[id]/revenue-section.tsx:728,772`가 부제를 `data-footer-subtitle` span 없이 써서 폰 숨김 규칙 `app/(app)/projects/[id]/project-detail.module.css:458`이 닿지 않음(견적 표의 같은 부제는 숨김).
- E2: 768 인쇄 미리보기 26px 가로 넘침 — `app/print/_frame/print-frame.module.css:40` `.sheet { width: 210mm }`, 「인쇄」 입구가 700 이상에서 보임.
- 독립 검토 N-6: 인쇄 page `Promise.all`이 `loadProjectPnl` 예외를 가두지 않음(상세 page는 가둠).

## Next
- 독립 DOM 감사 PASS · 독립 검토 BLOCKING 0 — 13-04 완료.
- PR 게이트(페이즈 PR 한 번): `/review` + `/cso` + `/design-review` → `/qa`.

## Self-Check: PASSED
- 파일 4개(profit-cells.ts · 점검표 · DESIGN-REVIEW · SUMMARY)와 커밋 5개(abab698c · 41bded90 · 0126ab7f · 1b655d72 · afd90c5c) 존재 확인.

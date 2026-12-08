---
phase: 13-project-pnl
plan: 03
subsystem: pnl-ui
status: complete
tags: [pnl, project-detail, ui, money]
requires: [13-01 loadProjectPnl · PnlSummaryDto]
provides: [PnlNumbers({dto, thresholdPercent, pmName}), pnl-lines 순수 함수, PnlLoadError, 굳기 낱말 셋(status-map)]
affects: [13-04 /projects 머리글, 13-05 근거 화면(PnlNumbers 재사용), 13-06 숫자 링크 · DOM 감사, 13-10 frozen · changedSinceFrozen]
tech-stack:
  added: []
  patterns: [서버 컴포넌트 블록 + 작은 클라이언트 조각(토글 · 오류 다시 시도), 줄 글자는 순수 함수]
key-files:
  created:
    - app/(app)/pnl/_components/pnl-numbers.tsx
    - app/(app)/pnl/_components/pnl-numbers.module.css
    - app/(app)/pnl/_components/pnl-numbers-client.tsx
    - app/(app)/pnl/_components/pnl-lines.ts
    - test/unit/pnl/pnl-lines.test.ts
    - test/e2e/project-pnl.spec.ts
    - test/e2e/mobile-project-pnl.spec.ts
    - test/e2e/project-pnl-helpers.ts
    - docs/design/checks/2026-12-08-13-03-pnl-detail-block.md
  modified:
    - app/(app)/projects/[id]/page.tsx
    - app/(app)/projects/[id]/quote-table.tsx
    - app/(app)/projects/[id]/project-detail.module.css
    - ui/status-tag/status-map.ts
    - test/unit/ui/status-map.test.ts
    - test/unit/app/project-detail-card-facts.test.ts
    - test/e2e/project-info-panel.spec.ts
    - docs/design/SYSTEM.md
    - docs/design/DECISIONS.md
decisions:
  - "손익 수익금 = 매출 기준 − 확정 비용(U2, D-903 대체), 줄 1 순서 견적 · 확정 비용 · 수익금 · 예상 비용(P18)"
  - "상세 정보 면 「손익」 섹션 제거 — 손익은 S1 블록에서만(Q5)"
  - "PnlNumbers는 thresholdPercent · pmName을 props로 받는다 — DTO에 두 값이 없어 page.tsx가 설정 · 담당 PM을 읽어 넘긴다"
  - "pnl-lines는 13-10 모양(frozen {approvedOn} · changedSinceFrozen {confirmedCostKrw?})을 미리 받는다 — 13-10에 화면 수정 없음"
metrics:
  duration: 37m
  completed: 2026-12-08
actuals:
  tokens: 23000
  tasks: 2
  commits: 4
plan_head_before: 97f0cf3ca1ae42386ddda08726865fa2631cf164
---

# Phase 13 Plan 03: 프로젝트 상세 손익 블록 S1 Summary

프로젝트 상세 제목 아래에 늘 보이는 손익 블록이 생겼다. 줄은 넷이다.
- 줄 1: `견적 · 확정 비용 · 수익금 · 수익률 · 예상 비용`. 수익금 = 견적 − 확정 비용이고, 수익률이 기준선 아래면 그 글자만 위험색이다.
- 줄 2: `승인됨 · 실행가 추정` 두 묶음.
- 줄 3: 기준 · 고정 줄.
- 줄 4: 승인 이후 변경 줄(있을 때만).

`계산 불가 N건`은 모든 폭에서 같은 토글로 펼친다. 손익을 읽지 못하면 블록 자리에만 `손익 불러오지 못함` + `다시 시도`가 선다. 손익 보기 권한이 없는 사람(계급 A)에게는 블록이 DOM에 아예 없다.

## Tasks

| # | 이름 | 커밋 |
|---|------|------|
| 1 (tracer) | 줄 1 네 숫자 · 정보 면 손익 섹션 제거 | RED `2c3ee019` · GREEN `715eecf6` |
| 2 (tdd) | 줄 2~4 · 계산 불가 토글 · 오류 자리 · 굳기 낱말 · SYSTEM · DECISIONS | RED `29af259e` · GREEN `455d0d60` |

## 바뀐 화면 · 상태 (13-06 감사 대상)

`/projects/[id]`에서 바뀐 것:
- S1 블록은 `role=group` 「손익」이다. 계급 B에게만 보이고, 계급 A에게는 DOM에 없다.
- 줄 1 · 2 · 3은 늘 있고, 줄 4는 13-10 전까지 생기지 않는다.
- `계산 불가 N건` 토글이 있다(폰에서는 44px).
- 오류 상태는 `손익 불러오지 못함` + `다시 시도`다.
- 완료 프로젝트는 기준 줄 끝에 ` · 고정 전`이 붙는다.
- 수익률이 기준선 미만이면 그 글자가 위험색이 된다.
- 375 · 320 폭에서 가로 넘침이 없다.
- 정보 면의 「손익」 섹션은 지웠다.

4폭 독립 DOM 감사와 Codex 디자인 검토는 13-06에서 한다.

## 검증

모두 `CI=true` 프로덕션 빌드로 돌렸다.
- lint · typecheck: 0 오류.
- 전체 단위: 6920 통과 · 6 건너뜀(430 파일).
- E2E:
  - project-pnl: 6 통과.
  - mobile-project-pnl(mobile-375, 375 · 320): 4 통과.
  - a11y 「화면 표 project-detail」: 1 통과.
  - type-hierarchy + design-principles 「전 화면」: 6 통과.
  - project-info-panel: 20 통과.
  - 데스크톱 실행마다 visual 의존 18건은 로컬에서 건너뛴다.
- 이 플랜에 따로 정한 통합 시험은 없다.
- 완료 조건 grep은 모두 통과했다. tokens.css diff는 0이다.

## TDD Gate Compliance

- Task 1: 실패하는 테스트를 먼저 커밋했다(`2c3ee019`). 블록이 없어서 E2E가 실패했다. 그다음 구현을 커밋했다(`715eecf6`).
- Task 2: 실패하는 테스트를 먼저 커밋했다(`29af259e`). pnl-lines는 시그니처만 있는 뼈대였고, 단위 테스트 27건이 단언에서 실패했다(import 실패가 아니다). 그다음 구현을 커밋했다(`455d0d60`). REFACTOR 커밋은 없다.

## Deviations from Plan

1. **[Rule 3 - 막힘]** PnlSummaryDto에 `thresholdPercent` · `pmName`이 없다(플랜 Interfaces는 있다고 가정했다).
   - 처리: page.tsx가 `getSettingValue(PROJECT_PROFIT_RATE_THRESHOLD)`를 읽는다. 담당 PM 이름은 줄 없는 문서 이유 줄이 금액 없이 나갈 때만 `projectResponsibles(...).pmName`으로 읽는다.
   - 결과: `PnlNumbers({dto, thresholdPercent, pmName})`, `reasonLines(dto, pmName)`.
   - 13-05 · 13-06이 이 시그니처를 써야 한다.
2. **[Rule 2]** pnl-lines가 13-10 모양의 입력(`PnlLineInput`)을 미리 받는다. `changeLine`은 `{word, rest}`를 돌려준다. 낱말에만 `--status-warning`을 칠하기 위해서다.
3. **[Rule 2]** 오류 상태는 손익 보기 권한자에게만 보인다. 로더가 던지면 `can(viewer, "pnl", "view")`로 다시 판정해, 계급 A에게는 오류 자리도 없게 했다(T-13-13).
4. 플랜 files_modified 밖에서 바꾼 파일:
   - 새 파일: `pnl-numbers-client.tsx`(토글 · 오류 클라이언트 조각), `test/e2e/project-pnl-helpers.ts`(E2E 공용 시드).
   - 고친 파일: `project-detail.module.css`(옛 `infoReasonButton` CSS 정리), `project-detail-card-facts.test.ts`(목 교체), `project-info-panel.spec.ts`(손익 섹션 사례를 S1 블록 기준으로 바꾸고, 375 배지 44px 사례는 mobile 스펙으로 옮김).
5. SYSTEM §6-2 견적 표 합계 행 예시를 `35,897,280 · 12,102,720`에서 `36,400,000 · 11,600,000`으로 바꿨다. 완료 조건 「12,102,720 0건」 때문이다. 옛 수익 숫자와 헷갈리지 않게 하려는 것이고, 표 실행가 합은 예상 비용과 다를 수 있다.
6. 모바일 스펙은 탭 대신 click을 쓴다. mobile-375 프로젝트에 hasTouch가 없어서다.

## Known Stubs

없음. 근거 권한자를 위한 숫자 링크(UI-SPEC PL-06)는 13-06 범위라 이번에는 링크 없는 글자로 둔다.

## Notes

- `next build`/`next dev`가 Next.js 보안 업그레이드 권고(`next upgrade --agent=security`)를 띄우고 한 번 멈췄다. 같은 명령을 다시 돌려 진행했고, 업그레이드는 하지 않았다(설치 · 환경 변경은 사용자 지시가 있을 때만). 사용자 판단이 필요하다.
- `AGENTS.md`(next dev 생성 파일)는 커밋하지 않고 추적 밖에 그대로 둔다.

## Self-Check: PASSED

- 파일: pnl-numbers.tsx · pnl-numbers-client.tsx · pnl-lines.ts · pnl-numbers.module.css · 세 E2E 파일 · 점검표가 모두 있다.
- 커밋: 2c3ee019 · 715eecf6 · 29af259e · 455d0d60이 모두 있다(`git rev-list --count` = 4).

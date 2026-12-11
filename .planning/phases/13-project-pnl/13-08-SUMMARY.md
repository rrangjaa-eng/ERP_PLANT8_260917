---
phase: 13-project-pnl
plan: 08
subsystem: pnl-list
status: complete
tags: [pnl, screen, list, totals, filters, mobile, ui-table]
requires: [13-01 loadPnlList(PnlListView · totals · emptyKind · columnStep · thresholdPercent), 13-03 rateBelowThreshold · 굳기 낱말, 13-07 (list) 404 문턱 · 행 링크 표 첫 세 열]
provides: [`/pnl` S2 전부 — 열 열 개 · 합계 줄 · 필터 줄 · 페이지 줄 · 빈 화면 세 갈래 · loading · error · 폰 3열 + 접힌 줄, ui/table Table `foldBelow`, ProjectsFilterBar `basePath`, mobile-pnl.spec(375 · 320)]
affects: [13-09 메뉴 · /pnl DOM 감사 · Codex 4폭, 페이즈 PR 게이트(/review · /cso · /design-review → /qa), ui/table을 쓰는 다른 표(foldBelow를 선언한 표만 마크업이 바뀐다)]
tech-stack:
  added: []
  patterns: [클라이언트 표에는 서버가 줄인 행(toPnlTableRow)만, 열 머리글 낱말은 list-cells PNL_COLUMN_LABELS 하나(표 · 뼈대), /projects 합계 줄 · 필터 막대 · Pagination · ListEmpty 그대로 재사용, E2E 행 세기는 주 행만(접힌 줄 tr 제외)]
key-files:
  created:
    - app/(app)/pnl/(list)/list-cells.ts
    - app/(app)/pnl/(list)/pnl-totals.tsx
    - app/(app)/pnl/(list)/loading.tsx
    - app/(app)/pnl/(list)/error.tsx
    - test/unit/pnl/list-cells.test.ts
    - test/e2e/mobile-pnl.spec.ts
    - docs/design/checks/2026-12-08-13-08-pnl-list-full.md
  modified:
    - app/(app)/pnl/(list)/page.tsx
    - app/(app)/pnl/(list)/pnl-table.tsx
    - app/(app)/pnl/(list)/pnl-list.module.css
    - app/(app)/projects/filter-bar.tsx
    - ui/table/Table.tsx
    - ui/table/types.ts
    - test/unit/ui/table-cell-width.test.ts
    - test/e2e/pnl.spec.ts
key-decisions:
  - "ui/table `Table`에 `foldBelow?: 1024`를 더했다 — StaticTable과 같은 클래스(fold-1024 · foldItem · foldTablet · collapsedRowTablet)라 CSS 추가 없음. 선언한 표만 마크업이 바뀐다"
  - "클라이언트 표 행은 `toPnlTableRow`로 그리는 값만(번호 · 클라이언트 · 굳기 세 금액 · 사유 목록 · drillable은 RSC 페이로드에 없다)"
  - "합계 줄 · 기준 칸 · 수익률 위험색은 projects.module.css 클래스를 그대로 쓴다(cards · budget 선례) — 새 CSS는 `.phoneHidden` 하나"
  - "error.tsx는 Next 16 `retry` prop(플랜 글자는 `reset`) — /projects error.tsx 선례 · node_modules/next 문서"
requirements-completed: [PL-02, PL-03]
actuals:
  tokens: 18900
  tasks: 2
  commits: 2
plan_head_before: ff5208aa0861c5e5cdf0dcc686533e8548d834b1
metrics:
  duration: 41m
  completed: 2026-12-08
---

# Phase 13 Plan 08: `/pnl` 손익 목록 전부 Summary

`/pnl`을 S2 전부로 채웠다. 열 열 개는 S1 줄 1 순서다: 프로젝트명 · 담당 PM · 견적 · 확정 비용 · 수익금 · 수익률 · 예상 비용 · 기준 · 굳기 · 상태. 정렬은 없다. 표 위 합계 줄은 `합계 (… · N건)` 제목이다. 금액 다섯을 보이고, 발행 기준이 섞이면 `매출 기준`을 더한다. 오른쪽에 `계산 불가 N건 제외`가 붙는다. 그 밖에 /projects와 같은 필터 막대 · 페이지 줄 · 빈 화면 세 갈래 · loading · error를 붙였다. 폰은 3열(프로젝트명 · 수익금 · 굳기)과 접힌 줄 `{계산 불가 N건} · 담당 PM · 수익률 · 상태`이고, 합계는 수익금 · 수익률만 보인다.

## 작업 커밋

| Task | 내용 | 커밋 |
|---|---|---|
| (사전) | 13-07 SF-2: pnl.spec 수익금 칸을 시드 값 `1,000,000` 그대로 단언. 틀린 칸(예상 비용)이면 실패함을 먼저 확인했다(900,000 → 3 실패) | ff5208aa |
| 1 | 열 열 개 · 합계 줄 · list-cells · Table foldBelow · page(필터 · 페이지 · 빈 화면 포함) · filter-bar basePath · pnl.spec 13-08 사례 · 점검표 | 3c884dc1 |
| 2 | loading.tsx · error.tsx · mobile-pnl.spec(375 · 320) | 6d4ccee7 |

page.tsx · pnl.spec.ts는 두 Task가 같은 파일을 고친다. 그래서 Task 1 커밋에 한꺼번에 넣었다. page가 `basePath`를 쓰므로 filter-bar도 Task 1 커밋에 넣어 커밋마다 빌드되게 했다.

## 시험 (모두 이 세션에서 실행)

- RED
  - 단위: 모듈 없음 + foldBelow 3 실패
  - 데스크톱 E2E: 15 실패 / 7 통과(기능 없음)
  - 폰 spec은 구현 뒤 처음 돌렸다. 그래서 대신 돌연변이로 확인했다: 이름 열 `secondaryText`를 빼면 375 · 320 둘 다 「접힌 줄 순서」에서 실패했고(`폰PM… · — · 수주중`), 되돌린 뒤 통과했다.
- lint 0 · typecheck 0 · build 0(보안 업그레이드 안내로 멈춰 재시도)
- E2E(CI=true, desktop)
  - pnl.spec 22 통과(13-07 사례 + 13-08 사례 13개)
  - projects-list.spec 36 통과(필터 막대 회귀 없음)
  - a11y 「화면 표 pnl 」 1 통과
  - type-hierarchy + design-principles 「전 화면」 6 통과
- E2E(CI=true, mobile-375 --no-deps)
  - mobile-pnl 2 통과(375 · 320)
  - mobile-320-no-overflow 41 통과
- 단위 전체: 430 파일 통과 · 1 skip / 6942 통과 · 6 skip
- 통합(관련): pnl-access + pnl-list-detail 26/26
- 각 데스크톱 실행의 18 skipped는 다른 프로젝트 셋업 몫(13-07과 같은 수)

「자동 정산 순서」는 E2E로 만들었다. 시드 조건: 종료일이 지났고, 카드 사용을 줄마다 연결했고, 발행 800,000. 이 프로젝트에서 `/pnl`을 먼저 열면 기준이 `발행`이다. 그 뒤 DB 상태가 settling이고, 상세 수익금 · 기준 줄(`매출 기준 발행 합계 800,000`)이 목록과 같다.

## 260907 대조 (PR 본문 인용용)

- 설정이 지워져도 목록이 500이 되지 않게 기본값으로 둔다(`O:projects.ts:1027-1036`). 수익률 기준선 설정이 없을 때의 폴백은 13-01 `loadPnlList` 통합 시험이 고정한다. 이 화면은 `view.thresholdPercent`를 그대로 쓴다.
- 수익률 버림 · 기준선: `O:ui/format.ts:105-113` → `N:lib/format-number.ts` `formatPercent`(`Num unit="percent"`). 기준선 비교는 13-03 `rateBelowThreshold`(`N:app/(app)/pnl/_components/pnl-lines.ts:85`) 하나로 한다. 목록에서 `isProfitRateBelowThreshold`를 직접 부르지 않는다(acceptance grep 0, 결정 P12).
- 목록 열: `O:pages/Projects.tsx:518-629` → `N:app/(app)/pnl/(list)/pnl-table.tsx`(열 열 개). `/projects`(13열)와 따로 두고, 정렬은 없다(결정 Q6).
- 합계 줄 · 필터 막대 · 페이지 줄: `N:app/(app)/projects/list-totals.tsx` 모양 · `filter-bar.tsx`(`basePath` prop만 추가) · `Pagination`을 그대로 쓴다. 300줄 복제는 하지 않았다.

## 독립 DOM 감사 · 독립 검토

- 독립 DOM 감사: **미실시**. 이 실행자는 에이전트를 띄울 수 없고, 플랜도 `/pnl` 전체 감사를 13-09로 둔다.
- Opus 독립 검토 1명(risk: money): **미실시**(같은 이유). 오케스트레이터가 띄울 일이다.
- Codex 디자인 검토 · 4폭 캡처: 이 플랜 대상이 아니다(13-09).
- 13-07 SUMMARY는 시드 시스템 관리자가 B 계급이 맞다고 확인했다. 그래서 공용 순회 계정은 바꾸지 않았다.

## Deviations from Plan

1. **[Rule 3 - Blocking] ui/table `Table`에 `foldBelow` 추가** (`ui/table/Table.tsx` · `types.ts` · 단위 시험)
   - 원인: 플랜은 `Table`이 `foldBelow`를 안다고 가정했지만, 실제로는 `StaticTable`만 알았다.
   - 조치: StaticTable과 같은 클래스 · 같은 규칙으로 선택 기능을 더했다. CSS는 이미 있었다.
   - 영향: 선언하지 않은 표는 마크업이 같다(단위 시험 「foldBelow 없는 표」).
   - 범위: files_modified 밖 `ui/` 변경이다.
2. **[계획 보완] error.tsx는 `retry`** — 플랜 글자는 `reset`이다. Next 16 문서와 /projects error.tsx 선례가 `retry`라 그것을 따랐다.
3. **[계획 보완] 클라이언트 행 줄이기** (13-07 독립 검토 NOTE 3)
   - `toPnlTableRow`가 그리는 키만 남긴다.
   - project.value 숨김 행은 이름 · PM · 상태 키가 없어 화면에 `—`로 보인다. 행 키는 쪽 안 순번이다.
4. **[계획 보완] 머리글 낱말 공유** — `PNL_COLUMN_LABELS`(list-cells)를 두어, 표와 loading 뼈대가 같은 낱말을 쓴다(/projects list-columns 선례).
5. **[Rule 1 - 시험] E2E 행 세기**
   - 문제: 열 열 개에서는 P2 값이 늘 있어 행마다 접힌 줄 `<tr>`이 생긴다(≥1024에서 숨음). 그래서 `tbody tr`이 두 배로 셌다.
   - 조치: pnl.spec 도우미가 `collapsedRow`를 뺀 주 행만 센다(dev-components.spec 선례).
6. **[Rule 1 - 시험] mobile-pnl 「보이는 링크 상자」 단언**
   - 문제: 긴 이름은 한 줄 말줄임(line-clamp 1) 뒤로 줄바꿈된 채 잘린다. 그래서 인라인 링크의 경계 상자가 108/198px로 나왔다.
   - 조치: 보이는 상자인 첫 줄 상자(`getClientRects()[0]`)를 잰다.
7. **Next.js 보안 업그레이드 안내** — 빌드가 여러 번 SecurityFatalError(업그레이드 권고)로 멈췄다.
   - 지시대로 업그레이드하지 않고 재시도해서 진행했다.
   - 권고 내용: 현재 Next.js 버전에 알려진 보안 취약점이 있고, `next upgrade --agent=security` 실행을 권한다.
   - 업그레이드 여부는 사용자가 정한다.

## Deferred / Open

- SF-1(G 계정 `?q=` 검색이 이름 · 번호 · 클라이언트에 걸림): 이 플랜에서 손대지 않았다. 페이즈 `/cso` 몫이다.
- 1차 메뉴 · `/pnl` DOM 감사 · Codex 4폭은 13-09에서 한다.
- 작업 트리에 추적하지 않는 `AGENTS.md`가 있다. 이 플랜이 만든 파일이 아니라서 건드리지 않았다.

## Known Stubs

없음. 열 열 개 · 합계 · 필터 · 페이지 · 빈 화면 모두 `loadPnlList` 뷰에 이어졌다.

## Threat Flags

없음. 새 주소나 입력은 없다. 필터 파라미터는 /projects와 같은 이름이고, 정규화는 13-01 로더 안에서 한다. 수익률 위험색은 T-13-47대로 `rateBelowThreshold` 하나다.

## Self-Check: PASSED

- 파일: list-cells.ts · pnl-totals.tsx · loading.tsx · error.tsx · mobile-pnl.spec.ts · list-cells.test.ts · 점검표 있음
- 커밋: ff5208aa · 3c884dc1 · 6d4ccee7 확인(`git rev-list --count ff5208aa..HEAD` = 2)

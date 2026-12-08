---
phase: 13-project-pnl
plan: 09
subsystem: shell-menu
status: complete
tags: [pnl, menu, permissions, shell, screen, codex-design-review]
requires: [13-01 pnlAccess(view · evidence), 13-07 (list) 404 문턱, 13-08 /pnl 목록 전부]
provides: [레일 주 메뉴 「손익」(결재 다음 · 리저브 앞, B 이상), 폰 더보기 시트 「손익」, RoleMenuViewer.canViewPnl, DECISIONS 2026-12-08 U4 번복 기록, SYSTEM §6-0 · §6-1 · CUTOVER §0 갱신, 13-09-DESIGN-REVIEW(Codex 4폭)]
affects: [페이즈 PR 게이트(/review · /cso · /design-review → /qa), 권한 메뉴 노출(risk: permissions), (app) 레이아웃 요청당 쿼리 수(손익 메뉴 권한이 있는 viewer만 +4)]
tech-stack:
  added: []
  patterns: [메뉴 노출과 404 문턱은 같은 함수(pnlAccess(viewer).view), ui/shell은 domain을 못 읽으므로 레이아웃이 boolean만 넘긴다(canViewReserves 선례), E2E 제목은 getByRole heading(스트리밍 중 loading h1과 겹침 방지), 시드 기간은 실행일 기준(PNL_SEED_PERIOD)]
key-files:
  created:
    - docs/design/checks/2026-12-08-13-09-pnl-menu.md
    - .planning/phases/13-project-pnl/13-09-DESIGN-REVIEW.md
  modified:
    - ui/shell/role-menu.ts
    - app/(app)/layout.tsx
    - docs/design/DECISIONS.md
    - docs/design/SYSTEM.md
    - docs/CUTOVER.md
    - test/unit/ui/role-menu.test.ts
    - test/unit/ui/side-rail.test.ts
    - test/e2e/mobile-shell.spec.ts
    - test/e2e/pnl.spec.ts
    - test/e2e/mobile-pnl.spec.ts
    - test/e2e/project-pnl-helpers.ts
key-decisions:
  - "손익 1차 메뉴 노출 = allowedMenus에 pnl ∧ pnlAccess(viewer).view — /pnl (list) 404 문턱과 같은 함수라 메뉴를 눌러 404가 나는 계급이 없다(결정 U4, 2026-11-04 「손익 메뉴 없음」 번복)"
  - "폰 하단 탭 4개(ROLE_BOTTOM_TABS)는 그대로, 손익은 더보기 시트에만"
  - "13-08 SF-2: /pnl E2E 시드 기간을 올해 1/1 ~ 내년 12/31(PNL_SEED_PERIOD)로 — 2027-01-01부터 기본(올해) 목록이 비는 날짜 폭탄 제거"
requirements-completed: [PL-03]
actuals:
  tokens: 12389
  tasks: 2
  commits: 3
plan_head_before: 54e0c858345358645b740a4bf12fac436558b97a
metrics:
  duration: 50m
  completed: 2026-12-08
---

# Phase 13 Plan 09: 손익 1차 메뉴 복귀 + /pnl Codex 4폭 검토 Summary

레일 주 메뉴에 「손익」(`/pnl`)을 결재 다음, 리저브 앞에 되살렸다. 폰은 더보기 시트에만 둔다. 노출 조건은 `/pnl` 404 문턱과 같은 `pnlAccess(viewer).view`다. A 계급(손익 권한 없음)과 정보 노출이 막힌 viewer에게는 메뉴가 없다. 2026-11-04 결정의 번복은 DECISIONS에 기록했다. SYSTEM §6-0 · §6-1과 CUTOVER §0도 맞췄다. Codex 디자인 검토는 4폭에서 후보 4건이 나왔고, DOM 실측 결과 결함은 0이다.

## 작업 커밋

| Task | 내용 | 커밋 |
|---|---|---|
| (사전) | 13-08 SF-2: /pnl E2E 시드 기간을 실행일 기준으로. 가짜 시계 2027-01-04에서 고치기 전 pnl.spec 17 실패 → 고친 뒤 25 통과 | 1614c118 |
| 1 | role-menu canViewPnl · 레이아웃 pnlAccess 연결 · 단위/E2E(B 레일 · A 없음 · 증거만 막힌 viewer 없음+404 · 폰 탭 불변+더보기) · DECISIONS · SYSTEM · CUTOVER · 점검표 | 4a8e5b05 |
| 2 | Codex 디자인 검토(375 · 320 · 768 · 1280) 보고서 + 분류 | a2a4dc7b |

## 독립 DOM 감사

- **독립 DOM 감사(4폭 × 계정 A · B · C): 미실시.** 실행자가 서브에이전트를 띄울 수 없었다. 같은 이유로 risk: permissions의 Opus 독립 검토 1명도 미실시다. 페이즈 PR 게이트(/review · /cso · /design-review → /qa)에서 다시 본다.
- 아래는 실행자가 잰 값이다(Codex 캡처 measurements.json과 E2E 단언, CI=true 빌드, 계정 = print-settlement 시드의 회사 범위 viewer).

| 폭 | 페이지 가로 넘침 | 주 행 높이 | 프로젝트명 보이는 줄 | P2(PM · 수익률 · 상태) | 판정 |
|---|---|---|---|---|---|
| 1280 | 0 | 44 | 1 | 열 | 결함 0 |
| 768 | 0 | 44 | 1 | 접힌 줄(foldBelow 1024, SYSTEM §6-1 433행) | 결함 0 |
| 375 | 0 | 47 | 1 | 접힌 줄 | 결함 0 |
| 320 | 0 | 47 | 1(`[data-cell-text]` lineCount, mobile-pnl 단언) | 접힌 줄 | 결함 0 |

- 메뉴는 계급별로 E2E가 쟀다. B(1280 레일): 손익의 위치 = index(결재)+1, href /pnl, 누르면 /pnl 제목. A: 레일에 손익 없음, `a[href="/pnl"]` 0. 증거만 막힌 viewer: 손익 없음, /pnl 404. 폰 375: 하단 탭 4개 그대로, 더보기 시트에 손익.

## Codex 디자인 검토

- 보고서: `.planning/phases/13-project-pnl/13-09-DESIGN-REVIEW.md`. 증거(스크린샷 · measurements.json · 원문): `/mnt/project-files/13-review/exec-09/`
- 시드 `print-settlement`의 프로젝트는 기간이 지난해다. 그래서 `/pnl?year=all`과 `/pnl?year=all&status=settling`을 찍었다.
- 후보 4건 → 결함 0:
  - 320 이름 링크 「2줄」 2건: line-clamp 1 셀 안 인라인 a를 잰 착시다. 보이는 칸은 1줄이고, 13-08 편차 6과 같다.
  - 768 P2 접힌 줄 2건: SYSTEM §6-1 foldBelow 1024 설계대로다.

## 써 보기 준비

CUTOVER §0과 같은 문장이다. 권한표에서 손익 메뉴를 켜고, 정보 노출표에서 `quote.amount` · `revenue.issued_amount`를 연다. 팀장 · 본부장은 `revenue.issued_amount`가 기본 숨김이다. 증거 화면에는 `pnl.amount`도 연다. 시드 기본으로는 시스템 관리자만 「손익」을 본다.

## 260907 비교

| 기능 | 옛(260907) | 새 | 차이 |
|---|---|---|---|
| 손익 메뉴 권한 | `menu.pnl` · `pnl.view` 시드(O:040_seed_roles_permissions.sql:276,293) | 메뉴 키 pnl(N:domain/permissions/menus.ts:63) ∧ `pnlAccess(viewer).view`(N:domain/pnl/access.ts) | 새는 메뉴 키에 더해 정보 노출(quote.amount · revenue.issued_amount)까지 같은 함수로 본다 |
| 메뉴 없는 계급의 접근 | 페이지가 권한 없으면 빈 화면(O:pages/Pnl.tsx:5-6,19-21) | 메뉴 없음 + (list)/layout 404 | 새는 메뉴와 404 문턱이 같은 판정이라 어긋날 수 없다 |

## 쿼리 수

`app/(app)/layout.tsx`가 손익 메뉴 키를 가진 viewer에게만 `pnlAccess`를 부른다. 쿼리는 can 1 + visible 3 = 4개가 더해진다. 메뉴 키가 없는 viewer는 단락 평가로 0개다.

## 테스트

- lint 0 · typecheck 0. 전체 단위 430 파일, 6945 통과 · 6 skip. role-menu · side-rail은 86/86(마지막에 다시 돌림).
- E2E(CI=true, 실제 날짜):

  | 스펙 | 통과 |
  |---|---|
  | pnl | 25 |
  | tablet-shell | 9 |
  | keyboard-nav | 7 |
  | project-pnl | 12 |
  | pnl-evidence | 14 |
  | print-settlement | 8 |
  | mobile-pnl | 3 |
  | mobile-shell | 16 |
  | mobile-project-pnl | 6 |
  | mobile-pnl-evidence | 6 |
  | mobile-320-no-overflow | 41 |

- 가짜 시계 2027-01-04(NODE_OPTIONS --require로 Date를 옮김):
  - 통과: pnl 25 · mobile-pnl 3 · print-settlement 8 · mobile-project-pnl 6 · mobile-pnl-evidence 6
  - 실패: project-pnl 10 통과 / 2 실패, pnl-evidence 13 통과 / 1 실패. 아래 「남은 문제」 1의 고정 날짜 fixture 탓이다.
- RED 확인:
  - 단위 2개가 실패했다.
  - E2E B 레일이 손익 없이 ["프로젝트","지출결의","법인카드","결재"]를 받아 실패했다.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] pnl.spec 제목 단언의 간헐 실패**
- **Found during:** Task 1 E2E
- **Issue:** `[data-ui="screen-title"]`이 스트리밍 중 loading.tsx의 h1과 본문 h1 두 개에 맞아 strict mode 위반이 났다. 24번 중 1번 재현됐다.
- **Fix:** 단언 세 곳을 `getByRole("heading", { level: 1, name: "손익", exact: true })`로 바꿨다. 숨은 요소는 빠진다. 고친 뒤 48/48 통과했다.
- **Files modified:** test/e2e/pnl.spec.ts
- **Commit:** 4a8e5b05

**2. [Rule 3 - Blocking] 타입이 먼저 있어야 RED 단위 테스트가 빌드됐다**
- **Found during:** Task 1 RED
- **Issue:** canViewPnl이 타입에 없어 CI 빌드의 typecheck가 E2E 전에 멈췄다.
- **Fix:** 타입 필드와 레이아웃 연결을 먼저 넣었다. 동작(메뉴 추가)은 넣지 않아 RED는 유지됐다. 그 뒤 GREEN.
- **Commit:** 4a8e5b05

**3. 플랜 명령과 다른 점 — Codex 경로**
- 플랜은 `"/pnl" "/pnl?status=…"`를 찍으라고 한다. 그런데 시드 프로젝트가 지난해라 기본(올해) 목록이 비어, `year=all`을 붙여 찍었다.

## 남은 문제

1. **날짜 폭탄(범위 밖, 고치지 않음):**
   - `test/integration/fixtures/expenses.ts` setupExpenseProject는 기간이 2026-09-01..12-31로 고정이다(67-68 · 112행).
   - 2027년이 되면 프로젝트가 자동으로 정산으로 넘어간다. 그러면 새 차수가 거부된다(「정산 · 새 차수 없음」).
   - 그래서 2027-01-01부터 project-pnl.spec:186 · :202와 pnl-evidence.spec:196이 실패한다.
   - 공유 통합 fixture라 별도 작업이 필요하다.
2. 독립 DOM 감사(4폭 × A · B · C)와 Opus 독립 검토는 미실시다. 페이즈 게이트에서 다룬다.
3. 13-08 SF-1(G/G+C 필터 노출)은 페이즈 /cso 몫이다. 손대지 않았다.
4. 빌드 때 Next.js 보안 업그레이드 안내 프롬프트가 나왔다. 재시도로 넘겼고 업그레이드는 하지 않았다(사용자 결정 대기).
5. 추적되지 않은 `AGENTS.md`가 작업 트리에 있다. 이 플랜 것이 아니라 손대지 않았다.

## Self-Check: PASSED

- 파일 있음:
  - ui/shell/role-menu.ts
  - app/(app)/layout.tsx
  - docs/design/checks/2026-12-08-13-09-pnl-menu.md
  - .planning/phases/13-project-pnl/13-09-DESIGN-REVIEW.md
  - /mnt/project-files/13-review/exec-09/
- 커밋 있음: 1614c118 · 4a8e5b05 · a2a4dc7b
- 인수 grep 통과:
  - canViewPnl은 두 파일 모두, pnlAccess는 레이아웃에 있다.
  - ROLE_BOTTOM_TABS diff 0, 금지 이름 0.
  - CUTOVER는 143줄 그대로이고 pnl.amount · D:2026-12-08이 있다.
  - DESIGN-REVIEW에 「1280」이 있다.

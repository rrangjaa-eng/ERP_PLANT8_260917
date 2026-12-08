---
phase: 13-project-pnl
plan: 06
subsystem: pnl-links
status: complete
tags: [pnl, evidence, permissions, screen, links]
requires: [13-01 트레이스 · drillable DTO, 13-03 PnlNumbers(S1 묶음) · reasonLines, 13-05 근거 화면 /pnl/{projectId} · #pnl-uncomputable]
provides: [S1 숫자 링크(C만 — 견적 · 예상 비용 → /pnl/{id}, 확정 비용 · 수익금 → ?tier=proven), 계산 불가 이유 줄 `문서 보기` → #pnl-uncomputable, pnlLinks · orphanDocsLink 순수 함수, 근거 화면 머리 S1 같은 링크]
affects: [13-08 목록(pnl-lines.ts import), 13-10 고정 프로젝트 근거, 페이즈 PR 게이트(/review · /cso · /design-review → /qa)]
tech-stack:
  added: []
  patterns: [링크는 서버가 DTO drillable일 때만 prop으로 넘긴다(클라이언트 숨김 없음), 링크 주소는 라우트 id로 만든다(G+C는 ProjectDto에 id 키가 없다), 계산 불가 문서는 굳기 밖(전체 보기에만, 굳기 칸 —)]
key-files:
  created:
    - docs/design/checks/2026-12-08-13-06-pnl-links.md
    - .planning/phases/13-project-pnl/13-06-DESIGN-REVIEW.md
  modified:
    - app/(app)/pnl/_components/pnl-lines.ts
    - app/(app)/pnl/_components/pnl-numbers.tsx
    - app/(app)/pnl/_components/pnl-numbers-client.tsx
    - app/(app)/pnl/_components/pnl-numbers.module.css
    - app/(app)/projects/[id]/page.tsx
    - app/(app)/pnl/[projectId]/page.tsx
    - app/(app)/pnl/[projectId]/evidence-table.tsx
    - app/(app)/pnl/[projectId]/evidence.module.css
    - domain/pnl/evidence.ts
    - test/unit/pnl/pnl-lines.test.ts
    - test/integration/pnl-evidence.test.ts
    - test/integration/fixtures/payments.ts
    - test/e2e/project-pnl.spec.ts
    - test/e2e/pnl-evidence.spec.ts
    - test/e2e/mobile-320-no-overflow.spec.ts
    - .planning/phases/13-project-pnl/13-05-SUMMARY.md
    - test/e2e/mobile-pnl-evidence.spec.ts
    - test/e2e/mobile-project-pnl.spec.ts
    - test/e2e/project-pnl-helpers.ts
    - docs/design/checks/2026-12-08-13-06-dom-audit-fixes.md
key-decisions:
  - "계산 불가(줄 없는) 문서는 굳기에 들지 않는다 — tierCounts · ?tier= 거름에서 빠지고 전체 보기에만 굳기 칸 `—`로 나온다(UI-SPEC 171줄 증빙 확정 합 = 확정 비용 · S3 그림)"
  - "숫자 링크 · 근거 화면 주소는 라우트 id로 만든다 — project.value를 못 보는 C(G+C)는 ProjectDto에 id 키가 없다"
  - "근거 화면 머리 S1도 같은 링크(같은 화면 · 같은 규칙, 플랜 [가정] 유지)"
  - "근거 화면 문서 번호 링크도 3차 링크 글자(--text-link · 밑줄) — 기본 파랑이 둘째 강조색이 되던 것을 고침"
  - "폰 글 속 링크(S1 숫자 · 문서 번호)의 44는 투명 ::after 히트 영역 — 보이는 상자를 키워 행 · 줄을 부풀리지 않는다(감사 D1~D3)"
  - "고른 굳기에 못 보는 문서가 있으면 잠김 한 줄 `볼 수 없는 문서 있음`(불린 하나, 건수 · 금액 없음) — 사용자 카드 추천안, 답 전(cf47fd04 단독 되돌리기 가능)"
requirements-completed: [PL-03, PL-06]
actuals:
  tokens: 17282
  tasks: 3
  commits: 9
plan_head_before: 11922790bb9e61614997c982138239b87f673846
metrics:
  duration: 38m
  completed: 2026-12-08
---

# Phase 13 Plan 06: 손익 숫자 링크 · 계산 불가 `문서 보기` Summary

근거 보기(C) 계급에게만 S1 네 숫자를 근거 화면 링크로 열고(`확정 비용` · `수익금` → `?tier=proven`), 줄 없는 문서가 모두 보일 때만 계산 불가 이유 줄 끝에 `#pnl-uncomputable`로 가는 `문서 보기`를 단다. 링크 여부는 서버가 DTO `drillable`로 정한다. 앞서 13-05의 보완 셋(SF-1 · SF-2 · NOTE)을 고쳤다.

## 추가 수정(오케스트레이터 지시 — 13-05 보완)

| 항목 | 내용 | 시험 | 커밋 |
|---|---|---|---|
| SF-2 | 문턱(layout · page) 두 번 · 동시 호출에도 정산 기록 status_change가 정확히 1건임을 통합 시험으로 고정. 13-05 SUMMARY 이탈 7 문장을 그 시험 인용으로 정정 | pnl-evidence.test 「문턱 두 번」 | e7793902 |
| SF-1 | 근거 화면 주소(선택 링크 · 쪽 · `프로젝트 열기`)를 라우트 `projectId`로, 제목은 `project.name ?? "—"`. `notFrozen`은 투영 전 행 상태(`findProjectInScope`)로 판정 — G+C도 C와 같다 | 통합 「G+C 고정 전」 · E2E 「프로젝트 정보 숨김 G+C」(RED: 제목 "" · href undefined) | 9e365bcf |
| NOTE | `tierCounts` · `?tier=proven`이 계산 불가 문서를 세던 것(UI-SPEC 171줄 · S3 그림과 어긋남 — 모호하지 않아 체크포인트 없이 고침). 계산 불가 그룹은 전체 보기에만, 굳기 칸 `—` | 통합 「계산 불가 문서는 굳기에 들지 않는다」(RED: proven 2 → 1) · E2E 계산 불가 그룹 선택 링크 건수 | de26668a |

## 작업 커밋

| Task | 내용 | 커밋 |
|---|---|---|
| 1 | `pnlLinks` · `확정 비용` → `?tier=proven`(C만), B 링크 0 | 62410102 |
| 2 | 네 숫자 링크 · `orphanDocsLink` · 이유 줄 `문서 보기`, 근거 화면 머리 S1, 점검표 | 75662605 |
| 3 | 320 폭 사례 「근거 화면 · 손익 블록 폭 320」 | f16eb94d |
| 3 | Codex 실측 결함(문서 번호 링크 기본 파랑) 고침 | 1455a8d6 |
| 3 | Codex 디자인 검토 보고서 | 637f6b73 |
| — | 공용 픽스처: 다른 스펙이 경영관리본부 책임자를 세우면 ③단 승인 | 99b2af87 |

## 시험

- 단위 전체: 429 파일 통과 · 1 skip / 6927 통과 · 6 skip (`pnpm test:unit`)
- pnl-lines 단위 36/36
- 통합: pnl-evidence 21/21, 픽스처 쓰는 통합 4파일 103/103
- E2E(CI=true, 데스크톱): project-pnl + pnl-evidence 24 통과(링크 색 고침 뒤 재실행)
- E2E(CI=true, mobile-375 --no-deps): mobile-320-no-overflow + mobile-pnl-evidence 43 통과 · 2 skip(고침 뒤). mobile-project-pnl 포함 이전 실행 47 통과 · 2 skip
- lint 0 · typecheck 0 · `git diff origin/main -- docs/design/tokens.css` 0줄

## 독립 DOM 감사 · 독립 검토

- 독립 DOM 감사(4폭 × 계정 A~E) — 실시(오케스트레이터 별도 에이전트, `/mnt/project-files/13-review/exec-06/dom-audit.md`): FAIL 4건(D1~D4, 모두 폰 표시) → 아래 「감사 · 검토 고침」에서 고침
- Opus 독립 검토 1명(risk: permissions) — 실시(`/mnt/project-files/13-review/exec-06/independent-review.md`): BLOCKING 0 · SHOULD-FIX 1 · NOTE 8 → SF-1 · NOTE 5 고침
- 대신 남긴 실측: E2E 「B 계급 링크 없음」(`main a[href^="/pnl/"]` 0) · 「문서 보기 없음」 · 320 폭 넘침 0 · 링크 높이 ≥ 44 · Codex 4폭 DOM 실측표

## Codex 디자인 검토

- 보고서: `.planning/phases/13-project-pnl/13-06-DESIGN-REVIEW.md`, 증거 `/mnt/project-files/13-review/exec-06/`
- 1차(수정 전) 후보 9건: 근거 화면 행 높이 68(320 · 375), 카드 번호 두 줄(320), 상세 증빙 대기 폰 줄(320 · 375), 매출 합계 부제(320 · 375), 견적 표 768 기준선, 문서 번호 링크만 파랑(1280). 마지막 하나가 실측 결함(computed rgb(0,0,238)) → 고침
- 2차(고친 뒤) 후보 10건: 13-05 영역 보류 2(근거 표 폰 행 68 — `.docLink` 44 상자 vs SYSTEM §3 「투명 히트 영역」 해석), 13-06 범위 밖 8(상세의 증빙 대기 · 견적 · 매출 · 머리글 46). 13-06 변경분(S1 숫자 링크 · `문서 보기`) 후보 0

## 260907 대조 (PR 본문 인용용)

- 숫자에서 근거로: 옛 손익 화면은 팀 단위 탭 여섯이고 숫자가 링크가 아니다(`O:pages/Pnl.tsx:8-14`) → `N:app/(app)/pnl/_components/pnl-numbers.tsx` 숫자 링크(C만) → `N:app/(app)/pnl/[projectId]/page.tsx`
- 권한 없는 사람에게 입구를 숨기지 않고 화면에서 막던 길(`O:projects.ts:1040-1051` 직접 호출 거부) → 입구(링크) 자체를 서버가 만들지 않고, 직접 주소는 13-05 layout 404

## Deviations from Plan

1. **[Rule 1 - Bug] 링크 주소를 `project.id`가 아니라 라우트 id로** — 플랜 key_link는 `pnlLinks(project.id)`. G+C는 ProjectDto에 id가 없어 `undefined` 주소가 된다(SF-1과 같은 원인). 상세 · 근거 화면 모두 라우트 id. (75662605 · 9e365bcf)
2. **[Rule 3 - Blocking] Codex 시드 `print-settlement`** — 플랜의 `pre-settle-evidence-pending`은 손익 보기 없는 PM이라 `/pnl/{id}` 404 · S1 없음. 계산 불가 그룹 시드는 없어 그 화면은 E2E로 잰다
3. **[Rule 3 - Blocking] 공용 픽스처 `approvedExpenseWithEvidence`** — E2E는 DB 하나를 공유해 다른 스펙이 경영관리본부 책임자를 세우면 지출결의 ③단이 살아나 대표가 담당이 아니다(`지금 담당이 아님`). 그때만 책임자를 세워 ③단을 넘긴다. 13-05 mobile-pnl-evidence의 같은 잠복 실패도 함께 사라짐 (99b2af87)
4. **[Rule 1 - Bug] 근거 화면 문서 번호 링크 색** — Codex 후보를 실측으로 확정해 고침(13-05 파일, S3 감사 범위) (1455a8d6)
5. Codex 1차 보고서 · 캡처는 뒤이은 E2E 실행이 `test-results/`를 지워 남지 않았다 — 고친 뒤 2차 실행을 보고서로 남기고 1차 후보는 위에 적었다

## Deferred / Open

- Codex 2차 후보 1 · 2(근거 표 폰 행 68)는 독립 DOM 감사가 D1로 확정 → 543c91ba로 고침(아래 「감사 · 검토 고침」)
- 후보 6(견적 표 1280 합계 금액)은 감사가 재현 확인 — 13-06 밖, 아래 「감사 · 검토 고침」 후속
- 프로젝트 상세의 다른 곳도 G+C에게 `project.id`를 쓴다(13-06이 바꾸지 않음 — 언급만)
- 빌드 중 Next.js가 알려진 보안 취약점 버전이라며 업그레이드를 권했다 — 지시대로 업그레이드하지 않고 재시도로 진행. 업그레이드 여부는 사용자 결정

## 감사 · 검토 고침 (2026-12-08, 고침 패스)

기준 커밋 `c3d5a6ea`(plan_head_before), 고침 커밋 6(`git rev-list --count c3d5a6ea..HEAD`). 각 커밋은 RED(이전 빌드에서 실패 확인) → 고침 → GREEN.

| 항목 | 고침 | 커밋 |
|---|---|---|
| D2 · D3 | S1 `.numLink` 44 상자(inline-flex · min-height) → 투명 ::after 44×44(보이는 크기 · 줄 높이 불변) | 92a29a47 |
| D2 · D3 보정 | 인라인 링크 ::after 기준 상자는 글자 상자(약 15)라 KvList 식 `1lh`면 38 → 세로도 `min(0%, (100% − 44)/2)` | 559a4715 |
| D1 | 근거 표 `.docLink` 44 상자 → 투명 ::after | 543c91ba |
| D4 | 폰 문서 번호 `.docNumber` nowrap + 한 줄 말줄임(번호 칸 width 100% · 감싸개 `contain: inline-size`), 링크 히트 영역은 칸(td) 기준 inset 0(말줄임 overflow가 링크 기준 ::after를 자르므로) | 29bec8cc |
| NOTE 5 | 근거 화면 `프로젝트 열기`를 상세 문턱(투영된 status가 PROJECT_STATUSES 안)일 때만 — G+C 막다른 링크 제거 | c721a252 |
| SF-1 | 고른 굳기에 못 보는 줄 문서가 있으면 잠김 한 줄 `볼 수 없는 문서 있음`(건수 · 금액 없음, 로더는 불린 `hiddenInTier`만), 숨긴 문서뿐이면 빈 화면 문구가 그 한 줄. 사용자 결정 카드 추천안 — 답 전이라 이 커밋 하나로 되돌릴 수 있다 | cf47fd04 |

재측정(CI=true 프로덕션 빌드, DOM 실측 — 감사 시드 R · BIG · 확정 비용 0 프로젝트):

| 항목 | 375 전 → 후 | 320 전 → 후 |
|---|---|---|
| D1 문서 주 행(링크) vs 링크 없는 카드 행 | 68 vs 46.5 → 46.5 vs 46.5 | 69 vs 69 → 46.5 vs 46.5 |
| D1 문서 링크 보이는 상자 · 누르는 영역 | 80×44 → 80×18 · 159×48(칸 전체) | 79×45 → 80×18 · 126×48 |
| D2 S1 줄 1 높이 C(링크) vs B(링크 없음), 프로젝트 R | 96 vs 50 → 49.6 vs 49.6 | 148 vs 78 → 78.4 vs 78.4 |
| D3 S1 `0` 링크 히트 영역 | 9×44 → 44×44(실제 눌리는 폭 45) | 9×44 → 44×44(45) |
| D4 문서 번호 줄 수(R 링크 · 카드 · BIG) | 1 → 1 | 2 → 1(BIG 13자리 줄만 말줄임 2~3px, 표 288 = 감싸개 288) |

시험(고침 뒤): 단위 전체 429 파일 · 6927 통과(1 파일 · 6 skip 기존), 통합 pnl-evidence 22/22, E2E(CI=true) project-pnl 12 · pnl-evidence 14 · mobile-pnl-evidence 6 · mobile-project-pnl 6 · mobile-320-no-overflow 41 통과(2 skip = 기존 768 패널 행 `routeAvailability` 건너뜀), lint 0 · typecheck 0. 점검표 `docs/design/checks/2026-12-08-13-06-dom-audit-fixes.md`.

남은 것 · 후속:

- **768 근거 표 5열(UI-SPEC 불일치 — 동작은 바꾸지 않음)**: 감사 판정 11. SYSTEM §7-3은 접기를 <700에서만 강제해 5열이 SYSTEM 위반은 아니나, `13-UI-SPEC.md:280` S3 폭별 표 768 칸(문서 번호 · 공급가액 · 굳기 + 접힌 줄)과 다르다. 후속: UI-SPEC 768 칸을 실제(5열)로 고치거나 DECISIONS에 이탈을 남긴다(페이즈 `/design-review`)
- **S1 폰 줄 1 위아래 히트 영역 겹침**: 숫자 링크가 두 줄로 흐르면(줄 간격 29) 위 줄 링크의 히트 영역 아래쪽 15px를 아래 줄 링크가 덮는다 — ::after 상자는 44×44지만 위 줄 링크만 실제 눌리는 세로 구간이 29. DECISIONS 2026-10-29(보이는 크기 불변)의 결과로 받아들였고, 줄 간격을 넓히는 쪽은 링크 없는 B 화면까지 바꾸므로 하지 않았다. 페이즈 `/design-review`에서 판정
- **KvList · Table 막힘 이유 · Banner의 `1lh` 히트 영역 식**: 인라인 링크면 세로 38에 그칠 수 있다(위 559a4715와 같은 원인). 13-06 밖 — 언급만
- **Codex 후보 6(견적 표 1280 합계 행 금액 0개)**: 13-06 밖(견적 표 · diff 0). 1280 합계 행이 colspan 14 칸 하나에 `합계 (공급가액 · 4줄)`만 보이고 보이는 견적가 · 실행가 · 차익 열 합계가 없다(768은 라벨 뒤 금액). SYSTEM §7-3 「편집 표 합계 행」과 맞는지 견적 화면 검토에서 판정
- **Codex 후보 7 · 8(매출 `발행 줄` 합계 부제 폰에 보임)**: 13-06 밖(매출 표). 375 · 320에서 `합계 (공급가액 · 1줄)` 부제가 보이고 금액 칸은 빈 글자 — SYSTEM §7-3 「합계 행의 부제는 폰에서 숨긴다 · 합계는 P1 금액 열만」과 어긋남. 매출 화면 고침으로
- 빌드 중 Next.js 보안 업그레이드 권고로 한 번 멈춤 — 지시대로 재시도, 업그레이드하지 않음

## Known Stubs

없음.

## Threat Flags

없음 — 새 엔드포인트 · 쓰기 없음. 링크 노출은 플랜 T-13-22 · T-13-52대로(서버 `drillable` · `orphanAmountKrw` 키).

## Self-Check: PASSED

- 파일 3개 · 커밋 9개 확인, 320 사례 1건
- 고침 패스: 커밋 6개(92a29a47 · 543c91ba · 29bec8cc · c721a252 · 559a4715 · cf47fd04) · 점검표 1개 확인

---
phase: 13-project-pnl
plan: 05
subsystem: pnl-evidence
status: complete
tags: [pnl, evidence, permissions, screen]
requires: [13-01 트레이스 · pnlDocVisibility · pnlAccess, 13-03 PnlNumbers(S1 묶음), 13-04 순서 의존]
provides: [/pnl/{projectId} 근거 화면(S3), pnlEvidenceGate · loadPnlEvidence · 근거 DTO(registerDto), listLinkedEvidenceByOwners · EVIDENCE_LINKED_SUPPLY_ITEM_DTO_SPEC, listPnlDocDetails, 계산 불가 착지점 #pnl-uncomputable]
affects: [13-06 S1 숫자 링크 · S3 4폭 DOM 감사 · Codex, 13-10 고정 프로젝트 증빙 출처(projectLinkedSupplyRows · missingEvidence)]
tech-stack:
  added: []
  patterns: [404 문턱은 layout(스트리밍 앞) + page 재판정, 증빙 숨김은 0 · 1 표시(건수 합산 금지), 보이는 05 파일만 센다(fileVisibilityFor), 굳기는 트레이스 값 그대로, 그룹 머리글 읽기 표 = ui/table Table groupBy]
key-files:
  created:
    - app/(app)/pnl/[projectId]/layout.tsx
    - app/(app)/pnl/[projectId]/page.tsx
    - app/(app)/pnl/[projectId]/loading.tsx
    - app/(app)/pnl/[projectId]/error.tsx
    - app/(app)/pnl/[projectId]/evidence-table.tsx
    - app/(app)/pnl/[projectId]/evidence-columns.ts
    - app/(app)/pnl/[projectId]/evidence.module.css
    - domain/pnl/evidence.ts
    - docs/design/checks/2026-12-08-13-05-pnl-evidence.md
    - test/integration/pnl-evidence.test.ts
    - test/e2e/pnl-evidence.spec.ts
    - test/e2e/mobile-pnl-evidence.spec.ts
    - test/e2e/pnl-evidence-helpers.ts
  modified:
    - domain/evidence-records/linked.ts
    - repositories/pnl-reads.ts
    - test/integration/leak-scan.test.ts
key-decisions:
  - "근거 표는 StaticTable이 아니라 ui/table Table(groupBy · groupHeaderScope rowgroup) — StaticTable에 그룹 머리글 줄이 없다"
  - "숨긴 증빙(연결 · 05 파일)은 `비공개 증빙 있음` 0/1 한 줄, 건수 없음(G15 linkCountOf 규칙 우선 — UI-SPEC 반영됨)"
  - "선택 링크 밑줄은 SYSTEM §6-1 DC-11 결(1px · hover 2px · 현재 700 + 2px, leave .viewLink 선례)"
  - "카드 사용 문서는 상세 화면이 없어 번호를 링크 없이 글자로, 카드 하위 행에는 확인 낱말을 그리지 않는다(확인 기록 표 없음)"
requirements-completed: [PL-03, PL-06]
actuals:
  tokens: 23514
  tasks: 3
  commits: 5
plan_head_before: 5ac1de96919b8f4d8a7dc200b5ae6c0a900d5eb3
metrics:
  duration: 68m
  completed: 2026-12-08
---

# Phase 13 Plan 05: 손익 근거 화면 S3 Summary

`/pnl/{projectId}`에서 근거 보기(C) 계급이 견적 줄 → 지출결의 · 카드 사용 → 증빙(공급가액 · 확인 낱말)으로 내려가고, 권한 · 범위 · 보관 · B 계급은 layout 문턱에서 404 — 숨긴 문서는 건수, 숨긴 증빙은 0/1 표시, 숨긴 금액이 있는 줄은 `—`이고 `남은 실행가` 키가 없다.

## Performance
- 시작 2026-12-08T15:39:13Z · 끝 2026-12-08T16:47Z(68분) · 태스크 3(tracer 1 · TDD 1 · 화면 1) · 파일 16(+1626 −2)

## Accomplishments
- 입구 하나 `pnlEvidenceGate`(근거 보기 → `findProject` 범위 · 보관 문턱) + `loadPnlEvidence`(null = 404), layout 404가 스트리밍 앞에서 판정(reserves 선례), A · B 요청은 정산 쓰기 없음
- 문서 행: 13-01 트레이스 굳기 그대로, 문서 없는 줄은 `견적 실행가` 행, 취소 줄은 문서가 있을 때만, 현재 견적에 없는 줄의 문서는 맨 아래 `계산 불가` 그룹(쪽 나눔 밖)
- 식별 칸은 `expense.value` · `card_usage.value` 투영(F 계급 키 부재), 그룹 이름 · 취소는 `project.value`(G+C 키 부재)
- 증빙: 종류별 한 번 읽기(지출결의 · 카드 · 구매 요청 — 범위 밖 구매 요청은 행 질의 전에 버림), 공급가액 명세 `EVIDENCE_LINKED_SUPPLY_ITEM_DTO_SPEC`(`supplyKrw`만, `totalKrw` 키 없음), 05 파일은 보이는 것만 `evidenceFileCount`, 확인 낱말 all-of `expense.value` ∧ `evidence.value`
- 화면: DetailScreen + S1 PnlNumbers + 선택 링크 넷(`?tier=` · aria-current) + 그룹 표 + 쪽 줄, 빈 굳기 · loading · error, 폰은 하위 행 숨김 + 접힌 줄 `증빙 N건` · 선택 링크 2열 44px

## Task Commits
| Task | 커밋 | 제목 |
|---|---|---|
| 1 (tracer) | fb9964cc | feat(13-05): add /pnl/{id} evidence route tracer with 404 gate |
| 2 RED | e0cfbea6 | test(13-05): add evidence data rule cases for pnl evidence loader |
| 2 GREEN | ea4af20e | feat(13-05): project linked evidence, file counts and review words on evidence rows |
| 3 | 0606daf8 | feat(13-05): render pnl evidence screen with tier links, evidence sub-rows and phone fold |
| 3 fix | 4f7922f6 | fix(13-05): align tier link underline with selection link pattern |

## 검증 (이 실행에서 직접 돌린 것)
- `pnpm lint` 0 · `pnpm typecheck` 0
- `pnpm test:unit` 전체: 429 files · 6921 passed · 6 skipped · 0 failed
- 통합(pnl-access · pnl-list-detail · pnl-evidence · leak-scan · evidence-private-files): 5 files · 6953 passed
- `CI=true pnpm test:e2e test/e2e/pnl-evidence.spec.ts`(프로덕션 빌드 · 1280): 10 passed
- `CI=true pnpm test:e2e --project=mobile-375 --no-deps test/e2e/mobile-pnl-evidence.spec.ts`(375 · 320): 2 passed
- acceptance grep: `"use server"` 0 · 굳기 리터럴 0 · `손익 불러오지 못함` · `다시 시도` · `지금 없는 증빙 있음` · `missingEvidence` 있음 · tokens.css diff 0
- TDD: Task 2 RED 8 실패 확인 → GREEN 18/18, Task 3 E2E RED 7 실패 확인 → GREEN

## Deviations from Plan
1. **[Rule 3 - 막힘] StaticTable 대신 ui/table `Table`(groupBy)** — StaticTable에 그룹 머리글 줄이 없다. 결과로 768은 5열 그대로(Table에 700–1023 접힘 줄 없음) — 13-06 4폭 DOM 감사에서 판정. 커밋 0606daf8
2. **[Rule 3] 파일 둘 추가** — `evidence-columns.ts`(TIER_WORD · 열 정의: "use client" 모듈의 상수는 서버에서 클라이언트 참조가 된다), `test/e2e/pnl-evidence-helpers.ts`(E2E 픽스처). 커밋 0606daf8
3. **[Rule 1 - 버그] 선택 링크 밑줄** — 처음 CSS가 현재 항목에만 밑줄을 그어 `tertiary-underline-css` 단위 시험(기본 1px + hover 2px)이 붉었다 → DC-11 결(leave .viewLink)로 맞춤. 커밋 4f7922f6
4. leak-scan import를 Task 1로 당겼다(GROUP_SPEC이 Task 1에 생김). 그래서 Task 2의 G+C · 범위 밖 구매 요청 사례는 RED 때 이미 초록 — 회귀 방지로 둔다
5. 쪽 나눔 사례는 문서 51건 대신 문서 없는 줄 51행으로 만든다(같은 쪽 경계, 픽스처 단순)
6. `row-scope-disposition.test.ts`는 손대지 않았다 — 플랜 조건(새 원시 프리미티브 · `projects` 읽기가 생기면)에 해당 없음, 시험 초록
7. layout과 page가 문턱을 두 번 부른다 — 통합 시험 「문턱 두 번(layout · page)」이 문턱 → 로더를 순서대로 부를 때와 `Promise.all`로 함께 부를 때 모두 자동 정산 `status_change` 동작 기록이 한 건만 늘고 상태가 `settling`임을 고정(T-13-51). 시험 4(「쓰기 없음」)는 A · B 요청이 쓰지 않고 C 문턱 한 번이 정산을 부르는 것만 본다(13-05 독립 검토 SF-2로 문장 정정 · 시험 추가 — 13-06 실행)

## 독립 검토 (Opus, risk: permissions) — 미실시
- 이 실행자는 에이전트를 띄울 수 없다. 오케스트레이터가 따로 띄운다(STATE 막힘 아님)

## 독립 DOM 감사 · Codex 디자인 검토 — 미실시(13-06)
- 이 플랜은 화면을 만진다. S3 4폭 독립 DOM 감사와 Codex 디자인 검토는 플랜대로 13-06이 S1 숫자 링크와 함께 한 번에 한다

## 가정 · 관찰
- 카드 사용에는 확인 기록 표가 없어 카드 문서 아래 하위 행은 `증빙 · {종류} {날짜}`까지만 그린다(`확인 전`으로 채우지 않는다). 카드에도 낱말을 원하면 데이터 출처부터 정해야 한다
- `견적 실행가` 행의 거래처는 `—`(줄 거래처를 읽지 않는다)
- **T-13-44(accept)**: S1 예상 비용은 그대로 보이므로 숨긴 문서가 한 줄에만 있으면 「예상 비용 − 다른 줄 비용」으로 그 줄 비용이 나온다. 근거 보기 권한자는 이미 손익 금액을 보고 문서 식별 · 거래처는 나오지 않아 받아들인다(결정 Q9) — PR 본문에도 한 줄
- 모바일 스펙의 「칸 글자 한 줄」은 글자 노드 줄 위치만 센다 — 44px inline-flex 링크 상자 rect는 글자 줄이 아니다
- E2E 웹 서버가 Next.js 업그레이드 권고로 한 번 멈춰 같은 명령을 다시 돌렸다(업그레이드 안 함)

## 260907 대조 (PR 본문용 — 플랜 인용 그대로)
- 근거 화면: 옛 `/pnl`은 팀 단위 탭 여섯이고 프로젝트별 근거 내려가기가 없다(`O:pages/Pnl.tsx:8-14`) → `N:app/(app)/pnl/[projectId]/page.tsx` 신규.
- 줄 상태 3단(건 없음 quote / 증빙 없는 건 expense / 전부 증빙 receipt, `O:090_views.sql:416-456`) → 문서 단위 굳기(한 줄에 섞일 수 있음) + 줄 머리글 줄 비용.
- 직접 호출 거부: `O:projects.ts:1040-1051` → layout 404 문턱 + `loadPnlEvidence` null(범위 · 권한 · UUID · 보관), 통합 시험으로 고정.
- 행 범위 누락으로 샘: `O:scope.ts:36-41` → 입구 하나(`pnlEvidenceGate`)에서 상세와 같은 `findProject` 한 번, 문서는 `pnlDocVisibility`, 증빙은 기존 증빙 투영.

## Known Stubs
- 없음. `missingEvidence?: 1`은 13-10 고정 갈래만 싣는 의도된 자리(라이브에서는 키가 늘 없다 — 플랜 결정 U5)

## Next
- 13-06: S1 숫자 링크(`?tier=proven` · `#pnl-uncomputable`) + S1 · S3 4폭 독립 DOM 감사 · Codex 디자인 검토
- 페이즈 PR 게이트: `/review` + `/cso` + `/design-review` → `/qa`

## Self-Check: PASSED
- 파일 13개 존재 · 커밋 5개(fb9964cc · e0cfbea6 · ea4af20e · 0606daf8 · 4f7922f6) 확인, `git rev-list --count 5ac1de96..HEAD` = 5

---
phase: 13-project-pnl
plan: 07
subsystem: pnl-list
status: complete
tags: [pnl, permissions, screen, list, route-group]
requires: [13-01 loadPnlList · pnlAccess · PnlListRowDto(project.value 투영 · drillable), 13-03 굳기 낱말 StatusTag, 13-06 순서용 의존]
provides: [`/pnl` 404 문턱((list)/layout.tsx — pnlAccess.view), S2 목록 첫 길(프로젝트명 · 수익금 · 굳기 행 링크 표), 옛 빈 /pnl 화면 · 리저브 대장 링크 제거, pnl.spec(A · B · C · G · G+C · 시스템 관리자 · 음수 조정 굳기 · 원칙 검사)]
affects: [13-08 목록 전부(열 · 합계 줄 · 필터 · 다섯 상태 · 폰), 13-09 메뉴 · /pnl DOM 감사 · Codex, 페이즈 PR 게이트(/review · /cso · /design-review → /qa)]
tech-stack:
  added: []
  patterns: [404 문턱은 라우트 그룹 레이아웃(스트리밍 앞) + 페이지 로더 null 이중 판정, 행 키는 id · 없으면 쪽 안 순번(KeyedRow 감싸기 — ui/table getRowId는 행만 받는다), 프로젝트 칸 키 부재면 링크 없이 `—`]
key-files:
  created:
    - app/(app)/pnl/(list)/layout.tsx
    - app/(app)/pnl/(list)/page.tsx
    - app/(app)/pnl/(list)/pnl-table.tsx
    - app/(app)/pnl/(list)/pnl-list.module.css
    - docs/design/checks/2026-12-08-13-07-pnl-list.md
    - test/e2e/pnl.spec.ts
  modified:
    - test/e2e/reserves.spec.ts
    - test/e2e/w5-review-fixes.spec.ts
    - test/e2e/mobile-w5-review-fixes.spec.ts
    - test/e2e/page-chrome.spec.ts
  deleted:
    - app/(app)/pnl/page.tsx
    - app/(app)/pnl/pnl.module.css
key-decisions:
  - "굳기 낱말은 근거 화면과 같은 TIER_WORD(`app/(app)/pnl/[projectId]/evidence-columns.ts`)를 import한다 — 같은 말을 두 곳에 두지 않는다"
  - "행 링크 글자색은 역할 토큰 `--text-link`(= `--accent`, /projects `.link`와 같은 값) — 13-06 3차 링크 결"
  - "시드 시스템 관리자는 B 계급이 맞다(플래너 가정 확인 — pnl.spec 시스템 관리자 사례 200 · 표). 공용 순회 계정은 바꾸지 않는다"
requirements-completed: [PL-03]
actuals:
  tokens: 7500
  tasks: 2
  commits: 2
plan_head_before: e52c97858401da4b0919b5a5f475e9cbd82fc255
metrics:
  duration: 26m
  completed: 2026-12-08
---

# Phase 13 Plan 07: `/pnl` 손익 목록 한 길 Summary

빈 화면이던 `/pnl`을 (list) 라우트 그룹으로 옮겨, 레이아웃의 손익 보기(`pnlAccess.view`) 404 문턱 → `loadPnlList` → 프로젝트명 · 수익금 · 굳기 세 열 행 링크 표로 바꿨다. 근거 보기(C)면 `/pnl/{id}`, 결과만(B)이면 `/projects/{id}`, 프로젝트 정보를 못 보면(G · G+C) 링크 없이 `—`. 옛 빈 화면 · 리저브 대장 링크와 그에 기댄 시험을 정리했다.

## 작업 커밋

| Task | 내용 | 커밋 |
|---|---|---|
| 1 (tracer) | (list) layout 404 문턱 · page(loadPnlList) · 표 3열 · css, 옛 page · pnl.module.css 삭제, reserves.spec 정리, pnl.spec, 점검표 | ed3e6a86 |
| 2 | D-8 사례 둘 삭제, page-chrome 자리 화면 · 원칙 경로에서 `/pnl` 제거, pnl.spec 원칙 검사(B) | 68c6869b |

Tracer 게이트: auto 모드 아님 · `human_verify_mode` end-of-phase · `<verify>` 자동 → 재실행 초록이라 체크포인트 없이 Task 2로.

## 시험 (모두 이 세션에서 실행)

- RED: pnl.spec 7사례 전부 실패(기능 없음 — A가 200, 표 없음) 확인 뒤 구현
- lint 0 · typecheck 0 · build 0
- E2E(CI=true, 데스크톱): pnl + reserves 47 통과 / a11y 「화면 표 (pnl|reserves) 」 2 통과 / type-hierarchy + design-principles 「전 화면」 6 통과 / pnl + page-chrome + w5-review-fixes 38 통과(원칙 검사 B `/pnl` 막는 모드 경고 0)
- E2E(CI=true, mobile-375 --no-deps): mobile-w5-review-fixes 13 통과, mobile-320-no-overflow 「시스템 관리자가 여는 화면 전부」 1 통과(`/pnl` 새 목록 포함)
- 단위 전체: 429 파일 통과 · 1 skip / 6927 통과 · 6 skip
- 통합(관련): pnl-access + pnl-list-detail 26/26
- 각 E2E 실행의 18 skipped는 다른 프로젝트 셋업 몫(RED 실행에서도 같은 수)

## 지운 시험 (Task 2 · 근거 결정 Q10)

- `test/e2e/w5-review-fixes.spec.ts` — `D-8 /pnl 「리저브 대장」 줄과 빈 화면 사이가 --s-3이다 (${width})`(1280 · 768 두 사례)
- `test/e2e/mobile-w5-review-fixes.spec.ts` — `D-8 /pnl 「리저브 대장」 줄과 빈 화면 사이가 --s-3이다 (${width})`(375 · 320 두 사례)
- 근거: 잴 대상(옛 `/pnl`의 `리저브 대장` 줄 · 빈 화면)이 사라졌다 — 리저브는 이미 1차 메뉴 「리저브」라 `/pnl`의 대장 링크를 없앴다(결정 Q10 · UI-SPEC S2 마지막 줄).
- `page-chrome.spec.ts` 「자리 화면 둘」 → 「자리 화면」(`/settings`만), 원칙 검사 경로에서 `/pnl` 제거 — `/pnl` 원칙 검사는 pnl.spec B 계급 사례로 옮겼다.

## reserves.spec 정리

- 「경영관리가 /pnl 링크로 대장을 열어…」 → 대장을 직접 주소(`/pnl/reserves`)로 연다(제목에서 「/pnl 링크로」 뺌).
- 「기획 PM · 노출 꺼진 계급」: `/pnl` 링크 단언을 빼고 대장 404를 남겼다. 두 계급 모두 A(손익 보기 아님 — 기획 PM은 `pnl` 메뉴 없음, 노출 꺼진 계급은 금액 항목 노출 행 없음)라 `/pnl` 404 단언을 더했다(실측 통과).

## 260907 대조 (PR 본문 인용용)

- 옛 `/pnl`은 일곱 탭(정산 기준 · 연간 전망 · 결산 · 해별 대조 · 처리 지연 · 실제 손익 · 비용 장부)이 모두 팀 · 연도 · 인센티브 쪽이다(`O:pages/Pnl.tsx:8-14`) → `N:app/(app)/pnl/(list)/page.tsx` 프로젝트별 원장 한 장, 탭 없음(팀 · 연도 탭은 결정 P9 범위 밖).
- 권한 없는 탭은 그리지 않고 서버도 404(`O:pages/Pnl.tsx:5-6,19-21`) → 같은 원칙: `N:app/(app)/pnl/(list)/layout.tsx` 404(메뉴는 13-09).
- 옛 새 코드 `N:app/(app)/pnl/page.tsx:16-33`(빈 화면 + 리저브 대장 링크) → 목록으로 교체, 리저브 대장 링크 제거(결정 Q10).
- 옛 목록 행 링크는 프로젝트 목록이 맡았다(`O:pages/Projects.tsx:518-629`) → 새 행 링크는 권한에 따라 근거 화면(C) 또는 프로젝트 상세(B), 프로젝트 정보를 못 보면 링크 없음.

## 독립 DOM 감사 · 독립 검토

- 독립 DOM 감사: **미실시** — 이 실행자는 에이전트를 띄울 수 없다. 플랜도 `/pnl` 전체 감사를 13-09(목록 · 메뉴가 다 선 뒤 한 번)로 둔다.
- Opus 독립 검토 1명(risk: permissions): **미실시** — 같은 이유. 오케스트레이터가 띄울 일.
- Codex 디자인 검토 · 4폭 캡처: 이 플랜 대상 아님(13-09).
- 대신 남긴 실측: pnl.spec A 404 · B 범위 밖 이름/id가 응답 HTML에 없음 · B `main a[href^="/pnl/"]` 0 · G/G+C `main table a` 0 · 응답에 id/이름 없음, a11y · 글자 위계 · 원칙 · 320 넘침 순회.

## Deviations from Plan

1. **[Rule 3 - Blocking] 낡은 `.next/dev/types` 삭제** — 빌드 타입 검사가 지난 dev 실행이 만든 `.next/dev/types/validator.ts`의 옛 `app/(app)/pnl/page.js` 참조로 실패했다. gitignore된 생성물이라 그 폴더만 지우고 다시 빌드(빌드 0 · typecheck 0). 소스 변경 없음.
2. **[계획 보완] 굳기 낱말은 기존 `TIER_WORD` 재사용** — 플랜은 「13-03의 StatusTag 낱말」만 적었다. 낱말 맵은 근거 화면 `evidence-columns.ts`에 이미 있어 import했다(새 맵을 만들지 않음).
3. **[시험 설계] 목록을 `?q={표지}`로 좁힘** — 공유 DB에 프로젝트가 쌓여 50건 쪽 밖으로 밀릴 수 있어, 시드 이름을 `{표지} {라벨}-{난수}`로 바꾸고 검색은 표지만 싣는다(주소 · RSC 페이로드에 전체 이름이 들지 않아 「이름 없음」 단언이 유효하다).
4. Next.js 빌드가 보안 업그레이드 권고로 여러 번 멈췄다 — 지시대로 업그레이드하지 않고 재시도로 진행. 권고 내용: 현재 Next.js 버전에 알려진 보안 취약점, `next upgrade --agent=security` 실행 권유. 업그레이드 여부는 사용자 결정.

## Deferred / Open

- `/pnl` 열 일곱 나머지 · 합계 줄 · 필터 줄 · 다섯 상태(빈 목록 세 갈래 포함 — 지금 행 0이면 머리글만) · 폰 접힌 줄 · 수익률 기준선은 13-08, 1차 메뉴 · `/pnl` DOM 감사 · Codex는 13-09(플랜 범위).
- 관찰(바꾸지 않음): project.value를 못 보는 G 계정도 `?q=`가 서버에서 프로젝트 이름 · 번호 · 클라이언트에 그대로 걸린다(/projects 목록과 같은 필터 함수). 행에 이름은 안 나오지만 「그 이름의 프로젝트가 범위 안에 있다」는 건수로 알 수 있다 — /projects와 같은 성질이라 이 플랜에서 바꾸지 않았다. 페이즈 `/cso`에서 판정할 후보.

## Known Stubs

없음 — 세 열 모두 로더 DTO에 이어졌다. 나머지 열은 13-08 범위(플랜 objective에 명시).

## Threat Flags

없음 — 새 주소 `/pnl`은 플랜 threat_model(T-13-23 · 24 · 26 · 56 · 29 · 46) 안이고, 모두 E2E 또는 acceptance grep으로 덮었다.

## Self-Check: PASSED

- 파일: (list)/layout.tsx · page.tsx · pnl-table.tsx · pnl-list.module.css · 점검표 · pnl.spec.ts 있음, 옛 page.tsx · pnl.module.css 없음
- 커밋: ed3e6a86 · 68c6869b 확인

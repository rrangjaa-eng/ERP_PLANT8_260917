---
phase: 12-base-cleanup
plan: 01
subsystem: docs
tags: [baseline, docs-only, plant8-not-adopted, v1.0-audit]

requires:
  - phase: 11-v1.0-milestone
    provides: v1.0 보관본(.planning/milestones) — 표 A 실측 대상
provides:
  - "12-BASELINE.md 기준 표(표 A 29폴더·표 B 7구간·표 C 이름 묶임·Phase 13 입력·확인 못 함)"
  - "다섯 문서의 회사 GCP·전환·회사 메일 전제 문구 대체 표시"
affects: [phase-13-pnl, phase-14-trial, phase-16-detach, 12-02]

actuals:
  tokens: 21000
  tasks: 3
  commits: 3
plan_head_before: 4d2da443e5909c3da6769ac9a076045b73545390

tech-stack:
  added: []
  patterns: ["역사 줄 보존 + 줄 끝 대체 표시", "측정 커밋 고정 + 재현 명령 문단"]

key-files:
  created:
    - .planning/phases/12-base-cleanup/12-BASELINE.md
  modified:
    - docs/CUTOVER.md
    - docs/OPERATIONS.md
    - TODOS.md
    - .planning/PROJECT.md
    - .planning/STATE.md
    - .planning/phases/12-base-cleanup/12-RESEARCH.md

key-decisions:
  - "결정 로그·역사 줄은 지우지 않고 취소선·대체됨(2026-12-05 PLANT8 미도입) 표시만 덧붙인다"
  - "메일 발송 계정은 확인되지 않아 「미정」으로만 적는다"
  - "OPERATIONS §14 PITR 전제는 운영 서버 결정(BASE-03) 뒤 별도 결정(TODOS CEO-8)으로 돌린다"

requirements-completed: [BASE-01, BASE-02]

coverage:
  - id: D1
    description: "12-BASELINE.md 표 A(29폴더)·표 B(B1~B7)·표 C(C1~C9, 집계 61·25·267줄/115파일)"
    requirement: BASE-01
    verification:
      - kind: other
        ref: "plan Task 2 automated verify 다섯 검사(표 A 재측정 대조, 경로 존재·B1~B7, 시드 4곳, C5·09~11, 집계 재측정) — 모두 exit 0"
        status: pass
    human_judgment: false
  - id: D2
    description: "다섯 문서 회사 전제 문구 정정과 CUTOVER 안내 블록, 고정 시험 초록"
    requirement: BASE-02
    verification:
      - kind: unit
        ref: "pnpm vitest run --project unit test/unit/docs-limits.test.ts test/unit/deploy/cutover-workflow.test.ts test/unit/ci-guard.test.ts (211 passed)"
        status: pass
    human_judgment: false

duration: 6min
completed: 2026-12-06
status: complete
---

# Phase 12 Plan 01: 기준 표와 회사 전제 정정 Summary

**v1.0 폴더 29개 실측 + 흐름 7구간 + 이름 묶임 5곳을 담은 `12-BASELINE.md` 한 장과, PLANT8 미도입·개인 GCP에 맞춘 다섯 문서 문구 정정(역사 줄 보존)**

## Performance

- **Duration:** 6 min
- **Started:** 2026-12-06T12:19:33Z
- **Completed:** 2026-12-06T12:26Z
- **Tasks:** 3
- **Files modified:** 7 (문서 `.md`만)

## Accomplishments
- 표 A: 29폴더 모두 `plan/summ/verif`·`x/open`을 재현 명령 출력 그대로 적었고, 옛 표기와 어긋난 곳 18개를 표시했다. 09·10·11은 「폴더 산출물」과 「현재 구현 위치」를 따로 적었다(10의 팀 손익·목표·인센티브, 11의 경품 지출결의·세금 제안은 「찾지 못함」).
- 표 B: 7구간 모두 코드에 있음. 「없음」은 `/pnl` 목록(B7) 하나. 표 C: 이름 때문에 흐름을 막을 수 있는 곳 5곳(C1~C5, 정적 판독, Phase 14 TRY-08로 넘김), 집계 61줄·주석 아닌 25줄·시험 267줄 115파일.
- 다섯 문서에서 회사 GCP 호스팅·전환일·회사 Google 메일 줄에 취소선·「대체됨」을 달았고, CUTOVER 머리에 PLANT8 미도입 안내 블록을 넣었다. OPERATIONS는 같은 줄 치환만으로 300줄을 지켰다.

## Task Commits

1. **Task 1: 기준 표 뼈대 + CUTOVER 안내 블록 (tracer)** - `52023e3` (docs)
2. **Task 2: 표 A·B·C 채우기** - `97379c5` (docs)
3. **Task 3: 회사 전제 문구 정정 + RESEARCH RESOLVED** - `4088ceb` (docs)

**Plan metadata:** 이 SUMMARY와 STATE·ROADMAP·REQUIREMENTS 커밋(docs: complete plan)

## Files Created/Modified
- `.planning/phases/12-base-cleanup/12-BASELINE.md` - 기준 표(신규)
- `docs/CUTOVER.md` - 머리 PLANT8 미도입 안내 블록(+2줄)
- `docs/OPERATIONS.md` - 99·165·203·242·298행 같은 줄 치환(300줄 유지)
- `TODOS.md` - 발송 계정 항목 중립 문구, 04.4 전환 전제 줄 대체 표시
- `.planning/PROJECT.md` - 회사 전제 결정 줄 9곳 취소선·대체됨, 마지막 줄 갱신
- `.planning/STATE.md` - 결정 로그·Blockers 10줄 줄 끝 대체 표시
- `.planning/phases/12-base-cleanup/12-RESEARCH.md` - Open Questions 6개 RESOLVED

## Decisions Made
- 역사 줄은 지우지 않고 대체 표시만 덧붙임(Pitfall 2).
- 표 A 어긋남 판정은 계획 최소 목록에 03(본문 Status 2줄 갈림)·04.3(Phase 목록 `[ ]`)·07.1(frontmatter ≠ 본문)을 근거 확인 뒤 더했다.
- C6~C9(기본값·글자·견본 이메일)는 계획 문장대로 넘길 곳(DET-01·02, TRY-01)과 함께 적었다. 견본 이메일 줄은 주소 형태라 원문을 옮기지 않았다.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] `node_modules` 없음 → `pnpm install --frozen-lockfile`**
- **Found during:** Task 1 (의존성 단계)
- **Fix:** 잠금 파일 그대로 설치(새 패키지 없음, 4초). 계획 Task 1 1)이 지시한 단계.
- **Files modified:** 없음(`node_modules`는 추적 밖)

**2. [Rule 1 - 계획 문구 보정] 표 A 어긋남 개수 판정 범위**
- **Found during:** Task 2
- **Issue:** 계획 최소 목록(17개 후보)보다 실측 근거가 더 있는 폴더(03·04.3·07.1)가 있었다.
- **Fix:** 근거를 칸에 적고 「있음」 18개로 집계(§0·표 A 일치).
- **Files modified:** `12-BASELINE.md`
- **Committed in:** `97379c5`

---

**Total deviations:** 2 (Rule 3 1, 보정 1). **Impact:** 범위 확대 없음, 문서 정확도만 상승.

## Issues Encountered
- `state.update-progress`가 STATE.md 본문에 `Progress:` 줄이 없어 본문은 갱신하지 못했다(frontmatter만 갱신). 기존 형식 그대로라 손대지 않았다.
- 경고 훅(A6, GSD 스킬 기록 공유)은 뜨지 않았다.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness
- 12-02(BASE-03 비용·운영 서버 결정)가 같은 브랜치에서 이어진다. 이 플랜만 먼저 ready·머지하지 않는다 — `12-COST.md`에 `사용자 결정:` 줄이 커밋된 뒤에만 페이즈 PR을 머지(main 머지가 스테이징 배포 스크립트 전체를 돌림).
- Phase 13은 BASELINE §5, Phase 14 TRY-08은 표 C 「넘길 곳」을 읽는다.
- 확인 못 함 10건은 BASELINE §6(이름 묶임 실제 영향, 정산 스냅샷 칸, 개인 GCP 조직 정책, 운영 DB 실데이터, GCP 변수 대상, 메일 발송 계정 등).

## Known Stubs

None.

## Self-Check: PASSED

- `12-BASELINE.md` 존재, 세 커밋 `52023e3`·`97379c5`·`4088ceb` 존재(`git log`).
- Task 1·2·3 automated verify·acceptance 전부 exit 0, vitest 3파일 211 통과, 변경은 `.md`뿐(보관본·docs/designs·research·inputs 0건).

---
*Phase: 12-base-cleanup*
*Completed: 2026-12-06*

---
phase: 13-project-pnl
plan: 01
subsystem: payments
tags: [pnl, drizzle, postgres, permissions, leak-scan, vitest]

requires:
  - phase: 05-expenses
    provides: "승인 지출결의 · expenseCostBasis(확정/예상) · canSeeExpense"
  - phase: 06-corp-cards
    provides: "카드 사용 · cardUsageReadScope · isCardUsageInListScope · 구매 요청 증빙(P14)"
  - phase: 04-projects
    provides: "/projects 목록 필터 · 범위 · 빈 화면 세 갈래 · settleForProjectList · lineChains"
provides:
  - "computeProjectPnl 순수 함수(줄 비용 · 굳기 세 칸 · weakestTier · 계산 불가 네 사유) + accumulatePnlTotals"
  - "resolvePnl(viewer 무관 배치 · PNL_READ_CHUNK 나눠 읽기) · loadProjectPnl(상세) · loadPnlList(/pnl 목록)"
  - "pnlAccess(B · C) · pnlDocVisibility(P15) · PnlSummaryDto · PnlListRowDto · PnlTotalsDto(registerDto)"
  - "listFilteredProjectIds(repositories/projects) — /projects와 같은 필터 조건의 전체 id"
  - "PL-07 이름 금지 SCAN(test/unit/pnl/no-company-names.test.ts)"
affects: [13-03, 13-04, 13-05, 13-06, 13-07, 13-08, 13-09, 13-10]

actuals:
  tokens: 24297
  tasks: 3
  commits: 7
plan_head_before: 8836754179a04f1757659b5b0df130f9b1dac4d0

tech-stack:
  added: []
  patterns:
    - "손익 한 식: 모든 입구(상세 · 목록 · 근거 · 스냅샷)가 resolvePnl → computeProjectPnl 하나만 부른다"
    - "목록 합계는 전체 id를 조각(PNL_READ_CHUNK)마다 읽어 쌓고 쪽 행 결과만 남긴다 — 쿼리 수는 프로젝트 · 줄 수와 무관"
    - "키 부재 DTO: 손익 보기(B) all-of, 근거 전용 키는 pnl.amount까지 all-of, 목록 행 프로젝트 칸은 project.value"

key-files:
  created:
    - domain/pnl/cost.ts
    - domain/pnl/access.ts
    - domain/pnl/load.ts
    - repositories/pnl-reads.ts
    - test/unit/pnl/cost.test.ts
    - test/unit/pnl/no-company-names.test.ts
    - test/integration/pnl-list-detail.test.ts
    - test/integration/pnl-access.test.ts
  modified:
    - repositories/projects.ts
    - test/unit/row-scope-guards.test.ts
    - test/unit/row-scope-disposition.test.ts
    - test/integration/leak-scan.test.ts

key-decisions:
  - "13-01: 줄 없는 문서 금액(orphanAmountKrw)은 C이고 pnlDocVisibility가 모두 보일 때만 — 회사 전체 계급은 카드 범위도 전체(카드 목록과 같은 판정)라 실린다"
  - "13-01: PnlTotalsDto를 access.ts에 두고 registerDto(누수 스캔 대상), PnlUncomputableDto는 PnlSummaryDto 원소로 대응 표에"
  - "13-01: 금액 없는 문서(MISSING_AMOUNT)는 그 줄이 집행액이나 다른 문서로 돌아간다(줄 비용이 0으로 빠지지 않는다)"

patterns-established:
  - "pnlDocVisibility: 문서마다 기존 판정을 부르므로 한 프로젝트 입구에서만 — 목록은 부르지 않는다"
  - "목록 행 DTO는 projectMany 한 번(정보 항목 수만큼만 판정)"

requirements-completed: [PL-01, PL-02, PL-03, PL-05, PL-06, PL-07]

coverage:
  - id: D1
    description: "비용 규칙 순수 함수 — 줄 종류별 굳기 · 계보 · 줄 없는 문서 · 금액 없는 문서 · 기준 없음 · 합계 · 안전 정수"
    requirement: PL-01
    verification:
      - kind: unit
        ref: "test/unit/pnl/cost.test.ts (30 cases)"
        status: pass
    human_judgment: false
  - id: D2
    description: "상세 손익 입구 loadProjectPnl(UUID · 손익 보기 · 행 범위 · 보관 문턱 · 줄 없는 문서 금액 보임)"
    requirement: PL-02
    verification:
      - kind: integration
        ref: "test/integration/pnl-list-detail.test.ts · test/integration/pnl-access.test.ts"
        status: pass
    human_judgment: false
  - id: D3
    description: "/pnl 목록 로더 — 목록 합계 = 상세 합계 · 쿼리 수 고정 · 페이지 · 나눠 읽기 · 빈 화면 세 갈래 · 기준 섞임 · 기준선 · 자동 정산 순서"
    requirement: PL-05
    verification:
      - kind: integration
        ref: "test/integration/pnl-list-detail.test.ts (14 cases)"
        status: pass
    human_judgment: false
  - id: D4
    description: "손익 보기 · 근거 보기 판정과 키 부재(A · B · C · G · G+C), 프로젝트 정보 숨김, 누수 스캔"
    requirement: PL-03
    verification:
      - kind: integration
        ref: "test/integration/pnl-access.test.ts (8 cases) · test/integration/leak-scan.test.ts (6394 cases)"
        status: pass
    human_judgment: false
  - id: D5
    description: "구매 요청 증빙 — 원 요청에만 증빙이 있는 카드 사용은 proven"
    requirement: PL-06
    verification:
      - kind: integration
        ref: "test/integration/pnl-list-detail.test.ts#구매 요청 증빙"
        status: pass
    human_judgment: false
  - id: D6
    description: "PL-07 이름 금지 SCAN(범위 ≥ 4 파일, 임시 사본으로 붉음 확인)"
    requirement: PL-07
    verification:
      - kind: unit
        ref: "test/unit/pnl/no-company-names.test.ts"
        status: pass
    human_judgment: false

duration: 24min
completed: 2026-12-08
status: complete
---

# Phase 13 Plan 01: 손익 계산 한 식 · 상세 · /pnl 목록 로더 Summary

**계보(lineChains)로 모은 승인 문서를 순수 함수 하나로 세어 굳기 세 칸 · 계산 불가 네 사유를 내고, 상세와 /pnl 목록이 같은 함수 · 키 부재 DTO(B · C · project.value)로 같은 숫자를 준다.**

## Performance

- **Duration:** 24min. 첫 커밋(13:25 UTC)부터 잰 값이고, 그 전의 조사 시간은 넣지 않았다.
- **Completed:** 2026-12-08
- **Tasks:** 3/3
- **Files:** 12. 새로 만든 파일 8, 고친 파일 4.

## Accomplishments
- `computeProjectPnl`이 줄마다 비용을 낸다. 문서가 있으면 문서 합, 없으면 실행가다.
  - 굳기 세 칸(proven · approved · estimated)과 weakestTier를 함께 낸다.
  - 계산 불가 사유는 넷이다. NO_BASIS(견적 없음 · 발행액 없음), ORPHAN_DOC, MISSING_AMOUNT, NO_CURRENT_REVISION.
  - 수익금 = 매출 기준 − 확정 비용(결정 U2).
- `resolvePnl`은 viewer와 무관한 배치다.
  - 프로젝트 id와 증빙 주인 id를 1000개씩 나눠 읽는다.
  - 구매 요청 증빙(P14)을 카드 사용의 증빙으로 센다.
- `loadProjectPnl`(상세)과 `loadPnlList`(/pnl 목록)가 같은 결과를 투영한다.
  - 목록 합계는 필터 전체를 조각마다 쌓는다.
  - 쿼리 수는 프로젝트 · 줄 수와 무관하다(시험으로 고정).
- `pnlDocVisibility`(P15)가 문서 보임을 판정한다.
  - 줄 없는 문서 금액은 C 계급이 그 문서를 모두 볼 수 있을 때만 싣는다.
- `PnlListRowDto`는 프로젝트 칸 여섯을 project.value로 투영한다.
  - G · G+C 계급은 숫자 · 합계는 같고, 응답 직렬화에 프로젝트 id · 이름이 없다.
- 새 DTO 셋을 누수 스캔에 넣었고, PL-07 이름 금지 검사를 만들었다.

## Task Commits

1. **Task 1: 트레이서** — `275a9024` (feat)
2. **Task 2: 비용 규칙** — `91193fa5` (test, RED) → `ed56f476` (feat, GREEN) → `34d38384` (test, PL-07 SCAN)
3. **Task 3: 목록 로더 · 판정** — `1a5078d6` (test, RED) → `71ced36a` (feat, GREEN)
4. **문구 고침** — `49e45e4d` (fix, 전체 단위 검증에서 발견)

## Files Created/Modified
- `domain/pnl/cost.ts`: 순수 함수(공식 · 굳기 · 계산 불가 · 합계 쌓기)
- `domain/pnl/access.ts`: pnlAccess, pnlDocVisibility, DTO 셋, registerDto
- `domain/pnl/load.ts`: resolvePnl, loadProjectPnl, loadPnlList
- `repositories/pnl-reads.ts`: 배치 읽기(사실 · 계보 줄 · 승인 지출결의 · 카드 사용)
- `repositories/projects.ts`: listFilteredProjectIds. 기존 함수는 그대로 두었다.
- `test/unit/pnl/*`: 비용 규칙 30건, 이름 금지 SCAN
- `test/integration/pnl-list-detail.test.ts` · `pnl-access.test.ts`: 14건 · 8건
- `test/integration/leak-scan.test.ts` · `test/unit/row-scope-*.test.ts`: import 한 줄, 대응 표, 허용 목록

## TDD Gate Compliance
- Task 2:
  - RED `91193fa5`: 30건 중 18건 실패.
  - 붉음 증거는 `gsd check tdd-red-evidence`로 확인했다. 판정은 RED_EVIDENCE_OK이고, 기록은 /tmp/claude-0/13-01-logs/red-evidence.json에 있다.
  - GREEN `ed56f476`: 30/30 통과.
- Task 3:
  - RED `1a5078d6`: 붉음 18건. 원인은 `loadPnlList` 없음, 줄 없는 문서 금액 없음.
  - GREEN `71ced36a`: 14/14와 8/8 통과.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] 누수 스캔 import를 Task 3에서 Task 1로 당김**
- **이유:** access.ts가 registerDto를 부르면, 모든 등록 모듈이 import돼야 한다는 `leak-scan-coverage.test.ts`가 바로 붉어진다.
- **커밋:** 275a9024

**2. [Rule 3] 순환 import를 피하려고 PNL_READ_CHUNK 위치를 바꿈**
- **내용:** `PNL_READ_CHUNK`를 `repositories/pnl-reads.ts`에 두고 `load.ts`가 다시 내보낸다.
- **확인:** acceptance grep `PNL_READ_CHUNK` in load.ts가 8건이다.

**3. [Rule 1] 단위 시험 준비 오류**
- **문제:** 세 경우의 견적 금액이 기본값 0이었다. 그래서 기대하지 않은 NO_BASIS가 섞였다.
- **수정:** 견적 금액을 채웠다. 원인은 systematic-debugging으로 확인했다.
- **커밋:** ed56f476

**4. [Rule 1] 「줄 없는 문서 숨김」 시험의 전제가 틀림**
- **문제:** 회사 전체 계급은 `projectRowScope`가 all이다. 이때 `listAccess`가 카드 범위도 all로 준다(카드 목록과 같은 판정). 그래서 남의 카드도 보인다.
- **수정:** 숨김 경우는 팀 범위 C 계급으로 본다(지출결의는 보이고 카드는 범위 밖). 문서별 보임을 직접 단언하고, 회사 전체 C는 금액이 실린다는 대조 단언을 더했다.
- **코드:** 바꾸지 않았다.
- **커밋:** 71ced36a

**5. [Rule 2] PnlTotalsDto 등록 · PnlUncomputableDto 대응 표**
- **문제:** 누수 스캔의 「덮이지 않는 `*Dto` 타입」 검사가 두 타입을 잡았다.
- **수정:** 합계 DTO는 access.ts로 옮겨 등록했다. 계산 불가 DTO는 PnlSummaryDto의 원소로 대응 표에 올렸다.
- **커밋:** 71ced36a

**6. [Rule 1] 오류 문구 명사형**
- **문제:** `accumulatePnlTotals`의 RangeError 문구가 `error-copy-noun-style` 규칙에 걸렸다.
- **커밋:** 49e45e4d

### 계획과 다르게 둔 것
- **pnlDocVisibility 입력:** `{ id, kind }`에 `drafterId · number`를 더했다. `canSeeExpense`가 이 둘을 요구하기 때문이다. 기안자가 없는 지출결의는 못 보는 것으로 친다(fail-closed).
- **ResolvedPnl:** `orphanDocs`(PnlDocRef[])를 더했다. 상세가 줄 없는 문서의 보임을 판정하는 재료다.
- **증빙 유무 조회:** pnl-reads가 아니라 load.ts에서 한다(SYSTEM_VIEWER로 묶어 조회).
- **트레이서 시험:** 줄 하나짜리 대신 `setupExpenseProject`(줄 셋)를 썼다.
- **/pnl 목록이 받지 않는 파라미터:** 추가 칸 거르개 · 추가 칸 검색(07.5-04)은 받지 않는다. 플랜 파라미터 목록에 없어서다. 검색은 이름 · 번호 · 클라이언트만 찾는다.

## Verification
- `pnpm lint`: 0 오류. `pnpm typecheck`: 0 오류.
- `pnpm test:unit`: 6887 통과, 6 건너뜀, 실패 0.
- 통합 시험은 하나씩 돌렸다.
  - pnl-list-detail: 14/14
  - pnl-access: 8/8
  - leak-scan: 6394/6394
- 로그는 /tmp/claude-0/13-01-logs/에 있다.
- PL-07 붉음 확인:
  - `domain/pnl/zz-red-copy.ts`에 `PLANT8 role-ceo`를 넣은 임시 사본을 만들었다.
  - 시험이 「회사 이름」 · 「계급 id」 2건으로 실패했다.
  - 사본은 지웠고 커밋하지 않았다.

## A7 확인 (구매 요청 → 카드 사용)
- 구매 요청은 `completePurchaseRequest`(`domain/purchase-requests/index.ts:483-503`)로만 purchased가 된다. 이 함수가 같은 트랜잭션 안에서 카드 사용을 만든다.
- 나중에 그 카드 사용을 보관하면 요청은 purchased로 남고, 비용은 빠진다. 카드 사용을 지운 것과 같은 결과다.

## Independent Review (risk: money · permissions)
- **수행하지 않음.** 이 실행 환경에는 서브에이전트를 띄우는 도구가 없었다.
- 플랜이 요구한 Opus 독립 검토 1명(diff `8836754..49e45e4d`)은 오케스트레이터가 띄워야 한다. 지적과 처리 기록은 그 검토 뒤에 더한다.

## Known Stubs
- `frozen: null` · `changedSinceFrozen: null`, 그리고 완료 프로젝트의 `notFrozen: true`는 의도한 자리표시다. 13-10(스냅샷)이 채운다.

## Not Measured
- 데이터가 많을 때의 질의 시간은 재지 않았다(T-13-28). 쿼리 수가 고정이라는 것만 시험으로 확인했다.

## Threat Flags
없음. 새 네트워크 입구나 화면이 없다. 판정은 기존 can · visible · 행 범위만 쓴다.

## Self-Check: PASSED
- 파일 8개 생성 확인. 커밋 7개(275a9024 · 91193fa5 · ed56f476 · 34d38384 · 1a5078d6 · 71ced36a · 49e45e4d)가 `git log`에 있다.

## Review fixes
독립 검토(보고서 `/mnt/project-files/13-review/exec-01/independent-review.md`, BLOCKING 0 · SHOULD-FIX 3 · NOTE 7)의 SHOULD-FIX 셋을 반영했다. 시험 커밋 `87c5b6e9` → 고침 커밋 `6655aac2`.
- **S1 (보임 판정 입력):** `pnlDocVisibility(viewer, docs: { id, kind }[], tx?)`로 되돌렸다(13-05 · 13-10 Interfaces 그대로). 지출결의 기안자 · 번호는 판정이 `listPnlExpenseRefs`(repositories/pnl-reads.ts)로 id 묶음을 `PNL_READ_CHUNK`씩, 넘겨받은 tx로 읽어 `canSeeExpense`에 넘긴다 — 호출자 값을 믿지 않는다. 없거나 삭제된 문서는 안 보인다(fail-closed). `ResolvedPnl.orphanDocs`도 `{ id, kind }`만 싣고, 쓰이지 않게 된 `PnlDocRow.drafterId`를 지웠다. tx는 이 함수의 문서 읽기 둘(지출결의 재료 · 카드 범위)에 쓰고, `visible` · `canSeeExpense` · `cardUsageReadScope`의 권한 읽기는 기존대로 풀이다(N4 — 13-10은 스냅샷 tx 안에서 이 함수를 부르지 않는다). 시험: 범위 밖(`own`) 계급이 기안자를 자기로 넣은 입력을 줘도 남의 지출결의는 안 보임(고치기 전 실패 확인) · 회사 범위 C는 `{ id, kind }`만으로 보임 · 없는 id는 안 보임.
- **S2 (미승인 제외):** `pnl-list-detail` 통합 사례 — 실제 제출(결재 중) 문서는 비용에 없고, 승인 문서를 결재 상태 submitted · in_review · rejected · withdrawn · draft, 종결, 번호 없음, 삭제로 하나씩 바꾸면 매번 문서 없을 때 비용(예상 · 확정 · 굳기별)으로 돌아간다. pnl-reads의 네 조건을 하나씩 지우면 이 사례가 붉어지는 것을 확인했다.
- **S3 (금액 항목 문턱):** `pnl-access` 사례 둘 — 회사 범위 C에서 `expense.amount`만 / `card_usage.amount`만 숨기면 그 종류 문서가 보임 판정에서 빠지고 `orphanAmountKrw` 키 없이 ORPHAN_DOC 건수만 실린다. access.ts의 두 `visible` 조건을 하나씩 지우면 해당 사례만 붉어지는 것을 확인했다.
- 확인: lint · typecheck 통과, 단위 6920 통과(6 skip), 통합 pnl-list-detail 15 · pnl-access 11 · leak-scan 6394 통과, E2E project-pnl(CI=true 프로덕션 빌드) 6 통과(다른 Playwright 프로젝트 몫 18 skip). 13-03 코드는 `pnlDocVisibility`를 부르지 않아 고칠 호출자가 load.ts 하나였다.
- NOTE N1(13-08 추가 칸 거르개) · N4(13-10 tx 전제)는 STATE Blockers/Concerns에 후속 확인으로 남겼다. N2 · N3 · N5 · N6 · N7은 고치지 않았다(정책 확인 · 현실 금액 범위 밖 · 무해 · 시험 빈틈 낮은 위험).

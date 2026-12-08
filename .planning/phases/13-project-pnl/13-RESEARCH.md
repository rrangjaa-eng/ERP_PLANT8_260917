# Phase 13: 프로젝트 손익 - Research

**Researched:** 2026-12-08 (저장소 `claude/project-thread-nnkf9y` 브랜치 작업 트리 기준, 코드는 읽기만 함)
**Domain:** 돈·결재·권한 — 비용 우선순위 계산식 하나, 정산 승인 순간 스냅샷, `/pnl` 목록과 근거 내려가기, 이름 금지 검사
**Confidence:** MEDIUM-HIGH — 저장소 안의 사실은 직접 읽어 HIGH. 「비용 우선순위의 빈칸」 해석과 스냅샷 표 모양은 설계 제안이라 사용자 확인이 필요한 것을 §열린 결정에 모았다.

> 표기: `[VERIFIED: 경로:줄]`은 이 세션에서 그 파일을 열어 읽었다는 뜻이고, 이산 값(열거값·상태 문자열·경로)은 옆에 원문을 그대로 인용했다. `[CITED: …]`은 문서·이전 결정 인용, `[ASSUMED]`는 확인 못 한 추정, `[PROPOSED]`는 이 연구가 내놓는 설계 제안(코드에 아직 없음)이다. 외부 라이브러리 조사는 필요 없었다(새 패키지 0개).

<user_constraints>
## User Constraints (from CONTEXT.md)

CONTEXT.md는 없다(`/gsd-discuss-phase` 미실행). 사용자 결정은 REQUIREMENTS.md · ROADMAP.md · CEO 검토 문서에 잠겨 있어 그대로 옮긴다(Phase 12 RESEARCH와 같은 선례).

### Locked Decisions
- PL-01 (`.planning/REQUIREMENTS.md:22`): 프로젝트 상세에 네 숫자(견적 / 예상 비용 / 확정 비용 / 수익금액·수익률)가 보인다. 계산할 수 없는 줄은 합계에 넣지 않고 「계산 불가(이유)」와 건수로 따로 보인다.
- PL-02 (`REQUIREMENTS.md:23`): 줄마다 가장 굳은 값 하나만 비용으로 든다: 증빙액 > 지출결의 승인액 > 견적 실행가. 목록과 상세가 계산식 하나를 함께 쓰고 「목록 합계 = 상세 합계」 테스트가 있다.
- PL-03 (`REQUIREMENTS.md:24`): 손익 메뉴(`/pnl`)에 프로젝트별 손익 목록이 뜬다. 손익 보기 권한이 없는 사람에겐 보이지 않고, 근거를 볼 수 있는 사람은 숫자에서 근거 줄(견적 줄·지출결의·증빙)까지 내려가며, 나머지는 결과 숫자만 본다.
- PL-04 (`REQUIREMENTS.md:25`): 정산 결재가 승인되는 순간 그 프로젝트의 손익이 스냅샷으로 고정되고, 이후 설정 변경이 소급되지 않는다.
- PL-05 (`REQUIREMENTS.md:26`): 매출 기준은 지금 수익 요약이 쓰는 기준(정산·완료에 발행 줄이 있으면 발행 합계, 아니면 견적 합계) 하나를 그대로 쓰고, 화면에 현재 기준이 표시된다. 금액은 공급가액 기준이다.
- PL-06 (`REQUIREMENTS.md:27`): 손익 숫자마다 얼마나 굳은 값인지(증빙으로 확정 / 승인됨 / 견적 실행가 추정)가 화면에 구분되어 보이고, 숫자를 누르면 그 구분별 금액과 근거 줄로 내려간다. 구분은 PL-02 계산이 고른 값에서 그대로 나온다(2026-12-05 /office-hours, 사용자 카드 「B」).
- PL-07 (`REQUIREMENTS.md:28`): 손익을 위해 새로 쓰는 코드는 「PLANT8」이나 특정 조직 이름을 직접 쓰지 않고, 이를 확인하는 검사(테스트)가 있다. 권한은 이름이 아니라 권한 키로 판단한다(2026-12-05 /plan-ceo-review, 사용자 카드 「기준으로 넣음」).
- 범위 고정(`ROADMAP.md`·Phase 12 RESEARCH): PLANT8 미도입 · 공개 데모 없음 · 한국·원화 전용 · 팀 손익·목표·인센티브·해외·외화는 이번 마일스톤 밖(`docs/designs/erp-v2.0-roadmap-ceo-review-261205.md:131`).
- 위험(`ROADMAP.md` Phase 13): 돈·결재·권한 — `risk:` 태그(Opus 실행자 + 독립 검토). 스냅샷에 칸이 필요하면 마이그레이션은 별도 PR(사용자 머지). Post-build는 `/review` + `/cso` + 화면 게이트.

### Claude's Discretion
- 비용 우선순위의 세부 해석(분할 지급·카드 사용·줄 종류별), 스냅샷 표 모양, 「근거 권한」 키 선택(`ROADMAP.md` 「계획 전 조사」가 계획 몫으로 넘김), 스냅샷 뒤 추가분 처리, PL-07 검사 경로 범위. 다만 §열린 결정의 항목은 사용자 확인 뒤 잠근다.

### Deferred Ideas (OUT OF SCOPE)
- 팀 손익·목표·인센티브(옛 v1.0 Phase 10), 손익 Excel 내보내기(PNL-08), 연도 귀속 대시보드·연간 숫자(옛 D-905), 실비(수주 실패·팀 관리비) 반영 — v2.0 요구사항에 없다(`docs/designs/erp-v2.0-roadmap-ceo-review-261205.md:131`).
- PLANT8 글자·기본 자료 분리는 Phase 16, 이름에 묶인 시드 풀기는 Phase 14 TRY-08.
</user_constraints>

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|------------------|
| PL-01 | 네 숫자 + 계산 불가(이유)·건수 | §비용 우선순위 규칙(계산 불가 사유 3종), §계산식 정의, §Code Examples 1 |
| PL-02 | 줄마다 가장 굳은 값 하나, 목록=상세 한 식 | §비용 우선순위 규칙(순수 함수), §목록·상세 한 식 배치, 「목록 합계 = 상세 합계」 시험 설계 |
| PL-03 | `/pnl` 목록 + 권한 두 층 | §권한 설계(키 재사용 권고), §보안 도메인(IDOR·행 범위) |
| PL-04 | 승인 순간 스냅샷 | §정산 스냅샷 설계(훅 자리·표·되돌리기·추가분) |
| PL-05 | 매출 기준·공급가액 | §계산식 정의(`profitBasisFor` 재사용), 공급가액 열 표 |
| PL-06 | 굳기 구분·구분별 금액 | §비용 우선순위 규칙(문서 단위 굳기), §기존 화면 재사용 |
| PL-07 | 이름 금지 검사 | §PL-07 검사 경로 범위 |
</phase_requirements>

## Summary

손익 재료 넷은 전부 코드에 있고, 새로 만들 것은 (1) 비용 우선순위를 한 곳에서 계산하는 순수 함수, (2) 그 함수를 배치 읽기로 먹이는 로더(목록·상세·인쇄·스냅샷이 공유), (3) 정산 최종 승인 훅 안에서 값을 굳히는 스냅샷 한 장, (4) `/pnl` 목록과 근거 내려가기 화면, (5) 이름 금지 검사다. 가장 중요한 사실은 두 가지다. 첫째, 증빙 금액 문제는 이미 06.5 D-6520이 풀어 두었다 — 지출결의의 금액은 공급가액 하나이고 증빙 확인 때 그 값을 맞추며 증빙 기록의 금액은 문서 금액을 바꾸지 않는다. 그래서 「증빙액」은 증빙 기록의 합이 아니라 「살아 있는 증빙이 붙은 문서의 공급가액」이다. 이 규칙의 순수 함수 `expenseCostBasis`가 이미 있는데 시험만 부르고 운영 코드는 부르지 않는다. 둘째, 스냅샷 칸은 없다(`settlement_approvals`는 id·프로젝트·기안자·시각뿐). 새 표 하나가 필요하고 이는 마이그레이션이라 별도 PR을 사용자가 머지한다.

정산 최종 승인 훅 `onSettlementFinalApprovalInTx`는 승인 트랜잭션 안에서 프로젝트 행을 잠근 뒤 `정산 → 완료`를 부른다. 스냅샷은 같은 훅에서 상태 전이 뒤에 쓰는 것이 자연스럽다(던지면 승인 전체가 롤백 — 이미 훅의 약속). 두 함정이 있다: 훅은 트랜잭션 안이라 새 계산은 tx로만 읽어야 하고, 훅 실행자는 대표이므로 스냅샷은 실행자의 보는 범위와 무관한 전체 값이어야 한다. 또 `완료 되돌리기(reopen)`가 있어 승인된 정산이 다시 초안으로 돌아가고 같은 문서가 round + 1로 재승인되므로, 스냅샷 키는 (정산 문서, round)여야 한다.

**Primary recommendation:** `domain/pnl/`에 순수 함수 `computeProjectPnl`을 두고(문서 단위 굳기: 증빙 확정 > 승인됨 > 추정, 줄에 근거 문서가 하나라도 있으면 그 문서들의 합이 줄 실행가를 대체), 로더 하나가 목록·상세·정산서·스냅샷에 같은 숫자를 준다. 스냅샷은 새 표 `project_pnl_snapshots`(append-only, (정산 문서, round) 유일)를 별도 마이그레이션 PR로 먼저 올리고, 승인 훅에서 viewer와 무관하게 계산해 같은 tx에 쓴다. 근거 권한은 새 키를 만들지 않고 이미 등록된 정보 항목 `pnl.amount`(기본 전원 숨김)를 「근거 줄」 열쇠로 재정의한다.

## Architectural Responsibility Map

| Capability | Primary Tier | Secondary Tier | Rationale |
|------------|-------------|----------------|-----------|
| 비용 우선순위 계산(굳기 선택·합산) | `domain/pnl` 순수 함수 | — | 목록·상세·정산서·스냅샷이 한 식을 쓰려면 DB·세션을 모르는 순수 함수여야 한다 |
| 계산 재료 읽기(줄·계보·문서·증빙 유무·승인 상태·발행 합계) | `repositories/` 배치 읽기 | `domain/pnl` 로더 | 행 범위·정보 항목 판정은 domain이, SQL은 repositories가(4계층 — `docs/ARCHITECTURE.md`) |
| 정산 승인 순간 스냅샷 쓰기 | `domain/settlements` 훅 → `domain/pnl/snapshot` | `repositories/pnl-snapshots` | 최종 승인 훅 짝(`prepareFinalApproval`/`onFinalApprovalInTx`)이 유일한 같은 tx 입구 |
| 손익 보기 · 근거 보기 판정 | `domain/permissions`(`can` · `visible` · 행 범위) | DTO 투영(`registerDto`) | 서버가 못 보는 키를 DTO에서 빼는 것이 이 앱의 방식(키 부재, 빈 값 아님) |
| `/pnl` 목록 · 근거 내려가기 화면 | 서버 컴포넌트(RSC) | 클라이언트 표(필요 시) | 읽기는 RSC에서 직접(서버 액션 입구를 늘리지 않는다 — IDOR 입구 최소화) |
| 정산서 인쇄 손익 칸 | 같은 로더 | `app/print/settlements/[id]` | 승인 뒤에는 스냅샷 값을 그대로 찍어야 한다(`profit-cells.ts`는 값을 다시 세지 않는다) |
| 이름 금지 검사 | 시험(`test/unit`) | — | 파일을 훑어 금지어를 찾는 정적 검사(`fund-bypass-scan.test.ts` 선례) |

## Standard Stack

신규 외부 패키지 없음. 모두 저장소 안의 기존 모듈을 쓴다.

### Core (재사용 — 새로 만들지 않는다)
| 모듈 | 위치 | 용도 | 근거 |
|------|------|------|------|
| `sumKrw` · `diffKrw` | `domain/money/index.ts:253` · `:257` | 원 정수 합·차(공급가액 산술) | `export function sumKrw(values: readonly number[]): number` — 금액 산술의 단일 지점 |
| `expenseCostBasis` | `domain/evidence-reviews/cost-basis.ts:1-14` | 지출결의 한 건의 굳기(증빙 있음 → confirmed) | 파일 머리 주석: 「손익(PNL-02)과 줄 비용이 이 함수 하나를 부른다」 — 그러나 호출처는 시험뿐(§아래 확인) |
| `evidenceSourcesOf` · `hasEvidence` | `domain/evidence/has-evidence.ts:27` · `:10` | 증빙 유무(살아 있는 파일 OR 살아 있는 붙임) — 문서 여럿 배치 | `ownerKind` 인자(`expense` · `corp_card_usage`) |
| `findLineLinks` · `lineChains` | `repositories/quote-line-links.ts:105` · `:51` | 계보 사슬(앞 차수 줄에 붙은 문서를 현재 줄로) | 지출결의·카드 사용을 현재 차수 줄에 모으는 유일한 기존 길 |
| `listNumberedByLines` | `repositories/expenses.ts:323` | 번호 있음 · 삭제 안 됨 · 종결 안 됨 지출결의 | 비용 문서의 기본 거름 조건 |
| `findExpenseApprovalStatuses` | `repositories/expenses.ts:109` | 문서 여럿의 결재 인스턴스 상태 | 승인액 판정(`status = 'approved'`) |
| `profitBasisFor` · `ISSUED_BASIS_STATUSES` | `domain/projects/list-view.ts:74-76` · `:12` | 매출 기준 판정(PL-05 그대로) | 원문 §아래 |
| `projectRowScope` · `rowScopeCondition` | `domain/projects/visibility.ts` · `repositories/row-scope.ts` | 프로젝트 보는 범위 | `/pnl` 목록과 근거 내려가기의 행 필터 |
| `projectMany` · `registerDto` | `domain/permissions/project.ts:46` · `dto-registry.ts` | DTO 투영·누수 검사 자동 등록 | 새 DTO는 등록만 하면 `leak-scan.test.ts`가 계급별 케이스를 만든다 |
| `StatusTag` · `ListScreen` · `ListEmpty` · `Pagination` · `StaticTable`/`Table` · `KvList` | `ui/…` | 목록·배지·표 | §기존 화면 재사용 |
| `formatKrw` · `formatPercent` | `lib/format-number.ts` | 금액·비율 표시(비율은 소수 1자리 **버림**) | `/** 비율 — 소수 1자리 버림 + %, null이면 —. */` |

### Alternatives Considered
| 대신 | 쓸 수 있는 것 | 트레이드오프 |
|------|----------------|--------------|
| 비용 식을 SQL 한 식(`effectiveCost`)으로 | 순수 TS 함수 + 배치 읽기 | 옛 결정 「effectiveCost SQL 식 하나」(`.planning/STATE.md` Eng 리뷰 OV-4)가 있으나, 지금은 계보 사슬이 TS(`lineChains`)에 있어 SQL 한 식으로 옮기려면 재귀 CTE가 필요하다. 한 식 = 한 **함수**로 읽고 SQL 한 식은 요구하지 않는 쪽을 권고(§열린 결정 12 아래 설명) |
| 스냅샷을 행동 로그에 | 새 표 | 행동 로그는 끌 수 있는 종류가 있고 목록 합계에 못 쓴다 — 비권고 |
| 근거 권한 새 키 | 기존 `pnl.amount` 재정의 | 새 정보 항목은 시드 시험의 계급별 목록(`test/integration/seed-permissions.test.ts:390-402`)을 같이 바꿔야 한다 |

**Installation:** 없음. `node_modules`가 이 환경에 없으므로(§환경) 실행 세션이 `pnpm install`을 먼저 한다.

## Package Legitimacy Audit

이 페이즈는 외부 패키지를 설치하지 않는다(위 표는 전부 저장소 내부 모듈). 감사 대상 0건 — SLOP 0, SUS 0.

## Architecture Patterns

### 현재 상태 한 장 (확인한 것)

| 항목 | 지금 | 근거 |
|------|------|------|
| 상세 수익 | 기준 − Σ줄 실행가 | `domain/projects/profit-summary.ts:3-4`, SQL 식 `repositories/projects.ts:85-` `rowMoneyExpressions` (`const profit = sql\`(${basis} - ${execution})\``) |
| 수익 로더 | `loadProjectProfit` — 목록과 같은 행 식을 한 프로젝트에 적용 | `domain/projects/index.ts:549` |
| 호출처 셋 | 프로젝트 상세(`app/(app)/projects/[id]/page.tsx:172`), 정산서 인쇄(`app/print/settlements/[id]/page.tsx:46`), `/projects` 목록 열(`PROFIT_INFO_ITEMS`) | `domain/projects/index.ts:228` `const PROFIT_INFO_ITEMS = ["quote.amount", "revenue.issued_amount"] as const;` |
| `/pnl` | 리저브 대장 링크 + 빈 목록 문구만 | `app/(app)/pnl/page.tsx:31` 부근 |
| 스냅샷 칸 | **없음** — `settlement_approvals` = id · project_id(UNIQUE) · drafter_id · created_at · updated_at | `db/schema/settlement-approvals.ts` 전체 |
| 스냅샷 관련 컬럼 전체 grep | `db/schema/`에서 `snapshot`·`스냅샷` 단어는 세율 스냅숏(expenses)·주석뿐, 손익 칸 없음 | grep 결과 0건(`snapshot|스냅샷` 패턴, 1차) — 상세는 `expenses.ts` 머리 주석 |

### 시스템 구성도 (데이터 흐름)

```
[읽기 입구 — 전부 RSC]
 /pnl (목록)  ─┐
 /projects/[id] 손익 절 ─┼─▶ loadProjectPnl(viewer, id[]) ─▶ ① 보임 판정: can(pnl,view) ∧ 프로젝트 행 범위 ∧ (금액 항목)
 정산서 인쇄  ─┘                                          ② 고정됐나? 프로젝트=완료 ∧ 정산 인스턴스=approved
                                                              ∧ 스냅샷(round = currentRound) 있음 ─▶ 스냅샷 값 그대로
                                                          ③ 아니면 라이브 계산:
                                                              repositories 배치 읽기(전 프로젝트 줄·계보·지출결의·카드 사용·
                                                              결재 상태·증빙 유무·발행 합계)
                                                              ─▶ computeProjectPnl(순수) ─▶ 숫자 + 줄별 트레이스
                                                          ④ DTO 투영: 결과 숫자는 pnl 보기, 근거 줄은 pnl.amount + 줄별 항목

[쓰기 입구 — 한 곳]
 대표 최종 승인 ─▶ approveDocument(tx) ─▶ 단계 기록 ─▶ onSettlementFinalApprovalInTx(tx)
                      domain/approvals/index.ts:778         ├ 프로젝트 행 잠금(lockProjectForWrite)
                                                            ├ 결재 중 지출결의 0건 확인 · 완료 전 점검
                                                            ├ changeProjectStatus(정산→완료)
                                                            └ [신규] takePnlSnapshot(tx): viewer 무관 전체 계산 ─▶ INSERT(append-only)
                                                               (던지면 승인 전체 롤백 — 기존 훅 약속)
 완료 되돌리기 ─▶ reopenCompletedProject(tx) ─▶ 인스턴스 approved→draft + 프로젝트 완료→정산
                      (스냅샷 행은 지우지 않는다 — round가 낡아 「고정 아님」으로 읽힌다)
```

### 권장 구조 `[PROPOSED]`
```
domain/pnl/
├── cost.ts        # 순수: computeProjectPnl(input) → { numbers, byTier, lines[], uncomputable[] }  (DB·세션 import 금지)
├── load.ts        # 배치 읽기 + cost.ts 호출 + 고정/라이브 분기. tx 인자 받음(훅 안에서도 부름)
├── snapshot.ts    # takePnlSnapshot(viewerless, tx) · readSnapshot
├── access.ts      # 손익 보기 / 근거 보기 판정 한 곳 (can + visible + 행 범위)
├── dto.ts         # PnlSummaryDto · PnlEvidenceRowDto 명세 + registerDto
repositories/pnl-reads.ts        # 줄·계보·문서·증빙·결재 상태·발행 합계 배치(viewer 인자 필수 — 계약)
repositories/pnl-snapshots.ts    # insert/find (update 길 없음)
app/(app)/pnl/                   # page.tsx(목록) · [projectId]/… (근거 내려가기) — 모양은 UI-SPEC 몫
db/schema/project-pnl-snapshots.ts + db/migrations/0053_*.sql   # 별도 PR(사용자 머지)
test/unit/pnl/ · test/integration/pnl-*.test.ts
```

### 비용 우선순위 규칙 — 코드로 쓸 수 있게

**읽은 사실(이 규칙의 재료)**

1. 줄과 문서의 연결 키는 `expenses.quote_line_id`와 `corp_card_usages.quote_line_id`다. 문서는 줄이 아니라 줄의 **계보**에 붙는다 — 새 차수는 줄을 복사(`copied_from_line_id`)하고 앞 차수 줄에 붙은 문서는 그대로 앞 줄을 가리키므로, 현재 차수 줄의 사슬(`lineChains`)로 모아야 한다. [VERIFIED: `repositories/quote-line-links.ts:45-86`] 「새 차수에서 빠진 줄 · 보관된 현재 줄」은 `currentLineId: null`이 된다(`:45` `export type LineChain = { currentLineId: string | null; chainLineIds: string[] };`).
2. 지출결의 한 줄에 여러 건이 달린다(분할 지급). 번호 있음 · 삭제 안 됨 · 종결 안 됨 조건이 기존 읽기의 정의다. [VERIFIED: `repositories/expenses.ts:323-349`] `.where(and(inArray(expenses.quoteLineId, lineIds), isNotNull(expenses.number), isNull(expenses.deletedAt), isNull(expenses.closedAt)))`
3. 제출 때 줄의 남은 실행가를 넘을 수 없다 → 한 줄의 문서 공급가 합 ≤ 줄 실행가(제출 시점). [VERIFIED: `domain/expenses/index.ts:1282-1283`] `if (cap.exceeds) throw new ExpenseFieldError("supplyAmount", \`남은 실행가 …\`)`
4. 제출된 지출결의는 공급가액이 0보다 크다(원 정수, 부가세 제외). [VERIFIED: `db/schema/expenses.ts:94`] `check("expenses_submitted_amount_check", sql\`${table.number} IS NULL OR (${table.supplyAmountKrw} IS NOT NULL AND ${table.supplyAmountKrw} > 0)\`)`
5. 결재 상태는 결재 인스턴스에 있다. [VERIFIED: `db/schema/approvals.ts:34`] `sql\`${table.status} IN ('draft','submitted','in_review','approved','rejected','withdrawn')\``. 지출결의는 `document_kind = "expense"`이고 상태 읽기는 `findExpenseApprovalStatuses`(`repositories/expenses.ts:109`).
6. 증빙 금액: 06.5 D-6520 — 「증빙 금액 칸을 없애고 금액은 공급가액(`supply_amount_krw`) 하나로 쓴다. 증빙 확인은 경영관리가 파일을 열어 「공급가액과 같음」으로 확정하고, 영수증이 다르면 지급 전에만 공급가액을 고친다」. [CITED: `.planning/milestones/v1.0-phases/06.5-payment-followup/06.5-CONTEXT.md:65`] 증빙 기록(`evidence_records`)의 금액은 문서 금액을 바꾸지 않고 잠그기만 한다. [VERIFIED: `domain/evidence-records/amount.ts:15-16` 머리 주석 「기록 금액은 문서 공급가액 · 지급액 · version · 결재 · 확인 기록을 바꾸지 않는다(D-6520)」]
7. 증빙 「있음」의 정의는 하나다: 살아 있는 05 파일 OR 살아 있는 증빙 붙임. [VERIFIED: `domain/evidence/has-evidence.ts:9-10`] 붙임 소유자 종류: `db/schema/evidence-records.ts:115` `${table.ownerKind} IN ('expense','purchase_request','corp_card_usage')`, 한 증빙은 한 번에 한 문서에만(`:121` `evidence_record_links_live_uniq`).
8. 카드 사용은 결재가 없고 줄에 직접 붙는다(`link_kind IN ('quote_line','team_cost')`, `db/schema/corp-card-usages.ts:60`). 공급가·부가세·합계 열이 따로 저장돼 있다(`supply_krw` · `vat_krw`, `:24-25`) — 역산 불필요. 구매 요청은 `requested`일 때 예상액뿐이고 구매 완료 시 카드 사용이 된다(`db/schema/purchase-requests.ts:48` `IN ('requested','purchased','cancelled')`).
9. 줄 종류: `db/schema/quote-lines.ts:69` `${table.lineKind} IN ('quote','out_of_quote','adjustment','commission')`. 조정 줄은 지급 완료 규칙이 만든 「기타소득세 대납」 줄이 있고 원 지출결의를 `source_expense_id`로 가리킨다(`quote-lines.ts` 06.5 D-6502 주석) — 회사 대납 세금은 **이미 조정 줄의 실행가**로 비용에 들어 있다. 취소 줄은 견적가만 0이고 실행가는 그대로다(`domain/quotes/lines.ts:713` `const quoteAmountKrw = input.lineStatus === "cancelled" ? 0 : …`).
10. 옛 시스템의 같은 규칙: 건(지출결의 · 구매 요청)마다 「영수증(증빙) 합 → 없으면 건 금액」, 줄 실행가 = 건 합 → 건이 없으면 견적 줄 실행가, 줄 상태 = 건 없음 `quote` / 증빙 없는 건 하나라도 있음 `expense` / 전부 증빙 `receipt`. [VERIFIED: `/home/user/erp_plant8_260907/db/schema/090_views.sql:416-456`(뷰 `quote_item_costs`), 규칙 서술 `docs/06_업무/08_손익-합계.md:62-72, 89-108`]

**제안 규칙 `[PROPOSED]`** (순수 함수의 입력은 아래 「입력 모양」, 출력은 숫자 + 줄별 트레이스)

```
프로젝트 P의 현재 차수 R = 최신 seq (findLatestQuoteRevision). 줄 L = R의 줄(archived_at IS NULL).

줄 ℓ 의 연결 문서 = ℓ 의 계보 사슬에 붙은 것:
  지출결의 e   조건: number IS NOT NULL ∧ deleted_at IS NULL ∧ closed_at IS NULL ∧ 결재 인스턴스 status = 'approved'
               금액 a(e) = supply_amount_krw (원 정수 · 부가세 제외)
  카드 사용 c  조건: archived_at IS NULL (link_kind = 'quote_line')   금액 a(c) = supply_krw

문서 굳기 tier(d):
  hasEvidence(d) → "증빙 확정"
  아니면 지출결의 → "승인됨", 카드 사용 → "승인됨"(결재가 없어 등록 자체가 확정된 결제 — 열린 결정 5)

줄 비용 cost(ℓ):
  문서가 1건 이상 → Σ a(d)  (문서 단위 굳기 — 한 줄에 증빙 확정분과 승인분이 섞일 수 있다)
  문서가 0건     → 줄 execution_amount_krw, 굳기 "추정"

프로젝트:
  견적          = Σ quote_amount_krw (취소 줄은 이미 0)
  예상 비용     = Σ cost(ℓ)
  확정 비용     = Σ a(d) where tier = "증빙 확정"
  구분별 금액   = tier별 Σ  (증빙 확정 + 승인됨 + 추정 = 예상 비용  ← 항등식, 시험으로 고정)
  매출 기준     = profitBasisFor(status, 발행 줄 수) → "issued": Σ 발행 줄 공급가, "quote": 견적
  수익금액      = 매출 기준 − 예상 비용
  수익률        = 수익금액 ÷ 매출 기준 (기준 ≤ 0 → 계산 불가 · 「견적 없음」/「발행액 없음」 — 지금 `summarizeProjectProfit`와 같은 이유 문구)
```

**계산 불가(PL-01) 사유 — 지금 모델에서 실제로 생기는 것만** `[PROPOSED]`
| 코드 | 언제 | 합계에서 |
|------|------|-----------|
| `NO_BASIS` | 매출 기준 ≤ 0 | 수익률만 계산 불가(비용 숫자는 나온다) — 지금 `summarizeProjectProfit`의 동작 유지 |
| `ORPHAN_DOC` | 승인된 지출결의·카드 사용이 현재 차수에 닿지 않는 줄(`currentLineId === null`)에 붙음 | 합계 제외 + 건수·금액을 따로(열린 결정 8) |
| `NO_CURRENT_REVISION` | 견적 차수 자체가 없음 | 프로젝트 행 전체 계산 불가 |
옛 v1.0이 적은 「환율 없음」은 지금 모델에서 만들어지지 않는다: `quote_lines.execution_fx_rate`·`expenses.supply_fx_rate`는 NOT NULL 기본 1.0000이고 원화 환산액 열이 NOT NULL이다(`db/schema/money-columns.ts`의 `buildAmountKrw` `.notNull()`) — 외화는 이번 마일스톤 밖이다. 방어용으로 `MISSING_AMOUNT`(승인된 문서의 공급가가 null)를 순수 함수가 받아 줄 단위 계산 불가로 돌리면 PL-01 문구와 모양이 맞는다.

**입력 모양** `[PROPOSED]`: `{ project:{status, issuedCount, issuedSumKrw}, lines:[{id, kind, status, quoteAmountKrw, executionAmountKrw, currentLineId}], docs:[{id, kind:'expense'|'card', lineChainRoot, amountKrw|null, approved:boolean, hasEvidence:boolean, sourceExpenseId?}] }` — 순수 함수라 단위 시험이 DB 없이 돈다(`test/unit/domain/evidence-cost-basis.test.ts` 선례).

### 목록·상세 한 식 배치
- 「한 계산식」은 **한 함수**(`computeProjectPnl`)로 읽는다. `/pnl` 목록은 페이지당 프로젝트 id 묶음을 배치 읽어 이 함수를 프로젝트마다 호출하고, 상세는 같은 로더를 id 하나로 부른다. 「목록 합계 = 상세 합계」 시험은 같은 로더가 아니라 **두 입구**(목록 로더 · 상세 로더)가 같은 숫자를 주는지 고정한다.
- 기존 `/projects` 목록의 수익 열은 SQL(`repositories/projects.ts:85` `rowMoneyExpressions`)이고 정렬 키(`profitKrw`·`profitRate`)·합계 구간(`ProjectAggregateBucket`)까지 SQL에 걸려 있다. Phase 13이 상세의 수익 정의를 바꾸면 **상세 ≠ `/projects` 목록 열**이 된다(지금은 일부러 같다 — 주석 「정정의는 목록과 하나다」). 이 처리는 사용자 결정(열린 결정 12). ROADMAP의 PL-02 범위는 `/pnl`과 상세다.
- 영향 받는 기존 시험(계획이 같이 고친다): `test/integration/print-settlement.test.ts:75-81`(`profit.basisKrw - doc.executionTotalKrw === profit.profitKrw` 단언 — 새 식에서 깨진다), `test/unit/domain/project-profit-summary.test.ts`, `test/integration/projects-list.test.ts` 계약 7(목록 SQL을 그대로 두면 유지).

## 정산 스냅샷 설계

### 읽은 사실 — `domain/settlements` 내부
| 질문 | 답 | 근거 |
|------|----|------|
| 문서 | 프로젝트마다 하나(`project_id` UNIQUE), 문서 id = 프로젝트 id, 상태 열 없음(결재 인스턴스가 상태) | `db/schema/settlement-approvals.ts` 머리 주석·`.unique()`; `domain/settlements/index.ts:79-85` |
| 상태 | 결재 인스턴스: `draft · submitted · in_review · approved · rejected · withdrawn`; 정산 화면 낱말 `STATUS_WORDS` | `db/schema/approvals.ts:34`, `domain/settlements/index.ts:177-` |
| 제출 | `submitSettlement` — 트랜잭션 안에서 문서 행 `INSERT ON CONFLICT DO NOTHING` + 인스턴스 제출, 반려·회수·초안이면 `resubmitDocument`로 같은 문서 다음 차수 | `domain/settlements/index.ts:396-` |
| 승인이 끝나는 곳 | `approveDocument` → `runTransition` → `write()` 안에서 `status === "approved" && finalHook`이면 `finalHook.inTx(...)` — 「단계 기록 뒤 · 행동 로그 전」, 같은 tx, 던지면 전부 롤백 | `domain/approvals/index.ts:776-779` |
| 훅 | 정산의 `onFinalApprovalInTx = onSettlementFinalApprovalInTx`(`:553`, 등록 `:653`) — ⓐ 마지막 단계 기록이 viewer의 승인인지 확인 ⓑ `lockProjectForWrite` ⓒ 정산이면 결재 중 지출결의 0건 + 완료 전 점검 ⓓ `changeProjectStatus(정산→완료, trigger: "approval")` | `domain/settlements/index.ts:553-581` |
| 훅 안 읽기 규칙 | 훅 짝의 읽기 쪽 `prepareFinalApproval`은 트랜잭션 전(풀 읽기 가능), `onFinalApprovalInTx`는 tx 리포지토리만 | `domain/approvals/kinds.ts:111-114` 주석, 06-03 tx 규약 |
| 완료로 가는 길 | 이 훅 하나 — `{ from: "settling", to: "completed", menu: "projects.complete", via: "approval" }` | `domain/projects/status-transitions.ts:21` |
| 되돌리기 | `completed → settling`은 `reopenCompletedProject`뿐(`via: "reopen"`, `projects.reopen` 쓰기 + 사유). 인스턴스는 approved → draft, 담당 PM이 같은 문서를 `resubmitDocument`로 다시 올리면 round + 1로 결재선을 다시 탄다 | `domain/projects/status-transitions.ts:23`, `domain/settlements/reopen.ts:58-`, `domain/settlements/index.ts:645-648` |
| 승인 직전 막힘 | 결재 중 지출결의가 남으면 최종 승인 거부(`expensesInReview`) — 스냅샷 시점에 `in_review` 지출결의는 0건 | `domain/settlements/index.ts:95`, `:553-` |
| 승인 뒤에도 바뀔 수 있는 것 | 증빙 붙이기·무효 처리(`expenses.evidence_attach`·`expenses.evidence_void`, 완료 프로젝트만으로는 잠그지 않음 — 사용자 결정 2026-10-05), 카드 사용 대리 등록(`completedOutOfQuote`), 증빙 무효 | `domain/permissions/menus.ts:53`, `domain/evidence-records/amount.ts:17`, `domain/corp-card-usages/index.ts:431-432` |
| 승인 뒤 막히는 것 | 완료 프로젝트에 견적 줄·새 지출결의 제출·매출 줄 삭제/복원 | `domain/expenses/index.ts:690`, `domain/corp-card-usages/link-targets.ts:131`, `domain/revenue/archive.ts:72` |

### 권고 설계 `[PROPOSED]`

**마이그레이션이 필요하다.** `settlement_approvals`에는 값을 담을 칸이 없다. 새 표 한 장(기존 표 `ALTER` 없음 → 잠금·`NOT VALID` 부담 없음, 0050 선례 「새 표는 비어 있어 CHECK · FK에 검증 미룸이 필요 없다」):

```
project_pnl_snapshots
  id uuid PK default gen_random_uuid()
  project_id uuid NOT NULL → projects
  settlement_approval_id uuid NOT NULL → settlement_approvals
  round integer NOT NULL                       -- 승인 순간의 approval_instances.current_round
  basis_kind text NOT NULL CHECK IN ('quote','issued')
  basis_krw, quote_krw, expected_cost_krw, confirmed_cost_krw,
  cost_proven_krw, cost_approved_krw, cost_estimated_krw, profit_krw        bigint NOT NULL
  profit_rate_pct numeric NULL                 -- 기준 ≤ 0이면 NULL(계산 불가)
  uncomputable_count integer NOT NULL, uncomputable_krw bigint NOT NULL
  lines jsonb NOT NULL                         -- 줄별 트레이스(줄 id·라벨·굳기별 금액·문서 id) — 승인 뒤 근거 내려가기의 원천
  formula_version integer NOT NULL             -- 식이 바뀐 뒤에도 옛 값을 구분
  taken_at timestamp NOT NULL default now(), taken_by text NOT NULL → users
  UNIQUE (settlement_approval_id, round)
```
- 열 이름·구분 이름은 제안이다. 금액 열은 `bigint`(`.claude/rules/db.md` 「금액 칸은 bigint」). 원 정수만 담는다.
- **쓰기**: `onSettlementFinalApprovalInTx`에서 `changeProjectStatus` 성공 **뒤** 같은 tx로 `takePnlSnapshot`. 계산은 viewer의 보는 범위를 쓰지 않는 전체 읽기여야 한다(실행자는 대표 — 범위가 좁은 viewer가 승인해도 스냅샷이 같은 값). 훅 안이라 tx 인자를 받는 읽기만 쓴다. 던지면 승인 전체가 롤백된다(기존 약속 — fail-closed). 승인 훅이 풀 읽기를 하지 않도록 필요한 **viewer 무관 설정**은 `prepareFinalApproval`(PreparedFinal)에 실어 온다.
- **읽기(고정 판정)**: 「고정됐다」 = 프로젝트 상태 `completed` ∧ 정산 인스턴스 `approved` ∧ 스냅샷의 `round = instance.current_round`. 이 셋이 안 맞으면(완료 되돌리기 뒤·스냅샷 도입 전에 완료된 프로젝트) **라이브 계산 + 「고정 전」 표시**. 스냅샷 행은 지우지 않는다(append-only — 이력). 되돌린 뒤 재승인은 round + 1 행을 더한다. 스냅샷을 고치는 UPDATE 길을 만들지 않는다(필요하면 `action_log_immutable` 트리거 선례, `db/migrations/0052_phase72_action_log_immutable.sql`처럼 DB 쪽 불변 트리거를 더할 수 있다 — `[ASSUMED]` 필요성은 `/cso` 판단).
- **승인 뒤 추가분(PL-04 계획 몫)**: 스냅샷 숫자는 안 바뀐다. 옛 시스템도 「재계산하지 않고 차이만 표시」(`.planning/research/ERP260907-CONTEXT.md:95`, `docs/06_업무/13_성과-정산.md:256` 「확정 뒤 계약이 줄면 수익금과 수익률까지 과대로 남는다」). 권고 기본값: 숫자 고정 + 같은 로더가 라이브 값을 한 번 더 계산해 다르면 「승인 이후 변경 있음」 한 줄(차이 금액은 근거 권한자에게만). 이 비교 계산은 선택 사항이라 열린 결정 10에서 사용자가 고른다.
- **행동 로그**: 새 종류 없이 간다는 기본값을 권고 — 스냅샷 행 자체가 `taken_at · taken_by`를 갖고 승인 로그(`document_approve`, 상세 `final: true`)가 이미 남는다. 새 종류가 필요하면 `domain/action-log/record.ts`의 목록 셋(약 `:77`, `:135`, `:199`)과 불변·정리 목록(`prune-scope.ts`)을 같이 건드려야 한다(CEO 검토 `:117` 「행동 로그에 남기는지 Phase 13 계획 때 정한다」).
- **PR 구성**: 마이그레이션은 위험 경로(`db/migrations/`·`db/schema/`)라 사용자가 GitHub에서 직접 머지(`CLAUDE.md` §4 머지). 스키마·마이그레이션 PR을 맨 앞에 떼어 올리고(번호는 main의 마지막 0052 다음 0053 이후 — `db/migrations/meta/_journal.json` 끝 항목 `0052_phase72_action_log_immutable`), 코드 PR은 그 머지 뒤. 한 웨이브에 스키마 바꾸는 플랜은 하나(`.claude/rules/db.md`). 훅(`domain/settlements/index.ts`)은 위험 경로가 아니라 코드 PR에 둘 수 있지만, `domain/permissions/`를 건드리면 위험 경로이므로 권한 키 재사용 안(아래)은 그 경로를 안 건드린다. 가드: `test/unit/db/migration-journal.test.ts`(journal idx·tag·when 불변식), `pnpm lint:sql`(Squawk, `.squawk.toml` `pg_version = "16.0"`), 불변 가드 선례 `test/integration/schema/action-log-immutable.test.ts`. 되돌림: 더하기만이라 `rollback-floor` 없이 둔다(0050 선례 주석).

## 권한 설계 — 「근거 권한」 `[PROPOSED]`

### 읽은 사실
- 메뉴 `pnl`(「손익」)은 이미 등록돼 있다. [VERIFIED: `domain/permissions/menus.ts:63`] `{ key: "pnl", label: "손익" },` — 시드 기본 허용은 없고(`domain/seed/role-defaults.ts`에 `pnl` 0건) 시스템 관리자만 MENUS 루프로 받는다. 관리자가 권한표에서 계급별로 켠다.
- 정보 항목 `pnl.amount`도 이미 등록돼 있고 호출처가 없다. [VERIFIED: `domain/permissions/info-items.ts:16`] `{ key: "pnl.amount", label: "손익 숫자", staffDefault: false },` — 시드 시험은 시드 계급 넷 모두에서 `pnl.amount`가 hidden이라고 못박는다(`test/integration/seed-permissions.test.ts:390-402`). 운영 코드에서 `pnl.amount`를 읽는 곳은 없다(grep 결과 시험·레지스트리뿐).
- 지금 상세 손익 절의 문턱은 `canSeeAmount ∧ can(viewer, "pnl", "view")`(`app/(app)/projects/[id]/page.tsx:172`)이고 로더는 `quote.amount ∧ revenue.issued_amount`를 요구한다(`domain/projects/index.ts:228`, `loadProjectProfit` 안 for 루프).
- 선례: 리저브 대장은 `pnl` 보기 ∧ 정보 항목 `reserve.amount`(메뉴 + 정보 항목 둘). [VERIFIED: `app/(app)/pnl/page.tsx` — `const [canViewPnl, reserveShown] = await Promise.all([can(viewer, "pnl", "view"), visible(viewer, "reserve.amount")])`]
- 근거 줄 자체에는 이미 각자의 정보 항목이 있다: 견적 줄 `quote.amount`, 지출결의 `expense.amount`, 카드 사용 `card_usage.amount`, 증빙 `evidence.amount`(`domain/permissions/info-items.ts:73-80` — 모두 `staffDefault: true`). 그리고 줄마다 문서 보임 규칙이 따로 있다: 지출결의 `canSeeExpense`(`domain/expenses/access.ts`), 증빙은 공개 범위(`evidenceScopeFor`, `domain/permissions/scope-for.ts:211` — 보기 ∧ 등록 쓰기면 전체, 아니면 공개된 것만).
- **보는 범위(행 범위)**: `rowScopeFor(viewer, "project", …)`은 계급 `view_scope`(company/org_unit/team/own)로 `all`/`limited`/`none`을 주고, 자금 키(`projects.revenue` 등) 보유자는 보기 범위가 전사로 넓어진다. [VERIFIED: `domain/permissions/scope-for.ts:72`] `export const ROW_SCOPE_ENTITY_MENUS = { project: "projects", expense: "expenses" } as const;` — `/pnl` 목록의 행 필터는 `projectRowScope(viewer)`(기본 purpose `"view"`)를 쓰면 `/projects` 목록과 같은 범위가 된다.

### 권고
| 층 | 열쇠 | 의미 |
|----|------|------|
| 손익 보기 (목록·결과 숫자) | 메뉴 `pnl` 보기 ∧ 프로젝트 행 범위 ∧ 지금 상세와 같은 금액 항목 | `/pnl`을 못 열면 목록이 없다(404/빈 화면 규칙은 reserves 선례 `app/(app)/pnl/reserves/layout.tsx`) |
| 근거 보기 (줄 내려가기) | 위 + 정보 항목 `pnl.amount` + 줄 종류별 기존 항목·문서 보임 | `pnl.amount`는 기본 전원 숨김 → 새 계정은 결과 숫자만 보고, 관리자가 정보 노출표에서 켠 계급만 내려간다 |

- **새 키를 만들지 않는다.** 새 정보 항목을 더하면 계급별 목록을 못박은 시드 시험(`seed-permissions.test.ts:390-402`)과 grant-ceiling 시험을 같이 고쳐야 하고, 새 메뉴 키는 시드 루프·권한표 격자·`admin-menu-registry` 시험에 번진다. `pnl.amount`는 코드에 호출처가 없어 의미를 지금 정해도 소급 영향이 없다. 단 라벨 「손익 숫자」가 「근거 줄」과 어긋나므로 라벨 변경(`info-items.ts`는 `domain/permissions/` 아래 — **위험 경로**: `domain/permissions/`는 CLAUDE.md §4 위험 경로 목록에 `domain/permissions/`가 있다) → 별도 PR·사용자 머지가 된다. 라벨을 안 바꾸고 화면 문구로만 구분할 수도 있다(열린 결정 1).
- 위험 경로 판정: `CLAUDE.md` §4 머지의 위험 경로 목록 `domain/auth/`·`domain/permissions/`·`db/migrations/`·`db/schema/`·`.claude/`·`.github/workflows/` 등. 이번 페이즈에서 이 경로를 건드릴 가능성: `db/schema`+`db/migrations`(스냅샷 표 — 확실), `domain/permissions/info-items.ts`(라벨 변경 시). 나머지(`domain/pnl`·`domain/settlements`·`app/`·`repositories/`)는 일반 경로.
- 권한은 이름이 아니라 키로: 판정은 `can`·`visible`·`rowScopeFor`만 쓰고 계급 id(`role-…`)나 부서 이름을 코드에 적지 않는다(PL-07). 옛 v1.0이 정한 「본부 책임자는 자기 본부 숫자만, 근거는 경영관리·대표만」(`09-CONTEXT.md` D-909)은 계급 이름이 아니라 위 두 층의 설정 결과로 나타난다.

## Don't Hand-Roll

| 문제 | 만들지 말 것 | 쓸 것 | 이유 |
|------|--------------|-------|------|
| 원 정수 합·차 | `reduce` 직접 | `sumKrw`·`diffKrw` | 금액 산술은 `domain/money` 한 곳(`money-boundary` 린트는 `Money` 타입만 막지만 선례가 이 두 함수) |
| 매출 기준 판정 | 새 분기 | `profitBasisFor`·`ISSUED_BASIS_STATUSES` | PL-05가 「지금 기준 하나를 그대로」라 정했다 |
| 증빙 있음 판정 | 파일·붙임 개수를 직접 셈 | `evidenceSourcesOf`/`hasEvidence` | `has-evidence.ts` 머리 주석: 증빙 유무는 이 함수 하나(C5) |
| 계보로 문서를 현재 줄에 모으기 | `quote_line_id = 현재 줄 id` 직접 일치 | `listLineageLinesByProjects` + `lineChains` | 앞 차수 줄에 붙은 문서가 사라진다 |
| 행 범위 필터 | 팀·본부 이름 비교 | `projectRowScope` + `rowScopeCondition` | 범위 구멍 봉쇄가 이 번역기 한 곳이다 |
| DTO 키 가리기 | 컴포넌트에서 조건부 렌더 | `registerDto` + `projectMany` | 값이 서버를 떠나지 않아야 한다 |
| 퍼센트 표시 | 직접 반올림 | `formatPercent`(소수 1자리 버림) | 옛 시스템도 버림(「66.7이 아니라 66.6」) |
| 상태 배지 색 | 새 색·새 토큰 | `StatusTag` + `status-map.ts` | `.claude/rules/frontend.md` — 새 색 금지 |

**Key insight:** 이 도메인의 위험은 「계산식을 두 벌 만드는 것」과 「보는 사람마다 숫자가 달라지는 것」이다. 계산은 viewer를 모르는 순수 함수로, 보임은 DTO 투영으로 갈라 놓으면 둘이 섞이지 않는다.

## 기존 화면 재사용 (UI-SPEC 재료 — 설계는 /gsd-ui-phase 몫)

- `app/(app)/pnl/page.tsx`: `ListScreen`(제목 「손익」)+ 리저브 대장 링크 + `ListEmpty` — 본문만 갈아 끼운다. CSS는 `pnl.module.css`(`.ledgerLine`). 서버 컴포넌트가 `requireSession()`을 직접 부른다(레이아웃에 기대지 않음 — `WR-07` 주석).
- 목록 틀 선례: 리저브 대장 `app/(app)/pnl/reserves/page.tsx` + `reserves-table.tsx`(`Table` + `Pagination`, 50건 번호 페이지 D-91 `domain/projects/list-view.ts` `resolveListPage`·`LIST_PAGE_SIZE`). 읽기 전용 표는 `ui/table/StaticTable.tsx`.
- 열 폭 단계(`listColumnStep` — 13자 이상 금액이 있으면 좁은 열 집합)는 금액 열이 많은 `/pnl`에도 필요하다(`domain/projects/list-view.ts` `listColumnStep`).
- 상세 손익 절 렌더: `app/(app)/projects/[id]/quote-table.tsx:3828-3860`(`profit.kind === "ok"` 수익금·수익률 한 줄 / `unavailable`이면 `계산 불가 · {이유}` 버튼+보조 줄). 정산서 칸: `app/print/settlements/[id]/profit-cells.ts`(값을 다시 세지 않고 `ProjectProfitSummary` 그대로).
- 굳기 배지: `ui/status-tag/status-map.ts`의 기존 낱말에서 고른다 — 예 `확정`(success), `승인`(success), `대기`/`예정`(muted), `확인됨`(success). 새 낱말·색을 더하려면 표 한 줄 + 시험(`test/unit/ui/status-map.test.ts`)이 따라온다. 세 굳기가 서로 구분되려면 색 둘 + 글자로 갈라야 한다는 점만 UI-SPEC에 넘긴다.
- 사용성 원칙(CLAUDE.md §7): 안내 문구 최소 · 명사형, 계산 불가는 hover/탭으로 이유, 확인 창 대신 되돌리기 — 계산 불가 건수 배지는 지금 `계산 불가` 버튼 패턴을 따른다.

## Common Pitfalls

### Pitfall 1: 스냅샷이 승인한 사람의 보는 범위로 계산됨
**What goes wrong:** 훅 실행자(대표 또는 폴백 결재자)의 범위·정보 항목으로 읽으면 스냅샷 숫자가 사람마다 달라진다. **Why:** 이 앱의 읽기 함수는 `viewer`를 받고, 일부는 범위를 건다. **How to avoid:** 스냅샷 계산은 범위를 인자로 받지 않는 읽기(위 `findLineLinks`·`listNumberedByLines`처럼 `void viewer`)만 부르고, 보임은 읽는 쪽 DTO에서만 건다. **Warning signs:** 좁은 범위 계정이 승인하는 시험에서 스냅샷이 달라진다.

### Pitfall 2: 훅 안에서 풀 읽기
**What goes wrong:** 잠근 트랜잭션 안에서 전역 풀을 읽으면 교착·낡은 읽기. `.claude/rules` 06-03 tx 규약. **How to avoid:** 스냅샷 계산 입구를 `tx` 필수로 만들고 설정·권한 읽기는 `prepareFinalApproval`에서(트랜잭션 전).

### Pitfall 3: 줄 계보를 놓침
**What goes wrong:** 새 차수가 생긴 뒤 앞 차수 줄에 붙은 승인 지출결의가 비용에서 빠져 비용이 줄어 수익이 부푼다. **How to avoid:** `lineChains` 사용 + 시험(2차수 프로젝트, 앞 차수 줄에 승인 문서). 현재 차수에 닿지 않는 문서는 `ORPHAN_DOC`으로 드러낸다(조용히 사라지지 않게).

### Pitfall 4: 부분 집행 줄이 수익을 부풀림
**What goes wrong:** 줄 실행가 1,000,000에 승인 지출결의 600,000만 있으면 문서 합이 실행가를 대체해 비용 600,000이 된다(분할 지급 진행 중이면 미집행분이 사라진다). 옛 시스템도 같았다(`quote_item_costs`: `COALESCE(sum(건), cost_amount)`). **How to avoid:** 규칙은 PL-02 문구 그대로 두고 근거 내려가기에 「남은 실행가」를 정보로만 보인다(비용엔 안 넣음). 열린 결정 4.

### Pitfall 5: 결재 중 문서를 승인액으로 셈
**What goes wrong:** 옛 뷰는 `status_code <> 'draft'`로 결재 중도 셌다. 새 PL-02는 「승인액」이다. **How to avoid:** `approval_instances.status = 'approved'`만. 정산 최종 승인은 결재 중 지출결의가 0건일 때만 통과하므로 스냅샷 시점엔 영향이 없고 진행 중 프로젝트의 라이브 값에서만 갈린다.

### Pitfall 6: 완료 되돌리기 뒤 낡은 스냅샷을 「고정」으로 보임
**How to avoid:** 고정 판정에 `round = instance.current_round`와 `status = approved`를 건다(§스냅샷 설계). 시험: 승인 → 되돌리기 → 재승인에서 행이 둘이고 보이는 것은 최신 round.

### Pitfall 7: 스냅샷 없는 완료 프로젝트
스냅샷 도입 전에 완료된 프로젝트(운영 전환 전 스테이징 시험 데이터뿐 — `.planning/STATE.md`)는 행이 없다. 로더는 라이브 계산 + 「고정 전」으로 읽는다. 백필은 요구되지 않는다 `[ASSUMED]`.

### Pitfall 8: 같은 숫자를 세 곳에서 세기
상세·정산서 인쇄·`/projects` 목록 열(SQL)이 각자 식을 가진다. 상세·정산서는 같은 로더로 합치고(인쇄는 `loadProjectProfit` 호출처), `/projects` 열은 열린 결정 12.

### Pitfall 9: 새 서버 액션이 IDOR 입구가 됨
근거 내려가기를 서버 액션으로 만들면 `ACTION_REGISTRY`(`test/unit/action-registry-completeness.test.ts`)와 누수 스캔을 거쳐야 한다. RSC에서 프로젝트 id로 읽고 문서 id는 그 프로젝트의 근거 목록에서만 고르는 구조가 입구를 늘리지 않는다.

### Pitfall 10: 금액 열 부호·반올림
증빙 기록 공급가는 음수(취소·수정세금계산서)가 가능하지만(`evidence_records.supply_krw` 주석 「음수 허용」) 비용으로 쓰는 지출결의 공급가는 0 초과(`expenses_submitted_amount_check`), 카드 사용은 부호 일치(`corp_card_usages_sign_check`). 조정 줄 실행가는 음수가 될 수 있다(`profit(quote, execution)` 주석: 실행가가 음수면 뺄셈 그대로) — 합산은 부호를 보존한다. 수익률은 `rate * 100`을 화면에서 버림 1자리(`formatPercent`).

### Pitfall 11: 이름 금지 검사가 기존 주석에 걸림
기존 파일에는 부서 이름·`PLANT8`이 주석에 많다(`reserves-table.tsx`에 1건). 검사 범위를 §PL-07 대로 새 파일로 좁힌다.

## PL-07 — 이름 금지 검사

- 비슷한 기존 검사: **없음.** `PLANT8`을 파일에서 찾는 시험은 배포·문서·인증 문구 쪽뿐(`test/unit/deploy/bootstrap-sh.test.ts`, `design-system-docs.test.ts`, `certs/consent-notice.test.ts`, `print/company-line.test.ts`). 소스 트리를 훑어 허용표와 대조하는 선례는 `test/unit/fund-bypass-scan.test.ts`(`SCAN_DIRS = ["app", "domain", "lib", "repositories", "scripts"]` + 파일별 허용 사유표). 같은 틀로 새 시험 `test/unit/pnl/no-company-names.test.ts`를 만든다.
- 금지어 `[PROPOSED]`: `PLANT8`(대소문자 무시), 조직 이름 리터럴(`경영관리`, `기획본부`, `기획1팀` — `domain/seed/index.ts:165-166`이 시드하는 이름), 계급 id 리터럴(`role-ceo`·`role-pm`·`role-team-lead`·`role-division-head` — `domain/approvals/index.ts:84` `export const FALLBACK_ROLE_ID = "role-ceo";` 같은 구조 키), 그리고 `findOrgUnitByName` 호출. 시험은 금지어 목록을 파일에 두므로 시험 파일 자신은 검사 대상에서 뺀다.
- 경로 범위 `[PROPOSED]`: 새로 만드는 `domain/pnl/**`, `repositories/pnl-*.ts`, `db/schema/project-pnl-snapshots.ts`, 스냅샷 마이그레이션(`db/migrations/*_phase13_pnl_snapshots*.sql`)과 `domain/cutover/tables.ts`(지금 금지어 0건 — 13-02가 줄을 더한다, /plan-ceo-review R2-4로 추가), `app/(app)/pnl/**` 중 **`reserves/` 제외**(Phase 4 코드), 새 `app/(app)/projects/[id]/` 손익 파일. 기존 파일은 파일 단위 스캔이 아니라 지금 금지어 0건인 파일만 포함한다 — 확인: `domain/settlements/index.ts`·`domain/projects/profit-summary.ts`·`app/(app)/pnl/page.tsx`·`domain/settlements/reopen.ts`·`domain/reserves/index.ts`에서 `경영관리|PLANT8|기획본부` 0건(`grep -c`), `app/(app)/pnl/reserves/reserves-table.tsx`는 1건이라 제외. 훅을 고치는 `domain/settlements/index.ts`는 포함해도 현재 통과한다(그 파일에 새 줄이 금지어를 넣으면 붉어진다).
- 시험이 막지 못하는 것: 주석·문자열의 우회 표기(예: 이름 쪼개기), 설정 값으로 들어오는 이름. 한계를 시험 머리 주석에 적는다.

## Code Examples

> 아래는 제안 골격(`[PROPOSED]`)이다. 원문 인용한 값은 위 표·인용에 있는 것만 썼다.

### 1. 순수 계산 함수 모양 (`domain/pnl/cost.ts`)
```typescript
// 입력에 DB·세션 없음 — 같은 입력이면 같은 출력(목록·상세·정산서·스냅샷이 같은 숫자).
export type PnlTier = "proven" | "approved" | "estimated"; // 증빙 확정 / 승인됨 / 추정 (화면 낱말은 UI-SPEC이 정함)
export function computeProjectPnl(input: PnlInput): PnlResult {
  // 줄마다: 문서가 있으면 문서 합(문서 단위 굳기), 없으면 줄 실행가(추정). sumKrw/diffKrw만 쓴다.
  // 승인 안 된 문서는 입력 단계에서 걸러 오지 않고 approved:false로 받아 여기서 제외한다 — 사유를 시험으로 고정.
}
```

### 2. 훅 한 줄 추가 자리 (`domain/settlements/index.ts` `onSettlementFinalApprovalInTx`)
```typescript
// changeProjectStatus(...) 성공 직후, 같은 tx. 던지면 승인 전체 롤백(훅의 기존 약속).
// await takePnlSnapshot(found.projectId, documentId, tx, before.pnlInputs);
```

### 3. 시험 두 개의 뼈대
```typescript
// 「목록 합계 = 상세 합계」 — 프로젝트 N개(굳기 세 종류 섞음, 2차수 계보, 카드 사용, 조정 줄) 심고
// Σ loadPnlList(viewer).rows[i].expectedCost === Σ loadProjectPnl(viewer, id_i).expectedCost  이고
// 구분별 금액의 합 === 예상 비용(항등식)을 같이 단언.
// 「승인 뒤 고정」 — 승인 → 지출결의 증빙 무효/카드 대리 등록 → loadProjectPnl 값이 승인 순간과 같음.
```

## State of the Art

| 옛 방식 | 지금 방식 | 바뀐 때 | 영향 |
|---------|-----------|---------|------|
| 수익 = 기준 − 줄 실행가 | 줄마다 증빙 > 승인 > 실행가 | 이번 페이즈 | 상세 수치가 바뀐다 → 정산서·시험 영향 |
| 옛 260907: 증빙 금액이 별도(영수증 합) | 06.5 D-6520: 문서 공급가 하나 | 2026-10 | 「증빙액」은 문서 금액 — 증빙 합 아님 |
| 옛 260907: 정산 스냅샷 `settlement_records`(해마다 한 줄, 완료 수락 순간) | 승인 순간 한 장(round별) | — | 「해마다」·성과 해 개념은 v2.0 범위 밖 |
| 결재 중 문서도 비용(옛 뷰 `status_code <> 'draft'`) | 승인된 문서만 | PL-02 | 진행 중 프로젝트 라이브 값이 보수적으로 바뀜 |

**Deprecated/outdated:** 옛 v1.0 Phase 9의 연도 귀속·대시보드·Excel·리저브 충당 매출 가산(`09-CONTEXT.md` D-905~D-908)은 v2.0 요구사항에 없다. 「예상 비용 = 수익 계산 비용, 확정 비용 = 증빙 붙은 금액만」(`09-CONTEXT.md` D-903·D-904)은 PL-01·PL-02와 모순이 없어 승계 후보로 삼았다(열린 결정 9).

## Environment Availability

| Dependency | Required By | Available | Version | Fallback |
|------------|------------|-----------|---------|----------|
| Node | 단위·통합·빌드 | ✓ | v22.23.5 | — |
| pnpm | 모든 명령(CLAUDE.md §1) | ✓ | 10.33.0 | — |
| Docker | `pnpm db:dev`(Postgres 컨테이너) | ✓ | 29.9.3 | `scripts/dev-db.sh`가 apt Postgres로도 뜬다 |
| PostgreSQL 클라이언트/서버 | 통합·E2E·마이그레이션 | ✓ 설치 / ✗ **기동 안 됨** | psql 16.15 | `pnpm db:dev`로 띄운다(`pg_isready`: no response) |
| `node_modules` | 전부 | ✗ | — | `pnpm install`(실행 세션 시작에 필요 — 이 연구는 설치하지 않았다) |

**Missing dependencies with no fallback:** 없음(위 둘은 실행 세션이 준비).
**Missing with fallback:** DB 기동·설치.

## Validation Architecture

### Test Framework
| Property | Value |
|----------|-------|
| Framework | Vitest(프로젝트 `unit` · `integration`), Playwright E2E |
| Config file | `vitest.config.ts`, `playwright.config.ts` |
| Quick run command | `pnpm vitest run --project unit test/unit/pnl` |
| Full suite command | `pnpm test`(단위→통합→E2E) — 작업 중에는 쓰지 않는다(CLAUDE.md §5: 바뀐 파일 관련 단위·통합 + 건드린 화면 E2E만, 전체는 CI) |

### Phase Requirements → Test Map
| Req ID | Behavior | Test Type | Automated Command | File Exists? |
|--------|----------|-----------|-------------------|-------------|
| PL-02 | 문서 단위 굳기·줄 합산·항등식(구분별 합 = 예상 비용)·계보·취소 줄·음수 조정 줄 | unit(순수) | `pnpm vitest run --project unit test/unit/pnl/cost.test.ts` | ❌ Wave 0 |
| PL-01 | 계산 불가 사유 3종·건수·합계 제외·수익률 null | unit | 같은 파일 | ❌ Wave 0 |
| PL-05 | 매출 기준 전환(5상태 × 발행 0/1+), 공급가액만 | unit + 기존 `project-list-view.test.ts`의 `profitBasisFor` | `pnpm vitest run --project unit test/unit/domain/project-list-view.test.ts` | ✅ 기존 |
| PL-02 | 「목록 합계 = 상세 합계」 | integration | `pnpm vitest run --project integration test/integration/pnl-list-detail.test.ts` | ❌ Wave 0 |
| PL-04 | 승인 순간 스냅샷 · 승인 뒤 증빙 무효/카드 대리 등록에도 값 그대로 · 되돌리기→재승인 round 2행 · 훅 실패 시 승인 롤백 | integration | `…test/integration/pnl-snapshot.test.ts`(기존 `settlement-approval.test.ts`·`settlement-reopen.test.ts` 틀 재사용) | ❌ Wave 0 |
| PL-03 | 손익 권한 없음 → 목록 없음 / 근거 권한 없음 → 줄 키 부재 / 범위 밖 프로젝트 id → 없음(IDOR) | integration + 누수 스캔 | `…test/integration/pnl-access.test.ts` + `leak-scan.test.ts`(새 DTO 등록) | ❌ Wave 0 |
| PL-03·06 | 화면: 목록·굳기 배지·내려가기(DOM 실측) | e2e | `CI=true pnpm test:e2e test/e2e/pnl.spec.ts` | ❌ Wave 0 (`test/e2e/screen-routes.ts:50`에 `/pnl` 이미 등록) |
| PL-07 | 금지어 0건 | unit | `pnpm vitest run --project unit test/unit/pnl/no-company-names.test.ts` | ❌ Wave 0 |
| (회귀) | 스키마·저널 불변식 | unit | `pnpm vitest run --project unit test/unit/db/migration-journal.test.ts` | ✅ 기존 |

### Sampling Rate
- **Per task commit:** `pnpm lint` + `pnpm typecheck` + 바뀐 파일의 단위 시험.
- **Per wave merge:** 위 + 통합 `pnl-*.test.ts`·`settlement-*.test.ts`·`projects-list.test.ts`(테스트 DB는 하나라 한 번에 하나만 — `.claude/rules/tests.md`).
- **Phase gate:** PR ready 뒤 CI 전체 + `/review` + `/cso`(돈·결재) + 화면 `/design-review`→`/qa`.

### Wave 0 Gaps
- [ ] `test/unit/pnl/cost.test.ts` · `test/unit/pnl/no-company-names.test.ts`
- [ ] `test/integration/pnl-list-detail.test.ts` · `pnl-snapshot.test.ts` · `pnl-access.test.ts`
- [ ] `test/e2e/pnl.spec.ts`(+ 폰 375 `mobile-pnl.spec.ts` — 파일명 규칙)
- [ ] 고칠 기존 시험: `test/integration/print-settlement.test.ts:75-81`, `test/unit/domain/project-profit-summary.test.ts`, `test/integration/seed-permissions.test.ts`(정보 항목을 건드릴 때만), 누수 스캔 import 목록(새 DTO 모듈을 `leak-scan.test.ts`에 import)

## Security Domain

### Applicable ASVS Categories
| ASVS Category | Applies | Standard Control |
|---------------|---------|-----------------|
| V2 Authentication | no(기존 세션) | `requireSession()` 페이지 직접 호출(WR-07) |
| V3 Session Management | no | 기존 |
| V4 Access Control | **yes** | `can(pnl, view)` + `projectRowScope` + `visible(pnl.amount)` + 줄별 항목·문서 보임. 프로젝트 id UUID 형태 검사(`UUID_SHAPE`) 뒤 범위 안 행만 |
| V5 Input Validation | yes | URL 파라미터(프로젝트 id·쪽) 형태 검사, zod는 서버 액션을 쓸 때만 |
| V6 Cryptography | no | — |
| V8 Data Protection | **yes** | 스냅샷 원본 행·`lines` jsonb를 화면에 통째로 내보내지 않는다 — DTO 투영만, 금액 키는 부재 처리 |

### Known Threat Patterns
| Pattern | STRIDE | Standard Mitigation |
|---------|--------|---------------------|
| `/pnl/[projectId]`에서 남의 프로젝트 id | Info disclosure(IDOR) | 모든 읽기 진입에서 `projectRowScope`로 존재 여부까지 숨김(`canOpenProject` — 없음은 404) |
| 근거 줄에서 남의 증빙·지출결의 열람 | Info disclosure | 증빙은 `evidenceScopeFor`(비공개 증빙은 줄·금액을 숨기고 건수만), 지출결의는 `canSeeExpense`. 결과 숫자에 합산돼 있어도 줄 단위는 별개 판정 |
| 숨긴 금액이 합계로 역산 | Info disclosure | 이 앱의 선례: 노출 항목을 **모두** 볼 때만 파생 숫자를 낸다(`PROFIT_INFO_ITEMS` all-of, `SORT_INFO_ITEMS` 정렬 키도 같은 항목). 근거 보기 정렬·필터도 같은 규칙 |
| 정렬·필터가 숨긴 값을 드러냄 | Info disclosure | 손익 열 정렬 키는 그 열의 항목을 볼 때만(`domain/projects/index.ts` `normalizeSort` 선례) |
| 승인 뒤 스냅샷 변조 | Tampering | UPDATE 길 없음 + (선택) DB 불변 트리거, 스냅샷 쓰기는 훅 한 곳 |
| 스냅샷 계산 실패로 승인이 막힘/통과 | DoS·Repudiation | 던지면 롤백(fail-closed) — 승인이 스냅샷 없이 완료되는 길이 없어야 한다. 시험으로 고정 |
| 권한 키 우회(계급 이름 분기) | Elevation | PL-07 검사 + `fund-bypass-scan` 스타일 점검 |
| 정산서 인쇄에서 권한 없는 사람이 손익 칸 | Info disclosure | 인쇄 페이지는 이미 `quote.amount ∧ pnl.view`일 때만 로더를 부른다(`app/print/settlements/[id]/page.tsx:46`) — 새 로더도 같은 문턱 |

**누수 검사:** 새 DTO는 `registerDto`로 등록하고 `test/integration/leak-scan.test.ts` 맨 위 import 목록에 새 모듈을 추가해야 계급별 케이스가 생긴다(`dto-registry.ts` 머리 주석). 서버 액션을 더하면 `ACTION_REGISTRY`에 등록한다(`action-registry-completeness.test.ts`).

## 열린 결정 (사용자 확인 — 각 항목에 권고 기본값)

| # | 결정 | 권고 기본값 | 근거 / 영향 |
|---|------|--------------|-------------|
| 1 | 「근거 권한」 키 | 기존 정보 항목 `pnl.amount` 재사용(새 키 없음). 라벨 변경은 `domain/permissions/` 위험 경로라 별도 PR이므로, 라벨은 그대로 두고 화면 문구로만 구분 | `pnl.amount`는 호출처 0·전원 숨김이라 안전한 기본. 새 키는 시드 시험·권한표·grant-ceiling에 번진다 |
| 2 | 「증빙액」의 뜻 | 증빙 기록 합이 아니라 「살아 있는 증빙(파일 OR 붙임)이 붙은 문서의 공급가액」(06.5 D-6520, `expenseCostBasis`). 증빙 확인(`expense_evidence_reviews`)이 끝났는지는 굳기에 쓰지 않는다 | 기록 금액은 문서 금액을 안 바꾼다. 확인 전 붙임만으로도 「증빙 확정」이 되는 점을 사용자가 받아들이는지 확인 필요 |
| 3 | 결재 중·반려·회수 지출결의 | 비용에 넣지 않는다(승인액만) | PL-02 문구. 옛 뷰는 결재 중도 셌다 |
| 4 | 분할·부분 집행 줄 | 문서 합이 줄 실행가를 대체(PL-02 그대로), 남은 실행가는 근거 화면에 정보로만 | 진행 중 수익이 부풀 수 있음을 알고 가는 선택 |
| 5 | 카드 사용의 굳기 | 증빙 붙임 있으면 「증빙 확정」, 없으면 「승인됨」 묶음 | 카드 사용은 결재가 없다. 굳기가 셋뿐이라 새 낱말을 만들지 않는 안 |
| 6 | 줄 종류별 굳기(조정·견적 외·수수료) | 조정 줄 = 문서가 없으면 「승인됨」(경영관리가 적은 사실, 대납 세금 줄은 원 지출결의 굳기를 따름), 견적 외 줄 = 카드 사용이 붙으면 그 굳기·없으면 「추정」, 수수료 줄 = 「추정」 | 옛 v1.0 D-904 원칙(근거 줄이 증빙을 가졌을 때만 확정) |
| 7 | 취소 줄(`line_status = 'cancelled'`) | 근거 문서가 없으면 비용 0, 있으면 문서 합 | 지금 목록 SQL은 취소 줄 실행가도 더한다(`repositories/projects.ts:51-` 주석 「취소 줄은 견적가 0으로」) — 바꾸면 `/projects` 열과 갈림 |
| 8 | 줄 없는 문서(`ORPHAN_DOC`) | PL-01 문구대로 합계 제외 + 건수·금액을 계산 불가 칸에 | 비용이 조용히 줄어 수익이 부푸는 것을 막는 것이 핵심. 대안: 별도 「줄 없는 비용」으로 합계에 포함 |
| 9 | 수익금에 쓰는 비용 | 예상 비용(옛 `09-CONTEXT.md` D-903 승계), 확정 비용은 표시만 | 진행 중 수익이 부풀지 않게 |
| 10 | 승인 뒤 추가분 표시 | 숫자 고정 + 「승인 이후 변경 있음」 한 줄(차이 금액은 근거 권한자만) | 옛 시스템 「차이만 표시」. 생략하면 단순해진다 |
| 11 | 완료 되돌리기 | 되돌리면 라이브 계산으로 복귀(스냅샷은 이력으로 남음), 재승인에 새 스냅샷 | 구현이 자연스러움 |
| 12 | `/projects` 목록의 수익 열 | Phase 13에서는 SQL을 그대로 둔다(범위 밖). 단 상세·`/pnl`과 값이 다를 수 있음을 알고 가거나, 열 이름·툴팁으로 「견적−실행가 기준」을 구분 | PL-02 「목록」은 `/pnl` 목록이다. 정렬·합계 구간까지 SQL이라 옮기면 크다 |
| 13 | 스냅샷에 줄 트레이스(jsonb)까지 저장 | 저장(승인 뒤 근거 내려가기가 스냅샷으로 열림) | 숫자만 저장하면 승인 뒤 줄 화면은 라이브(바뀔 수 있음) |
| 14 | 행동 로그 새 종류 | 만들지 않음(스냅샷 행의 `taken_at/by` + 승인 로그로 충분) | 레지스트리 세 곳 변경 회피 |
| 15 | 안 보이는 증빙 줄 | 건수만(금액·식별 없음) | `evidence.amount` 공개 범위 규칙을 숫자 합산이 우회하지 않게 |

## Assumptions Log

| # | Claim | Section | Risk if Wrong |
|---|-------|---------|---------------|
| A1 | `pnl.amount`를 근거 권한으로 재정의해도 기존 계정이 잃는 것이 없다(호출처 0) | 권한 설계 | 코드에서 못 찾은 호출처가 있으면 숨김→노출/반대 변화. grep은 `--include=*.ts,*.tsx`로 시험·레지스트리만 확인됨 |
| A2 | 스냅샷 도입 전 완료 프로젝트는 스테이징 시험 데이터뿐이라 백필 불필요 | Pitfall 7 | 운영에 완료 프로젝트가 있으면 「고정 전」으로 남는다 |
| A3 | DB 불변 트리거는 선택(앱 쪽 UPDATE 길 없음으로 충분) | 스냅샷 설계 | `/cso`가 DB 강제를 요구할 수 있다 |
| A4 | 외화·환율 없음 사유는 이번 마일스톤에서 만들어지지 않는다 | 계산 불가 사유 | 외화 줄이 실제로 쓰이면 사유 추가 필요 |
| A5 | 증빙 붙임(확인 전)만으로 「증빙 확정」으로 보는 것이 사용자 의도 | 열린 결정 2 | `expenseCostBasis`와 06.1 시험(`evidence-presence.test.ts:366-377`)이 이미 같은 정의라 낮은 위험 |
| A6 | 훅 안 스냅샷 계산이 승인 지연을 만들 만큼 무겁지 않다(프로젝트 줄 수십~수백) | 스냅샷 설계 | 큰 프로젝트에서 승인 tx가 길어짐 — 성능 시험 필요 |
| A7 | 신규 지출결의·카드 사용 종류가 생기지 않는 한 비용 문서는 둘뿐(구매 요청은 카드 사용으로 환원) | 비용 규칙 | 구매 요청 `purchased`이면서 카드 사용 없는 길이 있다면 누락 |

## Open Questions (RESOLVED)

1. **훅 안에서 필요한 설정·권한 읽기를 `prepareFinalApproval`로 옮겨야 하는가?** — RESOLVED
   - 안 것: 훅은 tx 리포지토리만 쓰는 규약. 스냅샷 계산은 viewer 무관이라 설정 읽기가 거의 없을 것.
   - 불명이던 것: 승인 `lineChains` 읽기가 모두 tx 변형을 갖는지(`findLineLinks`는 `tx` 인자 있음, `listNumberedByLines`·`evidenceSourcesOf`도 `tx?` 있음 — 확인함. 증빙 파일 읽기 `listAliveByOwners`도 `tx` 인자를 받음).
   - **RESOLVED — 옮길 설정이 없다.** 손익 계산(`resolvePnl` → `computeProjectPnl`)은 설정을 읽지 않는다 — 매출 기준은 상태 · 발행 줄 수(`profitBasisFor`)뿐이고, 수익률 기준선은 DTO 투영에서만 읽는 표시 값이라 스냅샷 칸이 아니다(13-01 Interfaces · 결정 P12). 훅 안 읽기가 모두 넘겨받은 `tx`인지는 13-10 Task 1의 「tx 전달」 통합 사례(같은 tx 안 미커밋 카드 사용 · 증빙 붙임이 스냅샷에 들어간다 — 풀 읽기면 빠져서 붉어진다)와 `domain/pnl/snapshot.ts` 풀 import 검사(`@/db` · `@/db/client` 둘 다)가 고정한다.
2. **한 프로젝트에 줄이 많을 때 `/pnl` 목록의 읽기 비용.** 페이지당 50 프로젝트 배치 읽기는 쿼리 수가 줄 수와 무관해야 한다 — 계획이 쿼리 수를 시험(`projects-list` 선례)으로 고정할 것을 권고. — RESOLVED
   - **RESOLVED — 13-01 Task 3 「쿼리 수」 통합 사례**가 프로젝트 3개 · 12개, 그리고 프로젝트당 줄 1개 · 40개에서 `loadPnlList` 한 번의 쿼리 수가 같음을 고정한다(배치 `inArray`). 데이터 양에 따른 시간은 재지 않는다 — T-13-28 accept, 13-01 SUMMARY에 「확인 못 함」으로.
3. **스냅샷 jsonb 줄 트레이스의 크기 한도.** 현재 한 차수 줄 상한 설정 `QUOTE_LINE_MAX_PER_REVISION`(`domain/settings/keys`)이 있다. — RESOLVED
   - 읽은 값: `quote_line.max_per_revision` 기본 **300**(`domain/settings/keys.ts:219` `QUOTE_LINE_MAX_PER_REVISION_DEFAULT = 300`), 스키마 `z.coerce.number().int().min(1)` — **위 상한이 없다**(`:222`). 보관 줄은 빼고 조정 · 견적 외 · 취소 줄은 센다(`:216` 주석). 상한은 줄을 더할 때만 막는다.
   - **RESOLVED — 결정(13-10 Task 1 · 결정 P16):** 트레이스는 자르지 않는다(자르면 고정 프로젝트의 근거 화면이 빈다). 대신 항목을 작게 고정한다 — 승인 순간 현재 차수 줄마다 한 항목(id · 줄 번호 · 종류 · 취소 · 실행가 · 줄 비용 · 굳기별 금액 · 문서 행) + 문서마다 한 항목(id · 종류 · 금액 · 굳기) + 줄 없는 문서 · 계산 불가 사유. 자유 글자(줄 이름 · 문서 번호 · 거래처)는 싣지 않고 id로 지금 읽는다(완료 프로젝트는 견적 줄 · 새 지출결의가 잠겨 있다 — 위 「승인 뒤 막히는 것」). 예산: 기본 상한 300줄 × 줄당 문서 3건에서 직렬화 크기 256KB 미만 — `test/unit/pnl/snapshot-trace.test.ts`가 고정. 설정을 300 위로 올리면 크기는 줄 · 문서 수에 비례해 늘고, 그것은 알고 받아들인다(T-13-45 · 13-10 SUMMARY).

## Sources

### Primary (HIGH — 이 세션에서 직접 읽음)
- `domain/projects/profit-summary.ts`, `domain/projects/list-view.ts:9-12,74-76`, `domain/projects/index.ts:190-275,530-560`, `repositories/projects.ts:40-200,378-398`
- `domain/settlements/index.ts`(전체 구조·`:396-449`, `:521-581`, `:587-660`), `domain/settlements/reopen.ts`, `domain/approvals/index.ts:686-795`, `domain/projects/status-transitions.ts`
- `db/schema/settlement-approvals.ts`, `approvals.ts`, `expenses.ts`, `evidence-records.ts`, `corp-card-usages.ts`, `quote-lines.ts`, `money-columns.ts`
- `repositories/quote-line-links.ts:40-182`, `repositories/expenses.ts:94-120,316-350`, `domain/evidence/has-evidence.ts`, `domain/evidence-reviews/cost-basis.ts`, `domain/evidence-records/amount.ts`
- `domain/permissions/info-items.ts`, `menus.ts`, `visible.ts`, `scope-for.ts`, `fund-gate.ts`, `domain/seed/role-defaults.ts`
- `app/(app)/pnl/page.tsx`, `app/(app)/projects/[id]/page.tsx:150-175`, `quote-table.tsx:3828-3860`, `ui/status-tag/status-map.ts`
- `.planning/REQUIREMENTS.md`, `.planning/ROADMAP.md` Phase 13, `docs/designs/erp-v2.0-roadmap-ceo-review-261205.md`, `.planning/phases/12-base-cleanup/12-BASELINE.md:120-131`, `.planning/milestones/v1.0-phases/09-project-pnl/09-CONTEXT.md`
- 옛 저장소(읽기 전용): `/home/user/erp_plant8_260907/db/schema/090_views.sql:416-456`, `docs/06_업무/08_손익-합계.md:9-108`

### Secondary (MEDIUM — 문서 인용, 그 줄은 읽지 않음)
- `.planning/research/ERP260907-CONTEXT.md:86,89,93-95,246,285`, 옛 `docs/06_업무/13_성과-정산.md:121-131,190-305`, `server/src/settlement.ts:5-16,196-209`(`settlement_records` 설명) — 옛 규칙의 출처 확인용. 계획자가 추적할 때 위 파일을 직접 열 것.
- `.planning/milestones/v1.0-phases/06.5-payment-followup/06.5-CONTEXT.md:65`(D-6520)

### Tertiary (LOW)
- 없음(웹 조사 없음 — 이 페이즈는 저장소 내부 규칙이 전부).

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH — 새 패키지 없음, 재사용 모듈은 줄까지 읽음.
- Architecture(훅 자리·tx·되돌리기): HIGH — 승인 흐름을 직접 읽음. 스냅샷 표 모양은 PROPOSED.
- 비용 우선순위 규칙: MEDIUM — 재료는 HIGH, 빈칸 해석 15건은 사용자 확인 대기.
- 권한: MEDIUM — 키 재사용은 근거가 있으나 사용자 확인 필요(열린 결정 1).
- Pitfalls: HIGH(코드 근거) / 일부 MEDIUM.

**Research date:** 2026-12-08
**Valid until:** 저장소 `main` 변경 시마다(특히 `domain/settlements`·`domain/permissions`·마이그레이션 번호). 외부 의존 없음.

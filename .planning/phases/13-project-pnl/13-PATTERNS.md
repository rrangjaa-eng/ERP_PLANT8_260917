# Phase 13: 프로젝트 손익 - Pattern Map

**Mapped:** 2026-12-08
**Files analyzed:** 19 (신규 14 · 수정 5)
**Analogs found:** 18 / 19 (없음 1 — 근거 내려가기 DetailScreen 라우트는 부분 일치만)
**근거:** `13-RESEARCH.md`(권장 구조 · 스냅샷 · 권한 · PL-07) + `13-UI-SPEC.md`(S1-S3, E1-E4). 모든 analog는 추적 파일(`git ls-files` 확인한 것만 지정, 설치 미러 경로 없음).

## File Classification

| 신규/수정 파일 | Role | Data Flow | Closest Analog | Match |
|---|---|---|---|---|
| `domain/pnl/cost.ts` | utility(순수 계산) | transform | `domain/evidence-reviews/cost-basis.ts` | exact |
| `test/unit/pnl/cost.test.ts` | test(단위) | transform | `test/unit/domain/evidence-cost-basis.test.ts` | exact |
| `domain/pnl/load.ts` | service(배치 로더) | batch / request-response | `domain/projects/index.ts` `loadProjectProfit`(:549) | role-match |
| `repositories/pnl-reads.ts` | repository(배치 읽기) | batch | `repositories/quote-line-links.ts` `findLineLinks`(:105) + `repositories/expenses.ts` `listNumberedByLines`(:323) | exact |
| `repositories/pnl-snapshots.ts` | repository(append-only) | CRUD(insert/find) | `repositories/settlement-approvals.ts` | role-match |
| `db/schema/project-pnl-snapshots.ts` | model(schema) | CRUD | `db/schema/settlement-approvals.ts` + `db/schema/reserve-entries.ts`(check/index) | role-match |
| `db/migrations/0053_*.sql` | migration | 새 표 | `db/migrations/0050_phase72_new_features.sql`(새 표 부분) | exact |
| `domain/pnl/snapshot.ts` | service | event-driven(승인 훅 같은 tx) | `domain/settlements/index.ts` `onSettlementFinalApprovalInTx`(:553) | exact |
| `domain/settlements/index.ts`(수정) | service(훅 삽입) | event-driven | 자기 자신 :575-580 | exact |
| `domain/pnl/access.ts` · `dto.ts` | service / DTO | request-response | `domain/settlements/dto.ts` + `app/(app)/pnl/reserves/layout.tsx` | exact |
| `test/integration/leak-scan.test.ts`(수정: import 한 줄) | test | — | 자기 자신 :20-43 | exact |
| `app/(app)/pnl/page.tsx`(수정, S2) | component(RSC 목록) | request-response | `app/(app)/pnl/reserves/page.tsx` | exact |
| `app/(app)/pnl/loading.tsx` | component | request-response | `app/(app)/pnl/reserves/loading.tsx` | exact |
| `app/(app)/pnl/[projectId]/page.tsx` · `loading.tsx`(S3) | component(RSC 상세) | request-response | `app/(app)/projects/[id]/loading.tsx` + `reserves/layout.tsx`(404 규칙) | partial |
| `app/(app)/projects/[id]/page.tsx`(수정, S1) | component | request-response | 자기 자신 :172 부근(손익 절) | exact |
| `app/print/settlements/[id]/profit-cells.ts`(수정, E4) | utility | transform | 자기 자신 | exact |
| `test/integration/pnl-*.test.ts` | test(통합) | CRUD | `test/integration/print-settlement.test.ts` + `fixtures/settlements.ts` | exact |
| `test/e2e/pnl.spec.ts` · `mobile-pnl.spec.ts` | test(E2E) | request-response | `test/e2e/reserves.spec.ts` · `mobile-projects-budget.spec.ts` | role-match |
| `test/unit/pnl/no-company-names.test.ts`(PL-07) | test(정적 스캔) | file-I/O | `test/unit/fund-bypass-scan.test.ts` | exact |

## Pattern Assignments

### `domain/pnl/cost.ts` (순수 계산, transform)
**Analog:** `domain/evidence-reviews/cost-basis.ts` 전체(14줄). RESEARCH가 「손익이 이 함수 하나를 부른다」고 못박은 그 파일 — 운영 호출처가 아직 없으니 `computeProjectPnl`이 문서마다 이 함수를 불러 굳기를 정한다(재구현 금지).
```typescript
// cost-basis.ts:1-14 — DB·세션 import 없음, 입력 타입 + 결과 타입 + 함수 하나
export type ExpenseCostBasisInput = { hasEvidence: boolean; supplyKrw: number | null; lineExecutionKrw: number };
export type ExpenseCostBasis = { kind: "confirmed" | "expected"; amountKrw: number };
export function expenseCostBasis(input: ExpenseCostBasisInput): ExpenseCostBasis {
  if (input.hasEvidence && input.supplyKrw !== null) return { kind: "confirmed", amountKrw: input.supplyKrw };
  return { kind: "expected", amountKrw: input.supplyKrw ?? input.lineExecutionKrw };
}
```
**복사할 것:** 머리 주석(요구 ID · 결정 번호 · 한 줄 규칙) → 입력 타입 → 출력 타입 → 순수 함수. 합산은 `sumKrw`/`diffKrw`(`domain/money/index.ts:253,257`), 매출 기준은 `profitBasisFor`(`domain/projects/list-view.ts:74`). 항등식(증빙 확정 + 승인됨 + 추정 = 예상 비용)을 함수 끝 단언 대신 시험으로 고정.

### `test/unit/pnl/cost.test.ts` (단위, transform)
**Analog:** `test/unit/domain/evidence-cost-basis.test.ts:1-25`
```typescript
import { describe, expect, it } from "vitest";
import { expenseCostBasis } from "@/domain/evidence-reviews/cost-basis";
describe("expenseCostBasis", () => {
  it("증빙 있음 · 공급가 있음 → 확정 · 공급가", () => {
    expect(expenseCostBasis({ hasEvidence: true, supplyKrw: 100_000, lineExecutionKrw: 120_000 })).toEqual({ kind: "confirmed", amountKrw: 100_000 });
  });
```
**복사할 것:** `it` 이름을 「조건 → 결과」 한국어 문장, 입력 객체 리터럴, `_` 숫자 구분, DB 없이 돈다. 케이스: 부분 집행 줄(Pitfall 4), 음수 조정 줄(Pitfall 10), `ORPHAN_DOC`, `NO_BASIS`, 항등식.

### `repositories/pnl-reads.ts` (배치 읽기, batch)
**Analog:** `repositories/quote-line-links.ts:105-125`(`findLineLinks` — `tx: DbOrTx = db`, id 중복 제거, 빈 입력 조기 반환, 프로젝트 묶음으로 계보를 한 번에) + `repositories/expenses.ts:323-349`(`listNumberedByLines`)
```typescript
export async function listNumberedByLines(viewer: Viewer, lineIds: string[], tx: DbOrTx = db): Promise<(NumberedLineExpense & { quoteLineId: string })[]> {
  void viewer;
  if (lineIds.length === 0) return [];
  const rows = await tx.select({ ... }).from(expenses)
    .where(and(inArray(expenses.quoteLineId, lineIds), isNotNull(expenses.number), isNull(expenses.deletedAt), isNull(expenses.closedAt)))
    .orderBy(asc(expenses.submittedAt), asc(expenses.id));
```
**복사할 것:** (1) 모든 읽기 함수가 `viewer` 첫 인자 + 마지막 `tx: DbOrTx = db` — 훅 안에서는 tx를 넘기고 목록/상세는 기본 풀(tx 변형 = 같은 함수에 tx 인자, 별도 함수 아님). (2) 범위를 거는 읽기가 아니면 `void viewer;`(스냅샷이 승인자 범위와 무관해야 하는 Pitfall 1). (3) `lineChains(viewer, lines, lineIds, latestSeq)`(`quote-line-links.ts:51`)로 계보 사슬을 모으고 직접 `quote_line_id =` 일치 금지. (4) 승인 판정은 `findExpenseApprovalStatuses`(`expenses.ts:109`), 증빙 유무는 `evidenceSourcesOf`/`hasEvidence`(`domain/evidence/has-evidence.ts:27,10`).

### `domain/pnl/load.ts` (로더, batch)
**Analog:** `domain/projects/index.ts:549-557` `loadProjectProfit`
```typescript
export async function loadProjectProfit(viewer: Viewer, projectId: string): Promise<ProjectProfitSummary | null> {
  for (const infoItem of PROFIT_INFO_ITEMS) {
    if (!(await defaultVisible(viewer, infoItem))) return null;   // 못 보면 값이 서버를 떠나지 않는다
  }
  const scope = await projectRowScope(viewer);
  const row = await getProjectProfitRow(viewer, scope, projectId);
  return row ? summarizeProjectProfit(row) : null;
}
```
**복사할 것:** 정보 항목 → 행 범위(`projectRowScope`) → 읽기 → 계산 순서, 못 보면 `null`(키 부재). 차이: 입력을 `id[]` 배치로 받고(목록 페이지 단위 50건 — `resolveListPage`/`LIST_PAGE_SIZE` in `domain/projects/list-view.ts`), 고정 판정(상태 `completed` ∧ 인스턴스 `approved` ∧ 스냅샷 `round = current_round`)이면 스냅샷 값을 그대로 돌려준다. 목록 · 상세 · 인쇄가 이 한 로더를 부른다(「목록 합계 = 상세 합계」 시험 대상).

### `db/schema/project-pnl-snapshots.ts` (model)
**Analog:** `db/schema/settlement-approvals.ts:1-18`(FK · timestamp · uuid pk) + `db/schema/reserve-entries.ts:2,34-36`(check/index 선언)
```typescript
import { pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
export const settlementApprovals = pgTable("settlement_approvals", {
  id: uuid("id").primaryKey().defaultRandom(),
  projectId: uuid("project_id").notNull().unique().references(() => projects.id),
  drafterId: text("drafter_id").notNull().references(() => users.id),
  createdAt: timestamp("created_at").notNull().defaultNow(),
```
```typescript
// reserve-entries.ts:34-36 — 세 번째 인자 콜백에서 check/index
check("reserve_entries_direction_check", sql`${table.direction} in ('deposit', 'withdrawal')`),
index("reserve_entries_client_date_idx").on(table.clientId, table.entryDate),
```
**복사할 것:** 머리 주석에 요구 ID · 결정 번호, `uniqueIndex`는 `(settlementApprovalId, round)`, 금액 칸은 `bigint`(`db/schema/money-columns.ts` 컨벤션, `.claude/rules/db.md`), `basis_kind` CHECK. `db/schema/index.ts`에 export 한 줄 추가. update 길 없음(append-only).

### `db/migrations/0053_*.sql` (migration)
**Analog:** `db/migrations/0050_phase72_new_features.sql:1-30`(새 표 `expense_date_change_requests`) + 불변 트리거 선례 `0052_phase72_action_log_immutable.sql:11-14`
```sql
SET LOCAL lock_timeout = '1s';
SET LOCAL statement_timeout = '5s';
--> statement-breakpoint
CREATE TABLE "expense_date_change_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	...
	CONSTRAINT "expense_date_change_requests_status_check" CHECK ("expense_date_change_requests"."status" IN ('pending','approved','rejected','withdrawn')),
```
**복사할 것:** 머리 주석(rollback-floor 없음 사유 · 잠금 설명), `SET LOCAL` 두 줄, `--> statement-breakpoint` 구분, 새 표라 CHECK · FK에 `NOT VALID` 불필요. `pnpm db:generate`로 만들고 `db/migrations/meta/_journal.json` 갱신(`test/unit/db/migration-journal.test.ts` 불변식), `pnpm lint:sql`. **위험 경로 — 별도 PR · 사용자 머지.** 불변 트리거를 더한다면 0052 꼴 + `test/integration/schema/action-log-immutable.test.ts` 꼴 시험(`/cso` 판단).

### `domain/settlements/index.ts` 훅 삽입 + `domain/pnl/snapshot.ts` (event-driven, 같은 tx)
**Analog:** `domain/settlements/index.ts:553-581`
```typescript
async function onSettlementFinalApprovalInTx(viewer: Viewer, documentId: string, tx: Parameters<typeof findFinalStepActorInTx>[2], prepared: unknown): Promise<void> {
  const before = asPreparedFinal(prepared);
  try {
    const found = await findFinalStepActorInTx(viewer, { documentId, documentKind: SETTLEMENT_DOCUMENT_KIND }, tx);
    ...
    await changeProjectStatus(viewer, found.projectId, { from: SETTLING, to: "completed", trigger: "approval" },
      { tx, facts: before.facts, approvalAuthority: grantApprovalAuthority(found.projectId, documentId) });
  } catch (error) {
    log.warn("settlement.final_approval_rolled_back", { documentId, projectId: before.projectId, reason: error instanceof Error ? error.constructor.name : "unknown" });
    throw error;
  }
}
```
**삽입 자리:** `changeProjectStatus(...)` 호출 바로 뒤, `catch` 앞(같은 try) — `await takePnlSnapshot(tx, { projectId: found.projectId, settlementApprovalId: documentId, takenBy: viewer.id })`. 던지면 기존 catch가 경고 로그 뒤 재던져 승인 전체 롤백(fail-closed). `round`는 같은 tx에서 `approval_instances.current_round` 읽기. 규칙: (1) `snapshot.ts` 입구는 `tx` 필수 인자(풀 읽기 금지 — Pitfall 2, `domain/approvals/kinds.ts:111-114` 주석). (2) 설정 · 권한처럼 viewer 의존 읽기는 훅 짝 `prepareFinalApproval`의 PreparedFinal에 실어 온다(`asPreparedFinal` 확장). (3) 계산은 `pnl-reads`의 범위 없는 읽기 + `computeProjectPnl`. (4) 로그 필드에 이름 · 금액 넣지 않는다(기존 `log.warn` 모양 유지).

### `domain/pnl/dto.ts` · `access.ts` (DTO + 권한)
**Analog:** `domain/settlements/dto.ts:1-49`
```typescript
import { registerDto } from "@/domain/permissions/dto-registry";
import type { DtoSpec } from "@/domain/permissions/project";
export const SETTLEMENT_DOCUMENT_DTO_SPEC: DtoSpec<SettlementDocumentSource, SettlementDocumentDto> = {
  fields: [ { key: "quoteTotalKrw", from: "quoteTotalKrw", infoItem: "quote.amount" }, ... ],
};
registerDto({ name: "settlementDocument", fields: SETTLEMENT_DOCUMENT_DTO_SPEC.fields.map((field) => ({ key: field.key, infoItem: field.infoItem })) });
```
**복사할 것:** `XxxDto` 타입 · `XxxSource = Omit<…> & Partial<…>`(못 보면 키째 없음) · `DtoSpec` · 파일 끝 `registerDto`(이름 중복 시 `DuplicateDtoError`, 빈 `infoItem` 목록 거부 — `dto-registry.ts:20-29`). 결과 숫자는 `quote.amount`+`revenue.issued_amount`(현재 `PROFIT_INFO_ITEMS`, `domain/projects/index.ts:228`), 근거 줄은 `pnl.amount`(`domain/permissions/info-items.ts:16`)+줄 종류별 `quote.amount`/`expense.amount`/`card_usage.amount`/`evidence.amount`. 투영은 `projectMany`(`domain/permissions/project.ts:46`). **leak-scan 등록:** `test/integration/leak-scan.test.ts:20-43`의 side-effect import 목록에 `import "@/domain/pnl/dto";`(또는 `registerDto`가 있는 모듈) 한 줄 추가 — 빼먹으면 `test/unit/leak-scan-coverage.test.ts`가 붉어진다. `info-items.ts` 라벨 변경은 `domain/permissions/` 위험 경로(열린 결정 1).
메뉴 판정: `can(viewer, "pnl", "view")`(`menus.ts:63` 등록됨) ∧ `visible(viewer, "...")`. 새 메뉴 키 · 새 정보 항목 만들지 않는다.

### `app/(app)/pnl/page.tsx` (S2 목록, request-response)
**Analog:** `app/(app)/pnl/reserves/page.tsx:1-35` + 현재 `app/(app)/pnl/page.tsx`(WR-07 주석 · 링크 줄 유지)
```typescript
export const dynamic = "force-dynamic";
export default async function ReservesPage({ searchParams }: { searchParams: Promise<{ page?: string | string[] }> }) {
  const { viewer } = await requireSession();                       // 페이지가 직접 인증(WR-07)
  const [canViewPnl, reserveShown] = await Promise.all([can(viewer, "pnl", "view"), visible(viewer, "reserve.amount")]);
  if (!canViewPnl || !reserveShown) notFound();
  const { page } = await searchParams;
  ...
  return (<ListScreen title="리저브 대장"><ReservesTable ... /></ListScreen>);
```
**복사할 것:** `requireSession` → `can`/`visible` 병렬 → `notFound()` → `searchParams` Promise에서 `page` 문자열 정규화(`Array.isArray(page) ? page[0] : page`) → 도메인 로더 한 번 → `ListScreen` 안에 표. 읽기 전용 표는 `ui/table/StaticTable`(상호작용이 필요하면 `reserves-table.tsx` 꼴의 클라이언트 `Table` + `Pagination`), 열 폭은 `listColumnStep`. 현재 파일의 리저브 대장 링크 줄(:19-26)은 유지하고 `ListEmpty`(:27) 자리를 표로 교체. 서버 액션을 새로 만들지 않는다(Pitfall 9).

### `app/(app)/pnl/loading.tsx` · `[projectId]/loading.tsx`
**Analog:** `app/(app)/pnl/reserves/loading.tsx`(목록) · `app/(app)/projects/[id]/loading.tsx:1-25`(상세)
```typescript
const COLUMNS = [ { key: "entryDate", label: "날짜" }, { key: "amount", label: "금액", align: "right" as const } ];
export default function ReservesLoading() {
  return (<ListScreen title="리저브 대장"><TableSkeleton columns={COLUMNS} withFooter /></ListScreen>);
}
```
**복사할 것:** 제목 + `TableSkeleton`(머리글은 P1 열 이름, 1차 행동 없음, 합계 줄이 있으면 `withFooter`). 상세는 `<div aria-hidden="true"><DetailScreen title={" "}>…`.

### `app/(app)/pnl/[projectId]/` (S3, partial)
**Analog:** `app/(app)/pnl/reserves/layout.tsx:1-16`(스트리밍 앞 404 판정 레이아웃) + `projects/[id]/loading.tsx`. DetailScreen을 쓰는 읽기 전용 RSC 근거 화면의 정확한 선례는 없다 — UI-SPEC S3과 `app/(app)/projects/[id]/page.tsx`의 상세 조립을 참고.
```typescript
// reserves/layout.tsx:10-15 — loading.tsx가 있으면 page 안 notFound()는 200으로 나간다 → 레이아웃에서 한 번 더
export default async function ReservesLayout({ children }: { children: ReactNode }) {
  const { viewer } = await requireSession();
  const [canViewPnl, reserveShown] = await Promise.all([can(viewer, "pnl", "view"), visible(viewer, "reserve.amount")]);
  if (!canViewPnl || !reserveShown) notFound();
  return children;
}
```
**복사할 것:** `[projectId]/layout.tsx`에서 `can(pnl) ∧ 행 범위 ∧ pnl.amount` 판정 → 404, 페이지도 스스로 재판정. 근거 문서 id는 URL 입력이 아니라 그 프로젝트 근거 목록에서만 고른다(IDOR). 행 범위 밖 프로젝트는 존재를 알리지 않는 404.

### `app/(app)/projects/[id]/page.tsx` (S1 수정)
**Analog:** 자기 자신 `:172`(`canSeeAmount ∧ can(viewer, "pnl", "view")` → `loadProjectProfit`). `loadProjectProfit` 호출을 새 로더(`domain/pnl/load.ts`, id 하나)로 교체하고 렌더는 `quote-table.tsx:3828-3860`의 `profit.kind === "ok"` / `unavailable`(`계산 불가 · {이유}`) 분기 패턴을 `PnlNumbers`로 옮긴다. 영향 시험: `test/integration/print-settlement.test.ts:75-81`(`profit.basisKrw - doc.executionTotalKrw === profit.profitKrw`), `test/unit/domain/project-profit-summary.test.ts`.

### `test/integration/pnl-*.test.ts` (통합 + 픽스처)
**Analog:** `test/integration/print-settlement.test.ts:1-45` + `test/integration/fixtures/settlements.ts:1-40`
```typescript
import { seedMasterData } ... // 파일마다 setup 규약은 test/integration/setup.ts(skipDbReset)
import { setupSettlementProject, extendToInProgress, SETTLEMENT_LINES } from "./fixtures/settlements";
import { addApprovedRevision, setupApprovedProject, setupExpenseProject, submitReadyDraft } from "./fixtures/expenses";
import { makePerson, orgUnitIdByName, teamIdByName } from "./approvals-fixtures";
import { approveDocument } from "@/domain/approvals";
import { SYSTEM_VIEWER, type Viewer } from "@/domain/viewer";
```
**복사할 것:** 사람 · 프로젝트 · 견적 줄 · 상태를 도메인 함수로만 만든다(SQL 직접 삽입 금지), 기대값은 상수 `SETTLEMENT_LINES`에서 테스트가 더해 만든다, 머리 주석에 요구 ID(PL-0x). 필수 케이스(RESEARCH): 목록 합계 = 상세 합계, 2차수 프로젝트 계보, 승인 → 되돌리기 → 재승인(행 둘 · 최신 round), 좁은 범위 계정이 승인해도 스냅샷 동일, 승인 뒤 설정 변경 비소급, 스냅샷 없는 완료 프로젝트의 「고정 전」. 새 픽스처는 `fixtures/pnl.ts`로 두고 `fixtures/settlements.ts`/`expenses.ts`를 조립.

### `test/e2e/pnl.spec.ts` · `mobile-pnl.spec.ts`
**Analog:** `test/e2e/reserves.spec.ts:1-30`(임시 계급 + `afterEach`에서 `setRoleArchived`, `createFixtureUser`, `loginAsSysadmin`, `checkPrinciples`) · `test/e2e/mobile-projects-budget.spec.ts:1-25`(폰 375, 설정 값을 끝에 원복)
```typescript
import { test, expect } from "@playwright/test";
import { createFixtureUser } from "./fixtures";
import { checkPrinciples } from "./principles-check";
const testRoleIds: string[] = [];
test.afterEach(async () => { for (const id of testRoleIds.splice(0)) await setRoleArchived(SYSTEM_VIEWER, id, true); });
```
**복사할 것:** 파일명 `기능.spec.ts` / 폰은 `mobile-기능.spec.ts`(`mobile-projects-budget.spec.ts`, `mobile-projects-error.spec.ts` 꼴), 머리 주석에 SC 번호 · 375 폭 · 가로 넘침 없음, 계급은 임시로 만들고 끝에 보관 처리(공용 계급 권한을 바꾸지 않는다), `upsertPermission`/`upsertVisibility`로 pnl 보기 · `pnl.amount` 노출을 켜고 끈다. 판정은 `CI=true` DOM 실측(스크린샷 육안 금지). 320 폭 가드: `test/e2e/mobile-320-no-overflow.spec.ts` 목록에 `/pnl` 추가 여부 확인.

### `test/unit/pnl/no-company-names.test.ts` (PL-07 정적 스캔)
**Analog:** `test/unit/fund-bypass-scan.test.ts:1-40`
```typescript
import { readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
const ROOT = process.cwd();
const SCAN_DIRS = ["app", "domain", "lib", "repositories", "scripts"];
const MATRIX_IDENTIFIER_ALLOW: Record<string, string> = { "repositories/permissions.ts": "권한표 리포지토리 자체 …" };  // 파일 → 허용 사유
```
**복사할 것:** 허용표는 `Record<경로, 사유>`(사유 없는 허용 금지), 머리 주석에 무엇을 고정하고 어떻게 붉어지는지, `process.cwd()` 기준 상대 경로. 이 시험은 `SCAN_DIRS` 전체가 아니라 RESEARCH가 정한 새 파일 경로(`domain/pnl/**`, `repositories/pnl-*.ts`, `db/schema/project-pnl-snapshots.ts`, `app/(app)/pnl/**` 중 `reserves/` 제외, 손익 새 파일, 훅 파일 `domain/settlements/index.ts`)만 훑고 금지어(`PLANT8` 대소문자 무시, `경영관리`·`기획본부`·`기획1팀`, `role-ceo` 등 계급 id 리터럴, `findOrgUnitByName`)를 찾는다. 시험 파일 자신은 제외. 한계(주석 · 쪼갠 이름)를 머리 주석에 적는다.

## Shared Patterns

### 4계층 + viewer/tx 인자
**Source:** `repositories/expenses.ts:323`, `repositories/quote-line-links.ts:105` — `(viewer, ids, tx: DbOrTx = db)`; 범위를 안 거는 읽기는 `void viewer;`. **Apply to:** `pnl-reads.ts`, `pnl-snapshots.ts`, 로더 · 스냅샷.

### 권한은 키로, 값은 서버에서 가린다
**Source:** `app/(app)/pnl/reserves/layout.tsx:10-15` + `domain/settlements/dto.ts`(`registerDto`). **Apply to:** `/pnl`, `/pnl/[projectId]`, 프로젝트 상세 손익 블록. 메뉴 `pnl` + 정보 항목 + `projectRowScope` 만 쓰고 계급 id · 부서 이름 리터럴 금지(PL-07). 컴포넌트에서 조건부 렌더로 가리지 않는다.

### 훅 롤백 약속(fail-closed)
**Source:** `domain/settlements/index.ts:575-580` catch — 경고 로그(`documentId`/`projectId`/예외 이름만) 뒤 재던짐. **Apply to:** `takePnlSnapshot`.

### 머리 주석 + 시험 이름 규약
**Source:** 위 모든 analog — 파일 머리에 요구 ID · 결정 번호, 시험은 「조건 → 결과」 한국어, 금액은 `_` 구분 정수 원. **Apply to:** 모든 신규 파일.

### UI는 기존 부품 조립만
**Source:** `ui/list-screen/ListScreen`, `ui/table/StaticTable`, `ui/status-tag/StatusTag`+`status-map.ts`, `ui/num/Num`, `ui/list-empty/ListEmpty`, `ui/pagination`. **Apply to:** S1-S3. 새 색 · 토큰 금지(UI-SPEC), 숫자 표시는 `formatKrw`/`formatPercent`(`lib/format-number.ts`, 버림 1자리).

## No Analog Found

| File | Role | Data Flow | Reason |
|---|---|---|---|
| `app/(app)/pnl/[projectId]/page.tsx`(근거 내려가기 본문) | component | request-response | 읽기 전용 DetailScreen + 읽기 표 + 그룹 행(`groupBy`) 조합의 한 곳짜리 선례 없음. 위 부분 일치 두 개 + UI-SPEC S3 사용 |
| 메뉴 복귀(E1) `ui/shell/role-menu.ts`:65-66 | config | — | 2026-11-04 결정(리저브 진입점)을 번복하는 수정이라 선례 아닌 변경 대상. 열린 질문 Q1 사용자 결정 뒤 |

## 주의(planner용)
- 위험 경로: `db/schema/`·`db/migrations/`(스냅샷 표, 별도 PR · 사용자 머지), `domain/permissions/info-items.ts`(라벨 변경 시). `domain/settlements/index.ts` · `domain/pnl/` · `app/` 는 일반 경로.
- 마이그레이션 번호: 마지막 `0052_phase72_action_log_immutable`, 다음은 `0053`(main 병합 시 겹치면 지우고 `pnpm db:generate` 재생성).
- 한 웨이브에 스키마 바꾸는 플랜은 하나. `risk:` 태그 플랜(돈 · 결재 · 권한 · 마이그레이션) = Opus 실행자 + 독립 검토.

## Metadata
**Analog 검색 범위:** `domain/`, `repositories/`, `db/schema/`, `db/migrations/`, `app/(app)/pnl/`, `app/(app)/projects/[id]/`, `test/unit`, `test/integration`, `test/e2e`, `ui/shell/`
**확인한 파일:** 약 25개 · **추출일:** 2026-12-08

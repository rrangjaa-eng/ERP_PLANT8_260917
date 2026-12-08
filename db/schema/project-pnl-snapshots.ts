import { sql } from "drizzle-orm";
import { pgTable, text, integer, bigint, jsonb, timestamp, uuid, unique, index, check, foreignKey } from "drizzle-orm/pg-core";
import { users } from "./auth";
import { projects } from "./projects";
import { settlementApprovals } from "./settlement-approvals";

// 13-02(PL-04): 정산 승인 순간의 손익 숫자 — 승인 차수(round)마다 한 행. append-only — 앱은 insert · select만(13-10),
// DB 불변 트리거가 UPDATE · TRUNCATE를 늘 거부하고 DELETE는 전환 apply · 견본 purge(tx 설정, domain/cutover/tables.ts PURGE_FLAG_TABLES)만 받는다.
// 금액은 원 정수(공급가액). 수익률은 저장하지 않는다(profit ÷ basis로 읽는다). no_revision(견적 차수 없음)이면 금액 여덟 칸은 비어야 하고 basis_kind는 있어도 된다(13-01 PnlNoRevisionResult).
export const projectPnlSnapshots = pgTable(
  "project_pnl_snapshots",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id),
    // FK는 아래에 이름을 붙여 건다 — 자동 이름이 63바이트를 넘어 PostgreSQL이 잘라 낸다.
    settlementApprovalId: uuid("settlement_approval_id").notNull(),
    // 승인 순간의 approval_instances.current_round — 첫 제출이 1이다(domain/approvals submit).
    round: integer("round").notNull(),
    resultKind: text("result_kind").notNull(),
    basisKind: text("basis_kind"),
    basisKrw: bigint("basis_krw", { mode: "number" }),
    quoteKrw: bigint("quote_krw", { mode: "number" }),
    expectedCostKrw: bigint("expected_cost_krw", { mode: "number" }),
    confirmedCostKrw: bigint("confirmed_cost_krw", { mode: "number" }),
    costProvenKrw: bigint("cost_proven_krw", { mode: "number" }),
    costApprovedKrw: bigint("cost_approved_krw", { mode: "number" }),
    costEstimatedKrw: bigint("cost_estimated_krw", { mode: "number" }),
    profitKrw: bigint("profit_krw", { mode: "number" }),
    uncomputableCount: integer("uncomputable_count").notNull(),
    excludedKrw: bigint("excluded_krw", { mode: "number" }).notNull(),
    // 줄 트레이스 · 줄 없는 문서 · 계산 불가 사유 — 승인 뒤 근거 내려가기의 원천.
    trace: jsonb("trace").notNull(),
    formulaVersion: integer("formula_version").notNull(),
    takenAt: timestamp("taken_at").notNull().defaultNow(),
    takenBy: text("taken_by")
      .notNull()
      .references(() => users.id),
  },
  (table) => [
    foreignKey({ name: "project_pnl_snapshots_settlement_approval_id_fk", columns: [table.settlementApprovalId], foreignColumns: [settlementApprovals.id] }),
    unique("project_pnl_snapshots_settlement_round_key").on(table.settlementApprovalId, table.round),
    index("project_pnl_snapshots_project_idx").on(table.projectId),
    check("project_pnl_snapshots_result_kind_check", sql`${table.resultKind} IN ('ok','no_revision')`),
    check("project_pnl_snapshots_basis_kind_check", sql`${table.basisKind} IS NULL OR ${table.basisKind} IN ('quote','issued')`),
    check("project_pnl_snapshots_round_check", sql`${table.round} >= 1`),
    check("project_pnl_snapshots_uncomputable_count_check", sql`${table.uncomputableCount} >= 0`),
    // ok면 금액 칸이 모두 있고 굳기 항등식(확정 = 증빙 · 예상 = 세 금액 합)과 수익금 = 기준 − 확정 비용이 맞는다.
    check(
      "project_pnl_snapshots_ok_amounts_check",
      sql`${table.resultKind} <> 'ok' OR (
        ${table.basisKind} IS NOT NULL
        AND ${table.basisKrw} IS NOT NULL AND ${table.quoteKrw} IS NOT NULL
        AND ${table.expectedCostKrw} IS NOT NULL AND ${table.confirmedCostKrw} IS NOT NULL
        AND ${table.costProvenKrw} IS NOT NULL AND ${table.costApprovedKrw} IS NOT NULL
        AND ${table.costEstimatedKrw} IS NOT NULL AND ${table.profitKrw} IS NOT NULL
        AND ${table.confirmedCostKrw} = ${table.costProvenKrw}
        AND ${table.expectedCostKrw} = ${table.costProvenKrw} + ${table.costApprovedKrw} + ${table.costEstimatedKrw}
        AND ${table.profitKrw} = ${table.basisKrw} - ${table.confirmedCostKrw}
      )`,
    ),
    // ok가 아니면(no_revision) 금액 여덟 칸이 모두 NULL — 13-01 PnlNoRevisionResult가 숫자 칸을 전부 null로 정한다.
    // basis_kind는 DTO가 값을 싣기에 묶지 않는다. uncomputable_count · excluded_krw는 금액 결과가 아니라 계산 불가 집계라 NOT NULL 그대로다.
    check(
      "project_pnl_snapshots_non_ok_amounts_check",
      sql`${table.resultKind} = 'ok' OR (
        ${table.basisKrw} IS NULL AND ${table.quoteKrw} IS NULL
        AND ${table.expectedCostKrw} IS NULL AND ${table.confirmedCostKrw} IS NULL
        AND ${table.costProvenKrw} IS NULL AND ${table.costApprovedKrw} IS NULL
        AND ${table.costEstimatedKrw} IS NULL AND ${table.profitKrw} IS NULL
      )`,
    ),
  ],
);

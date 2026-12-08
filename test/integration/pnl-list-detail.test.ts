import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { db } from "@/db/client";
import { expenses } from "@/db/schema";
import { loadProjectPnl } from "@/domain/pnl/load";
import { SYSTEM_VIEWER } from "@/domain/viewer";
import { setupExpenseProject } from "./fixtures/expenses";
import { approvedExpenseWithEvidence } from "./fixtures/payments";

// 13-01(PL-01 · PL-02 · PL-05 · PL-06) — 손익 두 입구(상세 loadProjectProfit 대체 loadProjectPnl · /pnl 목록 loadPnlList)가
// 같은 순수 함수(computeProjectPnl)로 같은 숫자를 주는지 고정한다. 수익금 = 매출 기준 − 확정 비용(사용자 카드 2026-12-08, 결정 U2).

// setupExpenseProject의 견적 줄 셋 — 견적가 = 실행가 + 1,000,000(픽스처 unitPrice).
const LINE_EXECUTION = { withVendor: 12_400_000, noVendor: 3_000_000, split: 10_000_000 } as const;
const QUOTE_TOTAL = LINE_EXECUTION.withVendor + LINE_EXECUTION.noVendor + LINE_EXECUTION.split + 3 * 1_000_000;

async function supplyOf(expenseId: string): Promise<number> {
  const [row] = await db.select({ supply: expenses.supplyAmountKrw }).from(expenses).where(eq(expenses.id, expenseId));
  if (row?.supply === null || row?.supply === undefined) throw new Error("공급가 없음");
  return row.supply;
}

describe("상세 손익 한 길(13-01 Task 1)", () => {
  it("승인 지출결의(살아 있는 증빙) 하나 → 확정 비용 = 그 공급가, 수익금 = 매출 기준 − 확정 비용", async () => {
    const fx = await setupExpenseProject();
    const approved = await approvedExpenseWithEvidence(fx);
    const supply = await supplyOf(approved.expenseId);

    const pnl = await loadProjectPnl(SYSTEM_VIEWER, fx.projectId);

    expect(pnl).not.toBeNull();
    if (!pnl) return;
    expect(pnl.quoteKrw).toBe(QUOTE_TOTAL);
    expect(pnl.basisKind).toBe("quote");
    expect(pnl.basisKrw).toBe(QUOTE_TOTAL);
    expect(pnl.confirmedCostKrw).toBe(supply);
    expect(pnl.costByTier?.proven).toBe(supply);
    // 문서가 없는 두 줄은 실행가 추정으로 예상 비용에 들어간다.
    expect(pnl.expectedCostKrw).toBe(supply + LINE_EXECUTION.noVendor + LINE_EXECUTION.split);
    expect(pnl.profitKrw).toBe(QUOTE_TOTAL - supply);
    expect(pnl.profitKrw).toBe((pnl.basisKrw ?? 0) - (pnl.confirmedCostKrw ?? 0));
  });
});

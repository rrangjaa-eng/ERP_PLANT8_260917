import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { db, pool } from "@/db/client";
import { expenses } from "@/db/schema";
import { SYSTEM_VIEWER } from "@/domain/viewer";
import { lockPnlSourcesForShare } from "@/repositories/pnl-snapshots";
import { setupExpenseProject } from "./fixtures/expenses";
import { approvedExpenseWithEvidence, approvedExpenseWithoutEvidence } from "./fixtures/payments";
import { inRolledBackTx } from "./fixtures/pnl-snapshot";
import { linkCardUsage } from "./fixtures/settlements";

// /review R2(Phase 13 페이즈 게이트 · 적대 F4) — 스냅샷 전 공유 잠금은 손익 읽기(readPnlBatch: 견적 줄 → 차수 → 프로젝트)와 같은 집합이어야 한다.
// expenses.project_id는 비어 있을 수 있다(nullable) — 줄로 읽히는 지출결의가 잠금에서 빠지면 동시 변경이 굳은 값과 어긋날 수 있다.

const LOCKABLE = { expense: "expenses", card: "corp_card_usages" } as const;

// 다른 연결에서 FOR UPDATE NOWAIT — 공유 잠금이 걸려 있으면 55P03(lock_not_available).
async function lockedElsewhere(kind: keyof typeof LOCKABLE, id: string): Promise<boolean> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(`SELECT id FROM ${LOCKABLE[kind]} WHERE id = $1 FOR UPDATE NOWAIT`, [id]);
    return false;
  } catch (error) {
    if ((error as { code?: string }).code === "55P03") return true;
    throw error;
  } finally {
    await client.query("ROLLBACK");
    client.release();
  }
}

describe("스냅샷 전 공유 잠금 — 읽는 집합과 같은 집합(/review R2)", () => {
  it("project_id가 빈 지출결의도 그 견적 줄로 잠근다 · 청크 크기 1이어도 줄 둘의 지출결의 · 카드가 모두 잠긴다", async () => {
    const fx = await setupExpenseProject();
    const linked = await approvedExpenseWithEvidence(fx, fx.lines.withVendor);
    const detached = await approvedExpenseWithoutEvidence(fx, fx.lines.split);
    const cardId = await linkCardUsage(fx.pm, fx.lines.noVendor);
    await db.update(expenses).set({ projectId: null }).where(eq(expenses.id, detached.expenseId));

    const locked = await inRolledBackTx(async (tx) => {
      await lockPnlSourcesForShare(SYSTEM_VIEWER, fx.projectId, tx, 1);
      return {
        linked: await lockedElsewhere("expense", linked.expenseId),
        detached: await lockedElsewhere("expense", detached.expenseId),
        card: await lockedElsewhere("card", cardId),
      };
    });

    expect(locked).toEqual({ linked: true, detached: true, card: true });
  }, 120_000);
});

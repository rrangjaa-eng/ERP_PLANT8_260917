import { describe, expect, it, vi } from "vitest";
import { loadPnlEvidence } from "@/domain/pnl/evidence";
import { SYSTEM_VIEWER } from "@/domain/viewer";
import { setupExpenseProject } from "./fixtures/expenses";
import { approvedExpenseWithEvidence, approvedExpenseWithoutEvidence } from "./fixtures/payments";
import { linkCardUsage } from "./fixtures/settlements";

// /review R1(Phase 13 페이즈 게이트) — 근거 화면이 보이는 문서 id 전부를 listPnlDocDetails 한 번에 넘기면 PNL_READ_CHUNK(1000)를 넘는
// 프로젝트에서 RangeError로 화면이 영구 오류가 된다. 청크 크기를 주입(loadPnlList deps.chunkSize와 같은 꼴)해 상한보다 많은 문서를 흉내 낸다.

const calls = vi.hoisted(() => [] as { expenseIds: number; cardIds: number }[]);

vi.mock("@/repositories/pnl-reads", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/repositories/pnl-reads")>();
  return {
    ...actual,
    listPnlDocDetails: async (...args: Parameters<typeof actual.listPnlDocDetails>) => {
      calls.push({ expenseIds: args[1].expenseIds.length, cardIds: args[1].cardIds.length });
      return actual.listPnlDocDetails(...args);
    },
  };
});

describe("근거 화면 문서 상세 — 청크로 나눠 읽는다(/review R1)", () => {
  it("청크 크기 1 · 지출결의 둘 · 카드 하나 — 한 번에 청크 크기를 넘겨 넘기지 않고, 그룹 · 행(거래처 포함)은 한 번에 읽은 것과 같다", async () => {
    const fx = await setupExpenseProject();
    await approvedExpenseWithEvidence(fx, fx.lines.withVendor);
    await approvedExpenseWithoutEvidence(fx, fx.lines.split);
    await linkCardUsage(fx.pm, fx.lines.noVendor);

    const whole = await loadPnlEvidence(SYSTEM_VIEWER, fx.projectId);
    if (!whole) throw new Error("근거 화면 없음");
    expect(whole.groups.flatMap((group) => group.rows ?? []).filter((row) => row.kind !== "line")).toHaveLength(3);

    calls.length = 0;
    const split = await loadPnlEvidence(SYSTEM_VIEWER, fx.projectId, {}, { chunkSize: 1 });
    expect(calls.reduce((sum, call) => sum + call.expenseIds, 0)).toBe(2);
    expect(calls.reduce((sum, call) => sum + call.cardIds, 0)).toBe(1);
    for (const call of calls) {
      expect(call.expenseIds).toBeLessThanOrEqual(1);
      expect(call.cardIds).toBeLessThanOrEqual(1);
    }
    expect(split?.groups).toEqual(whole.groups);
  }, 120_000);
});

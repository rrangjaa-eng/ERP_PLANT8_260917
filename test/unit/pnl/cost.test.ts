import { describe, expect, it } from "vitest";
import {
  accumulatePnlTotals,
  computeProjectPnl,
  emptyPnlTotals,
  excludedCount,
  profitRatePctOf,
  uncomputableCount,
  type PnlDocInput,
  type PnlInput,
  type PnlLineInput,
  type PnlOkResult,
  type PnlResult,
} from "@/domain/pnl/cost";

// 13-01(PL-01 · PL-02 · PL-05 · PL-06) — 손익 한 식의 규칙을 DB 없이 고정한다. 모든 사례가 항등식(증빙 확정 + 승인됨 + 실행가 추정 =
// 예상 비용, 확정 비용 = 증빙 확정)을 함께 단언한다. 수익금 = 매출 기준 − 확정 비용(사용자 카드 2026-12-08 U2).
// 260907과 다른 알려진 차이 둘(발행 0건 완료 = 견적 기준 수익률, 확정 비용 0 = 100.0%)을 결정 P4로 고정한다.

const PROJECT: PnlInput["project"] = { status: "in_progress", issuedCount: 0, issuedSumKrw: 0, hasCurrentRevision: true };

function line(id: string, over: Partial<PnlLineInput> = {}): PnlLineInput {
  return { id, no: 1, label: `줄 ${id}`, kind: "quote", cancelled: false, quoteAmountKrw: 0, executionAmountKrw: 0, sourceExpense: null, ...over };
}

function doc(id: string, over: Partial<PnlDocInput> = {}): PnlDocInput {
  return { id, kind: "expense", number: `E-${id}`, currentLineId: null, amountKrw: 0, hasEvidence: false, ...over };
}

function expectIdentity(result: PnlResult): void {
  if (result.kind !== "ok") return;
  expect(result.costByTier.proven + result.costByTier.approved + result.costByTier.estimated).toBe(result.expectedCostKrw);
  expect(result.confirmedCostKrw).toBe(result.costByTier.proven);
  expect(result.profitKrw).toBe(result.basisKrw - result.confirmedCostKrw);
}

function run(lines: PnlLineInput[], docs: PnlDocInput[] = [], project: Partial<PnlInput["project"]> = {}): PnlResult {
  const result = computeProjectPnl({ project: { ...PROJECT, ...project }, lines, docs });
  expectIdentity(result);
  return result;
}

function ok(result: PnlResult): PnlOkResult {
  if (result.kind !== "ok") throw new Error(`ok 결과가 아님: ${result.kind}`);
  return result;
}

describe("computeProjectPnl — 줄 비용 규칙(PL-02)", () => {
  it("계보 — 앞 차수 줄에 붙은 승인 문서(currentLineId = 현재 줄)가 현재 줄 비용에 들어간다", () => {
    const result = ok(run([line("L2", { quoteAmountKrw: 1_200_000, executionAmountKrw: 1_000_000 })], [doc("D1", { currentLineId: "L2", amountKrw: 900_000, hasEvidence: true })]));
    expect(result.lines[0]?.costKrw).toBe(900_000);
    expect(result.confirmedCostKrw).toBe(900_000);
    expect(result.uncomputable).toEqual([]);
  });

  it("줄 없는 문서 — 현재 차수에 닿지 않는 승인 문서는 합계에서 빠지고 ORPHAN_DOC 건수 · 금액으로 드러난다", () => {
    const result = ok(run([line("L1", { quoteAmountKrw: 1_200_000, executionAmountKrw: 1_000_000 })], [doc("D1", { currentLineId: null, amountKrw: 700_000, hasEvidence: true })]));
    expect(result.expectedCostKrw).toBe(1_000_000);
    expect(result.confirmedCostKrw).toBe(0);
    expect(result.uncomputable).toEqual([{ code: "ORPHAN_DOC", count: 1, amountKrw: 700_000 }]);
    expect(result.orphanDocs).toEqual([{ docId: "D1", kind: "expense", number: "E-D1", amountKrw: 700_000, tier: "proven" }]);
  });

  it("금액 없는 문서 — 승인 문서 금액 null은 합계에서 빠지고 MISSING_AMOUNT(금액 null)로 드러나며 그 줄은 실행가 추정으로 남는다", () => {
    const result = ok(run([line("L1", { quoteAmountKrw: 1_200_000, executionAmountKrw: 1_000_000 })], [doc("D1", { currentLineId: "L1", amountKrw: null, hasEvidence: true })]));
    expect(result.uncomputable).toEqual([{ code: "MISSING_AMOUNT", count: 1, amountKrw: null }]);
    expect(result.costByTier).toEqual({ proven: 0, approved: 0, estimated: 1_000_000 });
  });

  it("부분 집행 — 실행가 1,000,000 · 문서 600,000이면 줄 비용은 문서 합 600,000(결정 R4)", () => {
    const result = ok(run([line("L1", { executionAmountKrw: 1_000_000 })], [doc("D1", { currentLineId: "L1", amountKrw: 600_000 })]));
    expect(result.lines[0]?.costKrw).toBe(600_000);
    expect(result.costByTier).toEqual({ proven: 0, approved: 600_000, estimated: 0 });
  });

  it("취소 줄 — 문서가 없으면 비용 0 · 트레이스 행 없음, 있으면 문서 합(결정 R7)", () => {
    const without = ok(run([line("L1", { cancelled: true, executionAmountKrw: 1_000_000 })]));
    expect(without.expectedCostKrw).toBe(0);
    expect(without.lines[0]?.docs).toEqual([]);
    const withDoc = ok(run([line("L1", { cancelled: true, executionAmountKrw: 1_000_000 })], [doc("D1", { currentLineId: "L1", amountKrw: 400_000, hasEvidence: true })]));
    expect(withDoc.expectedCostKrw).toBe(400_000);
    expect(withDoc.confirmedCostKrw).toBe(400_000);
  });

  it.each([
    { name: "문서 없는 조정 줄 → 승인됨", over: { kind: "adjustment" as const }, tier: "approved" as const },
    { name: "대납 세금 조정 줄(원 지출결의 증빙 있음) → 증빙 확정", over: { kind: "adjustment" as const, sourceExpense: { hasEvidence: true } }, tier: "proven" as const },
    { name: "대납 세금 조정 줄(원 지출결의 증빙 없음) → 승인됨", over: { kind: "adjustment" as const, sourceExpense: { hasEvidence: false } }, tier: "approved" as const },
    { name: "문서 없는 견적 외 줄 → 실행가 추정", over: { kind: "out_of_quote" as const }, tier: "estimated" as const },
    { name: "문서 없는 수수료 줄 → 실행가 추정", over: { kind: "commission" as const }, tier: "estimated" as const },
    { name: "문서 없는 견적 줄 → 실행가 추정", over: { kind: "quote" as const }, tier: "estimated" as const },
  ])("줄 종류별 굳기 — $name(결정 R6)", ({ over, tier }) => {
    const result = ok(run([line("L1", { executionAmountKrw: 80_000, ...over })]));
    expect(result.lines[0]?.byTier[tier]).toBe(80_000);
    expect(result.lines[0]?.docs).toEqual([{ docId: null, kind: "line", number: null, amountKrw: 80_000, tier }]);
  });

  it("한 줄 섞임 — 증빙 있는 문서 300,000 + 없는 문서 200,000 → 증빙 확정 300,000 · 승인됨 200,000", () => {
    const result = ok(
      run(
        [line("L1", { executionAmountKrw: 600_000 })],
        [doc("D1", { currentLineId: "L1", amountKrw: 300_000, hasEvidence: true }), doc("D2", { kind: "card", number: "K-2", currentLineId: "L1", amountKrw: 200_000 })],
      ),
    );
    expect(result.lines[0]?.byTier).toEqual({ proven: 300_000, approved: 200_000, estimated: 0 });
    expect(result.lines[0]?.costKrw).toBe(500_000);
  });

  it("음수 조정 줄 — 실행가 −50,000(문서 없음)의 부호가 보존된다", () => {
    const result = ok(run([line("L1", { kind: "adjustment", executionAmountKrw: -50_000 })]));
    expect(result.expectedCostKrw).toBe(-50_000);
    expect(result.costByTier.approved).toBe(-50_000);
  });

  it("문서 없는 줄 행 — 취소 안 된 문서 없는 줄마다 kind line 행 하나(금액 = 실행가), 취소된 문서 없는 줄은 행이 없다", () => {
    const result = ok(run([line("L1", { executionAmountKrw: 10_000 }), line("L2", { cancelled: true, executionAmountKrw: 20_000 })]));
    expect(result.lines.map((trace) => trace.docs.length)).toEqual([1, 0]);
    expect(result.lines[0]?.docs[0]).toEqual({ docId: null, kind: "line", number: null, amountKrw: 10_000, tier: "estimated" });
  });
});

describe("computeProjectPnl — 매출 기준 · 수익금 · 수익률(PL-05 · U2)", () => {
  it("수익금 = 매출 기준 − 확정 비용 — 예상 비용이 달라도 확정 비용만 뺀다", () => {
    const result = ok(
      run(
        [line("L1", { quoteAmountKrw: 1_000_000, executionAmountKrw: 500_000 }), line("L2", { quoteAmountKrw: 500_000, executionAmountKrw: 300_000 })],
        [doc("D1", { currentLineId: "L1", amountKrw: 400_000, hasEvidence: true })],
      ),
    );
    expect(result.expectedCostKrw).toBe(700_000);
    expect(result.confirmedCostKrw).toBe(400_000);
    expect(result.profitKrw).toBe(1_500_000 - 400_000);
  });

  it("발행 기준 — 정산 중 · 발행 1건이면 매출 기준 = 발행 공급가 합", () => {
    const result = ok(run([line("L1", { quoteAmountKrw: 1_000_000 })], [], { status: "settling", issuedCount: 1, issuedSumKrw: 900_000 }));
    expect(result.basisKind).toBe("issued");
    expect(result.basisKrw).toBe(900_000);
    expect(result.quoteKrw).toBe(1_000_000);
  });

  it("발행 0건 완료 — 견적 기준 수익률이 나온다(결정 P4 — 260907은 비움)", () => {
    const result = ok(run([line("L1", { quoteAmountKrw: 1_000_000, executionAmountKrw: 800_000 })], [], { status: "completed", issuedCount: 0 }));
    expect(result.basisKind).toBe("quote");
    expect(result.profitRatePct).toBe(100);
  });

  it("확정 비용 0 · 기준 > 0 → 수익률 100(결정 P4 — 260907은 실행가 0이면 가림)", () => {
    const result = ok(run([line("L1", { quoteAmountKrw: 2_000_000, executionAmountKrw: 1_500_000 })]));
    expect(result.confirmedCostKrw).toBe(0);
    expect(result.profitRatePct).toBe(100);
  });

  it("기준 0 — 견적 기준이면 수익률 null · NO_BASIS 견적 없음, 수익금 = 0 − 확정 비용", () => {
    const result = ok(run([line("L1", { quoteAmountKrw: 0, executionAmountKrw: 100_000 })], [doc("D1", { currentLineId: "L1", amountKrw: 100_000, hasEvidence: true })]));
    expect(result.profitRatePct).toBeNull();
    expect(result.profitKrw).toBe(-100_000);
    expect(result.uncomputable).toEqual([{ code: "NO_BASIS", count: 1, amountKrw: null, reason: "견적 없음" }]);
  });

  it("기준 0 — 발행 기준이면 NO_BASIS 발행액 없음", () => {
    const result = ok(run([line("L1", { quoteAmountKrw: 1_000_000 })], [], { status: "settling", issuedCount: 1, issuedSumKrw: 0 }));
    expect(result.profitRatePct).toBeNull();
    expect(result.uncomputable).toEqual([{ code: "NO_BASIS", count: 1, amountKrw: null, reason: "발행액 없음" }]);
  });

  it("견적 차수 없음 — 프로젝트 전체 계산 불가(no_revision · NO_CURRENT_REVISION · 숫자 · weakestTier null)", () => {
    const result = run([], [], { hasCurrentRevision: false });
    expect(result.kind).toBe("no_revision");
    expect(result.uncomputable).toEqual([{ code: "NO_CURRENT_REVISION", count: 1, amountKrw: null }]);
    expect(result.expectedCostKrw).toBeNull();
    expect(result.profitKrw).toBeNull();
    expect(result.profitRatePct).toBeNull();
    expect(result.weakestTier).toBeNull();
  });

  it("수익률 단위 25 — 기준 1,000,000 · 확정 비용 750,000 → 25(0.25 아님), 기준 0이면 null(결정 P12)", () => {
    const result = ok(run([line("L1", { quoteAmountKrw: 1_000_000, executionAmountKrw: 750_000 })], [doc("D1", { currentLineId: "L1", amountKrw: 750_000, hasEvidence: true })]));
    expect(result.profitRatePct).toBe(25);
    expect(profitRatePctOf(250_000, 1_000_000)).toBe(25);
    expect(profitRatePctOf(1, 0)).toBeNull();
  });

  it("계산 불가 건수 — uncomputableCount는 모든 사유 합, excludedCount는 합계에서 빠진 것만(결정 P7)", () => {
    const result = run(
      [line("L1", { quoteAmountKrw: 0, executionAmountKrw: 10_000 })],
      [doc("D1", { currentLineId: null, amountKrw: 5_000 }), doc("D2", { currentLineId: "L1", amountKrw: null })],
    );
    expect(uncomputableCount(result)).toBe(3);
    expect(excludedCount(result)).toBe(2);
    expect(excludedCount(run([], [], { hasCurrentRevision: false }))).toBe(1);
  });
});

describe("computeProjectPnl — weakestTier(행의 존재로, 결정 R6 · P17)", () => {
  it("weakestTier 음수 — 음수 조정 줄 −50,000만(문서 없음) → approved", () => {
    expect(run([line("L1", { kind: "adjustment", executionAmountKrw: -50_000 })]).weakestTier).toBe("approved");
  });

  it("weakestTier 상쇄 — 조정 줄 +50,000과 −50,000 → approved", () => {
    const result = run([line("L1", { kind: "adjustment", executionAmountKrw: 50_000 }), line("L2", { kind: "adjustment", executionAmountKrw: -50_000 })]);
    expect(result.expectedCostKrw).toBe(0);
    expect(result.weakestTier).toBe("approved");
  });

  it("weakestTier 증빙만 — 증빙 있는 문서만 있으면 proven", () => {
    expect(run([line("L1", { executionAmountKrw: 100 })], [doc("D1", { currentLineId: "L1", amountKrw: 100, hasEvidence: true })]).weakestTier).toBe("proven");
  });

  it("weakestTier 행 없음 — 줄이 모두 취소 · 문서 없음이면 null", () => {
    const result = run([line("L1", { cancelled: true, executionAmountKrw: 100 })]);
    expect(result.weakestTier).toBeNull();
  });

  it("weakestTier 추정 — 문서 없는 견적 외 줄이 하나라도 있으면 estimated", () => {
    const result = run(
      [line("L1", { executionAmountKrw: 100 }), line("L2", { kind: "out_of_quote", executionAmountKrw: 10 })],
      [doc("D1", { currentLineId: "L1", amountKrw: 100, hasEvidence: true })],
    );
    expect(result.weakestTier).toBe("estimated");
  });
});

describe("accumulatePnlTotals — 목록 합계(결정 P7 · P11 · P18)", () => {
  it("합계 쌓기 — 견적 기준 + 발행 기준 결과의 칸을 더하고 no_revision은 칸에서 빠지되 excludedCount에 든다", () => {
    const quoteBased = run([line("L1", { quoteAmountKrw: 1_000_000, executionAmountKrw: 600_000 })]);
    const issuedBased = run([line("L1", { quoteAmountKrw: 2_000_000, executionAmountKrw: 900_000 })], [], { status: "settling", issuedCount: 1, issuedSumKrw: 1_500_000 });
    const noRevision = run([], [], { hasCurrentRevision: false });
    const totals = accumulatePnlTotals(emptyPnlTotals(), [quoteBased, issuedBased, noRevision]);
    expect(totals).toEqual({
      count: 3,
      quoteKrw: 3_000_000,
      basisKrw: 2_500_000,
      expectedCostKrw: 1_500_000,
      confirmedCostKrw: 0,
      profitKrw: 2_500_000,
      excludedCount: 1,
    });
  });

  it("안전 정수 — 칸 합이 Number.MAX_SAFE_INTEGER를 넘으면 RangeError", () => {
    const huge = run([line("L1", { quoteAmountKrw: Number.MAX_SAFE_INTEGER - 10, executionAmountKrw: 0 })]);
    expect(() => accumulatePnlTotals(emptyPnlTotals(), [huge, huge])).toThrow(RangeError);
  });
});

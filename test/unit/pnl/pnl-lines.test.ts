import { describe, expect, it } from "vitest";
import type { PnlSummaryDto } from "@/domain/pnl/access";
import {
  basisLine,
  changeLine,
  numberCells,
  orphanDocsLink,
  pnlLinks,
  rateBelowThreshold,
  reasonLines,
  tierLine,
  uncomputableCount,
  type PnlLineInput,
} from "@/app/(app)/pnl/_components/pnl-lines";

// 13-03 S1 — 손익 블록 줄 글자는 순수 함수가 만든다(UI-SPEC §S1 · Copywriting). 수익금 = 매출 기준 − 확정 비용(결정 U2),
// 줄 1 순서 `견적 · 확정 비용 · 수익금 · 예상 비용`(결정 P18), 수익률 기준선 판정의 ÷100은 rateBelowThreshold 한 곳(결정 P12).

// UI-SPEC S1 예시 계산 — 견적 48,000,000 · 확정 22,400,000 · 승인됨 9,497,280 · 실행가 추정 4,000,000.
function dto(overrides: Partial<PnlLineInput> = {}): PnlLineInput {
  const base: PnlSummaryDto = {
    kind: "ok",
    formulaVersion: 1,
    basisKind: "quote",
    basisKrw: 48_000_000,
    quoteKrw: 48_000_000,
    expectedCostKrw: 35_897_280,
    confirmedCostKrw: 22_400_000,
    costByTier: { proven: 22_400_000, approved: 9_497_280, estimated: 4_000_000 },
    weakestTier: "estimated",
    profitKrw: 25_600_000,
    profitRatePct: (25_600_000 / 48_000_000) * 100,
    uncomputable: [],
    frozen: null,
    notFrozen: false,
    changedSinceFrozen: null,
  };
  return { ...base, ...overrides };
}

const NO_REVISION: PnlLineInput = dto({
  kind: "no_revision",
  basisKrw: null,
  quoteKrw: null,
  expectedCostKrw: null,
  confirmedCostKrw: null,
  costByTier: null,
  weakestTier: null,
  profitKrw: null,
  profitRatePct: null,
  uncomputable: [{ code: "NO_CURRENT_REVISION", count: 1 }],
});

describe("numberCells — 줄 1 칸 넷", () => {
  it("라벨 순서는 견적 · 확정 비용 · 수익금 · 예상 비용이고 수익금 칸에 수익률이 함께 있다", () => {
    const cells = numberCells(dto());
    expect(cells.map((cell) => cell.label)).toEqual(["견적", "확정 비용", "수익금", "예상 비용"]);
    expect(cells.map((cell) => cell.key)).toEqual(["quote", "confirmed", "profit", "expected"]);
    expect(cells[2]?.ratePct).toBeCloseTo(53.333, 2);
  });

  it("수익금은 DTO 값(매출 기준 − 확정 비용)을 그대로 — 예상 비용을 빼지 않는다", () => {
    const cells = numberCells(dto());
    expect(cells.find((cell) => cell.key === "profit")?.valueKrw).toBe(48_000_000 - 22_400_000);
    expect(cells.map((cell) => cell.valueKrw)).toEqual([48_000_000, 22_400_000, 25_600_000, 35_897_280]);
  });

  it("견적 차수 없음(no_revision)이면 네 값과 수익률이 모두 null(화면 —) — 상세는 404라 여기서 고정(E5)", () => {
    const cells = numberCells(NO_REVISION);
    expect(cells.map((cell) => cell.valueKrw)).toEqual([null, null, null, null]);
    expect(cells[2]?.ratePct).toBeNull();
  });
});

describe("basisLine — 기준 · 고정 줄", () => {
  it("견적 기준은 금액 없이 `공급가액 · 매출 기준 견적 합계`", () => {
    expect(basisLine(dto())).toBe("공급가액 · 매출 기준 견적 합계");
  });

  it("발행 기준은 발행 합계 금액을 적는다", () => {
    expect(basisLine(dto({ basisKind: "issued", basisKrw: 30_000_000 }))).toBe("공급가액 · 매출 기준 발행 합계 30,000,000");
  });

  it("완료인데 스냅샷이 없으면 ` · 고정 전`", () => {
    expect(basisLine(dto({ notFrozen: true }))).toBe("공급가액 · 매출 기준 견적 합계 · 고정 전");
  });

  it("고정이면 ` · 정산 승인 {YYYY-MM-DD} 고정`(13-10이 frozen을 채운다)", () => {
    expect(basisLine(dto({ frozen: { approvedOn: "2026-11-20" } }))).toBe("공급가액 · 매출 기준 견적 합계 · 정산 승인 2026-11-20 고정");
  });
});

describe("reasonLines — 계산 불가 이유 줄", () => {
  it("계산 불가 0건이면 줄 없음", () => {
    expect(reasonLines(dto(), null)).toEqual([]);
  });

  it("매출 기준 없음 — 견적 없음 / 발행액 없음", () => {
    expect(reasonLines(dto({ uncomputable: [{ code: "NO_BASIS", count: 1, reason: "견적 없음" }] }), null)).toEqual(["계산 불가 · 견적 없음"]);
    expect(reasonLines(dto({ uncomputable: [{ code: "NO_BASIS", count: 1, reason: "발행액 없음" }] }), null)).toEqual(["계산 불가 · 발행액 없음"]);
  });

  it("줄 없는 문서 — 금액 키가 있으면(근거 권한자) 금액, 담당 PM 없음", () => {
    const lines = reasonLines(dto({ uncomputable: [{ code: "ORPHAN_DOC", count: 2 }], orphanAmountKrw: 1_200_000 }), "박서연");
    expect(lines).toEqual(["계산 불가 · 현재 견적에 없는 줄의 문서 2건 · 1,200,000 합계 제외"]);
  });

  it("줄 없는 문서 — 금액 키가 없으면(B 또는 못 보는 문서가 섞인 C) 금액 없이 담당 PM", () => {
    const lines = reasonLines(dto({ uncomputable: [{ code: "ORPHAN_DOC", count: 2 }] }), "박서연");
    expect(lines).toEqual(["계산 불가 · 현재 견적에 없는 줄의 문서 2건 · 합계 제외 · 담당 PM 박서연"]);
    expect(lines.join("")).not.toMatch(/\d{1,3},\d{3}/);
  });

  it("줄 없는 문서 — 담당 PM 이름을 모르면 이름 꼬리 없음", () => {
    expect(reasonLines(dto({ uncomputable: [{ code: "ORPHAN_DOC", count: 1 }] }), null)).toEqual(["계산 불가 · 현재 견적에 없는 줄의 문서 1건 · 합계 제외"]);
  });

  it("금액 없는 문서", () => {
    expect(reasonLines(dto({ uncomputable: [{ code: "MISSING_AMOUNT", count: 3 }] }), null)).toEqual(["계산 불가 · 금액 없는 문서 3건 · 합계 제외"]);
  });

  it("견적 차수 없음(no_revision) → `계산 불가 · 견적 없음` 하나", () => {
    expect(reasonLines(NO_REVISION, null)).toEqual(["계산 불가 · 견적 없음"]);
  });

  it("사유가 여럿이면 사유별 한 줄씩", () => {
    const lines = reasonLines(
      dto({ uncomputable: [{ code: "NO_BASIS", count: 1, reason: "견적 없음" }, { code: "MISSING_AMOUNT", count: 1 }] }),
      null,
    );
    expect(lines).toEqual(["계산 불가 · 견적 없음", "계산 불가 · 금액 없는 문서 1건 · 합계 제외"]);
  });
});

describe("uncomputableCount — `계산 불가 N건`의 N", () => {
  it("사유별 건수의 합, 없으면 0", () => {
    expect(uncomputableCount(dto())).toBe(0);
    expect(uncomputableCount(dto({ uncomputable: [{ code: "ORPHAN_DOC", count: 2 }, { code: "MISSING_AMOUNT", count: 1 }] }))).toBe(3);
  });
});

describe("changeLine — 승인 이후 변경 줄(결정 P8)", () => {
  it("변경 없음(null)이면 줄 없음", () => {
    expect(changeLine(dto())).toBeNull();
  });

  it("금액 키가 없으면 낱말만", () => {
    expect(changeLine(dto({ changedSinceFrozen: {} }))).toEqual({ word: "승인 이후 변경 있음", rest: null });
  });

  it("금액 키가 있으면 ` · 지금 확정 비용 {금액}`", () => {
    expect(changeLine(dto({ changedSinceFrozen: { confirmedCostKrw: 21_200_000 } }))).toEqual({ word: "승인 이후 변경 있음", rest: "지금 확정 비용 21,200,000" });
  });
});

describe("tierLine — 굳기 줄 두 묶음(결정 P18)", () => {
  it("`승인됨` · `실행가 추정` 두 묶음이고 `증빙 확정`은 없다", () => {
    expect(tierLine(dto())).toEqual([
      { word: "승인됨", amountKrw: 9_497_280 },
      { word: "실행가 추정", amountKrw: 4_000_000 },
    ]);
  });

  it("0도 0으로 두 묶음이 늘 있다", () => {
    expect(tierLine(dto({ costByTier: { proven: 1_000, approved: 0, estimated: 0 } }))).toEqual([
      { word: "승인됨", amountKrw: 0 },
      { word: "실행가 추정", amountKrw: 0 },
    ]);
  });

  it("확정 비용 + 두 금액 = 예상 비용(항등식)", () => {
    const input = dto();
    const [approved, estimated] = tierLine(input);
    expect((input.confirmedCostKrw ?? 0) + (approved?.amountKrw ?? 0) + (estimated?.amountKrw ?? 0)).toBe(input.expectedCostKrw);
  });

  it("견적 차수 없음이면 금액 null(화면 —)", () => {
    expect(tierLine(NO_REVISION).map((tier) => tier.amountKrw)).toEqual([null, null]);
  });
});

describe("rateBelowThreshold — 백분율 DTO와 기준선(결정 P12 · Q11)", () => {
  it.each([
    [25, 30, true],
    [25, 25, false],
    [25, 15, false],
    [null, 30, false],
    [30, 30, false],
    [29.99, 30, true],
    [10, 15, true],
  ] as const)("(%s, %s) → %s", (pct, threshold, expected) => {
    expect(rateBelowThreshold(pct, threshold)).toBe(expected);
  });
});

// 13-06(PL-06 · PL-03 입구) — 근거 화면 주소 셋과 계산 불가 이유 줄 `문서 보기` 대상. reasonLines 반환 모양은 바꾸지 않는다.
describe("pnlLinks — 근거 화면 주소 셋(결정 P19)", () => {
  it("전체 · 증빙 확정 거름 · 계산 불가 그룹 앵커", () => {
    expect(pnlLinks("p1")).toEqual({ base: "/pnl/p1", proven: "/pnl/p1?tier=proven", uncomputable: "/pnl/p1#pnl-uncomputable" });
  });
});

describe("orphanDocsLink — 계산 불가 `문서 보기`(근거 보기 ∧ 줄 없는 문서 모두 보임)", () => {
  const orphan = { code: "ORPHAN_DOC" as const, count: 1 };
  const links = pnlLinks("p1");

  it("금액 키 있음 · links 있음 → 계산 불가 그룹 앵커", () => {
    expect(orphanDocsLink(dto({ uncomputable: [orphan], orphanAmountKrw: 9_000_000 }), links)).toEqual({ label: "문서 보기", href: "/pnl/p1#pnl-uncomputable" });
  });

  it("금액 키 있음 · links 없음 → null", () => {
    expect(orphanDocsLink(dto({ uncomputable: [orphan], orphanAmountKrw: 9_000_000 }))).toBeNull();
  });

  it("금액 키 없음(B, 또는 숨긴 문서가 섞인 C) · links 있음 → null", () => {
    expect(orphanDocsLink(dto({ uncomputable: [orphan] }), links)).toBeNull();
  });

  it("ORPHAN_DOC 사유 없음 → null", () => {
    expect(orphanDocsLink(dto({ uncomputable: [{ code: "MISSING_AMOUNT", count: 1 }], orphanAmountKrw: 9_000_000 }), links)).toBeNull();
  });

  it("reasonLines 반환 모양은 그대로(문자열 배열)", () => {
    expect(reasonLines(dto({ uncomputable: [orphan], orphanAmountKrw: 9_000_000 }), "박서연")).toEqual(["계산 불가 · 현재 견적에 없는 줄의 문서 1건 · 9,000,000 합계 제외"]);
  });
});

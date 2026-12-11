import { describe, expect, it } from "vitest";
import { profitCells, profitMarkLines } from "@/app/print/settlements/[id]/profit-cells";
import type { PnlSummaryDto } from "@/domain/pnl/access";

// 13-04(E4 · 결정 P1 · U2) — 정산서 손익 네 칸은 상세 S1과 같은 로더(loadProjectPnl)의 DTO를 글자로만 바꾼다(다시 세지 않는다).
// 라벨 넷 · 순서는 인쇄 계약 그대로이고 `확정 실행가` 칸 = 확정 비용. 계산 불가는 「계산 불가 · {이유}」(note — 12px),
// 「—」는 값이 없을 때(no_revision — 숫자 칸 null)만. 0은 「계산했더니 0」이라 null과 갈린다(/plan-eng-review N2).

function dto(overrides: Partial<PnlSummaryDto> = {}): PnlSummaryDto {
  return {
    kind: "ok",
    formulaVersion: 1,
    basisKind: "quote",
    basisKrw: 1_000_000,
    quoteKrw: 1_000_000,
    expectedCostKrw: 900_000,
    confirmedCostKrw: 700_000,
    costByTier: { proven: 700_000, approved: 100_000, estimated: 100_000 },
    weakestTier: "estimated",
    profitKrw: 300_000,
    profitRatePct: 30,
    uncomputable: [],
    frozen: null,
    notFrozen: false,
    changedSinceFrozen: null,
    ...overrides,
  };
}

describe("profitCells(PnlSummaryDto)", () => {
  it("ok면 네 칸이 매출 기준 · 확정 실행가(= 확정 비용) · 수익금 · 수익률 순서이고 note 칸이 없다", () => {
    expect(profitCells(dto())).toEqual([
      { label: "매출 기준", text: "1,000,000", note: false },
      { label: "확정 실행가", text: "700,000", note: false },
      { label: "수익금", text: "300,000", note: false },
      { label: "수익률", text: "30.0%", note: false },
    ]);
  });

  it("확정 실행가 칸은 예상 비용이 아니라 확정 비용이다", () => {
    const cells = profitCells(dto({ expectedCostKrw: 950_000, confirmedCostKrw: 640_000, profitKrw: 360_000, profitRatePct: 36 }));
    expect(cells[1]).toEqual({ label: "확정 실행가", text: "640,000", note: false });
  });

  it("수익금이 음수면 하이픈 마이너스다", () => {
    const cells = profitCells(dto({ confirmedCostKrw: 1_200_000, profitKrw: -200_000, profitRatePct: -20 }));
    expect(cells.map((cell) => cell.text)).toEqual(["1,000,000", "1,200,000", "-200,000", "-20.0%"]);
  });

  it("no_revision이면 매출 기준 · 확정 실행가는 「—」, 수익금 · 수익률은 「계산 불가 · 견적 없음」(note) — 0을 찍지 않는다", () => {
    const cells = profitCells(
      dto({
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
      }),
    );
    expect(cells).toEqual([
      { label: "매출 기준", text: "—", note: false },
      { label: "확정 실행가", text: "—", note: false },
      { label: "수익금", text: "계산 불가 · 견적 없음", note: true },
      { label: "수익률", text: "계산 불가 · 견적 없음", note: true },
    ]);
  });

  it("ok · 기준 0 · 확정 비용 0(진짜 0)이면 매출 기준 「0」 · 확정 실행가 「0」 — no_revision의 「—」와 다르다", () => {
    const cells = profitCells(
      dto({ basisKrw: 0, quoteKrw: 0, confirmedCostKrw: 0, profitKrw: 0, profitRatePct: null, uncomputable: [{ code: "NO_BASIS", count: 1, reason: "견적 없음" }] }),
    );
    expect(cells.slice(0, 2)).toEqual([
      { label: "매출 기준", text: "0", note: false },
      { label: "확정 실행가", text: "0", note: false },
    ]);
  });

  it("ok · 기준 0 · 발행액 없음 · 확정 비용 400,000이면 수익금은 값, 수익률만 「계산 불가 · 발행액 없음」(S1과 같은 판정)", () => {
    const cells = profitCells(
      dto({
        basisKind: "issued",
        basisKrw: 0,
        confirmedCostKrw: 400_000,
        profitKrw: -400_000,
        profitRatePct: null,
        uncomputable: [{ code: "NO_BASIS", count: 1, reason: "발행액 없음" }],
      }),
    );
    expect(cells).toEqual([
      { label: "매출 기준", text: "0", note: false },
      { label: "확정 실행가", text: "400,000", note: false },
      { label: "수익금", text: "-400,000", note: false },
      { label: "수익률", text: "계산 불가 · 발행액 없음", note: true },
    ]);
  });

  it("확정 비용 0 · 기준 1,000,000이면 수익률 100.0%", () => {
    const cells = profitCells(dto({ confirmedCostKrw: 0, profitKrw: 1_000_000, profitRatePct: 100 }));
    expect(cells.map((cell) => cell.text)).toEqual(["1,000,000", "0", "1,000,000", "100.0%"]);
  });
});

// /review R5(Phase 13 페이즈 게이트 · red-team) — 손익 칸은 승인 때 고정 값일 수 있는데(13-10) 위 금액 블록(실행가 합)은 지금 값이다.
// 칸 아래에 상세 S1과 같은 표지 줄(pnl-lines.ts basisLine · changeLine 글자 그대로)을 싣는다 — 새 문구 없음.
describe("profitMarkLines(PnlSummaryDto) — S1 기준 · 고정 줄 + 변경 줄", () => {
  it("진행 중(고정 아님 · 고정 전 아님)이면 기준 줄 하나", () => {
    expect(profitMarkLines(dto())).toEqual(["공급가액 · 매출 기준 견적 합계"]);
  });

  it("고정이면 ` · 정산 승인 {날짜} 고정`, 승인 뒤 바뀜이 없으면 변경 줄 없음", () => {
    expect(profitMarkLines(dto({ frozen: { approvedOn: "2026-12-10" } }))).toEqual(["공급가액 · 매출 기준 견적 합계 · 정산 승인 2026-12-10 고정"]);
  });

  it("완료인데 스냅샷이 없으면 ` · 고정 전`", () => {
    expect(profitMarkLines(dto({ basisKind: "issued", notFrozen: true }))).toEqual(["공급가액 · 매출 기준 발행 합계 1,000,000 · 고정 전"]);
  });

  it("고정 뒤 바뀌었으면 변경 줄 — 금액 키가 있으면 ` · 지금 확정 비용 {금액}`, 없으면 낱말만", () => {
    const frozen = { frozen: { approvedOn: "2026-12-10" } };
    expect(profitMarkLines(dto({ ...frozen, changedSinceFrozen: { confirmedCostKrw: 800_000 } }))[1]).toBe("승인 이후 변경 있음 · 지금 확정 비용 800,000");
    expect(profitMarkLines(dto({ ...frozen, changedSinceFrozen: {} }))[1]).toBe("승인 이후 변경 있음");
  });
});

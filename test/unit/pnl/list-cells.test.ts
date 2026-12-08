import { describe, expect, it } from "vitest";
import type { PnlListRowDto } from "@/domain/pnl/access";
import { basisTotalLabel, excludedText, pnlRowHref, toPnlTableRow, uncomputableTag } from "@/app/(app)/pnl/(list)/list-cells";

// 13-08(PL-02 · PL-03) — /pnl 목록 칸의 순수 함수. 굳기는 DTO weakestTier 그대로라 여기서 정하지 않는다(결정 R6 · P17).

const ROW: PnlListRowDto = {
  id: "p-1",
  number: "2026-001",
  name: "론칭 쇼케이스",
  status: "in_progress",
  clientName: "클라이언트",
  pmUserName: "박서연",
  kind: "ok",
  formulaVersion: 1,
  basisKind: "quote",
  basisKrw: 1_000_000,
  quoteKrw: 1_000_000,
  expectedCostKrw: 900_000,
  confirmedCostKrw: 0,
  costByTier: { proven: 0, approved: 0, estimated: 900_000 },
  weakestTier: "estimated",
  profitKrw: 1_000_000,
  profitRatePct: 100,
  uncomputable: [],
  frozen: null,
  notFrozen: false,
  changedSinceFrozen: null,
};

describe("pnlRowHref", () => {
  it("근거 보기(drillable)면 근거 화면 `/pnl/{id}`", () => {
    expect(pnlRowHref({ ...ROW, drillable: true })).toBe("/pnl/p-1");
  });

  it("drillable 키가 없으면 프로젝트 상세 `/projects/{id}`", () => {
    expect(pnlRowHref(ROW)).toBe("/projects/p-1");
  });

  it("id 없는 행(project.value 숨김)은 drillable이어도 null — 링크 없음(Codex r3 #2)", () => {
    const hidden: PnlListRowDto = { ...ROW, drillable: true };
    delete hidden.id;
    expect(pnlRowHref(hidden)).toBeNull();
  });
});

describe("uncomputableTag", () => {
  it("모든 사유 건수의 합(기준 없음 포함 — 결정 P7) → `계산 불가 N건`", () => {
    expect(
      uncomputableTag({
        uncomputable: [
          { code: "NO_BASIS", count: 1, reason: "발행액 없음" },
          { code: "ORPHAN_DOC", count: 2 },
        ],
      }),
    ).toBe("계산 불가 3건");
  });

  it("0건이면 null", () => {
    expect(uncomputableTag({ uncomputable: [] })).toBeNull();
  });
});

describe("excludedText", () => {
  it("합계에서 빠진 건수 → `계산 불가 N건 제외`", () => {
    expect(excludedText({ excludedCount: 2 })).toBe("계산 불가 2건 제외");
  });

  it("0이면 null", () => {
    expect(excludedText({ excludedCount: 0 })).toBeNull();
  });
});

describe("basisTotalLabel", () => {
  it("Σ매출 기준 ≠ Σ견적(발행 기준이 섞임)이면 `매출 기준 {Σ}`(결정 P18)", () => {
    expect(basisTotalLabel({ basisKrw: 2_500_000, quoteKrw: 3_000_000 })).toBe("매출 기준 2,500,000");
  });

  it("같으면 null — 같은 숫자를 두 번 쓰지 않는다", () => {
    expect(basisTotalLabel({ basisKrw: 3_000_000, quoteKrw: 3_000_000 })).toBeNull();
  });
});

describe("toPnlTableRow — 클라이언트 표에는 그리는 값만 보낸다(13-07 독립 검토 NOTE 3)", () => {
  it("열 열 개가 그리는 값과 링크 · 계산 불가 글자만 남고, 그리지 않는 키(번호 · 클라이언트 · 굳기 세 금액 · 사유 목록 · drillable)는 없다", () => {
    const row = toPnlTableRow({ ...ROW, drillable: true, uncomputable: [{ code: "ORPHAN_DOC", count: 1 }] }, 0);
    expect(row).toEqual({
      key: "p-1",
      name: "론칭 쇼케이스",
      href: "/pnl/p-1",
      pmUserName: "박서연",
      status: "in_progress",
      quoteKrw: 1_000_000,
      confirmedCostKrw: 0,
      profitKrw: 1_000_000,
      profitRatePct: 100,
      expectedCostKrw: 900_000,
      basisKind: "quote",
      weakestTier: "estimated",
      uncomputableTag: "계산 불가 1건",
    });
  });

  it("project.value 숨김 행은 프로젝트 칸 키가 없고(→ 화면 `—`) 키는 쪽 안 순번, 링크 없음", () => {
    const hidden: PnlListRowDto = { ...ROW };
    for (const key of ["id", "number", "name", "status", "clientName", "pmUserName"] as const) delete hidden[key];
    const row = toPnlTableRow(hidden, 3);
    expect(row.key).toBe("3");
    expect(row.href).toBeNull();
    expect("name" in row).toBe(false);
    expect("pmUserName" in row).toBe(false);
    expect("status" in row).toBe(false);
    expect(row.profitKrw).toBe(1_000_000);
  });
});

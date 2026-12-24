import { describe, expect, it } from "vitest";
import { applyTaxRule } from "@/domain/money/tax";
import { addHistorizedValue, cancelHistorizedValue, getSettingValue } from "@/domain/settings/registry";
import { TAX_VAT_RATE } from "@/domain/settings/keys";
import { SYSTEM_VIEWER } from "@/domain/viewer";
import { NOW_2026 } from "./approvals-fixtures";

// 세율이 저장 → 다시 읽기 → 계산까지 한 값으로 이어지는지 본다. 적용 시작일은 고정 시계보다 먼 미래라 정리(취소)할 수 있다.
const EFFECTIVE_FROM = "2031-03-03";
const AT = new Date(`${EFFECTIVE_FROM}T00:00:00Z`);
const CLOCK = { now: NOW_2026 };

describe("세율 bp 정수 계산", () => {
  it("세율 저장 → 다시 읽기 → 부가세 940억 반례 — 0.088 × 94,000,000,000 절사 = 8,272,000,000", async () => {
    await addHistorizedValue(SYSTEM_VIEWER, TAX_VAT_RATE, { effectiveFrom: EFFECTIVE_FROM, value: 0.088 }, CLOCK);
    try {
      const reread = await getSettingValue(TAX_VAT_RATE, { asOf: AT });
      expect(reread).toBe(0.088);
      const result = await applyTaxRule(
        94_000_000_000,
        { ruleKind: "vat_surcharge", roundingUnit: 1, roundingMethod: "truncate", minWithholdingAmount: 0, basisDate: "evidence_date" },
        { evidenceDate: AT, paymentDate: AT },
      );
      expect(result.vatKrw).toBe(8_272_000_000);
      expect(result.payableKrw).toBe(102_272_000_000);
    } finally {
      await cancelHistorizedValue(SYSTEM_VIEWER, TAX_VAT_RATE, EFFECTIVE_FROM, CLOCK);
    }
  });
});

import { and, eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { db } from "@/db/client";
import { settingsHistorized } from "@/db/schema";
import type { TaxRule } from "@/domain/code-tables/tax-rule";
import { applyTaxRule } from "@/domain/money/tax";
import { addHistorizedValue, cancelHistorizedValue, getSettingValue, setSettingValue } from "@/domain/settings/registry";
import { ImportValidationError, importSettings } from "@/domain/settings/export";
import {
  TAX_COMPANY_BORNE_METHOD,
  TAX_COMPANY_BORNE_RATE,
  TAX_ROUNDING_WITHHOLDING_UNIT,
  TAX_VAT_RATE,
  TAX_WITHHOLDING_BUSINESS_INCOME_RATE,
} from "@/domain/settings/keys";
import { SYSTEM_VIEWER } from "@/domain/viewer";
import { NOW_2026 } from "./approvals-fixtures";

// 세율이 저장 → 다시 읽기 → 계산까지 한 값으로 이어지는지 본다. 적용 시작일은 고정 시계보다 먼 미래라 정리(취소)할 수 있다.
const EFFECTIVE_FROM = "2031-03-03";
const AT = new Date(`${EFFECTIVE_FROM}T00:00:00Z`);
const CLOCK = { now: NOW_2026 };
const D1 = "2031-04-04";
const D2 = "2031-05-05";
const at = (date: string): Date => new Date(`${date}T00:00:00Z`);
const PRECISION_MESSAGE = "소수 넷째 자리까지만 가능 · 값 확인";
const ODD_RATE = 0.99999999999999;

const VAT_TRUNCATE: TaxRule = { ruleKind: "vat_surcharge", roundingUnit: 1, roundingMethod: "truncate", minWithholdingAmount: 0, basisDate: "evidence_date" };
const WITHHOLDING_TRUNCATE: TaxRule = { ruleKind: "withholding", roundingUnit: 10, roundingMethod: "truncate", minWithholdingAmount: 0, basisDate: "payment_date" };
const COMPANY_BORNE_TRUNCATE: TaxRule = { ruleKind: "company_borne", roundingUnit: 1, roundingMethod: "truncate", minWithholdingAmount: 0, basisDate: "payment_date" };

async function taxOn(date: string, supplyKrw: number, rule: TaxRule) {
  return applyTaxRule(supplyKrw, rule, { evidenceDate: at(date), paymentDate: at(date) });
}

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

  it("저장 경계 — 세율 0.99999999999999는 거절(「소수 넷째 자리까지만 가능 · 값 확인」), 0.088 · 0.9999는 통과", async () => {
    await expect(addHistorizedValue(SYSTEM_VIEWER, TAX_VAT_RATE, { effectiveFrom: D1, value: ODD_RATE }, CLOCK)).rejects.toThrow(PRECISION_MESSAGE);
    for (const value of [0.088, 0.9999]) {
      await addHistorizedValue(SYSTEM_VIEWER, TAX_VAT_RATE, { effectiveFrom: D1, value }, CLOCK);
      try {
        expect(await getSettingValue(TAX_VAT_RATE, { asOf: at(D1) })).toBe(value);
      } finally {
        await cancelHistorizedValue(SYSTEM_VIEWER, TAX_VAT_RATE, D1, CLOCK);
      }
    }
  });

  it("가져오기 경계 — 세율 0.99999999999999는 issues에 「값이 스키마를 만족하지 않습니다」", async () => {
    const payload = { schemaVersion: "1", exportedAt: NOW_2026.toISOString(), settings: { [TAX_VAT_RATE.key]: [{ effectiveFrom: D1, value: ODD_RATE }] } };
    const error = await importSettings(SYSTEM_VIEWER, payload, CLOCK).then(
      () => null,
      (caught: unknown) => caught,
    );
    expect(error).toBeInstanceOf(ImportValidationError);
    expect((error as ImportValidationError).issues).toContain(`'${TAX_VAT_RATE.key}'(${D1}) 값이 스키마를 만족하지 않습니다.`);
  });

  it("읽기 경계 — DB에 직접 들어간 0.99999999999999는 getSettingValue가 던지고 applyTaxRule이 값을 내지 않는다", async () => {
    // 앱에는 이 값을 넣는 길이 없다 — 옛 허용 오차로 저장된 값을 흉내 내려고 시험에서만 표에 직접 넣는다.
    await db.insert(settingsHistorized).values({ key: TAX_VAT_RATE.key, effectiveFrom: D1, value: ODD_RATE });
    try {
      await expect(getSettingValue(TAX_VAT_RATE, { asOf: at(D1) })).rejects.toThrow(PRECISION_MESSAGE);
      await expect(taxOn(D1, 1_000_000, VAT_TRUNCATE)).rejects.toThrow(PRECISION_MESSAGE);
    } finally {
      await db.delete(settingsHistorized).where(and(eq(settingsHistorized.key, TAX_VAT_RATE.key), eq(settingsHistorized.effectiveFrom, D1)));
    }
  });

  it("회사 대납 세율 0.9999 → bp 9999 gross-up(공급가 100,000 → 999,900,000), 1은 거절", async () => {
    await expect(addHistorizedValue(SYSTEM_VIEWER, TAX_COMPANY_BORNE_RATE, { effectiveFrom: D1, value: 1 }, CLOCK)).rejects.toThrow();
    await addHistorizedValue(SYSTEM_VIEWER, TAX_COMPANY_BORNE_RATE, { effectiveFrom: D1, value: 0.9999 }, CLOCK);
    await addHistorizedValue(SYSTEM_VIEWER, TAX_COMPANY_BORNE_METHOD, { effectiveFrom: D1, value: "gross_up" }, CLOCK);
    try {
      expect(await getSettingValue(TAX_COMPANY_BORNE_RATE, { asOf: at(D1) })).toBe(0.9999);
      expect((await taxOn(D1, 100_000, COMPANY_BORNE_TRUNCATE)).companyBorneKrw).toBe(999_900_000);
    } finally {
      await cancelHistorizedValue(SYSTEM_VIEWER, TAX_COMPANY_BORNE_METHOD, D1, CLOCK);
      await cancelHistorizedValue(SYSTEM_VIEWER, TAX_COMPANY_BORNE_RATE, D1, CLOCK);
    }
  });

  it("부가세율 값 바꾸면 결과 바뀜", async () => {
    await addHistorizedValue(SYSTEM_VIEWER, TAX_VAT_RATE, { effectiveFrom: D1, value: 0.1 }, CLOCK);
    await addHistorizedValue(SYSTEM_VIEWER, TAX_VAT_RATE, { effectiveFrom: D2, value: 0.088 }, CLOCK);
    try {
      expect(await getSettingValue(TAX_VAT_RATE, { asOf: at(D1) })).toBe(0.1);
      const first = (await taxOn(D1, 94_000_000_000, VAT_TRUNCATE)).vatKrw;
      expect(await getSettingValue(TAX_VAT_RATE, { asOf: at(D2) })).toBe(0.088);
      const second = (await taxOn(D2, 94_000_000_000, VAT_TRUNCATE)).vatKrw;
      expect(first).toBe(9_400_000_000);
      expect(second).toBe(8_272_000_000);
      expect(second).not.toBe(first);
    } finally {
      await cancelHistorizedValue(SYSTEM_VIEWER, TAX_VAT_RATE, D2, CLOCK);
      await cancelHistorizedValue(SYSTEM_VIEWER, TAX_VAT_RATE, D1, CLOCK);
    }
  });

  it("사업소득 원천징수 세율 값 바꾸면 결과 바뀜", async () => {
    const def = TAX_WITHHOLDING_BUSINESS_INCOME_RATE;
    await addHistorizedValue(SYSTEM_VIEWER, def, { effectiveFrom: D1, value: 0.033 }, CLOCK);
    await addHistorizedValue(SYSTEM_VIEWER, def, { effectiveFrom: D2, value: 0.03 }, CLOCK);
    try {
      expect(await getSettingValue(def, { asOf: at(D1) })).toBe(0.033);
      const first = (await taxOn(D1, 1_000_000, WITHHOLDING_TRUNCATE)).withholdingKrw;
      expect(await getSettingValue(def, { asOf: at(D2) })).toBe(0.03);
      const second = (await taxOn(D2, 1_000_000, WITHHOLDING_TRUNCATE)).withholdingKrw;
      expect(first).toBe(33_000);
      expect(second).toBe(30_000);
      expect(second).not.toBe(first);
    } finally {
      await cancelHistorizedValue(SYSTEM_VIEWER, def, D2, CLOCK);
      await cancelHistorizedValue(SYSTEM_VIEWER, def, D1, CLOCK);
    }
  });

  it("회사 대납 세율 값 바꾸면 결과 바뀜", async () => {
    // 단위 1 · 절사 · flat 기준(behavior 값) — 원천징수 절사 단위는 비이력 설정이라 이 시험 안에서만 1로 둔다(매 시험 초기화).
    await setSettingValue(SYSTEM_VIEWER, TAX_ROUNDING_WITHHOLDING_UNIT, 1);
    await addHistorizedValue(SYSTEM_VIEWER, TAX_COMPANY_BORNE_METHOD, { effectiveFrom: D1, value: "flat" }, CLOCK);
    await addHistorizedValue(SYSTEM_VIEWER, TAX_COMPANY_BORNE_RATE, { effectiveFrom: D1, value: 0.088 }, CLOCK);
    await addHistorizedValue(SYSTEM_VIEWER, TAX_COMPANY_BORNE_RATE, { effectiveFrom: D2, value: 0.033 }, CLOCK);
    try {
      expect(await getSettingValue(TAX_COMPANY_BORNE_RATE, { asOf: at(D1) })).toBe(0.088);
      const first = (await taxOn(D1, 100_100, COMPANY_BORNE_TRUNCATE)).companyBorneKrw;
      expect(await getSettingValue(TAX_COMPANY_BORNE_RATE, { asOf: at(D2) })).toBe(0.033);
      const second = (await taxOn(D2, 100_100, COMPANY_BORNE_TRUNCATE)).companyBorneKrw;
      expect(first).toBe(8_808);
      expect(second).toBe(3_303);
      expect(second).not.toBe(first);
    } finally {
      await cancelHistorizedValue(SYSTEM_VIEWER, TAX_COMPANY_BORNE_RATE, D2, CLOCK);
      await cancelHistorizedValue(SYSTEM_VIEWER, TAX_COMPANY_BORNE_RATE, D1, CLOCK);
      await cancelHistorizedValue(SYSTEM_VIEWER, TAX_COMPANY_BORNE_METHOD, D1, CLOCK);
    }
  });
});

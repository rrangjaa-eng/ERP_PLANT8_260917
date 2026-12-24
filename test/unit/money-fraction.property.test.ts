import { describe, expect, it } from "vitest";
import {
  commissionAmount,
  fractionKrw,
  grossFromSignedTotal,
  grossFromTotal,
  krwFromBigInt,
  KRW_COLUMN_MIN,
  KRW_RANGE_MESSAGE,
  MoneyInputError,
  normalizeMoneyInput,
  quoteAmount,
  roundFraction,
  splitWithRemainder,
  toKrw,
  type Money,
} from "@/domain/money";
import { applyTaxRule, taxRatesReader, type TaxRates } from "@/domain/money/tax";
import type { TaxRule } from "@/domain/code-tables/tax-rule";
import { budgetDelta } from "@/domain/projects/budget";
import { createRng, MONEY_EDGES, type Rng } from "@/test/support/prng";
import {
  oracleBudgetDelta,
  oracleCommission,
  oracleCompanyBorne,
  oracleGross,
  oracleQuote,
  oracleRound,
  oracleSplit,
  oracleToKrw,
  oracleVat,
  oracleWithholding,
  textFromScaled,
  type Method,
  type OracleResult,
  type Unit,
} from "@/test/support/bigint-oracle";

// 돈 곱셈 · 나눗셈 공식마다 시드 고정 무작위 사례에서 구현 = 따로 짠 BigInt 정답(test/support/bigint-oracle.ts).
// 실패하면 메시지의 시드 · 사례 번호 · 입력으로 다시 낸다: PROP_SEED=<시드> pnpm vitest run --project unit test/unit/money-fraction.property.test.ts.
const SEED = Number(process.env.PROP_SEED ?? 20_261_224);
const CASES = 20_000;

const ASOF = "2031-03-03";
const AT = new Date(`${ASOF}T00:00:00Z`);
const METHODS: readonly Method[] = ["truncate", "round", "ceil"];
const UNITS: readonly Unit[] = [1, 10];
const BP_EDGES: readonly number[] = [0, 1, 330, 880, 1000, 2200, 5000, 9999, 10_000];

type Outcome = { ok: true; value: string } | { ok: false; reason: string };

function implOutcome(run: () => number | number[] | null): Outcome {
  try {
    const value = run();
    return { ok: true, value: JSON.stringify(value) };
  } catch (error) {
    if (error instanceof MoneyInputError) return { ok: false, reason: error.reason };
    throw error;
  }
}

async function implOutcomeAsync(run: () => Promise<number | number[] | null>): Promise<Outcome> {
  try {
    const value = await run();
    return { ok: true, value: JSON.stringify(value) };
  } catch (error) {
    if (error instanceof MoneyInputError) return { ok: false, reason: error.reason };
    throw error;
  }
}

function oracleOutcome<T>(result: OracleResult<T>, toPlain: (value: T) => number | number[] | null): Outcome {
  return result.ok ? { ok: true, value: JSON.stringify(toPlain(result.value)) } : { ok: false, reason: result.reason };
}

const plain = (value: bigint): number => Number(value);

function show(value: unknown): string {
  return JSON.stringify(value, (_key, v: unknown) => (typeof v === "bigint" ? `${v.toString()}n` : v));
}

// 무작위 사례를 돌리고 첫 불일치에서 시드 · 사례 번호 · 입력을 실어 실패한다.
async function property<T>(name: string, stream: number, gen: (rng: Rng) => T, check: (input: T) => Promise<[Outcome, Outcome]> | [Outcome, Outcome]): Promise<void> {
  const rng = createRng(SEED + stream);
  for (let i = 0; i < CASES; i += 1) {
    const input = gen(rng);
    const [actual, expected] = await check(input);
    if (JSON.stringify(actual) !== JSON.stringify(expected)) {
      throw new Error(`${name} 불일치 — PROP_SEED=${SEED} 사례 ${i} 입력 ${show(input)} 구현 ${show(actual)} 정답 ${show(expected)}`);
    }
  }
}

// 금액: 경계값을 섞고, 나머지는 자릿수를 고르게(작은 금액 · 큰 금액 모두) 뽑는다.
function money(rng: Rng, min: number, max: number): number {
  if (rng.next() < 0.2) {
    const edges = MONEY_EDGES.filter((edge) => edge >= min && edge <= max);
    if (edges.length > 0) return rng.pick(edges);
  }
  const digits = rng.int(0, 13);
  const span = 10 ** digits;
  return rng.int(Math.max(min, -span), Math.min(max, span));
}

function bp(rng: Rng, max = 10_000): number {
  return rng.intWithEdges(0, max, BP_EDGES, 0.3);
}

function rates(input: Partial<TaxRates>): TaxRates {
  return {
    asOf: ASOF,
    vatRate: 0.1,
    vatUnit: 1,
    withholdingBusinessRate: 0.033,
    withholdingUnit: 10,
    minWithholding: 0,
    companyBorneRate: 0.088,
    companyBorneMethod: "flat",
    companyBorneExemptThreshold: 50_000,
    basisWithholding: "payment_date",
    basisVat: "evidence_date",
    ...input,
  };
}

function rule(ruleKind: "vat_surcharge" | "withholding" | "company_borne", unit: Unit, method: Method): TaxRule {
  return { ruleKind, roundingUnit: unit, roundingMethod: method, minWithholdingAmount: 0, basisDate: ruleKind === "vat_surcharge" ? "evidence_date" : "payment_date" };
}

function tax(supplyKrw: number, taxRule: TaxRule, taxRates: TaxRates, recipientCount?: number) {
  return applyTaxRule(supplyKrw, taxRule, { paymentDate: AT, evidenceDate: AT, recipientCount }, { getSettingValue: taxRatesReader(taxRates) });
}

const KRW_MIN = -1_000_000_000_000;
const KRW_MAX = 999_999_999_999;

describe("돈 공식 속성 시험 — 구현 = BigInt 정답", () => {
  it("① 순방향 세액 — 부가세 · 원천징수(applyTaxRule)", async () => {
    await property(
      "순방향 세액",
      1,
      (rng) => ({
        kind: rng.pick(["vat_surcharge", "withholding"] as const),
        supply: money(rng, KRW_MIN, KRW_MAX),
        bp: bp(rng),
        unit: rng.pick(UNITS),
        method: rng.pick(METHODS),
        minWithholding: rng.pick([0, 0, 1_000, 50_000]),
      }),
      async ({ kind, supply, bp: rateBp, unit, method, minWithholding }) => {
        const rate = rateBp / 10_000;
        if (kind === "vat_surcharge") {
          const actual = await implOutcomeAsync(async () => {
            const r = await tax(supply, rule(kind, unit, method), rates({ vatRate: rate, vatUnit: unit }));
            return [r.vatKrw, r.payableKrw];
          });
          return [actual, oracleOutcome(oracleVat(BigInt(supply), rateBp, unit, method), (v) => [plain(v.vat), plain(v.payable)])];
        }
        const actual = await implOutcomeAsync(async () => {
          const r = await tax(supply, rule(kind, unit, method), rates({ withholdingBusinessRate: rate, withholdingUnit: unit, minWithholding }));
          return [r.withholdingKrw, r.payableKrw];
        });
        return [actual, oracleOutcome(oracleWithholding(BigInt(supply), rateBp, unit, method, BigInt(minWithholding)), (v) => [plain(v.withholding), plain(v.payable)])];
      },
    );
  });

  it("② 부가세 포함 역산 — grossFromTotal · grossFromSignedTotal", async () => {
    await property(
      "역산",
      2,
      (rng) => ({ total: money(rng, KRW_MIN, KRW_MAX), bp: bp(rng), unit: rng.pick(UNITS), method: rng.pick(METHODS), signed: rng.next() < 0.5 }),
      ({ total, bp: rateBp, unit, method, signed }) => {
        const rate = rateBp / 10_000;
        const actual = implOutcome(() => (signed ? grossFromSignedTotal(total, rate, unit, method) : grossFromTotal(total, rate, unit, method)));
        return [actual, oracleOutcome(oracleGross(BigInt(total), rateBp, unit, method, signed), plain)];
      },
    );
  });

  it("③ 회사 대납 한 사람 — flat · gross-up(applyTaxRule company_borne, 받는 인원 1)", async () => {
    await property(
      "회사 대납 1인",
      3,
      (rng) => ({
        supply: money(rng, KRW_MIN, KRW_MAX),
        bp: bp(rng, 9_999),
        method: rng.pick(["flat", "gross_up"] as const),
        threshold: rng.pick([0, 50_000, 1_000_000]),
        unit: rng.pick(UNITS),
        rounding: rng.pick(METHODS),
      }),
      async ({ supply, bp: rateBp, method, threshold, unit, rounding }) => {
        const actual = await implOutcomeAsync(async () => {
          const r = await tax(supply, rule("company_borne", unit, rounding), rates({ companyBorneRate: rateBp / 10_000, companyBorneMethod: method, companyBorneExemptThreshold: threshold, withholdingUnit: unit }), 1);
          return [r.companyBorneKrw, r.payableKrw];
        });
        const expected = oracleCompanyBorne(BigInt(supply), 1, rateBp, method, BigInt(threshold), unit, rounding);
        return [actual, oracleOutcome(expected, (v) => [plain(v), supply])];
      },
    );
  });

  it("④ 수수료 — commissionAmount(기준 × 율 %)", async () => {
    await property(
      "수수료",
      4,
      (rng) => ({ base: money(rng, 0, 5_000_000_000_000), rateText: textFromScaled(BigInt(rng.intWithEdges(0, 10_000, [0, 7, 500, 1250, 9999, 10_000], 0.3)), 2) }),
      ({ base, rateText }) => [implOutcome(() => commissionAmount(base, Number(rateText))), oracleOutcome(oracleCommission(BigInt(base), rateText), plain)],
    );
  });

  it("⑤ 견적가 — quoteAmount(수량 · 일수 소수 2자리 × 단가)", async () => {
    const scaledText = (rng: Rng): string | null => (rng.next() < 0.15 ? null : textFromScaled(BigInt(rng.intWithEdges(-100, 1_000_000, [-100, 0, 1, 50, 100, 3833, 3980, 2625], 0.3)), 2));
    await property(
      "견적가",
      5,
      (rng) => ({ quantity: scaledText(rng), unitPrice: money(rng, KRW_MIN, KRW_MAX), days: scaledText(rng) }),
      ({ quantity, unitPrice, days }) => {
        const price: Money = { __brand: "Money", currency: "KRW", amount: unitPrice, fxRate: 1, amountKrw: unitPrice };
        const actual = implOutcome(() => quoteAmount(quantity === null ? null : Number(quantity), price, days === null ? null : Number(days)));
        return [actual, oracleOutcome(oracleQuote(quantity, BigInt(unitPrice), days), plain)];
      },
    );
  });

  it("⑥ 외화 × 환율 — toKrw(외화 소수 2자리 × 환율 소수 4자리)", async () => {
    await property(
      "외화 환산",
      6,
      (rng) => {
        const cents = rng.next() < 0.5 ? rng.int(-100_000_000, 100_000_000) : rng.int(-99_999_999_999_999, 99_999_999_999_999);
        const rate4 = rng.next() < 0.5 ? rng.int(1, 20_000_000) : rng.int(1, 999_999_999_999);
        return { amountText: textFromScaled(BigInt(cents), 2), fxRateText: textFromScaled(BigInt(rate4), 4) };
      },
      ({ amountText, fxRateText }) => {
        const actual = implOutcome(() => toKrw({ currency: "USD", amount: Number(amountText), fxRate: Number(fxRateText) }));
        return [actual, { ok: true, value: JSON.stringify(Number(oracleToKrw(amountText, fxRateText))) }];
      },
    );
  });

  it("⑦ 예산 증감 — budgetDelta(증가분 × 원가율 소수 1자리)", async () => {
    await property(
      "예산 증감",
      7,
      (rng) => ({
        prev: money(rng, 0, KRW_MAX),
        next: money(rng, 0, KRW_MAX * 2),
        rateText: rng.next() < 0.1 ? null : textFromScaled(BigInt(rng.intWithEdges(0, 1000, [0, 1, 5, 705, 1000], 0.3)), 1),
      }),
      ({ prev, next, rateText }) => {
        const actual = implOutcome(() => budgetDelta({ prevBasisKrw: prev, newBasisKrw: next, costRatePct: rateText === null ? null : Number(rateText) }));
        return [actual, oracleOutcome(oracleBudgetDelta(BigInt(prev), BigInt(next), rateText), (v) => (v === null ? null : plain(v)))];
      },
    );
  });

  it("⑧ 분할 — splitWithRemainder(몫 합 = 원금, 마지막 회차가 나머지 흡수)", async () => {
    await property(
      "분할",
      8,
      (rng) => ({ total: money(rng, KRW_MIN, KRW_MAX), count: rng.intWithEdges(1, 60, [1, 2, 3, 7, 60], 0.3) }),
      ({ total, count }) => {
        const actual = splitWithRemainder(total, count);
        const sum = actual.reduce((acc, part) => acc + BigInt(part), BigInt(0));
        const preserved = sum === BigInt(total) ? { ok: true as const, value: JSON.stringify(actual) } : { ok: false as const, reason: `합 ${sum.toString()} ≠ 원금` };
        return [preserved, { ok: true, value: JSON.stringify(oracleSplit(BigInt(total), count).map(plain)) }];
      },
    );
  });

  it("⑨ 다인 회사 대납 — recipientCount 무작위 · 나머지 원 앞사람부터 · 사람별 면제 · 끝처리 · 합 범위", async () => {
    await property(
      "다인 회사 대납",
      9,
      (rng) => {
        const recipientCount = rng.intWithEdges(1, 200, [1, 2, 3, 200], 0.3);
        const threshold = rng.pick([0, 50_000, 50_000, 1_000_000]);
        const rateBp = bp(rng, 9_999);
        // 면제 기준 양옆 — 한 사람 몫 세전 금액이 기준 바로 아래 · 위가 되게 공급가를 고른다.
        const exactShare = Math.floor((threshold * (10_000 - rateBp)) / 10_000);
        const supply = rng.next() < 0.3 ? (exactShare + rng.int(-1, 1)) * recipientCount + rng.int(0, recipientCount - 1) : money(rng, 0, KRW_MAX);
        return { supply: Math.max(0, supply), recipientCount, bp: rateBp, method: rng.pick(["flat", "gross_up"] as const), threshold, unit: rng.pick(UNITS), rounding: rng.pick(METHODS) };
      },
      async ({ supply, recipientCount, bp: rateBp, method, threshold, unit, rounding }) => {
        const actual = await implOutcomeAsync(async () => {
          const r = await tax(supply, rule("company_borne", unit, rounding), rates({ companyBorneRate: rateBp / 10_000, companyBorneMethod: method, companyBorneExemptThreshold: threshold, withholdingUnit: unit }), recipientCount);
          return r.companyBorneKrw;
        });
        return [actual, oracleOutcome(oracleCompanyBorne(BigInt(supply), recipientCount, rateBp, method, BigInt(threshold), unit, rounding), plain)];
      },
    );
  });

  it("끝처리 공용 함수 — roundFraction(부호 있는 분수 × 단위 × 방식) = 정답", async () => {
    await property(
      "roundFraction",
      10,
      (rng) => ({
        numerator: rng.bigint(BigInt(-10) ** BigInt(20), BigInt(10) ** BigInt(20)),
        denominator: rng.bigint(BigInt(1), BigInt(10) ** BigInt(rng.int(0, 8))),
        unit: rng.pick(UNITS),
        method: rng.pick(METHODS),
      }),
      ({ numerator, denominator, unit, method }) => [
        { ok: true, value: roundFraction(numerator, denominator, unit, method).toString() },
        { ok: true, value: oracleRound(numerator, denominator, unit, method).toString() },
      ],
    );
  });
});

describe("고정 반례", () => {
  const rangeError = (run: () => unknown): MoneyInputError => {
    try {
      run();
    } catch (error) {
      if (error instanceof MoneyInputError) return error;
      throw error;
    }
    throw new Error("던지지 않았다");
  };
  const rangeErrorAsync = async (run: () => Promise<unknown>): Promise<MoneyInputError> => {
    try {
      await run();
    } catch (error) {
      if (error instanceof MoneyInputError) return error;
      throw error;
    }
    throw new Error("던지지 않았다");
  };

  it("940억 × 8.8% 절사 단위 1 → 8,272,000,000 · 수수료 999,999,995,001 × 99.99% → 999,899,995,001", async () => {
    const vat = await tax(94_000_000_000, rule("vat_surcharge", 1, "truncate"), rates({ vatRate: 0.088, vatUnit: 1 }));
    expect(vat.vatKrw).toBe(8_272_000_000);
    expect(commissionAmount(999_999_995_001, 99.99)).toBe(999_899_995_001);
  });

  it("0.35 USD × 1,350 → 473 · 39.8 × 4,209,658 × 26.25 견적가 → 4,398,040,196 · 4.35 × 5,650 × 8.2 → 201,536", () => {
    const krw = (amount: number): Money => ({ __brand: "Money", currency: "KRW", amount, fxRate: 1, amountKrw: amount });
    expect(toKrw({ currency: "USD", amount: 0.35, fxRate: 1350 })).toBe(473);
    expect(quoteAmount(39.8, krw(4_209_658), 26.25)).toBe(4_398_040_196);
    expect(quoteAmount(4.35, krw(5_650), 8.2)).toBe(201_536);
  });

  it("100,100 × 8.8% 회사 대납 flat 절사 — 단위 1 → 8,808 · 단위 10 → 8,800", async () => {
    const one = await tax(100_100, rule("company_borne", 1, "truncate"), rates({ companyBorneRate: 0.088, withholdingUnit: 1 }));
    const ten = await tax(100_100, rule("company_borne", 10, "truncate"), rates({ companyBorneRate: 0.088, withholdingUnit: 10 }));
    expect(one.companyBorneKrw).toBe(8_808);
    expect(ten.companyBorneKrw).toBe(8_800);
  });

  it("반 단위 양 · 음(2.5 → 3, −2.5 → −2), 10원 경계(9 · 10 · 11)", () => {
    expect(roundFraction(BigInt(5), BigInt(2), 1, "round")).toBe(BigInt(3));
    expect(roundFraction(BigInt(-5), BigInt(2), 1, "round")).toBe(BigInt(-2));
    expect([9, 10, 11].map((n) => Number(roundFraction(BigInt(n), BigInt(1), 10, "truncate")))).toEqual([0, 10, 10]);
    expect([9, 10, 11].map((n) => Number(roundFraction(BigInt(n), BigInt(1), 10, "ceil")))).toEqual([10, 10, 20]);
    expect([9, 10, 11].map((n) => Number(roundFraction(BigInt(n), BigInt(1), 10, "round")))).toEqual([10, 10, 10]);
  });

  it("면제 기준 양옆 — 세율 8.8% · 한 사람 몫 45,600(세전 50,000)은 면제 · 45,601(세전 50,001)은 과세", async () => {
    const exempt = await tax(45_600, rule("company_borne", 10, "truncate"), rates({ companyBorneRate: 0.088 }));
    const taxed = await tax(45_601, rule("company_borne", 10, "truncate"), rates({ companyBorneRate: 0.088 }));
    expect(exempt.companyBorneKrw).toBe(0);
    expect(taxed.companyBorneKrw).toBe(4_010);
  });

  it("결과가 금액 칸 범위 밖이면 MoneyInputError(range, KRW_RANGE_MESSAGE) — 999,999,999,999 초과 · −1,000,000,000,000 미만", () => {
    expect(krwFromBigInt(BigInt(999_999_999_999))).toBe(999_999_999_999);
    expect(krwFromBigInt(BigInt(KRW_COLUMN_MIN))).toBe(KRW_COLUMN_MIN);
    const over = rangeError(() => krwFromBigInt(BigInt(1_000_000_000_000)));
    expect(over.reason).toBe("range");
    expect(over.message).toBe(KRW_RANGE_MESSAGE);
    expect(rangeError(() => fractionKrw(BigInt(-1_000_000_000_001), BigInt(1), 1, "round")).reason).toBe("range");
    const krw = (amount: number): Money => ({ __brand: "Money", currency: "KRW", amount, fxRate: 1, amountKrw: amount });
    expect(rangeError(() => quoteAmount(3, krw(500_000_000_000))).reason).toBe("range");
  });

  it("지급액 합이 범위 밖 — 공급가 950,000,000,000 · 부가세 10% → 부가세는 범위 안, 지급액 1,045,000,000,000 → range", async () => {
    expect(oracleVat(BigInt(950_000_000_000), 1000, 1, "round")).toEqual({ ok: false, reason: "range" });
    const error = await rangeErrorAsync(() => tax(950_000_000_000, rule("vat_surcharge", 1, "round"), rates({ vatRate: 0.1 })));
    expect(error.reason).toBe("range");
    expect(error.message).toBe(KRW_RANGE_MESSAGE);
  });

  it("다인 회사 대납 합 — gross-up 99.99% · 2명: 공급가 100,000,000 → 999,900,000,000 통과, 200,000,000 → 합 1,999,800,000,000 range", async () => {
    const grossUp = rates({ companyBorneRate: 0.9999, companyBorneMethod: "gross_up", withholdingUnit: 1 });
    const okRule = rule("company_borne", 1, "truncate");
    expect(oracleCompanyBorne(BigInt(100_000_000), 2, 9999, "gross_up", BigInt(50_000), 1, "truncate")).toEqual({ ok: true, value: BigInt(999_900_000_000) });
    expect((await tax(100_000_000, okRule, grossUp, 2)).companyBorneKrw).toBe(999_900_000_000);
    // 한 사람 세액 999,900,000,000은 범위 안이고 합 1,999,800,000,000만 밖이다.
    expect(oracleCompanyBorne(BigInt(100_000_000), 1, 9999, "gross_up", BigInt(50_000), 1, "truncate")).toEqual({ ok: true, value: BigInt(999_900_000_000) });
    expect(oracleCompanyBorne(BigInt(200_000_000), 2, 9999, "gross_up", BigInt(50_000), 1, "truncate")).toEqual({ ok: false, reason: "range" });
    const error = await rangeErrorAsync(() => tax(200_000_000, okRule, grossUp, 2));
    expect(error.reason).toBe("range");
  });

  it("다인 나머지 배분 — 공급가 100,001 · 3명 → 몫 33,334 · 33,334 · 33,333(앞사람부터 1원), 사람별 셈 뒤 합 = 정답", async () => {
    const flat = rates({ companyBorneRate: 0.088, companyBorneExemptThreshold: 0, withholdingUnit: 1 });
    const result = await tax(100_001, rule("company_borne", 1, "truncate"), flat, 3);
    // 33,334 × 8.8% = 2,933.39 → 2,933(× 2) · 33,333 × 8.8% = 2,933.30 → 2,933
    expect(result.companyBorneKrw).toBe(8_799);
    expect(oracleCompanyBorne(BigInt(100_001), 3, 880, "flat", BigInt(0), 1, "truncate")).toEqual({ ok: true, value: BigInt(8_799) });
  });

  it("외화 소수 2자리 × 환율 — 150,000,000.02 · .03 USD 통과 · 598,703,760.3 · 9,882,459,224.3 통과 · 150,000,000.025 → precision", () => {
    expect(normalizeMoneyInput({ currency: "USD", amount: 150_000_000.02, fxRate: 1350 }).amount).toBe(150_000_000.02);
    expect(toKrw({ currency: "USD", amount: 150_000_000.02, fxRate: 1350 })).toBe(202_500_000_027);
    expect(normalizeMoneyInput({ currency: "USD", amount: 150_000_000.03, fxRate: 1350 }).amount).toBe(150_000_000.03);
    expect(toKrw({ currency: "USD", amount: 150_000_000.03, fxRate: 1350 })).toBe(202_500_000_041);
    expect(normalizeMoneyInput({ currency: "USD", amount: 598_703_760.3, fxRate: 1 }).amount).toBe(598_703_760.3);
    expect(normalizeMoneyInput({ currency: "USD", amount: 9_882_459_224.3, fxRate: 1 }).amount).toBe(9_882_459_224.3);
    expect(rangeError(() => normalizeMoneyInput({ currency: "USD", amount: 150_000_000.025, fxRate: 1350 })).reason).toBe("precision");
  });

  it("역산 범위는 끝 값에서만 — 세율 0 · 단위 1/10 · 세 방식 × 합계 ±999,999,999,995~±999,999,999,999 · KRW_COLUMN_MIN = 정답", () => {
    const totals = [-1_000_000_000_000];
    for (let n = 999_999_999_995; n <= 999_999_999_999; n += 1) totals.push(n, -n);
    for (const unit of UNITS) {
      for (const method of METHODS) {
        for (const total of totals) {
          const actual = implOutcome(() => grossFromSignedTotal(total, 0, unit, method));
          const expected = oracleOutcome(oracleGross(BigInt(total), 0, unit, method, true), plain);
          expect(actual, `합계 ${total} · 단위 ${unit} · ${method}`).toEqual(expected);
        }
      }
    }
    // 단위 10 반올림: +999,999,999,995 → 1,000,000,000,000 범위 밖 · −999,999,999,995 → −1,000,000,000,000 범위 안(절댓값 중간값을 검사하지 않는다)
    expect(rangeError(() => grossFromSignedTotal(999_999_999_995, 0, 10, "round")).reason).toBe("range");
    expect(grossFromSignedTotal(-999_999_999_995, 0, 10, "round")).toBe(-1_000_000_000_000);
    expect(grossFromSignedTotal(KRW_COLUMN_MIN, 0, 1, "round")).toBe(KRW_COLUMN_MIN);
  });
});

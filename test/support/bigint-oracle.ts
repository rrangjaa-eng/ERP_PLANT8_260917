// 돈 공식의 정답 함수 — 구현(@/domain)을 import하지 않고 따로 짠다. 끝처리는 구현(0 쪽 몫 + 나머지 부호)과 다른 길인
// 내림 몫(floor) + 0 이상 나머지로 판정하고, 소수 입력은 숫자 곱이 아니라 글자에서 정수 배율로 읽는다.
export type Method = "truncate" | "round" | "ceil";
export type Unit = 1 | 10;

export const KRW_MIN = BigInt(-1_000_000_000_000);
export const KRW_MAX = BigInt(999_999_999_999);

const ZERO = BigInt(0);
const ONE = BigInt(1);
const TWO = BigInt(2);
const BP = BigInt(10_000);

export type OracleResult<T> = { ok: true; value: T } | { ok: false; reason: "range" };

export function inRange(value: bigint): boolean {
  return value >= KRW_MIN && value <= KRW_MAX;
}

function floorDiv(a: bigint, b: bigint): bigint {
  const q = a / b;
  return (a % b !== ZERO && (a < ZERO) !== (b < ZERO)) ? q - ONE : q;
}

// a / b를 unit 배수로 끝처리 — 절사 0 쪽, 올림 +∞ 쪽, 반올림 반을 +∞ 쪽.
export function oracleRound(numerator: bigint, denominator: bigint, unit: Unit, method: Method): bigint {
  const step = denominator * BigInt(unit);
  const floor = floorDiv(numerator, step);
  const rest = numerator - floor * step; // 0 ≤ rest < step
  let steps: bigint;
  if (method === "ceil") steps = rest > ZERO ? floor + ONE : floor;
  else if (method === "round") steps = rest * TWO >= step ? floor + ONE : floor;
  else steps = numerator < ZERO && rest > ZERO ? floor + ONE : floor;
  return steps * BigInt(unit);
}

// "12.34" · "-0.5" · "7" 글자 → 10^digits 배율 정수. 자리수가 넘으면 던진다(시험 입력 오류).
export function scaledFromText(text: string, digits: number): bigint {
  const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(text);
  if (!match) throw new Error(`소수 글자 아님: ${text}`);
  const [, sign = "", whole = "0", fraction = ""] = match;
  if (fraction.length > digits) throw new Error(`소수 ${digits}자리 넘음: ${text}`);
  const value = BigInt(whole + fraction.padEnd(digits, "0"));
  return sign === "-" ? -value : value;
}

// 배율 정수 → 소수 글자("12.34"). 구현에 넘길 number는 이 글자를 Number로 읽어 만든다.
export function textFromScaled(scaled: bigint, digits: number): string {
  const negative = scaled < ZERO;
  const abs = (negative ? -scaled : scaled).toString().padStart(digits + 1, "0");
  const whole = abs.slice(0, abs.length - digits);
  const fraction = abs.slice(abs.length - digits);
  return `${negative ? "-" : ""}${whole}${digits > 0 ? `.${fraction}` : ""}`;
}

function ranged(value: bigint): OracleResult<bigint> {
  return inRange(value) ? { ok: true, value } : { ok: false, reason: "range" };
}

// ① 순방향 부가세: 부가세 = 공급가 × bp / 10000 끝처리, 지급액 = 공급가 + 부가세. 둘 다 범위 안이어야 한다.
export function oracleVat(supply: bigint, bp: number, unit: Unit, method: Method): OracleResult<{ vat: bigint; payable: bigint }> {
  const vat = oracleRound(supply * BigInt(bp), BP, unit, method);
  const payable = supply + vat;
  if (!inRange(vat) || !inRange(payable)) return { ok: false, reason: "range" };
  return { ok: true, value: { vat, payable } };
}

// ① 순방향 원천징수: 끝처리 뒤 최소 징수액 미만이면 0, 지급액 = 공급가 − 원천징수.
export function oracleWithholding(supply: bigint, bp: number, unit: Unit, method: Method, minWithholding: bigint): OracleResult<{ withholding: bigint; payable: bigint }> {
  let withholding = oracleRound(supply * BigInt(bp), BP, unit, method);
  if (withholding < minWithholding) withholding = ZERO;
  const payable = supply - withholding;
  if (!inRange(withholding) || !inRange(payable)) return { ok: false, reason: "range" };
  return { ok: true, value: { withholding, payable } };
}

// ② 부가세 포함 역산: 공급가 = 합계 × 10000 / (10000 + bp). signed면 절댓값으로 셈해 부호를 붙인다. 범위는 끝 값에서만.
export function oracleGross(total: bigint, bp: number, unit: Unit, method: Method, signed: boolean): OracleResult<bigint> {
  const den = BP + BigInt(bp);
  if (signed && total < ZERO) return ranged(ZERO - oracleRound(-total * BP, den, unit, method));
  return ranged(oracleRound(total * BP, den, unit, method));
}

// ③ 회사 대납 한 사람 몫: 세전(몫 × 10000 / (10000 − bp)) ≤ 기준이면 면제(0). flat = 몫 × bp / 10000, gross-up = 몫 × bp / (10000 − bp).
export function oracleCompanyBornePerson(share: bigint, bp: number, method: "flat" | "gross_up", threshold: bigint, unit: Unit, rounding: Method): bigint {
  const b = BigInt(bp);
  if (b < BP && share * BP <= threshold * (BP - b)) return ZERO;
  if (method === "flat") return oracleRound(share * b, BP, unit, rounding);
  return oracleRound(share * b, BP - b, unit, rounding);
}

// ⑨ 다인 회사 대납: 공급가를 인원으로 나눠 나머지 원을 앞사람부터 1원씩 → 사람별 면제 · 끝처리 → 합. 합만 범위 검사.
export function oracleCompanyBorne(supply: bigint, recipients: number, bp: number, method: "flat" | "gross_up", threshold: bigint, unit: Unit, rounding: Method): OracleResult<bigint> {
  const count = BigInt(recipients);
  const base = floorDiv(supply, count);
  const extra = supply - base * count;
  let total = ZERO;
  for (let i = ZERO; i < count; i += ONE) {
    const share = i < extra ? base + ONE : base;
    total += oracleCompanyBornePerson(share, bp, method, threshold, unit, rounding);
  }
  return ranged(total);
}

// ④ 수수료: 기준 × 율(소수 2자리 → bp) / 10000, 1원 반올림.
export function oracleCommission(base: bigint, rateText: string): OracleResult<bigint> {
  return ranged(oracleRound(base * scaledFromText(rateText, 2), BP, 1, "round"));
}

// ⑤ 견적가: 수량(소수 2자리, 비거나 0 이하는 1) × 단가(원) × 일수(소수 2자리, 같은 기본) / 10000, 1원 반올림.
export function oracleQuote(quantityText: string | null, unitPriceKrw: bigint, daysText: string | null): OracleResult<bigint> {
  const hundred = BigInt(100);
  const qty = quantityText === null ? hundred : scaledFromText(quantityText, 2);
  const days = daysText === null ? hundred : scaledFromText(daysText, 2);
  const q = qty > ZERO ? qty : hundred;
  const d = days > ZERO ? days : hundred;
  return ranged(oracleRound(q * unitPriceKrw * d, BP, 1, "round"));
}

// ⑥ 외화 × 환율: 금액(소수 2자리) × 환율(소수 4자리) / 1,000,000, 1원 반올림. toKrw는 범위를 보지 않는다.
export function oracleToKrw(amountText: string, fxRateText: string): bigint {
  return oracleRound(scaledFromText(amountText, 2) * scaledFromText(fxRateText, 4), BigInt(1_000_000), 1, "round");
}

// ⑦ 예산 증감: (새 기준 − 전 기준) × 원가율(소수 1자리) / 1000, 1원 반올림. 율 없음 · 증가 없음 · 결과 0 이하는 null.
export function oracleBudgetDelta(prev: bigint, next: bigint, rateText: string | null): OracleResult<bigint | null> {
  if (rateText === null) return { ok: true, value: null };
  const increase = next - prev;
  if (increase <= ZERO) return { ok: true, value: null };
  const delta = oracleRound(increase * scaledFromText(rateText, 1), BigInt(1000), 1, "round");
  if (!inRange(delta)) return { ok: false, reason: "range" };
  return { ok: true, value: delta > ZERO ? delta : null };
}

// ⑧ 분할: 내림 몫을 앞 회차에, 마지막 회차가 나머지를 흡수한다.
export function oracleSplit(total: bigint, count: number): bigint[] {
  const n = BigInt(count);
  const base = floorDiv(total, n);
  const last = total - base * (n - ONE);
  return Array.from({ length: count }, (_, i) => (i === count - 1 ? last : base));
}

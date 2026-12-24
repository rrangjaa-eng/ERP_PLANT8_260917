import type { RoundingMethod, RoundingUnit } from "@/domain/money";
import { KRW_RANGE_MESSAGE, MoneyInputError } from "@/domain/money/errors";

// 돈 끝처리의 유일한 길 — 부호 있는 정수 분수 numerator / denominator를 unit(1원 · 10원) 배수로 끝처리한다. 부동소수 곱 뒤
// 끝처리는 큰 금액에서 1원을 잃는다(940억 × 0.088 = 8,271,999,999.99…) — 분자 · 분모를 BigInt로 받아 한도 없이 정확하다.
// 방향: 절사는 0 쪽, 올림은 +∞ 쪽, 반올림은 반을 +∞ 쪽(Math.round와 같다 — 2.5 → 3, −2.5 → −2).
// 이 파일은 화면도 부르므로 서버 전용 import를 두지 않는다. 금액 범위 검사는 index.ts의 krwFromBigInt, 배율 변환의 크기 한계만 여기서 range로 던진다.
export function roundFraction(numerator: bigint, denominator: bigint, unit: RoundingUnit, method: RoundingMethod): bigint {
  const zero = BigInt(0);
  const one = BigInt(1);
  if (denominator <= zero) throw new RangeError("분모는 0보다 커야 함");
  const step = denominator * BigInt(unit);
  let quotient = numerator / step;
  const remainder = numerator % step;
  switch (method) {
    case "truncate":
      break;
    case "ceil":
      if (remainder > zero) quotient += one;
      break;
    case "round":
      if (remainder >= zero && remainder * BigInt(2) >= step) quotient += one;
      else if (remainder < zero && -remainder * BigInt(2) > step) quotient -= one;
      break;
  }
  return quotient * BigInt(unit);
}

// 소수 → 10^digits 배율 정수. toFixed 표현을 다시 수로 읽은 값이 원래 double과 같을 때만 성공한다 — 그 자리수로 정확히
// 적히지 않는 값(0.1 + 0.2, 소수 셋째 자리가 있는 외화 등)과 수가 아닌 값은 RangeError. 자리 검사와 배율 변환이 같은 판정이라 둘이 어긋나지 않는다.
// toFixed는 1e21 이상에서 지수 표기라 거기서는 받지 않는다 — 자리가 아니라 크기(금액 · 수량 · 세율 칸 한도보다 훨씬 크다)라
// 금액 범위 밖과 같은 MoneyInputError("range")다. 날 RangeError로 새면 범위를 「계산 불가」로 받는 렌더 호출부가 죽는다.
export function toScaledInt(value: number, digits: number): bigint {
  if (!Number.isFinite(value)) throw new RangeError(`수가 아님: ${value}`);
  if (Math.abs(value) >= 1e21) throw new MoneyInputError("range", KRW_RANGE_MESSAGE);
  const text = value.toFixed(digits);
  if (Number(text) !== value) throw new RangeError(`소수 ${digits}자리를 넘음: ${value}`);
  return BigInt(text.replace(".", ""));
}

// 세율(0.088) → 만분율 정수(880). 소수 넷째 자리를 넘으면 RangeError(설정 스키마가 저장 · 읽기 · 가져오기에서 먼저 막는다).
// 0 ~ 10000이 기본, 회사 대납 gross-up은 1 − 세율로 나누므로 max 9999.
export function rateToBp(rate: number, opts?: { max?: number }): number {
  const bp = Number(toScaledInt(rate, 4));
  const max = opts?.max ?? 10_000;
  if (bp < 0 || bp > max) throw new RangeError(`세율 범위 밖: ${rate}`);
  return bp;
}

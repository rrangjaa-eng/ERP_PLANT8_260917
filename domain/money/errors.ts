import { UserFacingError } from "@/lib/actions/user-facing-error";
import { formatKrw } from "@/lib/format-number";

// 금액 범위 상수와 금액 입력 오류 — index.ts(입구)와 fraction.ts(정수 배율 변환)가 같이 던지므로 둘이 서로 import하지 않게 여기 둔다.

// 04-40(엔지니어링 리뷰 B §2 · DR-9) — 원화 금액 범위. 금액 입력 범위와 계산 견적가 상한이 같은 두 상수를 쓴다.
// 원화 금액 컬럼은 bigint(0016)라 열 한계가 아니라 업무 상한이다 — 1조 원 미만(사용자 결정). 이 범위면 여러 줄을
// 더한 목록 합계도 bigint·2^53 안에 머문다. 하한은 옛 integer 범위처럼 한 칸 넓어 차익 상한 판정이 살아 있다.
export const KRW_COLUMN_MIN = -1_000_000_000_000;
export const KRW_COLUMN_MAX = 999_999_999_999;
// 금액 칸 범위 밖 문구 하나 — 입력 정규화 · 조정 쌍 · 계산 결과 범위 검사가 같은 글자를 쓴다.
export const KRW_RANGE_MESSAGE = `금액 상한 초과 · ${formatKrw(KRW_COLUMN_MAX)}원 이하`;

// UI-SPEC rev 5 Copywriting `Error — 셀(금액 범위)` · `Error — 셀(숫자 자리)` · `Error — 셀(형식)`.
export type MoneyInputErrorReason = "fx-rate" | "range" | "not-finite" | "precision" | "krw-fraction";

export class MoneyInputError extends UserFacingError {
  constructor(
    readonly reason: MoneyInputErrorReason,
    message: string,
    readonly field: "amount" | "fxRate" = "amount",
  ) {
    super(message);
  }
}

import { describe, expect, it, vi } from "vitest";
// 표 모듈이 서버 액션을 거쳐 server-only를 import한다 — 순수 계산 함수만 보므로 그 표식은 비운다.
vi.mock("server-only", () => ({}));

import { reserveAmountKrw } from "@/app/(app)/pnl/reserves/reserves-table";
import { KRW_RANGE_MESSAGE } from "@/domain/money";

// 13.1-01 A1 — 리저브 대장은 편집 · 붙여넣기 금액을 렌더 중 원화로 환산한다. 환산할 수 없는 값(1e21 이상 · 수가 아닌 값)이 던지면
// 표 전체가 오류 화면이 되므로, 값 없음(—)과 이유(서버가 저장에서 거부하는 것과 같은 분류)로 돌려준다.
describe("reserveAmountKrw — 리저브 금액 칸 원화 환산", () => {
  it("정상 금액은 서버와 같은 환산(0.35 USD × 1,350 = 473)", () => {
    expect(reserveAmountKrw({ currency: "KRW", amount: 120_000, fxRate: 1 })).toEqual({ value: 120_000, issue: null });
    expect(reserveAmountKrw({ currency: "USD", amount: 0.35, fxRate: 1350 })).toEqual({ value: 473, issue: null });
  });

  it("붙여넣은 원화 · 외화 1e21 → 던지지 않고 값 없음 · 범위 이유(「외화는 소수 2자리까지」 아님)", () => {
    expect(reserveAmountKrw({ currency: "KRW", amount: 1e21, fxRate: 1 })).toEqual({ value: null, issue: KRW_RANGE_MESSAGE });
    expect(reserveAmountKrw({ currency: "USD", amount: 1e21, fxRate: 1350 })).toEqual({ value: null, issue: KRW_RANGE_MESSAGE });
  });

  it("수가 아닌 원화(NaN) → 값 없음 · 형식 이유(「원화는 소수점 없이」 아님)", () => {
    expect(reserveAmountKrw({ currency: "KRW", amount: Number.NaN, fxRate: 1 })).toEqual({ value: null, issue: "숫자 형식 오류 · 12,400,000처럼" });
  });
});

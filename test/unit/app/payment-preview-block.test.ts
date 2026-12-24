import { describe, expect, it } from "vitest";
import { payBlockReason } from "@/app/(app)/expenses/[id]/pay-block";
import { KRW_RANGE_MESSAGE } from "@/domain/money";

// 「지급 완료」를 막는 이유 한 곳 — 서버 막힘 이유가 먼저, 없으면 지급일 미리보기가 셈하지 못한 사유.
describe("payBlockReason", () => {
  const normal = { server: null, preview: { payableKrw: 990_000_000_000, blockedReason: null } };
  const outOfRange = { server: null, preview: { payableKrw: null, blockedReason: KRW_RANGE_MESSAGE } };

  it("정상 조회 → 범위 밖 지급일 → 정상 날짜 복귀: null → 범위 문구 → null", () => {
    expect(payBlockReason(normal)).toBeNull();
    expect(payBlockReason(outOfRange)).toBe(KRW_RANGE_MESSAGE);
    expect(payBlockReason(normal)).toBeNull();
  });

  it("서버 막힘 이유가 있으면 미리보기와 상관없이 그 이유", () => {
    const server = "증빙 없음 · 증빙 올리기";
    expect(payBlockReason({ ...normal, server })).toBe(server);
    expect(payBlockReason({ ...outOfRange, server })).toBe(server);
  });
});

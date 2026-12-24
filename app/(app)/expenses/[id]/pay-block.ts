// 「지급 완료」를 막는 이유 한 곳 — 서버 막힘 이유(결재 · 증빙 · 짝 · 거래처 확인)가 먼저, 없으면 지급일 미리보기가 지급 총액을 셈하지
// 못한 까닭. 미리보기 까닭은 지급일을 바꾸면 풀릴 수 있어 서버 행 이유와 따로 둔다.
export function payBlockReason(input: { server: string | null; preview: { payableKrw: number | null; blockedReason: string | null } }): string | null {
  return input.server ?? input.preview.blockedReason;
}

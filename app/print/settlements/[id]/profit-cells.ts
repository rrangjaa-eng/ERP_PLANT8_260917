import type { PnlSummaryDto } from "@/domain/pnl/access";
import { formatKrw, formatPercent } from "@/lib/format-number";
import { basisLine, changeLine } from "@/app/(app)/pnl/_components/pnl-lines";

// 07.4-03 D-7402 · 디자인 검토 B3: 정산서 손익 네 칸 값 글자 한 곳. 값은 loadProjectPnl이 준 DTO 그대로(다시 세지 않는다 — 13-04 E4).
// `확정 실행가` 칸 = 확정 비용(결정 P1), 라벨 넷 · 순서는 인쇄 계약 그대로.
// 계산 불가면 수익금 · 수익률 칸이 「계산 불가 · {이유}」(note — 12px) — 「—」는 값이 없을 때(no_revision의 null 칸)만 쓴다.
export type ProfitCell = { label: "매출 기준" | "확정 실행가" | "수익금" | "수익률"; text: string; note: boolean };

function krwOrDash(value: number | null): string {
  return value === null ? "—" : formatKrw(value);
}

export function profitCells(dto: PnlSummaryDto): ProfitCell[] {
  const known: ProfitCell[] = [
    { label: "매출 기준", text: krwOrDash(dto.basisKrw), note: false },
    { label: "확정 실행가", text: krwOrDash(dto.confirmedCostKrw), note: false },
  ];
  if (dto.kind === "no_revision") {
    const text = "계산 불가 · 견적 없음";
    return [...known, { label: "수익금", text, note: true }, { label: "수익률", text, note: true }];
  }
  const profit: ProfitCell = { label: "수익금", text: krwOrDash(dto.profitKrw), note: false };
  if (dto.profitRatePct === null) {
    // 기준 ≤ 0(NO_BASIS) — 수익금은 값, 수익률만 계산 불가(S1 이유 줄과 같은 사유 낱말).
    const reason = dto.uncomputable.find((entry) => entry.code === "NO_BASIS")?.reason ?? "견적 없음";
    return [...known, profit, { label: "수익률", text: `계산 불가 · ${reason}`, note: true }];
  }
  return [...known, profit, { label: "수익률", text: formatPercent(dto.profitRatePct), note: false }];
}

/**
 * 칸 아래 표지 줄(/review R5) — 상세 S1 줄 3 · 줄 4와 같은 글자(pnl-lines.ts basisLine · changeLine, 새 문구 없음).
 * 칸이 정산 승인 때 고정 값이면 ` · 정산 승인 {날짜} 고정`, 완료인데 스냅샷이 없으면 ` · 고정 전`, 고정 뒤 바뀌었으면 `승인 이후 변경 있음` 한 줄.
 */
export function profitMarkLines(dto: PnlSummaryDto): string[] {
  const change = changeLine(dto);
  return [basisLine(dto), ...(change ? [change.rest ? `${change.word} · ${change.rest}` : change.word] : [])];
}

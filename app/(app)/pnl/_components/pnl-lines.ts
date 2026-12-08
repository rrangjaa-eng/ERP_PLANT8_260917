import type { PnlSummaryDto } from "@/domain/pnl/access";

// 13-03 S1 — 손익 블록 줄 글자(순수 함수). RED 단계 뼈대 — 시그니처만, 값은 다음 커밋이 채운다.

export type PnlFrozenMark = { approvedOn: string };
export type PnlChangeSinceFrozen = { confirmedCostKrw?: number };
export type PnlLineInput = Omit<PnlSummaryDto, "frozen" | "changedSinceFrozen"> & {
  frozen: PnlFrozenMark | null;
  changedSinceFrozen: PnlChangeSinceFrozen | null;
};

export type PnlCellKey = "quote" | "confirmed" | "profit" | "expected";
export type PnlCell = { key: PnlCellKey; label: string; valueKrw: number | null; ratePct?: number | null };
export type PnlTier = { word: "승인됨" | "실행가 추정"; amountKrw: number | null };
export type PnlChangeLine = { word: "승인 이후 변경 있음"; rest: string | null };

export function numberCells(_dto: PnlLineInput): PnlCell[] {
  return [];
}

export function basisLine(_dto: PnlLineInput): string {
  return "";
}

export function reasonLines(_dto: PnlLineInput, _pmName: string | null): string[] {
  return [];
}

export function uncomputableCount(_dto: PnlLineInput): number {
  return -1;
}

export function changeLine(_dto: Pick<PnlLineInput, "changedSinceFrozen">): PnlChangeLine | null {
  return null;
}

export function tierLine(_dto: PnlLineInput): PnlTier[] {
  return [];
}

export function rateBelowThreshold(_profitRatePct: number | null, _thresholdPercent: number): boolean {
  return false;
}

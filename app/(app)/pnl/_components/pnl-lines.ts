import type { PnlSummaryDto, PnlUncomputableDto } from "@/domain/pnl/access";
import { isProfitRateBelowThreshold } from "@/domain/projects/list-view";
import { formatCount, formatKrw } from "@/lib/format-number";

// 13-03 S1 — 손익 블록 줄 글자(순수 함수, UI-SPEC §S1 · Copywriting). 수익금 = 매출 기준 − 확정 비용(결정 U2)은 DTO 값 그대로 —
// 여기서 다시 계산하지 않는다. frozen · changedSinceFrozen은 13-10이 채울 모양을 미리 받는다(지금 DTO는 늘 null).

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

/** 줄 1 — 식 순서(결정 P18): 빼는 값 `확정 비용`이 `수익금` 바로 앞, `예상 비용`은 식 밖이라 그 뒤. */
export function numberCells(dto: PnlLineInput): PnlCell[] {
  return [
    { key: "quote", label: "견적", valueKrw: dto.quoteKrw },
    { key: "confirmed", label: "확정 비용", valueKrw: dto.confirmedCostKrw },
    { key: "profit", label: "수익금", valueKrw: dto.profitKrw, ratePct: dto.profitRatePct },
    { key: "expected", label: "예상 비용", valueKrw: dto.expectedCostKrw },
  ];
}

/** 줄 3 — 발행 기준일 때만 기준 금액을 적는다(견적 기준이면 줄 1 견적이 곧 기준). */
export function basisLine(dto: PnlLineInput): string {
  const basis =
    dto.basisKind === "issued" ? `공급가액 · 매출 기준 발행 합계 ${dto.basisKrw === null ? "—" : formatKrw(dto.basisKrw)}` : "공급가액 · 매출 기준 견적 합계";
  if (dto.frozen) return `${basis} · 정산 승인 ${dto.frozen.approvedOn} 고정`;
  if (dto.notFrozen) return `${basis} · 고정 전`;
  return basis;
}

function reasonLine(entry: PnlUncomputableDto, orphanAmountKrw: number | undefined, pmName: string | null): string {
  switch (entry.code) {
    case "NO_BASIS":
      return `계산 불가 · ${entry.reason ?? "견적 없음"}`;
    case "NO_CURRENT_REVISION":
      return "계산 불가 · 견적 없음";
    case "MISSING_AMOUNT":
      return `계산 불가 · 금액 없는 문서 ${formatCount(entry.count)}건 · 합계 제외`;
    case "ORPHAN_DOC": {
      const head = `계산 불가 · 현재 견적에 없는 줄의 문서 ${formatCount(entry.count)}건`;
      // 금액 키는 근거 권한자 ∧ 문서를 전부 볼 때만 온다 — 없으면 금액 대신 물어볼 사람(담당 PM).
      if (orphanAmountKrw !== undefined) return `${head} · ${formatKrw(orphanAmountKrw)} 합계 제외`;
      return pmName ? `${head} · 합계 제외 · 담당 PM ${pmName}` : `${head} · 합계 제외`;
    }
  }
}

/** 계산 불가 이유 — 사유별 한 줄씩. */
export function reasonLines(dto: PnlLineInput, pmName: string | null): string[] {
  return dto.uncomputable.map((entry) => reasonLine(entry, dto.orphanAmountKrw, pmName));
}

/** `계산 불가 N건`의 N — 사유별 건수의 합. */
export function uncomputableCount(dto: PnlLineInput): number {
  return dto.uncomputable.reduce((sum, entry) => sum + entry.count, 0);
}

/** 줄 4 — 금액은 키가 있을 때만(13-10이 근거 권한자 ∧ 확정 비용이 바뀐 때만 싣는다, 결정 P8). */
export function changeLine(dto: Pick<PnlLineInput, "changedSinceFrozen">): PnlChangeLine | null {
  const change = dto.changedSinceFrozen;
  if (!change) return null;
  return {
    word: "승인 이후 변경 있음",
    rest: change.confirmedCostKrw === undefined ? null : `지금 확정 비용 ${formatKrw(change.confirmedCostKrw)}`,
  };
}

/** 줄 2 — 두 묶음이 늘 있다. `증빙 확정` 금액은 줄 1 확정 비용이라 다시 쓰지 않는다(결정 P18). */
export function tierLine(dto: PnlLineInput): PnlTier[] {
  return [
    { word: "승인됨", amountKrw: dto.costByTier?.approved ?? null },
    { word: "실행가 추정", amountKrw: dto.costByTier?.estimated ?? null },
  ];
}

/** 수익률 기준선 — DTO는 백분율(25 = 25%), 기존 판정은 소수 비율을 받는다. ÷100은 여기 한 곳(결정 P12 · Q11). */
export function rateBelowThreshold(profitRatePct: number | null, thresholdPercent: number): boolean {
  return isProfitRateBelowThreshold(profitRatePct === null ? null : profitRatePct / 100, thresholdPercent);
}

/** 근거 화면(S3) 주소 셋(13-06, 결정 P19) — 전체 · 증빙 확정 거름 · 계산 불가 그룹 앵커(13-05가 고정한 id). */
export type PnlLinks = { base: string; proven: string; uncomputable: string };

export function pnlLinks(projectId: string): PnlLinks {
  const base = `/pnl/${projectId}`;
  return { base, proven: `${base}?tier=proven`, uncomputable: `${base}#pnl-uncomputable` };
}

/**
 * 계산 불가 이유 줄 「현재 견적에 없는 줄의 문서」 끝 `문서 보기` — links가 있고(근거 보기 C) 줄 없는 문서를 모두 볼 때
 * (`orphanAmountKrw` 키가 있을 때)만. 그 밖에는 null(이유 줄은 담당 PM — reasonLines 그대로).
 */
export function orphanDocsLink(dto: PnlLineInput, links?: PnlLinks): { label: "문서 보기"; href: string } | null {
  if (!links || !("orphanAmountKrw" in dto)) return null;
  if (!dto.uncomputable.some((entry) => entry.code === "ORPHAN_DOC")) return null;
  return { label: "문서 보기", href: links.uncomputable };
}

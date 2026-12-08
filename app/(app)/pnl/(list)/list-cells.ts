import type { PnlListRowDto, PnlTotalsDto } from "@/domain/pnl/access";
import { formatCount, formatKrw } from "@/lib/format-number";

// 13-08(UI-SPEC S2) — /pnl 목록 칸의 순수 함수. 서버 페이지가 부른다(클라이언트 표에는 그리는 값만 보낸다 — 13-07 독립 검토 NOTE 3).
// 굳기는 DTO weakestTier 그대로라 여기서 정하지 않는다(결정 R6 · P17). 숫자는 DTO 값 그대로(다시 계산하지 않는다 — 결정 U2).

/** 열 열 개의 머리글(결정 P18 — S1 줄 1과 같은 순서). 표와 loading.tsx 뼈대가 같은 낱말을 쓴다. */
export const PNL_COLUMN_LABELS = {
  name: "프로젝트명",
  pmUserName: "담당 PM",
  quoteKrw: "견적",
  confirmedCostKrw: "확정 비용",
  profitKrw: "수익금",
  profitRatePct: "수익률",
  expectedCostKrw: "예상 비용",
  basisKind: "기준",
  weakestTier: "굳기",
  status: "상태",
} as const;

/** 프로젝트명 칸 링크 — 근거 보기(drillable)면 근거 화면, 아니면 프로젝트 상세. id 키가 없으면(project.value 숨김) 링크 없음. */
export function pnlRowHref(row: Pick<PnlListRowDto, "id" | "drillable">): string | null {
  if (row.id === undefined) return null;
  return row.drillable ? `/pnl/${row.id}` : `/projects/${row.id}`;
}

/** `계산 불가 N건` — 모든 사유 건수의 합(기준 없음 포함 — 결정 P7). 0건이면 null. */
export function uncomputableTag(row: Pick<PnlListRowDto, "uncomputable">): string | null {
  const count = row.uncomputable.reduce((sum, entry) => sum + entry.count, 0);
  return count > 0 ? `계산 불가 ${formatCount(count)}건` : null;
}

/** 합계 줄 오른쪽 — 합계에서 빠진 것만 센다(결정 P7). 0이면 null. */
export function excludedText(totals: Pick<PnlTotalsDto, "excludedCount">): string | null {
  return totals.excludedCount > 0 ? `계산 불가 ${formatCount(totals.excludedCount)}건 제외` : null;
}

/** 합계 줄 `매출 기준 {Σ}` — 발행 기준이 섞여 Σ매출 기준 ≠ Σ견적일 때만(결정 P18). 같으면 null(같은 숫자 두 번 금지). */
export function basisTotalLabel(totals: Pick<PnlTotalsDto, "basisKrw" | "quoteKrw">): string | null {
  return totals.basisKrw !== totals.quoteKrw ? `매출 기준 ${formatKrw(totals.basisKrw)}` : null;
}

/** 클라이언트 표 행 — 열 열 개가 그리는 값만. 프로젝트 칸(이름 · 담당 PM · 상태)은 서버가 키를 보냈을 때만 있다(키 부재 → 화면 `—`). */
export type PnlTableRow = {
  key: string;
  href: string | null;
  name?: string;
  pmUserName?: string | null;
  status?: string;
  quoteKrw: number | null;
  confirmedCostKrw: number | null;
  profitKrw: number | null;
  profitRatePct: number | null;
  expectedCostKrw: number | null;
  basisKind: PnlListRowDto["basisKind"];
  weakestTier: PnlListRowDto["weakestTier"];
  uncomputableTag: string | null;
};

/** 행 DTO → 표 행. 키는 id, project.value를 못 보는 계정은 id 키가 없으므로 쪽 안 순번(식별이 아니다). */
export function toPnlTableRow(row: PnlListRowDto, index: number): PnlTableRow {
  return {
    key: row.id ?? String(index),
    ...(row.name !== undefined ? { name: row.name } : {}),
    href: pnlRowHref(row),
    ...(row.pmUserName !== undefined ? { pmUserName: row.pmUserName } : {}),
    ...(row.status !== undefined ? { status: row.status } : {}),
    quoteKrw: row.quoteKrw,
    confirmedCostKrw: row.confirmedCostKrw,
    profitKrw: row.profitKrw,
    profitRatePct: row.profitRatePct,
    expectedCostKrw: row.expectedCostKrw,
    basisKind: row.basisKind,
    weakestTier: row.weakestTier,
    uncomputableTag: uncomputableTag(row),
  };
}

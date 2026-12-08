import type { Viewer } from "@/domain/viewer";
import { can } from "@/domain/permissions/can";
import { visible } from "@/domain/permissions/visible";
import { registerDto } from "@/domain/permissions/dto-registry";
import type { PnlResult, PnlTier, PnlUncomputableCode } from "@/domain/pnl/cost";

// 13-01(PL-03 · PL-07) — 손익 보기 · 근거 보기 판정 한 곳과 DTO. 판정은 can · visible만 쓴다(계급 id · 조직 이름 없음 — PL-07).
// 손익 보기(B) = 메뉴 pnl 보기 ∧ quote.amount ∧ revenue.issued_amount(지금 상세 손익과 같은 금액 항목),
// 근거 보기(C) = B ∧ pnl.amount(기존 정보 항목 재사용 — 새 키 없음, 결정 R1). 보일 수 없는 키는 DTO에 싣지 않는다(키 부재).

export type PnlAccess = { view: boolean; evidence: boolean };

const PNL_NUMBER_ITEMS = ["quote.amount", "revenue.issued_amount"] as const;
const PNL_EVIDENCE_ITEMS = ["quote.amount", "revenue.issued_amount", "pnl.amount"] as const;

export async function pnlAccess(viewer: Viewer): Promise<PnlAccess> {
  if (!(await can(viewer, "pnl", "view"))) return { view: false, evidence: false };
  for (const item of PNL_NUMBER_ITEMS) if (!(await visible(viewer, item))) return { view: false, evidence: false };
  return { view: true, evidence: await visible(viewer, "pnl.amount") };
}

/** B 계급이 보는 계산 불가 — 건수와 사유만(금액 없음). 줄 없는 문서 금액은 근거 전용 orphanAmountKrw. */
export type PnlUncomputableDto = { code: PnlUncomputableCode; count: number; reason?: "견적 없음" | "발행액 없음" };

/** 상세 · 인쇄 · /projects 머리글이 읽는 손익 요약. no_revision이면 숫자 칸 · weakestTier가 null이다. */
export type PnlSummaryDto = {
  kind: PnlResult["kind"];
  formulaVersion: number;
  basisKind: "quote" | "issued";
  basisKrw: number | null;
  quoteKrw: number | null;
  expectedCostKrw: number | null;
  confirmedCostKrw: number | null;
  costByTier: Record<PnlTier, number> | null;
  weakestTier: PnlTier | null;
  profitKrw: number | null;
  /** 백분율(25%면 25, 버리지 않음 — 결정 P12). 기준 ≤ 0이면 null. */
  profitRatePct: number | null;
  uncomputable: PnlUncomputableDto[];
  /** 13-10이 채운다 — 지금은 늘 null. */
  frozen: null;
  /** 완료인데 스냅샷이 없음(13-10 전에는 완료 프로젝트 모두). */
  notFrozen: boolean;
  /** 13-10이 채운다 — 지금은 늘 null. */
  changedSinceFrozen: null;
  /** 근거 보기(C)만 — 근거 화면 링크를 그릴 수 있다. */
  drillable?: true;
  /** 근거 보기(C)이고 줄 없는 문서를 모두 볼 수 있을 때만(결정 R8). */
  orphanAmountKrw?: number;
};

type SummaryKey = keyof PnlSummaryDto;

// 누수 스캔 등록 — 숫자 · 굳기 · 계산 불가 · 고정 칸은 손익 보기 all-of, 근거 전용 키는 pnl.amount까지 all-of.
const PNL_SUMMARY_FIELDS: ReadonlyArray<{ key: SummaryKey; infoItem: readonly string[] }> = [
  ...(
    [
      "kind",
      "formulaVersion",
      "basisKind",
      "basisKrw",
      "quoteKrw",
      "expectedCostKrw",
      "confirmedCostKrw",
      "costByTier",
      "weakestTier",
      "profitKrw",
      "profitRatePct",
      "uncomputable",
      "frozen",
      "notFrozen",
      "changedSinceFrozen",
    ] as const
  ).map((key) => ({ key, infoItem: PNL_NUMBER_ITEMS })),
  { key: "drillable", infoItem: PNL_EVIDENCE_ITEMS },
  { key: "orphanAmountKrw", infoItem: PNL_EVIDENCE_ITEMS },
];

function uncomputableDto(result: PnlResult): PnlUncomputableDto[] {
  return result.uncomputable.map((entry) => ({ code: entry.code, count: entry.count, ...(entry.reason ? { reason: entry.reason } : {}) }));
}

/**
 * 손익 보기(B) 아니면 null. B는 숫자 · 굳기 세 금액 · weakestTier · 계산 불가 건수와 사유, C만 drillable · orphanAmountKrw(호출자가
 * pnlDocVisibility로 줄 없는 문서를 모두 볼 수 있을 때만 넘긴다).
 */
export function toPnlSummaryDto(
  result: PnlResult,
  access: PnlAccess,
  extra: { notFrozen: boolean; orphanAmountKrw?: number },
): PnlSummaryDto | null {
  if (!access.view) return null;
  const dto: PnlSummaryDto = {
    kind: result.kind,
    formulaVersion: result.formulaVersion,
    basisKind: result.basisKind,
    basisKrw: result.basisKrw,
    quoteKrw: result.quoteKrw,
    expectedCostKrw: result.expectedCostKrw,
    confirmedCostKrw: result.confirmedCostKrw,
    costByTier: result.costByTier,
    weakestTier: result.weakestTier,
    profitKrw: result.profitKrw,
    profitRatePct: result.profitRatePct,
    uncomputable: uncomputableDto(result),
    frozen: null,
    notFrozen: extra.notFrozen,
    changedSinceFrozen: null,
  };
  if (!access.evidence) return dto;
  return { ...dto, drillable: true, ...(extra.orphanAmountKrw !== undefined ? { orphanAmountKrw: extra.orphanAmountKrw } : {}) };
}

registerDto({ name: "PnlSummaryDto", fields: PNL_SUMMARY_FIELDS });

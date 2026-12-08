import { expenseCostBasis } from "@/domain/evidence-reviews/cost-basis";
import { diffKrw, sumKrw } from "@/domain/money";
import { profitBasisFor } from "@/domain/projects/list-view";

// 13-01(PL-01 · PL-02 · PL-05 · PL-06) — 프로젝트 손익 한 식. 목록 · 상세 · 인쇄 · 스냅샷이 이 함수 하나에서 숫자를 받는다.
// 줄 비용 = 연결 문서(승인 지출결의 · 카드 사용)가 있으면 문서 공급가 합, 없으면 견적 줄 실행가. 문서 굳기는 expenseCostBasis가 정한다
// (살아 있는 증빙 → 증빙 확정, 없으면 승인됨 — 사용자 카드 U1). DB · 세션 · server-only를 import하지 않는다(단위 시험이 DB 없이 돈다).

export const PNL_FORMULA_VERSION = 1;

/** 화면 낱말: proven 증빙 확정 · approved 승인됨 · estimated 실행가 추정. */
export type PnlTier = "proven" | "approved" | "estimated";
export type PnlUncomputableCode = "NO_BASIS" | "ORPHAN_DOC" | "MISSING_AMOUNT" | "NO_CURRENT_REVISION";
export type PnlLineKind = "quote" | "out_of_quote" | "adjustment" | "commission";

export type PnlLineInput = {
  id: string;
  no: number;
  label: string;
  kind: PnlLineKind;
  cancelled: boolean;
  quoteAmountKrw: number;
  executionAmountKrw: number;
  /** 대납 세금 조정 줄의 원 지출결의(그 문서의 증빙 유무) — 그 밖은 null. */
  sourceExpense: { hasEvidence: boolean } | null;
};

/** 승인 안 된 지출결의는 리포지토리가 싣지 않는다. currentLineId = 계보가 닿는 현재 차수 줄(없으면 null). */
export type PnlDocInput = {
  id: string;
  kind: "expense" | "card";
  number: string | null;
  currentLineId: string | null;
  amountKrw: number | null;
  hasEvidence: boolean;
};

export type PnlInput = {
  project: { status: string; issuedCount: number; issuedSumKrw: number; hasCurrentRevision: boolean };
  lines: readonly PnlLineInput[];
  docs: readonly PnlDocInput[];
};

/** 트레이스 행 — 문서 행, 또는 문서 없는 줄의 `kind: "line"` 행(docId null · 금액 = 실행가). */
export type PnlDocTrace = { docId: string | null; kind: "expense" | "card" | "line"; number: string | null; amountKrw: number | null; tier: PnlTier };

export type PnlLineTrace = {
  lineId: string;
  no: number;
  label: string;
  kind: PnlLineKind;
  cancelled: boolean;
  executionAmountKrw: number;
  costKrw: number;
  byTier: Record<PnlTier, number>;
  docs: PnlDocTrace[];
};

export type PnlUncomputable = { code: PnlUncomputableCode; count: number; amountKrw: number | null; reason?: "견적 없음" | "발행액 없음" };

type PnlCommon = {
  formulaVersion: number;
  basisKind: "quote" | "issued";
  uncomputable: PnlUncomputable[];
  lines: PnlLineTrace[];
  orphanDocs: PnlDocTrace[];
};

export type PnlOkResult = PnlCommon & {
  kind: "ok";
  basisKrw: number;
  quoteKrw: number;
  expectedCostKrw: number;
  confirmedCostKrw: number;
  costByTier: Record<PnlTier, number>;
  weakestTier: PnlTier | null;
  profitKrw: number;
  profitRatePct: number | null;
};

/** 견적 차수가 없는 프로젝트 — 숫자 칸 · 굳기는 모두 null(프로젝트 전체 계산 불가). */
export type PnlNoRevisionResult = PnlCommon & {
  kind: "no_revision";
  basisKrw: null;
  quoteKrw: null;
  expectedCostKrw: null;
  confirmedCostKrw: null;
  costByTier: null;
  weakestTier: null;
  profitKrw: null;
  profitRatePct: null;
};

export type PnlResult = PnlOkResult | PnlNoRevisionResult;

const EMPTY_TIERS = (): Record<PnlTier, number> => ({ proven: 0, approved: 0, estimated: 0 });

/** 수익률(백분율, 버리지 않음 — 25%면 25). 기준 ≤ 0이면 null. 라이브 · 목록 합계 · 고정 값이 모두 이 함수(결정 P12). */
export function profitRatePctOf(profitKrw: number, basisKrw: number): number | null {
  if (basisKrw <= 0) return null;
  return (profitKrw * 100) / basisKrw;
}

/**
 * 프로젝트 손익 한 식. 수익금 = 매출 기준 − 확정 비용(사용자 카드 2026-12-08, v1.0 D-903 대체) — 예상 비용은 따로 보인다.
 * 매출 기준은 /projects와 같은 profitBasisFor(정산 · 완료이고 발행 줄이 있으면 발행 공급가 합, 그 밖은 견적).
 */
export function computeProjectPnl(input: PnlInput): PnlResult {
  const basisKind = profitBasisFor(input.project.status, input.project.issuedCount);
  const docsByLine = new Map<string, PnlDocInput[]>();
  for (const doc of input.docs) {
    if (doc.currentLineId === null || doc.amountKrw === null) continue;
    docsByLine.set(doc.currentLineId, [...(docsByLine.get(doc.currentLineId) ?? []), doc]);
  }

  const lines: PnlLineTrace[] = input.lines.map((line) => {
    const byTier = EMPTY_TIERS();
    const docs: PnlDocTrace[] = [];
    const lineDocs = docsByLine.get(line.id) ?? [];
    if (lineDocs.length > 0) {
      for (const doc of lineDocs) {
        const amountKrw = doc.amountKrw ?? 0;
        const basis = expenseCostBasis({ hasEvidence: doc.hasEvidence, supplyKrw: amountKrw, lineExecutionKrw: line.executionAmountKrw });
        const tier: PnlTier = basis.kind === "confirmed" ? "proven" : "approved";
        byTier[tier] = sumKrw([byTier[tier], basis.amountKrw]);
        docs.push({ docId: doc.id, kind: doc.kind, number: doc.number, amountKrw: basis.amountKrw, tier });
      }
    } else {
      byTier.estimated = line.executionAmountKrw;
      docs.push({ docId: null, kind: "line", number: null, amountKrw: line.executionAmountKrw, tier: "estimated" });
    }
    return {
      lineId: line.id,
      no: line.no,
      label: line.label,
      kind: line.kind,
      cancelled: line.cancelled,
      executionAmountKrw: line.executionAmountKrw,
      costKrw: sumKrw([byTier.proven, byTier.approved, byTier.estimated]),
      byTier,
      docs,
    };
  });

  const costByTier: Record<PnlTier, number> = {
    proven: sumKrw(lines.map((line) => line.byTier.proven)),
    approved: sumKrw(lines.map((line) => line.byTier.approved)),
    estimated: sumKrw(lines.map((line) => line.byTier.estimated)),
  };
  const quoteKrw = sumKrw(input.lines.map((line) => line.quoteAmountKrw));
  const basisKrw = basisKind === "issued" ? input.project.issuedSumKrw : quoteKrw;
  const confirmedCostKrw = costByTier.proven;
  const profitKrw = diffKrw(basisKrw, confirmedCostKrw);
  return {
    kind: "ok",
    formulaVersion: PNL_FORMULA_VERSION,
    basisKind,
    basisKrw,
    quoteKrw,
    expectedCostKrw: sumKrw(lines.map((line) => line.costKrw)),
    confirmedCostKrw,
    costByTier,
    weakestTier: null,
    profitKrw,
    profitRatePct: profitRatePctOf(profitKrw, basisKrw),
    uncomputable: [],
    lines,
    orphanDocs: [],
  };
}

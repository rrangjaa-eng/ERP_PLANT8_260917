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

// 굳기 약한 순서 — weakestTier는 트레이스 행이 있는 굳기 중 가장 앞의 것(금액 부호 · 크기가 아니라 행의 존재로 센다, 결정 R6).
const TIER_WEAKEST_FIRST: readonly PnlTier[] = ["estimated", "approved", "proven"];

// 문서 없는 줄의 굳기(결정 R6) — 조정 줄은 승인됨(대납 세금 줄은 원 지출결의 굳기), 견적 · 견적 외 · 수수료 줄은 실행가 추정.
function docLessTier(line: PnlLineInput): PnlTier {
  if (line.kind !== "adjustment") return "estimated";
  return line.sourceExpense?.hasEvidence ? "proven" : "approved";
}

// 문서 굳기는 expenseCostBasis 하나가 정한다(다시 만들지 않는다) — 확정 → 증빙 확정, 예상 → 승인됨(카드 사용도 같다, 결정 R5).
function docTrace(doc: PnlDocInput & { amountKrw: number }, lineExecutionKrw: number): PnlDocTrace {
  const basis = expenseCostBasis({ hasEvidence: doc.hasEvidence, supplyKrw: doc.amountKrw, lineExecutionKrw });
  return { docId: doc.id, kind: doc.kind, number: doc.number, amountKrw: basis.amountKrw, tier: basis.kind === "confirmed" ? "proven" : "approved" };
}

function lineTrace(line: PnlLineInput, lineDocs: readonly (PnlDocInput & { amountKrw: number })[]): PnlLineTrace {
  // 문서가 1건 이상이면 문서 합이 실행가를 대체한다(부분 집행도 — 결정 R4). 없으면 실행가 행 하나, 취소 줄은 비용 0이라 행이 없다(결정 R7).
  const docs: PnlDocTrace[] =
    lineDocs.length > 0
      ? lineDocs.map((doc) => docTrace(doc, line.executionAmountKrw))
      : line.cancelled
        ? []
        : [{ docId: null, kind: "line", number: null, amountKrw: line.executionAmountKrw, tier: docLessTier(line) }];
  const byTier = EMPTY_TIERS();
  for (const tier of TIER_WEAKEST_FIRST) byTier[tier] = sumKrw(docs.flatMap((trace) => (trace.tier === tier && trace.amountKrw !== null ? [trace.amountKrw] : [])));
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
}

function hasAmount(doc: PnlDocInput): doc is PnlDocInput & { amountKrw: number } {
  return doc.amountKrw !== null;
}

/**
 * 프로젝트 손익 한 식. 수익금 = 매출 기준 − 확정 비용(사용자 카드 2026-12-08, v1.0 D-903 대체) — 예상 비용은 따로 보인다.
 * 매출 기준은 /projects와 같은 profitBasisFor(정산 · 완료이고 발행 줄이 있으면 발행 공급가 합, 그 밖은 견적).
 * 계산할 수 없는 것은 0으로 채우지 않고 uncomputable로 드러낸다: 금액 없는 승인 문서(MISSING_AMOUNT — 그 문서만 빠지고 줄은 다른 문서 ·
 * 실행가로 센다), 현재 차수에 닿지 않는 문서(ORPHAN_DOC — 합계 제외 · 건수와 금액), 기준 ≤ 0(NO_BASIS — 수익률만), 차수 없음(no_revision).
 */
export function computeProjectPnl(input: PnlInput): PnlResult {
  const basisKind = profitBasisFor(input.project.status, input.project.issuedCount);
  if (!input.project.hasCurrentRevision) {
    return {
      kind: "no_revision",
      formulaVersion: PNL_FORMULA_VERSION,
      basisKind,
      basisKrw: null,
      quoteKrw: null,
      expectedCostKrw: null,
      confirmedCostKrw: null,
      costByTier: null,
      weakestTier: null,
      profitKrw: null,
      profitRatePct: null,
      uncomputable: [{ code: "NO_CURRENT_REVISION", count: 1, amountKrw: null }],
      lines: [],
      orphanDocs: [],
    };
  }

  const lineIds = new Set(input.lines.map((line) => line.id));
  const missing = input.docs.filter((doc) => !hasAmount(doc));
  const priced = input.docs.filter(hasAmount);
  const orphans = priced.filter((doc) => doc.currentLineId === null || !lineIds.has(doc.currentLineId));
  const docsByLine = new Map<string, (PnlDocInput & { amountKrw: number })[]>();
  for (const doc of priced) {
    if (doc.currentLineId === null || !lineIds.has(doc.currentLineId)) continue;
    const list = docsByLine.get(doc.currentLineId);
    if (list) list.push(doc);
    else docsByLine.set(doc.currentLineId, [doc]);
  }

  const lines = input.lines.map((line) => lineTrace(line, docsByLine.get(line.id) ?? []));
  const costByTier = EMPTY_TIERS();
  for (const tier of TIER_WEAKEST_FIRST) costByTier[tier] = sumKrw(lines.map((trace) => trace.byTier[tier]));
  const presentTiers = new Set(lines.flatMap((trace) => trace.docs.map((row) => row.tier)));
  const weakestTier = TIER_WEAKEST_FIRST.find((tier) => presentTiers.has(tier)) ?? null;

  const quoteKrw = sumKrw(input.lines.map((line) => line.quoteAmountKrw));
  const basisKrw = basisKind === "issued" ? input.project.issuedSumKrw : quoteKrw;
  const confirmedCostKrw = costByTier.proven;
  const profitKrw = diffKrw(basisKrw, confirmedCostKrw);

  const uncomputable: PnlUncomputable[] = [];
  if (basisKrw <= 0) uncomputable.push({ code: "NO_BASIS", count: 1, amountKrw: null, reason: basisKind === "issued" ? "발행액 없음" : "견적 없음" });
  if (orphans.length > 0) uncomputable.push({ code: "ORPHAN_DOC", count: orphans.length, amountKrw: sumKrw(orphans.map((doc) => doc.amountKrw)) });
  if (missing.length > 0) uncomputable.push({ code: "MISSING_AMOUNT", count: missing.length, amountKrw: null });

  return {
    kind: "ok",
    formulaVersion: PNL_FORMULA_VERSION,
    basisKind,
    basisKrw,
    quoteKrw,
    expectedCostKrw: sumKrw(lines.map((trace) => trace.costKrw)),
    confirmedCostKrw,
    costByTier,
    weakestTier,
    profitKrw,
    profitRatePct: profitRatePctOf(profitKrw, basisKrw),
    uncomputable,
    lines,
    // 줄 없는 문서의 굳기도 같은 함수로 정한다(근거 화면이 그대로 쓴다) — 견줄 줄이 없어 실행가 폴백은 0이지만 금액이 있는 문서만 여기 온다.
    orphanDocs: orphans.map((doc) => docTrace(doc, 0)),
  };
}

/** 행 태그 건수 — 모든 사유 합(기준 없음 포함, 결정 P7). */
export function uncomputableCount(result: PnlResult): number {
  return sumKrw(result.uncomputable.map((entry) => entry.count));
}

const EXCLUDED_CODES: ReadonlySet<PnlUncomputableCode> = new Set(["ORPHAN_DOC", "MISSING_AMOUNT", "NO_CURRENT_REVISION"]);

/** 합계 줄 「제외」 — 합계에서 빠진 것(줄 없는 문서 · 금액 없는 문서 · 견적 차수 없는 프로젝트)만(결정 P7). */
export function excludedCount(result: PnlResult): number {
  return sumKrw(result.uncomputable.flatMap((entry) => (EXCLUDED_CODES.has(entry.code) ? [entry.count] : [])));
}

/** /pnl 목록 합계 칸. 합계 수익률은 호출자가 profitRatePctOf(profitKrw, basisKrw)로 센다(결정 P12 · P18). */
export type PnlTotals = {
  count: number;
  quoteKrw: number;
  basisKrw: number;
  expectedCostKrw: number;
  confirmedCostKrw: number;
  profitKrw: number;
  excludedCount: number;
};

export function emptyPnlTotals(): PnlTotals {
  return { count: 0, quoteKrw: 0, basisKrw: 0, expectedCostKrw: 0, confirmedCostKrw: 0, profitKrw: 0, excludedCount: 0 };
}

/**
 * 목록 합계를 조각마다 쌓는다(결정 P11). ok 결과만 금액 칸에 더하고 no_revision은 칸에서 빠진다 — excludedCount는 모든 결과에서 센다.
 * 더한 뒤 칸 하나라도 안전 정수가 아니면 RangeError — 조용히 틀린 합을 내지 않는다(/plan-eng-review N9).
 */
export function accumulatePnlTotals(acc: PnlTotals, results: Iterable<PnlResult>): PnlTotals {
  const next = { ...acc };
  for (const result of results) {
    next.count += 1;
    next.excludedCount += excludedCount(result);
    if (result.kind !== "ok") continue;
    next.quoteKrw = sumKrw([next.quoteKrw, result.quoteKrw]);
    next.basisKrw = sumKrw([next.basisKrw, result.basisKrw]);
    next.expectedCostKrw = sumKrw([next.expectedCostKrw, result.expectedCostKrw]);
    next.confirmedCostKrw = sumKrw([next.confirmedCostKrw, result.confirmedCostKrw]);
    next.profitKrw = sumKrw([next.profitKrw, result.profitKrw]);
  }
  for (const [key, value] of Object.entries(next)) {
    if (!Number.isSafeInteger(value)) throw new RangeError(`손익 합계 칸이 안전 정수 범위를 넘었습니다: ${key}`);
  }
  return next;
}

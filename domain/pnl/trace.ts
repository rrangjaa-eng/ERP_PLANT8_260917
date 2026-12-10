import { profitRatePctOf, type PnlDocTrace, type PnlLineKind, type PnlLineTrace, type PnlResult, type PnlTier, type PnlUncomputable, type PnlUncomputableCode } from "@/domain/pnl/cost";
import type { PnlSnapshotRow } from "@/repositories/pnl-snapshots";

// 13-10(PL-04 · 결정 P16 · U5 · R6 · P17) — 스냅샷 트레이스 모양 · 만들기 · 읽기 가드 · 고정 결과 되살리기. DB를 import하지 않는다(단위 시험).
// 쓰기(domain/pnl/snapshot.ts)와 읽기(domain/pnl/load.ts)가 함께 쓴다 — 두 파일이 서로를 import하지 않게 여기에 둔다.
// 트레이스는 id · 종류 · 금액 · 굳기와 승인 당시 증빙 기록 id만 — 줄 이름 · 문서 번호 · 거래처 같은 자유 글자는 담지 않는다(근거 화면이 id로 지금 읽는다).

/** 문서 항목. evidenceRecordIds = 그 문서 자기 붙임, requestEvidenceRecordIds = 카드 사용의 원 구매 요청 붙임 — 합치지 않는다(R2-1). 비면 키째 없다. */
export type PnlSnapshotDoc = {
  docId: string | null;
  kind: "expense" | "card" | "line";
  amountKrw: number | null;
  tier: PnlTier;
  evidenceRecordIds?: string[];
  purchaseRequestId?: string;
  requestEvidenceRecordIds?: string[];
};

/** 줄 항목 — 표시 순번(no)은 배열 순서(1부터)라 담지 않는다. executionAmountKrw는 승인 당시 줄 실행가(고정 남은 실행가의 재료). */
export type PnlSnapshotLine = {
  lineId: string;
  kind: PnlLineKind;
  cancelled: boolean;
  executionAmountKrw: number;
  costKrw: number;
  byTier: Record<PnlTier, number>;
  docs: PnlSnapshotDoc[];
};

export type PnlSnapshotTrace = { lines: PnlSnapshotLine[]; orphanDocs: PnlSnapshotDoc[]; uncomputable: PnlUncomputable[]; weakestTier: PnlTier | null };

/** 승인 당시 살아 있던 붙임의 증빙 기록 id — own: 문서 id → 자기 붙임, requestOf: 카드 사용 id → 원 구매 요청 id, request: 구매 요청 id → 그 붙임. */
export type SnapshotEvidenceIds = {
  own: ReadonlyMap<string, readonly string[]>;
  requestOf: ReadonlyMap<string, string>;
  request: ReadonlyMap<string, readonly string[]>;
};

function snapshotDoc(doc: PnlDocTrace, evidence: SnapshotEvidenceIds): PnlSnapshotDoc {
  const own = doc.docId ? (evidence.own.get(doc.docId) ?? []) : [];
  const requestId = doc.kind === "card" && doc.docId ? evidence.requestOf.get(doc.docId) : undefined;
  const requested = requestId ? (evidence.request.get(requestId) ?? []) : [];
  return {
    docId: doc.docId,
    kind: doc.kind,
    amountKrw: doc.amountKrw,
    tier: doc.tier,
    ...(own.length > 0 ? { evidenceRecordIds: [...own] } : {}),
    ...(requestId ? { purchaseRequestId: requestId } : {}),
    ...(requested.length > 0 ? { requestEvidenceRecordIds: [...requested] } : {}),
  };
}

export function toSnapshotTrace(result: PnlResult, evidence: SnapshotEvidenceIds): PnlSnapshotTrace {
  return {
    lines: result.lines.map((line) => ({
      lineId: line.lineId,
      kind: line.kind,
      cancelled: line.cancelled,
      executionAmountKrw: line.executionAmountKrw,
      costKrw: line.costKrw,
      byTier: { ...line.byTier },
      docs: line.docs.map((doc) => snapshotDoc(doc, evidence)),
    })),
    orphanDocs: result.orphanDocs.map((doc) => snapshotDoc(doc, evidence)),
    uncomputable: result.uncomputable.map((entry) => ({ ...entry })),
    weakestTier: result.weakestTier,
  };
}

// ── 읽기 가드 ────────────────────────────────────────────────────────────────────────────────

// 가드 집합은 유니온 전부를 키로 가진 Record에서 만든다 — cost.ts 유니온에 값이 늘거나 줄면 여기서 컴파일 오류(/review R10).
const keysOf = (record: Record<string, true>): ReadonlySet<string> => new Set(Object.keys(record));
const TIERS = keysOf({ proven: true, approved: true, estimated: true } satisfies Record<PnlTier, true>);
const LINE_KINDS = keysOf({ quote: true, out_of_quote: true, adjustment: true, commission: true } satisfies Record<PnlLineKind, true>);
const DOC_KINDS = keysOf({ expense: true, card: true, line: true } satisfies Record<PnlSnapshotDoc["kind"], true>);
const UNCOMPUTABLE_CODES = keysOf({ NO_BASIS: true, ORPHAN_DOC: true, MISSING_AMOUNT: true, NO_CURRENT_REVISION: true } satisfies Record<PnlUncomputableCode, true>);
const REASONS = keysOf({ "견적 없음": true, "발행액 없음": true } satisfies Record<NonNullable<PnlUncomputable["reason"]>, true>);

type Shape = Record<string, unknown>;

const isObject = (value: unknown): value is Shape => typeof value === "object" && value !== null && !Array.isArray(value);
const isKrw = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value);
const isIds = (value: unknown): value is string[] => Array.isArray(value) && value.every((id) => typeof id === "string");
const isTier = (value: unknown): value is PnlTier => typeof value === "string" && TIERS.has(value);

function isTierAmounts(value: unknown): value is Record<PnlTier, number> {
  return isObject(value) && isKrw(value.proven) && isKrw(value.approved) && isKrw(value.estimated);
}

function isDoc(value: unknown): value is PnlSnapshotDoc {
  if (!isObject(value)) return false;
  if (!(value.docId === null || typeof value.docId === "string")) return false;
  if (typeof value.kind !== "string" || !DOC_KINDS.has(value.kind)) return false;
  if (!(value.amountKrw === null || isKrw(value.amountKrw))) return false;
  if (!isTier(value.tier)) return false;
  if ("evidenceRecordIds" in value && !isIds(value.evidenceRecordIds)) return false;
  if ("requestEvidenceRecordIds" in value && !isIds(value.requestEvidenceRecordIds)) return false;
  if ("purchaseRequestId" in value && typeof value.purchaseRequestId !== "string") return false;
  return true;
}

function isLine(value: unknown): value is PnlSnapshotLine {
  if (!isObject(value)) return false;
  if (typeof value.lineId !== "string" || typeof value.kind !== "string" || !LINE_KINDS.has(value.kind)) return false;
  if (typeof value.cancelled !== "boolean" || !isKrw(value.executionAmountKrw) || !isKrw(value.costKrw) || !isTierAmounts(value.byTier)) return false;
  return Array.isArray(value.docs) && value.docs.every(isDoc);
}

function isUncomputable(value: unknown): value is PnlUncomputable {
  if (!isObject(value)) return false;
  if (typeof value.code !== "string" || !UNCOMPUTABLE_CODES.has(value.code) || !isKrw(value.count)) return false;
  if (!(value.amountKrw === null || isKrw(value.amountKrw))) return false;
  return !("reason" in value) || (typeof value.reason === "string" && REASONS.has(value.reason));
}

/** 저장된 트레이스 jsonb를 검사한다 — 모양이 틀리면 null(라이브로 대체하지 않는다 · 근거 화면이 오류 상태). weakestTier null · 증빙 id 키 부재는 정상. */
export function parseSnapshotTrace(value: unknown): PnlSnapshotTrace | null {
  if (!isObject(value)) return null;
  if (!Array.isArray(value.lines) || !value.lines.every(isLine)) return null;
  if (!Array.isArray(value.orphanDocs) || !value.orphanDocs.every(isDoc)) return null;
  if (!Array.isArray(value.uncomputable) || !value.uncomputable.every(isUncomputable)) return null;
  if (!(value.weakestTier === null || isTier(value.weakestTier))) return null;
  return { lines: value.lines, orphanDocs: value.orphanDocs, uncomputable: value.uncomputable, weakestTier: value.weakestTier };
}

// ── 고정 결과 ────────────────────────────────────────────────────────────────────────────────

function docTraceOf(doc: PnlSnapshotDoc): PnlDocTrace {
  return { docId: doc.docId, kind: doc.kind, number: null, amountKrw: doc.amountKrw, tier: doc.tier };
}

/**
 * 스냅샷 행 → 고정 PnlResult. 숫자는 저장 칸 그대로(다시 세지 않는다), 수익률만 profitRatePctOf(저장된 수익금, 저장된 매출 기준)(결정 P12).
 * 굳기 · 줄 · 문서는 트레이스 그대로(결정 R6). 자유 글자(줄 이름 · 문서 번호)는 비워 둔다 — 근거 화면이 id로 지금 읽는다. 트레이스가 가드를
 * 통과하지 못하면(null) 줄 · 계산 불가는 비고 숫자 칸만 남는다(근거 화면은 오류 상태).
 */
export function frozenResultOf(row: PnlSnapshotRow, trace: PnlSnapshotTrace | null): PnlResult {
  const basisKind: "quote" | "issued" = row.basisKind === "issued" ? "issued" : "quote";
  const lines: PnlLineTrace[] = (trace?.lines ?? []).map((line, index) => ({
    lineId: line.lineId,
    no: index + 1,
    label: "",
    kind: line.kind,
    cancelled: line.cancelled,
    executionAmountKrw: line.executionAmountKrw,
    costKrw: line.costKrw,
    byTier: { ...line.byTier },
    docs: line.docs.map(docTraceOf),
  }));
  const common = {
    formulaVersion: row.formulaVersion,
    basisKind,
    uncomputable: trace?.uncomputable ?? [],
    lines,
    orphanDocs: (trace?.orphanDocs ?? []).map(docTraceOf),
  };
  const { basisKrw, quoteKrw, expectedCostKrw, confirmedCostKrw, costProvenKrw, costApprovedKrw, costEstimatedKrw, profitKrw } = row;
  if (
    row.resultKind !== "ok" ||
    basisKrw === null ||
    quoteKrw === null ||
    expectedCostKrw === null ||
    confirmedCostKrw === null ||
    costProvenKrw === null ||
    costApprovedKrw === null ||
    costEstimatedKrw === null ||
    profitKrw === null
  ) {
    return {
      ...common,
      kind: "no_revision",
      basisKrw: null,
      quoteKrw: null,
      expectedCostKrw: null,
      confirmedCostKrw: null,
      costByTier: null,
      weakestTier: null,
      profitKrw: null,
      profitRatePct: null,
    };
  }
  return {
    ...common,
    kind: "ok",
    basisKrw,
    quoteKrw,
    expectedCostKrw,
    confirmedCostKrw,
    costByTier: { proven: costProvenKrw, approved: costApprovedKrw, estimated: costEstimatedKrw },
    weakestTier: trace?.weakestTier ?? null,
    profitKrw,
    profitRatePct: profitRatePctOf(profitKrw, basisKrw),
  };
}

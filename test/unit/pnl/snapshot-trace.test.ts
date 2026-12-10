import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { computeProjectPnl, type PnlDocInput, type PnlLineInput, type PnlOkResult } from "@/domain/pnl/cost";
import { parseSnapshotTrace, toSnapshotTrace, type SnapshotEvidenceIds } from "@/domain/pnl/snapshot";
import { frozenResultOf } from "@/domain/pnl/trace";
import type { PnlSnapshotRow } from "@/repositories/pnl-snapshots";

// 13-10(PL-04 · 결정 P16 · U5 · R6 · P17) — 스냅샷 트레이스 모양을 DB 없이 고정한다. 자유 글자(줄 이름 · 문서 번호 · 거래처) 없이 id · 종류 ·
// 금액 · 굳기와 승인 당시 증빙 id만 담고, 기본 줄 상한 300 × 줄당 문서 3건에서 256KB 미만이다. 카드 문서의 자기 붙임 id와 원 구매 요청 붙임 id는
// 합치지 않는다(/plan-ceo-review R2-1). 읽기 가드는 weakestTier null · 증빙 id 키 부재를 받고 금액이 숫자가 아닌 트레이스를 거부한다.

const BIG = 9_999_999_999_999; // 13자리

function bigWorld(): { result: PnlOkResult; evidence: SnapshotEvidenceIds; lines: PnlLineInput[] } {
  const lines: PnlLineInput[] = [];
  const docs: PnlDocInput[] = [];
  const own = new Map<string, string[]>();
  const requestOf = new Map<string, string>();
  const request = new Map<string, string[]>();
  for (let index = 0; index < 300; index += 1) {
    const id = randomUUID();
    lines.push({ id, no: index + 1, label: `줄 이름 ${index}`, kind: "quote", cancelled: false, quoteAmountKrw: BIG, executionAmountKrw: BIG - index, sourceExpense: null });
    for (let n = 0; n < 2; n += 1) {
      const docId = randomUUID();
      docs.push({ id: docId, kind: "expense", number: `E-2026-${index}-${n}`, currentLineId: id, amountKrw: BIG, hasEvidence: true });
      own.set(docId, [randomUUID()]);
    }
    const cardId = randomUUID();
    const requestId = randomUUID();
    docs.push({ id: cardId, kind: "card", number: `K-2026-${index}`, currentLineId: id, amountKrw: BIG, hasEvidence: true });
    requestOf.set(cardId, requestId);
    request.set(requestId, [randomUUID()]);
  }
  const result = computeProjectPnl({ project: { status: "settling", issuedCount: 0, issuedSumKrw: 0, hasCurrentRevision: true }, lines, docs });
  if (result.kind !== "ok") throw new Error("ok 결과 아님");
  return { result, evidence: { own, requestOf, request }, lines };
}

function keysDeep(value: unknown, into = new Set<string>()): Set<string> {
  if (Array.isArray(value)) for (const item of value) keysDeep(item, into);
  else if (typeof value === "object" && value !== null) {
    for (const [key, inner] of Object.entries(value)) {
      into.add(key);
      keysDeep(inner, into);
    }
  }
  return into;
}

describe("스냅샷 트레이스 — 크기 · 자유 글자 · 실행가 · 주인별 증빙 id", () => {
  it("줄 300 × 문서 3건(13자리 금액 · 문서마다 당시 증빙 id 1건)이 256KB 미만이고 label · number · vendorName 키가 없다", () => {
    const { result, evidence } = bigWorld();
    const trace = toSnapshotTrace(result, evidence);
    const bytes = Buffer.byteLength(JSON.stringify(trace), "utf8");
    expect(bytes).toBeLessThan(256 * 1024);
    const keys = keysDeep(trace);
    for (const free of ["label", "number", "vendorName"]) expect(keys.has(free)).toBe(false);
    expect(trace.lines).toHaveLength(300);
  });

  it("줄 항목마다 executionAmountKrw = 원래 PnlLineTrace 실행가", () => {
    const { result, evidence } = bigWorld();
    const trace = toSnapshotTrace(result, evidence);
    trace.lines.forEach((line, index) => expect(line.executionAmountKrw).toBe(result.lines[index]?.executionAmountKrw));
  });

  it("카드 문서는 자기 붙임이 없으면 evidenceRecordIds 키가 없고, 원 구매 요청 붙임 id는 requestEvidenceRecordIds에만 · purchaseRequestId가 있다", () => {
    const { result, evidence } = bigWorld();
    const trace = toSnapshotTrace(result, evidence);
    const card = trace.lines[0]?.docs.find((doc) => doc.kind === "card");
    const expense = trace.lines[0]?.docs.find((doc) => doc.kind === "expense");
    if (!card || !expense || card.docId === null || expense.docId === null) throw new Error("문서 없음");
    expect("evidenceRecordIds" in card).toBe(false);
    const requestId = evidence.requestOf.get(card.docId);
    expect(card.purchaseRequestId).toBe(requestId);
    expect(card.requestEvidenceRecordIds).toEqual(evidence.request.get(requestId ?? ""));
    expect(expense.evidenceRecordIds).toEqual(evidence.own.get(expense.docId));
    expect("requestEvidenceRecordIds" in expense).toBe(false);
    expect("purchaseRequestId" in expense).toBe(false);
  });

  it("weakestTier · byTier · 문서 굳기를 결과 그대로 옮긴다(결정 R6)", () => {
    const { result, evidence } = bigWorld();
    const trace = toSnapshotTrace(result, evidence);
    expect(trace.weakestTier).toBe(result.weakestTier);
    expect(trace.lines[0]?.byTier).toEqual(result.lines[0]?.byTier);
    expect(trace.lines[0]?.docs.map((doc) => doc.tier)).toEqual(result.lines[0]?.docs.map((doc) => doc.tier));
  });
});

describe("스냅샷 트레이스 읽기 가드", () => {
  it("만든 트레이스는 JSON 왕복 뒤에도 통과한다", () => {
    const { result, evidence } = bigWorld();
    const trace = toSnapshotTrace(result, evidence);
    expect(parseSnapshotTrace(JSON.parse(JSON.stringify(trace)))).toEqual(trace);
  });

  it("weakestTier null(비용 행 없음 — 결정 P17)과 증빙 id 키가 없는 문서 항목을 받는다", () => {
    const trace = {
      lines: [
        { lineId: randomUUID(), kind: "quote", cancelled: true, executionAmountKrw: 1_000, costKrw: 0, byTier: { proven: 0, approved: 0, estimated: 0 }, docs: [] },
        {
          lineId: randomUUID(),
          kind: "quote",
          cancelled: false,
          executionAmountKrw: 1_000,
          costKrw: 600,
          byTier: { proven: 0, approved: 600, estimated: 0 },
          docs: [{ docId: randomUUID(), kind: "expense", amountKrw: 600, tier: "approved" }],
        },
      ],
      orphanDocs: [],
      uncomputable: [],
      weakestTier: null,
    };
    expect(parseSnapshotTrace(trace)).toEqual(trace);
  });

  it("금액 칸이 숫자가 아니거나 굳기가 목록 밖이면 거부한다(null)", () => {
    const line = { lineId: randomUUID(), kind: "quote", cancelled: false, executionAmountKrw: 1_000, costKrw: 1_000, byTier: { proven: 0, approved: 0, estimated: 1_000 }, docs: [] };
    expect(parseSnapshotTrace({ lines: [{ ...line, costKrw: "1000" }], orphanDocs: [], uncomputable: [], weakestTier: null })).toBeNull();
    expect(parseSnapshotTrace({ lines: [{ ...line, byTier: { proven: 0, approved: 0 } }], orphanDocs: [], uncomputable: [], weakestTier: null })).toBeNull();
    expect(parseSnapshotTrace({ lines: [line], orphanDocs: [], uncomputable: [], weakestTier: "unknown" })).toBeNull();
    expect(parseSnapshotTrace({ lines: [{ ...line, docs: [{ docId: null, kind: "line", amountKrw: "x", tier: "estimated" }] }], orphanDocs: [], uncomputable: [], weakestTier: "estimated" })).toBeNull();
    expect(parseSnapshotTrace(null)).toBeNull();
    expect(parseSnapshotTrace({ lines: "x" })).toBeNull();
  });
});

// /review R6(Phase 13 페이즈 게이트 · testing) — 모양이 틀린 트레이스(가드 null)도 숫자 칸은 저장 값 그대로 남고, 줄 · 계산 불가 · 굳기 표지는 빈다.
describe("frozenResultOf(row, null) — 트레이스 가드 실패", () => {
  it("숫자 칸 · 굳기 세 금액 · 수익률은 저장 칸 그대로, 줄 · 줄 없는 문서 · 계산 불가는 빈 배열, weakestTier null", () => {
    const row: PnlSnapshotRow = {
      id: randomUUID(),
      projectId: randomUUID(),
      settlementApprovalId: randomUUID(),
      round: 1,
      takenAt: new Date("2026-12-10T00:00:00Z"),
      takenBy: randomUUID(),
      resultKind: "ok",
      basisKind: "issued",
      basisKrw: 1_000_000,
      quoteKrw: 1_200_000,
      expectedCostKrw: 900_000,
      confirmedCostKrw: 750_000,
      costProvenKrw: 750_000,
      costApprovedKrw: 100_000,
      costEstimatedKrw: 50_000,
      profitKrw: 250_000,
      uncomputableCount: 2,
      excludedKrw: 30_000,
      trace: { lines: "x" },
      formulaVersion: 1,
    };
    expect(parseSnapshotTrace(row.trace)).toBeNull();
    expect(frozenResultOf(row, null)).toEqual({
      kind: "ok",
      formulaVersion: 1,
      basisKind: "issued",
      basisKrw: 1_000_000,
      quoteKrw: 1_200_000,
      expectedCostKrw: 900_000,
      confirmedCostKrw: 750_000,
      costByTier: { proven: 750_000, approved: 100_000, estimated: 50_000 },
      weakestTier: null,
      profitKrw: 250_000,
      profitRatePct: 25,
      uncomputable: [],
      lines: [],
      orphanDocs: [],
    });
  });
});

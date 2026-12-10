import { SYSTEM_VIEWER } from "@/domain/viewer";
import { uncomputableCount, type PnlResult } from "@/domain/pnl/cost";
import { PNL_READ_CHUNK, resolvePnlLive } from "@/domain/pnl/load";
import { toSnapshotTrace, type SnapshotEvidenceIds } from "@/domain/pnl/trace";
import type { DbOrTx } from "@/repositories/document-counters";
import { listLiveLinksWithRecords } from "@/repositories/evidence-record-links";
import { findSettlementSnapshotTarget, insertPnlSnapshot, lockPnlSourcesForShare, type NewPnlSnapshotRow } from "@/repositories/pnl-snapshots";

export { parseSnapshotTrace, toSnapshotTrace, type PnlSnapshotDoc, type PnlSnapshotLine, type PnlSnapshotTrace, type SnapshotEvidenceIds } from "@/domain/pnl/trace";

// 13-10(PL-04) — 정산 결재 최종 승인 훅(domain/settlements onSettlementFinalApprovalInTx)이 같은 tx로 부르는 손익 스냅샷 쓰기.
// 이 파일은 DB 모듈을 import하지 않는다 — tx는 인자로만 받고 모든 읽기 · 쓰기가 그 tx로 돈다(RESEARCH Pitfall 2).
// 계산은 승인자의 보기 범위와 무관하다(리포지토리에는 SYSTEM_VIEWER — Pitfall 1). 실패는 PnlSnapshotError로 던져 승인 전체를 롤백한다
// (fail-closed — 숫자 없는 완료를 만들지 않는다). 같은 (정산 문서, 차수) 행이 이미 있으면 유일 위반 → 롤백(플랜 13-10 truth — ON CONFLICT 없음).

// 정산 결재 종류 이름 — domain/settlements SETTLEMENT_DOCUMENT_KIND와 같은 값(그 모듈이 이 파일을 부르므로 import하면 순환이 된다).
const SETTLEMENT_KIND = "settlement";

/** 스냅샷 계산 · 쓰기 실패. 이름만 승인 롤백 로그 reason용(/plan-ceo-review CEO-8) — 사용자 문구는 기존 일반 문구 그대로(UserFacingError 아님). */
export class PnlSnapshotError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "PnlSnapshotError";
  }
}

function chunked<T>(items: readonly T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let start = 0; start < items.length; start += size) chunks.push(items.slice(start, start + size));
  return chunks;
}

// 주인 종류마다 살아 있는 붙임의 기록 id(붙인 순). id가 PNL_READ_CHUNK보다 많으면 잘라 차례로 — 한 주인의 붙임은 한 조각 안에 다 있다(/plan-ceo-review R3-3).
async function liveRecordIds(ownerKind: "expense" | "corp_card_usage" | "purchase_request", ownerIds: readonly string[], tx: DbOrTx): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>();
  for (const chunk of chunked([...new Set(ownerIds)], PNL_READ_CHUNK)) {
    for (const row of await listLiveLinksWithRecords(SYSTEM_VIEWER, { ownerKind, ownerIds: chunk }, tx)) {
      const list = out.get(row.ownerId);
      if (list) list.push(row.recordId);
      else out.set(row.ownerId, [row.recordId]);
    }
  }
  return out;
}

async function evidenceIdsOf(result: PnlResult, requestOf: ReadonlyMap<string, string>, tx: DbOrTx): Promise<SnapshotEvidenceIds> {
  const docs = [...result.lines.flatMap((line) => line.docs), ...result.orphanDocs];
  const idsOf = (kind: "expense" | "card") => docs.flatMap((doc) => (doc.kind === kind && doc.docId ? [doc.docId] : []));
  const cardIds = idsOf("card");
  const requestIds = cardIds.flatMap((id) => {
    const requestId = requestOf.get(id);
    return requestId ? [requestId] : [];
  });
  const own = new Map([...(await liveRecordIds("expense", idsOf("expense"), tx)), ...(await liveRecordIds("corp_card_usage", cardIds, tx))]);
  return { own, requestOf, request: await liveRecordIds("purchase_request", requestIds, tx) };
}

function rowOf(input: { projectId: string; documentId: string; round: number; takenBy: string }, result: PnlResult, trace: unknown): NewPnlSnapshotRow {
  const common = {
    projectId: input.projectId,
    settlementApprovalId: input.documentId,
    round: input.round,
    basisKind: result.basisKind,
    uncomputableCount: uncomputableCount(result),
    excludedKrw: result.uncomputable.find((entry) => entry.code === "ORPHAN_DOC")?.amountKrw ?? 0,
    trace,
    formulaVersion: result.formulaVersion,
    takenBy: input.takenBy,
  };
  if (result.kind !== "ok") return { ...common, resultKind: "no_revision" };
  return {
    ...common,
    resultKind: "ok",
    basisKrw: result.basisKrw,
    quoteKrw: result.quoteKrw,
    expectedCostKrw: result.expectedCostKrw,
    confirmedCostKrw: result.confirmedCostKrw,
    costProvenKrw: result.costByTier.proven,
    costApprovedKrw: result.costByTier.approved,
    costEstimatedKrw: result.costByTier.estimated,
    profitKrw: result.profitKrw,
  };
}

/**
 * 정산 문서(documentId)의 지금 차수로 손익 스냅샷 한 행을 쓴다. 순서: 승인자 확인(사람만 — taken_by FK가 users) → 정산 문서 행(project_id ·
 * 차수는 여기서 읽는다, /review 정보 2) → 원천 행 FOR SHARE(E2 — 어떤 손익 읽기보다 앞) → 라이브 계산(고정 갈래 없음 — 옛 차수 스냅샷을
 * 베끼지 않는다) → 당시 증빙 id → insert.
 */
export async function takePnlSnapshot(tx: DbOrTx, input: { documentId: string; takenBy: string }): Promise<void> {
  // 시스템 viewer("system")는 users 행이 없다 — 승인은 늘 사람이 하므로(결재 엔진 approveDocument) 이 길은 거부한다(/review 정보 4).
  if (input.takenBy === SYSTEM_VIEWER.id) throw new PnlSnapshotError("손익 스냅샷 · 사람 승인자 없음");
  try {
    const target = await findSettlementSnapshotTarget(SYSTEM_VIEWER, { documentId: input.documentId, documentKind: SETTLEMENT_KIND }, tx);
    if (!target) throw new PnlSnapshotError("손익 스냅샷 · 정산 결재 문서 없음");
    const requestOf = await lockPnlSourcesForShare(SYSTEM_VIEWER, target.projectId, tx);
    const resolved = (await resolvePnlLive([target.projectId], tx)).get(target.projectId);
    if (!resolved) throw new PnlSnapshotError("손익 스냅샷 · 계산 결과 없음");
    const trace = toSnapshotTrace(resolved.result, await evidenceIdsOf(resolved.result, requestOf, tx));
    await insertPnlSnapshot(SYSTEM_VIEWER, rowOf({ projectId: target.projectId, documentId: input.documentId, round: target.round, takenBy: input.takenBy }, resolved.result, trace), tx);
  } catch (error) {
    if (error instanceof PnlSnapshotError) throw error;
    throw new PnlSnapshotError("손익 스냅샷 실패", { cause: error });
  }
}

import type { Viewer } from "@/domain/viewer";
import { SYSTEM_VIEWER } from "@/domain/viewer";
import { ownersWithEvidence } from "@/domain/evidence/has-evidence";
import { projectRowScope } from "@/domain/projects/visibility";
import { computeProjectPnl, type PnlResult } from "@/domain/pnl/cost";
import { pnlAccess, toPnlSummaryDto, type PnlSummaryDto } from "@/domain/pnl/access";
import type { DbOrTx } from "@/repositories/document-counters";
import { findProjectInScope } from "@/repositories/projects";
import { PNL_READ_CHUNK, readPnlBatch, type PnlBatch } from "@/repositories/pnl-reads";

// 13-01(PL-01 · PL-02 · PL-03) — 손익 로더. 목록 · 상세 · 근거 화면 · 스냅샷이 resolvePnl 하나로 재료를 읽고 computeProjectPnl 하나로 센다.
// resolvePnl은 viewer와 무관하다(범위를 걸지 않는다 — 호출자가 pnlAccess · 행 범위 판정 뒤에만 부른다, RESEARCH Pitfall 1).

export { PNL_READ_CHUNK };

const UUID_SHAPE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type ResolvedPnl = { result: PnlResult; frozen: null };

function chunked<T>(items: readonly T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let start = 0; start < items.length; start += size) chunks.push(items.slice(start, start + size));
  return chunks;
}

function groupByProject<Row extends { projectId: string }>(rows: readonly Row[]): Map<string, Row[]> {
  const grouped = new Map<string, Row[]>();
  for (const row of rows) {
    const list = grouped.get(row.projectId);
    if (list) list.push(row);
    else grouped.set(row.projectId, [row]);
  }
  return grouped;
}

// 증빙 유무 — 문서 id 묶음도 PNL_READ_CHUNK씩 나눠 읽는다(한 프로젝트 조각 안의 문서 수는 상한이 없다, /plan-ceo-review R2-5).
async function ownersWithEvidenceChunked(ownerKind: string, ownerIds: readonly string[], tx?: DbOrTx): Promise<Set<string>> {
  const found = new Set<string>();
  for (const chunk of chunked([...new Set(ownerIds)], PNL_READ_CHUNK)) {
    for (const id of await ownersWithEvidence(SYSTEM_VIEWER, { ownerKind, ownerIds: chunk }, tx)) found.add(id);
  }
  return found;
}

async function resolveChunk(projectIds: readonly string[], tx?: DbOrTx): Promise<Map<string, ResolvedPnl>> {
  const batch: PnlBatch = await readPnlBatch(SYSTEM_VIEWER, projectIds, tx);
  const expenseIds = [
    ...batch.docs.flatMap((doc) => (doc.kind === "expense" ? [doc.id] : [])),
    ...batch.lines.flatMap((line) => (line.sourceExpenseId ? [line.sourceExpenseId] : [])),
  ];
  const cardIds = batch.docs.flatMap((doc) => (doc.kind === "card" ? [doc.id] : []));
  const requestIds = batch.docs.flatMap((doc) => (doc.kind === "card" && doc.purchaseRequestId ? [doc.purchaseRequestId] : []));
  const expenseEvidence = await ownersWithEvidenceChunked("expense", expenseIds, tx);
  const cardEvidence = await ownersWithEvidenceChunked("corp_card_usage", cardIds, tx);
  // 구매 요청에서 생긴 카드 사용은 원 구매 요청에 붙은 증빙도 그 카드 사용의 증빙이다 — 카드 목록과 같은 판정(결정 P14).
  const requestEvidence = await ownersWithEvidenceChunked("purchase_request", requestIds, tx);

  const linesOf = groupByProject(batch.lines);
  const docsOf = groupByProject(batch.docs);
  const resolved = new Map<string, ResolvedPnl>();
  for (const facts of batch.projects) {
    const result = computeProjectPnl({
      project: {
        status: facts.status,
        issuedCount: facts.issuedCount,
        issuedSumKrw: facts.issuedSumKrw,
        hasCurrentRevision: facts.latestSeq !== null,
      },
      lines: (linesOf.get(facts.projectId) ?? []).map((line) => ({
          id: line.id,
          no: line.no,
          label: line.label,
          kind: line.kind,
          cancelled: line.cancelled,
          quoteAmountKrw: line.quoteAmountKrw,
          executionAmountKrw: line.executionAmountKrw,
          sourceExpense: line.sourceExpenseId ? { hasEvidence: expenseEvidence.has(line.sourceExpenseId) } : null,
        })),
      docs: (docsOf.get(facts.projectId) ?? []).map((doc) => ({
          id: doc.id,
          kind: doc.kind,
          number: doc.number,
          currentLineId: doc.currentLineId,
          amountKrw: doc.amountKrw,
          hasEvidence:
            doc.kind === "expense"
              ? expenseEvidence.has(doc.id)
              : cardEvidence.has(doc.id) || (doc.purchaseRequestId !== null && requestEvidence.has(doc.purchaseRequestId)),
        })),
    });
    resolved.set(facts.projectId, { result, frozen: null });
  }
  return resolved;
}

/**
 * viewer 무관 배치 — 범위를 걸지 않는다(호출자가 건 뒤 부른다). id가 PNL_READ_CHUNK보다 많으면 그 크기로 잘라 차례로 읽는다.
 * 없는 프로젝트 id는 결과 맵에 없다. frozen 칸은 13-10이 채운다.
 */
export async function resolvePnl(projectIds: readonly string[], tx?: DbOrTx): Promise<Map<string, ResolvedPnl>> {
  const resolved = new Map<string, ResolvedPnl>();
  for (const chunk of chunked([...new Set(projectIds)], PNL_READ_CHUNK)) {
    for (const [id, value] of await resolveChunk(chunk, tx)) resolved.set(id, value);
  }
  return resolved;
}

/**
 * 상세 손익 입구. 순서: UUID 모양 → 손익 보기(B) → 행 범위 안 → 보관 문턱(상세 findProject와 같음, 결정 P13) → 계산 → DTO.
 * 못 보거나 없거나 범위 밖이면 null. 자동 정산은 다시 부르지 않는다(상세 화면이 findProject로 이미 돌렸다).
 */
export async function loadProjectPnl(viewer: Viewer, projectId: string): Promise<PnlSummaryDto | null> {
  if (!UUID_SHAPE.test(projectId)) return null;
  const access = await pnlAccess(viewer);
  if (!access.view) return null;
  const scope = await projectRowScope(viewer);
  if (scope.rows === "none") return null;
  const row = await findProjectInScope(viewer, scope, projectId);
  if (!row) return null;
  if (row.archivedAt !== null && !scope.includeArchived) return null;
  const resolved = (await resolvePnl([projectId])).get(projectId);
  if (!resolved) return null;
  return toPnlSummaryDto(resolved.result, access, { notFrozen: row.status === "completed" });
}

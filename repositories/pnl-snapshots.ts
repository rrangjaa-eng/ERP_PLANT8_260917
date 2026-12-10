import { and, asc, eq, inArray, isNull, max } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db } from "@/db/client";
import { approvalInstances, corpCardUsages, expenses, projectPnlSnapshots, purchaseRequests, quoteLines, quoteRevisions, settlementApprovals } from "@/db/schema";
import type { Viewer } from "@/domain/viewer";
import type { DbOrTx } from "@/repositories/document-counters";

const latestSnapshots = alias(projectPnlSnapshots, "latest_snapshots");

// 13-10(PL-04) — 정산 승인 손익 스냅샷 읽기 · 쓰기. append-only 표(13-02 불변 트리거)라 insert · select만 둔다 — 고치는 함수는 만들지 않는다.
// 범위는 걸지 않는다(void viewer — 쓰기는 승인 훅이 시스템 계산으로, 읽기는 domain/pnl/load.ts resolvePnl이 pnlAccess · 행 범위 뒤에만 부른다).

export type PnlSnapshotRow = typeof projectPnlSnapshots.$inferSelect;
export type NewPnlSnapshotRow = typeof projectPnlSnapshots.$inferInsert;

export async function insertPnlSnapshot(viewer: Viewer, row: NewPnlSnapshotRow, tx: DbOrTx): Promise<void> {
  void viewer;
  await tx.insert(projectPnlSnapshots).values(row);
}

/** 스냅샷할 정산 결재 문서 — project_id는 이 문서 행에서 읽는다(호출자가 따로 넘기지 않는다, /review 정보 2). 인스턴스 차수는 지금 값. */
export async function findSettlementSnapshotTarget(
  viewer: Viewer,
  input: { documentId: string; documentKind: string },
  tx: DbOrTx,
): Promise<{ projectId: string; round: number; status: string } | null> {
  void viewer;
  const [row] = await tx
    .select({ projectId: settlementApprovals.projectId, round: approvalInstances.currentRound, status: approvalInstances.status })
    .from(settlementApprovals)
    .innerJoin(approvalInstances, and(eq(approvalInstances.documentKind, input.documentKind), eq(approvalInstances.documentId, settlementApprovals.id)))
    .where(eq(settlementApprovals.id, input.documentId))
    .limit(1);
  return row ?? null;
}

/** 프로젝트마다 정산 결재 인스턴스의 지금 상태 · 차수(정산 문서가 없는 프로젝트는 맵에 없다). 질의 하나. */
export async function findSettlementRoundsByProjects(
  viewer: Viewer,
  input: { projectIds: readonly string[]; documentKind: string },
  tx: DbOrTx = db,
): Promise<Map<string, { status: string; round: number }>> {
  void viewer;
  if (input.projectIds.length === 0) return new Map();
  const rows = await tx
    .select({ projectId: settlementApprovals.projectId, status: approvalInstances.status, round: approvalInstances.currentRound })
    .from(settlementApprovals)
    .innerJoin(approvalInstances, and(eq(approvalInstances.documentKind, input.documentKind), eq(approvalInstances.documentId, settlementApprovals.id)))
    .where(inArray(settlementApprovals.projectId, [...input.projectIds]));
  return new Map(rows.map((row) => [row.projectId, { status: row.status, round: row.round }]));
}

/**
 * 프로젝트마다 가장 큰 차수의 스냅샷 행 하나(없으면 맵에 없다). 질의 하나. 프로젝트당 정산 문서는 하나(문서 id = 프로젝트 id)라
 * (정산 문서, 차수) 유일 제약으로 프로젝트의 최대 차수 행은 하나다.
 */
export async function listLatestPnlSnapshotsByProjects(viewer: Viewer, projectIds: readonly string[], tx: DbOrTx = db): Promise<Map<string, PnlSnapshotRow>> {
  void viewer;
  if (projectIds.length === 0) return new Map();
  const rows = await tx
    .select()
    .from(projectPnlSnapshots)
    .where(
      and(
        inArray(projectPnlSnapshots.projectId, [...projectIds]),
        eq(
          projectPnlSnapshots.round,
          tx
            .select({ round: max(latestSnapshots.round) })
            .from(latestSnapshots)
            .where(eq(latestSnapshots.projectId, projectPnlSnapshots.projectId)),
        ),
      ),
    );
  return new Map(rows.map((row) => [row.projectId, row]));
}

/**
 * 스냅샷 읽기 전 원천 행 공유 잠금(/plan-eng-review E2 · R2-a, /plan-ceo-review R2-2). 프로젝트 행은 훅이 이미 FOR UPDATE로 잡았다.
 * 표마다 질의 하나 · id 순 FOR SHARE — 지출결의(삭제 안 됨) → 견적 줄(모든 차수) → 그 줄의 카드 사용(보관 안 됨) → 그 카드의 원 구매 요청.
 * 한 질의로 묶지 않는다(표 사이 잠금 순서가 정해지지 않는다). 붙이기 · 떼기(견적 줄 → 카드 사용 → 증빙, 요청 → 증빙)와 같은 방향이다.
 * 돌려주는 값 = 카드 사용 id → 원 구매 요청 id(구매 요청에서 생긴 카드만).
 */
export async function lockPnlSourcesForShare(viewer: Viewer, projectId: string, tx: DbOrTx): Promise<Map<string, string>> {
  void viewer;
  await tx
    .select({ id: expenses.id })
    .from(expenses)
    .where(and(eq(expenses.projectId, projectId), isNull(expenses.deletedAt)))
    .orderBy(asc(expenses.id))
    .for("share");
  const lines = await tx
    .select({ id: quoteLines.id })
    .from(quoteLines)
    .innerJoin(quoteRevisions, eq(quoteRevisions.id, quoteLines.revisionId))
    .where(eq(quoteRevisions.projectId, projectId))
    .orderBy(asc(quoteLines.id))
    .for("share", { of: quoteLines });
  if (lines.length === 0) return new Map();
  const cards = await tx
    .select({ id: corpCardUsages.id, purchaseRequestId: corpCardUsages.purchaseRequestId })
    .from(corpCardUsages)
    .where(and(inArray(corpCardUsages.quoteLineId, lines.map((line) => line.id)), isNull(corpCardUsages.archivedAt)))
    .orderBy(asc(corpCardUsages.id))
    .for("share");
  const requestOf = new Map(cards.flatMap((card) => (card.purchaseRequestId ? [[card.id, card.purchaseRequestId] as const] : [])));
  const requestIds = [...new Set(requestOf.values())];
  if (requestIds.length > 0) {
    await tx
      .select({ id: purchaseRequests.id })
      .from(purchaseRequests)
      .where(inArray(purchaseRequests.id, requestIds))
      .orderBy(asc(purchaseRequests.id))
      .for("share");
  }
  return requestOf;
}

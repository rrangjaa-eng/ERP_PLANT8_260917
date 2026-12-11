import { and, asc, eq, inArray, isNull, max } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db } from "@/db/client";
import { approvalInstances, corpCardUsages, expenses, projectPnlSnapshots, purchaseRequests, quoteLines, quoteRevisions, settlementApprovals } from "@/db/schema";
import type { Viewer } from "@/domain/viewer";
import type { DbOrTx } from "@/repositories/document-counters";
import { PNL_READ_CHUNK } from "@/repositories/pnl-reads";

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
 * 스냅샷 읽기 전 원천 행 공유 잠금(/plan-eng-review E2 · R2-a, /plan-ceo-review R2-2, 페이즈 게이트 /review R2). 프로젝트 행은 훅이 이미 FOR UPDATE로 잡았다.
 * 순서(전역 프로젝트 → 견적 줄 → 문서와 같은 방향): 견적 줄(모든 차수) → 그 줄의 지출결의(삭제 안 됨) → 그 줄의 카드 사용(보관 안 됨) →
 * 그 카드의 원 구매 요청. 표마다 id 순 FOR SHARE, 한 질의로 묶지 않는다(표 사이 잠금 순서가 정해지지 않는다).
 * 지출결의는 expenses.project_id(비어 있을 수 있다)가 아니라 견적 줄로 잡는다 — 손익 읽기(readPnlBatch: 견적 줄 → 차수 → 프로젝트)와 같은 집합.
 * IN 목록은 chunkSize(기본 PNL_READ_CHUNK — 시험만 바꾼다)씩 나눠 잡는다(id 순은 조각 안에서). 돌려주는 값 = 카드 사용 id → 원 구매 요청 id.
 */
export async function lockPnlSourcesForShare(viewer: Viewer, projectId: string, tx: DbOrTx, chunkSize: number = PNL_READ_CHUNK): Promise<Map<string, string>> {
  void viewer;
  const lines = await tx
    .select({ id: quoteLines.id })
    .from(quoteLines)
    .innerJoin(quoteRevisions, eq(quoteRevisions.id, quoteLines.revisionId))
    .where(eq(quoteRevisions.projectId, projectId))
    .orderBy(asc(quoteLines.id))
    .for("share", { of: quoteLines });
  // repositories는 lib를 import하지 않는다(boundaries) — 조각은 여기서 자른다.
  const slices = (ids: readonly string[]): string[][] => Array.from({ length: Math.ceil(ids.length / chunkSize) }, (_, index) => ids.slice(index * chunkSize, (index + 1) * chunkSize));
  const lineChunks = slices(lines.map((line) => line.id));
  for (const chunk of lineChunks) {
    await tx
      .select({ id: expenses.id })
      .from(expenses)
      .where(and(inArray(expenses.quoteLineId, chunk), isNull(expenses.deletedAt)))
      .orderBy(asc(expenses.id))
      .for("share");
  }
  const requestOf = new Map<string, string>();
  for (const chunk of lineChunks) {
    const cards = await tx
      .select({ id: corpCardUsages.id, purchaseRequestId: corpCardUsages.purchaseRequestId })
      .from(corpCardUsages)
      .where(and(inArray(corpCardUsages.quoteLineId, chunk), isNull(corpCardUsages.archivedAt)))
      .orderBy(asc(corpCardUsages.id))
      .for("share");
    for (const card of cards) if (card.purchaseRequestId) requestOf.set(card.id, card.purchaseRequestId);
  }
  for (const chunk of slices([...new Set(requestOf.values())].sort())) {
    await tx.select({ id: purchaseRequests.id }).from(purchaseRequests).where(inArray(purchaseRequests.id, chunk)).orderBy(asc(purchaseRequests.id)).for("share");
  }
  return requestOf;
}

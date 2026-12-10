import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import { db, pool } from "@/db/client";
import { corpCardUsages, evidenceRecordLinks, evidenceRecords, projectPnlSnapshots } from "@/db/schema";
import { createCorpCard } from "@/domain/corp-cards";
import { attachEvidenceRecord, detachEvidenceRecord } from "@/domain/evidence-records/attach";
import { PNL_FORMULA_VERSION } from "@/domain/pnl/cost";
import { loadProjectPnl, resolvePnl } from "@/domain/pnl/load";
import { PnlSnapshotError, takePnlSnapshot } from "@/domain/pnl/snapshot";
import { CEO_ROLE_ID } from "@/domain/permissions/roles";
import { SYSTEM_VIEWER } from "@/domain/viewer";
import { seoulToday } from "@/lib/dates";
import { withTransaction } from "@/lib/db-transaction";
import { upsertPermission, upsertVisibility } from "@/repositories/permissions";
import { lotteFixture } from "@/test/fixtures/evidence-import/build";
import { makePerson } from "./approvals-fixtures";
import { createCardUsageFixture, createIntakeManager, insertLinkFixture, insertRecordFixture, registerFixtureFile } from "./fixtures/evidence";
import { setupExpenseProject } from "./fixtures/expenses";
import { approvedExpenseWithEvidence } from "./fixtures/payments";
import {
  approvalNo,
  approve,
  approvedInstallment,
  completeWithCard,
  docOf,
  expenseWorld,
  inRolledBackTx,
  invalidateExpenseEvidence,
  nextLast4,
  purchaseBuyer,
  purchaseToSettling,
  settleAndSubmit,
  snapshotsOf,
  supplyOfCard,
  traceOf,
} from "./fixtures/pnl-snapshot";
import { purchaseProject, request } from "./fixtures/purchase-requests";
import { issueRevenue } from "./fixtures/settlements";
import { deferred, waitForLockWaiter } from "./lock-race";

// 13-10(PL-04) — 정산 결재 최종 승인 트랜잭션 안에서 손익을 project_pnl_snapshots에 굳힌다. 훅이 넘긴 tx로만 읽고(tx 전달 · 풀 0회),
// 읽기 전에 원천 행(지출결의 → 견적 줄 → 카드 사용 → 원 구매 요청)을 FOR SHARE로 잡아 붙이기 · 떼기와 한 줄로 선다(경합 둘).

describe("정산 최종 승인 → 손익 스냅샷 한 행(같은 tx)", () => {
  it("승인 직전 상세 값이 스냅샷 칸에 그대로 · 수익금 = 매출 기준 − 확정 비용 · 공식 버전 · 승인자 · 당시 증빙 id, 승인 뒤 증빙 무효에도 상세 숫자 그대로", async () => {
    const world = await expenseWorld();
    const before = await loadProjectPnl(SYSTEM_VIEWER, world.projectId);
    if (!before || before.kind !== "ok") throw new Error("승인 전 손익 없음");

    await approve(world);

    const rows = await snapshotsOf(world.projectId);
    expect(rows).toHaveLength(1);
    const [row] = rows;
    expect(row).toMatchObject({
      projectId: world.projectId,
      settlementApprovalId: world.documentId,
      round: 1,
      resultKind: "ok",
      basisKind: before.basisKind,
      basisKrw: before.basisKrw,
      quoteKrw: before.quoteKrw,
      expectedCostKrw: before.expectedCostKrw,
      confirmedCostKrw: before.confirmedCostKrw,
      costProvenKrw: before.costByTier?.proven,
      costApprovedKrw: before.costByTier?.approved,
      costEstimatedKrw: before.costByTier?.estimated,
      profitKrw: before.profitKrw,
      formulaVersion: PNL_FORMULA_VERSION,
      takenBy: world.ceo.id,
    });
    expect(row?.profitKrw).toBe((before.basisKrw ?? 0) - (before.confirmedCostKrw ?? 0));
    expect(docOf(traceOf(row?.trace), world.expenseId).evidenceRecordIds).toEqual([world.recordId]);

    await invalidateExpenseEvidence(world);
    const live = (await resolvePnl([world.projectId])).get(world.projectId)?.result;
    expect(live?.confirmedCostKrw).not.toBe(before.confirmedCostKrw);
    const after = await loadProjectPnl(SYSTEM_VIEWER, world.projectId);
    expect(after?.frozen).not.toBeNull();
    for (const key of ["basisKrw", "quoteKrw", "expectedCostKrw", "confirmedCostKrw", "profitKrw", "costByTier"] as const) expect(after?.[key]).toEqual(before[key]);
  }, 120_000);

  it("project_id는 스냅샷하는 정산 결재 행에서 읽는다 — 입력에 없고, 없는 문서는 PnlSnapshotError · 행 없음", async () => {
    const world = await expenseWorld();
    const row = await inRolledBackTx(async (tx) => {
      await takePnlSnapshot(tx, { documentId: world.documentId, takenBy: world.ceo.id });
      const [written] = await tx.select().from(projectPnlSnapshots).where(eq(projectPnlSnapshots.settlementApprovalId, world.documentId));
      return written;
    });
    expect(row?.projectId).toBe(world.projectId);
    // @ts-expect-error — project_id는 입력으로 받지 않는다(/review 정보 2).
    const withProject: Parameters<typeof takePnlSnapshot>[1] = { documentId: world.documentId, takenBy: world.ceo.id, projectId: world.projectId };
    void withProject;
    await expect(withTransaction((tx) => takePnlSnapshot(tx, { documentId: randomUUID(), takenBy: world.ceo.id }))).rejects.toBeInstanceOf(PnlSnapshotError);
    expect(await snapshotsOf(world.projectId)).toHaveLength(0);
  }, 120_000);

  it("taken_by는 사람 승인자만 — 시스템 viewer(users 행 없음)면 PnlSnapshotError · 행 없음", async () => {
    const world = await expenseWorld();
    await expect(withTransaction((tx) => takePnlSnapshot(tx, { documentId: world.documentId, takenBy: SYSTEM_VIEWER.id }))).rejects.toBeInstanceOf(PnlSnapshotError);
    expect(await snapshotsOf(world.projectId)).toHaveLength(0);
  }, 120_000);
});

describe("스냅샷은 넘겨받은 tx로만 읽는다", () => {
  it("tx 전달 — 같은 tx에서 커밋 전에 카드 사용에 붙인 증빙이 스냅샷 확정 비용에 들어 있다", async () => {
    const world = await expenseWorld();
    const before = await loadProjectPnl(SYSTEM_VIEWER, world.projectId);
    const cardSupply = await supplyOfCard(world.cardId);
    const recordId = await insertRecordFixture(world.manager, { supplyKrw: cardSupply, vatKrw: 0 });

    const row = await inRolledBackTx(async (tx) => {
      await tx.insert(evidenceRecordLinks).values({ evidenceRecordId: recordId, ownerKind: "corp_card_usage", ownerId: world.cardId, attachMode: "registrar", attachedBy: world.manager.id });
      await takePnlSnapshot(tx, { documentId: world.documentId, takenBy: world.ceo.id });
      const [written] = await tx.select().from(projectPnlSnapshots).where(eq(projectPnlSnapshots.settlementApprovalId, world.documentId));
      return written;
    });
    expect(row?.confirmedCostKrw).toBe((before?.confirmedCostKrw ?? 0) + cardSupply);
    expect(docOf(traceOf(row?.trace), world.cardId)).toMatchObject({ tier: "proven", evidenceRecordIds: [recordId] });
    // 롤백했다 — 커밋된 행 · 붙임이 없다.
    expect(await snapshotsOf(world.projectId)).toHaveLength(0);
  }, 120_000);

  it("풀 0회 — 견적 · 발행 줄 · 정산 인스턴스 · 카드 · 증빙이 있는 프로젝트에서 takePnlSnapshot 동안 pool.connect · pool.query 호출 0", async () => {
    const world = await expenseWorld();
    const connect = vi.spyOn(pool, "connect");
    const query = vi.spyOn(pool, "query");
    try {
      const row = await inRolledBackTx(async (tx) => {
        // 트랜잭션 자신의 연결 획득(이 콜백에 들어오기 전)은 지나간 뒤부터 센다(action-log.test.ts 선례).
        connect.mockClear();
        query.mockClear();
        await takePnlSnapshot(tx, { documentId: world.documentId, takenBy: world.ceo.id });
        expect(connect).not.toHaveBeenCalled();
        expect(query).not.toHaveBeenCalled();
        const [written] = await tx.select().from(projectPnlSnapshots).where(eq(projectPnlSnapshots.settlementApprovalId, world.documentId));
        return written;
      });
      // 읽기가 실제로 돌았다 — 매출 기준은 발행 쪽, 차수 1, 카드 · 지출결의 문서가 트레이스에 있다.
      expect(row).toMatchObject({ basisKind: "issued", round: 1 });
      const trace = traceOf(row?.trace);
      expect(docOf(trace, world.cardId).kind).toBe("card");
      expect(docOf(trace, world.expenseId).evidenceRecordIds).toEqual([world.recordId]);
    } finally {
      connect.mockRestore();
      query.mockRestore();
    }
  }, 120_000);
});

async function confirmWaiterThenRelease(release: { resolve: () => void }): Promise<void> {
  try {
    await waitForLockWaiter(pool);
  } finally {
    release.resolve();
  }
}

describe("경합 — 붙이기 · 떼기와 승인이 겹치면 그 뒤 값으로 굳는다", () => {
  it("경합 — 붙이기 먼저: 카드 금액을 고치는 증빙 붙이기가 잠금을 쥔 동안 승인은 기다리고, 스냅샷은 붙인 뒤 금액 · 증빙 확정 · 당시 증빙 id", async () => {
    const fx = await setupExpenseProject();
    const manager = await createIntakeManager("경영관리", { payments: true });
    if (!manager.roleId) throw new Error("계급 없음");
    for (const infoItem of ["card_usage.value", "card_usage.amount"]) await upsertVisibility(SYSTEM_VIEWER, { roleId: manager.roleId, infoItem, visible: true });
    const last4 = nextLast4();
    const card = await createCorpCard(SYSTEM_VIEWER, { issuer: "롯데카드", numberLast4: last4, label: `스냅샷 ${last4}`, kind: "personal", holderUserId: fx.pm.id });
    if (!card.id) throw new Error("카드 id 없음");
    const today = seoulToday();
    const usage = await createCardUsageFixture(fx.pm, { corpCardId: card.id, usedOn: today, totalKrw: 110_000, lineId: fx.lines.noVendor, evidenceTypeCode: "invoice" });
    await approvedExpenseWithEvidence(fx, fx.lines.withVendor);
    await approvedInstallment(fx, fx.lines.split, 6_000_000);
    await issueRevenue(fx.projectId);
    const world = await settleAndSubmit(fx.pm, fx.ceo, fx.projectId);

    // 카드 파일 한 줄(합계 132,000 — 카드 사용 110,000과 다르다) → 등록 뒤 승인번호를 맞춰 사람이 고르는 후보로 만든다.
    const result = await registerFixtureFile(manager, lotteFixture([{ 카드번호: `999900001111${last4}`, 승인번호: approvalNo(), 매입금액: "132000", 부가세: "12000", 매입일자: today.replace(/-/g, ".") }]));
    const [record] = await db.select({ id: evidenceRecords.id }).from(evidenceRecords).where(eq(evidenceRecords.batchId, result.batchId));
    if (!record) throw new Error("기록 없음");
    const shared = approvalNo();
    await db.update(corpCardUsages).set({ approvalNo: shared }).where(eq(corpCardUsages.id, usage.id));
    await db.update(evidenceRecords).set({ approvalNo: shared }).where(eq(evidenceRecords.id, record.id));
    const supplyBefore = await supplyOfCard(usage.id);

    const gate = deferred();
    const reached = deferred();
    const attaching = attachEvidenceRecord(manager, { recordId: record.id, owner: { kind: "corp_card_usage", id: usage.id } }, { afterLock: () => (reached.resolve(), gate.promise) });
    await reached.promise;
    const approving = approve(world);
    await confirmWaiterThenRelease(gate);
    const [attached, approved] = await Promise.allSettled([attaching, approving]);
    expect(attached.status).toBe("fulfilled");
    expect(approved.status).toBe("fulfilled");

    const supplyAfter = await supplyOfCard(usage.id);
    expect(supplyAfter).not.toBe(supplyBefore);
    const [row] = await snapshotsOf(fx.projectId);
    const doc = docOf(traceOf(row?.trace), usage.id);
    expect(doc).toMatchObject({ tier: "proven", amountKrw: supplyAfter, evidenceRecordIds: [record.id] });
    const provenDocs = traceOf(row?.trace).lines.flatMap((line) => line.docs).filter((entry) => entry.tier === "proven");
    expect(row?.confirmedCostKrw).toBe(provenDocs.reduce((sum, entry) => sum + (entry.amountKrw ?? 0), 0));
  }, 120_000);

  it("경합 — 구매 요청 증빙 떼기 먼저: 요청 행을 쥔 떼기 동안 승인은 기다리고, 스냅샷 그 카드는 승인됨 · 요청 증빙 id 없음 · 확정 비용에 없음", async () => {
    const fx = await purchaseProject();
    const ceo = await makePerson("최대표", CEO_ROLE_ID, null);
    const buyer = await purchaseBuyer();
    const requested = await request(fx, fx.onlineLine, 110_000);
    await completeWithCard(buyer, requested.id, 99_000);
    const [cardRow] = await db.select({ id: corpCardUsages.id }).from(corpCardUsages).where(eq(corpCardUsages.purchaseRequestId, requested.id));
    if (!cardRow) throw new Error("구매 카드 사용 없음");
    const manager = await createIntakeManager();
    // 요청자가 아닌 증빙 담당이 뗀다(구매 쓰기 권한 = 요청 쓰기 범위 전체) — 요청자 길은 프로젝트 행을 먼저 잡아 훅과 줄을 선다.
    if (!manager.roleId) throw new Error("계급 없음");
    await upsertPermission(SYSTEM_VIEWER, { roleId: manager.roleId, menu: "cards.purchases", action: "write", allowed: true });
    const recordId = await insertRecordFixture(manager, { supplyKrw: 90_000, vatKrw: 9_000 });
    const linkId = await insertLinkFixture({ recordId, ownerKind: "purchase_request", ownerId: requested.id, attachedBy: manager.id });
    const world = await purchaseToSettling(fx, ceo);
    const live = (await resolvePnl([fx.projectId])).get(fx.projectId)?.result;
    expect(live?.lines.flatMap((line) => line.docs).find((doc) => doc.docId === cardRow.id)?.tier).toBe("proven");

    const gate = deferred();
    const reached = deferred();
    const detaching = detachEvidenceRecord(manager, { linkId, reason: "다른 건 증빙" }, { afterLock: () => (reached.resolve(), gate.promise) });
    // 잠금 전에 거부되면 기다리지 않고 그 오류로 붉어진다.
    await Promise.race([reached.promise, detaching.then(() => Promise.reject(new Error("afterLock 전에 끝남")))]);
    const approving = approve(world);
    await confirmWaiterThenRelease(gate);
    const [detached, approved] = await Promise.allSettled([detaching, approving]);
    expect(detached.status).toBe("fulfilled");
    expect(approved.status).toBe("fulfilled");

    const [row] = await snapshotsOf(fx.projectId);
    const trace = traceOf(row?.trace);
    const doc = docOf(trace, cardRow.id);
    expect(doc.tier).toBe("approved");
    expect("requestEvidenceRecordIds" in doc).toBe(false);
    expect(doc.purchaseRequestId).toBe(requested.id);
    const proven = trace.lines.flatMap((line) => line.docs).filter((entry) => entry.tier === "proven");
    expect(proven.some((entry) => entry.docId === cardRow.id)).toBe(false);
    expect(row?.confirmedCostKrw).toBe(proven.reduce((sum, entry) => sum + (entry.amountKrw ?? 0), 0));
  }, 120_000);
});

import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import { db, pool } from "@/db/client";
import { corpCardUsages, evidenceRecordLinks, evidenceRecords, projectPnlSnapshots, quoteLines, settingsSimple } from "@/db/schema";
import { createCorpCard } from "@/domain/corp-cards";
import { attachEvidenceRecord, detachEvidenceRecord } from "@/domain/evidence-records/attach";
import { PNL_FORMULA_VERSION, profitRatePctOf } from "@/domain/pnl/cost";
import type { PnlSummaryDto } from "@/domain/pnl/access";
import { loadPnlEvidence } from "@/domain/pnl/evidence";
import { loadPnlList, loadProjectPnl, resolvePnl } from "@/domain/pnl/load";
import { PnlSnapshotError, takePnlSnapshot } from "@/domain/pnl/snapshot";
import { CEO_ROLE_ID, DIVISION_HEAD_ROLE_ID } from "@/domain/permissions/roles";
import { createRevisionFromCurrent } from "@/domain/quotes/revisions";
import { submitSettlement } from "@/domain/settlements";
import { reopenCompletedProject } from "@/domain/settlements/reopen";
import { createCardUsage, precheckCardUsage, type CardUsageInput } from "@/domain/corp-card-usages";
import {
  APPROVAL_ROUTE_SETTLEMENT_STEP4_ORG_UNIT_ID,
  APPROVAL_ROUTE_SETTLEMENT_STEP4_ROLE_ID,
  APPROVAL_ROUTE_SETTLEMENT_STEP4_SCOPE,
  PROJECT_PROFIT_RATE_THRESHOLD,
} from "@/domain/settings/keys";
import { log } from "@/lib/log";
import { findSimpleValue, upsertSimpleValue } from "@/repositories/settings";
import { SYSTEM_VIEWER } from "@/domain/viewer";
import { seoulToday } from "@/lib/dates";
import { withTransaction } from "@/lib/db-transaction";
import { upsertPermission, upsertVisibility } from "@/repositories/permissions";
import { lotteFixture } from "@/test/fixtures/evidence-import/build";
import { makePerson, orgUnitIdByName } from "./approvals-fixtures";
import { createCardUsageFixture, createIntakeManager, insertLinkFixture, insertRecordFixture, registerFixtureFile } from "./fixtures/evidence";
import { setupExpenseProject } from "./fixtures/expenses";
import { makeSettlementPeople } from "./fixtures/settlements";
import { approvedExpenseWithEvidence } from "./fixtures/payments";
import {
  approvalNo,
  approve,
  approvedInstallment,
  bareSettlingWorld,
  cardsOf,
  completeWithCard,
  docOf,
  expenseWorld,
  instanceOf,
  inRolledBackTx,
  invalidateExpenseEvidence,
  nextLast4,
  pnlViewer,
  projectStatusOf,
  proveCard,
  proxyRegistrar,
  purchaseBuyer,
  purchaseToSettling,
  purgeSnapshots,
  replaceSnapshot,
  settleAndSubmit,
  settlementWorld,
  type SettlingWorld,
  snapshotsOf,
  supplyOfCard,
  traceOf,
} from "./fixtures/pnl-snapshot";
import { purchaseProject, request } from "./fixtures/purchase-requests";
import { issueRevenue, linkCardUsage } from "./fixtures/settlements";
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

// ── Task 2 — 스냅샷 규칙 ───────────────────────────────────────────────────────────────────

const NUMBER_KEYS = ["basisKind", "basisKrw", "quoteKrw", "expectedCostKrw", "confirmedCostKrw", "profitKrw", "profitRatePct", "costByTier", "weakestTier"] as const;

function numbersOf(dto: PnlSummaryDto | null): Record<string, unknown> {
  if (!dto) throw new Error("손익 없음");
  return Object.fromEntries(NUMBER_KEYS.map((key) => [key, dto[key]]));
}

async function reopen(world: SettlingWorld): Promise<void> {
  await reopenCompletedProject(world.ceo, { projectId: world.projectId, reason: "정산 금액 다시 확인", expectedInstanceVersion: (await instanceOf(world.documentId)).version });
}

async function resubmit(world: SettlingWorld): Promise<SettlingWorld> {
  const sent = await submitSettlement(world.pm, { projectId: world.projectId });
  if (sent.kind !== "submitted") throw new Error("다시 올리기 안 됨");
  return { ...world, instanceId: sent.instanceId, version: sent.version };
}

describe("스냅샷 규칙 — 되돌리기 · 재승인 · 범위 · 롤백 · 고정 전", () => {
  it("되돌리기 — 완료를 되돌리면 frozen null · notFrozen 거짓(정산) · 라이브 값, 스냅샷 행은 남는다 / 재승인 두 행 — 다시 승인하면 차수 1 · 2, 보이는 값은 차수 2 행", async () => {
    const world = await settlementWorld();
    await approve(world);
    expect((await loadProjectPnl(SYSTEM_VIEWER, world.projectId))?.frozen).not.toBeNull();

    await reopen(world);
    expect(await projectStatusOf(world.projectId)).toBe("settling");
    const reopened = await loadProjectPnl(SYSTEM_VIEWER, world.projectId);
    expect(reopened).toMatchObject({ frozen: null, notFrozen: false, changedSinceFrozen: null });
    // 되돌린 뒤 라이브가 바뀌면 상세가 그 값을 보인다(고정 값이 아니다).
    const [cardId] = await cardsOf(world.projectId);
    if (!cardId) throw new Error("카드 없음");
    await proveCard(await createIntakeManager(), cardId);
    const live = (await resolvePnl([world.projectId])).get(world.projectId)?.result;
    expect((await loadProjectPnl(SYSTEM_VIEWER, world.projectId))?.confirmedCostKrw).toBe(live?.confirmedCostKrw);
    expect(await snapshotsOf(world.projectId)).toHaveLength(1);

    const again = await resubmit(world);
    await approve(again);
    const rows = await snapshotsOf(world.projectId);
    expect(rows.map((row) => row.round)).toEqual([1, 2]);
    expect(rows[0]?.confirmedCostKrw).not.toBe(rows[1]?.confirmedCostKrw);
    const resolved = (await resolvePnl([world.projectId])).get(world.projectId);
    expect(resolved?.frozen?.round).toBe(2);
    expect((await loadProjectPnl(SYSTEM_VIEWER, world.projectId))?.confirmedCostKrw).toBe(rows[1]?.confirmedCostKrw);
  }, 180_000);

  it("범위 무관 — 손익을 못 보는 경영관리본부 책임자(결재선 마지막 단계)가 최종 승인해도 스냅샷 값 = 전체 범위 라이브 값", async () => {
    const keys = [APPROVAL_ROUTE_SETTLEMENT_STEP4_ROLE_ID.key, APPROVAL_ROUTE_SETTLEMENT_STEP4_SCOPE.key, APPROVAL_ROUTE_SETTLEMENT_STEP4_ORG_UNIT_ID.key];
    const saved = await Promise.all(keys.map(async (key) => [key, await findSimpleValue(SYSTEM_VIEWER, key)] as const));
    try {
      await upsertSimpleValue(SYSTEM_VIEWER, APPROVAL_ROUTE_SETTLEMENT_STEP4_ROLE_ID.key, DIVISION_HEAD_ROLE_ID, null);
      await upsertSimpleValue(SYSTEM_VIEWER, APPROVAL_ROUTE_SETTLEMENT_STEP4_SCOPE.key, "org_unit", null);
      await upsertSimpleValue(SYSTEM_VIEWER, APPROVAL_ROUTE_SETTLEMENT_STEP4_ORG_UNIT_ID.key, await orgUnitIdByName("경영관리본부"), null);
      const mgmtHead = await makePerson("경영본부장", DIVISION_HEAD_ROLE_ID, "경영관리팀");
      const world = await settlementWorld();
      // 승인자는 손익 숫자를 못 본다 — 스냅샷은 승인자 보기와 무관하게 전체 범위로 센다(Pitfall 1).
      expect(await loadProjectPnl(mgmtHead, world.projectId)).toBeNull();
      const live = (await resolvePnl([world.projectId])).get(world.projectId)?.result;
      if (!live || live.kind !== "ok") throw new Error("라이브 손익 없음");

      await approve({ ...world, ceo: mgmtHead });

      const [row] = await snapshotsOf(world.projectId);
      expect(row).toMatchObject({ takenBy: mgmtHead.id, basisKrw: live.basisKrw, confirmedCostKrw: live.confirmedCostKrw, expectedCostKrw: live.expectedCostKrw, profitKrw: live.profitKrw });
      expect(traceOf(row?.trace).lines.flatMap((line) => line.docs)).toHaveLength(live.lines.flatMap((line) => line.docs).length);
    } finally {
      for (const [key, row] of saved) {
        if (row) await upsertSimpleValue(SYSTEM_VIEWER, key, row.value, null);
        else await db.delete(settingsSimple).where(eq(settingsSimple.key, key));
      }
    }
  }, 120_000);

  it("롤백 — 같은 (문서, 차수) 행이 이미 있으면 승인 전체가 롤백 · 정산 상태 · 인스턴스 승인 전 · 행 추가 없음, 경고 로그 reason PnlSnapshotError · 원인 code · 제약 이름", async () => {
    const world = await settlementWorld();
    await db.insert(projectPnlSnapshots).values({ projectId: world.projectId, settlementApprovalId: world.documentId, round: 1, resultKind: "no_revision", uncomputableCount: 1, excludedKrw: 0, trace: {}, formulaVersion: 1, takenBy: world.ceo.id });
    const warn = vi.spyOn(log, "warn");
    try {
      await expect(approve(world)).rejects.toBeInstanceOf(PnlSnapshotError);
      expect(warn).toHaveBeenCalledWith(
        "settlement.final_approval_rolled_back",
        expect.objectContaining({
          documentId: world.documentId,
          reason: "PnlSnapshotError",
          // /review R3 — 원인 사슬의 SQLSTATE · 제약 이름(질의 · 매개변수 글자 없음).
          causeCode: "23505",
          causeConstraint: "project_pnl_snapshots_settlement_round_key",
        }),
      );
      expect(JSON.stringify(warn.mock.calls)).not.toContain("Failed query");
    } finally {
      warn.mockRestore();
    }
    expect(await projectStatusOf(world.projectId)).toBe("settling");
    expect((await instanceOf(world.documentId)).status).not.toBe("approved");
    expect(await snapshotsOf(world.projectId)).toHaveLength(1);
  }, 120_000);

  it("고정 전 — 스냅샷 기능 전에 완료된 프로젝트(행 없음)는 notFrozen 참 · frozen null(백필 없음)", async () => {
    const world = await settlementWorld();
    await approve(world);
    await purgeSnapshots(world.projectId);
    expect(await loadProjectPnl(SYSTEM_VIEWER, world.projectId)).toMatchObject({ frozen: null, notFrozen: true, changedSinceFrozen: null });
  }, 120_000);
});

describe("스냅샷 규칙 — 모양 틀린 트레이스(/review R6)", () => {
  it("저장된 트레이스가 가드를 못 지나면 상세 · 목록은 고정 숫자 칸 그대로(라이브 대체 없음), 근거 화면은 던진다(오류 화면)", async () => {
    const tag = `모양틀림-${randomUUID().slice(0, 8)}`;
    const world = await settlementWorld(undefined, tag);
    await approve(world);
    const [row] = await snapshotsOf(world.projectId);
    if (!row) throw new Error("스냅샷 없음");
    await purgeSnapshots(world.projectId);
    await db.insert(projectPnlSnapshots).values({ ...row, trace: { lines: "x" } });
    await proveCard(await createIntakeManager(), (await cardsOf(world.projectId))[0] ?? "");
    const live = (await resolvePnl([world.projectId])).get(world.projectId)?.result;
    expect(live?.confirmedCostKrw).not.toBe(row.confirmedCostKrw);

    const viewer = await pnlViewer("C");
    const dto = await loadProjectPnl(viewer, world.projectId);
    expect(dto?.frozen).not.toBeNull();
    expect(dto).toMatchObject({ confirmedCostKrw: row.confirmedCostKrw, profitKrw: row.profitKrw, basisKrw: row.basisKrw, weakestTier: null, uncomputable: [] });
    const list = await loadPnlList(viewer, { year: "all", q: tag }, { settle: async () => {} });
    expect(list?.rows.find((entry) => entry.id === world.projectId)?.confirmedCostKrw).toBe(row.confirmedCostKrw);
    await expect(loadPnlEvidence(viewer, world.projectId)).rejects.toThrow("고정 손익 트레이스 모양이 틀림");
  }, 120_000);
});

describe("스냅샷 규칙 — 변경 표시(결정 R10 · P8)", () => {
  it("변경 있음 — 승인 뒤 증빙 무효 · 카드 증빙 → 숫자 불변, C는 지금 확정 비용, B는 금액 키 없음", async () => {
    const world = await expenseWorld();
    const roleB = await pnlViewer("B");
    const roleC = await pnlViewer("C");
    await approve(world);
    const frozenC = numbersOf(await loadProjectPnl(roleC, world.projectId));

    await invalidateExpenseEvidence(world);
    await proveCard(world.manager, world.cardId);
    const live = (await resolvePnl([world.projectId])).get(world.projectId)?.result;
    expect(live?.confirmedCostKrw).not.toBe(frozenC.confirmedCostKrw);

    const c = await loadProjectPnl(roleC, world.projectId);
    expect(numbersOf(c)).toEqual(frozenC);
    expect(c?.changedSinceFrozen).toEqual({ confirmedCostKrw: live?.confirmedCostKrw });
    const b = await loadProjectPnl(roleB, world.projectId);
    expect(b?.changedSinceFrozen).not.toBeNull();
    expect("confirmedCostKrw" in (b?.changedSinceFrozen ?? {})).toBe(false);
  }, 180_000);

  it("같은 확정 비용 · 다른 굳기 — 승인 뒤 견적 외 새 줄 대리 등록(증빙 없음)은 승인됨만 늘고 changedSinceFrozen {}(C여도 금액 키 없음)", async () => {
    const world = await settlementWorld();
    const roleC = await pnlViewer("C");
    await approve(world);
    const frozen = numbersOf(await loadProjectPnl(roleC, world.projectId));

    const proxy = await proxyRegistrar("기획1팀");
    const card = await createCorpCard(SYSTEM_VIEWER, { issuer: `대리카드사-${randomUUID().slice(0, 6)}`, numberLast4: nextLast4(), label: "대리 카드", kind: "personal", holderUserId: world.pm.id });
    if (!card.id) throw new Error("카드 id 없음");
    const input: CardUsageInput = {
      corpCardId: card.id,
      usedOn: seoulToday(),
      merchantVendorId: null,
      total: { currency: "KRW", amount: 70_000, fxRate: 1 },
      evidenceTypeCode: "invoice",
      linkKind: "out_of_quote",
      projectId: world.projectId,
      itemName: "현장 다과",
      memo: null,
    };
    const pre = await precheckCardUsage(proxy, input);
    expect(pre.outOfQuote?.completedOutOfQuote).toBe(true);
    await createCardUsage(proxy, input, pre);

    const live = (await resolvePnl([world.projectId])).get(world.projectId)?.result;
    expect(live?.confirmedCostKrw).toBe(frozen.confirmedCostKrw);
    expect(live?.costByTier?.approved).toBe(((frozen.costByTier as { approved: number }).approved) + 70_000);
    const c = await loadProjectPnl(roleC, world.projectId);
    expect(numbersOf(c)).toEqual(frozen);
    expect(c?.changedSinceFrozen).toEqual({});
    expect("confirmedCostKrw" in (c?.changedSinceFrozen ?? {})).toBe(false);
  }, 180_000);

  it("승인 뒤 아무것도 안 바뀜 → changedSinceFrozen null, 설정 변경(수익률 기준선)에도 숫자 칸 그대로", async () => {
    const world = await settlementWorld();
    const roleC = await pnlViewer("C");
    await approve(world);
    const before = await loadProjectPnl(roleC, world.projectId);
    expect(before?.changedSinceFrozen).toBeNull();
    const saved = await findSimpleValue(SYSTEM_VIEWER, PROJECT_PROFIT_RATE_THRESHOLD.key);
    try {
      await upsertSimpleValue(SYSTEM_VIEWER, PROJECT_PROFIT_RATE_THRESHOLD.key, 42, null);
      const after = await loadProjectPnl(roleC, world.projectId);
      expect(numbersOf(after)).toEqual(numbersOf(before));
      expect(after?.changedSinceFrozen).toBeNull();
    } finally {
      if (saved) await upsertSimpleValue(SYSTEM_VIEWER, PROJECT_PROFIT_RATE_THRESHOLD.key, saved.value, null);
      else await db.delete(settingsSimple).where(eq(settingsSimple.key, PROJECT_PROFIT_RATE_THRESHOLD.key));
    }
  }, 120_000);
});

describe("스냅샷 규칙 — 계산 불가 · 구매 요청 증빙 · 수익률", () => {
  it("no_revision — 견적 차수 없는 프로젝트 승인 → result_kind no_revision 행, DTO kind no_revision · 고정", async () => {
    const world = await bareSettlingWorld("no_revision");
    await approve(world);
    const [row] = await snapshotsOf(world.projectId);
    expect(row).toMatchObject({ resultKind: "no_revision", basisKrw: null, confirmedCostKrw: null, profitKrw: null });
    const dto = await loadProjectPnl(SYSTEM_VIEWER, world.projectId);
    expect(dto).toMatchObject({ kind: "no_revision", notFrozen: false, confirmedCostKrw: null });
    expect(dto?.frozen).not.toBeNull();
  }, 120_000);

  it("비용 행 없음 — 견적 줄이 모두 문서 없이 취소된 프로젝트 승인 → 트레이스 · 고정 DTO weakestTier null, C 근거 화면은 빈 묶음", async () => {
    const world = await bareSettlingWorld("cancelled_lines");
    await approve(world);
    const [row] = await snapshotsOf(world.projectId);
    expect(row?.resultKind).toBe("ok");
    expect(traceOf(row?.trace).weakestTier).toBeNull();
    const dto = await loadProjectPnl(SYSTEM_VIEWER, world.projectId);
    expect(dto?.frozen).not.toBeNull();
    expect(dto?.weakestTier).toBeNull();
    const view = await loadPnlEvidence(await pnlViewer("C"), world.projectId);
    expect(view?.groups).toEqual([]);
  }, 120_000);

  it("줄 없는 문서 — 승인 때 계산 불가 건수 · 제외 금액이 저장되고 고정 DTO 계산 불가 건수 = 그때 값, 금액 키는 C이고 모두 볼 때만", async () => {
    const fx = await setupExpenseProject();
    const orphanExpense = await approvedExpenseWithEvidence(fx, fx.lines.withVendor);
    const second = await createRevisionFromCurrent(fx.pm, { projectId: fx.projectId, fromRevisionId: fx.revisionId });
    await db.update(quoteLines).set({ copiedFromLineId: null }).where(eq(quoteLines.revisionId, second.revisionId));
    const newLines = await db.select({ id: quoteLines.id }).from(quoteLines).where(eq(quoteLines.revisionId, second.revisionId));
    for (const line of newLines) await linkCardUsage(fx.pm, line.id);
    await issueRevenue(fx.projectId);
    const world = await settleAndSubmit(fx.pm, fx.ceo, fx.projectId);
    const before = await loadProjectPnl(await pnlViewer("C"), fx.projectId);
    expect(before?.uncomputable.find((entry) => entry.code === "ORPHAN_DOC")?.count).toBe(1);

    await approve(world);
    const [row] = await snapshotsOf(fx.projectId);
    expect(row?.uncomputableCount).toBeGreaterThanOrEqual(1);
    expect(row?.excludedKrw).toBe(before?.orphanAmountKrw);
    expect(traceOf(row?.trace).orphanDocs.map((doc) => doc.docId)).toEqual([orphanExpense.expenseId]);

    const c = await loadProjectPnl(await pnlViewer("C"), fx.projectId);
    expect(c?.uncomputable).toEqual(before?.uncomputable);
    expect(c?.orphanAmountKrw).toBe(before?.orphanAmountKrw);
    const b = await loadProjectPnl(await pnlViewer("B"), fx.projectId);
    expect(b && "orphanAmountKrw" in b).toBe(false);
  }, 180_000);

  it("구매 요청 증빙 — 원 구매 요청에만 증빙이 붙은 카드는 승인 직전 라이브 굳기 · 확정 비용, 트레이스는 requestEvidenceRecordIds에만 요청 증빙 id", async () => {
    const fx = await purchaseProject();
    const ceo = await makePerson("최대표", CEO_ROLE_ID, null);
    const buyer = await purchaseBuyer();
    const requested = await request(fx, fx.onlineLine, 110_000);
    await completeWithCard(buyer, requested.id, 99_000);
    const [cardRow] = await db.select({ id: corpCardUsages.id }).from(corpCardUsages).where(eq(corpCardUsages.purchaseRequestId, requested.id));
    if (!cardRow) throw new Error("구매 카드 사용 없음");
    const manager = await createIntakeManager();
    const recordId = await insertRecordFixture(manager, { supplyKrw: 90_000, vatKrw: 9_000 });
    await insertLinkFixture({ recordId, ownerKind: "purchase_request", ownerId: requested.id, attachedBy: manager.id });
    const world = await purchaseToSettling(fx, ceo);
    const live = (await resolvePnl([fx.projectId])).get(fx.projectId)?.result;
    if (!live || live.kind !== "ok") throw new Error("라이브 손익 없음");

    await approve(world);
    const [row] = await snapshotsOf(fx.projectId);
    expect(row?.confirmedCostKrw).toBe(live.confirmedCostKrw);
    expect(row?.costProvenKrw).toBe(live.costByTier.proven);
    const doc = docOf(traceOf(row?.trace), cardRow.id);
    expect(doc.tier).toBe("proven");
    expect("evidenceRecordIds" in doc).toBe(false);
    expect(doc).toMatchObject({ purchaseRequestId: requested.id, requestEvidenceRecordIds: [recordId] });
  }, 180_000);

  it("고정 수익률 25 — 매출 기준 1,000,000 · 확정 비용 750,000 고정 → profitRatePct 25 / 기준 ≤ 0 → null", async () => {
    const world = await settlementWorld();
    await approve(world);
    await replaceSnapshot(world.projectId, { basisKrw: 1_000_000, provenKrw: 750_000, approvedKrw: 100_000 });
    expect(await loadProjectPnl(SYSTEM_VIEWER, world.projectId)).toMatchObject({ basisKrw: 1_000_000, confirmedCostKrw: 750_000, profitKrw: 250_000, profitRatePct: 25 });
    await replaceSnapshot(world.projectId, { basisKrw: 0, provenKrw: 750_000, approvedKrw: 100_000 });
    expect(await loadProjectPnl(SYSTEM_VIEWER, world.projectId)).toMatchObject({ basisKrw: 0, profitKrw: -750_000, profitRatePct: null });
  }, 120_000);
});

describe("스냅샷 규칙 — 목록", () => {
  it("목록 합계 = 고정 행 합 — 고정 프로젝트 둘의 라이브를 바꿔도 합계 · 행은 고정 값, 행 DTO에 changedSinceFrozen 키 없음", async () => {
    const tag = `고정합계-${randomUUID().slice(0, 8)}`;
    const people = await makeSettlementPeople();
    const one = await settlementWorld(people, `${tag} 하나`);
    const two = await settlementWorld(people, `${tag} 둘`);
    await approve(one);
    await approve(two);
    const manager = await createIntakeManager();
    for (const world of [one, two]) for (const cardId of await cardsOf(world.projectId)) await proveCard(manager, cardId);

    const rows = [...(await snapshotsOf(one.projectId)), ...(await snapshotsOf(two.projectId))];
    expect(rows).toHaveLength(2);
    const frozenSum = (key: "confirmedCostKrw" | "expectedCostKrw" | "profitKrw" | "basisKrw") => rows.reduce((sum, row) => sum + (row[key] ?? 0), 0);
    const live = await resolvePnl([one.projectId, two.projectId]);
    const liveConfirmed = [...live.values()].reduce((sum, value) => sum + (value.result.confirmedCostKrw ?? 0), 0);
    expect(liveConfirmed).not.toBe(frozenSum("confirmedCostKrw"));

    const view = await loadPnlList(await pnlViewer("C"), { year: "all", q: tag }, { settle: async () => {} });
    if (!view) throw new Error("목록 없음");
    expect(view.rows).toHaveLength(2);
    expect(view.totals).toMatchObject({
      confirmedCostKrw: frozenSum("confirmedCostKrw"),
      expectedCostKrw: frozenSum("expectedCostKrw"),
      profitKrw: frozenSum("profitKrw"),
      profitRatePct: profitRatePctOf(frozenSum("profitKrw"), frozenSum("basisKrw")),
    });
    for (const row of view.rows) {
      const frozen = rows.find((snapshot) => snapshot.projectId === row.id);
      expect(row).toMatchObject({ confirmedCostKrw: frozen?.confirmedCostKrw, profitKrw: frozen?.profitKrw, notFrozen: false });
      expect(row.frozen).not.toBeNull();
      expect("changedSinceFrozen" in row).toBe(false);
    }
  }, 240_000);
});

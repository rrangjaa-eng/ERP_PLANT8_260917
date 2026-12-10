import { randomUUID } from "node:crypto";
import { and, asc, eq, isNull } from "drizzle-orm";
import { expect } from "vitest";
import { db } from "@/db/client";
import { corpCardUsages, expenses, files, projectPnlSnapshots, purchaseRequests } from "@/db/schema";
import { approveDocument } from "@/domain/approvals";
import { createCorpCard } from "@/domain/corp-cards";
import { voidEvidence } from "@/domain/evidence";
import { detachEvidenceRecord } from "@/domain/evidence-records/attach";
import { createExpenseFromLines, saveExpenseDraft } from "@/domain/expenses";
import { createOrgUnit, createTeam } from "@/domain/org";
import { parseSnapshotTrace, type PnlSnapshotTrace } from "@/domain/pnl/snapshot";
import { applyAutoSettlement } from "@/domain/projects/auto-transition";
import { changeProjectStatus } from "@/domain/projects/status";
import { completePurchaseRequest, precheckPurchaseCompletion, type PurchaseCompletionInput } from "@/domain/purchase-requests";
import { submitSettlement } from "@/domain/settlements";
import { SYSTEM_VIEWER, type Viewer } from "@/domain/viewer";
import { seoulToday } from "@/lib/dates";
import { withTransaction } from "@/lib/db-transaction";
import { upsertPermission, upsertVisibility } from "@/repositories/permissions";
import { insertRole } from "@/repositories/roles";
import { makePerson } from "../approvals-fixtures";
import { createIntakeManager, insertLinkFixture, insertRecordFixture } from "./evidence";
import { FIXTURE_AFTER_END, setupExpenseProject, submitReadyDraft, type ExpenseFixture } from "./expenses";
import { placeInFundDivision } from "./fund-scope";
import { approvedExpenseWithEvidence } from "./payments";
import { type PurchaseFx } from "./purchase-requests";
import { issueRevenue, linkCardUsage } from "./settlements";

// 13-10(PL-04) 손익 스냅샷 통합 픽스처 — 정산 상태까지 가는 프로젝트(지출결의 · 카드 · 구매 요청)와 스냅샷 행 · 트레이스 읽기.
// 상태 · 문서는 도메인 함수로 만든다(증빙 붙임 · 기록은 06.1 픽스처 그대로).

export type SettlingWorld = { pm: Viewer; ceo: Viewer; projectId: string; documentId: string; instanceId: string; version: number };

// 06-19 E-4 — 분할 1회차 결재 통과(증빙 있음) — 줄마다 연결이 있어야 완료 전 점검이 막지 않는다(settlement-approval.test.ts와 같은 꼴).
export async function approvedInstallment(fx: ExpenseFixture, lineId: string, amountKrw: number): Promise<string> {
  const expenseId = (await createExpenseFromLines(fx.pm, { lineIds: [lineId] })).created[0]?.expenseId ?? "";
  const [row] = await db.select({ version: expenses.version }).from(expenses).where(eq(expenses.id, expenseId));
  if (!row) throw new Error("지출결의 없음");
  await saveExpenseDraft(fx.pm, { expenseId, expectedVersion: row.version, fields: { installment: true, supply: { currency: "KRW", amount: amountKrw, fxRate: 1 } } });
  const sent = await submitReadyDraft(fx.pm, expenseId);
  if (sent.kind !== "submitted") throw new Error("제출 안 됨");
  const first = await approveDocument(fx.lead, { instanceId: sent.instanceId, expectedVersion: sent.version });
  await approveDocument(fx.ceo, { instanceId: sent.instanceId, expectedVersion: first.version });
  return expenseId;
}

// 자동 정산(종료일 다음 날) → 담당 PM이 정산 결재를 올린다(문서 id = 프로젝트 id).
export async function settleAndSubmit(pm: Viewer, ceo: Viewer, projectId: string): Promise<SettlingWorld> {
  expect(await applyAutoSettlement({ projectIds: [projectId] }, { now: () => FIXTURE_AFTER_END })).toEqual([projectId]);
  const sent = await submitSettlement(pm, { projectId });
  if (sent.kind !== "submitted") throw new Error("정산 올리기 안 됨");
  return { pm, ceo, projectId, documentId: sent.documentId, instanceId: sent.instanceId, version: sent.version };
}

export type ExpenseWorld = SettlingWorld & { fx: ExpenseFixture; manager: Viewer; expenseId: string; recordId: string; linkId: string; cardId: string };

// 견적 줄 셋 — 증빙 붙은 승인 지출결의(05 파일 + 증빙 기록 붙임 하나) · 분할 지출결의 · 증빙 없는 카드 사용, 발행 줄 하나.
export async function expenseWorld(): Promise<ExpenseWorld> {
  const fx = await setupExpenseProject();
  const manager = await createIntakeManager();
  const approved = await approvedExpenseWithEvidence(fx, fx.lines.withVendor);
  const recordId = await insertRecordFixture(manager, { supplyKrw: 1_000_000, vatKrw: 100_000 });
  const linkId = await insertLinkFixture({ recordId, ownerId: approved.expenseId, attachedBy: manager.id });
  await approvedInstallment(fx, fx.lines.split, 6_000_000);
  const cardId = await linkCardUsage(fx.pm, fx.lines.noVendor);
  await issueRevenue(fx.projectId);
  const settling = await settleAndSubmit(fx.pm, fx.ceo, fx.projectId);
  return { ...settling, fx, manager, expenseId: approved.expenseId, recordId, linkId, cardId };
}

export async function approve(world: SettlingWorld): Promise<void> {
  const done = await approveDocument(world.ceo, { instanceId: world.instanceId, expectedVersion: world.version });
  if (done.status !== "approved") throw new Error("최종 승인 아님");
}

export async function snapshotsOf(projectId: string) {
  return db.select().from(projectPnlSnapshots).where(eq(projectPnlSnapshots.projectId, projectId)).orderBy(asc(projectPnlSnapshots.round));
}

export function traceOf(value: unknown): PnlSnapshotTrace {
  const trace = parseSnapshotTrace(value);
  if (!trace) throw new Error("트레이스 모양 틀림");
  return trace;
}

export function docOf(trace: PnlSnapshotTrace, docId: string) {
  const doc = trace.lines.flatMap((line) => line.docs).find((entry) => entry.docId === docId);
  if (!doc) throw new Error(`트레이스에 문서 없음: ${docId}`);
  return doc;
}

export async function supplyOfCard(id: string): Promise<number> {
  const [row] = await db.select({ supply: corpCardUsages.supplyKrw }).from(corpCardUsages).where(eq(corpCardUsages.id, id));
  if (row?.supply === null || row?.supply === undefined) throw new Error("카드 공급가 없음");
  return row.supply;
}

// 승인 뒤 증빙 무효 — 05 파일은 무효 처리, 증빙 기록 붙임은 무효(떼기) 처리. 지출결의가 증빙 확정 → 승인됨으로 내려간다.
export async function invalidateExpenseEvidence(world: ExpenseWorld): Promise<void> {
  const voider = world.manager;
  const alive = await db
    .select({ id: files.id })
    .from(files)
    .where(and(eq(files.ownerKind, "expense"), eq(files.ownerId, world.expenseId), isNull(files.removedAt), isNull(files.voidedAt)));
  for (const file of alive) await voidEvidence(voider, { fileId: file.id, reason: "다른 건 영수증" });
  await detachEvidenceRecord(voider, { linkId: world.linkId, reason: "다른 건 증빙" });
}

// 손익 묶음을 tx 안에서 읽고 되돌린다 — 사례 끝에 롤백(아무것도 커밋하지 않는다).
class Rollback extends Error {}
export async function inRolledBackTx<T>(run: (tx: Parameters<Parameters<typeof withTransaction>[0]>[0]) => Promise<T>): Promise<T> {
  let out: { value: T } | null = null;
  await withTransaction(async (tx) => {
    out = { value: await run(tx) };
    throw new Rollback();
  }).catch((error: unknown) => {
    if (!(error instanceof Rollback)) throw error;
  });
  if (!out) throw new Error("tx 결과 없음");
  return (out as { value: T }).value;
}

// ── 경합(/plan-eng-review E2 · R2-a, /plan-ceo-review R2-2) ─────────────────────────────────────

let last4Seed = 5000 + Math.floor(Math.random() * 3000);
export function nextLast4(): string {
  last4Seed += 1;
  if (last4Seed === 5555 || last4Seed === 6666 || last4Seed === 7777) last4Seed += 1;
  return String(last4Seed);
}

export function approvalNo(): string {
  return String(10_000_000 + Math.floor(Math.random() * 89_999_999));
}

// ── 구매 요청 픽스처(pnl-list-detail.test.ts와 같은 꼴) ─────────────────────────────────────────

export async function purchaseBuyer(): Promise<Viewer> {
  const role = await insertRole(SYSTEM_VIEWER, { id: `role-${randomUUID()}`, name: `스냅샷구매-${randomUUID().slice(0, 8)}`, workScope: "team" });
  await upsertPermission(SYSTEM_VIEWER, { roleId: role.id, menu: "cards.purchases", action: "write", allowed: true });
  for (const infoItem of ["purchase_request.value", "purchase_request.amount", "project.value", "quote.amount", "card_usage.value", "card_usage.amount"]) {
    await upsertVisibility(SYSTEM_VIEWER, { roleId: role.id, infoItem, visible: true });
  }
  const orgUnit = await createOrgUnit(SYSTEM_VIEWER, { name: `스냅샷처리본부-${randomUUID()}` });
  const team = await createTeam(SYSTEM_VIEWER, { orgUnitId: orgUnit.id, name: `스냅샷처리팀-${randomUUID()}` });
  const person = await makePerson("구매담당", role.id, team.name);
  await placeInFundDivision(person.id);
  return person;
}

export async function completeWithCard(buyer: Viewer, requestId: string, totalKrw: number): Promise<void> {
  const card = await createCorpCard(SYSTEM_VIEWER, { issuer: `스냅샷카드사-${randomUUID().slice(0, 6)}`, numberLast4: nextLast4(), label: "공용 카드", kind: "shared" });
  if (!card.id) throw new Error("카드 id 없음");
  const [row] = await db.select({ version: purchaseRequests.version }).from(purchaseRequests).where(eq(purchaseRequests.id, requestId));
  const input: PurchaseCompletionInput = {
    requestId,
    version: row?.version ?? 0,
    corpCardId: card.id,
    usedOn: seoulToday(),
    merchantVendorId: null,
    total: { currency: "KRW", amount: totalKrw, fxRate: 1 },
    evidenceTypeCode: "invoice",
    memo: null,
  };
  await completePurchaseRequest(buyer, input, await precheckPurchaseCompletion(buyer, input));
}

// 구매 요청 프로젝트(수주중) → 진행 → 다른 줄 카드 연결 · 발행 → 자동 정산 → 정산 올리기.
export async function purchaseToSettling(fx: PurchaseFx, ceo: Viewer): Promise<SettlingWorld> {
  await changeProjectStatus(SYSTEM_VIEWER, fx.projectId, { from: "bidding", to: "in_progress" });
  await linkCardUsage(fx.pm, fx.otherLine);
  await issueRevenue(fx.projectId);
  return settleAndSubmit(fx.pm, ceo, fx.projectId);
}

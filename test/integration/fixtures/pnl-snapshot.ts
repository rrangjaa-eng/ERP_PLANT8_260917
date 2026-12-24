import { randomUUID } from "node:crypto";
import { and, asc, eq, isNull, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { approvalInstances, corpCardUsages, expenses, files, projectPnlSnapshots, projects, purchaseRequests, quoteLines, quoteRevisions } from "@/db/schema";
import { PURGE_FLAG_TABLES } from "@/domain/cutover/tables";
import { approveDocument } from "@/domain/approvals";
import { createCorpCard } from "@/domain/corp-cards";
import { voidEvidence } from "@/domain/evidence";
import { detachEvidenceRecord } from "@/domain/evidence-records/attach";
import { createExpenseFromLines, saveExpenseDraft } from "@/domain/expenses";
import { createOrgUnit, createTeam } from "@/domain/org";
import { parseSnapshotTrace, type PnlSnapshotTrace } from "@/domain/pnl/snapshot";
import { createProject } from "@/domain/projects";
import { applyAutoSettlement } from "@/domain/projects/auto-transition";
import { getCurrentQuoteRevision, saveQuoteLines } from "@/domain/quotes/lines";
import { changeProjectStatus } from "@/domain/projects/status";
import { completePurchaseRequest, precheckPurchaseCompletion, type PurchaseCompletionInput } from "@/domain/purchase-requests";
import { submitSettlement } from "@/domain/settlements";
import { SYSTEM_VIEWER, type Viewer } from "@/domain/viewer";
import { seoulToday } from "@/lib/dates";
import { withTransaction } from "@/lib/db-transaction";
import { upsertPermission, upsertVisibility } from "@/repositories/permissions";
import { insertRole } from "@/repositories/roles";
import { insertVendor } from "@/repositories/vendors";
import { firstSelectableSubcategory } from "@/test/support/quote-subcategory";
import { FIXTURE_CLOCK, makePerson, teamIdByName } from "../approvals-fixtures";
import { createIntakeManager, insertLinkFixture, insertRecordFixture } from "./evidence";
import { FIXTURE_AFTER_END, setupExpenseProject, submitReadyDraft, testVendorAccount, type ExpenseFixture } from "./expenses";
import { placeInFundDivision } from "./fund-scope";
import { approvedExpenseWithEvidence, approveMgmtStepIfHeld } from "./payments";
import { type PurchaseFx } from "./purchase-requests";
import { issueRevenue, linkCardUsage, makeSettlementPeople, setupSettlementProject, type SettlementFixture, type SettlementPeople } from "./settlements";

// 13-10(PL-04) 손익 스냅샷 통합 픽스처 — 정산 상태까지 가는 프로젝트(지출결의 · 카드 · 구매 요청)와 스냅샷 행 · 트레이스 읽기.
// 상태 · 문서는 도메인 함수로 만든다(증빙 붙임 · 기록은 06.1 픽스처 그대로). E2E도 import하므로 vitest를 들이지 않는다.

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
  // E2E 공유 DB에서 경영관리본부 책임자가 서 있으면 ③단이 살아난다 — payments 픽스처와 같은 길로 넘긴다.
  const beforeCeo = await approveMgmtStepIfHeld(fx, expenseId, sent.instanceId, first.version);
  await approveDocument(fx.ceo, { instanceId: sent.instanceId, expectedVersion: beforeCeo });
  return expenseId;
}

// 자동 정산(종료일 다음 날) → 담당 PM이 정산 결재를 올린다(문서 id = 프로젝트 id).
export async function settleAndSubmit(pm: Viewer, ceo: Viewer, projectId: string): Promise<SettlingWorld> {
  const settled = await applyAutoSettlement({ projectIds: [projectId] }, { now: () => FIXTURE_AFTER_END });
  if (settled.length !== 1 || settled[0] !== projectId) throw new Error("자동 정산 안 됨");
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

// ── 스냅샷 규칙(Task 2) ─────────────────────────────────────────────────────────────────────

const PNL_INFO_ITEMS = [
  "project.value",
  "quote.amount",
  "revenue.issued_amount",
  "pnl.amount",
  "expense.value",
  "expense.amount",
  "card_usage.value",
  "card_usage.amount",
  "evidence.value",
  "evidence.amount",
] as const;

// 손익 보기 계급(회사 범위) — B = pnl.amount 숨김, C = 근거 보기(pnl.amount까지). pnl-evidence.test.ts roleWith와 같은 꼴.
export async function pnlViewer(level: "B" | "C"): Promise<Viewer> {
  const tag = randomUUID().slice(0, 8);
  const role = await insertRole(SYSTEM_VIEWER, { id: `role-${randomUUID()}`, name: `스냅샷계급-${tag}`, workScope: "team", viewScope: "company" });
  await upsertPermission(SYSTEM_VIEWER, { roleId: role.id, menu: "projects", action: "view", allowed: true });
  await upsertPermission(SYSTEM_VIEWER, { roleId: role.id, menu: "expenses", action: "view", allowed: true });
  await upsertPermission(SYSTEM_VIEWER, { roleId: role.id, menu: "pnl", action: "view", allowed: true });
  for (const infoItem of PNL_INFO_ITEMS) await upsertVisibility(SYSTEM_VIEWER, { roleId: role.id, infoItem, visible: level === "C" || infoItem !== "pnl.amount" });
  return makePerson(`스냅샷사람-${tag}`, role.id, null);
}

// 정산 결재 픽스처(05-11 setupSettlementProject — 줄마다 증빙 없는 카드 1건 · 발행 1,000,000)를 올린 상태.
export async function settlementWorld(people?: SettlementPeople, name?: string): Promise<SettlingWorld & { fx: SettlementFixture }> {
  const fx = await setupSettlementProject(people, name);
  const sent = await submitSettlement(fx.pm, { projectId: fx.projectId });
  if (sent.kind !== "submitted") throw new Error("정산 올리기 안 됨");
  return { fx, pm: fx.pm, ceo: fx.ceo, projectId: fx.projectId, documentId: sent.documentId, instanceId: sent.instanceId, version: sent.version };
}

export async function instanceOf(documentId: string): Promise<{ status: string; version: number; currentRound: number }> {
  const [row] = await db
    .select({ status: approvalInstances.status, version: approvalInstances.version, currentRound: approvalInstances.currentRound })
    .from(approvalInstances)
    .where(and(eq(approvalInstances.documentKind, "settlement"), eq(approvalInstances.documentId, documentId)));
  if (!row) throw new Error("정산 인스턴스 없음");
  return row;
}

export async function projectStatusOf(projectId: string): Promise<string | undefined> {
  return (await db.select({ status: projects.status }).from(projects).where(eq(projects.id, projectId)))[0]?.status;
}

// 카드 사용에 증빙 기록을 붙인다(공급가 = 카드 공급가) — 그 카드가 승인됨 → 증빙 확정으로 오른다(승인 뒤 라이브 확정 비용 변경용).
export async function proveCard(by: Viewer, cardId: string): Promise<void> {
  const supplyKrw = await supplyOfCard(cardId);
  const recordId = await insertRecordFixture(by, { supplyKrw, vatKrw: 0 });
  await insertLinkFixture({ recordId, ownerKind: "corp_card_usage", ownerId: cardId, attachedBy: by.id });
}

export async function cardsOf(projectId: string): Promise<string[]> {
  const rows = await db
    .select({ id: corpCardUsages.id })
    .from(corpCardUsages)
    .innerJoin(quoteLines, eq(quoteLines.id, corpCardUsages.quoteLineId))
    .innerJoin(quoteRevisions, eq(quoteRevisions.id, quoteLines.revisionId))
    .where(eq(quoteRevisions.projectId, projectId))
    .orderBy(asc(corpCardUsages.id));
  return rows.map((row) => row.id);
}

// 스냅샷 기능 전 완료를 흉내 낸다 — 같은 tx에서만 사는 삭제 허용 설정으로 그 프로젝트 행을 지운다(시험 전용).
export async function purgeSnapshots(projectId: string): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.execute(sql`select set_config(${PURGE_FLAG_TABLES.project_pnl_snapshots}, 'on', true)`);
    await tx.delete(projectPnlSnapshots).where(eq(projectPnlSnapshots.projectId, projectId));
  });
}

// 정해 둔 금액의 ok 스냅샷으로 바꾼다(고정 수익률 · 기준 ≤ 0 사례) — 칸 관계(CHECK)를 지키는 값만. 트레이스는 원래 행 것을 쓴다.
export async function replaceSnapshot(projectId: string, amounts: { basisKrw: number; provenKrw: number; approvedKrw: number }): Promise<void> {
  const [row] = await snapshotsOf(projectId);
  if (!row) throw new Error("바꿀 스냅샷 없음");
  await purgeSnapshots(projectId);
  await db.insert(projectPnlSnapshots).values({
    projectId: row.projectId,
    settlementApprovalId: row.settlementApprovalId,
    round: row.round,
    uncomputableCount: row.uncomputableCount,
    excludedKrw: row.excludedKrw,
    trace: row.trace,
    formulaVersion: row.formulaVersion,
    takenBy: row.takenBy,
    resultKind: "ok",
    basisKind: "issued",
    basisKrw: amounts.basisKrw,
    quoteKrw: row.quoteKrw ?? 0,
    confirmedCostKrw: amounts.provenKrw,
    costProvenKrw: amounts.provenKrw,
    costApprovedKrw: amounts.approvedKrw,
    costEstimatedKrw: 0,
    expectedCostKrw: amounts.provenKrw + amounts.approvedKrw,
    profitKrw: amounts.basisKrw - amounts.provenKrw,
  });
}

// 견적 줄이 문서 없이 모두 취소된(비용 행 없음) · 견적 차수가 없는(no_revision) 정산 상태 프로젝트를 올린다.
export async function bareSettlingWorld(mode: "cancelled_lines" | "no_revision"): Promise<SettlingWorld> {
  const people = await makeSettlementPeople();
  const client = await insertVendor(SYSTEM_VIEWER, { name: `클라이언트-${randomUUID()}`, normalizedName: `클라이언트-${randomUUID()}`, ...testVendorAccount() });
  const project = await createProject(people.pm, {
    clientId: client.id,
    teamId: await teamIdByName("기획1팀"),
    pmUserId: people.pm.id,
    name: `스냅샷-${randomUUID().slice(0, 8)}`,
    startDate: "2026-01-05",
    endDate: "2026-03-31",
  }, FIXTURE_CLOCK);
  const revision = await getCurrentQuoteRevision(SYSTEM_VIEWER, project.id);
  if (!revision || !project.id) throw new Error("프로젝트 · 1차 차수가 없습니다");
  if (mode === "cancelled_lines") {
    const lineId = randomUUID();
    const subcategory = (await firstSelectableSubcategory()).value;
    await saveQuoteLines(SYSTEM_VIEWER, revision.id, {
      rows: [{ id: lineId, isNew: true as const, subcategory, itemName: "취소 줄", vendorId: null, quantity: 1, unitPrice: { currency: "KRW" as const, amount: 500_000, fxRate: 1 }, execution: { currency: "KRW" as const, amount: 400_000, fxRate: 1 } }],
    });
    await db.update(quoteLines).set({ lineStatus: "cancelled" }).where(eq(quoteLines.id, lineId));
  }
  await changeProjectStatus(people.lead, project.id, { from: "bidding", to: "in_progress" });
  await issueRevenue(project.id);
  if (mode === "no_revision") await db.delete(quoteRevisions).where(eq(quoteRevisions.projectId, project.id));
  if (!(await applyAutoSettlement({ projectIds: [project.id] })).includes(project.id)) throw new Error("자동 정산 안 됨");
  const sent = await submitSettlement(people.pm, { projectId: project.id });
  if (sent.kind !== "submitted") throw new Error("정산 올리기 안 됨");
  return { pm: people.pm, ceo: people.ceo, projectId: project.id, documentId: sent.documentId, instanceId: sent.instanceId, version: sent.version };
}

// 경영관리 대리 등록 권한자(cards.proxy write + 프로젝트 보기, 팀 업무 범위) — corp-card-usages-proxy.test.ts makeProxy와 같은 꼴.
export async function proxyRegistrar(teamName: string): Promise<Viewer> {
  const role = await insertRole(SYSTEM_VIEWER, { id: `role-${randomUUID()}`, name: `스냅샷대리-${randomUUID().slice(0, 8)}`, workScope: "team" });
  await upsertPermission(SYSTEM_VIEWER, { roleId: role.id, menu: "cards.proxy", action: "write", allowed: true });
  await upsertPermission(SYSTEM_VIEWER, { roleId: role.id, menu: "projects", action: "view", allowed: true });
  for (const infoItem of ["team.value", "card_usage.value", "card_usage.amount", "project.value", "quote.amount"]) await upsertVisibility(SYSTEM_VIEWER, { roleId: role.id, infoItem, visible: true });
  return makePerson("경영관리", role.id, teamName);
}

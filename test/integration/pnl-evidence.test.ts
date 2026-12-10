import { randomBytes, randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { db } from "@/db/client";
import { actionLog, corpCardUsages, evidenceRecordLinks, evidenceRecords, expenseEvidenceReviews, expenses, files, projects, quoteLines } from "@/db/schema";
import { loadPnlEvidence, pnlEvidenceGate, type PnlEvidenceDocRowDto, type PnlEvidenceView } from "@/domain/pnl/evidence";
import { resolvePnl } from "@/domain/pnl/load";
import { DEFAULT_ROLE_ID, TEAM_LEAD_ROLE_ID } from "@/domain/permissions/roles";
import { createProject } from "@/domain/projects";
import { changeProjectStatus } from "@/domain/projects/status";
import { getCurrentQuoteRevision, saveQuoteLines } from "@/domain/quotes/lines";
import { createRevisionFromCurrent } from "@/domain/quotes/revisions";
import { SYSTEM_VIEWER, type Viewer } from "@/domain/viewer";
import { upsertPermission, upsertVisibility } from "@/repositories/permissions";
import { insertRole } from "@/repositories/roles";
import { insertVendor } from "@/repositories/vendors";
import { firstSelectableSubcategory } from "@/test/support/quote-subcategory";
import { makePerson, teamIdByName } from "./approvals-fixtures";
import { createIntakeManager, insertLinkFixture, insertRecordFixture } from "./fixtures/evidence";
import { setupExpenseProject, testVendorAccount, type ExpenseFixture } from "./fixtures/expenses";
import { approvedExpenseWithEvidence, approvedExpenseWithoutEvidence } from "./fixtures/payments";
import { purchaseProject, request as createPurchaseRequestFixture } from "./fixtures/purchase-requests";
import { clearPreSettleBlockers, linkCardUsage } from "./fixtures/settlements";
import { approve, expenseWorld, invalidateExpenseEvidence, snapshotsOf, traceOf } from "./fixtures/pnl-snapshot";

// 13-05(PL-03 · PL-06) — 근거 화면 `/pnl/{id}` 로더 · 문턱. 계급은 픽스처로 직접 만든다(시드 기본은 pnl 메뉴 없음 · pnl.amount 숨김 — PL-07).
// B = 손익 보기(pnl.amount 숨김) · C = 근거 보기(B + pnl.amount).

const INFO_ITEMS = [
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

type RoleOpts = { pnl?: boolean; hidden?: readonly string[]; viewScope?: "company" | "team" | "own"; teamName?: string; archive?: boolean };

async function roleWith(opts: RoleOpts = {}): Promise<string> {
  const tag = randomUUID().slice(0, 8);
  const role = await insertRole(SYSTEM_VIEWER, { id: `role-${randomUUID()}`, name: `근거계급-${tag}`, workScope: "team", viewScope: opts.viewScope ?? "company" });
  await upsertPermission(SYSTEM_VIEWER, { roleId: role.id, menu: "projects", action: "view", allowed: true });
  await upsertPermission(SYSTEM_VIEWER, { roleId: role.id, menu: "expenses", action: "view", allowed: true });
  if (opts.pnl ?? true) await upsertPermission(SYSTEM_VIEWER, { roleId: role.id, menu: "pnl", action: "view", allowed: true });
  if (opts.archive) await upsertPermission(SYSTEM_VIEWER, { roleId: role.id, menu: "admin.archive", action: "view", allowed: true });
  for (const infoItem of INFO_ITEMS) await upsertVisibility(SYSTEM_VIEWER, { roleId: role.id, infoItem, visible: !(opts.hidden ?? []).includes(infoItem) });
  return role.id;
}

async function personWith(opts: RoleOpts = {}): Promise<Viewer> {
  return makePerson(`근거사람-${randomUUID().slice(0, 8)}`, await roleWith(opts), opts.teamName ?? null);
}

const roleB = () => personWith({ hidden: ["pnl.amount"] });
const roleC = (opts: RoleOpts = {}) => personWith(opts);

async function mustView(viewer: Viewer, projectId: string, opts: Parameters<typeof loadPnlEvidence>[2] = {}): Promise<PnlEvidenceView> {
  const view = await loadPnlEvidence(viewer, projectId, opts);
  if (!view) throw new Error("근거 화면 없음");
  return view;
}

// 정산 조건이 찬(종료일 지남 · 발행 · 카드 연결) 진행 프로젝트 — findProject가 자동 정산을 부르면 정산 중이 된다(pnl-access.test.ts와 같은 꼴).
async function endedInProgressProject(): Promise<string> {
  const pm = await makePerson("박서연", DEFAULT_ROLE_ID, "기획1팀");
  const lead = await makePerson("김도윤", TEAM_LEAD_ROLE_ID, "기획1팀");
  const client = await insertVendor(SYSTEM_VIEWER, { name: `근거클라이언트-${randomUUID()}`, normalizedName: `근거클라이언트-${randomUUID()}`, ...testVendorAccount() });
  const project = await createProject(pm, { clientId: client.id, teamId: await teamIdByName("기획1팀"), pmUserId: pm.id, name: "끝난 진행", startDate: "2026-01-05", endDate: "2026-03-31" });
  const revision = await getCurrentQuoteRevision(SYSTEM_VIEWER, project.id);
  if (!revision) throw new Error("1차 차수 없음");
  const subcategory = (await firstSelectableSubcategory()).value;
  const saved = await saveQuoteLines(SYSTEM_VIEWER, revision.id, {
    rows: [
      {
        id: randomUUID(),
        isNew: true as const,
        subcategory,
        itemName: "무대 제작",
        vendorId: null,
        unitPrice: { currency: "KRW" as const, amount: 13_400_000, fxRate: 1 },
        execution: { currency: "KRW" as const, amount: 12_400_000, fxRate: 1 },
      },
    ],
  });
  await changeProjectStatus(lead, project.id, { from: "bidding", to: "in_progress" });
  await clearPreSettleBlockers(pm, project.id, saved.lines.map((line) => line.id));
  return project.id;
}

async function statusOf(projectId: string): Promise<string | undefined> {
  const [row] = await db.select({ status: projects.status }).from(projects).where(eq(projects.id, projectId));
  return row?.status;
}

describe("근거 화면 한 길(13-05 Task 1)", () => {
  it("C 계급 — 줄마다 그룹 하나, 승인 지출결의는 그 줄 아래 문서 행(번호 · 공급가액 · 굳기 = 트레이스 값)", async () => {
    const fx = await setupExpenseProject();
    const approved = await approvedExpenseWithEvidence(fx);
    const view = await mustView(await roleC(), fx.projectId);

    const trace = (await resolvePnl([fx.projectId])).get(fx.projectId)?.result.lines.find((line) => line.lineId === fx.lines.withVendor);
    const traceDoc = trace?.docs.find((doc) => doc.docId === approved.expenseId);
    if (!trace || !traceDoc) throw new Error("트레이스 없음");

    const group = view.groups.find((entry) => entry.lineId === fx.lines.withVendor);
    if (!group) throw new Error("그룹 없음");
    expect(group.no).toBe(trace.no);
    expect(group.label).toBe("무대 제작");
    expect(group.rows).toHaveLength(1);
    const [row] = group.rows ?? [];
    expect(row?.kind).toBe("expense");
    expect(row?.docId).toBe(approved.expenseId);
    expect(row?.number).toBe(approved.number);
    expect(row?.href).toBe(`/expenses/${approved.expenseId}`);
    expect(row?.vendorName).toBe("스테이지원");
    expect(row?.amountKrw).toBe(traceDoc.amountKrw);
    expect(row?.tier).toBe(traceDoc.tier);
    expect(row?.tier).toBe("proven");
    expect(view.summary.drillable).toBe(true);
    expect(view.project.id).toBe(fx.projectId);
    // 그룹 순서 = 줄 번호 순서(문서 없는 줄도 그룹이 있다).
    expect(view.groups.map((entry) => entry.no)).toEqual([1, 2, 3]);
  }, 60_000);

  it("B · 범위 밖 · 없는 id · UUID 아닌 문자열 → null(문턱도 null)", async () => {
    const fx = await setupExpenseProject();
    await approvedExpenseWithEvidence(fx);
    const b = await roleB();
    const own = await personWith({ viewScope: "own" });
    const c = await roleC();
    expect(await loadPnlEvidence(b, fx.projectId)).toBeNull();
    expect(await pnlEvidenceGate(b, fx.projectId)).toBeNull();
    expect(await loadPnlEvidence(own, fx.projectId)).toBeNull();
    expect(await pnlEvidenceGate(own, fx.projectId)).toBeNull();
    expect(await loadPnlEvidence(c, randomUUID())).toBeNull();
    expect(await loadPnlEvidence(c, "not-a-uuid")).toBeNull();
    expect(await pnlEvidenceGate(c, "not-a-uuid")).toBeNull();
    expect((await pnlEvidenceGate(c, fx.projectId))?.id).toBe(fx.projectId);
  }, 60_000);

  it("보관 — 범위 안 보관 프로젝트는 보관 열람권 없는 C에게 null, 있으면 값(결정 P13)", async () => {
    const fx = await setupExpenseProject();
    await db.update(projects).set({ archivedAt: new Date() }).where(eq(projects.id, fx.projectId));
    expect(await loadPnlEvidence(await roleC(), fx.projectId)).toBeNull();
    expect(await pnlEvidenceGate(await roleC(), fx.projectId)).toBeNull();
    expect(await loadPnlEvidence(await roleC({ archive: true }), fx.projectId)).not.toBeNull();
  }, 60_000);

  it("쓰기 없음 — 자동 정산 조건이 찬 프로젝트를 B · A가 부르면 null이고 상태가 그대로, C는 문턱이 정산을 부른다", async () => {
    const projectId = await endedInProgressProject();
    const noMenu = await personWith({ pnl: false });
    for (const viewer of [await roleB(), noMenu]) {
      expect(await pnlEvidenceGate(viewer, projectId)).toBeNull();
      expect(await loadPnlEvidence(viewer, projectId)).toBeNull();
    }
    expect(await statusOf(projectId)).toBe("in_progress");
    expect(await pnlEvidenceGate(await roleC(), projectId)).not.toBeNull();
    expect(await statusOf(projectId)).toBe("settling");
  }, 60_000);

  it("문턱 두 번(layout · page) — 순서대로든 동시든 자동 정산 동작 기록은 한 건", async () => {
    // 픽스처가 입찰 → 진행 변경 기록을 한 건 남기므로 문턱 전후 차이를 센다.
    const statusChanges = async (projectId: string) =>
      (await db.select().from(actionLog).where(and(eq(actionLog.entity, "project"), eq(actionLog.entityId, projectId), eq(actionLog.actionType, "status_change")))).length;
    const c = await roleC();
    // 순서대로: layout 문턱 → page 로더(로더 안에서 문턱을 다시 부른다).
    const sequential = await endedInProgressProject();
    const sequentialBefore = await statusChanges(sequential);
    expect(await pnlEvidenceGate(c, sequential)).not.toBeNull();
    expect(await loadPnlEvidence(c, sequential)).not.toBeNull();
    expect(await statusOf(sequential)).toBe("settling");
    expect(await statusChanges(sequential)).toBe(sequentialBefore + 1);
    // 동시: layout과 page가 같이 렌더되는 경우.
    const concurrent = await endedInProgressProject();
    const concurrentBefore = await statusChanges(concurrent);
    const [gate, view] = await Promise.all([pnlEvidenceGate(c, concurrent), loadPnlEvidence(c, concurrent)]);
    expect(gate).not.toBeNull();
    expect(view).not.toBeNull();
    expect(await statusOf(concurrent)).toBe("settling");
    expect(await statusChanges(concurrent)).toBe(concurrentBefore + 1);
  }, 90_000);

  it("프로젝트 정보 숨김 G+C — 완료 프로젝트의 `고정 전` 판정은 C와 같다(투영 전 상태로 판정)", async () => {
    const fx = await setupExpenseProject();
    await db.update(projects).set({ status: "completed" }).where(eq(projects.id, fx.projectId));
    const full = await mustView(await roleC(), fx.projectId);
    const hidden = await mustView(await roleC({ hidden: ["project.value"] }), fx.projectId);
    expect(full.summary.notFrozen).toBe(true);
    expect(hidden.summary.notFrozen).toBe(true);
  }, 60_000);
});

// ── Task 2 — 근거 데이터 규칙 ──────────────────────────────────────────────

const PRIVATE_TYPE = "personal_card_receipt";

const allRows = (view: PnlEvidenceView): Partial<PnlEvidenceDocRowDto>[] => [...view.groups.flatMap((group) => group.rows ?? []), ...(view.orphanGroup?.rows ?? [])];

function groupOf(view: PnlEvidenceView, lineId: string) {
  const group = view.groups.find((entry) => entry.lineId === lineId);
  if (!group) throw new Error(`그룹 없음: ${lineId}`);
  return group;
}

function rowOf(view: PnlEvidenceView, docId: string): Partial<PnlEvidenceDocRowDto> {
  const row = allRows(view).find((entry) => entry.docId === docId);
  if (!row) throw new Error(`문서 행 없음: ${docId}`);
  return row;
}

async function cardNumberOf(id: string): Promise<string> {
  const [row] = await db.select({ number: corpCardUsages.number }).from(corpCardUsages).where(eq(corpCardUsages.id, id));
  if (!row?.number) throw new Error("카드 사용 번호 없음");
  return row.number;
}

async function insertFileFixture(ownerKind: "expense" | "corp_card_usage", ownerId: string, uploadedBy: string): Promise<void> {
  await db.insert(files).values({
    ownerKind,
    ownerId,
    objectKey: `evidence/${randomUUID()}`,
    sha256: randomBytes(32).toString("hex"),
    sizeBytes: 1_000,
    contentType: "image/jpeg",
    originalName: "경영관리 전표.jpg",
    uploadedBy,
  });
}

async function addLines(fx: ExpenseFixture, rows: { itemName: string; execution: number; lineKind?: "adjustment" }[]): Promise<string[]> {
  const subcategory = (await firstSelectableSubcategory()).value;
  const ids = rows.map(() => randomUUID());
  await saveQuoteLines(SYSTEM_VIEWER, fx.revisionId, {
    rows: rows.map((row, index) => ({
      id: ids[index] ?? randomUUID(),
      isNew: true as const,
      subcategory,
      itemName: row.itemName,
      unitPrice: { currency: "KRW" as const, amount: 0, fxRate: 1 },
      execution: { currency: "KRW" as const, amount: row.execution, fxRate: 1 },
      ...(row.lineKind ? { lineKind: row.lineKind } : {}),
    })),
  });
  return ids;
}

// 카드 사용을 다른 프로젝트의 구매 요청(요청자 = 그 프로젝트 PM)에서 생긴 것으로 만든다 — 시험 전용 조작(구매 처리 길을 거치지 않는다).
async function cardFromPurchaseRequest(cardId: string): Promise<string> {
  const purchase = await purchaseProject();
  const requested = await createPurchaseRequestFixture(purchase, purchase.onlineLine);
  await db.update(corpCardUsages).set({ purchaseRequestId: requested.id, registeredVia: "purchase" }).where(eq(corpCardUsages.id, cardId));
  return requested.id;
}

describe("근거 데이터 규칙(13-05 Task 2)", () => {
  it("D 계급(카드 금액 숨김) — 카드가 붙은 줄은 줄 비용 null · 숨긴 문서 1 · 남은 실행가 키 없음, 카드 식별이 응답에 없다", async () => {
    const fx = await setupExpenseProject();
    await approvedExpenseWithEvidence(fx);
    const cardId = await linkCardUsage(fx.pm, fx.lines.noVendor);
    const view = await mustView(await roleC({ hidden: ["card_usage.amount"] }), fx.projectId);

    const cardLine = groupOf(view, fx.lines.noVendor);
    expect(cardLine.costKrw).toBeNull();
    expect(cardLine.hiddenDocCount).toBe(1);
    expect("remainingExecutionKrw" in cardLine).toBe(false);
    expect(cardLine.rows).toEqual([]);
    const serialized = JSON.stringify(view);
    expect(serialized).not.toContain(cardId);
    expect(serialized).not.toContain(await cardNumberOf(cardId));
    expect(groupOf(view, fx.lines.withVendor).hiddenDocCount).toBe(0);
  }, 60_000);

  it("남은 실행가 — 문서 합 < 실행가이고 숨긴 문서가 없으면 차이, 같으면 키 없음", async () => {
    const fx = await setupExpenseProject();
    const approved = await approvedExpenseWithEvidence(fx);
    const full = groupOf(await mustView(await roleC(), fx.projectId), fx.lines.withVendor);
    expect("remainingExecutionKrw" in full).toBe(false);
    await db.update(expenses).set({ supplyAmountKrw: 12_000_000 }).where(eq(expenses.id, approved.expenseId));
    const short = groupOf(await mustView(await roleC(), fx.projectId), fx.lines.withVendor);
    expect(short.costKrw).toBe(12_000_000);
    expect(short.remainingExecutionKrw).toBe(400_000);
  }, 60_000);

  it("「공급가액」 — 공급가 100,000 · 부가세 10,000 증빙 기록의 하위 항목은 supplyKrw 100000이고 totalKrw 키가 없다", async () => {
    const fx = await setupExpenseProject();
    const approved = await approvedExpenseWithEvidence(fx);
    const manager = await createIntakeManager();
    const record = await insertRecordFixture(manager, { supplyKrw: 100_000, vatKrw: 10_000, issuedOn: "2026-09-12" });
    await insertLinkFixture({ recordId: record, ownerId: approved.expenseId, attachedBy: manager.id });

    const row = rowOf(await mustView(await roleC(), fx.projectId), approved.expenseId);
    expect(row.evidence).toHaveLength(1);
    const [item] = row.evidence ?? [];
    expect(item?.supplyKrw).toBe(100_000);
    expect(item && "totalKrw" in item).toBe(false);
    expect(item?.issuedOn).toBe("2026-09-12");
    expect(row.hiddenEvidence).toBe(0);
  }, 60_000);

  it("E 계급(evidence.value 숨김) — 하위 항목은 supplyKrw만, 지출결의 행에 evidenceStatus 키가 없다", async () => {
    const fx = await setupExpenseProject();
    const approved = await approvedExpenseWithEvidence(fx);
    const manager = await createIntakeManager();
    const record = await insertRecordFixture(manager, { supplyKrw: 100_000, vatKrw: 10_000 });
    await insertLinkFixture({ recordId: record, ownerId: approved.expenseId, attachedBy: manager.id });

    const row = rowOf(await mustView(await roleC({ hidden: ["evidence.value"] }), fx.projectId), approved.expenseId);
    const [item] = row.evidence ?? [];
    expect(item?.supplyKrw).toBe(100_000);
    for (const key of ["typeLabel", "issuedOn", "needsCheck", "recordId", "linkId"]) expect(item && key in item).toBe(false);
    expect("evidenceStatus" in row).toBe(false);
  }, 60_000);

  it("「05 파일 보이는 것만」 — 결재자 0 · 1, 기안자 1 · 1, 전사 범위 2 · 0, 연결 · 파일이 함께 숨어도 1", async () => {
    const fx = await setupExpenseProject();
    const approved = await approvedExpenseWithEvidence(fx);
    const manager = await createIntakeManager();
    await insertFileFixture("expense", approved.expenseId, manager.id);
    await db.update(expenses).set({ evidenceType: PRIVATE_TYPE }).where(eq(expenses.id, approved.expenseId));
    const teamRole = await roleWith({ viewScope: "team" });
    const approver: Viewer = { id: fx.lead.id, roleId: teamRole };
    const drafter: Viewer = { id: fx.pm.id, roleId: teamRole };

    const fileFacts = async (viewer: Viewer) => {
      const view = await mustView(viewer, fx.projectId);
      const row = rowOf(view, approved.expenseId);
      expect(JSON.stringify(view)).not.toContain("경영관리 전표.jpg");
      return [row.evidenceFileCount, row.hiddenEvidence];
    };
    expect(await fileFacts(approver)).toEqual([0, 1]);
    expect(await fileFacts(drafter)).toEqual([1, 1]);
    expect(await fileFacts(await roleC())).toEqual([2, 0]);

    const record = await insertRecordFixture(manager, { evidenceType: PRIVATE_TYPE, nameOnDocument: "개인카드사" });
    await insertLinkFixture({ recordId: record, ownerId: approved.expenseId, attachedBy: manager.id });
    expect(await fileFacts(approver)).toEqual([0, 1]);
  }, 90_000);

  it("비공개 연결 2건 → 항목 0 · 숨김 1, 보이는 1 + 비공개 2 → 항목 1 · 숨김 1, 전사 범위는 다 보여 0", async () => {
    const fx = await setupExpenseProject();
    const approved = await approvedExpenseWithEvidence(fx);
    const manager = await createIntakeManager();
    for (const name of ["개인카드사", "개인카드사 둘"]) {
      const record = await insertRecordFixture(manager, { evidenceType: PRIVATE_TYPE, nameOnDocument: name });
      await insertLinkFixture({ recordId: record, ownerId: approved.expenseId, attachedBy: manager.id });
    }
    const teamViewer = await personWith({ viewScope: "team", teamName: "기획1팀" });
    const hiddenOnly = rowOf(await mustView(teamViewer, fx.projectId), approved.expenseId);
    expect(hiddenOnly.evidence).toEqual([]);
    expect(hiddenOnly.hiddenEvidence).toBe(1);

    const visible = await insertRecordFixture(manager, { evidenceType: "tax_invoice", nameOnDocument: "스테이지원" });
    await insertLinkFixture({ recordId: visible, ownerId: approved.expenseId, attachedBy: manager.id });
    const mixed = rowOf(await mustView(teamViewer, fx.projectId), approved.expenseId);
    expect(mixed.evidence).toHaveLength(1);
    expect(mixed.hiddenEvidence).toBe(1);

    const all = rowOf(await mustView(await roleC(), fx.projectId), approved.expenseId);
    expect(all.evidence).toHaveLength(3);
    expect(all.hiddenEvidence).toBe(0);
  }, 90_000);

  it("확인 기록만 다른 두 지출결의 — 확인됨 · 확인 전, 카드 사용 행 · 증빙 없는 지출결의 행에는 evidenceStatus 키가 없다", async () => {
    const fx = await setupExpenseProject();
    const confirmed = await approvedExpenseWithEvidence(fx, fx.lines.withVendor);
    const pending = await approvedExpenseWithEvidence(fx, fx.lines.split);
    await db.delete(expenseEvidenceReviews).where(eq(expenseEvidenceReviews.expenseId, pending.expenseId));
    await db.delete(expenseEvidenceReviews).where(eq(expenseEvidenceReviews.expenseId, confirmed.expenseId));
    await db.insert(expenseEvidenceReviews).values({ expenseId: confirmed.expenseId, status: "confirmed", reviewedBy: fx.ceo.id });
    const cardId = await linkCardUsage(fx.pm, fx.lines.noVendor);

    const view = await mustView(await roleC(), fx.projectId);
    expect(rowOf(view, confirmed.expenseId).evidenceStatus).toBe("확인됨");
    expect(rowOf(view, pending.expenseId).evidenceStatus).toBe("확인 전");
    expect("evidenceStatus" in rowOf(view, cardId)).toBe(false);

    const other = await setupExpenseProject();
    const bare = await approvedExpenseWithoutEvidence(other);
    expect("evidenceStatus" in rowOf(await mustView(await roleC(), other.projectId), bare.expenseId)).toBe(false);
  }, 90_000);

  it("F 계급(문서 *.value 숨김) — 지출결의 · 카드 사용 행은 보이고 식별 네 칸 키가 없다", async () => {
    const fx = await setupExpenseProject();
    await approvedExpenseWithEvidence(fx);
    await linkCardUsage(fx.pm, fx.lines.noVendor);
    const view = await mustView(await roleC({ hidden: ["expense.value", "card_usage.value"] }), fx.projectId);

    for (const [lineId, kind] of [
      [fx.lines.withVendor, "expense"],
      [fx.lines.noVendor, "card"],
    ] as const) {
      const [row] = groupOf(view, lineId).rows ?? [];
      expect(row?.kind).toBe(kind);
      expect(typeof row?.amountKrw).toBe("number");
      expect(row?.tier).toBeDefined();
      for (const key of ["docId", "number", "href", "vendorName", "evidenceStatus"]) expect(row && key in row).toBe(false);
    }
  }, 60_000);

  it("「프로젝트 정보 숨김 G+C」 — 그룹에 lineId · label · cancelled 키가 없고 직렬화에 줄 이름 · 줄 id가 없다(문턱은 그대로)", async () => {
    const fx = await setupExpenseProject();
    await approvedExpenseWithEvidence(fx);
    // 취소 줄(문서 있음 — 결정 R7로 그룹이 남는다) — 문서를 올린 뒤 줄을 취소한다.
    const cancelledLine = fx.lines.split;
    const approvedCancelled = await approvedExpenseWithEvidence(fx, cancelledLine);
    await db.update(quoteLines).set({ lineStatus: "cancelled" }).where(eq(quoteLines.id, cancelledLine));

    const full = await mustView(await roleC(), fx.projectId);
    const hidden = await mustView(await roleC({ hidden: ["project.value"] }), fx.projectId);
    for (const group of hidden.groups) for (const key of ["lineId", "label", "cancelled"]) expect(key in group).toBe(false);
    expect(hidden.groups.map((group) => [group.no, group.costKrw])).toEqual(full.groups.map((group) => [group.no, group.costKrw]));
    expect(rowOf(hidden, approvedCancelled.expenseId).amountKrw).toBe(rowOf(full, approvedCancelled.expenseId).amountKrw);
    const serialized = JSON.stringify(hidden.groups);
    for (const text of ["무대 제작", "영상 제작(분할)", fx.lines.withVendor, cancelledLine, "\"cancelled\""]) expect(serialized).not.toContain(text);
  }, 90_000);

  it("범위 밖 구매 요청에서 생긴 카드 — 요청 증빙은 항목 0 · 숨김 0, 굳기는 트레이스 그대로", async () => {
    const fx = await setupExpenseProject();
    const cardId = await linkCardUsage(fx.pm, fx.lines.noVendor);
    const requestId = await cardFromPurchaseRequest(cardId);
    const manager = await createIntakeManager();
    for (const name of ["요청 증빙 하나", "요청 증빙 둘"]) {
      const record = await insertRecordFixture(manager, { nameOnDocument: name });
      await insertLinkFixture({ recordId: record, ownerKind: "purchase_request", ownerId: requestId, attachedBy: manager.id });
    }
    // 카드를 등록한 PM이 팀 범위 C 계급으로 본다 — 자기 카드 사용은 보이고, 남(다른 프로젝트 PM)의 구매 요청은 범위 밖이다.
    const viewer: Viewer = { id: fx.pm.id, roleId: await roleWith({ viewScope: "team" }) };
    const row = rowOf(await mustView(viewer, fx.projectId), cardId);
    const trace = (await resolvePnl([fx.projectId])).get(fx.projectId)?.result.lines.flatMap((line) => line.docs).find((doc) => doc.docId === cardId);
    expect(row.evidence).toEqual([]);
    expect(row.hiddenEvidence).toBe(0);
    expect(row.tier).toBe(trace?.tier);
  }, 90_000);

  it("「구매 요청 증빙」 — 원 구매 요청에만 증빙이 붙은 카드 사용은 굳기 proven(트레이스) · 하위 행에 요청 증빙", async () => {
    const fx = await setupExpenseProject();
    const cardId = await linkCardUsage(fx.pm, fx.lines.noVendor);
    const requestId = await cardFromPurchaseRequest(cardId);
    const manager = await createIntakeManager();
    const record = await insertRecordFixture(manager, { supplyKrw: 90_000, vatKrw: 9_000, nameOnDocument: "쿠팡" });
    await insertLinkFixture({ recordId: record, ownerKind: "purchase_request", ownerId: requestId, attachedBy: manager.id });

    const row = rowOf(await mustView(await roleC(), fx.projectId), cardId);
    expect(row.tier).toBe("proven");
    expect(row.evidence?.map((item) => item.supplyKrw)).toEqual([90_000]);
    expect(row.hiddenEvidence).toBe(0);
  }, 90_000);

  it("「굳기 합 = S1」 · 「음수 조정 줄 행」 · 문서 없는 줄 · 취소 줄 · tier 거름", async () => {
    const fx = await setupExpenseProject();
    await approvedExpenseWithEvidence(fx, fx.lines.withVendor);
    await approvedExpenseWithoutEvidence(fx, fx.lines.split);
    const [adjustment, cancelled] = await addLines(fx, [
      { itemName: "대납 조정", execution: -50_000, lineKind: "adjustment" },
      { itemName: "취소 줄", execution: 700_000 },
    ]);
    await db.update(quoteLines).set({ lineStatus: "cancelled" }).where(eq(quoteLines.id, cancelled ?? ""));
    const viewer = await roleC();
    const view = await mustView(viewer, fx.projectId);

    const sums = { proven: 0, approved: 0, estimated: 0 };
    for (const row of allRows(view)) if (row.tier && typeof row.amountKrw === "number") sums[row.tier] += row.amountKrw;
    expect(sums).toEqual(view.summary.costByTier);

    const [adjustmentRow] = groupOf(view, adjustment ?? "").rows ?? [];
    expect(adjustmentRow).toMatchObject({ kind: "line", amountKrw: -50_000, tier: "approved" });
    const [docless] = groupOf(view, fx.lines.noVendor).rows ?? [];
    expect(docless).toMatchObject({ kind: "line", amountKrw: 3_000_000, tier: "estimated" });
    expect(view.groups.some((group) => group.lineId === cancelled)).toBe(false);

    const proven = await mustView(viewer, fx.projectId, { tier: "proven" });
    expect(allRows(proven).every((row) => row.tier === "proven")).toBe(true);
    expect(proven.groups.map((group) => group.lineId)).toEqual([fx.lines.withVendor]);
    expect(proven.tierCounts).toEqual(view.tierCounts);
    expect(view.tierCounts.proven).toBe(1);
    expect((await mustView(viewer, fx.projectId, { tier: "nonsense" })).tier).toBeNull();
  }, 90_000);

  it("계산 불가 그룹 — 줄 없는 문서는 orphanGroup에, 하나라도 못 보면 amountKrw 키가 없다", async () => {
    const fx = await setupExpenseProject();
    const approved = await approvedExpenseWithEvidence(fx);
    const cardId = await linkCardUsage(fx.pm, fx.lines.noVendor);
    const second = await createRevisionFromCurrent(fx.pm, { projectId: fx.projectId, fromRevisionId: fx.revisionId });
    await db.update(quoteLines).set({ copiedFromLineId: null }).where(eq(quoteLines.revisionId, second.revisionId));

    const all = await mustView(await roleC(), fx.projectId);
    expect(all.orphanGroup?.rows?.map((row) => row.docId).sort()).toEqual([approved.expenseId, cardId].sort());
    expect(typeof all.orphanGroup?.amountKrw).toBe("number");
    const partial = await mustView(await roleC({ hidden: ["card_usage.amount"] }), fx.projectId);
    expect(partial.orphanGroup?.hiddenDocCount).toBe(1);
    expect(partial.orphanGroup && "amountKrw" in partial.orphanGroup).toBe(false);
  }, 60_000);

  it("계산 불가 문서는 굳기에 들지 않는다 — 굳기 건수 · `?tier=` 거름에서 빠지고, 증빙 확정 행 합 = S1 확정 비용(UI-SPEC 숫자 링크 · 계산 불가 그룹 굳기 `—`)", async () => {
    const fx = await setupExpenseProject();
    await approvedExpenseWithEvidence(fx, fx.lines.withVendor);
    await approvedExpenseWithEvidence(fx, fx.lines.split);
    // 새 차수에서 분할 줄만 잇기를 끊는다 — 그 줄의 증빙 확정 문서만 계산 불가, 무대 제작 줄 문서는 계산되는 증빙 확정 행.
    const second = await createRevisionFromCurrent(fx.pm, { projectId: fx.projectId, fromRevisionId: fx.revisionId });
    await db
      .update(quoteLines)
      .set({ copiedFromLineId: null })
      .where(and(eq(quoteLines.revisionId, second.revisionId), eq(quoteLines.copiedFromLineId, fx.lines.split)));
    const viewer = await roleC();

    const all = await mustView(viewer, fx.projectId);
    expect(all.orphanGroup?.rows).toHaveLength(1);
    expect(all.tierCounts.proven).toBe(1);
    const proven = await mustView(viewer, fx.projectId, { tier: "proven" });
    expect(proven.orphanGroup).toBeNull();
    const provenSum = proven.groups.flatMap((group) => group.rows ?? []).reduce((sum, row) => sum + (typeof row.amountKrw === "number" ? row.amountKrw : 0), 0);
    expect(provenSum).toBe(all.summary.costByTier?.proven);
    expect(provenSum).toBe(all.summary.confirmedCostKrw);
  }, 90_000);

  it("「볼 수 없는 문서 있음」(13-06 SF-1) — 고른 굳기에 못 보는 줄 문서가 있으면 hiddenInTier true(불린 하나 — 건수 · 금액 키 없음), 전체 · 다 보는 C는 false", async () => {
    const fx = await setupExpenseProject();
    await approvedExpenseWithEvidence(fx, fx.lines.withVendor);
    await approvedExpenseWithoutEvidence(fx, fx.lines.split);
    await linkCardUsage(fx.pm, fx.lines.noVendor);
    const partial = await roleC({ hidden: ["expense.amount"] });

    const proven = await mustView(partial, fx.projectId, { tier: "proven" });
    expect(proven.groups).toEqual([]);
    expect(proven.hiddenInTier).toBe(true);
    const approved = await mustView(partial, fx.projectId, { tier: "approved" });
    expect(allRows(approved).map((row) => row.kind)).toEqual(["card"]);
    expect(approved.hiddenInTier).toBe(true);
    expect((await mustView(partial, fx.projectId, { tier: "estimated" })).hiddenInTier).toBe(false);
    expect((await mustView(partial, fx.projectId)).hiddenInTier).toBe(false);

    const full = await roleC();
    for (const tier of ["proven", "approved", "estimated"]) expect((await mustView(full, fx.projectId, { tier })).hiddenInTier).toBe(false);
  }, 90_000);

  it("쪽 나눔 — 51행이면 50행 쪽 둘, 범위 밖 page는 마지막 쪽", async () => {
    const fx = await setupExpenseProject();
    await addLines(
      fx,
      Array.from({ length: 48 }, (_, index) => ({ itemName: `쪽 줄 ${index + 1}`, execution: 10_000 })),
    );
    const viewer = await roleC();
    const first = await mustView(viewer, fx.projectId);
    expect(first.rowCount).toBe(51);
    expect(first.pageCount).toBe(2);
    expect(allRows(first)).toHaveLength(50);
    const last = await mustView(viewer, fx.projectId, { page: "99" });
    expect(last.page).toBe(2);
    expect(allRows(last)).toHaveLength(1);
  }, 60_000);
});

// ── 13-10 Task 2 — 고정된 프로젝트의 근거 화면은 트레이스 값 ──────────────────────────────────────

describe("고정 근거 화면 — 줄 · 문서 금액 · 굳기 · 줄 실행가는 트레이스(13-10)", () => {
  it("승인 뒤 증빙을 무효로 해도 그 문서 행은 승인 때 굳기 · 금액, 줄 이름 · 문서 번호는 지금 읽고, 요약은 고정 값", async () => {
    const world = await expenseWorld();
    const viewer = await roleC();
    const before = await mustView(viewer, world.projectId);
    await approve(world);
    await invalidateExpenseEvidence(world);
    expect((await resolvePnl([world.projectId])).get(world.projectId)?.result.lines.flatMap((line) => line.docs).find((doc) => doc.docId === world.expenseId)?.tier).toBe("approved");

    const view = await mustView(viewer, world.projectId);
    expect(rowOf(view, world.expenseId)).toMatchObject({ tier: "proven", amountKrw: rowOf(before, world.expenseId).amountKrw, number: rowOf(before, world.expenseId).number });
    expect(view.groups.map((group) => [group.lineId, group.no, group.label, group.costKrw])).toEqual(before.groups.map((group) => [group.lineId, group.no, group.label, group.costKrw]));
    expect(view.tierCounts).toEqual(before.tierCounts);
    expect(view.summary.frozen).not.toBeNull();
    expect(view.summary).toMatchObject({ notFrozen: false, confirmedCostKrw: before.summary.confirmedCostKrw });
    expect(view.summary.changedSinceFrozen).not.toBeNull();
  }, 180_000);

  it("고정 부분 집행 — 남은 실행가는 트레이스 줄 실행가 − 문서 합, 지금 견적 줄 실행가를 바꿔도 그대로", async () => {
    // 분할 줄 실행가 10,000,000 · 승인 지출결의 6,000,000(플랜 사례 1,000,000 · 600,000의 10배 꼴).
    const world = await expenseWorld();
    const viewer = await roleC();
    await approve(world);
    const [row] = await snapshotsOf(world.projectId);
    expect(traceOf(row?.trace).lines.find((line) => line.lineId === world.fx.lines.split)?.executionAmountKrw).toBe(10_000_000);
    expect(groupOf(await mustView(viewer, world.projectId), world.fx.lines.split)).toMatchObject({ costKrw: 6_000_000, remainingExecutionKrw: 4_000_000 });

    await db.update(quoteLines).set({ executionAmountKrw: 12_000_000 }).where(eq(quoteLines.id, world.fx.lines.split));
    expect(groupOf(await mustView(viewer, world.projectId), world.fx.lines.split)).toMatchObject({ costKrw: 6_000_000, remainingExecutionKrw: 4_000_000 });
  }, 180_000);
});

// ── 13-10 Task 3 — 고정 근거 화면의 증빙 하위 행은 승인 당시 증빙 id(지금 내용 · 지금 권한, 결정 U5) ──────────────

describe("고정 근거 화면 — 당시 증빙(결정 U5 · R2-1)", () => {
  it("고정 당시 증빙 — 승인 뒤 A를 떼고 B를 붙여도 그 문서 행 항목은 A 하나, 숫자 · 굳기 그대로 / 라이브는 지금 붙임 · missingEvidence 키 없음", async () => {
    const world = await expenseWorld();
    const viewer = await roleC();
    const live = rowOf(await mustView(viewer, world.projectId), world.expenseId);
    expect(live.evidence?.map((item) => item.recordId)).toEqual([world.recordId]);
    expect("missingEvidence" in live).toBe(false);
    await approve(world);

    await db.update(evidenceRecordLinks).set({ detachedAt: new Date(), detachedBy: world.manager.id, detachReason: "다른 건 증빙" }).where(eq(evidenceRecordLinks.id, world.linkId));
    const recordB = await insertRecordFixture(world.manager, { supplyKrw: 1_000_000, vatKrw: 100_000, nameOnDocument: "나중 증빙" });
    await insertLinkFixture({ recordId: recordB, ownerId: world.expenseId, attachedBy: world.manager.id });

    const row = rowOf(await mustView(viewer, world.projectId), world.expenseId);
    expect(row.evidence?.map((item) => item.recordId)).toEqual([world.recordId]);
    expect(row.evidence?.map((item) => item.supplyKrw)).toEqual([1_000_000]);
    expect(row).toMatchObject({ tier: live.tier, amountKrw: live.amountKrw, hiddenEvidence: 0 });
    expect("missingEvidence" in row).toBe(false);
  }, 180_000);

  it("당시 증빙 지금 내용 — 승인 뒤 A 기록의 공급가를 바꾸면 하위 항목은 지금 값, 문서 행 금액은 트레이스 그대로", async () => {
    const world = await expenseWorld();
    const viewer = await roleC();
    await approve(world);
    const before = rowOf(await mustView(viewer, world.projectId), world.expenseId);
    await db.update(evidenceRecords).set({ supplyKrw: 900_000, vatKrw: 90_000, totalKrw: 990_000 }).where(eq(evidenceRecords.id, world.recordId));

    const row = rowOf(await mustView(viewer, world.projectId), world.expenseId);
    expect(row.evidence?.map((item) => [item.recordId, item.supplyKrw])).toEqual([[world.recordId, 900_000]]);
    expect(row.amountKrw).toBe(before.amountKrw);
  }, 180_000);

  it("지금 없는 증빙 — 승인 뒤 A 기록 행을 지우면 missingEvidence 1 · 항목에 A 없음 · hiddenEvidence는 그대로", async () => {
    const world = await expenseWorld();
    const viewer = await roleC();
    await approve(world);
    const before = rowOf(await mustView(viewer, world.projectId), world.expenseId);
    await db.delete(evidenceRecordLinks).where(eq(evidenceRecordLinks.evidenceRecordId, world.recordId));
    await db.delete(evidenceRecords).where(eq(evidenceRecords.id, world.recordId));

    const row = rowOf(await mustView(viewer, world.projectId), world.expenseId);
    expect(row.missingEvidence).toBe(1);
    expect(row.evidence).toEqual([]);
    expect(row.hiddenEvidence).toBe(before.hiddenEvidence);
  }, 180_000);

  it("당시 증빙 비공개 — 지금 보는 사람 거름에 걸리는 A는 항목 0 · hiddenEvidence 1 · missingEvidence 키 없음", async () => {
    const world = await expenseWorld();
    await approve(world);
    await db.update(evidenceRecords).set({ evidenceType: PRIVATE_TYPE }).where(eq(evidenceRecords.id, world.recordId));
    const teamViewer = await personWith({ viewScope: "team", teamName: "기획1팀" });

    const row = rowOf(await mustView(teamViewer, world.projectId), world.expenseId);
    expect(row.evidence).toEqual([]);
    expect(row.hiddenEvidence).toBe(1);
    expect("missingEvidence" in row).toBe(false);
  }, 180_000);

  it("당시 구매 요청 증빙 — 승인 뒤 요청에서 떼도 카드 행에 그 증빙 항목 · missingEvidence 없음, 요청이 범위 밖이면 항목 0 · 숨김 0 · missingEvidence 없음", async () => {
    const world = await expenseWorld();
    const requestId = await cardFromPurchaseRequest(world.cardId);
    const record = await insertRecordFixture(world.manager, { supplyKrw: 90_000, vatKrw: 9_000, nameOnDocument: "쿠팡" });
    const requestLink = await insertLinkFixture({ recordId: record, ownerKind: "purchase_request", ownerId: requestId, attachedBy: world.manager.id });
    await approve(world);
    await db.update(evidenceRecordLinks).set({ detachedAt: new Date(), detachedBy: world.manager.id, detachReason: "다른 건 증빙" }).where(eq(evidenceRecordLinks.id, requestLink));

    const inScope = rowOf(await mustView(await roleC(), world.projectId), world.cardId);
    expect(inScope.tier).toBe("proven");
    expect(inScope.evidence?.map((item) => item.recordId)).toEqual([record]);
    expect("missingEvidence" in inScope).toBe(false);

    // 카드를 등록한 PM이 팀 범위 C 계급으로 본다 — 자기 카드는 보이고 남의 구매 요청은 범위 밖.
    const outside: Viewer = { id: world.pm.id, roleId: await roleWith({ viewScope: "team" }) };
    const row = rowOf(await mustView(outside, world.projectId), world.cardId);
    expect(row.evidence).toEqual([]);
    expect(row.hiddenEvidence).toBe(0);
    expect("missingEvidence" in row).toBe(false);
  }, 180_000);
});

import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import { db, pool } from "@/db/client";
import { approvalInstances, expenses, projects, purchaseRequests, settingsSimple } from "@/db/schema";
import { approveDocument } from "@/domain/approvals";
import { createCorpCard } from "@/domain/corp-cards";
import { createExpenseFromLines } from "@/domain/expenses";
import { createOrgUnit, createTeam } from "@/domain/org";
import { profitRatePctOf } from "@/domain/pnl/cost";
import { loadPnlList, loadProjectPnl, resolvePnl, type PnlListView } from "@/domain/pnl/load";
import { DEFAULT_ROLE_ID, TEAM_LEAD_ROLE_ID } from "@/domain/permissions/roles";
import { createProject } from "@/domain/projects";
import { changeProjectStatus } from "@/domain/projects/status";
import { completePurchaseRequest, precheckPurchaseCompletion, type PurchaseCompletionInput } from "@/domain/purchase-requests";
import { getCurrentQuoteRevision, saveQuoteLines } from "@/domain/quotes/lines";
import { PROJECT_PROFIT_RATE_THRESHOLD } from "@/domain/settings/keys";
import { SYSTEM_VIEWER, type Viewer } from "@/domain/viewer";
import { seoulToday } from "@/lib/dates";
import { upsertPermission, upsertVisibility } from "@/repositories/permissions";
import { insertRole } from "@/repositories/roles";
import { insertVendor } from "@/repositories/vendors";
import { firstSelectableSubcategory } from "@/test/support/quote-subcategory";
import { FIXTURE_CLOCK, NOW_2026, makePerson, teamIdByName } from "./approvals-fixtures";
import { setupExpenseProject, submitReadyDraft, testVendorAccount } from "./fixtures/expenses";
import { insertLinkFixture, insertRecordFixture } from "./fixtures/evidence";
import { placeInFundDivision } from "./fixtures/fund-scope";
import { approvedExpenseWithEvidence } from "./fixtures/payments";
import { purchaseProject, request } from "./fixtures/purchase-requests";
import { clearPreSettleBlockers, setupSettlementProject } from "./fixtures/settlements";

// 13-01(PL-01 · PL-02 · PL-05 · PL-06) — 손익 두 입구(상세 loadProjectPnl · /pnl 목록 loadPnlList)가
// 같은 순수 함수(computeProjectPnl)로 같은 숫자를 주는지 고정한다. 수익금 = 매출 기준 − 확정 비용(사용자 카드 2026-12-08, 결정 U2).

// setupExpenseProject의 견적 줄 셋 — 견적가 = 실행가 + 1,000,000(픽스처 unitPrice).
const LINE_EXECUTION = { withVendor: 12_400_000, noVendor: 3_000_000, split: 10_000_000 } as const;
const QUOTE_TOTAL = LINE_EXECUTION.withVendor + LINE_EXECUTION.noVendor + LINE_EXECUTION.split + 3 * 1_000_000;

const ALL_YEARS = { year: "all" } as const;
const settleNoop = async (): Promise<void> => {};

async function supplyOf(expenseId: string): Promise<number> {
  const [row] = await db.select({ supply: expenses.supplyAmountKrw }).from(expenses).where(eq(expenses.id, expenseId));
  if (row?.supply === null || row?.supply === undefined) throw new Error("공급가 없음");
  return row.supply;
}

async function mustList(viewer: Viewer, params: Parameters<typeof loadPnlList>[1], deps?: Parameters<typeof loadPnlList>[2]): Promise<PnlListView> {
  const view = await loadPnlList(viewer, params, deps);
  if (!view) throw new Error("손익 목록 없음");
  return view;
}

async function queriesOf(run: () => Promise<unknown>): Promise<number> {
  const spy = vi.spyOn(pool, "query");
  try {
    await run();
    return spy.mock.calls.length;
  } finally {
    spy.mockRestore();
  }
}

// 가벼운 프로젝트 — 수주중 · 1차 차수에 원화 줄 n개(견적 1,500,000 · 실행 1,000,000). 기간은 넘긴 값.
type QuickWorld = { pm: Viewer; clientId: string; teamId: string; subcategory: string };

async function quickWorld(): Promise<QuickWorld> {
  const pm = await makePerson("손익PM", DEFAULT_ROLE_ID, "기획1팀");
  const client = await insertVendor(SYSTEM_VIEWER, { name: `손익클라이언트-${randomUUID()}`, normalizedName: `손익클라이언트-${randomUUID()}`, ...testVendorAccount() });
  return { pm, clientId: client.id, teamId: await teamIdByName("기획1팀"), subcategory: (await firstSelectableSubcategory()).value };
}

async function quickProject(world: QuickWorld, opts: { name: string; lines: number; startDate?: string; endDate?: string }): Promise<string> {
  const project = await createProject(SYSTEM_VIEWER, {
    clientId: world.clientId,
    teamId: world.teamId,
    pmUserId: world.pm.id,
    name: opts.name,
    startDate: opts.startDate ?? "2026-09-01",
    endDate: opts.endDate ?? "2026-12-31",
  }, FIXTURE_CLOCK);
  if (opts.lines === 0) return project.id;
  const revision = await getCurrentQuoteRevision(SYSTEM_VIEWER, project.id);
  if (!revision) throw new Error(`1차 차수 없음: ${opts.name}`);
  await saveQuoteLines(SYSTEM_VIEWER, revision.id, {
    rows: Array.from({ length: opts.lines }, (_, index) => ({
      id: randomUUID(),
      isNew: true as const,
      subcategory: world.subcategory,
      itemName: `${opts.name} 줄 ${index + 1}`,
      vendorId: null,
      unitPrice: { currency: "KRW" as const, amount: 1_500_000, fxRate: 1 },
      execution: { currency: "KRW" as const, amount: 1_000_000, fxRate: 1 },
    })),
  });
  return project.id;
}

const sum = (values: readonly (number | null | undefined)[]) => values.reduce<number>((acc, value) => acc + (value ?? 0), 0);

describe("상세 손익 한 길(13-01 Task 1)", () => {
  it("승인 지출결의(살아 있는 증빙) 하나 → 확정 비용 = 그 공급가, 수익금 = 매출 기준 − 확정 비용", async () => {
    const fx = await setupExpenseProject();
    const approved = await approvedExpenseWithEvidence(fx);
    const supply = await supplyOf(approved.expenseId);

    const pnl = await loadProjectPnl(SYSTEM_VIEWER, fx.projectId);

    expect(pnl).not.toBeNull();
    if (!pnl) return;
    expect(pnl.quoteKrw).toBe(QUOTE_TOTAL);
    expect(pnl.basisKind).toBe("quote");
    expect(pnl.basisKrw).toBe(QUOTE_TOTAL);
    expect(pnl.confirmedCostKrw).toBe(supply);
    expect(pnl.costByTier?.proven).toBe(supply);
    // 문서가 없는 두 줄은 실행가 추정으로 예상 비용에 들어간다.
    expect(pnl.expectedCostKrw).toBe(supply + LINE_EXECUTION.noVendor + LINE_EXECUTION.split);
    expect(pnl.profitKrw).toBe(QUOTE_TOTAL - supply);
    expect(pnl.profitKrw).toBe((pnl.basisKrw ?? 0) - (pnl.confirmedCostKrw ?? 0));
  });

  // 결정 R3 — 승인된 지출결의만 비용이다. 결재 중(실제 제출) 문서는 비용에 없고, 승인된 문서를 결재 중 · 반려 · 회수 · 작성 중 ·
  // 종결 · 번호 없음 · 삭제 상태로 바꾸면(시험 전용 조작, 하나씩 바꾸고 되돌린다) 매번 문서 없을 때와 같은 비용으로 돌아간다.
  it("미승인 지출결의 제외 — 결재 중 · 반려 · 회수 · 작성 중 · 종결 · 번호 없음 · 삭제 문서는 비용에 없다", async () => {
    const fx = await setupExpenseProject();
    const costOf = async () => {
      const result = (await resolvePnl([fx.projectId])).get(fx.projectId)?.result;
      if (!result) throw new Error("손익 결과 없음");
      return { expectedCostKrw: result.expectedCostKrw, confirmedCostKrw: result.confirmedCostKrw, costByTier: result.costByTier };
    };
    const noDoc = await costOf();

    const created = await createExpenseFromLines(fx.pm, { lineIds: [fx.lines.withVendor] });
    const expenseId = created.created[0]?.expenseId;
    if (!expenseId) throw new Error("지출결의를 만들지 못했다");
    const submitted = await submitReadyDraft(fx.pm, expenseId);
    if (submitted.kind !== "submitted") throw new Error("제출 안 됨");
    expect(await costOf()).toEqual(noDoc);

    const first = await approveDocument(fx.lead, { instanceId: submitted.instanceId, expectedVersion: submitted.version });
    const final = await approveDocument(fx.ceo, { instanceId: submitted.instanceId, expectedVersion: first.version });
    expect(final.status).toBe("approved");
    const supply = await supplyOf(expenseId);
    expect((await costOf()).confirmedCostKrw).toBe(supply);

    const instanceOf = and(eq(approvalInstances.documentKind, "expense"), eq(approvalInstances.documentId, expenseId));
    const cases: { label: string; apply: () => Promise<unknown>; revert: () => Promise<unknown> }[] = [
      ...(["submitted", "in_review", "rejected", "withdrawn", "draft"] as const).map((status) => ({
        label: `결재 상태 ${status}`,
        apply: () => db.update(approvalInstances).set({ status }).where(instanceOf),
        revert: () => db.update(approvalInstances).set({ status: "approved" }).where(instanceOf),
      })),
      {
        label: "종결",
        apply: () => db.update(expenses).set({ closedAt: new Date(), closedBy: fx.pm.id, closedReason: "시험 종결" }).where(eq(expenses.id, expenseId)),
        revert: () => db.update(expenses).set({ closedAt: null, closedBy: null, closedReason: null }).where(eq(expenses.id, expenseId)),
      },
      {
        label: "번호 없음",
        apply: () => db.update(expenses).set({ number: null }).where(eq(expenses.id, expenseId)),
        revert: () => db.update(expenses).set({ number: submitted.number }).where(eq(expenses.id, expenseId)),
      },
      {
        label: "삭제",
        apply: () => db.update(expenses).set({ deletedAt: new Date(), deletedBy: fx.pm.id }).where(eq(expenses.id, expenseId)),
        revert: () => db.update(expenses).set({ deletedAt: null, deletedBy: null }).where(eq(expenses.id, expenseId)),
      },
    ];
    for (const { label, apply, revert } of cases) {
      await apply();
      expect(await costOf(), label).toEqual(noDoc);
      await revert();
      expect((await costOf()).confirmedCostKrw, `${label} 되돌림`).toBe(supply);
    }
  }, 60_000);
});

describe("/pnl 목록 로더(13-01 Task 3)", () => {
  it("목록 합계 = 상세 합계 — 행 숫자 합 = 행 id마다 부른 상세 값의 합, 합계 수익률 = 수익금 합 ÷ 매출 기준 합(백분율)", async () => {
    const fx = await setupExpenseProject();
    await approvedExpenseWithEvidence(fx);
    await setupSettlementProject({ pm: fx.pm, lead: fx.lead, ceo: fx.ceo }, "겨울 팝업");

    const view = await mustList(SYSTEM_VIEWER, ALL_YEARS);
    expect(view.rows).toHaveLength(2);
    const details = await Promise.all(view.rows.map((row) => loadProjectPnl(SYSTEM_VIEWER, row.id ?? "")));
    expect(details.every((detail) => detail !== null)).toBe(true);

    expect(sum(view.rows.map((row) => row.profitKrw))).toBe(sum(details.map((detail) => detail?.profitKrw)));
    expect(sum(view.rows.map((row) => row.expectedCostKrw))).toBe(sum(details.map((detail) => detail?.expectedCostKrw)));
    expect(sum(view.rows.map((row) => row.confirmedCostKrw))).toBe(sum(details.map((detail) => detail?.confirmedCostKrw)));
    expect(view.totals.profitKrw).toBe(sum(details.map((detail) => detail?.profitKrw)));
    expect(view.totals.expectedCostKrw).toBe(sum(details.map((detail) => detail?.expectedCostKrw)));
    expect(view.totals.confirmedCostKrw).toBe(sum(details.map((detail) => detail?.confirmedCostKrw)));
    expect(view.totals.basisKrw).toBe(sum(details.map((detail) => detail?.basisKrw)));
    expect(view.totals.count).toBe(2);
    expect(view.totals.profitRatePct).toBe(profitRatePctOf(view.totals.profitKrw, view.totals.basisKrw));
    view.rows.forEach((row, index) => {
      expect(row.profitKrw).toBe(details[index]?.profitKrw);
      expect(row.profitRatePct).toBe(details[index]?.profitRatePct);
    });
  }, 60_000);

  it("쿼리 수 — 프로젝트 3개와 12개에서 목록 한 번의 쿼리 수가 같다(정산 입구는 가짜)", async () => {
    const world = await quickWorld();
    for (let index = 0; index < 3; index += 1) await quickProject(world, { name: `쿼리수-${index}`, lines: 2 });
    const three = await queriesOf(() => mustList(SYSTEM_VIEWER, ALL_YEARS, { settle: settleNoop }));
    for (let index = 3; index < 12; index += 1) await quickProject(world, { name: `쿼리수-${index}`, lines: 2 });
    const twelve = await queriesOf(() => mustList(SYSTEM_VIEWER, ALL_YEARS, { settle: settleNoop }));
    expect((await mustList(SYSTEM_VIEWER, ALL_YEARS, { settle: settleNoop })).rows).toHaveLength(12);
    expect(twelve).toBe(three);
  }, 60_000);

  it("쿼리 수 — 프로젝트당 줄 1개와 40개에서 목록 한 번의 쿼리 수가 같다", async () => {
    const world = await quickWorld();
    const one = await quickProject(world, { name: "줄하나", lines: 1 });
    const oneLine = await queriesOf(() => mustList(SYSTEM_VIEWER, ALL_YEARS, { settle: settleNoop }));
    await db.update(projects).set({ archivedAt: new Date() }).where(eq(projects.id, one));
    await quickProject(world, { name: "줄마흔", lines: 40 });
    const fortyLines = await queriesOf(() => mustList(SYSTEM_VIEWER, ALL_YEARS, { settle: settleNoop }));
    expect(fortyLines).toBe(oneLine);
  }, 60_000);

  it("페이지 — 51개면 한 쪽 50건, 합계는 필터 전체", async () => {
    const world = await quickWorld();
    for (let index = 0; index < 51; index += 1) await quickProject(world, { name: `쪽-${index}`, lines: index === 0 ? 1 : 0 });
    const first = await mustList(SYSTEM_VIEWER, ALL_YEARS, { settle: settleNoop });
    expect(first.rows).toHaveLength(50);
    expect(first.totalCount).toBe(51);
    expect(first.pageCount).toBe(2);
    expect(first.page).toBe(1);
    expect(first.totals.count).toBe(51);
    const second = await mustList(SYSTEM_VIEWER, { ...ALL_YEARS, page: "2" }, { settle: settleNoop });
    expect(second.rows).toHaveLength(1);
    expect(second.totals).toEqual(first.totals);
  }, 120_000);

  it("나눠 읽기 — 조각 2개씩 읽은 합계 = 한 번에 읽은 합계, 쿼리 수는 조각 수에 비례", async () => {
    const world = await quickWorld();
    for (let index = 0; index < 5; index += 1) await quickProject(world, { name: `조각-${index}`, lines: index + 1 });
    const whole = await mustList(SYSTEM_VIEWER, ALL_YEARS, { settle: settleNoop });
    const split = await mustList(SYSTEM_VIEWER, ALL_YEARS, { settle: settleNoop, chunkSize: 2 });
    expect(split.totals).toEqual(whole.totals);
    expect(split.totals.count).toBe(5);

    const oneChunk = await queriesOf(() => mustList(SYSTEM_VIEWER, ALL_YEARS, { settle: settleNoop, chunkSize: 5 }));
    const threeChunks = await queriesOf(() => mustList(SYSTEM_VIEWER, ALL_YEARS, { settle: settleNoop, chunkSize: 2 }));
    const fiveChunks = await queriesOf(() => mustList(SYSTEM_VIEWER, ALL_YEARS, { settle: settleNoop, chunkSize: 1 }));
    expect(threeChunks).toBeGreaterThan(oneChunk);
    expect(fiveChunks - oneChunk).toBe(2 * (threeChunks - oneChunk));
  }, 60_000);

  describe("빈 화면", () => {
    it("볼 프로젝트가 하나도 없으면 none", async () => {
      const view = await mustList(SYSTEM_VIEWER, {}, { settle: settleNoop, now: () => NOW_2026 });
      expect(view.rows).toEqual([]);
      expect(view.emptyKind).toBe("none");
      expect(view.hasFilter).toBe(false);
    });

    it("필터 결과가 0이면 filtered(hasFilter)", async () => {
      const world = await quickWorld();
      await quickProject(world, { name: "있는 프로젝트", lines: 1 });
      const view = await mustList(SYSTEM_VIEWER, { q: "없는-이름-검색" }, { settle: settleNoop, now: () => NOW_2026 });
      expect(view.emptyKind).toBe("filtered");
      expect(view.hasFilter).toBe(true);
    });

    it("기본 보기(올해) 0인데 다른 해에 있으면 default-view, 행이 있으면 null", async () => {
      const world = await quickWorld();
      await quickProject(world, { name: "옛 프로젝트", lines: 1, startDate: "2001-01-05", endDate: "2001-03-31" });
      const view = await mustList(SYSTEM_VIEWER, {}, { settle: settleNoop, now: () => NOW_2026 });
      expect(view.emptyKind).toBe("default-view");
      expect(view.hasFilter).toBe(false);
      expect((await mustList(SYSTEM_VIEWER, ALL_YEARS, { settle: settleNoop })).emptyKind).toBeNull();
    });

    it("기본 연도는 deps.now(KST)를 따른다 — 2001년 시계면 2001년 프로젝트가 보인다", async () => {
      const world = await quickWorld();
      await quickProject(world, { name: "2001 프로젝트", lines: 1, startDate: "2001-01-05", endDate: "2001-03-31" });
      const view = await mustList(SYSTEM_VIEWER, {}, { settle: settleNoop, now: () => new Date("2001-06-01T03:00:00Z") });
      expect(view.rows).toHaveLength(1);
      expect(view.emptyKind).toBeNull();
    });

    it("잘못된 기간(from)은 periodErrors에 담기고 연도 범위로 읽는다", async () => {
      const world = await quickWorld();
      await quickProject(world, { name: "올해 프로젝트", lines: 1 });
      const view = await mustList(SYSTEM_VIEWER, { from: "2026-13-99" }, { settle: settleNoop, now: () => NOW_2026 });
      expect(view.periodErrors.from).toBeTruthy();
      expect(view.rows).toHaveLength(1);
    });
  });

  it("기준 섞임 합계 — 견적 기준과 발행 기준이 섞이면 basisKrw ≠ quoteKrw이고 수익률은 basisKrw로, 견적 기준만이면 둘이 같다", async () => {
    const fx = await setupExpenseProject();
    const quoteOnly = await mustList(SYSTEM_VIEWER, ALL_YEARS, { settle: settleNoop });
    expect(quoteOnly.totals.basisKrw).toBe(quoteOnly.totals.quoteKrw);

    await setupSettlementProject({ pm: fx.pm, lead: fx.lead, ceo: fx.ceo }, "발행 기준 팝업");
    const mixed = await mustList(SYSTEM_VIEWER, ALL_YEARS, { settle: settleNoop });
    expect(mixed.rows.map((row) => row.basisKind).sort()).toEqual(["issued", "quote"]);
    expect(mixed.totals.basisKrw).not.toBe(mixed.totals.quoteKrw);
    expect(mixed.totals.profitRatePct).toBe(profitRatePctOf(mixed.totals.profitKrw, mixed.totals.basisKrw));
  }, 60_000);

  it("기준선 설정 없음 — 설정 행을 지워도 기본 기준선으로 뜬다", async () => {
    await db.delete(settingsSimple).where(eq(settingsSimple.key, PROJECT_PROFIT_RATE_THRESHOLD.key));
    const view = await mustList(SYSTEM_VIEWER, ALL_YEARS, { settle: settleNoop });
    expect(view.thresholdPercent).toBe(PROJECT_PROFIT_RATE_THRESHOLD.default);
  });

  it("자동 정산 순서 — 정산 조건이 찬 진행 프로젝트는 목록이 먼저 정산해 issued 기준, 이어 부른 상세도 같은 값", async () => {
    const pm = await makePerson("박서연", DEFAULT_ROLE_ID, "기획1팀");
    const lead = await makePerson("김도윤", TEAM_LEAD_ROLE_ID, "기획1팀");
    const world = await quickWorld();
    const projectId = await quickProject({ ...world, pm }, { name: "끝난 진행", lines: 1, startDate: "2026-01-05", endDate: "2026-03-31" });
    await changeProjectStatus(lead, projectId, { from: "bidding", to: "in_progress" });
    const lineIds = (await resolvePnl([projectId])).get(projectId)?.result.lines.map((line) => line.lineId) ?? [];
    if (lineIds.length !== 1) throw new Error("줄 없음");
    await clearPreSettleBlockers(pm, projectId, lineIds);

    const view = await mustList(SYSTEM_VIEWER, ALL_YEARS);
    const row = view.rows.find((candidate) => candidate.id === projectId);
    expect(row?.basisKind).toBe("issued");
    const [stored] = await db.select({ status: projects.status }).from(projects).where(eq(projects.id, projectId));
    expect(stored?.status).toBe("settling");
    const detail = await loadProjectPnl(SYSTEM_VIEWER, projectId);
    expect(detail?.basisKind).toBe("issued");
    expect(detail?.profitKrw).toBe(row?.profitKrw);
  }, 60_000);

  it("구매 요청 증빙 — 원 구매 요청에만 증빙이 붙은 카드 사용은 proven, 확정 비용에 들어간다", async () => {
    const fx = await purchaseProject();
    const buyer = await purchaseBuyer();
    const requested = await request(fx, fx.onlineLine, 110_000);
    await completeWithCard(buyer, requested.id, 99_000);

    const before = (await resolvePnl([fx.projectId])).get(fx.projectId)?.result;
    const cardBefore = before?.lines.flatMap((line) => line.docs).find((doc) => doc.kind === "card");
    expect(cardBefore?.tier).toBe("approved");
    expect(before?.confirmedCostKrw).toBe(0);

    const recordId = await insertRecordFixture(buyer, { supplyKrw: 90_000, vatKrw: 9_000 });
    await insertLinkFixture({ recordId, ownerKind: "purchase_request", ownerId: requested.id, attachedBy: buyer.id });

    const after = (await resolvePnl([fx.projectId])).get(fx.projectId)?.result;
    const cardAfter = after?.lines.flatMap((line) => line.docs).find((doc) => doc.kind === "card");
    expect(cardAfter?.tier).toBe("proven");
    expect(after?.confirmedCostKrw).toBe(cardAfter?.amountKrw);
    expect(after?.confirmedCostKrw).toBeGreaterThan(0);
  }, 60_000);
});

async function purchaseBuyer(): Promise<Viewer> {
  const role = await insertRole(SYSTEM_VIEWER, { id: `role-${randomUUID()}`, name: `손익구매-${randomUUID().slice(0, 8)}`, workScope: "team" });
  await upsertPermission(SYSTEM_VIEWER, { roleId: role.id, menu: "cards.purchases", action: "write", allowed: true });
  for (const infoItem of ["purchase_request.value", "purchase_request.amount", "project.value", "quote.amount", "card_usage.value", "card_usage.amount"]) {
    await upsertVisibility(SYSTEM_VIEWER, { roleId: role.id, infoItem, visible: true });
  }
  const orgUnit = await createOrgUnit(SYSTEM_VIEWER, { name: `손익처리본부-${randomUUID()}` });
  const team = await createTeam(SYSTEM_VIEWER, { orgUnitId: orgUnit.id, name: `손익처리팀-${randomUUID()}` });
  const person = await makePerson("구매담당", role.id, team.name);
  await placeInFundDivision(person.id);
  return person;
}

async function completeWithCard(buyer: Viewer, requestId: string, totalKrw: number): Promise<void> {
  const card = await createCorpCard(SYSTEM_VIEWER, { issuer: `손익카드사-${randomUUID().slice(0, 6)}`, numberLast4: String(Math.floor(1000 + Math.random() * 9000)), label: "공용 카드", kind: "shared" });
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
